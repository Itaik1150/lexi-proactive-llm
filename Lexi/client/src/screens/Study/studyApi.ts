/**
 * Calls of the study site (server: src/study/studyRouter.ts).
 *
 * A participant is known by a study token that the server gives for their Prolific id. It is kept in
 * this browser and sent in the Authorization header; there is no password and no login page.
 */
import axiosInstance from '@DAL/server-requests/AxiosInstance';

export type Scale =
    | { type: 'likert'; points: number; labels: Record<string, string> }
    | { type: 'slider'; min: number; max: number; step?: number; labels?: { min?: string; max?: string } }
    | { type: 'number'; min: number; max: number }
    | { type: 'choice'; options: { value: string; label: string }[] }
    | { type: 'text'; minLength?: number; maxLength: number };

export interface StudyItem {
    key: string;
    text: string;
    scale: Scale;
}

export interface StudyBlock {
    lead?: string;
    message?: { text: string; when: string };
    items: StudyItem[];
}

export interface StudyPage {
    id: string;
    type: 'items' | 'account' | 'notificationReview';
    instructions?: string;
    blocks: StudyBlock[];
}

export type AnswerValue = number | string;
export type Answers = Record<string, AnswerValue>;

export interface WaveView {
    id: string;
    label: string;
    state: 'done' | 'open' | 'not_open' | 'closed';
    opensOn?: string;
    code?: string;
}

export interface StudyState {
    consent: boolean;
    account: boolean;
    paired: boolean;
    waves: WaveView[];
    next: { step: 'consent' | 'app' | 'idle' } | { step: 'wave'; wave: string };
}

export interface OpenedWave {
    wave: WaveView;
    title?: string;
    intro?: string;
    pages: StudyPage[];
    answers?: Answers;
    completed?: string[];
}

export interface ConsentText {
    title: string;
    sections: { heading?: string; paragraphs?: string[]; bullets?: string[] }[];
    agreeLabel: string;
}

const TOKEN_KEY = 'lexi_study_session';

export const hasSession = (): boolean => !!localStorage.getItem(TOKEN_KEY);
const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY) || ''}` } });

/** The error code the server answered with ("wave_closed", "nickname_taken", ...), or "network". */
export const errorCode = (error: any): string => error?.response?.data?.error || 'network';

export const deviceKind = (): 'desktop' | 'phone' | 'tablet' => {
    const agent = navigator.userAgent;
    if (/iPad|Tablet/i.test(agent) || (/Android/i.test(agent) && !/Mobile/i.test(agent))) return 'tablet';
    return /Android|iPhone|iPod|Mobile/i.test(agent) ? 'phone' : 'desktop';
};
export const isAndroid = (): boolean => /Android/i.test(navigator.userAgent);

/** The participant arrives from Prolific. Returns where they are in the study. */
export const enterStudy = async (params: Record<string, string>): Promise<StudyState> => {
    const response = await axiosInstance.post('/study/enter', params);
    localStorage.setItem(TOKEN_KEY, response.data.token);
    return response.data.state;
};

export const getState = async (): Promise<StudyState> => (await axiosInstance.get('/study/state', auth())).data;

export const getConsent = async (): Promise<ConsentText> =>
    (await axiosInstance.get('/study/consent', auth())).data;

export const agreeToConsent = async (): Promise<StudyState> =>
    (await axiosInstance.post('/study/consent', { agreed: true }, auth())).data;

export const openWave = async (wave: string): Promise<OpenedWave> =>
    (await axiosInstance.get(`/study/wave/${wave}?device=${deviceKind()}`, auth())).data;

export const savePage = async (wave: string, page: string, answers: Answers): Promise<void> => {
    await axiosInstance.post(`/study/wave/${wave}/page/${page}`, { answers }, auth());
};

export const submitWave = async (wave: string): Promise<StudyState> =>
    (await axiosInstance.post(`/study/wave/${wave}/submit`, {}, auth())).data;

export const createPairing = async (): Promise<{ code: string; expiresAt: string }> =>
    (await axiosInstance.post('/study/pairing', {}, auth())).data;

/** The app hands in a one-time code and is signed in to the participant's account. */
export const exchangePairing = async (code: string): Promise<{ experimentId: string }> =>
    (await axiosInstance.post('/study/pair', { code })).data;

export const downloadUrl = (): string => `${axiosInstance.defaults.baseURL}/study/download`;

// ── researchers ─────────────────────────────────────────────────────────────

export interface PreviewItem {
    key: string;
    text: string;
    scale?: Scale;
    reverse?: boolean;
    attention?: { correct: number | string };
}

export interface PreviewPage {
    id: string;
    type?: 'items' | 'account' | 'notificationReview';
    instrument: string;
    source: string;
    construct: string;
    instructions?: string;
    stem?: string;
    scale?: Scale;
    randomizeItems?: boolean;
    showIf?: { notifications?: boolean } | null;
    items?: PreviewItem[];
    answered?: { lead: string; items: PreviewItem[] };
    unanswered?: { lead: string; items: PreviewItem[] };
}

export interface PreviewQuestionnaire {
    id: string;
    version: number;
    title: string;
    intro: string;
    draft?: boolean;
    pages: PreviewPage[];
}

export interface PreviewData {
    questionnaires: PreviewQuestionnaire[];
    waves: { id: string; questionnaire: string; opensOnDay: number; openForDays?: number; label: string }[];
    consent: ConsentText & { version: string; draft?: boolean };
}

/** Every questionnaire with its sources. Needs a researcher (admin) login. */
export const getPreview = async (): Promise<PreviewData> => (await axiosInstance.get('/study/preview')).data;

export interface ParticipantRow {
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

export interface ParticipantsData {
    waves: { id: string; label: string }[];
    participants: ParticipantRow[];
}

/** Where each participant is in the study. Needs a researcher (admin) login. */
export const getParticipants = async (): Promise<ParticipantsData> =>
    (await axiosInstance.get('/study/participants')).data;

/** Saves every answer as a CSV file (one row per answer). Needs a researcher (admin) login. */
export const downloadAnswers = async (): Promise<void> => {
    const response = await axiosInstance.get('/study/answers.csv', { responseType: 'blob' });
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `study_answers_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
};
