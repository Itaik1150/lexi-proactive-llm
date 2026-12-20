import { conversationToResume } from './conversationResume';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { OpenAI } from 'openai';
import { IAgent, Message, UserAnnotation } from 'src/types';
import { ConversationsModel } from '../models/ConversationsModel';
import { MetadataConversationsModel } from '../models/MetadataConversationsModel';
import { MemoryDocument, composeSystemPrompt } from './chatMemoryPrompt';
import { experimentsService } from './experiments.service';
import { usersService } from './users.service';

dotenv.config();

const { OPENAI_API_KEY } = process.env;
if (!OPENAI_API_KEY) throw new Error('Server is not configured with OpenAI API key');
const openai = new OpenAI({ apiKey: OPENAI_API_KEY });

class ConversationsService {
    message = async (message, conversationId: string, streamResponse?) => {
        const [conversation, metadataConversation] = await Promise.all([
            this.getConversation(conversationId, true),
            this.getConversationMetadata(conversationId),
        ]);

        if (
            metadataConversation.maxMessages &&
            metadataConversation.messagesNumber + 1 > metadataConversation.maxMessages
        ) {
            const error = new Error('Message limit exceeded');
            error['code'] = 403;
            throw error;
        }

        // When a user replies, restore the original firstChatSentence (reset proactive injection).
        // Fire-and-forget: don't block the message flow on the DB update.
        if (message.role === 'user' && metadataConversation?.userId) {
            usersService.resetInjectedPromptIfNeeded(metadataConversation.userId.toString()).catch(() => {});
        }

        const messages: any[] = await this.getConversationMessages(
            metadataConversation.agent,
            conversation,
            message,
            metadataConversation.userId?.toString(),
            conversationId,
        );
        const chatRequest = this.getChatRequest(metadataConversation.agent, messages);
        
        // DEBUG: Log exact messages being sent to LLM
        console.log('=== MESSAGES SENT TO LLM ===');
        console.log('Total messages:', chatRequest.messages.length);
        chatRequest.messages.forEach((msg, idx) => {
            console.log(`\n[${idx}] Role: ${msg.role}`);
            console.log(`Content length: ${msg.content?.length || 0} characters`);
            if (msg.role === 'system') {
                console.log(`System prompt preview: ${msg.content?.substring(0, 200)}...`);
            } else {
                console.log(`Content: ${msg.content?.substring(0, 150)}...`);
            }
        });
        console.log('=== END OF MESSAGES ===\n');
        
        await this.createMessageDoc(message, conversationId, conversation.length + 1);

        let assistantMessage = '';

        if (!streamResponse) {
            const response = await openai.chat.completions.create(chatRequest);
            assistantMessage = response.choices[0].message.content?.trim();
        } else {
            const responseStream = await openai.chat.completions.create({ ...chatRequest, stream: true });
            for await (const partialResponse of responseStream) {
                const assistantMessagePart = partialResponse.choices[0]?.delta?.content || '';
                await streamResponse(assistantMessagePart);
                assistantMessage += assistantMessagePart;
            }
        }

        const savedMessage = await this.createMessageDoc(
            {
                content: assistantMessage,
                role: 'assistant',
            },
            conversationId,
            conversation.length + 2,
        );

        this.updateConversationMetadata(conversationId, {
            $inc: { messagesNumber: 1 },
            $set: { lastMessageDate: new Date(), lastMessageTimestamp: Date.now() },
        });

        return savedMessage;
    };

    createConversation = async (userId: string, userConversationsNumber: number, experimentId: string) => {
        let agent;
        const [user, experimentBoundries] = await Promise.all([
            usersService.getUserById(userId),
            experimentsService.getExperimentBoundries(experimentId),
        ]);

        if (
            !user.isAdmin &&
            experimentBoundries.maxConversations &&
            userConversationsNumber + 1 > experimentBoundries.maxConversations
        ) {
            const error = new Error('Conversations limit exceeded');
            error['code'] = 403;
            throw error;
        }

        if (user.isAdmin) {
            agent = await experimentsService.getActiveAgent(experimentId);
        }

        const res = await MetadataConversationsModel.create({
            conversationNumber: userConversationsNumber + 1,
            experimentId,
            userId,
            agent: user.isAdmin ? agent : user.agent,
            maxMessages: user.isAdmin ? undefined : experimentBoundries.maxMessages,
        });

        const firstMessage: Message = {
            role: 'assistant',
            content: user.isAdmin ? agent.firstChatSentence : user.agent.firstChatSentence,
        };
        
        // Check if this conversation starts with a proactive opener
        const hasProactiveOpener = !user.isAdmin && !!user.proactiveMemory?.injected_prompt_original;
        
        await Promise.all([
            this.createMessageDoc(firstMessage, res._id.toString(), 1, hasProactiveOpener),
            usersService.addConversation(userId),
            !user.isAdmin && experimentsService.addSession(experimentId),
        ]);

        return res._id.toString();
    };

