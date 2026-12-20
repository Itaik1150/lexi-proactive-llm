/**
 * When each questionnaire of the study can be answered (docs/QUESTIONNAIRE_SITE_PLAN.md, section 6).
 *
 * The schedule is data (./waveSchedule.json): adding or removing a wave needs no code change. The rules are
 * pure functions, so they can be tested without a database:
 *   - day 1 is the calendar day (in the study's time zone) on which the participant's account was made;
 *   - the first wave (the baseline) is open until it is answered, and creates the account;
 *   - every later wave opens on its day and closes when the next wave opens; the last one stays open
 *     for `openForDays` days (7 unless stated);
 *   - a wave is answered once.
 */
import wavesJson from './waveSchedule.json';

export interface Wave {
    id: string;
    questionnaire: string;
    opensOnDay: number;
    openForDays?: number;
    label: string;
}

export type WaveState = 'done' | 'open' | 'not_open' | 'closed';

export const STUDY_TIMEZONE = process.env.STUDY_TIMEZONE || 'Europe/London';
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_OPEN_FOR_DAYS = 7;

export const getWaves = (): Wave[] => wavesJson as Wave[];
export const getWave = (id: string): Wave | null => getWaves().find((w) => w.id === id) || null;

/** The calendar date of a moment in the study's time zone, as days since 1970. */
const localDayNumber = (moment: Date, timeZone: string): number => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(moment)
        .reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {} as Record<string, string>);
    return Math.floor(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / DAY_MS);
};

/** 1 on the calendar day the account was made, 2 on the next calendar day, and so on. */
export const studyDayOf = (
    accountCreatedAt: Date | string,
    now: Date,
    timeZone: string = STUDY_TIMEZONE,
): number => Math.max(1, localDayNumber(now, timeZone) - localDayNumber(new Date(accountCreatedAt), timeZone) + 1);

/** The first day on which the wave can no longer be answered. */
export const closesOnDay = (wave: Wave, waves: Wave[]): number => {
    const later = waves.filter((w) => w.opensOnDay > wave.opensOnDay).map((w) => w.opensOnDay);
    return later.length ? Math.min(...later) : wave.opensOnDay + (wave.openForDays || DEFAULT_OPEN_FOR_DAYS);
};

/**
 * `day` is the participant's study day, or null while they have no account yet (then only the
 * first wave can be open).
 */
export const waveState = (wave: Wave, waves: Wave[], day: number | null, submitted: boolean): WaveState => {
    if (submitted) return 'done';
    const first = waves.reduce((a, b) => (b.opensOnDay < a.opensOnDay ? b : a), waves[0]);
    if (wave.id === first.id) return 'open';
    if (day === null || day < wave.opensOnDay) return 'not_open';
    return day < closesOnDay(wave, waves) ? 'open' : 'closed';
};

/** "Monday 14 December": the date on which the given study day falls for this participant. */
export const dateOfStudyDay = (
    accountCreatedAt: Date | string,
    day: number,
    timeZone: string = STUDY_TIMEZONE,
): string => {
    const start = localDayNumber(new Date(accountCreatedAt), timeZone);
    // noon UTC of that calendar date: formatting it in UTC gives the same date everywhere
    const date = new Date((start + day - 1) * DAY_MS + DAY_MS / 2);
    return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'UTC',
        weekday: 'long',
        day: 'numeric',
        month: 'long',
    }).format(date);
};
