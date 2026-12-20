/**
 * Routes of the study site (docs/QUESTIONNAIRE_SITE_PLAN.md), mounted at /study.
 *
 *   POST /study/enter                         Prolific ids in, a study token out
 *   GET  /study/state                         where the participant is
 *   GET  /study/consent, POST /study/consent  the consent text; agreeing to it
 *   GET  /study/wave/:wave                    a questionnaire as this participant gets it
 *   POST /study/wave/:wave/page/:page         save one page
 *   POST /study/wave/:wave/submit             close the questionnaire
 *   POST /study/pairing                       a one-time code for the app
 *   POST /study/pair                          the app hands the code in and is signed in
 *   GET  /study/download                      the app's installation file
 *   GET  /study/preview                       researchers only: every questionnaire with its sources
 */
import { toCsv } from './studyExport';
import { Request, RequestHandler, Response, Router } from 'express';
import jwt from 'jsonwebtoken';
import { APK_DOWNLOAD_URL } from '../controllers/joinController';
import { readProlificParams } from '../services/prolific.service';
import { getClientIp } from '../utils/clientIp';
import { loginCookieConfig } from '../utils/loginCookie';
import { rateLimitByIp } from '../utils/rateLimit';
import { getConsent, listQuestionnaires } from './definitions';
import { requireParticipant, signStudySession } from './session';
import { StudyError, StudySiteService } from './studySite.service';
import { getWaves } from './waves';

type Handler = (req: Request, res: Response) => Promise<void>;

const handle =
    (fn: Handler): RequestHandler =>
    async (req: Request, res: Response) => {
        try {
            await fn(req, res);
        } catch (error) {
            if (error instanceof StudyError) {
                res.status(error.status).json({ error: error.code, ...error.details });
                return;
            }
            console.error(`[study] ${req.method} ${req.path} failed:`, error);
            res.status(500).json({ error: 'server_error' });
        }
    };

export const createStudyRouter = (service: StudySiteService, requireAdmin: RequestHandler): Router => {
    const router = Router();

    router.post(
        '/enter',
        rateLimitByIp(120, 10 * 60 * 1000),
        handle(async (req, res) => {
            const params = readProlificParams(req.body);
            if (!params) throw new StudyError('bad_link', 400);
            await service.enter(params, getClientIp(req));
            res.json({ token: signStudySession(params.pid), state: await service.state(params.pid) });
        }),
    );

    router.get(
        '/state',
        requireParticipant,
        handle(async (req, res) => {
            res.json(await service.state(res.locals.pid));
        }),
    );

    router.get(
        '/consent',
        requireParticipant,
        handle(async (req, res) => {
            const { title, sections, agreeLabel } = getConsent();
            res.json({ title, sections, agreeLabel });
        }),
    );

    router.post(
        '/consent',
        requireParticipant,
        handle(async (req, res) => {
            res.json(await service.consent(res.locals.pid, req.body?.agreed));
        }),
    );

    router.get(
        '/wave/:wave',
        requireParticipant,
        handle(async (req, res) => {
            res.json(await service.openWave(res.locals.pid, req.params.wave, req.query.device));
        }),
    );

    router.post(
        '/wave/:wave/page/:page',
        requireParticipant,
        handle(async (req, res) => {
            await service.savePage(res.locals.pid, req.params.wave, req.params.page, req.body?.answers);
            res.json({ ok: true });
        }),
    );

    router.post(
        '/wave/:wave/submit',
        requireParticipant,
        handle(async (req, res) => {
            res.json(await service.submitWave(res.locals.pid, req.params.wave));
        }),
    );

    router.post(
        '/pairing',
        requireParticipant,
        rateLimitByIp(60, 10 * 60 * 1000),
        handle(async (req, res) => {
            res.json(await service.createPairing(res.locals.pid));
        }),
    );

    // The app (or the participant, typing) hands in the one-time code and gets the normal login cookie.
    router.post(
        '/pair',
        rateLimitByIp(30, 10 * 60 * 1000),
        handle(async (req, res) => {
            const { userId, experimentId } = await service.exchangePairing(req.body?.code);
            res.cookie('token', jwt.sign({ id: userId }, process.env.JWT_SECRET_KEY), loginCookieConfig);
            res.json({ experimentId });
        }),
    );

    // The same file for everyone: the app carries no experiment and no account until a code is handed in.
    router.get('/download', rateLimitByIp(60, 10 * 60 * 1000), (req, res) => res.redirect(APK_DOWNLOAD_URL));

    router.get(
        '/preview',
        requireAdmin,
        handle(async (req, res) => {
            res.json({ questionnaires: listQuestionnaires(), waves: getWaves(), consent: getConsent() });
        }),
    );

    // Where each participant is in the study (researcher only).
    router.get(
        '/participants',
        requireAdmin,
        handle(async (req, res) => {
            res.json({ waves: getWaves(), participants: await service.overview() });
        }),
    );

    // Every answer, one row per answer, as a CSV file (researcher only).
    router.get(
        '/answers.csv',
        requireAdmin,
        handle(async (req, res) => {
            const day = new Date().toISOString().slice(0, 10);
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="study_answers_${day}.csv"`);
            res.setHeader('Cache-Control', 'no-store');
            res.send(`\uFEFF${toCsv(await service.exportAnswers())}`);
        }),
    );

    return router;
};
