import type { QueryClient } from '@tanstack/react-query';
import type { Socket } from 'socket.io-client';
import { api } from '@/lib/api';
import { emitWithAck } from '@/lib/socket';
import type { ConversationView, MessageView } from '@/lib/types';
import { useChat } from '@/stores/chat';
import { useRealtime } from '@/stores/realtime';
import { useAuth } from '@/stores/auth';
import { bumpConversation, patchConversation, patchMessages, upsertMessage } from './cache';
import { chatKeys, type ConversationPages } from './queries';

/** Tells the server the open conversation is read (socket first, REST if the socket is down). */
export async function markConversationRead(conversationId: string): Promise<void> {
  const res = await emitWithAck('message:read', { conversationId });
  if (!res.ok) await api.post(`/chat/conversations/${conversationId}/read`).catch(() => undefined);
}

/** Watches presence for these people; presence is only ever sent for people you follow or chat with. */
export async function watchPresence(userIds: string[]): Promise<void> {
  const ids = [...new Set(userIds)].slice(0, 100);
  if (ids.length === 0) return;
  const res = await emitWithAck<{ presence: { userId: string; online: boolean; lastSeenAt: string | null }[] }>('presence:watch', { userIds: ids });
  if (res.ok) for (const p of res.presence) useChat.getState().setPresence(p.userId, p.online, p.lastSeenAt);
}

function inboxPartnerIds(queryClient: QueryClient): string[] {
  return queryClient.getQueryData<ConversationPages>(chatKeys.conversations)?.pages.flatMap((p) => p.items.map((c) => c.user.id)) ?? [];
}

/**
 * Wires every chat-related socket event into the React Query caches and
 * stores. Returns a cleanup that removes exactly the listeners it added.
 */
export function registerChatSocketHandlers(socket: Socket, queryClient: QueryClient): () => void {
  let unreadTimer: ReturnType<typeof setTimeout> | undefined;
  // Bursts of events produce one badge refresh.
  const refreshUnread = () => {
    clearTimeout(unreadTimer);
    unreadTimer = setTimeout(async () => {
      try {
        useRealtime.getState().setUnreadMessages((await api.get<{ unread: number }>('/chat/unread-count')).data.unread);
      } catch { /* badge keeps its last value */ }
    }, 400);
  };

  const onNew = (message: MessageView) => {
    const me = useAuth.getState().user?.id;
    const mine = message.senderId === me;
    upsertMessage(queryClient, message);

    const { activeConversationId } = useChat.getState();
    const viewing = activeConversationId === message.conversationId && document.visibilityState === 'visible';
    const known = bumpConversation(queryClient, message, { unreadDelta: mine || viewing ? 0 : 1 });
    if (!known) void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
    if (!mine && viewing) void markConversationRead(message.conversationId);
    refreshUnread();
  };

  const onDelivered = ({ conversationId, messageIds, deliveredAt }: { conversationId: string; messageIds: string[]; deliveredAt: string }) =>
    patchMessages(queryClient, conversationId, (m) => (messageIds.includes(m.id) ? { ...m, deliveredAt: m.deliveredAt ?? deliveredAt } : m));

  const onRead = ({ conversationId, messageIds, readAt }: { conversationId: string; messageIds: string[]; readAt: string }) => {
    patchMessages(queryClient, conversationId, (m) => (messageIds.includes(m.id) ? { ...m, deliveredAt: m.deliveredAt ?? readAt, readAt: m.readAt ?? readAt } : m));
    patchConversation(queryClient, conversationId, (c) => (c.lastMessage && messageIds.includes(c.lastMessage.id) ? { ...c, lastMessage: { ...c.lastMessage, readAt } } : c));
  };

  const onEdited = (message: MessageView) => {
    patchMessages(queryClient, message.conversationId, (m) => (m.id === message.id ? { ...m, ...message } : m));
    patchConversation(queryClient, message.conversationId, (c) => (c.lastMessage?.id === message.id ? { ...c, lastMessage: message } : c));
  };

  const onDeleted = ({ conversationId, messageId, scope }: { conversationId: string; messageId: string; scope: 'me' | 'everyone' }) => {
    if (scope === 'me') patchMessages(queryClient, conversationId, (m) => (m.id === messageId ? null : m));
    else {
      patchMessages(queryClient, conversationId, (m) => (m.id === messageId ? { ...m, deleted: true, content: '', attachments: [] } : m));
      patchConversation(queryClient, conversationId, (c) => (c.lastMessage?.id === messageId ? { ...c, lastMessage: { ...c.lastMessage, deleted: true, content: '', attachments: [] } } : c));
    }
    // Deleting for me can change the preview in the inbox.
    void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
    refreshUnread();
  };

  const onUnread = ({ conversationId, unread }: { conversationId: string; unread: number }) => {
    patchConversation(queryClient, conversationId, (c: ConversationView) => ({ ...c, unread }));
    refreshUnread();
  };

  const onTyping = ({ conversationId, typing }: { conversationId: string; typing: boolean }) => useChat.getState().setTyping(conversationId, typing);
  const onPresence = ({ userId, online, lastSeenAt }: { userId: string; online: boolean; lastSeenAt: string | null }) => useChat.getState().setPresence(userId, online, lastSeenAt);

  // After a reconnect we may have missed events: re-read what's on screen and re-subscribe to presence.
  const onConnect = () => {
    void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
    const open = useChat.getState().activeConversationId;
    if (open) void queryClient.invalidateQueries({ queryKey: chatKeys.messages(open) });
    void watchPresence(inboxPartnerIds(queryClient));
    refreshUnread();
  };

  socket.on('message:new', onNew);
  socket.on('message:delivered', onDelivered);
  socket.on('message:read', onRead);
  socket.on('message:edited', onEdited);
  socket.on('message:deleted', onDeleted);
  socket.on('conversation:unread', onUnread);
  socket.on('typing', onTyping);
  socket.on('presence:update', onPresence);
  socket.on('connect', onConnect);

  return () => {
    clearTimeout(unreadTimer);
    socket.off('message:new', onNew);
    socket.off('message:delivered', onDelivered);
    socket.off('message:read', onRead);
    socket.off('message:edited', onEdited);
    socket.off('message:deleted', onDeleted);
    socket.off('conversation:unread', onUnread);
    socket.off('typing', onTyping);
    socket.off('presence:update', onPresence);
    socket.off('connect', onConnect);
  };
}
