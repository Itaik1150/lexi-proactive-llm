import { getExperimentContent } from '@DAL/server-requests/experiments';
import { useEffect, useState } from 'react';

// One request per experiment for the whole visit.
const lookups: Record<string, Promise<boolean>> = {};

export const isStudySite = (experimentId: string): Promise<boolean> => {
    if (!lookups[experimentId]) {
        lookups[experimentId] = getExperimentContent(experimentId)
            .then((res) => !!res.studySite)
            .catch(() => {
                delete lookups[experimentId]; // ask again next time
                return false;
            });
    }
    return lookups[experimentId];
};

/**
 * Whether this experiment's questionnaires are on the study site ("web mode"). In that case the app
 * shows no sign-up, login or welcome page: it is signed in with a one-time code and opens a chat.
 * null while the answer is loading.
 */
const useStudySite = (experimentId?: string): boolean | null => {
    const [value, setValue] = useState<boolean | null>(experimentId ? null : false);
    useEffect(() => {
        let alive = true;
        if (!experimentId) {
            setValue(false);
            return undefined;
        }
        isStudySite(experimentId).then((res) => alive && setValue(res));
        return () => {
            alive = false;
        };
    }, [experimentId]);
    return value;
};

export default useStudySite;
