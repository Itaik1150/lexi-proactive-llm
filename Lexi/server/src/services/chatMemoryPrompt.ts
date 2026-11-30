/**
 * What the chat model is told about the participant's past (docs/REVIEW.md M2, M3, D15, D34).
 *
 * These are pure functions with NO knowledge of the experimental condition: every participant,
 * in every condition, gets the same kind of memory section, built from the participant's memory
 * document (written by the shared memory pipeline, logic-python/services/memory_document.py).
 * The only extra section is the memory behind a notification, which exists only when the
 * conversation was opened from a notification that was based on a memory.
 */

/** One thing in the participant's life: an event on a day, or an ongoing topic. */
export interface MemoryItem {
    id: string;
    kind?: 'event' | 'ongoing' | string;
    text?: string;
    date?: string | null; // YYYY-MM-DD, for an event
    feeling?: string | null;
    importance?: number;
    status?: 'open' | 'settled' | string;
    first_said?: string; // YYYY-MM-DD
    last_said?: string; // YYYY-MM-DD
    conversations?: string[];
}

export interface MemoryDocument {
    version?: number;
    about?: Array<{ id: string; text?: string }>;
    items?: MemoryItem[];
}

export interface ProactiveContext {
    memory: string; // what the notification was about
    transcript: string; // short excerpt of the conversation where it was shared
    sharedOn?: string; // YYYY-MM-DD, when the participant last talked about it
    when?: string; // when it happens/happened, as the participant said it (older records only)
    whenDate?: string; // YYYY-MM-DD, if known
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];

const parseDay = (iso?: string): Date | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return null;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return Number.isNaN(d.getTime()) ? null : d;
};

