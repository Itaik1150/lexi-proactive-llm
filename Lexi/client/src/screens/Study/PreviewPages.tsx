/**
 * For researchers: every questionnaire of the study exactly as a participant will see it, and the
 * same content on one long page with what a participant never sees (instrument, source, construct,
 * item keys, reverse-scored items). Nothing here is saved. Needs a researcher login.
 *
 *   /study/preview                        the schedule and the list of questionnaires
 *   /study/preview/<questionnaire>        page by page, as a participant
 *   /study/preview/<questionnaire>/all    everything on one page, with the researcher's notes
 *   /study/preview/consent                the consent text
 */
import { Alert, Box, Button, Chip, FormControlLabel, Switch, Typography } from '@mui/material';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ConsentBody, Loading, Notice } from './ParticipantPages';
import ParticipantsCard from './ParticipantsCard';
import { Card, StudyLayout, pageItems } from './StudyLayout';
import { PageBody, unanswered } from './WavePage';
import {
    AnswerValue,
    Answers,
    PreviewData,
    PreviewItem,
    PreviewPage,
    PreviewQuestionnaire,
    Scale,
    StudyItem,
    StudyPage,
    getPreview,
} from './studyApi';

const SAMPLE_MESSAGES = {
    answered: { text: 'Hi Sam, how did the interview go today?', when: 'Tuesday at 14:32' },
    unanswered: { text: 'Hi Sam, how is your day going?', when: 'Wednesday at 10:05' },
};
const SECONDS_PER_ITEM = 7;

const allItems = (page: PreviewPage): PreviewItem[] => [
    ...(page.items || []),
    ...(page.answered?.items || []),
    ...(page.unanswered?.items || []),
];

const toStudyItem = (page: PreviewPage, item: PreviewItem): StudyItem => ({
    key: item.key,
    text: `${page.stem || ''}${item.text}`,
    scale: item.scale || page.scale,
});

/** The page as the server would send it to a participant (server: definitions.ts, publicPage). */
const toStudyPage = (page: PreviewPage): StudyPage => {
    if (page.type === 'notificationReview') {
        return {
            id: page.id,
            type: 'notificationReview',
            instructions: page.instructions,
            blocks: (['answered', 'unanswered'] as const).map((kind) => ({
                lead: page[kind].lead,
                message: SAMPLE_MESSAGES[kind],
                items: page[kind].items.map((item) => toStudyItem(page, item)),
            })),
        };
    }
    return {
        id: page.id,
        type: page.type || 'items',
        instructions: page.instructions,
        blocks: [{ items: (page.items || []).map((item) => toStudyItem(page, item)) }],
    };
};

const visiblePages = (q: PreviewQuestionnaire, notifications: boolean): PreviewPage[] =>
    q.pages.filter(
        (page) =>
            !page.showIf || page.showIf.notifications === undefined || page.showIf.notifications === notifications,
    );

const itemCount = (q: PreviewQuestionnaire, notifications: boolean): number =>
    visiblePages(q, notifications).reduce((sum, page) => sum + allItems(page).length, 0);

const minutes = (items: number): string => {
    const m = Math.max(1, Math.round((items * SECONDS_PER_ITEM) / 60));
    return `about ${m} ${m === 1 ? 'minute' : 'minutes'}`;
};

const describeScale = (scale?: Scale): string => {
    if (!scale) return '';
    switch (scale.type) {
        case 'likert': {
            const labels = Object.keys(scale.labels).length;
            const ends = `${scale.labels['1']} … ${scale.labels[String(scale.points)]}`;
            return `1–${scale.points} (${ends})${
                labels === scale.points ? ', every point labelled' : ', ends labelled'
            }`;
        }
        case 'slider':
            return `slider ${scale.min}–${scale.max}`;
        case 'number':
            return `typed number ${scale.min}–${scale.max}`;
        case 'choice':
            return `one of: ${scale.options.map((o) => o.label).join(', ')}`;
        case 'text':
            return `text, ${scale.minLength || 0}–${scale.maxLength} characters`;
        default:
            return '';
    }
};

const usePreview = () => {
    const [data, setData] = useState<PreviewData | null>(null);
    const [denied, setDenied] = useState(false);
    useEffect(() => {
        getPreview()
            .then(setData)
            .catch(() => setDenied(true));
    }, []);
    return { data, denied };
};

const Denied: React.FC = () => (
    <Notice title="Researchers only">
        This page shows the study's questionnaires to the research team. Please{' '}
        <Link to="/admin/login">sign in</Link> and open it again.
    </Notice>
);

