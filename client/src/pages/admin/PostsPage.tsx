import { Eye, EyeOff, FileText, Film, MoreHorizontal, RotateCcw, SearchX, Trash2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAdminPosts, useHardDeletePost, useSetPostStatus } from '@/features/admin/queries';
import { ContentStatusBadge, Pagination, SearchField, useQueryState } from '@/features/admin/shared';
import type { AdminPost } from '@/features/admin/types';
import { getErrorMessage } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { timeAgo } from '@/lib/utils';

export default function PostsPage() {
  const isAdmin = useAuth((s) => s.user?.role === 'admin');
  const [f, set] = useQueryState({ search: '', status: '' });
  const { data, isPending, isError, error, refetch, isPlaceholderData } = useAdminPosts(f);
  const setStatus = useSetPostStatus();
  const hardDelete = useHardDeletePost();
  const [moderating, setModerating] = useState<{ post: AdminPost; status: 'hidden' | 'removed' } | null>(null);
  const [reason, setReason] = useState('');
  const [deleting, setDeleting] = useState<AdminPost | null>(null);
  const filtered = f.search || f.status;

  const closeModerate = () => { setModerating(null); setReason(''); };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <SearchField value={f.search} onChange={(search) => set({ search })} placeholder="Search post text" />
        <Select aria-label="Filter by status" value={f.status} onChange={(e) => set({ status: e.target.value })}>
          <option value="">Any status</option><option value="active">Visible</option><option value="hidden">Hidden</option><option value="removed">Removed</option>
        </Select>
      </div>

      {isError && <EmptyState title="Couldn't load posts" description={getErrorMessage(error)} action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>} />}
      {isPending && <div className="grid gap-2 p-3" aria-busy="true" aria-label="Loading posts">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-20 rounded-lg" />)}</div>}

      {data && data.items.length === 0 && (
        <EmptyState icon={filtered ? SearchX : FileText} title={filtered ? 'No posts match' : 'No posts yet'} description={filtered ? 'Try a different search or status.' : undefined} action={filtered ? <Button variant="outline" onClick={() => set({ search: '', status: '' })}>Clear filters</Button> : undefined} />
      )}

      {data && data.items.length > 0 && (
        <>
          <ul className={`divide-y transition-opacity ${isPlaceholderData ? 'opacity-60' : ''}`}>
            {data.items.map((p) => (
              <li key={p.id} className="flex gap-3 px-4 py-3.5">
                <UserAvatar name={p.author?.name ?? 'Deleted user'} src={p.author?.avatarUrl} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold">{p.author?.name ?? 'Deleted user'}</span>
                    {p.author && <span className="text-[13px] text-muted-foreground">@{p.author.username}</span>}
                    <span className="tnum text-[13px] text-muted-foreground">· {timeAgo(p.createdAt)}</span>
                    <ContentStatusBadge status={p.status} />
                  </div>
                  <p className="mt-1 line-clamp-3 text-[15px] break-words whitespace-pre-wrap">{p.content || <span className="text-muted-foreground italic">No text</span>}</p>
                  <p className="tnum mt-1.5 flex flex-wrap items-center gap-x-3 text-[13px] text-muted-foreground">
                    {p.media.length > 0 && <span className="inline-flex items-center gap-1"><Film className="size-3.5" />{p.media.length} media</span>}
                    <span>{p.likesCount} likes</span><span>{p.commentsCount} comments</span>
                    <Link to={`/post/${p.id}`} className="text-link underline-offset-2 hover:underline">Open post</Link>
                  </p>
                  {p.moderation?.reason && <p className="mt-1 text-[13px] text-muted-foreground">Reason: {p.moderation.reason}</p>}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Moderate post"><MoreHorizontal /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-48">
                    {p.status !== 'active' && <DropdownMenuItem onSelect={() => setStatus.mutate({ id: p.id, status: 'active' })}><RotateCcw /> Restore</DropdownMenuItem>}
                    {p.status !== 'hidden' && <DropdownMenuItem onSelect={() => setModerating({ post: p, status: 'hidden' })}><EyeOff /> Hide…</DropdownMenuItem>}
                    {p.status !== 'removed' && <DropdownMenuItem onSelect={() => setModerating({ post: p, status: 'removed' })}><XCircle /> Remove…</DropdownMenuItem>}
                    {p.status === 'hidden' && <DropdownMenuItem asChild><Link to={`/post/${p.id}`}><Eye /> View</Link></DropdownMenuItem>}
                    {isAdmin && (<><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => setDeleting(p)} className="text-destructive focus:text-destructive"><Trash2 /> Delete permanently…</DropdownMenuItem></>)}
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
          <Pagination meta={data.meta} onPage={(page) => set({ page })} fetching={isPlaceholderData} />
        </>
      )}

      <Dialog open={moderating !== null} onOpenChange={(o) => { if (!o && !setStatus.isPending) closeModerate(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{moderating?.status === 'hidden' ? 'Hide this post?' : 'Remove this post?'}</DialogTitle>
            <DialogDescription>{moderating?.status === 'hidden' ? 'It disappears from feeds and search. The author is notified, and you can restore it.' : 'It is taken down and kept as evidence. The author is notified, and you can still restore it.'}</DialogDescription>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (moderating) setStatus.mutate({ id: moderating.post.id, status: moderating.status, ...(reason.trim() ? { reason: reason.trim() } : {}) }, { onSuccess: closeModerate }); }}>
            <div className="grid gap-1.5">
              <Label htmlFor="post-reason">Reason (shown to the author)</Label>
              <Input id="post-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Optional" />
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={closeModerate} disabled={setStatus.isPending}>Cancel</Button>
              <Button type="submit" variant="destructive" disabled={setStatus.isPending}>{moderating?.status === 'hidden' ? 'Hide post' : 'Remove post'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this post permanently?"
        description="The post, its comments and its media are erased and can't be recovered. Prefer Remove if you may need the evidence."
        confirmLabel="Delete permanently"
        destructive
        loading={hardDelete.isPending}
        onConfirm={() => deleting && hardDelete.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
      />
    </div>
  );
}
