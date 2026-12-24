/**
 * The study site's building blocks (docs/QUESTIONNAIRE_SITE_PLAN.md): the questionnaire definitions,
 * when a wave can be answered, which notifications a check-in asks about, and the study token.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import {
    attentionResults,
    checkPageAnswers,
    checkQuestionnaire,
    cleanValue,
    getQuestionnaire,
    itemsOf,
    listQuestionnaires,
    pagesFor,
    publicPage,
    Questionnaire,
    scoredAnswers,
    shuffledKeys,
} from '../study/definitions';
import { pickNotifications, whenText } from '../study/notificationReview';
import { readStudySession, signStudySession } from '../study/session';
import { closesOnDay, dateOfStudyDay, getWaves, studyDayOf, waveState } from '../study/waves';

process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || 'test-secret';

// ── definitions ──────────────────────────────────────────────────────────────
test('the three questionnaires load, are valid, and keep the keys of the analysis', () => {
    const ids = listQuestionnaires().map((q) => q.id);
    assert.deepEqual(ids.sort(), ['baseline', 'checkin', 'end']);
    for (const q of listQuestionnaires()) assert.deepEqual(checkQuestionnaire(q), []);

    const keys = (id: string) => getQuestionnaire(id).pages.flatMap((p) => itemsOf(p).map((i) => i.key));
    const count = (id: string, prefix: string) => keys(id).filter((k) => k.startsWith(`${prefix}_`)).length;
    assert.equal(count('baseline', 'ddi'), 12);
    assert.equal(count('baseline', 'reactance'), 11);
    assert.equal(count('baseline', 'uls'), 8);
    assert.equal(count('baseline', 'privacy'), 3);
    assert.equal(count('end', 'disclosure'), 10);
    assert.equal(count('end', 'quality'), 7);
    assert.equal(count('end', 'warmth'), 3);
    assert.equal(count('end', 'surveillance'), 4);
    assert.equal(count('end', 'freedom'), 4);
    // the User Engagement Scale was removed on 23 Dec 2026 (REVIEW D35)
    assert.equal(count('end', 'engagement'), 0);
    assert.ok(keys('end').includes('agency') && keys('end').includes('experience'));
    // loneliness is asked with the same keys at the start and at the end
    for (const key of keys('baseline').filter((k) => /^uls_/.test(k))) assert.ok(keys('end').includes(key));
    // general privacy concern is asked at baseline only, as a covariate (REVIEW D36)
    assert.equal(count('end', 'privacy'), 0);
});

test('reverse-scored items are the published ones', () => {
    const reversed = (id: string) =>
        getQuestionnaire(id)
            .pages.flatMap((p) => itemsOf(p))
            .filter((i) => i.reverse)
            .map((i) => i.key);
    assert.deepEqual(reversed('baseline'), [
        'ddi_2',
        'ddi_4',
        'ddi_5',
        'ddi_8',
        'ddi_9',
        'ddi_10',
        'uls_3',
        'uls_6',
    ]);
    assert.deepEqual(reversed('end'), ['uls_3', 'uls_6']);
});

test('a participant never sees the instrument, its source, or which items are reversed', () => {
    const page = getQuestionnaire('baseline').pages.find((p) => p.id === 'uls');
    const shown = publicPage(page);
    const text = JSON.stringify(shown);
    for (const hidden of ['instrument', 'source', 'construct', 'reverse', 'Hays', 'Loneliness']) {
        assert.ok(!text.includes(hidden), `"${hidden}" must not reach the participant`);
    }
    // the stem makes every item a full sentence, as in the app
    assert.equal(
        shown.blocks[0].items[0].text,
        'In the last three days, how often did you feel a lack of companionship?',
    );
    assert.equal(shown.blocks[0].items[0].scale.type, 'likert');
});

test('a definition with a repeated key, a missing label or a bad scale is refused', () => {
    const likert = { type: 'likert', points: 5, labels: { '1': 'No', '5': 'Yes' } };
    const page = (items: any[], scale: any = likert) => ({
        id: 'p',
        instrument: 'I',
        source: 'S',
        construct: 'C',
        scale,
        items,
    });
    const q = (pages: any[]): Questionnaire => ({ id: 'q', version: 1, title: 't', intro: 'i', pages });
    const problems = (pages: any[]) => checkQuestionnaire(q(pages)).join();
    assert.deepEqual(checkQuestionnaire(q([page([{ key: 'a_1', text: 'x' }])])), []);
    assert.match(
        problems([
            page([
                { key: 'a_1', text: 'x' },
                { key: 'a_1', text: 'y' },
            ]),
        ]),
        /used twice/,
    );
    assert.match(problems([page([{ key: 'A 1', text: 'x' }])]), /bad item key/);
    assert.match(problems([page([{ key: 'a_1', text: 'x' }], { ...likert, labels: { '1': 'No' } })]), /label/);
    assert.match(problems([page([{ key: 'a_1', text: 'x' }], { ...likert, points: 12 })]), /2 to 9/);
    assert.match(problems([page([{ key: 'a_1', text: 'x' }], null)]), /no scale/);
});

test('answers are checked against the scale; unknown and missing keys are refused', () => {
    const likert = { type: 'likert' as const, points: 7, labels: { '1': 'a', '7': 'b' } };
    assert.equal(cleanValue(likert, 4), 4);
    assert.equal(cleanValue(likert, '4'), 4);
    for (const bad of [0, 8, 2.5, 'x', null, undefined, {}]) assert.equal(cleanValue(likert, bad), null);
    assert.equal(cleanValue({ type: 'number', min: 0, max: 100 }, '55'), 55);
    assert.equal(cleanValue({ type: 'number', min: 0, max: 100 }, 101), null);
    assert.equal(cleanValue({ type: 'text', minLength: 3, maxLength: 5 }, '  hey  '), 'hey');
    assert.equal(cleanValue({ type: 'text', minLength: 3, maxLength: 5 }, 'toolong'), null);
    const choice = {
        type: 'choice' as const,
        options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
        ],
    };
    assert.equal(cleanValue(choice, 'b'), 'b');
    assert.equal(cleanValue(choice, 'c'), null);

    const items = [
        { key: 'x_1', text: '', scale: likert },
        { key: 'x_2', text: '', scale: likert },
    ];
    assert.deepEqual(checkPageAnswers(items, { x_1: 1, x_2: '7' }), { ok: true, answers: { x_1: 1, x_2: 7 } });
    assert.equal(checkPageAnswers(items, { x_1: 1 }).ok, false);
    assert.equal(checkPageAnswers(items, { x_1: 1, x_2: 2, extra: 3 }).ok, false);
    assert.equal(checkPageAnswers(items, [1, 2]).ok, false);
});

test('reverse scoring, attention checks and item order', () => {
    const baseline = getQuestionnaire('baseline');
    assert.deepEqual(scoredAnswers(baseline, { ddi_1: 2, ddi_2: 2, uls_3: 7 }), {
        ddi_2_scored: 6,
        uls_3_scored: 1,
    });

    const withCheck: Questionnaire = {
        id: 'q',
        version: 1,
        title: 't',
        intro: 'i',
        pages: [
            {
                id: 'p',
                instrument: 'I',
                source: 'S',
                construct: 'C',
                scale: { type: 'likert', points: 5, labels: { '1': 'a', '5': 'b' } },
                items: [
                    { key: 'a_1', text: 'x' },
                    { key: 'check_1', text: 'Please choose 2', attention: { correct: 2 } },
                ],
            },
        ],
    };
    assert.deepEqual(attentionResults(withCheck, { a_1: 3, check_1: 2 }), { check_1: 'pass' });
    assert.deepEqual(attentionResults(withCheck, { a_1: 3, check_1: 5 }), { check_1: 'fail' });

    const page = baseline.pages[0];
    const shuffled = shuffledKeys(page, () => 0);
    assert.equal(shuffled.length, 12);
    assert.deepEqual([...shuffled].sort(), page.items.map((i) => i.key).sort());
    assert.deepEqual(
        publicPage(page, { order: shuffled }).blocks[0].items.map((i) => i.key),
        shuffled,
    );
});

test('the page about notifications is only for conditions that send them', () => {
    const checkin = getQuestionnaire('checkin');
    assert.deepEqual(
        pagesFor(checkin, { notifications: false }).map((p) => p.id),
        ['uls'],
    );
    assert.deepEqual(
        pagesFor(checkin, { notifications: true }).map((p) => p.id),
        ['uls', 'notifications'],
    );
});

// ── waves ────────────────────────────────────────────────────────────────────
test('study days are calendar days in London', () => {
    const made = new Date('2027-01-11T23:30:00Z'); // 23:30 in London (winter)
    assert.equal(studyDayOf(made, new Date('2027-01-11T23:59:00Z'), 'Europe/London'), 1);
    assert.equal(studyDayOf(made, new Date('2027-01-12T00:01:00Z'), 'Europe/London'), 2);
    assert.equal(studyDayOf(made, new Date('2027-01-14T09:00:00Z'), 'Europe/London'), 4);
    // summer time: 23:30 UTC is already the next day in London
    assert.equal(
        studyDayOf(new Date('2027-06-01T22:30:00Z'), new Date('2027-06-01T23:30:00Z'), 'Europe/London'),
        2,
    );
    assert.equal(dateOfStudyDay(made, 4, 'Europe/London'), 'Thursday 14 January');
});

test('a wave opens on its day, closes when the next one opens, and is answered once', () => {
    const waves = getWaves();
    const by = (id: string) => waves.find((w) => w.id === id);
    assert.deepEqual(
        waves.map((w) => w.opensOnDay),
        [1, 4, 7, 11, 14, 18, 21],
    );
    assert.equal(waveState(by('baseline'), waves, null, false), 'open');
    assert.equal(waveState(by('baseline'), waves, 30, false), 'open');
    assert.equal(waveState(by('checkin1'), waves, null, false), 'not_open');
    assert.equal(waveState(by('checkin1'), waves, 3, false), 'not_open');
    assert.equal(waveState(by('checkin1'), waves, 4, false), 'open');
    assert.equal(waveState(by('checkin1'), waves, 6, false), 'open');
    assert.equal(waveState(by('checkin1'), waves, 7, false), 'closed');
    assert.equal(waveState(by('checkin1'), waves, 7, true), 'done');
    assert.equal(closesOnDay(by('end'), waves), 28);
    assert.equal(waveState(by('end'), waves, 27, false), 'open');
    assert.equal(waveState(by('end'), waves, 28, false), 'closed');
});

// ── notifications to ask about ───────────────────────────────────────────────
test('the most recent answered and the most recent ignored notification are picked, never twice', () => {
    const at = (h: number) => new Date(Date.UTC(2027, 0, 12, h));
    const rows = [
        { attempt_id: 'old-answered', timestamp: at(9), generated_message: 'A', first_reply_at: at(10) },
        {
            attempt_id: 'new-answered',
            timestamp: at(15),
            generated_message: 'B',
            tapped_at: at(15),
            first_reply_at: at(16),
        },
        { attempt_id: 'tapped-only', timestamp: at(17), generated_message: 'C', tapped_at: at(18) },
        { attempt_id: 'ignored', timestamp: at(12), generated_message: 'D' },
        { attempt_id: 'empty', timestamp: at(19), generated_message: '  ' },
    ];
    const first = pickNotifications(rows);
    assert.equal(first.answered.attemptId, 'new-answered');
    assert.equal(first.unanswered.attemptId, 'ignored');
    const second = pickNotifications(rows, ['new-answered', 'ignored']);
    assert.equal(second.answered.attemptId, 'old-answered');
    assert.equal(second.unanswered, null);
    assert.deepEqual(pickNotifications([]), { answered: null, unanswered: null });
    assert.equal(whenText(new Date('2027-01-12T14:32:00Z'), 'Europe/London'), 'Tuesday at 14:32');
});

// ── identity ─────────────────────────────────────────────────────────────────
test('a study token names a Prolific id and is not a login', () => {
    const pid = 'a'.repeat(24);
    const token = signStudySession(pid);
    assert.equal(readStudySession(token), pid);
    assert.equal(readStudySession(`${token}x`), null);
    assert.equal(readStudySession(''), null);
    // a login token (account id, no "use") is not a study token, and a study token carries no account id
    assert.equal(readStudySession(jwt.sign({ id: 'someone' }, process.env.JWT_SECRET_KEY)), null);
    assert.equal((jwt.decode(token) as jwt.JwtPayload).id, undefined);
});
