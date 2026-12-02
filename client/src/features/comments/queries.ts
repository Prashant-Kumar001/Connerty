import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { patchPost, postKeys } from '@/features/posts/cache';
import { api, ApiError, getErrorMessage } from '@/lib/api';
import type { CommentView, Paginated } from '@/lib/types';

export const commentKeys = {
  all: ['comments'] as const,
  post: (postId: string) => ['comments', 'post', postId] as const,
  replies: (commentId: string) => ['comments', 'replies', commentId] as const,
};

type CommentPages = InfiniteData<Paginated<CommentView>, string | undefined>;

async function fetchComments(url: string, cursor?: string): Promise<Paginated<CommentView>> {
  const { data, meta } = await api.get<{ comments: CommentView[] }>(url, { limit: 10, ...(cursor ? { cursor } : {}) });
  return { items: data.comments, nextCursor: (meta?.nextCursor as string | null | undefined) ?? null };
}

function useCommentPages(queryKey: readonly unknown[], url: string, enabled = true) {
  return useInfiniteQuery({
    queryKey,
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => fetchComments(url, pageParam),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Top-level comments on a post, newest first. */
export const useComments = (postId: string) => useCommentPages(commentKeys.post(postId), `/posts/${postId}/comments`);

/** Replies to one comment, oldest first. Only fetched once the thread is opened. */
export const useReplies = (commentId: string, enabled: boolean) => useCommentPages(commentKeys.replies(commentId), `/comments/${commentId}/replies`, enabled);

function patchComment(queryClient: QueryClient, id: string, update: (c: CommentView) => CommentView) {
  queryClient.setQueriesData<CommentPages>({ queryKey: commentKeys.all }, (data) =>
    data && { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((c) => (c.id === id ? update(c) : c)) })) },
  );
}

export function useAddComment(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { content: string; parentId?: string }) =>
      (await api.post<{ comment: CommentView }>(`/posts/${postId}/comments`, input)).data.comment,
    onSuccess: (comment) => {
      if (comment.parentId) {
        // The server may attach a deep reply to an ancestor, so trust the parent it reports.
        const key = commentKeys.replies(comment.parentId);
        if (queryClient.getQueryData(key)) {
          queryClient.setQueryData<CommentPages>(key, (data) => {
            if (!data) return data;
            const last = data.pages.length - 1;
            return { ...data, pages: data.pages.map((p, i) => (i === last ? { ...p, items: [...p.items, comment] } : p)) };
          });
        }
        patchComment(queryClient, comment.parentId, (c) => ({ ...c, repliesCount: c.repliesCount + 1 }));
        void queryClient.invalidateQueries({ queryKey: key, refetchType: 'none' });
      } else {
        queryClient.setQueryData<CommentPages>(commentKeys.post(postId), (data) => {
          if (!data) return data;
          const [first, ...rest] = data.pages;
          return first ? { ...data, pages: [{ ...first, items: [comment, ...first.items] }, ...rest] } : data;
        });
      }
      patchPost(queryClient, postId, (p) => ({ ...p, commentsCount: p.commentsCount + 1 }));
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') toast.error('Verify your email to comment', { description: 'Use the banner at the top to resend the link.' });
      else toast.error(getErrorMessage(err, "Couldn't post your reply."));
    },
  });
}

export function useToggleCommentLike() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (comment: CommentView) =>
      (comment.viewer.liked ? await api.delete<{ likesCount: number }>(`/comments/${comment.id}/like`) : await api.post<{ likesCount: number }>(`/comments/${comment.id}/like`)).data.likesCount,
    onMutate: (comment) => {
      const was = comment.viewer.liked;
      patchComment(queryClient, comment.id, (c) => ({ ...c, likesCount: Math.max(0, c.likesCount + (was ? -1 : 1)), viewer: { ...c.viewer, liked: !was } }));
      return { was };
    },
    onError: (err, comment, ctx) => {
      patchComment(queryClient, comment.id, (c) => ({ ...c, likesCount: Math.max(0, c.likesCount + (ctx?.was ? 1 : -1)), viewer: { ...c.viewer, liked: Boolean(ctx?.was) } }));
      toast.error(getErrorMessage(err, "Couldn't update your like."));
    },
    onSuccess: (likesCount, comment) => patchComment(queryClient, comment.id, (c) => ({ ...c, likesCount })),
  });
}

export function useEditComment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; content: string }) => (await api.patch<{ comment: CommentView }>(`/comments/${input.id}`, { content: input.content })).data.comment,
    onSuccess: (comment) => patchComment(queryClient, comment.id, () => comment),
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't save your edit.")),
  });
}

export function useDeleteComment(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (comment: CommentView) => api.delete(`/comments/${comment.id}`),
    onSuccess: () => {
      toast.success('Comment deleted');
      // Deleting a comment also removes its replies, so counts are re-read from the server.
      void queryClient.invalidateQueries({ queryKey: commentKeys.all });
      void queryClient.invalidateQueries({ queryKey: postKeys.one(postId) });
      void queryClient.invalidateQueries({ queryKey: postKeys.all });
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't delete that comment.")),
  });
}
