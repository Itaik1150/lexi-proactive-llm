/**
 * The study site: what a participant does outside the app (docs/QUESTIONNAIRE_SITE_PLAN.md).
 *
 *   enter      a Prolific participant arrives; they are assigned to a condition once, for ever
 *   consent    they agree to take part
 *   waves      they answer a questionnaire page by page; answers are saved as they go
 *   account    the first questionnaire ends by creating their Lexi account
 *   pairing    a one-time code opens the app already signed in to that account
 *
 * Collections:
 *   prolific_joins    the assignment (written by services/prolific.service.ts; unchanged)
 *   study_responses   one document per participant per wave, plus one for the consent:
 *                     { pid, wave, questionnaire, version, experimentId, userId, startedAt, submittedAt,
 *                       studyDay, answers{key: value}, itemOrder{pageId: [keys]}, pages{pageId: {completedAt}},
 *                       attention{key: pass|fail}, shown{pageId: {answered, unanswered}}, device }
 *   study_pairings    { code, userId, experimentId, createdAt, expiresAt, usedAt }
 *
 * Nothing this service returns to a participant names their condition or their experiment.
 * Everything it needs from outside is passed in, so it can be tested with an in-memory database.
 */
import { ExportRow, OverviewRow, answerRows, overviewRows } from './studyExport';
import { randomInt } from 'crypto';
import { createProlificService, ProlificParams } from '../services/prolific.service';
import {
    Answers,
    attentionResults,
    checkPageAnswers,
    getConsent,
    getQuestionnaire,
    Page,
    pagesFor,
    publicPage,
    PublicPage,
    Questionnaire,
    shuffledKeys,
} from './definitions';
import { pickNotifications, PickedNotification, whenText } from './notificationReview';
import { dateOfStudyDay, getWaves, studyDayOf, Wave, waveState, WaveState } from './waves';

type Collection = any;
type Db = { collection: (name: string) => Collection };

/** One condition of the study, as the site needs to know it. */
export interface Arm {
    id: string;
    /** Does this condition send notifications? Decides who gets the questions about them. */
    notifications: boolean;
    /** Prolific completion codes, by wave id. */
    codes: Record<string, string>;
}

export interface AccountDetails {
    nickname: string;
    age: number;
    gender: string;
}

export interface StudySiteDeps {
    getDb: () => Db;
    /** The conditions new participants are assigned to (active experiments in "web" mode). */
    listArms: () => Promise<Arm[]>;
    getArm: (experimentId: string) => Promise<Arm | null>;
    /** Creates the Lexi account in that experiment and returns its id. Throws { code: 11000 } if the name is taken. */
    createAccount: (experimentId: string, details: AccountDetails, prolific: ProlificParams) => Promise<string>;
    /** Turns an account id (text) into the database's own id type. */
    toUserId: (id: string) => unknown;
    now?: () => Date;
    random?: () => number;
}

export class StudyError extends Error {
    constructor(
        public code: string,
        public status: number,
        public details: Record<string, unknown> = {},
    ) {
        super(code);
    }
}

export const PAIRING_VALID_MS = 48 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// No 0/O, 1/I/L: the code may be typed by hand.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const NICKNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]*$/;
const DEVICES = ['desktop', 'phone', 'tablet'];

export const newPairingCode = (): string =>
    Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

/** What the participant typed or scanned, as the code is stored: capitals, no spaces or dashes. */
export const normalisePairingCode = (value: unknown): string =>
    typeof value === 'string' ? value.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';

export interface WaveView {
    id: string;
    label: string;
    state: WaveState;
    /** For a wave that is not open yet: the date it opens for this participant. */
    opensOn?: string;
    /** The Prolific completion code, only once the participant is entitled to it. */
    code?: string;
}

export interface StudyState {
    consent: boolean;
    account: boolean;
    /** The app was opened with a code from this site at least once. */
    paired: boolean;
    waves: WaveView[];
    next: { step: 'consent' | 'app' | 'idle' } | { step: 'wave'; wave: string };
}

