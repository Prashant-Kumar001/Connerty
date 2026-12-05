import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Paginated, PostView } from "@/lib/types";
import { postKeys } from "./cache";

const PAGE = 15;

type PostsPayload = { posts: PostView[]; locked?: boolean };

/** One page of posts from any list endpoint, normalised to { items, nextCursor }. */
async function fetchPosts(
  url: string,
  params: Record<string, unknown>,
  cursor?: string,
): Promise<Paginated<PostView> & { locked: boolean }> {
  const { data, meta } = await api.get<PostsPayload>(url, {
    limit: PAGE,
    ...params,
    ...(cursor ? { cursor } : {}),
  });
  return {
    items: data.posts,
    nextCursor: (meta?.nextCursor as string | null | undefined) ?? null,
    locked: data.locked ?? false,
  };
}

function usePostPages(
  queryKey: readonly unknown[],
  url: string,
  params: Record<string, unknown> = {},
  enabled = true,
) {
  return useInfiniteQuery({
    queryKey,
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => fetchPosts(url, params, pageParam),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Home feed: people you follow (newest first) or discovery (ranked by recent engagement). */
export const useFeed = (type: "following" | "trending") =>
  usePostPages(postKeys.feed(type), "/posts/feed", { type });

/** A person's timeline. `locked` is true on the first page when their account is private and you don't follow them. */
export const useUserPosts = (
  username: string,
  tab: "posts" | "media",
  enabled = true,
) =>
  usePostPages(
    postKeys.user(username, tab),
    `/users/${encodeURIComponent(username)}/posts`,
    { tab },
    enabled,
  );

/** Reels: public videos, newest first, a few at a time so the first one starts quickly. */
export const useReels = () =>
  usePostPages(postKeys.reels, "/posts/reels", { limit: 6 });
export const useBookmarkedPosts = () =>
  usePostPages(postKeys.bookmarks, "/posts/bookmarks");

export const useHashtagPosts = (tag: string) =>
  usePostPages(
    postKeys.hashtag(tag),
    `/posts/hashtag/${encodeURIComponent(tag)}`,
    {},
    tag.length > 0,
  );

export const useSearchPosts = (q: string) =>
  usePostPages(postKeys.search(q), "/posts/search", { q }, q.length > 0);

/** A single post, for its own page. */
export function usePost(id: string) {
  return useQuery({
    queryKey: postKeys.one(id),
    queryFn: async () =>
      (await api.get<{ post: PostView }>(`/posts/${id}`)).data.post,
  });
}
