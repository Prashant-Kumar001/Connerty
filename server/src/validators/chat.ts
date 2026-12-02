import { z } from 'zod';
import { LIMITS, MEDIA_TYPES } from '../constants';
import { cursorQuery, objectId } from './common';

const attachment = z.strictObject({
  url: z.url().max(500),
  publicId: z.string().min(1).max(300),
  type: z.enum(MEDIA_TYPES),
});

/** Shared by the REST endpoint and the `message:send` socket event. */
export const sendMessageBody = z
  .strictObject({
    content: z.string().trim().max(LIMITS.MESSAGE_MAX, `Messages cannot exceed ${LIMITS.MESSAGE_MAX} characters`).default(''),
    attachments: z.array(attachment).max(LIMITS.MAX_ATTACHMENTS_PER_MESSAGE).default([]),
    replyTo: objectId.optional(),
    /** Client-generated id echoed back so the UI can match an optimistic message to the saved one. */
    clientId: z.string().min(1).max(64).optional(),
  })
  .refine((d) => d.content.length > 0 || d.attachments.length > 0, {
    path: ['content'],
    message: 'Write a message or attach a file',
  });

export const socketSendMessage = sendMessageBody.safeExtend({ conversationId: objectId });

export const startConversationBody = z.strictObject({ userId: objectId });

export const conversationIdParam = z.object({ id: objectId });

export const messageIdParam = z.object({ id: objectId });

export const listMessagesQuery = cursorQuery;

export const listConversationsQuery = cursorQuery.extend({ limit: z.coerce.number().int().min(1).max(50).default(30) });

export const deleteMessageQuery = z.object({ scope: z.enum(['me', 'everyone']).default('me') });

export const editMessageBody = z.strictObject({
  content: z.string().trim().min(1, 'Message cannot be empty').max(LIMITS.MESSAGE_MAX),
});

export const muteBody = z.strictObject({ muted: z.boolean() });

export const socketConversationRef = z.strictObject({ conversationId: objectId });

export const presenceWatchBody = z.strictObject({ userIds: z.array(objectId).min(1).max(100) });

export type SendMessageInput = z.infer<typeof sendMessageBody>;
