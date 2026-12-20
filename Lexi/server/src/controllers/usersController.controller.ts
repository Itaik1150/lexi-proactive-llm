import { UsersModel } from '../models/UsersModel';
import { experimentsService } from '../services/experiments.service';
import { formsService } from '../services/forms.service';
import { cleanAnswers, studyStatus } from '../services/study.service';
import { prolificService } from '../services/prolific.service';
import { getClientIp } from '../utils/clientIp';
import { Request, Response } from 'express';
import { loginCookieConfig } from '../utils/loginCookie';
import { usersService } from '../services/users.service';
import { requestHandler } from '../utils/requestHandler';
import { isWebStudy } from '../study/webMode';

const cookieConfig = loginCookieConfig;

class UsersController {
    createUser = requestHandler(
        async (req: Request, res: Response) => {
            const { userInfo, experimentId, fcmToken } = req.body;
            // Web mode: the account is made by the study site (after consent and the first
            // questionnaire), never by a sign-up form.
            if (isWebStudy((await experimentsService.getExperiment(experimentId))?.studySettings)) {
                throw Object.assign(new Error('Sign-up for this study is on the study website'), { code: 403 });
            }
            const { user, token } = await usersService.createUser(userInfo, experimentId, fcmToken);

            // Prolific (P5): link the new account to the participant who opened the study link from
            // this address. 'missing' makes the app ask the participant to paste their Prolific id.
            const prolificStatus = await prolificService.linkAfterRegistration(
                String(user._id),
                String(experimentId),
                getClientIp(req),
            );

            res.cookie('token', token, cookieConfig);
            res.status(200).send({ ...user, prolificStatus });
        },
        (req, res, error) => {
            if (error.code === 11000) {
                res.status(409).json({ message: 'User Already Exists' });
                return;
            }
            if (error.code === 403) {
                res.status(403).json({ message: 'Experiment Is Not Acive' });
                return;
            }
            res.status(500).json({ message: 'Error creating user' });
        },
    );

    login = requestHandler(
        async (req: Request, res: Response) => {
            const { username, userPassword, experimentId } = req.body;
            const { token, user } = await usersService.login(username, experimentId, userPassword);

            // Web mode: a participant's app is signed in with a one-time code from the study site.
            // A nickname alone must not open their account.
            if (!user.isAdmin && user.experimentId) {
                const experiment = await experimentsService.getExperiment(String(user.experimentId));
                if (isWebStudy(experiment?.studySettings)) {
                    throw Object.assign(new Error('Invalid User Name'), { code: 401 });
                }
            }

            res.cookie('token', token, cookieConfig);
            res.status(200).send({ token, user });
        },
        (req, res, error) => {
            if (error.code === 401) {
                res.status(error.code).json({ message: error.message });
                return;
            }
            res.status(500).json({ message: 'Error creating user' });
        },
    );

    getActiveUser = requestHandler(async (req: Request, res: Response) => {
        if (!req.cookies || !req.cookies.token) {
            throw Object.assign(new Error('No token provided.'), { status: 401 });
        }

        const { token } = req.cookies;
        const { user, newToken } = await usersService.getActiveUser(token);

        res.cookie('token', newToken, cookieConfig);
        res.status(200).send(user);
    });

    logout = requestHandler(async (req: Request, res: Response) => {
        res.clearCookie('token', { httpOnly: true, sameSite: 'none', secure: true });
        res.status(200).send({ message: 'Logged out successfully' });
    });

    validateUserName = requestHandler(
        async (req, res) => {
            const username = req.query.username as string;
            const experimentId = req.query.experimentId as string;
            const user = await usersService.getUserByName(username, experimentId);
            if (user) {
                const error = new Error('User Already Exist');
                error['code'] = 409;
                throw error;
            }

            res.status(200).send(true);
        },
        (req, res, error) => {
            if (error.code === 409) {
                res.status(409).json({ message: 'User Already Exists' });
            }
        },
    );

    updateUsersAgent = requestHandler(async (req: Request, res: Response) => {
        const { agent } = req.body;
        await usersService.updateUsersAgent(agent);
        res.status(200).send();
    });

