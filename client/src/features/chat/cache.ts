import type { QueryClient } from '@tanstack/react-query';
import type { ConversationView, MessageView } from '@/lib/types';
import { chatKeys, type ConversationPages, type MessagePages } from './queries';

/** Applies `update` to every cached copy of a message in a conversation. */
export function patchMessages(queryClient: QueryClient, conversationId: string, update: (m: MessageView) => MessageView | null) {
  queryClient.setQueryData<MessagePages>(chatKeys.messages(conversationId), (data) => {
    if (!data) return data;
    return {
      ...data,
      pages: data.pages.map((page) => ({ ...page, items: page.items.flatMap((m) => { const next = update(m); return next ? [next] : []; }) })),
    };
  });
}

/**
 * Adds a message to the bottom of a thread. If it is the saved copy of an
 * optimistic message (matching clientId) it replaces it; if we already have
 * it (socket echo + ack both arrive) it is ignored.
 */
export function upsertMessage(queryClient: QueryClient, message: MessageView) {
  queryClient.setQueryData<MessagePages>(chatKeys.messages(message.conversationId), (data) => {
    if (!data) return data;
    const exists = data.pages.some((p) => p.items.some((m) => m.id === message.id));
    const optimistic = message.clientId ? data.pages.some((p) => p.items.some((m) => m.clientId === message.clientId && m.id !== message.id)) : false;

    if (optimistic) {
      return { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((m) => (m.clientId === message.clientId ? { ...message } : m)) })) };
    }
    if (exists) return data;
    const [first, ...rest] = data.pages;
    return first ? { ...data, pages: [{ ...first, items: [message, ...first.items] }, ...rest] } : data;
  });
}

/** Moves a conversation to the top of the inbox with its new last message. Returns false if it isn't in the loaded inbox. */
export function bumpConversation(queryClient: QueryClient, message: MessageView, opts: { unreadDelta: number }): boolean {
  let found = false;
  queryClient.setQueryData<ConversationPages>(chatKeys.conversations, (data) => {
    if (!data) return data;
    let target: ConversationView | undefined;
    const pages = data.pages.map((p) => ({ ...p, items: p.items.filter((c) => { if (c.id === message.conversationId) { target = c; return false; } return true; }) }));
    if (!target) return data;
    found = true;
    const updated: ConversationView = { ...target, lastMessage: message, lastMessageAt: message.createdAt, unread: Math.max(0, target.unread + opts.unreadDelta) };
    const [first, ...rest] = pages;
    return first ? { ...data, pages: [{ ...first, items: [updated, ...first.items] }, ...rest] } : data;
  });
  return found;
}

export function patchConversation(queryClient: QueryClient, id: string, update: (c: ConversationView) => ConversationView) {
  queryClient.setQueryData<ConversationPages>(chatKeys.conversations, (data) => data && { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((c) => (c.id === id ? update(c) : c)) })) });
}
