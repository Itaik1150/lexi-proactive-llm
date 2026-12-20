/**
 * The study site wired to the real database (the service itself takes everything from outside,
 * see studySite.service.ts).
 */
import { WEB_MODE } from './webMode';
import mongoose from 'mongoose';
import { ExperimentsModel } from '../models/ExperimentsModel';
import { UsersModel } from '../models/UsersModel';
import { IExperiment, IUser } from '../types';
import { usersService } from '../services/users.service';
import { AccountDetails, Arm, createStudySiteService } from './studySite.service';
import { getWaves } from './waves';

/** A condition sends notifications when its engine is on and something other than "reactive" can be drawn. */
export const sendsNotifications = (experiment: Pick<IExperiment, 'experimentFeatures'>): boolean => {
    const proactive = experiment.experimentFeatures?.proactiveSettings;
    if (!proactive?.enabled) return false;
    const weights = (proactive.heuristicWeights || {}) as unknown as Record<string, number>;
    return Object.entries(weights).some(([name, weight]) => name !== 'reactive' && Number(weight) > 0);
};

/** Completion codes per wave. The first and the last wave fall back to the two codes of the in-app flow. */
export const completionCodes = (settings: IExperiment['studySettings']): Record<string, string> => {
    const waves = getWaves();
    const codes: Record<string, string> = {};
    for (const [wave, code] of Object.entries(settings?.completionCodes || {})) {
        if (typeof code === 'string' && code.trim()) codes[wave] = code.trim();
    }
    const first = waves[0]?.id;
    const last = waves[waves.length - 1]?.id;
    if (first && !codes[first] && settings?.onboardingCompletionCode)
        codes[first] = settings.onboardingCompletionCode;
    if (last && !codes[last] && settings?.finalCompletionCode) codes[last] = settings.finalCompletionCode;
    return codes;
};

const toArm = (experiment: IExperiment): Arm => ({
    id: String(experiment._id),
    notifications: sendsNotifications(experiment),
    codes: completionCodes(experiment.studySettings),
});

const listArms = async (): Promise<Arm[]> => {
    const experiments = await ExperimentsModel.find({
        'studySettings.questionnaireMode': WEB_MODE,
        isActive: true,
    }).lean();
    return (experiments as unknown as IExperiment[]).map(toArm);
};

const getArm = async (experimentId: string): Promise<Arm | null> => {
    if (!mongoose.isValidObjectId(experimentId)) return null;
    const experiment = await ExperimentsModel.findById(experimentId).lean();
    return experiment ? toArm(experiment as unknown as IExperiment) : null;
};

const createAccount = async (experimentId: string, details: AccountDetails, prolific): Promise<string> => {
    const { user } = await usersService.createUser(
        { username: details.nickname, age: details.age, gender: details.gender } as unknown as IUser,
        experimentId,
    );
    await UsersModel.updateOne(
        { _id: user._id },
        {
            $set: {
                prolific: {
                    pid: prolific.pid,
                    studyId: prolific.studyId,
                    sessionId: prolific.sessionId,
                    linkedBy: 'web',
                    linkedAt: new Date(),
                },
            },
        },
    );
    return String(user._id);
};

/**
 * One record per participant per questionnaire, and one-time codes that cannot repeat: enforced by
 * the database, so two requests at the same moment cannot create two records. Safe to run at every
 * start (an index that exists is left as it is).
 */
export const ensureStudyIndexes = async (): Promise<void> => {
    const { db } = mongoose.connection;
    await db.collection('study_responses').createIndex({ pid: 1, wave: 1 }, { unique: true });
    await db.collection('study_pairings').createIndex({ code: 1 }, { unique: true });
};

export const studySiteService = createStudySiteService({
    getDb: () => mongoose.connection.db as any,
    listArms,
    getArm,
    createAccount,
    toUserId: (id) => new mongoose.Types.ObjectId(id),
});

export { WEB_MODE };
