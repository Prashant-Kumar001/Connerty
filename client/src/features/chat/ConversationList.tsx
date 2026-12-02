import { Loader2, MessageSquarePlus, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useInView } from 'react-intersection-observer';
import { NavLink } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedBadge } from '@/components/common/VerifiedBadge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useSuggestions, useUserSearch } from '@/features/social/queries';
import { useDebounce } from '@/hooks/useDebounce';
import { getErrorMessage } from '@/lib/api';
import { cn, timeAgo } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useChat } from '@/stores/chat';
import { useRealtime } from '@/stores/realtime';
import { fallbackPresence, previewText } from './format';
import { useConversations, useMessageUser } from './queries';
import { watchPresence } from './realtime';

function NewMessageDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [value, setValue] = useState('');
  const q = useDebounce(value.trim().replace(/^@/, ''), 250);
  const search = useUserSearch(q);
  const suggestions = useSuggestions(8);
  const { start, isPending } = useMessageUser();
  const meId = useAuth((s) => s.user?.id);

  const results = (q ? search.data : suggestions.data)?.filter((u) => u.id !== meId) ?? [];
  const loading = q ? search.isFetching && !search.data : suggestions.isPending;

  return (
    <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) setValue(''); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
          <DialogDescription>Search by name or @username.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="Search people" aria-label="Search people" className="pl-10" maxLength={50} />
        </div>
        <ul className="-mx-2 max-h-72 min-h-24 overflow-y-auto" aria-busy={loading}>
          {loading && Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="flex items-center gap-3 px-2 py-2.5"><Skeleton className="size-10 rounded-full" /><Skeleton className="h-4 w-32" /></li>
          ))}
          {!loading && results.length === 0 && (
            <li className="px-2 py-8 text-center text-sm text-muted-foreground">{q ? `No one found for “${q}”.` : 'No suggestions yet. Try searching.'}</li>
          )}
          {results.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                disabled={isPending}
                onClick={() => start(u.id)}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-60"
              >
                <UserAvatar name={u.name} src={u.avatarUrl} size="md" />
                <span className="min-w-0 leading-tight">
                  <span className="flex items-center gap-1 font-semibold"><span className="truncate">{u.name}</span>{u.isVerified && <VerifiedBadge />}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">@{u.username}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** Inbox: newest conversation first, unread ones in bold with a count, live presence dots. */
export function ConversationList({ className }: { className?: string }) {
  const [composing, setComposing] = useState(false);
  const meId = useAuth((s) => s.user?.id);
  const connection = useRealtime((s) => s.connection);
  const typing = useChat((s) => s.typing);
  const presence = useChat((s) => s.presence);
  const { data, isPending, isError, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useConversations();
  const { ref: sentinel, inView } = useInView({ rootMargin: '200px' });

  const conversations = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data]);

  useEffect(() => {
    if (inView && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [inView, hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Seed presence from the REST payload, then subscribe for live updates (re-runs once the socket connects).
  const partnerKey = conversations.map((c) => c.user.id).join(',');
  useEffect(() => {
    if (conversations.length === 0) return;
    useChat.getState().seedPresence(conversations.map((c) => ({ id: c.user.id, online: c.user.online, lastSeenAt: c.user.lastSeenAt })));
    if (connection === 'connected') void watchPresence(partnerKey.split(','));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerKey, connection]);

  return (
    <section aria-label="Conversations" className={cn('flex min-h-0 flex-col', className)}>
      <div className="pt-safe sticky top-0 z-10 border-b bg-background/85 backdrop-blur-md">
        <div className="flex h-14 items-center justify-between gap-2 px-4">
          <h1 className="text-xl font-semibold">Messages</h1>
          <Button variant="secondary" size="sm" onClick={() => setComposing(true)}>
            <MessageSquarePlus /> New message
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isPending && (
          <div aria-busy="true" aria-label="Loading conversations">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="flex gap-3 px-4 py-3.5">
                <Skeleton className="size-12 rounded-full" />
                <div className="grid flex-1 content-center gap-2"><Skeleton className="h-4 w-2/5" /><Skeleton className="h-3.5 w-4/5" /></div>
              </div>
            ))}
          </div>
        )}

        {isError && (
          <EmptyState title="Couldn't load messages" description={getErrorMessage(error)} action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>} />
        )}

        {data && conversations.length === 0 && (
          <EmptyState
            icon={MessageSquarePlus}
            title="No conversations yet"
            description="Message someone to start chatting. You'll see typing and read receipts live."
            action={<Button variant="ink" onClick={() => setComposing(true)}>Write a message</Button>}
          />
        )}

        <ul>
          {conversations.map((c) => {
            const unread = c.unread > 0;
            const live = presence[c.user.id] ?? fallbackPresence(c.user);
            const isTyping = typing[c.id] === true;
            return (
              <li key={c.id}>
                <NavLink
                  to={`/messages/${c.id}`}
                  className={({ isActive }) => cn(
                    'relative flex items-center gap-3 px-4 py-3 transition-colors outline-none hover:bg-accent/50 focus-visible:bg-accent/50',
                    isActive && 'bg-accent lg:before:absolute lg:before:inset-y-0 lg:before:left-0 lg:before:w-[3px] lg:before:bg-primary',
                  )}
                >
                  <UserAvatar name={c.user.name} src={c.user.avatarUrl} size="lg" online={live.online} />
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="flex items-baseline gap-2">
                      <span className={cn('flex min-w-0 items-center gap-1', unread ? 'font-bold' : 'font-semibold')}>
                        <span className="truncate">{c.user.name}</span>
                        {c.user.isVerified && <VerifiedBadge />}
                      </span>
                      <span className={cn('tnum ml-auto shrink-0 text-xs', unread ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{timeAgo(c.lastMessageAt)}</span>
                    </span>
                    <span className="mt-1 flex items-center gap-2">
                      <span className={cn('min-w-0 flex-1 truncate text-sm', isTyping ? 'font-medium text-link' : unread ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                        {isTyping ? 'typing…' : previewText(c.lastMessage, meId)}
                      </span>
                      {c.muted && <span className="sr-only">Muted</span>}
                      {unread && (
                        <span className={cn('tnum flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold', c.muted ? 'bg-muted-foreground/30 text-foreground' : 'bg-primary text-primary-foreground')}>
                          <span className="sr-only">Unread: </span>{c.unread > 99 ? '99+' : c.unread}
                        </span>
                      )}
                    </span>
                  </span>
                </NavLink>
              </li>
            );
          })}
        </ul>

        {hasNextPage && (
          <div ref={sentinel} className="flex justify-center py-5" aria-hidden={!isFetchingNextPage}>
            {isFetchingNextPage && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
          </div>
        )}
      </div>

      <NewMessageDialog open={composing} onOpenChange={setComposing} />
    </section>
  );
}
