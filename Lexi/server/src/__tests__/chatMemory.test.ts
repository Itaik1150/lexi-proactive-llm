/**
 * M2 / M3 (docs/REVIEW.md, D15, D34): the chat prompt carries today's date and the participant's
 * memory document, identically for every condition.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    MemoryDocument,
    STUDY_TIMEZONE,
    buildMemorySection,
    buildProactiveSection,
    composeSystemPrompt,
    formatDay,
    studyDay,
    timing,
    todayLine,
} from '../services/chatMemoryPrompt';

const NOW = new Date('2026-10-26T12:00:00Z');
const TODAY = '2026-10-26';
const PERSONA = 'You are Lexi, an empathetic AI companion.';

const DOCUMENT: MemoryDocument = {
    version: 4,
    about: [
        { id: 'a1', text: 'Has a dog called Rex.' },
        { id: 'a2', text: 'Studies biology.' },
    ],
    items: [
        { id: 't3', kind: 'ongoing', status: 'open', text: 'The user is looking for a flat.', last_said: '2026-10-24' },
        { id: 't4', kind: 'event', status: 'open', text: 'The user has a big exam and is nervous.', date: '2026-10-27', last_said: '2026-10-26' },
        { id: 't5', kind: 'event', status: 'settled', text: 'The user went to a concert and loved it.', date: '2026-10-23', last_said: '2026-10-24' },
        { id: 't6', kind: 'event', status: 'open', text: 'The user visits their sister Maya.', date: '2026-10-31', last_said: '2026-10-25' },
        { id: 't7', kind: 'ongoing', status: 'settled', text: 'The user finished a group project.', last_said: '2026-10-25' },
        { id: 't8', kind: 'event', status: 'open', text: 'The user has a dentist appointment.', date: '2026-10-26', last_said: '2026-10-25' },
    ],
};

const lines = (text: string, heading: string): string[] => {
    const all = text.split('\n');
    const start = all.indexOf(heading);
    const out: string[] = [];
    for (let i = start + 1; i < all.length && all[i].startsWith('- '); i++) out.push(all[i]);
    return out;
};

test('dates are written out in full and in UTC', () => {
    assert.equal(formatDay('2026-10-26'), 'Monday 26 October 2026');
    assert.equal(formatDay(new Date('2026-12-31T23:59:00Z')), 'Thursday 31 December 2026');
    assert.equal(formatDay('not a date'), '');
    assert.equal(formatDay(undefined), '');
    assert.equal(todayLine(NOW), 'Today is Monday 26 October 2026.');
});

test('the words for time are worked out from the dates, on the day they are read', () => {
    assert.deepEqual(
        ['2026-10-26', '2026-10-27', '2026-10-25', '2026-10-29', '2026-10-23'].map((d) => timing(d, TODAY)),
        ['today', 'tomorrow', 'yesterday', 'in 3 days', '3 days ago'],
    );
    assert.equal(timing(undefined, TODAY), '');
    assert.equal(timing('soon', TODAY), '');
});

test('lasting facts and ongoing topics are listed, with when the person last talked about them', () => {
    const text = buildMemorySection(DOCUMENT, TODAY);
    assert.deepEqual(lines(text, 'About them:'), ['- Has a dog called Rex.', '- Studies biology.']);
    assert.deepEqual(lines(text, 'Going on in their life:'), [
        '- The user is looking for a flat. (they last talked about it 2 days ago)',
    ]);
});

test('what is coming up and what already happened are separated by today, each with its timing', () => {
    const text = buildMemorySection(DOCUMENT, TODAY);
    assert.deepEqual(lines(text, 'Coming up:'), [
        '- Monday 26 October, today: The user has a dentist appointment.',
        '- Tuesday 27 October, tomorrow: The user has a big exam and is nervous.',
        '- Saturday 31 October, in 5 days: The user visits their sister Maya.',
    ]);
    assert.deepEqual(lines(text, 'Earlier (oldest first):'), [
        '- Friday 23 October, 3 days ago: The user went to a concert and loved it.',
        '- mentioned yesterday: The user finished a group project.',
    ]);
});

test('the same document read a day later says "today" where it said "tomorrow"', () => {
    const later = buildMemorySection(DOCUMENT, '2026-10-27');
    assert.ok(later.includes('- Tuesday 27 October, today: The user has a big exam and is nervous.'));
    assert.ok(later.includes('- Monday 26 October, yesterday: The user has a dentist appointment.'));
    assert.ok(!later.includes('tomorrow: The user has a big exam'));
});

test('nothing to remember gives no memory section at all', () => {
    assert.equal(buildMemorySection(undefined, TODAY), '');
    assert.equal(buildMemorySection({}, TODAY), '');
    assert.equal(buildMemorySection({ about: [{ id: 'a1', text: '  ' }], items: [{ id: 't1' }] }, TODAY), '');
});

test('an item without usable dates is still shown, not lost', () => {
    const text = buildMemorySection(
        { items: [{ id: 't1', kind: 'event', text: 'The user went hiking.', date: null }, { id: 't2', text: 'The user likes tea.' }] },
        TODAY,
    );
    assert.ok(text.includes('- The user went hiking.'));
    assert.ok(text.includes('- The user likes tea.'));
});

test('the memory section tells the model not to invent past events', () => {
    const text = buildMemorySection(DOCUMENT, TODAY);
    assert.ok(text.includes('never invent or guess past events'));
    assert.ok(text.includes('Do not say that you read notes'));
});

test('what Lexi asked in notifications is not part of the chat memory', () => {
    // The record of questions exists only for participants who get Affective notifications; the builder
    // does not take it, so the chat memory is the same kind of thing in every condition.
    assert.equal(buildMemorySection.length, 2);
    const withAsks = { ...DOCUMENT, document_asks: [{ ask_id: 'k', item_id: 't3', on: TODAY, phase: 'ongoing' }] } as MemoryDocument;
    assert.equal(buildMemorySection(withAsks, TODAY), buildMemorySection(DOCUMENT, TODAY));
});

test('M3: Reactive, Standard and Affective participants get exactly the same chat prompt', () => {
    // The builder has no condition parameter; the same stored document must give the same prompt.
    const participants = ['reactive', 'generic', 'affective'].map((group) => ({ group, document: { ...DOCUMENT } }));
    const prompts = participants.map((p) => composeSystemPrompt({ persona: PERSONA, now: NOW, document: p.document }));
    assert.equal(prompts[0], prompts[1]);
    assert.equal(prompts[1], prompts[2]);
    for (const item of DOCUMENT.items || []) assert.ok(prompts[0].includes(String(item.text)));
    assert.ok(prompts[0].startsWith(PERSONA));
    assert.ok(prompts[0].includes('Today is Monday 26 October 2026.'));
});

test('the memory behind a notification is an addition to the same prompt, not a replacement', () => {
    const plain = composeSystemPrompt({ persona: PERSONA, now: NOW, document: DOCUMENT });
    const fromNotification = composeSystemPrompt({
        persona: PERSONA,
        now: NOW,
        document: DOCUMENT,
        proactive: {
            memory: 'The user has a big exam and is nervous.',
            transcript: 'User: Have a big exam tomorrow, very nervous',
            sharedOn: '2026-10-26',
            whenDate: '2026-10-27',
        },
    });
    assert.ok(fromNotification.startsWith(plain));
    assert.ok(fromNotification.includes('"The user has a big exam and is nervous."'));
    assert.ok(fromNotification.includes('told you this on Monday 26 October 2026'));
    assert.ok(fromNotification.includes('Its date: Tuesday 27 October 2026.'));
    assert.ok(fromNotification.includes('Have a big exam tomorrow, very nervous'));
});

test('a notification sent before the document existed keeps its own wording of the time', () => {
    const text = buildProactiveSection({
        memory: 'The user has a big exam tomorrow.',
        transcript: 'x',
        sharedOn: '2026-10-26',
        when: 'tomorrow',
        whenDate: '2026-10-27',
    });
    assert.ok(text.includes('they said: "tomorrow" (Tuesday 27 October 2026)'));
    assert.ok(!text.includes('Its date:'));
});

test('no proactive context gives no extra section', () => {
    assert.equal(buildProactiveSection(null), '');
    assert.equal(buildProactiveSection({ memory: '', transcript: 'x' }), '');
});

test('today is stated even when there is no memory yet', () => {
    const text = composeSystemPrompt({ persona: PERSONA, now: NOW });
    assert.equal(text, `${PERSONA}\n\nToday is Monday 26 October 2026.`);
});

// ── I5: the study runs on UK time ────────────────────────────────────────────

test('the chat states today in UK time, also late in the evening in summer time', () => {
    assert.equal(STUDY_TIMEZONE, 'Europe/London');
    // 23:30 UTC on 1 July is already 2 July in Britain (BST)
    assert.equal(studyDay(new Date('2026-07-01T23:30:00Z')), '2026-07-02');
    assert.equal(todayLine(new Date('2026-07-01T23:30:00Z')), 'Today is Thursday 2 July 2026.');
    // in winter UK time equals UTC
    assert.equal(studyDay(new Date('2026-11-12T23:30:00Z')), '2026-11-12');
});

test('the timing in the memory follows the UK day, not the server clock', () => {
    // 23:30 UTC on 1 July is 2 July in Britain: an event on 2 July is "today"
    const text = composeSystemPrompt({
        persona: PERSONA,
        now: new Date('2026-07-01T23:30:00Z'),
        document: { items: [{ id: 't1', kind: 'event', status: 'open', text: 'The user has an interview.', date: '2026-07-02' }] },
    });
    assert.ok(text.includes('- Thursday 2 July, today: The user has an interview.'));
});
