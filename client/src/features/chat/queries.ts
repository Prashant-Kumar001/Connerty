import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { api, getErrorMessage } from '@/lib/api';
import type { ChatUser, ConversationView, MessageView, Paginated } from '@/lib/types';

export const chatKeys = {
  conversations: ['conversations'] as const,
  conversation: (id: string) => ['conversation', id] as const,
  messages: (id: string) => ['messages', id] as const,
};

export type MessagePages = InfiniteData<Paginated<MessageView>, unknown>;
export type ConversationPages = InfiniteData<Paginated<ConversationView>, unknown>;

export function useConversations() {
  return useInfiniteQuery({
    queryKey: chatKeys.conversations,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<Paginated<ConversationView>> => {
      const { data, meta } = await api.get<{ conversations: ConversationView[] }>('/chat/conversations', { limit: 30, ...(pageParam ? { cursor: pageParam } : {}) });
      return { items: data.conversations, nextCursor: (meta?.nextCursor as string | null | undefined) ?? null };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Header details for one thread; also works after a hard refresh when the inbox isn't loaded. */
export function useConversation(id: string) {
  return useQuery({
    queryKey: chatKeys.conversation(id),
    queryFn: async () => (await api.get<{ conversation: { id: string; user: ChatUser; unread: number; muted: boolean } }>(`/chat/conversations/${id}`)).data.conversation,
    retry: (count, error) => (error as { status?: number }).status !== 404 && count < 2,
  });
}

/** Messages newest first, so page 0 is the bottom of the thread and "load more" goes back in time. */
export function useMessages(conversationId: string) {
  return useInfiniteQuery({
    queryKey: chatKeys.messages(conversationId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<Paginated<MessageView>> => {
      const { data, meta } = await api.get<{ messages: MessageView[] }>(`/chat/conversations/${conversationId}/messages`, { limit: 30, ...(pageParam ? { cursor: pageParam } : {}) });
      return { items: data.messages, nextCursor: (meta?.nextCursor as string | null | undefined) ?? null };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Opens (or creates) a conversation with someone and goes to it. Used by the profile page's Message button. */
export function useMessageUser(): { start: (userId: string) => void; isPending: boolean } {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (userId: string) => (await api.post<{ conversation: { id: string } }>('/chat/conversations', { userId })).data.conversation.id,
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
      navigate(`/messages/${id}`);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't start that conversation.")),
  });
  return { start: (userId) => mutation.mutate(userId), isPending: mutation.isPending };
}

export function useMuteConversation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (muted: boolean) => (await api.patch<{ muted: boolean }>(`/chat/conversations/${id}/mute`, { muted })).data.muted,
    onSuccess: (muted) => {
      queryClient.setQueryData<{ muted: boolean }>(chatKeys.conversation(id), (c) => (c ? { ...c, muted } : c));
      queryClient.setQueryData<ConversationPages>(chatKeys.conversations, (data) => data && { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((c) => (c.id === id ? { ...c, muted } : c)) })) });
      toast.success(muted ? 'Conversation muted' : 'Conversation unmuted');
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useDeleteConversation(id: string, onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete(`/chat/conversations/${id}`),
    onSuccess: () => {
      queryClient.setQueryData<ConversationPages>(chatKeys.conversations, (data) => data && { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.filter((c) => c.id !== id) })) });
      queryClient.removeQueries({ queryKey: chatKeys.messages(id) });
      toast.success('Conversation deleted');
      onDone();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}
