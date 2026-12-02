import type { UseInfiniteQueryResult, InfiniteData } from '@tanstack/react-query';
import { Loader2, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useInView } from 'react-intersection-observer';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { getErrorMessage } from '@/lib/api';
import type { Paginated, PostView } from '@/lib/types';
import { PostCard } from './PostCard';

export function PostSkeleton() {
  return (
    <div className="flex gap-3 border-b px-4 py-4" aria-hidden>
      <Skeleton className="size-10 shrink-0 rounded-full" />
      <div className="grid flex-1 gap-2.5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="mt-1 h-3.5 w-3/5" />
      </div>
    </div>
  );
}

type PostsQuery = UseInfiniteQueryResult<InfiniteData<Paginated<PostView> & { locked?: boolean }, unknown>, Error>;

interface PostListProps {
  query: PostsQuery;
  /** Shown when the list loads but has no posts. */
  empty: React.ReactNode;
  /** Optional filter, e.g. hide something already shown elsewhere. */
  filter?: (post: PostView) => boolean;
}

/** Infinite-scrolling list of posts with skeletons, an error state and an end marker. */
export function PostList({ query, empty, filter }: PostListProps) {
  const { data, isPending, isError, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = query;
  const { ref, inView } = useInView({ rootMargin: '600px' });

  useEffect(() => {
    if (inView && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [inView, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const posts = useMemo(() => {
    const all = data?.pages.flatMap((p) => p.items) ?? [];
    // Pages can overlap when new posts arrive while scrolling; keep the first copy of each.
    const seen = new Set<string>();
    return all.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), filter ? filter(p) : true)));
  }, [data, filter]);

  if (isPending) return <div aria-busy="true" aria-label="Loading posts">{Array.from({ length: 4 }, (_, i) => <PostSkeleton key={i} />)}</div>;

  if (isError) {
    return (
      <EmptyState icon={TriangleAlert} title="Couldn't load posts" description={getErrorMessage(error)} action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>} />
    );
  }

  if (posts.length === 0) return <>{empty}</>;

  return (
    <div>
      {posts.map((post) => <PostCard key={post.id} post={post} />)}
      {hasNextPage ? (
        <div ref={ref} className="flex justify-center py-6">{isFetchingNextPage && <Loader2 className="size-5 animate-spin text-muted-foreground" />}</div>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">You've reached the end.</p>
      )}
    </div>
  );
}
