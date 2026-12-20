import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RESUME_WINDOW_MINUTES, conversationToResume } from '../services/conversationResume';
import { isWebStudy } from '../study/webMode';

const now = new Date('2026-12-21T12:00:00Z');
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60 * 1000);

test('web mode is on only when the experiment says so', () => {
    assert.equal(isWebStudy({ questionnaireMode: 'web' }), true);
    assert.equal(isWebStudy({ questionnaireMode: 'app' }), false);
    assert.equal(isWebStudy({}), false);
    assert.equal(isWebStudy(undefined), false);
    assert.equal(isWebStudy(null), false);
});

test('the app reopens a conversation only while it is the same sitting', () => {
    // written in a few minutes ago, not finished: reopen it
    assert.equal(
        conversationToResume({ _id: 'c1', isFinished: false, lastMessageDate: minutesAgo(5) }, now),
        'c1',
    );
    assert.equal(
        conversationToResume(
            { _id: 'c1', isFinished: false, lastMessageDate: minutesAgo(RESUME_WINDOW_MINUTES) },
            now,
        ),
        'c1',
    );
    // finished with the button: a new one
    assert.equal(conversationToResume({ _id: 'c1', isFinished: true, lastMessageDate: minutesAgo(1) }, now), null);
    // quiet for longer than the engine waits before it summarises: a new one
    assert.equal(
        conversationToResume(
            { _id: 'c1', isFinished: false, lastMessageDate: minutesAgo(RESUME_WINDOW_MINUTES + 1) },
            now,
        ),
        null,
    );
    // no conversation yet, or a record without a usable date
    assert.equal(conversationToResume(null, now), null);
    assert.equal(conversationToResume({ _id: 'c1' }, now), null);
    assert.equal(conversationToResume({ _id: 'c1', lastMessageDate: 'not a date' }, now), null);
    // a date in the future (clock difference) is not trusted
    assert.equal(conversationToResume({ _id: 'c1', lastMessageDate: minutesAgo(-10) }, now), null);
});

test('the resume limit equals the engine inactivity limit', () => {
    // INACTIVITY_MINUTES in logic-python/services/memory_pipeline.py; change both together.
    assert.equal(RESUME_WINDOW_MINUTES, 30);
});
