/**
 * The participant's pages around the questionnaires: arriving from Prolific, consent, the overview of
 * their questionnaires, and the page after a questionnaire (thank you and the completion code).
 */
import { Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, Typography } from '@mui/material';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Card, StudyLayout } from './StudyLayout';
import {
    ConsentText,
    StudyState,
    WaveView,
    agreeToConsent,
    enterStudy,
    errorCode,
    getConsent,
    getState,
    hasSession,
} from './studyApi';

const REQUESTED_WAVE = 'lexi_study_requested_wave';

export const Loading: React.FC = () => (
    <StudyLayout>
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
            <CircularProgress />
        </Box>
    </StudyLayout>
);

export const Notice: React.FC<{ title: string; children?: React.ReactNode }> = ({ title, children }) => (
    <StudyLayout>
        <Card>
            <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
                {title}
            </Typography>
            <Typography component="div" color="text.secondary">
                {children}
            </Typography>
        </Card>
    </StudyLayout>
);

const ENTRY_PROBLEMS: Record<string, { title: string; text: string }> = {
    no_link: {
        title: 'Please open this page from Prolific',
        text: 'This page works with the study link that Prolific gives you. Please go back to the study on Prolific and open the link from there.',
    },
    bad_link: {
        title: 'This link is not complete',
        text: 'The link does not carry your Prolific ID. Please open the study link from Prolific again.',
    },
    study_closed: {
        title: 'The study is not open',
        text: 'The study is not taking new participants at the moment. Please return the submission on Prolific.',
    },
    network: {
        title: 'We could not reach the server',
        text: 'Please check your connection and reload the page.',
    },
};

/** Where to send a participant, given where they are in the study and the questionnaire their link asked for. */
export const routeFor = (state: StudyState, requested?: string | null): string => {
    if (!state.consent) return '/study/consent';
    if (state.next.step === 'wave' && state.next.wave === state.waves[0]?.id) return `/study/q/${state.next.wave}`;
    const asked = requested && state.waves.find((wave) => wave.id === requested);
    if (asked && asked.id !== state.waves[0]?.id)
        return asked.state === 'open' ? `/study/q/${asked.id}` : `/study/done/${asked.id}`;
    if (state.next.step === 'app') return '/study/app';
    if (state.next.step === 'wave') return `/study/q/${state.next.wave}`;
    return '/study/home';
};

/** /study and /study/<wave>: reads the Prolific ids from the link, then sends the participant on. */
export const EntryPage: React.FC = () => {
    const { wave } = useParams();
    const [search] = useSearchParams();
    const navigate = useNavigate();
    const [problem, setProblem] = useState('');

    useEffect(() => {
        const pid = search.get('PROLIFIC_PID');
        const requested = wave || sessionStorage.getItem(REQUESTED_WAVE);
        if (wave) sessionStorage.setItem(REQUESTED_WAVE, wave);
        const params: Record<string, string> = {};
        for (const name of ['PROLIFIC_PID', 'STUDY_ID', 'SESSION_ID']) {
            if (search.get(name)) params[name] = search.get(name);
        }
        const start = pid ? enterStudy(params) : hasSession() ? getState() : null;
        if (!start) {
            setProblem('no_link');
            return;
        }
        start
            .then((state) => {
                const target = routeFor(state, requested);
                if (target !== '/study/consent') sessionStorage.removeItem(REQUESTED_WAVE);
                navigate(target, { replace: true });
            })
            .catch((error) => {
                const code = errorCode(error);
                setProblem(code === 'no_session' ? 'no_link' : ENTRY_PROBLEMS[code] ? code : 'network');
            });
    }, [wave, search, navigate]);

    if (!problem) return <Loading />;
    return <Notice title={ENTRY_PROBLEMS[problem].title}>{ENTRY_PROBLEMS[problem].text}</Notice>;
};

/** The consent text as the participant reads it. Also used by the researcher preview. */
export const ConsentBody: React.FC<{ consent: ConsentText }> = ({ consent }) => (
    <>
        {consent.sections.map((section, index) => (
            <Box key={index} sx={{ mb: 2 }}>
                {section.heading && <Typography sx={{ fontWeight: 700, mb: 0.5 }}>{section.heading}</Typography>}
                {(section.bullets || []).length > 0 && (
                    <Box component="ul" sx={{ pl: 2.5, my: 0.5 }}>
                        {section.bullets.map((bullet, i) => (
                            <Typography component="li" key={i} sx={{ mb: 0.5 }}>
                                {bullet}
                            </Typography>
                        ))}
                    </Box>
                )}
                {(section.paragraphs || []).map((paragraph, i) => (
                    <Typography key={i} sx={{ mb: 0.75 }}>
                        {paragraph}
                    </Typography>
                ))}
            </Box>
        ))}
    </>
);

export const ConsentPage: React.FC = () => {
    const navigate = useNavigate();
    const [consent, setConsent] = useState<ConsentText | null>(null);
    const [agreed, setAgreed] = useState(false);
    const [saving, setSaving] = useState(false);
    const [problem, setProblem] = useState(false);

    useEffect(() => {
        getConsent()
            .then(setConsent)
            .catch(() => navigate('/study', { replace: true }));
    }, [navigate]);

    if (!consent) return <Loading />;

    const agree = async () => {
        setSaving(true);
        setProblem(false);
        try {
            const state = await agreeToConsent();
            const requested = sessionStorage.getItem(REQUESTED_WAVE);
            sessionStorage.removeItem(REQUESTED_WAVE);
            navigate(routeFor(state, requested), { replace: true });
        } catch (error) {
            setProblem(true);
            setSaving(false);
        }
    };

    return (
        <StudyLayout>
            <Typography variant="h5" sx={{ fontWeight: 700, mb: 2, px: 0.5 }}>
                {consent.title}
            </Typography>
            <Card>
                <ConsentBody consent={consent} />
                <FormControlLabel
                    control={<Checkbox checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />}
                    label={consent.agreeLabel}
                    sx={{ mt: 1, alignItems: 'flex-start', '& .MuiFormControlLabel-label': { pt: '9px' } }}
                />
            </Card>
            {problem && (
                <Alert severity="warning" sx={{ mt: 2 }}>
                    We could not save your answer. Please try again.
                </Alert>
            )}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 2.5, mb: 6 }}>
                <Button variant="contained" disabled={!agreed || saving} onClick={agree}>
                    Continue
                </Button>
            </Box>
        </StudyLayout>
    );
};