export const createStudySiteService = (deps: StudySiteDeps) => {
    const now = deps.now || (() => new Date());
    const random = deps.random || Math.random;
    const prolific = createProlificService(deps.getDb);
    const col = (name: string) => deps.getDb().collection(name);
    // Two requests at the same moment (two tabs, a double click) may both try to create the same
    // record. The unique index lets one through; the other finds it already there, which is fine.
    const createOnce = async (write: () => Promise<unknown>): Promise<void> => {
        try {
            await write();
        } catch (error) {
            if ((error as { code?: number })?.code !== 11000) throw error;
        }
    };
    const responses = () => col('study_responses');
    const submitting = new Set<string>();

    const load = async (pid: string) => {
        const join = await col('prolific_joins').findOne({ pid });
        if (!join) throw new StudyError('no_session', 401);
        const [user, arm, docs] = await Promise.all([
            col('users').findOne({ 'prolific.pid': pid }),
            deps.getArm(String(join.experimentId)),
            responses().find({ pid }).toArray(),
        ]);
        if (!arm) throw new StudyError('study_closed', 403);
        const byWave: Record<string, any> = {};
        for (const doc of docs) byWave[doc.wave] = doc;
        const day = user?.createdAt ? studyDayOf(user.createdAt, now()) : null;
        return { join, user, arm, byWave, day };
    };

    const stateOf = (ctx: Awaited<ReturnType<typeof load>>): StudyState => {
        const waves = getWaves();
        const paired = !!ctx.user?.study?.pairedAt;
        const views: WaveView[] = waves.map((wave, index) => {
            const state = waveState(wave, waves, ctx.day, !!ctx.byWave[wave.id]?.submittedAt);
            const view: WaveView = { id: wave.id, label: wave.label, state };
            if (state === 'not_open' && ctx.user?.createdAt) {
                view.opensOn = dateOfStudyDay(ctx.user.createdAt, wave.opensOnDay);
            }
            // The first code also needs the app to be installed and opened: that is what it pays for.
            if (state === 'done' && (index > 0 || paired) && ctx.arm.codes[wave.id])
                view.code = ctx.arm.codes[wave.id];
            return view;
        });
        const consent = !!ctx.byWave.consent?.agreedAt;
        const open = views.find((v) => v.state === 'open');
        let next: StudyState['next'];
        if (!consent) next = { step: 'consent' };
        else if (views[0].state === 'open') next = { step: 'wave', wave: views[0].id };
        else if (!paired) next = { step: 'app' };
        else if (open) next = { step: 'wave', wave: open.id };
        else next = { step: 'idle' };
        return { consent, account: !!ctx.user, paired, waves: views, next };
    };

    /** A Prolific participant arrives. Assigns their condition the first time; it never changes. */
    const enter = async (params: ProlificParams, ip: string): Promise<void> => {
        let experimentId = await prolific.assignedExperiment(params.pid);
        if (!experimentId) {
            const arms = await deps.listArms();
            if (!arms.length) throw new StudyError('study_closed', 403);
            experimentId = await prolific.chooseExperiment(
                arms.map((arm) => arm.id),
                random,
            );
        }
        await prolific.recordJoin(params, experimentId, ip);
    };

    const state = async (pid: string): Promise<StudyState> => stateOf(await load(pid));

    const consent = async (pid: string, agreed: unknown): Promise<StudyState> => {
        if (agreed !== true) throw new StudyError('consent_needed', 400);
        const ctx = await load(pid);
        await createOnce(() =>
            responses().updateOne(
                { pid, wave: 'consent' },
                {
                    $setOnInsert: {
                        pid,
                        wave: 'consent',
                        experimentId: String(ctx.join.experimentId),
                        version: getConsent().version,
                        agreed: true,
                        agreedAt: now(),
                    },
                },
                { upsert: true },
            ),
        );
        return state(pid);
    };

    /** The notifications a check-in asks about, picked once when the wave is first opened. */
    const pickFor = async (ctx: Awaited<ReturnType<typeof load>>, wave: Wave) => {
        if (!ctx.user) return { answered: null, unanswered: null };
        const earlier = getWaves().filter((w) => w.opensOnDay < wave.opensOnDay);
        const previousDay = earlier.length ? Math.max(...earlier.map((w) => w.opensOnDay)) : 1;
        const since = new Date(now().getTime() - ((ctx.day || 1) - previousDay + 1) * DAY_MS);
        const rows = await col('proactive_logs')
            .find({ user_id: String(ctx.user._id), status: 'sent', timestamp: { $gte: since } })
            .toArray();
        const alreadyShown: string[] = [];
        for (const doc of Object.values(ctx.byWave)) {
            for (const shown of Object.values((doc as any).shown || {})) {
                for (const picked of Object.values(shown as Record<string, PickedNotification | null>)) {
                    if (picked?.attemptId) alreadyShown.push(picked.attemptId);
                }
            }
        }
        return pickNotifications(rows, alreadyShown);
    };

    /** The participant's document for this wave; made the first time they open it. */
    const ensureDoc = async (
        ctx: Awaited<ReturnType<typeof load>>,
        wave: Wave,
        q: Questionnaire,
        device?: unknown,
    ) => {
        const existing = ctx.byWave[wave.id];
        if (existing) return existing;
        const pages = pagesFor(q, { notifications: ctx.arm.notifications });
        const itemOrder: Record<string, string[]> = {};
        const shown: Record<string, unknown> = {};
        for (const page of pages) {
            if (page.randomizeItems) itemOrder[page.id] = shuffledKeys(page, random);
            if (page.type === 'notificationReview') shown[page.id] = await pickFor(ctx, wave);
        }
        const doc = {
            pid: ctx.join.pid,
            wave: wave.id,
            questionnaire: q.id,
            version: q.version,
            experimentId: String(ctx.join.experimentId),
            userId: ctx.user ? String(ctx.user._id) : null,
            startedAt: now(),
            answers: {},
            itemOrder,
            pages: {},
            shown,
            device: DEVICES.includes(String(device)) ? String(device) : null,
        };
        await createOnce(() =>
            responses().updateOne({ pid: doc.pid, wave: doc.wave }, { $setOnInsert: doc }, { upsert: true }),
        );
        return (await responses().findOne({ pid: doc.pid, wave: doc.wave })) || doc;
    };

    const publicPages = (ctx: Awaited<ReturnType<typeof load>>, q: Questionnaire, doc: any): PublicPage[] =>
        pagesFor(q, { notifications: ctx.arm.notifications })
            .map((page: Page) => {
                const shown = doc.shown?.[page.id] as {
                    answered?: PickedNotification;
                    unanswered?: PickedNotification;
                };
                const message = (p?: PickedNotification | null) =>
                    p ? { text: p.text, when: whenText(p.sentAt) } : undefined;
                return publicPage(page, {
                    order: doc.itemOrder?.[page.id],
                    shown: { answered: message(shown?.answered), unanswered: message(shown?.unanswered) },
                });
            })
            // a page about notifications with no notification to ask about is skipped
            .filter((page) => page.blocks.length > 0);

    const openable = async (pid: string, waveId: string) => {
        const ctx = await load(pid);
        const wave = getWaves().find((w) => w.id === waveId);
        const q = wave && getQuestionnaire(wave.questionnaire);
        if (!wave || !q) throw new StudyError('unknown_wave', 404);
        if (!ctx.byWave.consent?.agreedAt) throw new StudyError('consent_needed', 409);
        const view = stateOf(ctx).waves.find((v) => v.id === waveId);
        return { ctx, wave, q, view };
    };

    /** The questionnaire of a wave as this participant gets it, with what they already answered. */
    const openWave = async (pid: string, waveId: string, device?: unknown) => {
        const { ctx, wave, q, view } = await openable(pid, waveId);
        if (view.state !== 'open') return { wave: view, pages: [] as PublicPage[] };
        const doc = await ensureDoc(ctx, wave, q, device);
        return {
            wave: view,
            title: q.title,
            intro: q.intro,
            pages: publicPages(ctx, q, doc),
            answers: (doc.answers || {}) as Answers,
            completed: Object.keys(doc.pages || {}),
        };
    };

    const nicknameProblem = async (nickname: string, ownUserId?: string): Promise<string | null> => {
        if (!NICKNAME_PATTERN.test(nickname)) return 'nickname_invalid';
        const other = await col('users').findOne({ username: nickname });
        return other && String(other._id) !== ownUserId ? 'nickname_taken' : null;
    };

    /** Saves the answers of one completed page. */
    const savePage = async (pid: string, waveId: string, pageId: string, answers: unknown): Promise<void> => {
        const { ctx, wave, q, view } = await openable(pid, waveId);
        if (view.state !== 'open') throw new StudyError(`wave_${view.state}`, 409);
        const doc = await ensureDoc(ctx, wave, q);
        const page = publicPages(ctx, q, doc).find((p) => p.id === pageId);
        if (!page) throw new StudyError('unknown_page', 404);
        const checked = checkPageAnswers(
            page.blocks.flatMap((block) => block.items),
            answers,
        );
        if (checked.ok === false) throw new StudyError('invalid_answers', 400, { problems: checked.problems });
        if (page.type === 'account') {
            const problem = await nicknameProblem(
                String(checked.answers.nickname),
                ctx.user && String(ctx.user._id),
            );
            if (problem) throw new StudyError(problem, 409);
        }
        const set: Record<string, unknown> = { [`pages.${pageId}`]: { completedAt: now() } };
        for (const [key, value] of Object.entries(checked.answers)) set[`answers.${key}`] = value;
        await responses().updateOne({ pid, wave: waveId, submittedAt: { $exists: false } }, { $set: set });
    };

    /** Closes a wave: every page must be complete. The first wave also creates the Lexi account. */
    const submitWave = async (pid: string, waveId: string): Promise<StudyState> => {
        const lock = `${pid}:${waveId}`;
        if (submitting.has(lock)) throw new StudyError('busy', 409);
        submitting.add(lock);
        try {
            const { ctx, wave, q, view } = await openable(pid, waveId);
            if (view.state === 'done') return stateOf(ctx);
            if (view.state !== 'open') throw new StudyError(`wave_${view.state}`, 409);
            const doc = await ensureDoc(ctx, wave, q);
            const pages = publicPages(ctx, q, doc);
            const missing = pages.filter((p) => !doc.pages?.[p.id]).map((p) => p.id);
            if (missing.length) throw new StudyError('incomplete', 409, { missing });

            let userId = ctx.user ? String(ctx.user._id) : null;
            if (!userId && pages.some((p) => p.type === 'account')) {
                const details: AccountDetails = {
                    nickname: String(doc.answers.nickname),
                    age: Number(doc.answers.age),
                    gender: String(doc.answers.gender),
                };
                try {
                    userId = await deps.createAccount(String(ctx.join.experimentId), details, {
                        pid,
                        studyId: ctx.join.studyId,
                        sessionId: ctx.join.sessionId,
                    });
                } catch (error) {
                    if ((error as { code?: number })?.code === 11000) throw new StudyError('nickname_taken', 409);
                    throw error;
                }
                await col('prolific_joins').updateOne(
                    { pid },
                    { $set: { claimedBy: userId, claimedAt: now(), how: 'web' } },
                );
            }
            await responses().updateOne(
                { pid, wave: waveId, submittedAt: { $exists: false } },
                {
                    $set: {
                        submittedAt: now(),
                        studyDay: ctx.day || 1,
                        userId,
                        attention: attentionResults(q, doc.answers || {}),
                    },
                },
            );
            return state(pid);
        } finally {
            submitting.delete(lock);
        }
    };

    /** A new one-time code that opens the app signed in to the participant's account. */
    const createPairing = async (pid: string): Promise<{ code: string; expiresAt: Date }> => {
        const ctx = await load(pid);
        if (!ctx.user) throw new StudyError('no_account', 409);
        const userId = String(ctx.user._id);
        await col('study_pairings').deleteMany({ userId, usedAt: null });
        const code = newPairingCode();
        const createdAt = now();
        const expiresAt = new Date(createdAt.getTime() + PAIRING_VALID_MS);
        await col('study_pairings').insertOne({
            code,
            userId,
            experimentId: String(ctx.join.experimentId),
            createdAt,
            expiresAt,
            usedAt: null,
        });
        return { code, expiresAt };
    };

    /** The app hands in a code: valid once, for 48 hours. Returns whose account it opens. */
    const exchangePairing = async (rawCode: unknown): Promise<{ userId: string; experimentId: string }> => {
        const code = normalisePairingCode(rawCode);
        if (code.length !== CODE_LENGTH) throw new StudyError('bad_code', 400);
        const pairing = await col('study_pairings').findOne({ code });
        if (!pairing || pairing.usedAt || new Date(pairing.expiresAt).getTime() < now().getTime()) {
            throw new StudyError('bad_code', 400);
        }
        const claimed = await col('study_pairings').updateOne({ code, usedAt: null }, { $set: { usedAt: now() } });
        if (!claimed?.modifiedCount) throw new StudyError('bad_code', 400);
        const userKey = { _id: deps.toUserId(String(pairing.userId)) };
        const user = await col('users').findOne(userKey);
        if (!user) throw new StudyError('bad_code', 400);
        const set: Record<string, unknown> = { 'study.lastPairedAt': now() };
        if (!user.study?.pairedAt) set['study.pairedAt'] = now();
        await col('users').updateOne(userKey, { $set: set });
        return { userId: String(pairing.userId), experimentId: String(pairing.experimentId) };
    };

    // ── For the researcher (admin routes only) ────────────────────────────────────────────

    const webJoins = async () => {
        const armIds = new Set((await deps.listArms()).map((arm) => arm.id));
        const joins = await col('prolific_joins').find({}).toArray();
        return joins.filter((join: any) => armIds.has(String(join.experimentId)));
    };

    const studyUsers = () =>
        col('users')
            .find({ 'prolific.pid': { $exists: true } })
            .toArray();

    /** Every answer of every participant, one row per answer. */
    const exportAnswers = async (): Promise<ExportRow[]> => {
        const [docs, users] = await Promise.all([responses().find({}).toArray(), studyUsers()]);
        const userIdByPid: Record<string, string> = {};
        for (const user of users) if (user.prolific?.pid) userIdByPid[user.prolific.pid] = String(user._id);
        const order = ['consent', ...getWaves().map((wave) => wave.id)];
        return docs
            .sort(
                (a: any, b: any) =>
                    String(a.pid).localeCompare(String(b.pid)) || order.indexOf(a.wave) - order.indexOf(b.wave),
            )
            .flatMap((doc: any) => answerRows(doc, userIdByPid));
    };

    /** Where each participant is: consent, account, app connected, questionnaires sent in. */
    const overview = async (): Promise<OverviewRow[]> => {
        const [joins, users, docs] = await Promise.all([webJoins(), studyUsers(), responses().find({}).toArray()]);
        return overviewRows(joins, users, docs, now());
    };

    return {
        enter,
        state,
        consent,
        openWave,
        savePage,
        submitWave,
        createPairing,
        exchangePairing,
        exportAnswers,
        overview,
    };
};

export type StudySiteService = ReturnType<typeof createStudySiteService>;
