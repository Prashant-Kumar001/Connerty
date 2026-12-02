import { EllipsisVertical, Flag, Link2, Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { PostView } from '@/lib/types';
import { useComposer } from '@/stores/composer';
import { useDeletePost, usePinPost } from './mutations';
import { ReportDialog } from './ReportDialog';

/** The ⋮ menu on a post: copy link for everyone, edit/pin/delete for the author, report for everyone else. */
export function PostMenu({ post, onDeleted }: { post: PostView; onDeleted?: () => void }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const openEdit = useComposer((s) => s.openEdit);
  const del = useDeletePost({ onDeleted });
  const pin = usePinPost();
  const isPlainRepost = post.repostOf !== null && post.content === '';

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/post/${post.id}`);
      toast.success('Link copied');
    } catch {
      toast.error("Couldn't copy the link.");
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="-mr-2 text-muted-foreground" aria-label="More actions for this post">
            <EllipsisVertical className="size-[18px]" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuItem onSelect={() => void copyLink()}><Link2 /> Copy link</DropdownMenuItem>
          {post.viewer.isAuthor ? (
            <>
              {!isPlainRepost && <DropdownMenuItem onSelect={() => openEdit(post)}><Pencil /> Edit post</DropdownMenuItem>}
              {!isPlainRepost && (
                <DropdownMenuItem onSelect={() => pin.mutate(post)}>
                  {post.isPinned ? <><PinOff /> Unpin from profile</> : <><Pin /> Pin to profile</>}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setConfirmOpen(true)}><Trash2 /> Delete post</DropdownMenuItem>
            </>
          ) : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setReportOpen(true)}><Flag /> Report post</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Delete this post?"
        description="This can't be undone. Its comments, likes and reposts go with it."
        confirmLabel="Delete post"
        destructive
        loading={del.isPending}
        onConfirm={() => del.mutate(post, { onSettled: () => setConfirmOpen(false) })}
      />
      <ReportDialog open={reportOpen} onOpenChange={setReportOpen} targetType="post" target={post.id} noun="post" />
    </>
  );
}
