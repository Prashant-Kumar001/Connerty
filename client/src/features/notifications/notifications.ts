import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { AppNotification, Paginated } from '@/lib/types';
import { useRealtime } from '@/stores/realtime';

export const NOTIFICATIONS_KEY = ['notifications'] as const;

/** What happened, in plain words, and where clicking it should go. */
export function describeNotification(n: AppNotification): { text: string; href: string } {
  const post = n.post ? `/post/${n.post.id}` : '/';
  const profile = n.actor ? `/${n.actor.username}` : '/';
  switch (n.type) {
    case 'like': return { text: 'liked your post', href: post };
    case 'comment': return { text: 'commented on your post', href: post };
    case 'reply': return { text: 'replied to your comment', href: post };
    case 'mention': return { text: 'mentioned you', href: post };
    case 'repost': return { text: 'reposted your post', href: post };
    case 'quote': return { text: 'quoted your post', href: post };
    case 'follow': return { text: 'started following you', href: profile };
    case 'follow_request': return { text: 'wants to follow you', href: profile };
    case 'follow_accepted': return { text: 'accepted your follow request', href: profile };
    case 'system': return { text: n.message ?? 'Notice from Connectly', href: '/notifications' };
  }
}

export function useNotifications() {
  return useInfiniteQuery({
    queryKey: NOTIFICATIONS_KEY,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<Paginated<AppNotification>> => {
      const { data, meta } = await api.get<{ notifications: AppNotification[] }>('/notifications', { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) });
      return { items: data.notifications, nextCursor: (meta?.nextCursor as string | null | undefined) ?? null };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

type NotificationPages = InfiniteData<Paginated<AppNotification>, string | undefined>;

export function useMarkRead() {
  const queryClient = useQueryClient();
  const setUnread = useRealtime((s) => s.setUnreadNotifications);

  return useMutation({
    mutationFn: async (input: { ids: string[] } | { all: true }) => (await api.post<{ count: number }>('/notifications/read', input)).data.count,
    onMutate: async (input) => {
      queryClient.setQueryData<NotificationPages>(NOTIFICATIONS_KEY, (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((n) => ('all' in input || input.ids.includes(n.id) ? { ...n, isRead: true } : n)),
          })),
        },
      );
    },
    onSuccess: (count) => setUnread(count),
  });
}