    getConversation = async (conversationId: string, isLean = false): Promise<Message[]> => {
        const returnValues = isLean
            ? { _id: 0, role: 1, content: 1 }
            : { _id: 1, role: 1, content: 1, userAnnotation: 1, isProactiveOpener: 1 };

        const conversation = await ConversationsModel.find({ conversationId }, returnValues);

        return conversation;
    };

    updateConversationSurveysData = async (conversationId: string, data, isPreConversation: boolean) => {
        const saveField = isPreConversation ? { preConversation: data } : { postConversation: data };
        const res = await this.updateConversationMetadata(conversationId, saveField);

        return res;
    };

    /** The participant's most recent conversation, if it is still the same sitting; else null. */
    getConversationToResume = async (userId: string, experimentId: string, now: Date): Promise<string | null> => {
        const latest = await MetadataConversationsModel.findOne(
            { userId: String(userId), experimentId: String(experimentId) },
            { _id: 1, isFinished: 1, lastMessageDate: 1 },
        )
            .sort({ lastMessageDate: -1 })
            .lean();
        return conversationToResume(latest as any, now);
    };

    getConversationMetadata = async (conversationId: string): Promise<any> => {
        const res = await MetadataConversationsModel.findOne({ _id: new mongoose.Types.ObjectId(conversationId) });
        return res;
    };

    getUserConversations = async (userId: string): Promise<any> => {
        const conversations = [];
        const metadataConversations = await MetadataConversationsModel.find({ userId }, { agent: 0 }).lean();

        for (const metadataConversation of metadataConversations) {
            const conversation = await ConversationsModel.find({
                conversationId: metadataConversation._id,
            }).lean();
            conversations.push({
                metadata: metadataConversation,
                conversation,
            });
        }

        return conversations;
    };

    finishConversation = async (conversationId: string, experimentId: string, isAdmin: boolean): Promise<void> => {
        const res = await MetadataConversationsModel.updateOne(
            { _id: new mongoose.Types.ObjectId(conversationId) },
            { $set: { isFinished: true } },
        );

        if (res.modifiedCount && !isAdmin) {
            await experimentsService.closeSession(experimentId);
        }
    };

    deleteExperimentConversations = async (experimentId: string): Promise<void> => {
        const conversationIds = await this.getExperimentConversationsIds(experimentId);
        await Promise.all([
            MetadataConversationsModel.deleteMany({ _id: { $in: conversationIds.ids } }),
            ConversationsModel.deleteMany({ conversationId: { $in: conversationIds.strIds } }),
        ]);
    };

    updateUserAnnotation = async (messageId: string, userAnnotation: UserAnnotation): Promise<Message> => {
        const message: Message = await ConversationsModel.findOneAndUpdate(
            { _id: messageId },
            { $set: { userAnnotation } },
            { new: true },
        );

        return message;
    };

    private updateConversationMetadata = async (conversationId, fields) => {
        try {
            const res = await MetadataConversationsModel.updateOne(
                { _id: new mongoose.Types.ObjectId(conversationId) },
                fields,
            );
            return res;
        } catch (error) {
            console.error(`updateConversationMetadata - ${error}`);
        }
    };

    private getConversationMessages = async (
        agent: IAgent,
        conversation: Message[],
        message: Message,
        userId?: string,
        conversationId?: string,
    ) => {
        // Same for every condition (M2, M3, D15, D34): persona + today's date + the participant's memory
        // document; plus the memory behind the notification when the conversation was opened from one.
        const document = userId ? await this.getMemoryDocument(userId) : undefined;
        const proactive = userId && conversationId ? await this.getProactiveContext(userId, conversationId) : null;
        const systemPrompt = {
            role: 'system',
            content: composeSystemPrompt({
                persona: agent.systemStarterPrompt,
                now: new Date(),
                document,
                proactive,
            }),
        };

        const beforeUserMessage = { role: 'system', content: agent.beforeUserSentencePrompt };
        const afterUserMessage = { role: 'system', content: agent.afterUserSentencePrompt };

        const messages = [
            systemPrompt,
            ...conversation,
            beforeUserMessage,
            message,
            afterUserMessage,
            { role: 'assistant', content: '' },
        ];

        return messages;
    };

    private getMemoryDocument = async (userId: string): Promise<MemoryDocument | undefined> => {
        try {
            const user = await usersService.getUserById(userId);
            return user?.proactiveMemory?.document;
        } catch (error) {
            console.error('[getMemoryDocument] Error:', error);
            return undefined;
        }
    };

