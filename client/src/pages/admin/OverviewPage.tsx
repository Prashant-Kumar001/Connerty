import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DailyChart } from '@/features/admin/DailyChart';
import { useAdminStats } from '@/features/admin/queries';
import { AccountStatusBadge } from '@/features/admin/shared';
import { getErrorMessage } from '@/lib/api';
import { ShieldAlert } from 'lucide-react';

function Stat({ label, value, note, to }: { label: string; value: number; note?: string; to?: string }) {
  const body = (
    <>
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className="tnum mt-1 text-2xl font-semibold">{value.toLocaleString()}</p>
      {note && <p className="tnum mt-0.5 text-xs text-muted-foreground">{note}</p>}
    </>
  );
  const cls = 'block rounded-2xl border p-4';
  return to ? <Link to={to} className={`${cls} transition-colors outline-none hover:bg-accent/50 focus-visible:bg-accent/50`}>{body}</Link> : <div className={cls}>{body}</div>;
}

export default function OverviewPage() {
  const { data, isPending, isError, error, refetch } = useAdminStats();

  if (isError) return <EmptyState icon={ShieldAlert} title="Couldn't load the overview" description={getErrorMessage(error)} action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>} />;

  if (isPending) {
    return (
      <div className="grid gap-3 p-4" aria-busy="true" aria-label="Loading overview">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
        <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-72 rounded-2xl" /><Skeleton className="h-72 rounded-2xl" /></div>
      </div>
    );
  }

  const { users, content, moderation, charts, mostReported } = data;
  return (
    <div className="grid gap-4 p-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Users" value={users.total} note={`+${users.new7d} this week`} to="/admin/users" />
        <Stat label="Active in 24h" value={users.active24h} note={`+${users.new24h} new today`} />
        <Stat label="Open reports" value={moderation.openReports} note={`${moderation.reviewingReports} under review`} to="/admin/reports?status=open" />
        <Stat label="Posts" value={content.posts} note={`${content.posts24h} in 24h`} to="/admin/posts" />
        <Stat label="Comments" value={content.comments} />
        <Stat label="Messages" value={content.messages} />
        <Stat label="Hidden posts" value={content.hiddenPosts} to="/admin/posts?status=hidden" />
        <Stat label="Suspended or banned" value={users.suspended + users.banned} note={`${users.unverified} unverified emails`} to="/admin/users?status=suspended" />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <DailyChart title="New sign-ups" unit="sign-ups" data={charts.signups} />
        <DailyChart title="New posts" unit="posts" data={charts.posts} />
      </div>

      <section className="rounded-2xl border" aria-labelledby="most-reported">
        <h2 id="most-reported" className="border-b px-4 py-3 font-semibold">Most reported accounts</h2>
        {mostReported.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">No open reports against anyone. Nice and quiet.</p>
        ) : (
          <ul className="divide-y">
            {mostReported.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-4 py-3">
                <UserAvatar name={u.name} src={u.avatarUrl} size="md" />
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate font-semibold">{u.name}</p>
                  <p className="truncate text-[13px] text-muted-foreground">@{u.username}</p>
                </div>
                <AccountStatusBadge status={u.status} />
                <Button asChild variant="secondary" size="sm">
                  <Link to={`/admin/reports?status=open`}>{u.openReports} open</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
