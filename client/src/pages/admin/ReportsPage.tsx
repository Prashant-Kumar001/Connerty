import { CheckCircle2, Flag, Loader2, SearchX } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAdminReports, useResolveReport } from '@/features/admin/queries';
import { AccountStatusBadge, Pagination, ReportStatusBadge, useQueryState } from '@/features/admin/shared';
import type { AdminReport, ReportAction } from '@/features/admin/types';
import { getErrorMessage } from '@/lib/api';
import { timeAgo } from '@/lib/utils';
import { useAuth } from '@/stores/auth';

const label = (s: string) => { const t = s.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };

const ACTION_LABEL: Record<ReportAction, string> = {
  none: 'No action', content_hidden: 'Hide the content', content_removed: 'Remove the content',
  user_warned: 'Warn the user', user_suspended: 'Suspend the user', user_banned: 'Ban the user',
};

function ResolveDialog({ report, onClose }: { report: AdminReport | null; onClose: () => void }) {
  const isAdmin = useAuth((s) => s.user?.role === 'admin');
  const resolve = useResolveReport();
  const [action, setAction] = useState<ReportAction>('none');
  const [days, setDays] = useState('7');
  const [note, setNote] = useState('');

  if (!report) return <Dialog open={false}><DialogContent /></Dialog>;
  const content = report.targetType === 'post' || report.targetType === 'comment';
  const hasOffender = report.offender !== null;
  const options: ReportAction[] = ['none', ...(content ? (['content_hidden', 'content_removed'] as const) : []), ...(hasOffender ? (['user_warned', 'user_suspended'] as const) : []), ...(hasOffender && isAdmin ? (['user_banned'] as const) : [])];

  const submit = (status: 'resolved' | 'dismissed') =>
    resolve.mutate(
      { id: report.id, status, ...(status === 'resolved' && action !== 'none' ? { actionTaken: action } : {}), ...(action === 'user_suspended' ? { suspendDays: Number(days) } : {}), ...(note.trim() ? { resolutionNote: note.trim() } : {}) },
      { onSuccess: onClose },
    );

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !resolve.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Resolve report</DialogTitle>
          <DialogDescription>{label(report.reason)} · {report.targetType}. Choose what happens to the reported {report.targetType}.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="r-action">Action</Label>
            <Select id="r-action" value={action} onChange={(e) => setAction(e.target.value as ReportAction)} className="w-full">
              {options.map((o) => <option key={o} value={o}>{ACTION_LABEL[o]}</option>)}
            </Select>
          </div>
          {action === 'user_suspended' && (
            <div className="grid gap-1.5">
              <Label htmlFor="r-days">Suspend for</Label>
              <Select id="r-days" value={days} onChange={(e) => setDays(e.target.value)} className="w-full">
                {[['1', '1 day'], ['3', '3 days'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="r-note">Note (kept in the audit log)</Label>
            <Textarea id="r-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} placeholder="Optional" />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" disabled={resolve.isPending} onClick={() => submit('dismissed')}>Dismiss report</Button>
            <Button variant="ink" disabled={resolve.isPending} onClick={() => submit('resolved')}>{resolve.isPending && <Loader2 className="animate-spin" />} {action === 'none' ? 'Resolve' : 'Apply and resolve'}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function ReportsPage() {
  const [f, set] = useQueryState({ status: 'open', targetType: '' });
  const { data, isPending, isError, error, refetch, isPlaceholderData } = useAdminReports(f);
  const review = useResolveReport();
  const [resolving, setResolving] = useState<AdminReport | null>(null);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <Select aria-label="Filter by status" value={f.status} onChange={(e) => set({ status: e.target.value || 'all' })}>
          <option value="open">Open</option><option value="reviewing">Reviewing</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option><option value="all">All statuses</option>
        </Select>
        <Select aria-label="Filter by type" value={f.targetType} onChange={(e) => set({ targetType: e.target.value })}>
          <option value="">All types</option><option value="post">Posts</option><option value="comment">Comments</option><option value="user">Users</option><option value="message">Messages</option>
        </Select>
      </div>

      {isError && <EmptyState title="Couldn't load reports" description={getErrorMessage(error)} action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>} />}
      {isPending && <div className="grid gap-3 p-3" aria-busy="true" aria-label="Loading reports">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>}

      {data && data.items.length === 0 && (
        f.status === 'open' && !f.targetType
          ? <EmptyState icon={CheckCircle2} title="Queue is clear" description="No open reports. New ones appear here as people flag content." />
          : <EmptyState icon={SearchX} title="No reports match" description="Try another status or type." action={<Button variant="outline" onClick={() => set({ status: 'open', targetType: '' })}>Show open reports</Button>} />
      )}

      {data && data.items.length > 0 && (
        <>
          <ul className={`grid gap-3 p-3 transition-opacity ${isPlaceholderData ? 'opacity-60' : ''}`}>
            {data.items.map((r) => {
              const active = r.status === 'open' || r.status === 'reviewing';
              return (
                <li key={r.id} className="rounded-2xl border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Flag aria-hidden className="size-4 text-muted-foreground" />
                    <span className="font-semibold">{label(r.reason)}</span>
                    <Badge tone="outline">{r.targetType}</Badge>
                    <ReportStatusBadge status={r.status} />
                    <span className="tnum ml-auto text-[13px] text-muted-foreground">{timeAgo(r.createdAt)}{r.reporter ? ` · by @${r.reporter}` : ''}</span>
                  </div>

                  {r.details && <p className="mt-2 text-[15px] break-words">“{r.details}”</p>}

                  <div className="mt-3 rounded-xl bg-muted/60 p-3 text-[15px]">
                    {r.preview.exists ? (
                      <>
                        <p className="line-clamp-3 break-words whitespace-pre-wrap">{r.preview.text || <span className="text-muted-foreground italic">{r.targetType === 'user' ? 'Account report' : 'No text'}</span>}</p>
                        {(r.preview.mediaCount ?? 0) > 0 && <p className="mt-1 text-[13px] text-muted-foreground">{r.preview.mediaCount} attachment{r.preview.mediaCount === 1 ? '' : 's'}</p>}
                        {r.preview.status && r.preview.status !== 'active' && <p className="mt-1 text-[13px] text-muted-foreground">Content is {r.preview.status}.</p>}
                      </>
                    ) : <p className="text-muted-foreground italic">The reported {r.targetType} no longer exists.</p>}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    {r.offender && (
                      <Link to={`/${r.offender.username}`} className="flex min-w-0 items-center gap-2 rounded-lg outline-offset-4">
                        <UserAvatar name={r.offender.name} src={r.offender.avatarUrl} size="xs" />
                        <span className="truncate text-sm font-medium">@{r.offender.username}</span>
                        <AccountStatusBadge status={r.offender.status} />
                      </Link>
                    )}
                    {r.preview.postId && <Link to={`/post/${r.preview.postId}`} className="text-sm text-link underline-offset-2 hover:underline">Open post</Link>}
                    <div className="ml-auto flex gap-2">
                      {r.status === 'open' && <Button variant="outline" size="sm" disabled={review.isPending} onClick={() => review.mutate({ id: r.id, status: 'reviewing' })}>Start review</Button>}
                      {active && <Button variant="ink" size="sm" onClick={() => setResolving(r)}>Resolve…</Button>}
                    </div>
                  </div>

                  {!active && (
                    <p className="mt-3 border-t pt-3 text-[13px] text-muted-foreground">
                      {r.actionTaken && r.actionTaken !== 'none' ? ACTION_LABEL[r.actionTaken] : 'No action taken'}{r.resolutionNote ? ` · ${r.resolutionNote}` : ''}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <Pagination meta={data.meta} onPage={(page) => set({ page })} fetching={isPlaceholderData} />
        </>
      )}

      {resolving && <ResolveDialog key={resolving.id} report={resolving} onClose={() => setResolving(null)} />}
    </div>
  );
}
