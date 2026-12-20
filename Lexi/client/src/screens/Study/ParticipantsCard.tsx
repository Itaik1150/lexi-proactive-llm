/**
 * For researchers: who entered the study site and what each participant has sent in, with a
 * download of every answer (one row per answer). Shown on /study/preview; needs a researcher login.
 */
import { Alert, Box, Button, Typography } from '@mui/material';
import React, { useEffect, useState } from 'react';
import { Card } from './StudyLayout';
import { ParticipantsData, downloadAnswers, getParticipants } from './studyApi';

const shortDate = (iso: string): string =>
    iso
        ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/London' })
        : '';

const cellStyle = {
    padding: '6px 10px',
    borderBottom: '1px solid #EEF1F4',
    textAlign: 'left' as const,
    whiteSpace: 'nowrap' as const,
    fontSize: '0.85rem',
};

const ParticipantsCard: React.FC = () => {
    const [data, setData] = useState<ParticipantsData | null>(null);
    const [problem, setProblem] = useState('');
    const [downloading, setDownloading] = useState(false);

    useEffect(() => {
        getParticipants()
            .then(setData)
            .catch(() => setProblem('Could not load the participants.'));
    }, []);

    const download = async () => {
        setDownloading(true);
        setProblem('');
        try {
            await downloadAnswers();
        } catch (error) {
            setProblem('Could not download the answers.');
        } finally {
            setDownloading(false);
        }
    };

    return (
        <Card sx={{ mb: 3 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', mb: 1 }}>
                <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 240 }}>
                    Everyone who opened the study link. A date means the step was done on that day (UK time). The
                    file has one row per answer, with the scored value of reverse-scored items.
                </Typography>
                <Button variant="outlined" size="small" onClick={download} disabled={downloading}>
                    {downloading ? 'Preparing…' : 'Download all answers (CSV)'}
                </Button>
            </Box>
            {problem && (
                <Alert severity="warning" sx={{ mb: 1 }}>
                    {problem}
                </Alert>
            )}
            {data && data.participants.length === 0 && (
                <Typography color="text.secondary">No participant has opened the study link yet.</Typography>
            )}
            {data && data.participants.length > 0 && (
                <Box sx={{ overflowX: 'auto' }}>
                    <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                        <thead>
                            <tr>
                                {[
                                    'Prolific ID',
                                    'Nickname',
                                    'Experiment',
                                    'Day',
                                    'Consent',
                                    'App connected',
                                    ...data.waves.map((wave) => wave.label),
                                ].map((heading) => (
                                    <th key={heading} style={{ ...cellStyle, fontWeight: 700 }}>
                                        {heading}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {data.participants.map((p) => (
                                <tr key={p.prolificId}>
                                    <td style={{ ...cellStyle, fontFamily: 'monospace' }}>{p.prolificId}</td>
                                    <td style={cellStyle}>{p.username || '–'}</td>
                                    <td style={{ ...cellStyle, fontFamily: 'monospace' }} title={p.experimentId}>
                                        …{p.experimentId.slice(-4)}
                                    </td>
                                    <td style={cellStyle}>{p.studyDay ?? '–'}</td>
                                    <td style={cellStyle}>{shortDate(p.consentAt) || '–'}</td>
                                    <td style={cellStyle}>{shortDate(p.appConnectedAt) || '–'}</td>
                                    {data.waves.map((wave) => (
                                        <td key={wave.id} style={cellStyle}>
                                            {shortDate(p.waves[wave.id]) || '–'}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Box>
            )}
        </Card>
    );
};

export default ParticipantsCard;
