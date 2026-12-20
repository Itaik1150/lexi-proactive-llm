import mongoose from 'mongoose';
import { IAgent } from '../types/agents.type';

export interface IUser {
    _id?: mongoose.Types.ObjectId;
    experimentId: string;
    username: string;
    age: number;
    gender: 'male' | 'female' | 'other';
    biologicalSex: string;
    maritalStatus: string;
    childrenNumber: number;
    nativeEnglishSpeaker: boolean;
    createdAt: Date;
    timestamp: number;
    isAdmin: boolean;
    password?: string;
    numberOfConversations: number;
    agent: IAgent;
    proactiveGroup?: 'affective' | 'generic' | 'reactive';
    fcmToken?: string;
    fcmTokenUpdatedAt?: Date;
    isProactive?: boolean;
    is_demo_finished?: boolean;
    /** Answers to the experiment's registration questionnaire (the baseline), keyed by the form's field keys. */
    registrationAnswers?: Record<string, string | number | boolean>;
    /** Study flow (services/study.service.ts). */
    study?: {
        onboardingCodeAckAt?: Date;
        endSurvey?: { answers: Record<string, string | number | boolean>; submittedAt: Date };
        /** Study site: the app was opened with a one-time code from the site (first time, last time). */
        pairedAt?: Date;
        lastPairedAt?: Date;
    };
    /** Prolific linkage (services/prolific.service.ts); absent for internal test accounts. */
    prolific?: { pid: string; studyId?: string; sessionId?: string; linkedBy: 'auto' | 'manual' | 'web'; linkedAt: Date };
    proactiveMemory?: {
        injected_prompt_original?: string;
        /** Legacy: written by earlier engine versions (2h expiry that no longer exists); removed by greetingReset. */
        injected_prompt_reset_after?: Date;
        linked_memory_id?: string;
        linked_conversation_id?: string;
        emotional_memories?: Array<{
            memory_id: string;
            content: string;
            affective_score: number;
            conversationId: string;
            timestamp_iso: string;
            used: boolean;
            feeling?: string | null;
            when?: string;
            when_date?: string | null;
            reason?: string;
            conversation_date?: string;
        }>;
        /** Written by the shared memory pipeline: one dated summary per conversation, keyed by conversation id. */
        conversation_notes?: Record<string, { summary?: string; conversation_date?: string; updated_at?: string }>;
        /** The participant's memory document (D34), kept up to date by the shared pipeline; read by the chat. */
        document?: {
            version?: number;
            updated_at?: string;
            about?: Array<{ id: string; text?: string }>;
            items?: Array<{
                id: string;
                kind?: string;
                text?: string;
                date?: string | null;
                feeling?: string | null;
                importance?: number;
                status?: string;
                first_said?: string;
                last_said?: string;
                conversations?: string[];
            }>;
        };
        /** What Lexi asked in a notification, per item of the document (written by the Affective notification). */
        document_asks?: Array<{ ask_id: string; item_id: string; on: string; phase: string }>;
        [key: string]: any;
    };
    /** Deprecated (26 Oct): replaced by proactiveMemory.conversation_notes; nothing writes or reads it any more. */
    conversationSummaries?: string[];
}
