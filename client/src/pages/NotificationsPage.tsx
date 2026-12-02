import { Bell, CheckCheck, Loader2 } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useInView } from 'react-intersection-observer';
import { Link, useNavigate } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedBadge } from '@/components/common/VerifiedBadge';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { FollowRequests } from '@/features/profile/FollowRequests';
import { describeNotification, useMarkRead, useNotifications } from '@/features/notifications/notifications';
import { getErrorMessage } from '@/lib/api';
import type { AppNotification } from '@/lib/types';
import { cn, timeAgo } from '@/lib/utils';

function NotificationRow({ notification, onOpen }: { notification: AppNotification; onOpen: (n: AppNotification) => void }) {
  const { text, href } = describeNotification(notification);
  const actor = notification.actor;

  return (
    <li>
      <Link
        to={href}
        onClick={() => onOpen(notification)}
        className={cn(
          'relative flex gap-3 border-b px-4 py-3.5 transition-colors hover:bg-accent/50 focus-visible:bg-accent/50',
          !notification.isRead && 'bg-primary/[0.07]',
        )}
      >
        {!notification.isRead && <span aria-hidden className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />}
        <UserAvatar name={actor?.name ?? 'Connectly'} src={actor?.avatarUrl} size="md" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-snug">
            {actor ? (
              <>
                <span className="inline-flex items-center gap-1 font-semibold">
                  {actor.name}
                  {actor.isVerified && <VerifiedBadge />}
                </span>{' '}
                {text}
              </>
            ) : (
              text
            )}
            <span className="tnum text-muted-foreground"> · {timeAgo(notification.createdAt)}</span>
            {!notification.isRead && <span className="sr-only"> (unread)</span>}
          </p>
          {notification.post?.preview && (
            <p className="mt-1 line-clamp-2 text-[15px] text-muted-foreground">{notification.post.preview}</p>
          )}
        </div>
      </Link>
    </li>
  );
}

function NotificationsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading notifications">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex gap-3 border-b px-4 py-3.5">
          <Skeleton className="size-10 rounded-full" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3.5 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function NotificationsPage() {
  const navigate = useNavigate();
  const { data, isPending, isError, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useNotifications();
  const markRead = useMarkRead();
  const { ref: sentinel, inView } = useInView({ rootMargin: '300px' });

  useEffect(() => {
    if (inView && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [inView, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const items = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data]);
  const hasUnread = items.some((n) => !n.isRead);

  const open = (n: AppNotification) => {
    if (!n.isRead) markRead.mutate({ ids: [n.id] });
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        actions={
          <Button variant="ghost" size="sm" disabled={!hasUnread || markRead.isPending} onClick={() => markRead.mutate({ all: true })}>
            <CheckCheck /> <span className="max-sm:sr-only">Mark all read</span>
          </Button>
        }
      />

      <FollowRequests />

      {isPending && <NotificationsSkeleton />}

      {isError && (
        <EmptyState
          icon={Bell}
          title="Couldn't load notifications"
          description={getErrorMessage(error)}
          action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>}
        />
      )}

      {data && items.length === 0 && (
        <EmptyState
          icon={Bell}
          title="Nothing here yet"
          description="Likes, comments, mentions and new followers show up here as they happen."
          action={<Button variant="ink" onClick={() => navigate('/explore')}>Find people to follow</Button>}
        />
      )}

      {items.length > 0 && (
        <ul>
          {items.map((n) => (
            <NotificationRow key={n.id} notification={n} onOpen={open} />
          ))}
        </ul>
      )}

      {hasNextPage && (
        <div ref={sentinel} className="flex justify-center py-6" aria-hidden={!isFetchingNextPage}>
          {isFetchingNextPage && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
        </div>
      )}
      {data && items.length > 0 && !hasNextPage && (
        <p className="py-8 text-center text-sm text-muted-foreground">You're all caught up.</p>
      )}
    </>
  );
}