    // ── Study flow (services/study.service.ts) ──────────────────────────────────────────────

    private loadStudy = async (userId: string) => {
        const user = await usersService.getUserById(userId);
        if (!user || user.isAdmin) return null;
        const experiment = await experimentsService.getExperiment(String(user.experimentId));
        // Web mode: completion codes and questionnaires are on the study site, none in the app.
        if (isWebStudy(experiment?.studySettings)) return null;
        const status = studyStatus(user, experiment?.studySettings, new Date());
        return { user, status };
    };

    /** Where the participant is in the study: day, completion codes they may see, end survey due. */
    getStudyStatus = requestHandler(async (req: Request, res: Response) => {
        const loaded = await this.loadStudy(res.locals.userId);
        if (!loaded) {
            res.status(200).json(null);
            return;
        }
        const { status } = loaded;
        const endSurveyForm =
            status.endSurveyDue && status.endSurveyFormId
                ? await formsService.getForm(status.endSurveyFormId)
                : null;
        res.status(200).json({ ...status, endSurveyForm });
    });

    /** The participant confirms that they submitted the onboarding completion code on Prolific. */
    ackOnboardingCode = requestHandler(async (req: Request, res: Response) => {
        await UsersModel.updateOne(
            { _id: res.locals.userId },
            { $set: { 'study.onboardingCodeAckAt': new Date() } },
        );
        res.status(200).send();
    });

    /** Stores the end-of-study survey once, and only when it is due. */
    submitEndSurvey = requestHandler(async (req: Request, res: Response) => {
        const loaded = await this.loadStudy(res.locals.userId);
        if (!loaded || !loaded.status.endSurveyDue) {
            res.status(409).json({ message: 'The final questionnaire is not open.' });
            return;
        }
        await UsersModel.updateOne(
            { _id: res.locals.userId, 'study.endSurvey.submittedAt': { $exists: false } },
            { $set: { 'study.endSurvey': { answers: cleanAnswers(req.body?.answers), submittedAt: new Date() } } },
        );
        res.status(200).send();
    });

    /** The logged-in participant typed their Prolific id (asked when it could not be linked automatically). */
    linkProlificId = requestHandler(async (req: Request, res: Response) => {
        const { userId } = res.locals;
        const user = await usersService.getUserById(userId);
        if (!user) {
            res.status(401).json({ message: 'Not authenticated' });
            return;
        }
        const result = await prolificService.linkManually(userId, String(user.experimentId), req.body?.prolificId);
        if (result.ok === false) {
            res.status(result.status).json({ message: result.message });
            return;
        }
        res.status(200).json({ prolificStatus: 'linked' });
    });

    /**
     * Stores the push token for the AUTHENTICATED user (res.locals.userId, set by requireUser).
     * A userId in the body is only accepted if it matches; the response never contains the user record.
     */
    private saveFcmToken(successMessage: string, failureMessage: string) {
        return requestHandler(
            async (req: Request, res: Response) => {
                const { userId: claimedUserId, fcmToken } = req.body;
                const { userId } = res.locals;

                if (!fcmToken) {
                    const error = new Error('fcmToken is required');
                    error['code'] = 400;
                    throw error;
                }
                if (claimedUserId && String(claimedUserId) !== userId) {
                    const error = new Error('Cannot change the token of a different user');
                    error['code'] = 403;
                    throw error;
                }

                await usersService.updateFCMToken(userId, fcmToken);
                res.status(200).json({ message: successMessage });
            },
            (req, res, error) => {
                if (error.code === 404) {
                    res.status(404).json({ message: 'User not found' });
                    return;
                }
                if (error.code === 400) {
                    res.status(400).json({ message: error.message });
                    return;
                }
                if (error.code === 403) {
                    res.status(403).json({ message: 'Forbidden' });
                    return;
                }
                res.status(500).json({ message: failureMessage });
            },
        );
    }

    updateFCMToken = this.saveFcmToken('FCM token updated successfully', 'Error updating FCM token');

    registerDevice = this.saveFcmToken('Device registered successfully', 'Error registering device');
}

export const usersController = new UsersController();