/** "Monday 26 October 2026" from a Date (UTC) or an ISO day; '' if it is not a date. */
export const formatDay = (value: Date | string | undefined): string => {
    const d = value instanceof Date ? value : parseDay(value);
    if (!d || Number.isNaN(d.getTime())) return '';
    return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** The study's time zone (docs/REVIEW.md I5): participants are in Britain. Same setting as the engine. */
export const STUDY_TIMEZONE = process.env.STUDY_TIMEZONE || 'Europe/London';

/** The calendar day (YYYY-MM-DD) that `now` falls on in the study's time zone. */
export const studyDay = (now: Date, timeZone: string = STUDY_TIMEZONE): string =>
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

export const todayLine = (now: Date, timeZone: string = STUDY_TIMEZONE): string =>
    `Today is ${formatDay(studyDay(now, timeZone))}.`;

/** The difference in calendar days between two ISO days (b - a); null if either is not a date. */
const dayDiff = (a?: string | null, b?: string | null): number | null => {
    const from = parseDay(a || undefined);
    const to = parseDay(b || undefined);
    return from && to ? Math.round((to.getTime() - from.getTime()) / 86400000) : null;
};

/** How a calendar date relates to today, in the words a person would use ('' if it is not a date). */
export const timing = (day: string | null | undefined, today: string): string => {
    const diff = dayDiff(today, day);
    if (diff === null) return '';
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    if (diff === -1) return 'yesterday';
    return diff > 0 ? `in ${diff} days` : `${-diff} days ago`;
};

const shortDay = (iso?: string | null): string => {
    const d = parseDay(iso || undefined);
    return d ? `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : '';
};

const dated = (iso: string | null | undefined, today: string): string => {
    const day = shortDay(iso);
    return day ? `${day}, ${timing(iso, today)}` : '';
};

/**
 * The participant's memory document as the chat model reads it. The words for time ("yesterday",
 * "in 3 days") are worked out here from today's date, so they are right on the day they are read.
 * Returns '' when there is nothing to remember.
 */
export const buildMemorySection = (document: MemoryDocument | undefined | null, today: string): string => {
    const about = (document?.about || []).map((a) => String(a?.text || '').trim()).filter(Boolean);
    const items = (document?.items || []).filter((i) => i && String(i.text || '').trim());
    if (!about.length && !items.length) return '';

    const text = (i: MemoryItem) => String(i.text).trim();
    const isEvent = (i: MemoryItem) => i.kind === 'event' && !!parseDay(i.date || undefined);
    const ahead = (i: MemoryItem) => (dayDiff(today, i.date) ?? -1) >= 0;
    const byDate = (a: MemoryItem, b: MemoryItem) => String(a.date || a.last_said || '').localeCompare(String(b.date || b.last_said || ''));

    const ongoing = items
        .filter((i) => !isEvent(i) && i.status !== 'settled')
        .sort((a, b) => String(a.last_said || '').localeCompare(String(b.last_said || '')))
        .map((i) => `- ${text(i)}${i.last_said ? ` (they last talked about it ${timing(i.last_said, today)})` : ''}`);
    const upcoming = items
        .filter((i) => isEvent(i) && ahead(i))
        .sort(byDate)
        .map((i) => `- ${dated(i.date, today)}: ${text(i)}`);
    const earlier = items
        .filter((i) => (isEvent(i) && !ahead(i)) || (!isEvent(i) && i.status === 'settled'))
        .sort(byDate)
        .map((i) => {
            const when = isEvent(i) ? dated(i.date, today) : i.last_said ? `mentioned ${timing(i.last_said, today)}` : '';
            return `- ${when ? `${when}: ` : ''}${text(i)}`;
        });

    const parts = [
        about.length ? `About them:\n${about.map((a) => `- ${a}`).join('\n')}` : '',
        ongoing.length ? `Going on in their life:\n${ongoing.join('\n')}` : '',
        upcoming.length ? `Coming up:\n${upcoming.join('\n')}` : '',
        earlier.length ? `Earlier (oldest first):\n${earlier.join('\n')}` : '',
    ].filter(Boolean);

    return (
        `\n\n--- What you remember about this person ---\n` +
        parts.join('\n') +
        `\n--- End of memory ---\n\n` +
        `Use this naturally to keep continuity, and use the timing given above to talk about when things happen or happened. ` +
        `Mention something only if it appears above; never invent or guess past events. ` +
        `Do not say that you read notes, summaries or memory.`
    );
};

/** The memory behind a notification, for a conversation that was opened from that notification. */
export const buildProactiveSection = (ctx: ProactiveContext | null | undefined): string => {
    if (!ctx || !ctx.memory) return '';
    const shared = formatDay(ctx.sharedOn);
    const whenDay = formatDay(ctx.whenDate);
    const timing = [
        shared ? `The participant told you this on ${shared}.` : '',
        ctx.when ? `About when it happens or happened, they said: "${ctx.when}"${whenDay ? ` (${whenDay})` : ''}.` : '',
        !ctx.when && whenDay ? `Its date: ${whenDay}.` : '',
    ]
        .filter(Boolean)
        .join(' ');
    return (
        `\n\n--- Why you reached out (for your internal reference only) ---\n` +
        `You started this conversation with a notification about something the participant shared earlier:\n` +
        `"${ctx.memory}"\n` +
        (timing ? `${timing}\n` : '') +
        `\nHere is an excerpt from the conversation where that came up:\n${ctx.transcript}\n` +
        `---\n\n` +
        `Let this inform you the way an attentive person would when following up on something that mattered. ` +
        `Do not announce that you looked anything up.\n` +
        `--- End ---`
    );
};

/** The complete system prompt: persona, today's date, the memory document, and (if any) the notification's memory. */
export const composeSystemPrompt = (args: {
    persona: string;
    now: Date;
    document?: MemoryDocument | null;
    proactive?: ProactiveContext | null;
}): string =>
    `${args.persona}\n\n${todayLine(args.now)}` +
    buildMemorySection(args.document, studyDay(args.now)) +
    buildProactiveSection(args.proactive);
