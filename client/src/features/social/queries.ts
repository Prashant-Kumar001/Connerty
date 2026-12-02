import { useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, getErrorMessage } from '@/lib/api';
import type { Paginated, ProfileResponse, TrendingHashtag, UserCard } from '@/lib/types';

export const keys = {
  suggestions: ['suggestions'] as const,
  trending: ['trending-hashtags'] as const,
  userSearch: (q: string) => ['search', 'users', q] as const,
  hashtagSearch: (q: string) => ['search', 'hashtags', q] as const,
};

export function useSuggestions(limit = 5) {
  return useQuery({
    queryKey: [...keys.suggestions, limit],
    queryFn: async () => (await api.get<{ users: UserCard[] }>('/users/suggestions', { limit })).data.users,
    staleTime: 60_000,
  });
}

export function useTrendingHashtags() {
  return useQuery({
    queryKey: keys.trending,
    queryFn: async () => (await api.get<{ hashtags: TrendingHashtag[] }>('/posts/hashtags/trending')).data.hashtags,
    staleTime: 5 * 60_000,
  });
}

export function useUserSearch(q: string) {
  return useQuery({
    queryKey: keys.userSearch(q),
    enabled: q.length > 0,
    queryFn: async () => (await api.get<{ users: UserCard[] }>('/users/search', { q, limit: 5 })).data.users,
    staleTime: 30_000,
  });
}

export function useHashtagSearch(q: string) {
  return useQuery({
    queryKey: keys.hashtagSearch(q),
    enabled: q.length > 0,
    queryFn: async () => (await api.get<{ hashtags: { tag: string; count: number }[] }>('/posts/hashtags/suggest', { q })).data.hashtags.slice(0, 3),
    staleTime: 30_000,
  });
}

type FollowState = Pick<UserCard, 'isFollowing' | 'isRequested'>;
type UserPages = InfiniteData<Paginated<UserCard>, unknown>;

/** Every cached place a person's follow state is shown: suggestions, search results, follower lists and their profile page. */
const FOLLOW_KEYS = [['suggestions'], ['search', 'users'], ['user-list'], ['profile']] as const;

function applyFollowState(queryClient: QueryClient, id: string, state: FollowState, followersDelta: number) {
  const patchCard = (u: UserCard): UserCard => (u.id === id ? { ...u, ...state, followersCount: Math.max(0, u.followersCount + followersDelta) } : u);
  queryClient.setQueriesData<UserCard[]>({ queryKey: ['suggestions'] }, (list) => list?.map(patchCard));
  queryClient.setQueriesData<UserCard[]>({ queryKey: ['search', 'users'] }, (list) => list?.map(patchCard));
  queryClient.setQueriesData<UserPages>({ queryKey: ['user-list'] }, (data) => data && { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map(patchCard) })) });
  queryClient.setQueriesData<ProfileResponse>({ queryKey: ['profile'] }, (profile) =>
    profile && profile.user.id === id
      ? { ...profile, relation: { ...profile.relation, ...state }, user: { ...profile.user, followersCount: Math.max(0, profile.user.followersCount + followersDelta) } }
      : profile,
  );
}

/**
 * Follow / unfollow with an optimistic update: the button flips instantly (in
 * every list and on the profile page) and rolls back with an error toast if
 * the server says no.
 */
export function useFollowMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ user }: { user: UserCard }) => {
      if (user.isFollowing || user.isRequested) {
        const { data } = await api.delete<{ followersCount?: number }>(`/users/${user.id}/follow`);
        return { state: { isFollowing: false, isRequested: false } as FollowState, followersCount: data?.followersCount };
      }
      const { data } = await api.post<{ status: 'accepted' | 'pending'; followersCount: number }>(`/users/${user.id}/follow`);
      return { state: (data.status === 'pending' ? { isFollowing: false, isRequested: true } : { isFollowing: true, isRequested: false }) as FollowState, followersCount: data.followersCount };
    },
    onMutate: async ({ user }) => {
      const wasActive = user.isFollowing || user.isRequested;
      const next: FollowState = wasActive
        ? { isFollowing: false, isRequested: false }
        : user.isPrivate
          ? { isFollowing: false, isRequested: true }
          : { isFollowing: true, isRequested: false };
      const delta = wasActive ? (user.isFollowing ? -1 : 0) : next.isFollowing ? 1 : 0;
      const snapshots = FOLLOW_KEYS.flatMap((key) => queryClient.getQueriesData({ queryKey: key }));
      applyFollowState(queryClient, user.id, next, delta);
      return { snapshots };
    },
    onError: (err, _vars, context) => {
      context?.snapshots.forEach(([key, data]) => queryClient.setQueryData(key, data));
      toast.error(getErrorMessage(err, "Couldn't update follow. Try again."));
    },
    onSuccess: () => {
      // The following feed's membership just changed.
      void queryClient.invalidateQueries({ queryKey: ['posts', 'feed', 'following'] });
      void queryClient.invalidateQueries({ queryKey: keys.suggestions });
      void queryClient.invalidateQueries({ queryKey: ['profile'], refetchType: 'none' });
    },
  });
}
