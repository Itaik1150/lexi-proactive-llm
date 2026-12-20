import mongoose from 'mongoose';
import { studyDay } from './study.service';

/**
 * Who is really taking part (docs/REVIEW.md P5): one row per participant of an experiment, for the
 * researcher's dashboard. Used to decide who has completed the study on Prolific.
 *
 * A conversation counts as "real" when the participant wrote at least one message in it (the
 * conversation a notification opens exists before the participant replies). A SESSION, the unit of the
 * study's participation requirement (protocol: at least 4 sessions in each week), is a conversation in
 * which the participant wrote at least MIN_SESSION_MESSAGES messages.
 *
 * The study runs two or three weeks (the experiment's studySettings.durationDays: 21 days = three
 * weeks). The third week's numbers are null for a two-week experiment.
 */

export const MIN_SESSION_MESSAGES = 8;
export const REQUIRED_SESSIONS_PER_WEEK = 4;

export interface ParticipationRow {
    username: string;
    prolificId: string | null;
    linkedBy: string | null;
    registeredAt: Date | string | undefined;
    day: number;
    conversations: number; // real conversations in total
    conversationsWeek1: number; // study days 1-7
    conversationsWeek2: number; // study days 8-14
    sessionsWeek1: number; // conversations with at least MIN_SESSION_MESSAGES participant messages, days 1-7
    sessionsWeek2: number; // the same, days 8-14
    conversationsWeek3: number | null; // study days 15-21 (null in a two-week study)
    sessionsWeek3: number | null; // the same, days 15-21
    weeks: number; // 2 or 3
    requirementMet: boolean; // at least REQUIRED_SESSIONS_PER_WEEK sessions in each week of the study
    finished: number; // closed with the Finish button
    surveysAfterConversation: number; // post-conversation survey answered
    lastActive: Date | string | null;
    notificationsSent: number;
    notificationsTapped: number;
    notificationsReplied: number;
    baselineAnswered: boolean;
    endSurveyDone: boolean;
    onboardingCodeConfirmed: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Weeks of the study for a length in days: 21 days or more is three weeks, anything else two. */
export const weeksOf = (durationDays: unknown): number => (Number(durationDays) >= 21 ? 3 : 2);

export const summarise = (
    user: any,
    conversations: any[],
    logs: any[],
    now: Date,
    weeks = 2,
): ParticipationRow => {
    const start = user.createdAt ? new Date(user.createdAt).getTime() : now.getTime();
    const real = conversations.filter((c) => Number(c.messagesNumber) > 0);
    const dayOf = (c: any) => Math.floor((new Date(c.createdAt).getTime() - start) / DAY_MS) + 1;
    const last = real.reduce(
        (latest: number, c) => Math.max(latest, new Date(c.lastMessageDate || c.createdAt).getTime()),
        0,
    );
    const sent = logs.filter((l) => l.status === 'sent');
    const sessions = real.filter((c) => Number(c.messagesNumber) >= MIN_SESSION_MESSAGES);
    const sessionsWeek1 = sessions.filter((c) => dayOf(c) <= 7).length;
    const sessionsWeek2 = sessions.filter((c) => dayOf(c) >= 8 && dayOf(c) <= 14).length;
    const inWeek3 = (c: any) => dayOf(c) >= 15 && dayOf(c) <= 21;
    const sessionsWeek3 = weeks >= 3 ? sessions.filter(inWeek3).length : null;
    return {
        username: user.username,
        prolificId: user.prolific?.pid || null,
        linkedBy: user.prolific?.linkedBy || null,
        registeredAt: user.createdAt,
        day: studyDay(user.createdAt, now),
        conversations: real.length,
        conversationsWeek1: real.filter((c) => dayOf(c) <= 7).length,
        conversationsWeek2: real.filter((c) => dayOf(c) >= 8 && dayOf(c) <= 14).length,
        sessionsWeek1,
        sessionsWeek2,
        conversationsWeek3: weeks >= 3 ? real.filter(inWeek3).length : null,
        sessionsWeek3,
        weeks,
        requirementMet:
            sessionsWeek1 >= REQUIRED_SESSIONS_PER_WEEK &&
            sessionsWeek2 >= REQUIRED_SESSIONS_PER_WEEK &&
            (sessionsWeek3 === null || sessionsWeek3 >= REQUIRED_SESSIONS_PER_WEEK),
        finished: real.filter((c) => c.isFinished).length,
        surveysAfterConversation: real.filter((c) => c.postConversation && Object.keys(c.postConversation).length > 0)
            .length,
        lastActive: last ? new Date(last) : null,
        notificationsSent: sent.length,
        notificationsTapped: sent.filter((l) => l.tapped_at).length,
        notificationsReplied: sent.filter((l) => l.first_reply_at).length,
        baselineAnswered: !!user.registrationAnswers && Object.keys(user.registrationAnswers).length > 0,
        endSurveyDone: !!user.study?.endSurvey?.submittedAt,
        onboardingCodeConfirmed: !!user.study?.onboardingCodeAckAt,
    };
};

export const getParticipation = async (experimentId: string, now: Date = new Date()): Promise<ParticipationRow[]> => {
    const db = mongoose.connection.db;
    const experiment = mongoose.isValidObjectId(experimentId)
        ? await db
              .collection('experiments')
              .findOne(
                  { _id: new mongoose.Types.ObjectId(experimentId) },
                  { projection: { 'studySettings.durationDays': 1 } },
              )
        : null;
    const weeks = weeksOf(experiment?.studySettings?.durationDays);
    const users = await db
        .collection('users')
        .find(
            { experimentId, isAdmin: { $ne: true } },
            { projection: { username: 1, createdAt: 1, prolific: 1, registrationAnswers: 1, study: 1 } },
        )
        .toArray();
    const ids = users.map((u) => String(u._id));
    const [conversations, logs] = await Promise.all([
        db
            .collection('metadata_conversations')
            .find(
                { userId: { $in: ids } },
                {
                    projection: {
                        userId: 1,
                        createdAt: 1,
                        lastMessageDate: 1,
                        isFinished: 1,
                        messagesNumber: 1,
                        postConversation: 1,
                    },
                },
            )
            .toArray(),
        db
            .collection('proactive_logs')
            .find({ user_id: { $in: ids } }, { projection: { user_id: 1, status: 1, tapped_at: 1, first_reply_at: 1 } })
            .toArray(),
    ]);
    return users
        .map((u) =>
            summarise(
                u,
                conversations.filter((c) => c.userId === String(u._id)),
                logs.filter((l) => l.user_id === String(u._id)),
                now,
                weeks,
            ),
        )
        .sort((a, b) => String(a.registeredAt).localeCompare(String(b.registeredAt)));
};
