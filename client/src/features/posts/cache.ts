import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type { Paginated, PostView } from "@/lib/types";

/** Every list of posts lives under ['posts', ...]; a single post under ['post', id]. */
export const postKeys = {
  reels: ["posts", "reels"] as const,
  all: ["posts"] as const,
  feed: (type: "following" | "trending") => ["posts", "feed", type] as const,
  user: (username: string, tab: "posts" | "media") =>
    ["posts", "user", username, tab] as const,
  bookmarks: ["posts", "bookmarks"] as const,
  hashtag: (tag: string) => ["posts", "hashtag", tag] as const,
  search: (q: string) => ["posts", "search", q] as const,
  one: (id: string) => ["post", id] as const,
};

export type PostPages = InfiniteData<Paginated<PostView>, string | undefined>;

/**
 * Applies `update` to a post wherever it is cached: in every feed/profile/search
 * list, as the embedded original of a repost, and on its own page. This is what
 * keeps a like or bookmark consistent across screens without refetching.
 */
export function patchPost(
  queryClient: QueryClient,
  id: string,
  update: (post: PostView) => PostView,
): void {
  const apply = (post: PostView): PostView => {
    let next = post.id === id ? update(post) : post;
    if (next.repostOf?.id === id)
      next = { ...next, repostOf: update(next.repostOf) };
    return next;
  };

  queryClient.setQueriesData<PostPages>(
    { queryKey: postKeys.all },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map(apply),
        })),
      },
  );
  queryClient.setQueryData<PostView>(postKeys.one(id), (post) =>
    post ? apply(post) : post,
  );
}

/** Drops a post (and reposts of it) from every cached list. */
export function removePost(queryClient: QueryClient, id: string): void {
  queryClient.setQueriesData<PostPages>(
    { queryKey: postKeys.all },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.filter(
            (p) => p.id !== id && !(p.repostOf?.id === id && p.content === ""),
          ),
        })),
      },
  );
  queryClient.removeQueries({ queryKey: postKeys.one(id) });
}

/** Puts a freshly created post at the top of the lists it belongs in, so it appears instantly. */
export function prependPost(
  queryClient: QueryClient,
  post: PostView,
  username: string,
): void {
  const targets = [
    postKeys.feed("following"),
    postKeys.user(username, "posts"),
  ];
  if (post.media.length > 0) targets.push(postKeys.user(username, "media"));
  for (const key of targets) {
    queryClient.setQueryData<PostPages>(key, (data) => {
      if (!data) return data; // not loaded yet: it will include the post when it is
      const [first, ...rest] = data.pages;
      if (!first || first.items.some((p) => p.id === post.id)) return data;
      return {
        ...data,
        pages: [{ ...first, items: [post, ...first.items] }, ...rest],
      };
    });
  }
}