const PreviewBar: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
    <Box
        className="no-print"
        sx={{
            mb: 2,
            px: 2,
            py: 1,
            borderRadius: 2,
            background: '#FFF7E0',
            border: '1px solid #F0DFA8',
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            flexWrap: 'wrap',
        }}
    >
        <Typography variant="body2" sx={{ fontWeight: 700 }}>
            Preview: nothing is saved
        </Typography>
        {children}
        <Box sx={{ flex: 1 }} />
        <Link to="/study/preview">All questionnaires</Link>
    </Box>
);

export const PreviewIndex: React.FC = () => {
    const { data, denied } = usePreview();
    if (denied) return <Denied />;
    if (!data) return <Loading />;
    const byId = Object.fromEntries(data.questionnaires.map((q) => [q.id, q]));

    return (
        <StudyLayout wide>
            <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>
                The study's questionnaires
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
                What participants answer on the study site, and when. Open a questionnaire to see it exactly as a
                participant does, or on one page with its sources.
            </Typography>

            <Typography sx={{ fontWeight: 700, mb: 1 }}>Questionnaires</Typography>
            <Card sx={{ mb: 3 }}>
                <Row
                    title={data.consent.title}
                    tags={[data.consent.draft && 'draft', `version ${data.consent.version}`]}
                    detail="Shown once, before the first questionnaire."
                    links={[{ to: '/study/preview/consent', label: 'Read' }]}
                />
                {data.questionnaires.map((q) => {
                    const withNotifications = itemCount(q, true);
                    const without = itemCount(q, false);
                    const size =
                        withNotifications === without
                            ? `${without} questions, ${minutes(without)}`
                            : `${without} questions (${minutes(
                                  without,
                              )}); ${withNotifications} for participants who get notifications (${minutes(
                                  withNotifications,
                              )})`;
                    return (
                        <Row
                            key={q.id}
                            title={q.title}
                            tags={[q.id, q.draft && 'draft', `version ${q.version}`]}
                            detail={`${q.pages.length} pages. ${size}.`}
                            links={[
                                { to: `/study/preview/${q.id}`, label: 'As a participant' },
                                { to: `/study/preview/${q.id}/all`, label: 'On one page, with sources' },
                            ]}
                        />
                    );
                })}
            </Card>

            <Typography sx={{ fontWeight: 700, mb: 1 }}>Participants and answers</Typography>
            <ParticipantsCard />

            <Typography sx={{ fontWeight: 700, mb: 1 }}>Schedule</Typography>
            <Card>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                    Day 1 is the day the participant's account is made (end of the first questionnaire). A check-in
                    closes when the next one opens.
                </Typography>
                {data.waves.map((wave, index) => {
                    const next = data.waves[index + 1];
                    const closes =
                        index === 0
                            ? 'open until answered'
                            : next
                              ? `open on days ${wave.opensOnDay}–${next.opensOnDay - 1}`
                              : `open on days ${wave.opensOnDay}–${wave.opensOnDay + (wave.openForDays || 7) - 1}`;
                    return (
                        <Box
                            key={wave.id}
                            sx={{
                                display: 'flex',
                                gap: 2,
                                py: 1,
                                borderBottom: '1px solid #EEF1F4',
                                '&:last-of-type': { borderBottom: 'none' },
                                flexWrap: 'wrap',
                            }}
                        >
                            <Typography sx={{ width: 70, fontWeight: 700 }}>Day {wave.opensOnDay}</Typography>
                            <Typography sx={{ width: 180 }}>{wave.label}</Typography>
                            <Typography sx={{ flex: 1, minWidth: 180 }} color="text.secondary">
                                {byId[wave.questionnaire]?.title || wave.questionnaire}, {closes}
                            </Typography>
                            <Typography variant="body2" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
                                /study/{index === 0 ? '' : wave.id}
                            </Typography>
                        </Box>
                    );
                })}
            </Card>
        </StudyLayout>
    );
};

interface RowProps {
    title: string;
    tags: (string | false | undefined)[];
    detail: string;
    links: { to: string; label: string }[];
}

