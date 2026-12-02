import { ChevronDown, EllipsisVertical, Flag, Heart, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedBadge } from '@/components/common/VerifiedBadge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { PostContent } from '@/features/posts/PostContent';
import { ReportDialog } from '@/features/posts/ReportDialog';
import type { CommentView } from '@/lib/types';
import { cn, formatCount, timeAgo } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { CommentComposer } from './CommentComposer';
import { useDeleteComment, useEditComment, useReplies, useToggleCommentLike } from './queries';

interface CommentItemProps {
  comment: CommentView;
  postId: string;
  postAuthorId: string;
  commentsDisabled: boolean;
}

function EditBox({ comment, onDone }: { comment: CommentView; onDone: () => void }) {
  const [text, setText] = useState(comment.content);
  const edit = useEditComment();
  const content = text.trim();
  return (
    <div className="mt-1 grid gap-2">
      <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value.slice(0, 500))} aria-label="Edit comment" className="min-h-16" />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button size="sm" disabled={!content || content === comment.content || edit.isPending} onClick={() => edit.mutate({ id: comment.id, content }, { onSuccess: onDone })}>Save</Button>
      </div>
    </div>
  );
}

/** One comment, with its like button, actions and (lazily loaded) replies. Replies render this same component. */
export function CommentItem({ comment, postId, postAuthorId, commentsDisabled }: CommentItemProps) {
  const me = useAuth((s) => s.user);
  const [showReplies, setShowReplies] = useState(false);
  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const like = useToggleCommentLike();
  const del = useDeleteComment(postId);
  const replies = useReplies(comment.id, showReplies);
  const canDelete = comment.viewer.isAuthor || me?.id === postAuthorId;
  const replyItems = replies.data?.pages.flatMap((p) => p.items) ?? [];
  const nested = comment.depth < 2;

  return (
    <div>
      <div className="flex gap-3 py-2.5">
        <Link to={`/${comment.author.username}`} className="shrink-0 self-start" aria-label={`${comment.author.name}'s profile`}>
          <UserAvatar name={comment.author.name} src={comment.author.avatarUrl} size="sm" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[15px]">
            <Link to={`/${comment.author.username}`} className="flex min-w-0 items-center gap-1 font-semibold hover:underline">
              <span className="truncate">{comment.author.name}</span>
              {comment.author.isVerified && <VerifiedBadge />}
            </Link>
            <span className="truncate text-muted-foreground">@{comment.author.username}</span>
            <span className="text-muted-foreground" aria-hidden>·</span>
            <span className="tnum shrink-0 text-muted-foreground">{timeAgo(comment.createdAt)}</span>
            {comment.isEdited && <span className="shrink-0 text-[13px] text-muted-foreground">(edited)</span>}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="ml-auto -mr-2 text-muted-foreground" aria-label="More actions for this comment"><EllipsisVertical className="size-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-44">
                {comment.viewer.isAuthor && <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil /> Edit</DropdownMenuItem>}
                {canDelete && <DropdownMenuItem destructive onSelect={() => setConfirmDelete(true)}><Trash2 /> Delete</DropdownMenuItem>}
                {!comment.viewer.isAuthor && (
                  <>
                    {canDelete && <DropdownMenuSeparator />}
                    <DropdownMenuItem destructive onSelect={() => setReportOpen(true)}><Flag /> Report</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {comment.replyTo && !editing && (
            <p className="text-[13px] text-muted-foreground">Replying to <Link to={`/${comment.replyTo.username}`} className="text-link hover:underline">@{comment.replyTo.username}</Link></p>
          )}
          {editing ? <EditBox comment={comment} onDone={() => setEditing(false)} /> : <PostContent text={comment.content} />}

          <div className="mt-1 flex items-center gap-4 text-[13px] text-muted-foreground">
            <button
              type="button"
              onClick={() => me && like.mutate(comment)}
              aria-pressed={comment.viewer.liked}
              aria-label={comment.viewer.liked ? 'Unlike comment' : 'Like comment'}
              className={cn('-ml-1.5 flex items-center gap-1.5 rounded-full px-1.5 py-1 transition-colors hover:bg-like/10 hover:text-like', comment.viewer.liked && 'text-like')}
            >
              <Heart className={cn('size-4', comment.viewer.liked && 'fill-current')} />
              {comment.likesCount > 0 && <span className="tnum">{formatCount(comment.likesCount)}</span>}
            </button>
            {!commentsDisabled && me && (
              <button type="button" onClick={() => setReplying((r) => !r)} className="rounded-full px-1.5 py-1 font-medium hover:bg-accent hover:text-foreground">Reply</button>
            )}
          </div>

          {replying && (
            <div className="mt-2">
              <CommentComposer
                postId={postId}
                parentId={comment.id}
                initialText={`@${comment.author.username} `}
                autoFocus
                onCancel={() => setReplying(false)}
                onDone={() => { setReplying(false); setShowReplies(true); }}
              />
            </div>
          )}

          {comment.repliesCount > 0 && !showReplies && (
            <button type="button" onClick={() => setShowReplies(true)} className="mt-1 flex items-center gap-1 rounded-full py-1 text-[13px] font-medium text-link hover:underline">
              <ChevronDown className="size-4" /> View {comment.repliesCount} {comment.repliesCount === 1 ? 'reply' : 'replies'}
            </button>
          )}

          {showReplies && (
            <div className={cn(nested ? 'mt-1 border-l pl-3' : '')}>
              {replies.isPending && <p className="py-2 text-[13px] text-muted-foreground">Loading replies…</p>}
              {replies.isError && <p className="py-2 text-[13px] text-destructive">Couldn't load replies. <button className="underline" onClick={() => void replies.refetch()}>Try again</button></p>}
              {replyItems.map((reply) => (
                <CommentItem key={reply.id} comment={reply} postId={postId} postAuthorId={postAuthorId} commentsDisabled={commentsDisabled} />
              ))}
              {replies.hasNextPage && (
                <button type="button" disabled={replies.isFetchingNextPage} onClick={() => void replies.fetchNextPage()} className="py-1 text-[13px] font-medium text-link hover:underline">
                  {replies.isFetchingNextPage ? 'Loading…' : 'Show more replies'}
                </button>
              )}
              <button type="button" onClick={() => setShowReplies(false)} className="py-1 text-[13px] text-muted-foreground hover:underline">Hide replies</button>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this comment?"
        description={comment.repliesCount > 0 ? 'Its replies will be deleted too. This can\'t be undone.' : "This can't be undone."}
        confirmLabel="Delete comment"
        destructive
        loading={del.isPending}
        onConfirm={() => del.mutate(comment, { onSettled: () => setConfirmDelete(false) })}
      />
      <ReportDialog open={reportOpen} onOpenChange={setReportOpen} targetType="comment" target={comment.id} noun="comment" />
    </div>
  );
}
