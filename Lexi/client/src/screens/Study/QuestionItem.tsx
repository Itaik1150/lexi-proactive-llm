/**
 * One question of a study questionnaire, drawn from its scale: a point scale, a slider, a number,
 * one of several options, or a short text. Used by the participant pages and by the researcher preview.
 */
import { Box, Slider, TextField, Typography } from '@mui/material';
import React from 'react';
import { AnswerValue, Scale, StudyItem } from './studyApi';

export const ACCENT = '#2F6FB5';
const BORDER = '#C9D1D9';

/** Is this value a complete answer on this scale? (The server checks again.) */
export const isAnswered = (scale: Scale, value: AnswerValue | undefined): boolean => {
    if (value === undefined || value === null || value === '') return false;
    switch (scale.type) {
        case 'likert':
            return Number.isInteger(value) && Number(value) >= 1 && Number(value) <= scale.points;
        case 'slider':
        case 'number': {
            const n = typeof value === 'number' ? value : /^\d+$/.test(String(value).trim()) ? Number(value) : NaN;
            return Number.isFinite(n) && n >= scale.min && n <= scale.max;
        }
        case 'choice':
            return scale.options.some((o) => o.value === value);
        case 'text': {
            const { length } = String(value).trim();
            return length >= (scale.minLength || 0) && length <= scale.maxLength;
        }
        default:
            return false;
    }
};

interface ScaleProps<S> {
    name: string;
    scale: S;
    value: AnswerValue | undefined;
    onChange: (value: AnswerValue) => void;
}

const hiddenInput: React.CSSProperties = { position: 'absolute', opacity: 0, width: 0, height: 0 };

const LikertScale: React.FC<ScaleProps<Extract<Scale, { type: 'likert' }>>> = ({
    name,
    scale,
    value,
    onChange,
}) => {
    const points = Array.from({ length: scale.points }, (_, i) => i + 1);
    const everyPointLabelled = points.every((p) => scale.labels[String(p)]);
    return (
        <Box sx={{ maxWidth: 640 }}>
            <Box
                role="radiogroup"
                sx={{ display: 'flex', justifyContent: 'space-between', gap: { xs: 0.5, sm: 1 } }}
            >
                {points.map((point) => {
                    const selected = value === point;
                    return (
                        <Box
                            key={point}
                            component="label"
                            sx={{
                                flex: '1 1 0',
                                minWidth: 0,
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                cursor: 'pointer',
                            }}
                        >
                            <input
                                type="radio"
                                name={name}
                                value={point}
                                checked={selected}
                                onChange={() => onChange(point)}
                                style={hiddenInput}
                            />
                            <Box
                                sx={{
                                    width: { xs: 36, sm: 42 },
                                    height: { xs: 36, sm: 42 },
                                    maxWidth: '100%',
                                    borderRadius: '50%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontWeight: 500,
                                    border: `2px solid ${selected ? ACCENT : BORDER}`,
                                    background: selected ? ACCENT : '#fff',
                                    color: selected ? '#fff' : '#333',
                                    transition: 'background 0.1s, border-color 0.1s',
                                    'input:focus-visible + &': {
                                        outline: `3px solid ${ACCENT}55`,
                                        outlineOffset: '2px',
                                    },
                                    '&:hover': { borderColor: ACCENT },
                                }}
                            >
                                {point}
                            </Box>
                            {everyPointLabelled && (
                                <Typography
                                    variant="caption"
                                    color="text.secondary"
                                    textAlign="center"
                                    sx={{ mt: 0.5, lineHeight: 1.2 }}
                                >
                                    {scale.labels[String(point)]}
                                </Typography>
                            )}
                        </Box>
                    );
                })}
            </Box>
            {!everyPointLabelled && (
                <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, mt: 0.75 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ maxWidth: '48%' }}>
                        {scale.labels['1']}
                    </Typography>
                    <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ maxWidth: '48%', textAlign: 'right' }}
                    >
                        {scale.labels[String(scale.points)]}
                    </Typography>
                </Box>
            )}
        </Box>
    );
};

