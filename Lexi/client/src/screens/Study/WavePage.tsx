/**
 * A questionnaire as a participant answers it: one instrument per page, saved page by page, so they
 * can leave and continue. Next works only when the page is complete; there are no asterisks.
 */
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import QuestionItem, { isAnswered } from './QuestionItem';
import { Card, NotificationCard, StudyLayout, pageItems } from './StudyLayout';
import {
    AnswerValue,
    Answers,
    OpenedWave,
    StudyPage,
    errorCode,
    openWave,
    savePage,
    submitWave,
} from './studyApi';

const MESSAGES: Record<string, string> = {
    nickname_taken: 'That nickname is already taken. Please choose another one.',
    nickname_invalid: 'Please use only letters, numbers and spaces in the nickname.',
    invalid_answers: 'Something on this page is not filled in correctly. Please check your answers.',
    network: 'We could not reach the server. Please check your connection and try again.',
    busy: 'One moment, your answers are being saved.',
};

interface PageBodyProps {
    page: StudyPage;
    answers: Answers;
    onChange: (key: string, value: AnswerValue) => void;
    note?: (key: string) => React.ReactNode;
}

/** The questions of one page. Also used by the researcher preview. */
export const PageBody: React.FC<PageBodyProps> = ({ page, answers, onChange, note }) => (
    <>
        {page.instructions && <Typography sx={{ mb: 1.5, fontWeight: 500 }}>{page.instructions}</Typography>}
        {page.blocks.map((block, index) => (
            <Box key={index} sx={{ mt: index ? 4 : 0 }}>
                {block.lead && (
                    <Typography sx={{ mb: 1, fontWeight: 500 }} color="text.secondary">
                        {block.lead}
                    </Typography>
                )}
                {block.message && <NotificationCard message={block.message} />}
                {block.items.map((item) => (
                    <QuestionItem
                        key={item.key}
                        item={item}
                        value={answers[item.key]}
                        onChange={onChange}
                        note={note?.(item.key)}
                    />
                ))}
            </Box>
        ))}
    </>
);

export const unanswered = (page: StudyPage, answers: Answers): number =>
    pageItems(page).filter((item) => !isAnswered(item.scale, answers[item.key])).length;

const WavePage: React.FC = () => {
    const { wave } = useParams();
    const navigate = useNavigate();
    const [opened, setOpened] = useState<OpenedWave | null>(null);
    const [answers, setAnswers] = useState<Answers>({});
    const [index, setIndex] = useState(0);
    const [saving, setSaving] = useState(false);
    const [problem, setProblem] = useState('');

    useEffect(() => {
        let cancelled = false;
        openWave(wave)
            .then((data) => {
                if (cancelled) return;
                if (data.wave.state !== 'open' || !data.pages.length) {
                    navigate(`/study/done/${wave}`, { replace: true });
                    return;
                }
                const done = new Set(data.completed || []);
                const firstOpen = data.pages.findIndex((page) => !done.has(page.id));
                setAnswers(data.answers || {});
                setIndex(firstOpen === -1 ? data.pages.length - 1 : firstOpen);
                setOpened(data);
            })
            .catch((error) => {
                const code = errorCode(error);
                navigate(code === 'consent_needed' ? '/study/consent' : '/study', { replace: true });
            });
        return () => {
            cancelled = true;
        };
    }, [wave, navigate]);

    const onChange = useCallback((key: string, value: AnswerValue) => {
        setProblem('');
        setAnswers((current) => ({ ...current, [key]: value }));
    }, []);

    const page = opened?.pages[index];
    const left = useMemo(() => (page ? unanswered(page, answers) : 0), [page, answers]);

    if (!opened || !page) {
        return (
            <StudyLayout>
                <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
                    <CircularProgress />
                </Box>
            </StudyLayout>
        );
    }

    const isLast = index === opened.pages.length - 1;

    const next = async () => {
        setSaving(true);
        setProblem('');
        try {
            const pageAnswers: Answers = {};
            for (const item of pageItems(page)) {
                const value = answers[item.key];
                pageAnswers[item.key] = typeof value === 'string' ? value.trim() : value;
            }
            await savePage(wave, page.id, pageAnswers);
            if (!isLast) {
                setIndex(index + 1);
                window.scrollTo({ top: 0 });
            } else {
                const state = await submitWave(wave);
                navigate(state.next.step === 'app' ? '/study/app' : `/study/done/${wave}`, { replace: true });
            }
        } catch (error) {
            const code = errorCode(error);
            if (code.startsWith('wave_')) navigate(`/study/done/${wave}`, { replace: true });
            else setProblem(MESSAGES[code] || MESSAGES.network);
        }
        setSaving(false);
    };

    return (
        <StudyLayout
            progress={(index / opened.pages.length) * 100}
            progressLabel={`Page ${index + 1} of ${opened.pages.length}`}
        >
            {index === 0 && (
                <Box sx={{ mb: 2, px: 0.5 }}>
                    <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>
                        {opened.title}
                    </Typography>
                    <Typography color="text.secondary">{opened.intro}</Typography>
                </Box>
            )}
            <Card>
                <PageBody page={page} answers={answers} onChange={onChange} />
            </Card>
            {problem && (
                <Alert severity="warning" sx={{ mt: 2 }}>
                    {problem}
                </Alert>
            )}
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    mt: 2.5,
                    mb: 6,
                    gap: 2,
                }}
            >
                <Button
                    variant="outlined"
                    disabled={index === 0 || saving}
                    onClick={() => {
                        setProblem('');
                        setIndex(index - 1);
                        window.scrollTo({ top: 0 });
                    }}
                >
                    Back
                </Button>
                <Typography variant="body2" color="text.secondary" sx={{ flex: 1, textAlign: 'right' }}>
                    {left > 0 ? `${left} ${left === 1 ? 'question' : 'questions'} left on this page` : ''}
                </Typography>
                <Button variant="contained" disabled={left > 0 || saving} onClick={next} sx={{ minWidth: 110 }}>
                    {saving ? <CircularProgress size={22} color="inherit" /> : isLast ? 'Finish' : 'Next'}
                </Button>
            </Box>
        </StudyLayout>
    );
};

export default WavePage;
