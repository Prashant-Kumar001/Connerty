import type { QueryClient } from '@tanstack/react-query';
import { api, getErrorMessage } from '@/lib/api';
import { emitWithAck } from '@/lib/socket';
import type { ChatAttachment, MessageView } from '@/lib/types';
import { useAuth } from '@/stores/auth';
import { bumpConversation, patchMessages, upsertMessage } from './cache';
import { chatKeys } from './queries';

export interface OutgoingMessage {
  conversationId: string;
  content: string;
  attachments?: ChatAttachment[];
  replyTo?: MessageView['replyTo'];
}

/**
 * Sends a message: the bubble appears at once (pending), then is swapped for the
 * saved copy when the server acknowledges it. Uses the socket, and falls back to
 * REST when the socket is offline, so a flaky connection never loses a message.
 * Pass an existing `clientId` to retry a failed one in place.
 */
export async function sendMessage(queryClient: QueryClient, msg: OutgoingMessage, retryClientId?: string): Promise<boolean> {
  const me = useAuth.getState().user?.id;
  if (!me) return false;
  const clientId = retryClientId ?? crypto.randomUUID();
  const attachments = msg.attachments ?? [];

  if (retryClientId) {
    patchMessages(queryClient, msg.conversationId, (m) => (m.clientId === clientId ? { ...m, pending: 'sending' } : m));
  } else {
    const optimistic: MessageView = {
      id: `pending-${clientId}`,
      conversationId: msg.conversationId,
      senderId: me,
      content: msg.content,
      attachments,
      replyTo: msg.replyTo ?? null,
      deleted: false,
      createdAt: new Date().toISOString(),
      deliveredAt: null,
      readAt: null,
      editedAt: null,
      clientId,
      pending: 'sending',
    };
    upsertMessage(queryClient, optimistic);
    bumpConversation(queryClient, optimistic, { unreadDelta: 0 });
  }

  const body = {
    content: msg.content,
    attachments,
    ...(msg.replyTo ? { replyTo: msg.replyTo.id } : {}),
    clientId,
  };

  let saved: MessageView | null = null;
  const viaSocket = await emitWithAck<{ message: MessageView }>('message:send', { conversationId: msg.conversationId, ...body });
  if (viaSocket.ok) saved = viaSocket.message;
  else if (viaSocket.error.code === 'OFFLINE' || viaSocket.error.code === 'TIMEOUT') {
    try {
      saved = (await api.post<{ message: MessageView }>(`/chat/conversations/${msg.conversationId}/messages`, body)).data.message;
    } catch (err) {
      return fail(queryClient, msg.conversationId, clientId, getErrorMessage(err));
    }
  } else {
    return fail(queryClient, msg.conversationId, clientId, viaSocket.error.message);
  }

  const confirmed = { ...saved, clientId };
  upsertMessage(queryClient, confirmed);
  bumpConversation(queryClient, confirmed, { unreadDelta: 0 });
  void queryClient.invalidateQueries({ queryKey: chatKeys.conversation(msg.conversationId), refetchType: 'none' });
  return true;
}

function fail(queryClient: QueryClient, conversationId: string, clientId: string, reason: string): false {
  patchMessages(queryClient, conversationId, (m) => (m.clientId === clientId ? { ...m, pending: 'failed' } : m));
  failureReasons.set(clientId, reason);
  return false;
}

const failureReasons = new Map<string, string>();
export const failureReason = (clientId?: string) => (clientId ? failureReasons.get(clientId) : undefined);
export const discardFailed = (queryClient: QueryClient, conversationId: string, clientId: string) => {
  failureReasons.delete(clientId);
  patchMessages(queryClient, conversationId, (m) => (m.clientId === clientId ? null : m));
};