const SliderScale: React.FC<ScaleProps<Extract<Scale, { type: 'slider' }>>> = ({ scale, value, onChange }) => {
    const touched = typeof value === 'number';
    return (
        <Box sx={{ px: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <Slider
                    min={scale.min}
                    max={scale.max}
                    step={scale.step || 1}
                    value={touched ? (value as number) : Math.round((scale.min + scale.max) / 2)}
                    onChange={(_, v) => onChange(v as number)}
                    // Until the participant moves it, the slider shows no value of its own.
                    sx={{ color: touched ? ACCENT : BORDER, '& .MuiSlider-thumb': { opacity: touched ? 1 : 0.5 } }}
                />
                <Typography sx={{ minWidth: 40, textAlign: 'right', fontWeight: 500 }}>
                    {touched ? value : '–'}
                </Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">
                    {scale.labels?.min ?? scale.min}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                    {scale.labels?.max ?? scale.max}
                </Typography>
            </Box>
        </Box>
    );
};

const NumberScale: React.FC<ScaleProps<Extract<Scale, { type: 'number' }>>> = ({
    name,
    scale,
    value,
    onChange,
}) => (
    <TextField
        name={name}
        size="small"
        value={value ?? ''}
        onChange={(event) => {
            const digits = event.target.value.replace(/[^\d]/g, '').slice(0, 4);
            onChange(digits === '' ? '' : Number(digits));
        }}
        inputProps={{ inputMode: 'numeric', 'aria-label': name }}
        helperText={`A number from ${scale.min} to ${scale.max}`}
        error={value !== undefined && value !== '' && !isAnswered(scale, value)}
        sx={{ width: 220 }}
    />
);

const ChoiceScale: React.FC<ScaleProps<Extract<Scale, { type: 'choice' }>>> = ({
    name,
    scale,
    value,
    onChange,
}) => (
    <Box role="radiogroup" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {scale.options.map((option) => {
            const selected = value === option.value;
            return (
                <Box
                    key={option.value}
                    component="label"
                    sx={{
                        cursor: 'pointer',
                        px: 2,
                        py: 1,
                        borderRadius: '999px',
                        border: `2px solid ${selected ? ACCENT : BORDER}`,
                        background: selected ? ACCENT : '#fff',
                        color: selected ? '#fff' : '#333',
                        '&:hover': { borderColor: ACCENT },
                    }}
                >
                    <input
                        type="radio"
                        name={name}
                        value={option.value}
                        checked={selected}
                        onChange={() => onChange(option.value)}
                        style={hiddenInput}
                    />
                    {option.label}
                </Box>
            );
        })}
    </Box>
);

const TextScale: React.FC<ScaleProps<Extract<Scale, { type: 'text' }>>> = ({ name, scale, value, onChange }) => {
    const long = scale.maxLength > 60;
    return (
        <TextField
            name={name}
            size="small"
            fullWidth={long}
            multiline={long}
            minRows={long ? 2 : undefined}
            value={value ?? ''}
            onChange={(event) => onChange(event.target.value.slice(0, scale.maxLength))}
            inputProps={{ maxLength: scale.maxLength, 'aria-label': name }}
            sx={long ? {} : { width: 280, maxWidth: '100%' }}
        />
    );
};

export const ScaleInput: React.FC<ScaleProps<Scale>> = ({ name, scale, value, onChange }) => {
    switch (scale.type) {
        case 'likert':
            return <LikertScale name={name} scale={scale} value={value} onChange={onChange} />;
        case 'slider':
            return <SliderScale name={name} scale={scale} value={value} onChange={onChange} />;
        case 'number':
            return <NumberScale name={name} scale={scale} value={value} onChange={onChange} />;
        case 'choice':
            return <ChoiceScale name={name} scale={scale} value={value} onChange={onChange} />;
        case 'text':
            return <TextScale name={name} scale={scale} value={value} onChange={onChange} />;
        default:
            return null;
    }
};

interface QuestionItemProps {
    item: StudyItem;
    value: AnswerValue | undefined;
    onChange: (key: string, value: AnswerValue) => void;
    /** Shown in front of the question for researchers only (item key, reverse-scored mark). */
    note?: React.ReactNode;
}

const QuestionItem: React.FC<QuestionItemProps> = ({ item, value, onChange, note }) => (
    <Box sx={{ py: 2.25, borderBottom: '1px solid #EEF1F4', '&:last-of-type': { borderBottom: 'none' } }}>
        <Typography sx={{ mb: 1.5, fontSize: '1.02rem', lineHeight: 1.45 }}>
            {note}
            {item.text}
        </Typography>
        <ScaleInput name={item.key} scale={item.scale} value={value} onChange={(v) => onChange(item.key, v)} />
    </Box>
);

export default React.memo(QuestionItem);
