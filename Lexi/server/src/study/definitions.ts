/**
 * The study's questionnaires (docs/QUESTIONNAIRE_SITE_PLAN.md).
 *
 * One source: the JSON files in ./questionnaires. They say what is asked, on which scale, in which
 * order and where each instrument comes from. This file loads them, checks them, and turns them into
 * what a participant may see (never the instrument's name, its source, or which items are reversed).
 *
 * Item keys are the column names of the analysis and never change once data exists. Raise `version`
 * in the JSON file on any change of wording, scale or order: it is stored with every answer.
 */
import baselineJson from './questionnaires/baseline.json';
import checkinJson from './questionnaires/checkin.json';
import endJson from './questionnaires/end.json';
import consentJson from './consent.json';

export type Scale =
    | { type: 'likert'; points: number; labels: Record<string, string> }
    | { type: 'slider'; min: number; max: number; step?: number; labels?: { min?: string; max?: string } }
    | { type: 'number'; min: number; max: number }
    | { type: 'choice'; options: { value: string; label: string }[] }
    | { type: 'text'; minLength?: number; maxLength: number };

export interface Item {
    key: string;
    text: string;
    scale?: Scale;
    /** Reverse-scored in the analysis. Never affects what the participant sees. */
    reverse?: boolean;
    /** An attention check: stored with pass or fail and left out of every score. */
    attention?: { correct: number | string };
}

export interface ReviewBlock {
    lead: string;
    items: Item[];
}

export interface Page {
    id: string;
    /** 'items' (default), 'account' (creates the Lexi account) or 'notificationReview'. */
    type?: 'items' | 'account' | 'notificationReview';
    instrument: string;
    source: string;
    construct: string;
    instructions?: string;
    /** Put in front of every item's text, so each item reads as a full sentence. */
    stem?: string;
    scale?: Scale;
    randomizeItems?: boolean;
    /** Who gets this page. Decided on the server only. */
    showIf?: { notifications?: boolean } | null;
    items?: Item[];
    answered?: ReviewBlock;
    unanswered?: ReviewBlock;
}

export interface Questionnaire {
    id: string;
    version: number;
    title: string;
    intro: string;
    draft?: boolean;
    pages: Page[];
}

export interface Consent {
    version: string;
    draft?: boolean;
    title: string;
    sections: { heading?: string; paragraphs?: string[]; bullets?: string[] }[];
    agreeLabel: string;
}

export type AnswerValue = number | string;
export type Answers = Record<string, AnswerValue>;

const KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

/** Every item of a page, whatever its type. */
export const itemsOf = (page: Page): Item[] => [
    ...(page.items || []),
    ...(page.answered?.items || []),
    ...(page.unanswered?.items || []),
];

export const scaleOf = (page: Page, item: Item): Scale | undefined => item.scale || page.scale;

const scaleProblems = (scale: Scale | undefined, where: string): string[] => {
    if (!scale) return [`${where}: no scale`];
    switch (scale.type) {
        case 'likert': {
            const problems: string[] = [];
            if (!Number.isInteger(scale.points) || scale.points < 2 || scale.points > 9) {
                problems.push(`${where}: a scale has 2 to 9 points`);
            }
            const labels = Object.keys(scale.labels || {});
            if (!labels.includes('1') || !labels.includes(String(scale.points))) {
                problems.push(`${where}: both ends of the scale need a label`);
            }
            if (labels.some((k) => !/^\d+$/.test(k) || Number(k) < 1 || Number(k) > scale.points)) {
                problems.push(`${where}: a label is outside the scale`);
            }
            return problems;
        }
        case 'slider':
        case 'number':
            return Number.isFinite(scale.min) && Number.isFinite(scale.max) && scale.min < scale.max
                ? []
                : [`${where}: min must be below max`];
        case 'choice': {
            const values = (scale.options || []).map((o) => o.value);
            return values.length >= 2 && new Set(values).size === values.length
                ? []
                : [`${where}: a choice needs at least two different options`];
        }
        case 'text':
            return scale.maxLength > 0 && (scale.minLength || 0) <= scale.maxLength
                ? []
                : [`${where}: text length limits are wrong`];
        default:
            return [`${where}: unknown scale type`];
    }
};

