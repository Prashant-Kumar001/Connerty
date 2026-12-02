import { Lock } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { CommentComposer } from '@/features/comments/CommentComposer';
import { CommentThread } from '@/features/comments/CommentThread';
import { PostCard } from '@/features/posts/PostCard';
import { PostSkeleton } from '@/features/posts/PostList';
import { usePost } from '@/features/posts/queries';
import { usePageTitle } from '@/hooks/usePageTitle';
import { useAuth } from '@/stores/auth';

export default function PostPage() {
  const { postId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const me = useAuth((s) => s.user);
  const { data: post, isPending, isError } = usePost(postId);
  const replyBox = useRef<HTMLTextAreaElement>(null);
  const focusReply = (location.state as { focusReply?: boolean } | null)?.focusReply;

  usePageTitle(post ? `${post.author.name}: "${post.content.slice(0, 60)}"` : 'Post');

  useEffect(() => {
    if (post && focusReply) replyBox.current?.focus();
  }, [post, focusReply]);

  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/'));

  return (
    <>
      <PageHeader title="Post" back />
      {isPending && <PostSkeleton />}
      {isError && (
        <EmptyState
          icon={Lock}
          title="This post isn't available"
          description="It may have been deleted, or it's only visible to certain people."
          action={<Button asChild variant="ink"><Link to="/">Back to home</Link></Button>}
        />
      )}
      {post && (
        <>
          <PostCard post={post} detail onDeleted={goBack} />
          {me && (
            <div className="border-b px-4 pt-3 pb-1">
              {post.commentsDisabled && !post.viewer.isAuthor ? (
                <p className="py-3 text-sm text-muted-foreground">Comments are turned off for this post.</p>
              ) : (
                <CommentComposer ref={replyBox} postId={post.id} />
              )}
            </div>
          )}
          <CommentThread postId={post.id} postAuthorId={post.author.id} commentsDisabled={post.commentsDisabled} />
        </>
      )}
    </>
  );
}
