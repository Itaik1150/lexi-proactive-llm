/**
 * "Web mode": an experiment whose questionnaires are answered on the study site (outside the app).
 * In such an experiment the account is made by the study site and the app is signed in with a
 * one-time code, so the app shows no sign-up, no login, no welcome page and no questionnaires.
 */
export const WEB_MODE = 'web';

export const isWebStudy = (settings?: { questionnaireMode?: string } | null): boolean =>
    settings?.questionnaireMode === WEB_MODE;