/** What is wrong with a definition; an empty list means it can be used. */
export const checkQuestionnaire = (q: Questionnaire): string[] => {
    const problems: string[] = [];
    if (!q.id || !Number.isInteger(q.version) || q.version < 1) problems.push('id and version are required');
    const pageIds = new Set<string>();
    const keys = new Set<string>();
    for (const page of q.pages || []) {
        const where = `${q.id}/${page.id}`;
        if (!page.id || pageIds.has(page.id)) problems.push(`${where}: page ids must be present and different`);
        pageIds.add(page.id);
        if (!page.instrument || !page.source || !page.construct) {
            problems.push(`${where}: instrument, source and construct are required`);
        }
        const items = itemsOf(page);
        if (!items.length) problems.push(`${where}: no items`);
        if (page.type === 'notificationReview' && !(page.answered && page.unanswered)) {
            problems.push(`${where}: needs the "answered" and the "unanswered" block`);
        }
        for (const item of items) {
            if (!KEY_PATTERN.test(item.key || '')) problems.push(`${where}: bad item key "${item.key}"`);
            if (keys.has(item.key)) problems.push(`${where}: the key "${item.key}" is used twice`);
            keys.add(item.key);
            if (!item.text) problems.push(`${where}/${item.key}: no text`);
            problems.push(...scaleProblems(scaleOf(page, item), `${where}/${item.key}`));
            if (item.reverse && scaleOf(page, item)?.type !== 'likert') {
                problems.push(`${where}/${item.key}: only items on a point scale can be reversed`);
            }
        }
    }
    return problems;
};

const QUESTIONNAIRES: Record<string, Questionnaire> = {};
for (const q of [baselineJson, checkinJson, endJson] as unknown as Questionnaire[]) {
    const problems = checkQuestionnaire(q);
    if (problems.length) throw new Error(`Questionnaire "${q.id}" is not valid:\n  ${problems.join('\n  ')}`);
    QUESTIONNAIRES[q.id] = q;
}

export const listQuestionnaires = (): Questionnaire[] => Object.values(QUESTIONNAIRES);
export const getQuestionnaire = (id: string): Questionnaire | null => QUESTIONNAIRES[id] || null;
export const getConsent = (): Consent => consentJson as Consent;

/** The pages this participant gets (`notifications`: their condition sends notifications). */
export const pagesFor = (q: Questionnaire, who: { notifications: boolean }): Page[] =>
    q.pages.filter((page) => {
        const rule = page.showIf;
        if (!rule) return true;
        return rule.notifications === undefined || rule.notifications === who.notifications;
    });

// ── what a participant sees ─────────────────────────────────────────────────

export interface PublicItem {
    key: string;
    text: string;
    scale: Scale;
}

export interface PublicBlock {
    lead?: string;
    /** A notification the participant received, shown above the block's questions. */
    message?: { text: string; when: string };
    items: PublicItem[];
}

export interface PublicPage {
    id: string;
    type: 'items' | 'account' | 'notificationReview';
    instructions?: string;
    blocks: PublicBlock[];
}

const publicItem = (page: Page, item: Item): PublicItem => ({
    key: item.key,
    text: `${page.stem || ''}${item.text}`,
    scale: scaleOf(page, item),
});

/** The items of a page in the order this participant gets them. */
export const orderedItems = (page: Page, order?: string[]): Item[] => {
    const items = page.items || [];
    if (!order) return items;
    const byKey = new Map(items.map((item) => [item.key, item]));
    const picked = order.map((key) => byKey.get(key)).filter(Boolean) as Item[];
    return picked.length === items.length ? picked : items;
};

/**
 * A page as a participant may see it. `shown` carries the notifications picked for a
 * notificationReview page; a block without a notification is left out.
 */
