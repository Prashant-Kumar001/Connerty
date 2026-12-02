import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, getErrorMessage } from '@/lib/api';
import type { Paginated, ProfileResponse, UserCard } from '@/lib/types';

export const profileKey = (username: string) => ['profile', username.toLowerCase()] as const;

export function useProfile(username: string) {
  return useQuery({
    queryKey: profileKey(username),
    queryFn: async () => (await api.get<ProfileResponse>(`/users/${encodeURIComponent(username)}`)).data,
    retry: (count, error) => (error as { status?: number }).status !== 404 && count < 2,
  });
}

/** Followers or following of a person, newest first. Cards carry follow state so rows can show Follow buttons. */
export function useFollowList(kind: 'followers' | 'following', username: string) {
  return useInfiniteQuery({
    queryKey: ['user-list', kind, username.toLowerCase()],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<Paginated<UserCard>> => {
      const { data, meta } = await api.get<{ users: UserCard[] }>(`/users/${encodeURIComponent(username)}/${kind}`, { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) });
      return { items: data.users, nextCursor: (meta?.nextCursor as string | null | undefined) ?? null };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useBlockMutation(username: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, block }: { id: string; block: boolean }) => {
      if (block) await api.post(`/users/${id}/block`);
      else await api.delete(`/users/${id}/block`);
      return block;
    },
    onSuccess: (blocked) => {
      toast.success(blocked ? 'Account blocked' : 'Account unblocked');
      void queryClient.invalidateQueries({ queryKey: profileKey(username) });
      void queryClient.invalidateQueries({ queryKey: ['posts'] });
      void queryClient.invalidateQueries({ queryKey: ['suggestions'] });
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't update the block.")),
  });
}

export function useFollowRequests() {
  return useQuery({
    queryKey: ['follow-requests'],
    queryFn: async () => (await api.get<{ requests: UserCard[] }>('/users/me/follow-requests')).data.requests,
  });
}

export function useRespondToRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ user, accept }: { user: UserCard; accept: boolean }) => {
      if (accept) await api.post(`/users/me/follow-requests/${user.id}/accept`);
      else await api.delete(`/users/me/follow-requests/${user.id}`);
    },
    onMutate: ({ user }) => {
      const previous = queryClient.getQueryData<UserCard[]>(['follow-requests']);
      queryClient.setQueryData<UserCard[]>(['follow-requests'], (list) => list?.filter((u) => u.id !== user.id));
      return { previous };
    },
    onError: (err, _v, ctx) => {
      queryClient.setQueryData(['follow-requests'], ctx?.previous);
      toast.error(getErrorMessage(err, "Couldn't update that request."));
    },
    onSuccess: (_d, { user, accept }) => {
      if (accept) toast.success(`${user.name} now follows you`);
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
    },
  });
}