export const CompletionCode: React.FC<{ code: string }> = ({ code }) => {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
        } catch (error) {
            setCopied(false);
        }
    };
    return (
        <Box sx={{ mt: 2, p: 2, borderRadius: 2, background: '#EEF6EE', border: '1px solid #CFE5CF' }}>
            <Typography variant="body2" color="text.secondary">
                Your completion code for Prolific
            </Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mt: 0.5, flexWrap: 'wrap' }}>
                <Typography
                    sx={{ fontFamily: 'monospace', fontSize: '1.5rem', fontWeight: 700, letterSpacing: 1 }}
                >
                    {code}
                </Typography>
                <Button size="small" variant="outlined" onClick={copy}>
                    {copied ? 'Copied' : 'Copy'}
                </Button>
            </Box>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                Paste this code on Prolific to complete this part of the study.
            </Typography>
        </Box>
    );
};

const STATE_TEXT: Record<WaveView['state'], string> = {
    done: 'Answered',
    open: 'Open now',
    not_open: 'Not open yet',
    closed: 'Closed',
};

/** /study/home: every questionnaire of the study and where the participant stands with each. */
export const HomePage: React.FC = () => {
    const navigate = useNavigate();
    const [state, setState] = useState<StudyState | null>(null);

    useEffect(() => {
        getState()
            .then(setState)
            .catch(() => navigate('/study', { replace: true }));
    }, [navigate]);

    if (!state) return <Loading />;

    return (
        <StudyLayout>
            <Typography variant="h5" sx={{ fontWeight: 700, mb: 2, px: 0.5 }}>
                Your questionnaires
            </Typography>
            <Card>
                {state.waves.map((wave) => (
                    <Box
                        key={wave.id}
                        sx={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 2,
                            py: 1.5,
                            borderBottom: '1px solid #EEF1F4',
                            '&:last-of-type': { borderBottom: 'none' },
                        }}
                    >
                        <Box>
                            <Typography sx={{ fontWeight: 500 }}>{wave.label}</Typography>
                            <Typography variant="body2" color="text.secondary">
                                {wave.state === 'not_open' && wave.opensOn
                                    ? `Opens on ${wave.opensOn}`
                                    : STATE_TEXT[wave.state]}
                            </Typography>
                        </Box>
                        {wave.state === 'open' && (
                            <Button variant="contained" component={Link} to={`/study/q/${wave.id}`}>
                                Answer
                            </Button>
                        )}
                        {wave.state === 'done' && wave.code && (
                            <Button variant="text" component={Link} to={`/study/done/${wave.id}`}>
                                Show code
                            </Button>
                        )}
                    </Box>
                ))}
            </Card>
            <Box sx={{ mt: 2, px: 0.5 }}>
                <Typography variant="body2" color="text.secondary">
                    New phone, or installed Lexi again? <Link to="/study/app">Connect the app again</Link>.
                </Typography>
            </Box>
        </StudyLayout>
    );
};

/** /study/done/<wave>: thank you and the completion code, or why the questionnaire cannot be answered now. */
export const DonePage: React.FC = () => {
    const { wave } = useParams();
    const navigate = useNavigate();
    const [state, setState] = useState<StudyState | null>(null);

    useEffect(() => {
        getState()
            .then((loaded) => {
                const view = loaded.waves.find((w) => w.id === wave);
                if (!view) navigate('/study/home', { replace: true });
                else if (view.state === 'open') navigate(`/study/q/${wave}`, { replace: true });
                // the first code is given on the app page, once the app is connected
                else if (view.state === 'done' && view.id === loaded.waves[0].id && !loaded.paired)
                    navigate('/study/app', { replace: true });
                else setState(loaded);
            })
            .catch(() => navigate('/study', { replace: true }));
    }, [wave, navigate]);

    const view = state?.waves.find((w) => w.id === wave);
    if (!state || !view) return <Loading />;

    return (
        <StudyLayout>
            <Card>
                {view.state === 'done' && (
                    <>
                        <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
                            Thank you
                        </Typography>
                        <Typography color="text.secondary">Your answers were saved.</Typography>
                        {view.code && <CompletionCode code={view.code} />}
                    </>
                )}
                {view.state === 'not_open' && (
                    <>
                        <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
                            This questionnaire is not open yet
                        </Typography>
                        <Typography color="text.secondary">
                            {view.opensOn
                                ? `It opens on ${view.opensOn}.`
                                : 'Please finish the first questionnaire of the study before this one.'}
                        </Typography>
                    </>
                )}
                {view.state === 'closed' && (
                    <>
                        <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
                            This questionnaire has closed
                        </Typography>
                        <Typography color="text.secondary">
                            The time to answer it has passed. Please return this submission on Prolific; the next
                            questionnaire will reach you as usual.
                        </Typography>
                    </>
                )}
            </Card>
            <Box sx={{ mt: 2, px: 0.5 }}>
                <Link to="/study/home">All your questionnaires</Link>
            </Box>
        </StudyLayout>
    );
};
