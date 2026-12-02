import { Loader2, Users } from 'lucide-react';
import { useEffect } from 'react';
import { useInView } from 'react-intersection-observer';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { FollowButton } from '@/components/common/FollowButton';
import { UserRow } from '@/components/common/UserRow';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useFollowList } from '@/features/profile/queries';
import { usePageTitle } from '@/hooks/usePageTitle';
import { getErrorMessage } from '@/lib/api';

export default function FollowListPage() {
  const { username = '' } = useParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const kind = pathname.endsWith('/following') ? 'following' : 'followers';
  const { data, isPending, isError, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useFollowList(kind, username);
  const { ref, inView } = useInView({ rootMargin: '400px' });
  usePageTitle(`${kind === 'followers' ? 'Followers' : 'Following'} of @${username}`);

  useEffect(() => {
    if (inView && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [inView, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const users = data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader title={`@${username}`} back />
      <Tabs value={kind} onValueChange={(v) => navigate(`/${username}/${v}`, { replace: true })}>
        <TabsList aria-label="Follow lists">
          <TabsTrigger value="followers">Followers</TabsTrigger>
          <TabsTrigger value="following">Following</TabsTrigger>
        </TabsList>
      </Tabs>

      {isPending && (
        <div aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 border-b px-4 py-3">
              <Skeleton className="size-10 rounded-full" />
              <div className="grid flex-1 gap-1.5"><Skeleton className="h-3.5 w-32" /><Skeleton className="h-3 w-20" /></div>
              <Skeleton className="h-8 w-[88px] rounded-full" />
            </div>
          ))}
        </div>
      )}
      {isError && <EmptyState icon={Users} title="Couldn't load this list" description={getErrorMessage(error)} action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>} />}
      {data && users.length === 0 && (
        <EmptyState icon={Users} title={kind === 'followers' ? 'No followers yet' : 'Not following anyone yet'} description={kind === 'followers' ? 'When people follow this account, they show up here.' : 'Accounts they follow show up here.'} />
      )}
      {users.map((user) => (
        <div key={user.id} className="border-b px-4 py-3 transition-colors hover:bg-accent/40">
          <UserRow user={user} note={user.bio || undefined} action={user.isMe ? undefined : <FollowButton user={user} />} />
        </div>
      ))}
      {hasNextPage && <div ref={ref} className="flex justify-center py-6">{isFetchingNextPage && <Loader2 className="size-5 animate-spin text-muted-foreground" />}</div>}
    </>
  );
}
