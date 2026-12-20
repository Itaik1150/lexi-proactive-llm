/**
 * Getting the app, without a login page (docs/QUESTIONNAIRE_SITE_PLAN.md, section 9).
 *
 *   /study/app           the participant's page: a QR code on a computer, the install steps on an Android phone.
 *                        It waits until the app was opened with the code, then shows the first completion code.
 *   /study/phone/<code>  what the QR code opens on the phone: download, install, "Open Lexi".
 *   /pair/<code>         loaded inside the app: hands the one-time code in and goes to the chat.
 *
 * The QR code is drawn in this browser; the code is never sent to another service.
 */
import { Alert, Box, Button, TextField, Typography } from '@mui/material';
import { QRCodeSVG } from 'qrcode.react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { getActiveUser } from '@DAL/server-requests/users';
import { CompletionCode, Loading } from './ParticipantPages';
import { Card, StudyLayout } from './StudyLayout';
import { StudyState, createPairing, downloadUrl, exchangePairing, getState, isAndroid } from './studyApi';

const ANDROID_PACKAGE = 'com.example.lexiparticipant';
const POLL_MS = 4000;

const openAppLink = (code: string) => `intent://pair/${code}#Intent;scheme=lexi;package=${ANDROID_PACKAGE};end`;
const spaced = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;

const Step: React.FC<{ number: number; children: React.ReactNode }> = ({ number, children }) => (
    <Box sx={{ display: 'flex', gap: 1.5, mb: 2, alignItems: 'flex-start' }}>
        <Box
            sx={{
                flex: '0 0 28px',
                height: 28,
                borderRadius: '50%',
                background: '#2F6FB5',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '0.9rem',
            }}
        >
            {number}
        </Box>
        <Box sx={{ flex: 1 }}>{children}</Box>
    </Box>
);

/** Download, install, open: the same three steps wherever they are shown on an Android phone. */
const InstallSteps: React.FC<{ code: string }> = ({ code }) => (
    <>
        <Step number={1}>
            <Typography sx={{ mb: 1 }}>Download Lexi and open the downloaded file to install it.</Typography>
            <Button variant="contained" href={downloadUrl()}>
                Download Lexi
            </Button>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                If your phone asks, allow installing from this source. Lexi needs Android 8.0 or newer.
            </Typography>
        </Step>
        <Step number={2}>
            <Typography sx={{ mb: 1 }}>
                When the installation has finished, come back to this page and open Lexi from here.
            </Typography>
            <Button variant="outlined" href={openAppLink(code)}>
                Open Lexi
            </Button>
        </Step>
        <Step number={3}>
            <Typography>
                If the button does nothing, open Lexi from your apps and type this code:{' '}
                <b style={{ fontFamily: 'monospace', fontSize: '1.1rem' }}>{spaced(code)}</b>
            </Typography>
        </Step>
    </>
);

export const AppPage: React.FC = () => {
    const navigate = useNavigate();
    const [state, setState] = useState<StudyState | null>(null);
    const [code, setCode] = useState('');
    const [problem, setProblem] = useState(false);
    const asked = useRef(false);

    const newCode = useCallback(async () => {
        setProblem(false);
        try {
            setCode((await createPairing()).code);
        } catch (error) {
            setProblem(true);
        }
    }, []);

    useEffect(() => {
        let stopped = false;
        const refresh = async () => {
            try {
                const loaded = await getState();
                if (stopped) return;
                if (!loaded.account) {
                    navigate('/study', { replace: true });
                    return;
                }
                setState(loaded);
                if (!loaded.paired && !asked.current) {
                    asked.current = true;
                    newCode();
                }
            } catch (error) {
                if (!stopped && !asked.current) navigate('/study', { replace: true });
            }
        };
        refresh();
        const timer = setInterval(refresh, POLL_MS);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [navigate, newCode]);

    if (!state) return <Loading />;

    const firstCode = state.waves[0]?.code;
    const phoneLink = code ? `${window.location.origin}/study/phone/${code}` : '';

    return (
        <StudyLayout>
            {state.paired && (
                <Card sx={{ mb: 2 }}>
                    <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
                        Lexi is connected
                    </Typography>
                    <Typography color="text.secondary">
                        You are all set. Talk with Lexi on your phone whenever you like, at least 4 times in each
                        week.
                    </Typography>
                    {firstCode && <CompletionCode code={firstCode} />}
                    {!code && (
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                            New phone, or installed Lexi again?{' '}
                            <Button size="small" onClick={newCode}>
                                Connect again
                            </Button>
                        </Typography>
                    )}
                </Card>
            )}
            {problem && (
                <Alert severity="warning" sx={{ mb: 2 }} action={<Button onClick={newCode}>Try again</Button>}>
                    We could not prepare your code.
                </Alert>
            )}
            {code && (
                <Card>
                    <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>
                        {state.paired ? 'Connect Lexi again' : 'Last step: get Lexi on your phone'}
                    </Typography>
                    {isAndroid() ? (
                        <Box sx={{ mt: 2 }}>
                            <InstallSteps code={code} />
                        </Box>
                    ) : (
                        <>
                            <Typography color="text.secondary" sx={{ mb: 2 }}>
                                Lexi runs on Android phones. Scan this code with the camera of your Android phone
                                and follow the steps there.
                            </Typography>
                            <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'center' }}>
                                <Box
                                    sx={{
                                        p: 1.5,
                                        background: '#fff',
                                        border: '1px solid #E3E7EC',
                                        borderRadius: 2,
                                        lineHeight: 0,
                                    }}
                                >
                                    <QRCodeSVG value={phoneLink} size={184} level="M" />
                                </Box>
                                <Box sx={{ flex: 1, minWidth: 220 }}>
                                    <Typography sx={{ mb: 1 }}>Cannot scan? On your phone, open:</Typography>
                                    <Typography sx={{ fontFamily: 'monospace', wordBreak: 'break-all', mb: 2 }}>
                                        {phoneLink}
                                    </Typography>
                                    <Typography variant="body2" color="text.secondary">
                                        Already installed Lexi? Open it and type the code{' '}
                                        <b style={{ fontFamily: 'monospace' }}>{spaced(code)}</b>.
                                    </Typography>
                                </Box>
                            </Box>
                        </>
                    )}
                    {!state.paired && (
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 2.5 }}>
                            Keep this page open. When Lexi opens on your phone, your completion code appears here.
                        </Typography>
                    )}
                </Card>
            )}
        </StudyLayout>
    );
};

