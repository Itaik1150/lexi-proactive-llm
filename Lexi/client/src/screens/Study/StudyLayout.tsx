/** The frame of every study page: a quiet header and one column that reads well on a phone and on a computer. */
import { Box, LinearProgress, Paper, Typography } from '@mui/material';
import React from 'react';
import { ACCENT } from './QuestionItem';
import { StudyBlock, StudyPage } from './studyApi';

interface StudyLayoutProps {
    /** 0 to 100; no bar when left out. */
    progress?: number;
    progressLabel?: string;
    wide?: boolean;
    children: React.ReactNode;
}

export const StudyLayout: React.FC<StudyLayoutProps> = ({ progress, progressLabel, wide, children }) => (
    <Box sx={{ minHeight: '100vh', background: '#F3F5F8', display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ background: '#fff', borderBottom: '1px solid #E3E7EC', position: 'sticky', top: 0, zIndex: 5 }}>
            <Box
                sx={{
                    maxWidth: wide ? 1100 : 760,
                    mx: 'auto',
                    px: 2,
                    py: 1.25,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                }}
            >
                <Typography sx={{ fontWeight: 700, fontSize: '1.15rem', color: ACCENT }}>Lexi study</Typography>
                {progressLabel && (
                    <Typography variant="body2" color="text.secondary">
                        {progressLabel}
                    </Typography>
                )}
            </Box>
            {progress !== undefined && (
                <LinearProgress
                    variant="determinate"
                    value={progress}
                    sx={{ height: 4, background: '#E3E7EC', '& .MuiLinearProgress-bar': { background: ACCENT } }}
                />
            )}
        </Box>
        <Box
            sx={{
                width: '100%',
                maxWidth: wide ? 1100 : 760,
                mx: 'auto',
                px: { xs: 1.5, sm: 2 },
                py: { xs: 2, sm: 4 },
                flex: 1,
            }}
        >
            {children}
        </Box>
    </Box>
);

export const Card: React.FC<{ children: React.ReactNode; sx?: object }> = ({ children, sx }) => (
    <Paper elevation={0} sx={{ p: { xs: 2, sm: 3.5 }, borderRadius: 3, border: '1px solid #E3E7EC', ...sx }}>
        {children}
    </Paper>
);

/** The notification a block asks about, drawn the way it looked on the phone. */
export const NotificationCard: React.FC<{ message: NonNullable<StudyBlock['message']> }> = ({ message }) => (
    <Box
        sx={{
            background: '#F3F5F8',
            border: '1px solid #E3E7EC',
            borderRadius: 2.5,
            p: 1.75,
            mb: 1,
            maxWidth: 520,
        }}
    >
        <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
            <Typography variant="caption" sx={{ fontWeight: 700 }}>
                Lexi
            </Typography>
            <Typography variant="caption" color="text.secondary">
                {message.when}
            </Typography>
        </Box>
        <Typography>{message.text}</Typography>
    </Box>
);

export const pageItems = (page: StudyPage) => page.blocks.flatMap((block) => block.items);