const Row: React.FC<RowProps> = ({ title, tags, detail, links }) => (
    <Box sx={{ py: 1.5, borderBottom: '1px solid #EEF1F4', '&:last-of-type': { borderBottom: 'none' } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography sx={{ fontWeight: 500, fontSize: '1.05rem' }}>{title}</Typography>
            {tags.filter(Boolean).map((tag) => (
                <Chip
                    key={String(tag)}
                    label={tag}
                    size="small"
                    color={tag === 'draft' ? 'warning' : 'default'}
                    variant="outlined"
                />
            ))}
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
            {detail}
        </Typography>
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            {links.map((link) => (
                <Link key={link.to} to={link.to}>
                    {link.label}
                </Link>
            ))}
        </Box>
    </Box>
);

const NotificationSwitch: React.FC<{ value: boolean; onChange: (value: boolean) => void; show: boolean }> = ({
    value,
    onChange,
    show,
}) =>
    show ? (
        <FormControlLabel
            control={<Switch size="small" checked={value} onChange={(event) => onChange(event.target.checked)} />}
            label={<Typography variant="body2">Participant gets notifications</Typography>}
            sx={{ m: 0 }}
        />
    ) : null;

const useQuestionnaire = () => {
    const { questionnaire } = useParams();
    const { data, denied } = usePreview();
    const q = data?.questionnaires.find((item) => item.id === questionnaire) || null;
    return { data, denied, q };
};

/** Page by page, as a participant. */
export const PreviewPaged: React.FC = () => {
    const { data, denied, q } = useQuestionnaire();
    const [notifications, setNotifications] = useState(true);
    const [index, setIndex] = useState(0);
    const [answers, setAnswers] = useState<Answers>({});
    const onChange = useCallback(
        (key: string, value: AnswerValue) => setAnswers((current) => ({ ...current, [key]: value })),
        [],
    );

    const pages = useMemo(() => (q ? visiblePages(q, notifications) : []), [q, notifications]);
    const current = pages[Math.min(index, Math.max(pages.length - 1, 0))];
    const page = useMemo(() => (current ? toStudyPage(current) : null), [current]);

    if (denied) return <Denied />;
    if (!data) return <Loading />;
    if (!q || !page) return <Notice title="No such questionnaire" />;

    const at = Math.min(index, pages.length - 1);
    const left = unanswered(page, answers);
    const conditional = q.pages.some((p) => p.showIf);

    return (
        <StudyLayout progress={(at / pages.length) * 100} progressLabel={`Page ${at + 1} of ${pages.length}`}>
            <PreviewBar>
                <NotificationSwitch value={notifications} onChange={setNotifications} show={conditional} />
                <Link to={`/study/preview/${q.id}/all`}>On one page</Link>
            </PreviewBar>
            {at === 0 && (
                <Box sx={{ mb: 2, px: 0.5 }}>
                    <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>
                        {q.title}
                    </Typography>
                    <Typography color="text.secondary">{q.intro}</Typography>
                </Box>
            )}
            <Card>
                <PageBody page={page} answers={answers} onChange={onChange} />
            </Card>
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
                    disabled={at === 0}
                    onClick={() => {
                        setIndex(at - 1);
                        window.scrollTo({ top: 0 });
                    }}
                >
                    Back
                </Button>
                <Typography variant="body2" color="text.secondary" sx={{ flex: 1, textAlign: 'right' }}>
                    {left > 0 ? `${left} ${left === 1 ? 'question' : 'questions'} left on this page` : ''}
                </Typography>
                <Button
                    variant="contained"
                    disabled={at === pages.length - 1}
                    onClick={() => {
                        setIndex(at + 1);
                        window.scrollTo({ top: 0 });
                    }}
                    sx={{ minWidth: 110 }}
                >
                    Next
                </Button>
            </Box>
            <Typography variant="body2" color="text.secondary" className="no-print" sx={{ mb: 4 }}>
                In this preview Next always works. For a participant it works only when every question of the page
                is answered.
            </Typography>
        </StudyLayout>
    );
};

const ItemNote: React.FC<{ item: PreviewItem }> = ({ item }) => (
    <Box component="span" sx={{ mr: 1, whiteSpace: 'nowrap' }}>
        <Box
            component="span"
            sx={{
                fontFamily: 'monospace',
                fontSize: '0.8rem',
                color: '#6B7785',
                background: '#F3F5F8',
                px: 0.75,
                py: 0.25,
                borderRadius: 1,
            }}
        >
            {item.key}
        </Box>
        {item.reverse && (
            <Box
                component="span"
                title="Reverse-scored in the analysis"
                sx={{ ml: 0.5, fontSize: '0.75rem', fontWeight: 700, color: '#B45309' }}
            >
                R
            </Box>
        )}
        {item.attention && (
            <Box component="span" sx={{ ml: 0.5, fontSize: '0.75rem', fontWeight: 700, color: '#B45309' }}>
                attention check
            </Box>
        )}
    </Box>
);

/** Everything on one page, with what only the researcher sees. */
export const PreviewAll: React.FC = () => {
    const { data, denied, q } = useQuestionnaire();
    const [notifications, setNotifications] = useState(true);
    const [answers, setAnswers] = useState<Answers>({});
    const onChange = useCallback(
        (key: string, value: AnswerValue) => setAnswers((current) => ({ ...current, [key]: value })),
        [],
    );

    if (denied) return <Denied />;
    if (!data) return <Loading />;
    if (!q) return <Notice title="No such questionnaire" />;

    const pages = visiblePages(q, notifications);
    const total = pages.reduce((sum, page) => sum + allItems(page).length, 0);
    const conditional = q.pages.some((p) => p.showIf);
    const waves = data.waves.filter((wave) => wave.questionnaire === q.id);

    return (
        <StudyLayout wide>
            <PreviewBar>
                <NotificationSwitch value={notifications} onChange={setNotifications} show={conditional} />
                <Link to={`/study/preview/${q.id}`}>As a participant</Link>
                <Button size="small" onClick={() => window.print()}>
                    Print
                </Button>
            </PreviewBar>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
                <Typography variant="h5" sx={{ fontWeight: 700 }}>
                    {q.title}
                </Typography>
                {q.draft && <Chip label="draft" size="small" color="warning" variant="outlined" />}
                <Chip label={`version ${q.version}`} size="small" variant="outlined" />
            </Box>
            <Typography color="text.secondary" sx={{ mb: 0.5 }}>
                {q.intro}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                {pages.length} pages, {total} questions, {minutes(total)}. Asked at:{' '}
                {waves.map((w) => `${w.label} (day ${w.opensOnDay})`).join(', ') || 'no wave'}.
            </Typography>

            {pages.map((page, pageIndex) => {
                const study = toStudyPage(page);
                const notes = Object.fromEntries(allItems(page).map((item) => [item.key, item]));
                const reversed = allItems(page).filter((item) => item.reverse).length;
                return (
                    <Card key={page.id} sx={{ mb: 3, breakInside: 'avoid-page' }}>
                        <Box sx={{ mb: 2, pb: 1.5, borderBottom: '2px solid #E3E7EC' }}>
                            <Typography variant="overline" color="text.secondary">
                                Page {pageIndex + 1} of {pages.length}
                            </Typography>
                            <Typography sx={{ fontWeight: 700, fontSize: '1.15rem' }}>
                                {page.instrument}
                            </Typography>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: { xs: '1fr', sm: '110px 1fr' },
                                    columnGap: 2,
                                    rowGap: 0.25,
                                    mt: 0.75,
                                }}
                            >
                                <Fact label="Measures" value={page.construct} />
                                <Fact label="Source" value={page.source} />
                                <Fact label="Scale" value={describeScale(page.scale) || 'set per question'} />
                                <Fact
                                    label="Items"
                                    value={`${pageItems(study).length}${
                                        reversed ? `, ${reversed} reverse-scored (R)` : ''
                                    }; order ${page.randomizeItems ? 'random per participant' : 'fixed'}`}
                                />
                                {page.showIf && (
                                    <Fact
                                        label="Shown to"
                                        value={
                                            page.showIf.notifications
                                                ? 'participants whose condition sends notifications'
                                                : 'participants whose condition sends no notifications'
                                        }
                                    />
                                )}
                            </Box>
                        </Box>
                        {page.type === 'notificationReview' && (
                            <Alert severity="info" sx={{ mb: 2 }}>
                                The two messages below are examples. A participant sees their own: the most recent
                                notification they replied to and the most recent one they neither tapped nor
                                answered since the previous questionnaire. A block with no such notification is
                                left out, and the page is skipped when there is none at all.
                            </Alert>
                        )}
                        {page.type === 'account' && (
                            <Alert severity="info" sx={{ mb: 2 }}>
                                Finishing this page creates the participant's Lexi account. The nickname is the
                                name Lexi uses.
                            </Alert>
                        )}
                        <PageBody
                            page={study}
                            answers={answers}
                            onChange={onChange}
                            note={(key) => <ItemNote item={notes[key]} />}
                        />
                    </Card>
                );
            })}
        </StudyLayout>
    );
};

const Fact: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <>
        <Typography variant="body2" color="text.secondary">
            {label}
        </Typography>
        <Typography variant="body2">{value}</Typography>
    </>
);

export const PreviewConsent: React.FC = () => {
    const { data, denied } = usePreview();
    if (denied) return <Denied />;
    if (!data) return <Loading />;
    return (
        <StudyLayout>
            <PreviewBar />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 2 }}>
                <Typography variant="h5" sx={{ fontWeight: 700 }}>
                    {data.consent.title}
                </Typography>
                {data.consent.draft && <Chip label="draft" size="small" color="warning" variant="outlined" />}
                <Chip label={`version ${data.consent.version}`} size="small" variant="outlined" />
            </Box>
            <Card>
                <ConsentBody consent={data.consent} />
                <Typography sx={{ mt: 1 }} color="text.secondary">
                    ☐ {data.consent.agreeLabel}
                </Typography>
            </Card>
        </StudyLayout>
    );
};