export const PhonePage: React.FC = () => {
    const { code } = useParams();
    const clean = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return (
        <StudyLayout>
            <Card>
                <Typography variant="h5" sx={{ fontWeight: 700, mb: 2 }}>
                    Get Lexi on this phone
                </Typography>
                {isAndroid() ? (
                    <InstallSteps code={clean} />
                ) : (
                    <Typography color="text.secondary">
                        Lexi runs on Android phones only. Please open this page on your Android phone.
                    </Typography>
                )}
            </Card>
        </StudyLayout>
    );
};

/**
 * Inside the app. With a code in the address it is handed in at once; without one (the app was
 * opened from the phone's app list) the participant types it. Whoever is already signed in goes
 * straight to their chat.
 */
export const PairPage: React.FC = () => {
    const { code } = useParams();
    const [typed, setTyped] = useState('');
    const [busy, setBusy] = useState(true);
    const [problem, setProblem] = useState('');

    const enter = (experimentId: string) => window.location.replace(`/e/${experimentId}`);

    const pair = useCallback(async (value: string, quiet: boolean) => {
        setBusy(true);
        setProblem('');
        try {
            enter((await exchangePairing(value)).experimentId);
            return;
        } catch (error) {
            // A code that was already used: if this app is signed in, that is all that matters.
            try {
                const user = await getActiveUser();
                if (user && !user.isAdmin && user.experimentId) {
                    enter(String(user.experimentId));
                    return;
                }
            } catch (ignored) {
                /* not signed in */
            }
            if (!quiet) setProblem('This code is not valid any more. Please get a new one on the study page.');
        }
        setBusy(false);
    }, []);

    useEffect(() => {
        pair(code || '', !code);
    }, [code, pair]);

    if (busy) return <Loading />;

    return (
        <StudyLayout>
            <Card>
                <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
                    Connect Lexi
                </Typography>
                <Typography color="text.secondary" sx={{ mb: 2 }}>
                    Enter the code from the study page.
                </Typography>
                <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
                    <TextField
                        size="small"
                        value={typed}
                        onChange={(event) => setTyped(event.target.value.toUpperCase().slice(0, 12))}
                        placeholder="ABCD 2345"
                        inputProps={{ 'aria-label': 'Code', style: { fontFamily: 'monospace', letterSpacing: 2 } }}
                    />
                    <Button
                        variant="contained"
                        disabled={typed.replace(/[^A-Z0-9]/g, '').length < 8}
                        onClick={() => pair(typed, false)}
                    >
                        Connect
                    </Button>
                </Box>
                {problem && (
                    <Alert severity="warning" sx={{ mt: 2 }}>
                        {problem}
                    </Alert>
                )}
                <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                    You get the code at the end of the first questionnaire of the study, on the page{' '}
                    <i>get Lexi on your phone</i>.
                </Typography>
            </Card>
        </StudyLayout>
    );
};
