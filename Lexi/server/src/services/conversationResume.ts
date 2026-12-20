/**
 * Which conversation the app reopens when a participant opens it without tapping a notification.
 *
 * Only the participant's most recent conversation is considered, and only while it is still "the
 * same sitting": not finished with the button and with a message in the last RESUME_WINDOW_MINUTES.
 * That is the same limit after which the engine treats a conversation as over and summarises it
 * (INACTIVITY_MINUTES in logic-python/services/memory_pipeline.py); keep the two numbers equal.
 * Anything older starts a new conversation, exactly as the "Start Conversation" button did.
 */
export const RESUME_WINDOW_MINUTES = 30;

export interface ConversationState {
    _id: unknown;
    isFinished?: boolean;
    lastMessageDate?: Date | string;
}

export const conversationToResume = (latest: ConversationState | null | undefined, now: Date): string | null => {
    if (!latest || latest.isFinished || !latest.lastMessageDate) return null;
    const last = new Date(latest.lastMessageDate).getTime();
    if (Number.isNaN(last)) return null;
    const age = now.getTime() - last;
    return age >= 0 && age <= RESUME_WINDOW_MINUTES * 60 * 1000 ? String(latest._id) : null;
};
