/**
 * The researcher's view of what participants answered on the study site.
 *
 * answerRows: one row per answer ("long" format), so a change of items never changes the columns.
 *   Reverse-scored items keep the value the participant chose and also get value_scored.
 *   A question about a notification carries the id of the notification that was shown
 *   (proactive_logs.attempt_id), so the answer can be joined with what was sent and when.
 * overviewRows: one row per participant: where they are in the study and which questionnaires are in.
 *
 * Pure functions over database documents; the database is read in studySite.service.ts.
 */
import { Item, Page, getQuestionnaire, scaleOf } from './definitions';
import { getWaves, studyDayOf } from './waves';

export const EXPORT_COLUMNS = [
    'prolific_id',
    'user_id',
    'experiment_id',
    'wave',
    'questionnaire',
    'version',
    'study_day',
    'started_at',
    'submitted_at',
    'device',
    'page',
    'instrument',
    'item',
    'value',
    'value_scored',
    'reverse',
    'attention',
    'notification_attempt_id',
    'notification_sent_at',
] as const;

export type ExportRow = Record<(typeof EXPORT_COLUMNS)[number], string | number>;

const iso = (value: unknown): string => {
    if (!value) return '';
    const date = new Date(value as string);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};

const blocksOf = (page: Page): { block: '' | 'answered' | 'unanswered'; items: Item[] }[] => [
    { block: '', items: page.items || [] },
    { block: 'answered', items: page.answered?.items || [] },
    { block: 'unanswered', items: page.unanswered?.items || [] },
];

/** The rows of one stored document (a questionnaire of one participant, or their consent). */
export const answerRows = (doc: any, userIdByPid: Record<string, string> = {}): ExportRow[] => {
    const base = {
        prolific_id: String(doc.pid || ''),
        user_id: String(doc.userId || userIdByPid[doc.pid] || ''),
        experiment_id: String(doc.experimentId || ''),
        wave: String(doc.wave || ''),
        questionnaire: String(doc.questionnaire || ''),
        version: doc.version ?? '',
        study_day: doc.studyDay ?? '',
        started_at: iso(doc.startedAt),
        submitted_at: iso(doc.submittedAt),
        device: String(doc.device || ''),
    };
    const row = (extra: Partial<ExportRow>): ExportRow => ({
        ...base,
        page: '',
        instrument: '',
        item: '',
        value: '',
        value_scored: '',
        reverse: '',
        attention: '',
        notification_attempt_id: '',
        notification_sent_at: '',
        ...extra,
    });

    if (doc.wave === 'consent') {
        return [
            row({ questionnaire: 'consent', submitted_at: iso(doc.agreedAt), item: 'consent', value: 'agreed' }),
        ];
    }

    const answers: Record<string, string | number> = doc.answers || {};
    const rows: ExportRow[] = [];
    const seen = new Set<string>();
    const questionnaire = getQuestionnaire(String(doc.questionnaire));
    for (const page of questionnaire?.pages || []) {
        for (const { block, items } of blocksOf(page)) {
            const shown = block ? doc.shown?.[page.id]?.[block] : null;
            for (const item of items) {
                if (!(item.key in answers)) continue;
                seen.add(item.key);
                const value = answers[item.key];
                const scale = scaleOf(page, item);
                const reversed = !!item.reverse && scale?.type === 'likert' && typeof value === 'number';
                rows.push(
                    row({
                        page: page.id,
                        instrument: page.instrument,
                        item: item.key,
                        value,
                        value_scored:
                            reversed && scale?.type === 'likert' ? scale.points + 1 - (value as number) : '',
                        reverse: item.reverse ? 1 : '',
                        attention: doc.attention?.[item.key] || '',
                        notification_attempt_id: shown?.attemptId ? String(shown.attemptId) : '',
                        notification_sent_at: iso(shown?.sentAt),
                    }),
                );
            }
        }
    }
    // An answer whose item is no longer in the file (an older version): kept, never dropped.
    for (const [key, value] of Object.entries(answers)) {
        if (!seen.has(key)) rows.push(row({ item: key, value }));
    }
    return rows;
};

// A text that a spreadsheet would read as a formula gets a leading space (remove it with trim).
const safeText = (value: string): string => (/^[=+\-@\t\r]/.test(value) ? ` ${value}` : value);

const cell = (value: string | number): string => {
    if (typeof value === 'number') return String(value);
    const text = safeText(String(value ?? ''));
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCsv = (rows: ExportRow[]): string =>
    `${[EXPORT_COLUMNS.join(','), ...rows.map((r) => EXPORT_COLUMNS.map((c) => cell(r[c])).join(','))].join(
        '\r\n',
    )}\r\n`;

export interface OverviewRow {
    prolificId: string;
    experimentId: string;
    joinedAt: string;
    consentAt: string;
    username: string;
    accountAt: string;
    appConnectedAt: string;
    studyDay: number | null;
    /** Per questionnaire: when it was sent in, '' if not (yet). */
    waves: Record<string, string>;
}

/** One row per participant who entered the study site, oldest first. */
export const overviewRows = (joins: any[], users: any[], docs: any[], now: Date): OverviewRow[] => {
    const userByPid: Record<string, any> = {};
    for (const user of users) if (user.prolific?.pid) userByPid[user.prolific.pid] = user;
    const docsByPid: Record<string, Record<string, any>> = {};
    for (const doc of docs) (docsByPid[doc.pid] = docsByPid[doc.pid] || {})[doc.wave] = doc;
    const waves = getWaves();
    return joins
        .map((join) => {
            const user = userByPid[join.pid];
            const mine = docsByPid[join.pid] || {};
            return {
                prolificId: String(join.pid),
                experimentId: String(join.experimentId),
                joinedAt: iso(join.createdAt),
                consentAt: iso(mine.consent?.agreedAt),
                username: user?.username || '',
                accountAt: iso(user?.createdAt),
                appConnectedAt: iso(user?.study?.pairedAt),
                studyDay: user?.createdAt ? studyDayOf(user.createdAt, now) : null,
                waves: Object.fromEntries(waves.map((wave) => [wave.id, iso(mine[wave.id]?.submittedAt)])),
            };
        })
        .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
};
