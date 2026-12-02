import { MessageCircle, TriangleAlert } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { getErrorMessage } from '@/lib/api';
import { CommentItem } from './CommentItem';
import { useComments } from './queries';

interface CommentThreadProps {
  postId: string;
  postAuthorId: string;
  commentsDisabled: boolean;
}

/** Top-level comments on a post (newest first), each expandable to its replies. */
export function CommentThread({ postId, postAuthorId, commentsDisabled }: CommentThreadProps) {
  const { data, isPending, isError, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useComments(postId);
  const comments = data?.pages.flatMap((p) => p.items) ?? [];

  if (isPending) {
    return (
      <div className="px-4" aria-busy="true" aria-label="Loading comments">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="flex gap-3 py-3">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <div className="grid flex-1 gap-2"><Skeleton className="h-4 w-36" /><Skeleton className="h-4 w-4/5" /></div>
          </div>
        ))}
      </div>
    );
  }
  if (isError) return <EmptyState icon={TriangleAlert} title="Couldn't load comments" description={getErrorMessage(error)} action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>} />;
  if (comments.length === 0) {
    return <EmptyState icon={MessageCircle} title="No comments yet" description={commentsDisabled ? 'Comments are turned off for this post.' : 'Start the conversation.'} />;
  }

  return (
    <section aria-label="Comments" className="divide-y px-4">
      {comments.map((comment) => (
        <CommentItem key={comment.id} comment={comment} postId={postId} postAuthorId={postAuthorId} commentsDisabled={commentsDisabled} />
      ))}
      {hasNextPage && (
        <div className="py-4 text-center">
          <Button variant="outline" size="sm" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            {isFetchingNextPage ? 'Loading…' : 'Load more comments'}
          </Button>
        </div>
      )}
    </section>
  );
}
