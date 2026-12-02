import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, BellOff, Bell, Loader2, MessageSquareX, MoreVertical, Trash2, User } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInView } from 'react-intersection-observer';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedBadge } from '@/components/common/VerifiedBadge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { api, getErrorMessage } from '@/lib/api';
import type { MessageView } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useChat } from '@/stores/chat';
import { useRealtime } from '@/stores/realtime';
import { patchConversation, patchMessages } from './cache';
import { dayLabel, fallbackPresence, GROUP_GAP_MS, presenceLabel, sameDay } from './format';
import { MessageBubble } from './MessageBubble';
import { MessageComposer } from './MessageComposer';
import { useConversation, useDeleteConversation, useMessages, useMuteConversation } from './queries';
import { markConversationRead, watchPresence } from './realtime';

function DeleteMessageDialog({ message, onClose }: { message: MessageView | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const meId = useAuth((s) => s.user?.id);
  const [busy, setBusy] = useState<'me' | 'everyone' | null>(null);

  const remove = async (scope: 'me' | 'everyone') => {
    if (!message) return;
    setBusy(scope);
    try {
      await api.delete(`/chat/messages/${message.id}?scope=${scope}`);
      if (scope === 'me') patchMessages(queryClient, message.conversationId, (m) => (m.id === message.id ? null : m));
      else {
        patchMessages(queryClient, message.conversationId, (m) => (m.id === message.id ? { ...m, deleted: true, content: '', attachments: [] } : m));
        patchConversation(queryClient, message.conversationId, (c) => (c.lastMessage?.id === message.id ? { ...c, lastMessage: { ...c.lastMessage, deleted: true, content: '', attachments: [] } } : c));
      }
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't delete that message."));
    } finally {
      setBusy(null);
    }
  };

  const mine = message?.senderId === meId;
  return (
    <Dialog open={message !== null} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete message</DialogTitle>
          <DialogDescription>{mine ? 'Delete it just for you, or remove it for both of you.' : 'This removes the message from your side only. They will still see it.'}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {mine && (
            <Button variant="destructive" disabled={busy !== null} onClick={() => void remove('everyone')}>
              {busy === 'everyone' && <Loader2 className="animate-spin" />} Delete for everyone
            </Button>
          )}
          <Button variant="outline" disabled={busy !== null} onClick={() => void remove('me')}>
            {busy === 'me' && <Loader2 className="animate-spin" />} Delete for me
          </Button>
          <Button variant="ghost" disabled={busy !== null} onClick={onClose}>Cancel</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ThreadSkeleton() {
  return (
    <div className="flex flex-1 flex-col justify-end gap-3 p-4" aria-busy="true" aria-label="Loading messages">
      {[['w-40', false], ['w-56', true], ['w-32', false], ['w-48', true]].map(([w, mine], i) => (
        <Skeleton key={i} className={cn('h-10 rounded-[20px]', w as string, mine ? 'self-end' : 'self-start')} />
      ))}
    </div>
  );
}

/** One open conversation: header, scrollback, composer. Mount it with `key={conversationId}`. */
export function ChatThread({ conversationId }: { conversationId: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const meId = useAuth((s) => s.user?.id);
  const connection = useRealtime((s) => s.connection);
  const typing = useChat((s) => s.typing[conversationId] === true);

  const conversation = useConversation(conversationId);
  const messages = useMessages(conversationId);
  const mute = useMuteConversation(conversationId);
  const [confirmDeleteChat, setConfirmDeleteChat] = useState(false);
  const deleteChat = useDeleteConversation(conversationId, () => navigate('/messages', { replace: true }));

  const [replyingTo, setReplyingTo] = useState<MessageView | null>(null);
  const [editing, setEditing] = useState<MessageView | null>(null);
  const [deleting, setDeleting] = useState<MessageView | null>(null);

  const partner = conversation.data?.user;
  const live = useChat((s) => (partner ? s.presence[partner.id] : undefined));
  const presence = partner ? (live ?? fallbackPresence(partner)) : null;

  // Being here means messages are read: mark on open, when the tab becomes visible again, and (in realtime.ts) as new ones arrive.
  const { setActive } = useChat.getState();
  useEffect(() => {
    setActive(conversationId);
    const markRead = () => {
      if (document.visibilityState !== 'visible') return;
      patchConversation(queryClient, conversationId, (c) => (c.unread > 0 ? { ...c, unread: 0 } : c));
      void markConversationRead(conversationId);
    };
    markRead();
    document.addEventListener('visibilitychange', markRead);
    return () => {
      document.removeEventListener('visibilitychange', markRead);
      if (useChat.getState().activeConversationId === conversationId) setActive(null);
    };
  }, [conversationId, queryClient, setActive]);

  // Mark read again once the socket (re)connects, since the first attempt may have been offline.
  useEffect(() => {
    if (connection === 'connected') void markConversationRead(conversationId);
  }, [connection, conversationId]);

  useEffect(() => {
    if (partner && connection === 'connected') void watchPresence([partner.id]);
  }, [partner, connection]);

  useEffect(() => {
    if (partner) useChat.getState().seedPresence([{ id: partner.id, online: partner.online, lastSeenAt: partner.lastSeenAt }]);
  }, [partner]);

  // Newest-first list in a column-reverse scroller: the browser keeps the bottom pinned and
  // holds your place when older pages load at the top, with no scroll maths.
  const items = useMemo(() => messages.data?.pages.flatMap((p) => p.items) ?? [], [messages.data]);
  const { ref: topSentinel, inView: topVisible } = useInView({ rootMargin: '400px 0px' });
  useEffect(() => {
    if (topVisible && messages.hasNextPage && !messages.isFetchingNextPage) void messages.fetchNextPage();
  }, [topVisible, messages]);

  const scroller = useRef<HTMLDivElement>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const onScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => setScrolledUp(e.currentTarget.scrollTop < -300), []);
  const jumpToLatest = () => scroller.current?.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  // When I send, go to the bottom even if I had scrolled up.
  const lastMineId = items.find((m) => m.senderId === meId)?.clientId;
  useEffect(() => { if (lastMineId) scroller.current?.scrollTo({ top: 0 }); }, [lastMineId]);

  const lastMineSettled = items.find((m) => m.senderId === meId && !m.deleted)?.id;

  const startReply = (m: MessageView) => { setEditing(null); setReplyingTo(m); };
  const startEdit = (m: MessageView) => { setReplyingTo(null); setEditing(m); };
  const clearContext = () => { setReplyingTo(null); setEditing(null); };

  if (conversation.isError) {
    const notFound = (conversation.error as { status?: number }).status === 404;
    return (
      <EmptyState
        icon={MessageSquareX}
        title={notFound ? 'Conversation not found' : "Couldn't open this conversation"}
        description={notFound ? 'It may have been deleted.' : getErrorMessage(conversation.error)}
        action={<Button variant="outline" onClick={() => (notFound ? navigate('/messages', { replace: true }) : void conversation.refetch())}>{notFound ? 'Back to messages' : 'Try again'}</Button>}
        className="my-auto"
      />
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <header className="pt-safe z-10 border-b bg-background/85 backdrop-blur-md">
        <div className="flex h-14 items-center gap-2 px-2 sm:px-4">
          <Button variant="ghost" size="icon" aria-label="Back to conversations" className="lg:hidden" onClick={() => navigate('/messages')}>
            <ArrowLeft className="size-5" />
          </Button>
          {partner ? (
            <Link to={`/${partner.username}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg outline-offset-4">
              <UserAvatar name={partner.name} src={partner.avatarUrl} size="md" online={presence?.online ?? false} />
              <span className="min-w-0 leading-tight">
                <span className="flex items-center gap-1 font-semibold"><span className="truncate">{partner.name}</span>{partner.isVerified && <VerifiedBadge />}</span>
                <span className={cn('block truncate text-[13px]', typing || presence?.online ? 'text-link' : 'text-muted-foreground')} aria-live="polite">
                  {typing ? 'typing…' : presence ? presenceLabel(presence) : ''}
                </span>
              </span>
            </Link>
          ) : (
            <div className="flex flex-1 items-center gap-3"><Skeleton className="size-10 rounded-full" /><Skeleton className="h-4 w-32" /></div>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Conversation options"><MoreVertical className="size-5" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              {partner && <DropdownMenuItem onSelect={() => navigate(`/${partner.username}`)}><User /> View profile</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => mute.mutate(!conversation.data?.muted)} disabled={!conversation.data}>
                {conversation.data?.muted ? <><Bell /> Unmute notifications</> : <><BellOff /> Mute notifications</>}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setConfirmDeleteChat(true)} className="text-destructive focus:text-destructive"><Trash2 /> Delete conversation</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        {messages.isPending ? (
          <ThreadSkeleton />
        ) : messages.isError ? (
          <EmptyState title="Couldn't load messages" description={getErrorMessage(messages.error)} action={<Button variant="outline" onClick={() => void messages.refetch()}>Try again</Button>} />
        ) : (
          <div ref={scroller} onScroll={onScroll} role="log" aria-label="Messages" aria-live="polite" className="flex h-full flex-col-reverse overflow-y-auto overscroll-contain px-4 pb-3">
            {typing && (
              <div className="mt-2 flex" role="status" aria-label={`${partner?.name ?? 'They'} is typing`}>
                <span className="flex gap-1 rounded-[20px] rounded-bl-md bg-muted px-4 py-3.5" aria-hidden>
                  {[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-bounce rounded-full bg-muted-foreground/70 motion-reduce:animate-none" style={{ animationDelay: `${i * 140}ms` }} />)}
                </span>
              </div>
            )}

            {items.map((m, i) => {
              const newer = items[i - 1];
              const older = items[i + 1];
              const link = (a: MessageView | undefined) => a && a.senderId === m.senderId && sameDay(a.createdAt, m.createdAt) && Math.abs(new Date(a.createdAt).getTime() - new Date(m.createdAt).getTime()) < GROUP_GAP_MS;
              const dayStarts = !older || !sameDay(older.createdAt, m.createdAt);
              return (
                <Fragment key={m.clientId ?? m.id}>
                  <MessageBubble
                    message={m}
                    mine={m.senderId === meId}
                    firstInGroup={!link(older)}
                    lastInGroup={!link(newer)}
                    showReceipt={m.id === lastMineSettled || m.pending !== undefined}
                    partnerName={partner?.name ?? 'them'}
                    onReply={startReply}
                    onEdit={startEdit}
                    onDelete={setDeleting}
                  />
                  {dayStarts && <p className="mt-5 mb-1 text-center text-xs font-medium text-muted-foreground">{dayLabel(m.createdAt)}</p>}
                </Fragment>
              );
            })}

            {messages.hasNextPage && (
              <div ref={topSentinel} className="flex justify-center py-4" aria-hidden={!messages.isFetchingNextPage}>
                {messages.isFetchingNextPage && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
              </div>
            )}

            {!messages.hasNextPage && partner && (
              <div className="mt-auto flex flex-col items-center gap-2 pt-10 pb-4 text-center">
                <UserAvatar name={partner.name} src={partner.avatarUrl} size="xl" />
                <p className="text-lg font-semibold">{partner.name}</p>
                <p className="text-sm text-muted-foreground">@{partner.username}</p>
                {items.length === 0 && <p className="mt-2 text-sm text-muted-foreground">Say hello. Messages show up here instantly.</p>}
              </div>
            )}
          </div>
        )}

        {scrolledUp && (
          <Button variant="secondary" size="sm" onClick={jumpToLatest} className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-md">
            <ArrowDown /> Latest
          </Button>
        )}
      </div>

      <MessageComposer conversationId={conversationId} partnerName={partner?.name ?? 'them'} replyingTo={replyingTo} editing={editing} onClearContext={clearContext} />

      <DeleteMessageDialog message={deleting} onClose={() => setDeleting(null)} />
      <ConfirmDialog
        open={confirmDeleteChat}
        onOpenChange={setConfirmDeleteChat}
        title="Delete this conversation?"
        description="It disappears from your inbox and the history is cleared on your side. Messages already sent stay visible to them."
        confirmLabel="Delete conversation"
        destructive
        loading={deleteChat.isPending}
        onConfirm={() => deleteChat.mutate()}
      />
    </div>
  );
}
