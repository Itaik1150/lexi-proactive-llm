/**
 * Which of the participant's own notifications a check-in asks about
 * (docs/QUESTIONNAIRE_SITE_PLAN.md, section 8).
 *
 * From the notifications that were really sent since the previous questionnaire: the most recent one
 * the participant replied to, and the most recent one they neither tapped nor replied to. A
 * notification that an earlier questionnaire already showed is never shown again. Only the text that
 * arrived on the phone is used, never anything from the memory.
 */
import { STUDY_TIMEZONE } from './waves';

export interface SentNotification {
    attempt_id?: string;
    timestamp: Date | string;
    generated_message?: string;
    tapped_at?: Date | string | null;
    first_reply_at?: Date | string | null;
}

export interface PickedNotification {
    attemptId: string;
    text: string;
    sentAt: Date;
}

export interface Picked {
    answered: PickedNotification | null;
    unanswered: PickedNotification | null;
}

const toPicked = (row: SentNotification): PickedNotification => ({
    attemptId: String(row.attempt_id),
    text: String(row.generated_message).trim(),
    sentAt: new Date(row.timestamp),
});

export const pickNotifications = (rows: SentNotification[], alreadyShown: string[] = []): Picked => {
    const seen = new Set(alreadyShown);
    const usable = rows
        .filter(
            (row) =>
                row.attempt_id && !seen.has(String(row.attempt_id)) && String(row.generated_message || '').trim(),
        )
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    const answered = usable.find((row) => !!row.first_reply_at);
    const unanswered = usable.find((row) => !row.first_reply_at && !row.tapped_at);
    return {
        answered: answered ? toPicked(answered) : null,
        unanswered: unanswered ? toPicked(unanswered) : null,
    };
};

/** "Tuesday at 14:32", in the study's time zone. */
export const whenText = (moment: Date | string, timeZone: string = STUDY_TIMEZONE): string => {
    const date = new Date(moment);
    const day = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long' }).format(date);
    const time = new Intl.DateTimeFormat('en-GB', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).format(date);
    return `${day} at ${time}`;
};