    private getProactiveContext = async (userId: string, conversationId: string) => {
        try {
            console.log('[getProactiveContext] === START ===');
            console.log('[getProactiveContext] Incoming conversationId:', conversationId);
            console.log('[getProactiveContext] userId:', userId);

            // Guard: Query DB directly for the first message to check if it's a proactive opener.
            // Messages are stored as separate documents with conversationId field.
            const firstMessage = await ConversationsModel.findOne(
                { conversationId, messageNumber: 1 },
                { isProactiveOpener: 1 },
            ).lean();

            console.log('[getProactiveContext] First message flag:', firstMessage?.isProactiveOpener);

            if (!firstMessage?.isProactiveOpener) {
                console.log('[getProactiveContext] ❌ Returned NULL: isProactiveOpener is falsy');
                return null;
            }

            const user = await usersService.getUserById(userId);
            const proactiveMem = user.proactiveMemory;

            // Must have a linked memory to fetch context from
            const memoryId = proactiveMem?.linked_memory_id;
            console.log('[getProactiveContext] Linked Memory ID:', memoryId || 'NULL');

            if (!memoryId) {
                console.log('[getProactiveContext] ❌ Returned NULL: no linked_memory_id');
                return null;
            }

            // Locate what triggered this proactive chat: an item of the memory document (D34), or, for
            // notifications sent before the document existed, an event of the older list.
            const item = proactiveMem.document?.items?.find((i) => i.id === memoryId);
            const memory = item
                ? {
                      content: item.text,
                      conversationId: (item.conversations || []).slice(-1)[0],
                      conversation_date: item.last_said,
                      when: undefined,
                      when_date: item.date || undefined,
                  }
                : proactiveMem.emotional_memories?.find((m) => m.memory_id === memoryId);
            
            if (!memory) {
                console.log('[getProactiveContext] ❌ Returned NULL: memory not found in emotional_memories');
                console.log('[getProactiveContext] Available memory IDs:', 
                    proactiveMem.emotional_memories?.map(m => m.memory_id) || []);
                return null;
            }

            const memoryContent = memory.content;
            console.log('[getProactiveContext] Memory found:', memoryContent?.substring(0, 100) + '...');
            
            // memory.conversationId is the *original* past conversation this memory was extracted from.
            const originConvId = memory.conversationId;
            console.log('[getProactiveContext] Origin conversation ID:', originConvId || 'NULL');

            if (!originConvId) {
                console.log('[getProactiveContext] ❌ Returned NULL: memory has no conversationId');
                return null;
            }

            // Fetch the last 7 messages (both roles) from the original past conversation.
            const rawMessages = await ConversationsModel.find(
                { conversationId: originConvId, role: { $in: ['user', 'assistant'] } },
                { content: 1, role: 1, messageNumber: 1, _id: 0 },
            )
                .sort({ messageNumber: -1 })
                .limit(7)
                .lean();

            console.log('[getProactiveContext] Historical messages fetched:', rawMessages?.length || 0);

            if (!rawMessages || rawMessages.length === 0) {
                console.log('[getProactiveContext] ❌ Returned NULL: no messages in origin conversation');
                return null;
            }

            // Re-sort ascending so the transcript reads chronologically.
            const transcript = rawMessages
                .reverse()
                .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
                .join('\n');

            console.log('[getProactiveContext] Transcript length:', transcript.length, 'characters');
            console.log('[getProactiveContext] ✅ SUCCESS: Returning formatted context');
            return {
                memory: memoryContent,
                transcript,
                sharedOn: memory.conversation_date,
                when: memory.when,
                whenDate: memory.when_date,
            };
        } catch (error) {
            console.error('[getProactiveContext] ❌ Exception thrown:', error);
            return null;
        }
    };

    private createMessageDoc = async (
        message: Message,
        conversationId: string,
        messageNumber: number,
        isProactiveOpener: boolean = false,
    ): Promise<Message> => {
        const res = await ConversationsModel.create({
            content: message.content,
            role: message.role,
            conversationId,
            messageNumber,
            isProactiveOpener,
        });

        return { _id: res._id, role: res.role, content: res.content, userAnnotation: res.userAnnotation, isProactiveOpener: res.isProactiveOpener };
    };

    private getChatRequest = (agent: IAgent, messages: Message[]) => {
        const chatCompletionsReq = {
            messages,
            model: agent.model,
        };

        if (agent.maxTokens) chatCompletionsReq['max_tokens'] = agent.maxTokens;
        if (agent.frequencyPenalty) chatCompletionsReq['frequency_penalty'] = agent.frequencyPenalty;
        if (agent.topP) chatCompletionsReq['top_p'] = agent.topP;
        if (agent.temperature) chatCompletionsReq['temperature'] = agent.temperature;
        if (agent.presencePenalty) chatCompletionsReq['presence_penalty'] = agent.presencePenalty;
        if (agent.stopSequences) chatCompletionsReq['stop'] = agent.stopSequences;

        return chatCompletionsReq;
    };

    private getExperimentConversationsIds = async (
        experimentId: string,
    ): Promise<{ ids: mongoose.Types.ObjectId[]; strIds: string[] }> => {
        const conversationsIds = await MetadataConversationsModel.aggregate([
            { $match: { experimentId } },
            { $project: { _id: 1, id: { $toString: '$_id' } } },
            { $group: { _id: null, ids: { $push: '$_id' }, strIds: { $push: '$id' } } },
            { $project: { _id: 0, ids: 1, strIds: 1 } },
        ]);
        return conversationsIds[0];
    };
}

export const conversationsService = new ConversationsService();