export const publicPage = (
    page: Page,
    options: {
        order?: string[];
        shown?: { answered?: PublicBlock['message']; unanswered?: PublicBlock['message'] };
    } = {},
): PublicPage => {
    if (page.type === 'notificationReview') {
        const blocks: PublicBlock[] = [];
        for (const kind of ['answered', 'unanswered'] as const) {
            const message = options.shown?.[kind];
            const block = page[kind];
            if (message && block) {
                blocks.push({
                    lead: block.lead,
                    message,
                    items: block.items.map((item) => publicItem(page, item)),
                });
            }
        }
        return { id: page.id, type: 'notificationReview', instructions: page.instructions, blocks };
    }
    return {
        id: page.id,
        type: page.type || 'items',
        instructions: page.instructions,
        blocks: [{ items: orderedItems(page, options.order).map((item) => publicItem(page, item)) }],
    };
};

// ── checking answers ────────────────────────────────────────────────────────

/** The stored value of one answer, or null when it does not fit the scale. */
export const cleanValue = (scale: Scale, value: unknown): AnswerValue | null => {
    switch (scale.type) {
        case 'likert': {
            const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
            return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= scale.points ? n : null;
        }
        case 'slider':
        case 'number': {
            const n = typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : value;
            return typeof n === 'number' && Number.isFinite(n) && n >= scale.min && n <= scale.max ? n : null;
        }
        case 'choice':
            return typeof value === 'string' && scale.options.some((o) => o.value === value) ? value : null;
        case 'text': {
            if (typeof value !== 'string') return null;
            const text = value.trim();
            return text.length >= (scale.minLength || 0) && text.length <= scale.maxLength ? text : null;
        }
        default:
            return null;
    }
};

/**
 * Checks the answers of one page: exactly the page's keys, every one answered, every value on its
 * scale. Unknown keys are refused, so nothing unexpected can be stored.
 */
export const checkPageAnswers = (
    items: PublicItem[],
    answers: unknown,
): { ok: true; answers: Answers } | { ok: false; problems: string[] } => {
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
        return { ok: false, problems: ['answers must be an object'] };
    }
    const given = answers as Record<string, unknown>;
    const expected = new Set(items.map((item) => item.key));
    const problems: string[] = Object.keys(given)
        .filter((key) => !expected.has(key))
        .map((key) => `unknown question "${key}"`);
    const clean: Answers = {};
    for (const item of items) {
        const value = cleanValue(item.scale, given[item.key]);
        if (value === null) problems.push(`"${item.key}" is missing or not a valid answer`);
        else clean[item.key] = value;
    }
    return problems.length ? { ok: false, problems } : { ok: true, answers: clean };
};

/** Pass or fail for every attention check among the given items that was answered. */
export const attentionResults = (q: Questionnaire, answers: Answers): Record<string, 'pass' | 'fail'> => {
    const results: Record<string, 'pass' | 'fail'> = {};
    for (const page of q.pages) {
        for (const item of itemsOf(page)) {
            if (item.attention && item.key in answers) {
                results[item.key] = String(answers[item.key]) === String(item.attention.correct) ? 'pass' : 'fail';
            }
        }
    }
    return results;
};

/** A random order of a page's item keys (drawn once per participant and stored). */
export const shuffledKeys = (page: Page, random: () => number = Math.random): string[] => {
    const keys = (page.items || []).map((item) => item.key);
    for (let i = keys.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [keys[i], keys[j]] = [keys[j], keys[i]];
    }
    return keys;
};

/**
 * For the analysis export: the value of every reverse-scored item turned around, under the key
 * "<key>_scored". Other items keep their value.
 */
export const scoredAnswers = (q: Questionnaire, answers: Answers): Answers => {
    const scored: Answers = {};
    for (const page of q.pages) {
        for (const item of itemsOf(page)) {
            const scale = scaleOf(page, item);
            const value = answers[item.key];
            if (item.reverse && scale?.type === 'likert' && typeof value === 'number') {
                scored[`${item.key}_scored`] = scale.points + 1 - value;
            }
        }
    }
    return scored;
};
