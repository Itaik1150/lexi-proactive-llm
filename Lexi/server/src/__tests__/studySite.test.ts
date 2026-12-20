/**
 * The participant's path on the study site (docs/QUESTIONNAIRE_SITE_PLAN.md): from the Prolific link
 * to the app, the check-ins, and what must never leak. An in-memory database stands in for MongoDB.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completionCodes, sendsNotifications } from '../study/studySite.defaults';
import { Arm, createStudySiteService, normalisePairingCode, StudyError } from '../study/studySite.service';
import { EXPORT_COLUMNS, answerRows, toCsv } from '../study/studyExport';
import { makeDb } from './fakeDb';

const PID_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const PID_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const EXP_REACTIVE = '111111111111111111111111';
const EXP_PROACTIVE = '222222222222222222222222';
const CODES = { baseline: 'CODE-START', checkin1: 'CODE-C1', end: 'CODE-END' };

const setup = (options: { arms?: Arm[]; logs?: any[] } = {}) => {
    const arms: Arm[] = options.arms || [
        { id: EXP_REACTIVE, notifications: false, codes: CODES },
        { id: EXP_PROACTIVE, notifications: true, codes: CODES },
    ];
    const { db, cols } = makeDb(
        ['users', 'prolific_joins', 'study_responses', 'study_pairings', 'proactive_logs'],
        {
            proactive_logs: options.logs || [],
        },
    );
    const clock = { now: new Date('2027-01-11T10:00:00Z') };
    let accounts = 0;
    const service = createStudySiteService({
        getDb: () => db,
        listArms: async () => arms,
        getArm: async (id) => arms.find((a) => a.id === id) || null,
        createAccount: async (experimentId, details, prolific) => {
            if (cols.users.docs.some((u) => u.username === details.nickname)) {
                throw Object.assign(new Error('duplicate'), { code: 11000 });
            }
            const _id = `user-${++accounts}`;
            cols.users.docs.push({
                _id,
                experimentId,
                username: details.nickname,
                age: details.age,
                createdAt: clock.now,
                prolific,
            });
            return _id;
        },
        toUserId: (id) => id,
        now: () => clock.now,
        random: () => 0,
    });
    return { service, cols, clock, arms };
};

const fail = async (promise: Promise<unknown>, code: string) =>
    assert.rejects(promise, (error: any) => error instanceof StudyError && error.code === code);

/** Answers every question of a page with the lowest valid value. */
const answerPage = (page: any, overrides: Record<string, unknown> = {}) => {
    const answers: Record<string, unknown> = {};
    for (const block of page.blocks) {
        for (const item of block.items) {
            const s = item.scale;
            const lowest =
                s.type === 'likert'
                    ? 1
                    : s.type === 'number' || s.type === 'slider'
                      ? s.min
                      : s.type === 'choice'
                        ? s.options[0].value
                        : 'because';
            answers[item.key] = overrides[item.key] ?? lowest;
        }
    }
    return answers;
};

const completeWave = async (service: any, pid: string, wave: string, overrides: Record<string, unknown> = {}) => {
    const opened = await service.openWave(pid, wave);
    for (const page of opened.pages) await service.savePage(pid, wave, page.id, answerPage(page, overrides));
    return service.submitWave(pid, wave);
};

const register = async (service: any, pid: string, nickname: string) => {
    await service.enter({ pid }, '81.2.3.4');
    await service.consent(pid, true);
    return completeWave(service, pid, 'baseline', { nickname, age: 30 });
};

test('which conditions send notifications, and their completion codes', () => {
    const exp = (enabled: boolean, weights: any) =>
        ({ experimentFeatures: { proactiveSettings: { enabled, heuristicWeights: weights } } }) as any;
    assert.equal(sendsNotifications(exp(true, { affective: 100, reactive: 0 })), true);
    assert.equal(sendsNotifications(exp(true, { generic: 100, reactive: 0 })), true);
    assert.equal(sendsNotifications(exp(true, { affective: 0, generic: 0, reactive: 100 })), false);
    assert.equal(sendsNotifications(exp(false, { affective: 100 })), false);
    assert.deepEqual(
        completionCodes({
            completionCodes: { checkin1: ' C1 ' },
            onboardingCompletionCode: 'ON',
            finalCompletionCode: 'FIN',
        }),
        { checkin1: 'C1', baseline: 'ON', end: 'FIN' },
    );
});

