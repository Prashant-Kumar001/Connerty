import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, getErrorMessage } from '@/lib/api';
import type { PostView } from '@/lib/types';
import { patchPost, postKeys, removePost } from './cache';

/** Like / unlike. The heart flips immediately and rolls back if the server refuses. */
export function useToggleLike() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (post: PostView) => {
      const res = post.viewer.liked ? await api.delete<{ likesCount: number }>(`/posts/${post.id}/like`) : await api.post<{ likesCount: number }>(`/posts/${post.id}/like`);
      return res.data.likesCount;
    },
    onMutate: (post) => {
      const was = post.viewer.liked;
      patchPost(queryClient, post.id, (p) => ({ ...p, likesCount: Math.max(0, p.likesCount + (was ? -1 : 1)), viewer: { ...p.viewer, liked: !was } }));
      return { was };
    },
    onError: (err, post, ctx) => {
      patchPost(queryClient, post.id, (p) => ({ ...p, likesCount: Math.max(0, p.likesCount + (ctx?.was ? 1 : -1)), viewer: { ...p.viewer, liked: Boolean(ctx?.was) } }));
      toast.error(getErrorMessage(err, "Couldn't update your like."));
    },
    onSuccess: (likesCount, post) => patchPost(queryClient, post.id, (p) => ({ ...p, likesCount })),
  });
}

export function useToggleBookmark() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (post: PostView) => {
      if (post.viewer.bookmarked) await api.delete(`/posts/${post.id}/bookmark`);
      else await api.post(`/posts/${post.id}/bookmark`);
    },
    onMutate: (post) => {
      const was = post.viewer.bookmarked;
      patchPost(queryClient, post.id, (p) => ({ ...p, bookmarksCount: Math.max(0, p.bookmarksCount + (was ? -1 : 1)), viewer: { ...p.viewer, bookmarked: !was } }));
      return { was };
    },
    onError: (err, post, ctx) => {
      patchPost(queryClient, post.id, (p) => ({ ...p, bookmarksCount: Math.max(0, p.bookmarksCount + (ctx?.was ? 1 : -1)), viewer: { ...p.viewer, bookmarked: Boolean(ctx?.was) } }));
      toast.error(getErrorMessage(err, "Couldn't update your bookmark."));
    },
    onSuccess: (_d, post) => {
      toast.success(post.viewer.bookmarked ? 'Removed from bookmarks' : 'Saved to bookmarks');
      void queryClient.invalidateQueries({ queryKey: postKeys.bookmarks });
    },
  });
}

/** Plain repost / undo repost. Quote posts go through the composer instead. */
export function useToggleRepost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (post: PostView) => {
      if (post.viewer.reposted) await api.delete(`/posts/${post.id}/repost`);
      else await api.post(`/posts/${post.id}/repost`, {});
    },
    onMutate: (post) => {
      const was = post.viewer.reposted;
      patchPost(queryClient, post.id, (p) => ({ ...p, repostsCount: Math.max(0, p.repostsCount + (was ? -1 : 1)), viewer: { ...p.viewer, reposted: !was } }));
      return { was };
    },
    onError: (err, post, ctx) => {
      patchPost(queryClient, post.id, (p) => ({ ...p, repostsCount: Math.max(0, p.repostsCount + (ctx?.was ? 1 : -1)), viewer: { ...p.viewer, reposted: Boolean(ctx?.was) } }));
      toast.error(getErrorMessage(err, "Couldn't update your repost."));
    },
    onSuccess: (_d, post) => {
      toast.success(post.viewer.reposted ? 'Repost removed' : 'Reposted');
      // A repost is its own post in the timeline, so the lists that show it need a fresh look.
      void queryClient.invalidateQueries({ queryKey: postKeys.all });
    },
  });
}

export function useDeletePost(options: { onDeleted?: () => void } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (post: PostView) => api.delete(`/posts/${post.id}`),
    onSuccess: (_d, post) => {
      removePost(queryClient, post.id);
      toast.success('Post deleted');
      options.onDeleted?.();
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't delete that post.")),
  });
}

export function usePinPost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (post: PostView) => (await api.put<{ isPinned: boolean }>(`/posts/${post.id}/pin`)).data.isPinned,
    onSuccess: (isPinned, post) => {
      patchPost(queryClient, post.id, (p) => ({ ...p, isPinned }));
      toast.success(isPinned ? 'Pinned to your profile' : 'Unpinned');
      void queryClient.invalidateQueries({ queryKey: postKeys.all });
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't pin that post.")),
  });
}