test('a participant is assigned once and keeps their condition', async () => {
    const { service, cols } = setup();
    await service.enter({ pid: PID_A, studyId: 'c'.repeat(24) }, '81.2.3.4');
    const first = cols.prolific_joins.docs[0].experimentId;
    await service.enter({ pid: PID_A }, '10.0.0.1');
    assert.equal(cols.prolific_joins.docs.length, 1);
    assert.equal(cols.prolific_joins.docs[0].experimentId, first);
    // the next participant goes to the other, emptier condition
    await service.enter({ pid: PID_B }, '81.2.3.5');
    assert.notEqual(cols.prolific_joins.docs[1].experimentId, first);
    await fail(service.state('c'.repeat(24)), 'no_session');
});

test('nobody is assigned when no experiment is in web mode', async () => {
    const { service } = setup({ arms: [] });
    await fail(service.enter({ pid: PID_A }, '81.2.3.4'), 'study_closed');
});

test('from the link to the app: consent, baseline, account, one-time code', async () => {
    const { service, cols } = setup();
    await service.enter({ pid: PID_A }, '81.2.3.4');
    assert.deepEqual((await service.state(PID_A)).next, { step: 'consent' });
    await fail(service.openWave(PID_A, 'baseline'), 'consent_needed');
    await fail(service.consent(PID_A, 'yes'), 'consent_needed');
    assert.deepEqual((await service.consent(PID_A, true)).next, { step: 'wave', wave: 'baseline' });

    const opened = await service.openWave(PID_A, 'baseline', 'desktop');
    assert.deepEqual(
        opened.pages.map((p) => p.id),
        ['ddi', 'reactance', 'uls', 'privacy', 'about_you'],
    );
    assert.equal(opened.title, 'A few questions about you');

    // a page is saved only when complete and valid
    const ddi = opened.pages[0];
    const partial = answerPage(ddi);
    delete partial.ddi_3;
    await fail(service.savePage(PID_A, 'baseline', 'ddi', partial), 'invalid_answers');
    await fail(service.savePage(PID_A, 'baseline', 'ddi', { ...answerPage(ddi), ddi_1: 9 }), 'invalid_answers');
    await fail(
        service.savePage(PID_A, 'baseline', 'ddi', { ...answerPage(ddi), other_key: 1 }),
        'invalid_answers',
    );
    await fail(service.savePage(PID_A, 'baseline', 'nope', {}), 'unknown_page');
    await service.savePage(PID_A, 'baseline', 'ddi', answerPage(ddi, { ddi_1: 5 }));

    // leaving and coming back: the answers and the finished pages are still there
    const again = await service.openWave(PID_A, 'baseline');
    assert.equal(again.answers.ddi_1, 5);
    assert.deepEqual(again.completed, ['ddi']);
    await fail(service.submitWave(PID_A, 'baseline'), 'incomplete');

    for (const page of opened.pages.slice(1, 4))
        await service.savePage(PID_A, 'baseline', page.id, answerPage(page));
    const account = opened.pages[4];
    const withName = (nickname: string, age: number) => answerPage(account, { nickname, age });
    await fail(service.savePage(PID_A, 'baseline', 'about_you', withName('<b>x</b>', 30)), 'nickname_invalid');
    await fail(service.savePage(PID_A, 'baseline', 'about_you', withName('Sam', 12)), 'invalid_answers');
    await service.savePage(PID_A, 'baseline', 'about_you', withName('Sam', 30));

    const after = await service.submitWave(PID_A, 'baseline');
    assert.equal(after.account, true);
    assert.deepEqual(after.next, { step: 'app' });
    assert.equal(cols.users.docs.length, 1);
    assert.equal(cols.users.docs[0].username, 'Sam');
    assert.equal(cols.users.docs[0].prolific.pid, PID_A);
    assert.equal(cols.prolific_joins.docs[0].claimedBy, 'user-1');
    const stored = cols.study_responses.docs.find((d) => d.wave === 'baseline');
    assert.equal(stored.version, 1);
    assert.equal(stored.device, 'desktop');
    assert.equal(Object.keys(stored.answers).length, 37);
    assert.ok(stored.submittedAt);

    // submitting again changes nothing, and a finished questionnaire cannot be reopened or rewritten
    await service.submitWave(PID_A, 'baseline');
    assert.equal(cols.users.docs.length, 1);
    assert.equal((await service.openWave(PID_A, 'baseline')).pages.length, 0);
    await fail(service.savePage(PID_A, 'baseline', 'ddi', answerPage(ddi)), 'wave_done');

    // the first completion code needs the app to be opened with a code from the site
    assert.equal((await service.state(PID_A)).waves[0].code, undefined);
    const { code } = await service.createPairing(PID_A);
    assert.match(code, /^[A-Z2-9]{8}$/);
    assert.deepEqual(await service.exchangePairing(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `), {
        userId: 'user-1',
        experimentId: cols.prolific_joins.docs[0].experimentId,
    });
    await fail(service.exchangePairing(code), 'bad_code'); // single use
    const paired = await service.state(PID_A);
    assert.equal(paired.paired, true);
    assert.equal(paired.waves[0].code, 'CODE-START');
    assert.deepEqual(paired.next, { step: 'idle' });
});

test('one-time codes: a new one cancels the old one, and they expire after 48 hours', async () => {
    const { service, clock } = setup();
    await register(service, PID_A, 'Sam');
    const first = await service.createPairing(PID_A);
    const second = await service.createPairing(PID_A);
    await fail(service.exchangePairing(first.code), 'bad_code');
    clock.now = new Date(clock.now.getTime() + 49 * 60 * 60 * 1000);
    await fail(service.exchangePairing(second.code), 'bad_code');
    await fail(service.exchangePairing('nonsense'), 'bad_code');
    assert.equal(normalisePairingCode(' ab-cd 23 '), 'ABCD23');

    const { service: fresh } = setup();
    await fresh.enter({ pid: PID_B }, '81.2.3.4');
    await fail(fresh.createPairing(PID_B), 'no_account'); // no account before the baseline is done
});

test('a nickname that is taken is refused', async () => {
    const { service } = setup();
    await register(service, PID_A, 'Sam');
    await service.enter({ pid: PID_B }, '81.2.3.5');
    await service.consent(PID_B, true);
    const opened = await service.openWave(PID_B, 'baseline');
    const account = opened.pages.find((p) => p.type === 'account');
    const taken = answerPage(account, { nickname: 'Sam', age: 40 });
    await fail(service.savePage(PID_B, 'baseline', 'about_you', taken), 'nickname_taken');
});

test('check-ins: closed before their day, open on it, missed when the next one opens', async () => {
    const { service, clock } = setup();
    await register(service, PID_A, 'Sam'); // day 1 = 11 January
    let state = await service.state(PID_A);
    const view = (id: string) => state.waves.find((w) => w.id === id);
    assert.equal(view('checkin1').state, 'not_open');
    assert.equal(view('checkin1').opensOn, 'Thursday 14 January');
    assert.equal((await service.openWave(PID_A, 'checkin1')).pages.length, 0);
    await fail(service.savePage(PID_A, 'checkin1', 'uls', {}), 'wave_not_open');

    clock.now = new Date('2027-01-14T08:00:00Z'); // day 4
    state = await completeWave(service, PID_A, 'checkin1');
    assert.equal(view('checkin1').state, 'done');
    assert.equal(view('checkin1').code, 'CODE-C1');

    clock.now = new Date('2027-01-21T08:00:00Z'); // day 11: check-in 2 (day 7) was missed, check-in 3 is open
    state = await service.state(PID_A);
    assert.equal(view('checkin2').state, 'closed');
    assert.equal(view('checkin2').code, undefined);
    assert.equal(view('checkin3').state, 'open');
    await fail(service.submitWave(PID_A, 'checkin2'), 'wave_closed');
    await fail(service.openWave(PID_A, 'checkin9'), 'unknown_wave');
});

test('the notification questions: proactive participants only, their own messages, never twice', async () => {
    const at = (iso: string) => new Date(iso);
    const sent = (attempt_id: string, when: string, generated_message: string, extra: object = {}) => ({
        user_id: 'user-1',
        status: 'sent',
        attempt_id,
        timestamp: at(when),
        generated_message,
        ...extra,
    });
    const logs = [
        sent('n1', '2027-01-12T10:00:00Z', 'How did the interview go?', {
            first_reply_at: at('2027-01-12T10:20:00Z'),
        }),
        sent('n2', '2027-01-13T15:00:00Z', 'Thinking of you today.'),
        { ...sent('n3', '2027-01-13T16:00:00Z', ''), status: 'reactive' },
        { ...sent('n4', '2027-01-13T17:00:00Z', 'Not yours'), user_id: 'someone-else' },
    ];
    const { service, clock, cols } = setup({
        arms: [{ id: EXP_PROACTIVE, notifications: true, codes: {} }],
        logs,
    });
    await register(service, PID_A, 'Sam');
    clock.now = new Date('2027-01-14T08:00:00Z');
    const opened = await service.openWave(PID_A, 'checkin1');
    assert.deepEqual(
        opened.pages.map((p) => p.id),
        ['uls', 'notifications'],
    );
    const { blocks } = opened.pages[1];
    assert.equal(blocks.length, 2);
    assert.deepEqual(blocks[0].message, { text: 'How did the interview go?', when: 'Tuesday at 10:00' });
    assert.deepEqual(blocks[1].message, { text: 'Thinking of you today.', when: 'Wednesday at 15:00' });
    assert.deepEqual(
        blocks[0].items.map((i) => i.key),
        ['notif_answered_why', 'notif_answered_timing', 'notif_answered_personal', 'notif_answered_relevant'],
    );
    assert.ok(!JSON.stringify(opened).includes('Not yours'));
    await completeWave(service, PID_A, 'checkin1');
    const stored = cols.study_responses.docs.find((d) => d.wave === 'checkin1');
    assert.equal(stored.shown.notifications.answered.attemptId, 'n1');
    assert.equal(stored.shown.notifications.unanswered.attemptId, 'n2');
    assert.equal(stored.answers.notif_unanswered_why, 'because');

    // the next check-in: nothing new was sent, so the page is skipped and the old messages are not repeated
    clock.now = new Date('2027-01-17T08:00:00Z');
    assert.deepEqual(
        (await service.openWave(PID_A, 'checkin2')).pages.map((p) => p.id),
        ['uls'],
    );

    // a condition without notifications never gets the page
    const other = setup({ arms: [{ id: EXP_REACTIVE, notifications: false, codes: {} }], logs });
    await register(other.service, PID_A, 'Sam');
    other.clock.now = new Date('2027-01-14T08:00:00Z');
    assert.deepEqual(
        (await other.service.openWave(PID_A, 'checkin1')).pages.map((p) => p.id),
        ['uls'],
    );
});

test('nothing sent to a participant names their condition, and answers stay with their owner', async () => {
    const { service, clock } = setup();
    await register(service, PID_A, 'Sam');
    await service.enter({ pid: PID_B }, '81.2.3.5');
    await service.consent(PID_B, true);
    const mine = await service.openWave(PID_B, 'baseline');
    assert.deepEqual(mine.answers, {});
    clock.now = new Date('2027-01-14T08:00:00Z');
    const sent = JSON.stringify([await service.state(PID_A), await service.openWave(PID_A, 'checkin1'), mine]);
    for (const secret of [
        EXP_REACTIVE,
        EXP_PROACTIVE,
        'experimentId',
        'notifications":',
        'reactive',
        'proactive',
        'affective',
    ]) {
        assert.ok(!sent.includes(secret), `"${secret}" must not be sent to a participant`);
    }
});

test('the researcher export: one row per answer, scored values, the notification asked about', async () => {
    const sentAt = new Date('2027-01-13T09:00:00Z');
    const { service, cols, clock, arms } = setup({
        arms: [{ id: EXP_PROACTIVE, notifications: true, codes: CODES }],
    });
    await register(service, PID_A, 'Sam');
    const user = cols.users.docs[0];
    cols.proactive_logs.docs.push({
        user_id: String(user._id),
        status: 'sent',
        attempt_id: 'attempt-1',
        timestamp: sentAt,
        generated_message: 'Hi Sam, how was the interview?',
        first_reply_at: new Date('2027-01-13T09:05:00Z'),
    });
    clock.now = new Date('2027-01-14T10:00:00Z'); // study day 4: the first check-in
    await completeWave(service, PID_A, 'checkin1', { notif_answered_why: '=SUM(1,2) it, "was" nice' });
    assert.equal(arms.length, 1);

    const rows = await service.exportAnswers();
    const of = (wave: string, item: string) => rows.find((r) => r.wave === wave && r.item === item);

    // consent first, then the waves in study order
    assert.equal(rows[0].wave, 'consent');
    assert.equal(rows[0].value, 'agreed');
    assert.equal(rows[0].user_id, String(user._id));
    assert.deepEqual([...new Set(rows.map((r) => r.wave))], ['consent', 'baseline', 'checkin1']);

    // a reverse-scored item keeps what was chosen and gets the scored value next to it
    const reversed = of('baseline', 'ddi_2');
    assert.equal(reversed.value, 1);
    assert.equal(reversed.value_scored, 7);
    assert.equal(reversed.reverse, 1);
    assert.equal(reversed.instrument, 'Distress Disclosure Index');
    const plain = of('baseline', 'ddi_1');
    assert.equal(plain.value, 1);
    assert.equal(plain.value_scored, '');
    assert.equal(of('baseline', 'age').value, 30);
    assert.equal(of('baseline', 'ddi_1').study_day, 1);

    // a question about a notification names the notification that was shown
    const why = of('checkin1', 'notif_answered_why');
    assert.equal(why.notification_attempt_id, 'attempt-1');
    assert.equal(why.notification_sent_at, sentAt.toISOString());
    assert.equal(why.study_day, 4);
    assert.equal(of('checkin1', 'uls_1').notification_attempt_id, '');

    // the file: a header, one line per row, text that cannot become a spreadsheet formula
    const csv = toCsv(rows);
    const lines = csv.trim().split('\r\n');
    assert.equal(lines[0], EXPORT_COLUMNS.join(','));
    assert.equal(lines.length, rows.length + 1);
    assert.ok(csv.includes('" =SUM(1,2) it, ""was"" nice"'));

    // the overview: one row per participant with what is in
    const [row] = await service.overview();
    assert.equal(row.prolificId, PID_A);
    assert.equal(row.username, 'Sam');
    assert.equal(row.studyDay, 4);
    assert.ok(row.consentAt && row.accountAt);
    assert.equal(row.appConnectedAt, '');
    assert.ok(row.waves.baseline && row.waves.checkin1);
    assert.equal(row.waves.checkin2, '');
    assert.equal(row.waves.end, '');
});

test('the export keeps an answer whose item left the questionnaire file', () => {
    const rows = answerRows({
        pid: PID_B,
        wave: 'baseline',
        questionnaire: 'baseline',
        version: 1,
        answers: { ddi_1: 4, an_old_item: 2 },
    });
    assert.deepEqual(
        rows.map((r) => [r.item, r.value, r.page]),
        [
            ['ddi_1', 4, 'ddi'],
            ['an_old_item', 2, ''],
        ],
    );
});

test('two requests at the same moment leave one record, and a real database error is still an error', async () => {
    const { service, cols } = setup();
    await service.enter({ pid: PID_A }, '81.2.3.4');
    const real = cols.study_responses.updateOne;
    let refused = 0;
    // The other request got there first: the record exists and the unique index refuses this write.
    cols.study_responses.updateOne = async (filter: any, update: any, options: any = {}) => {
        const result = await real(filter, update, options);
        if (options.upsert) {
            refused += 1;
            throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
        }
        return result;
    };
    await service.consent(PID_A, true);
    const opened = await service.openWave(PID_A, 'baseline');
    assert.ok(opened.pages.length > 0);
    assert.equal(refused, 2);
    assert.equal(cols.study_responses.docs.filter((d) => d.wave === 'consent').length, 1);
    assert.equal(cols.study_responses.docs.filter((d) => d.wave === 'baseline').length, 1);

    await service.enter({ pid: PID_B }, '81.2.3.5');
    cols.study_responses.updateOne = async () => {
        throw Object.assign(new Error('database is down'), { code: 91 });
    };
    await assert.rejects(service.consent(PID_B, true), /database is down/);
});
