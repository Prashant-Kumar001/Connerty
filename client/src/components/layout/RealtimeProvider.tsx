import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { describeNotification, NOTIFICATIONS_KEY } from '@/features/notifications/notifications';
import { registerChatSocketHandlers } from '@/features/chat/realtime';
import { useChat } from '@/stores/chat';
import { api, refreshSession } from '@/lib/api';
import { disconnectSocket, getSocket } from '@/lib/socket';
import type { AppNotification } from '@/lib/types';
import { useAuth } from '@/stores/auth';
import { useRealtime } from '@/stores/realtime';

/**
 * Owns the single Socket.io connection while signed in, and turns server events
 * into badge counts, cache updates and toasts. Renders nothing.
 */
export function RealtimeProvider() {
  const userId = useAuth((s) => s.user?.id);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    if (!userId) return;
    const { setConnection, setUnreadMessages, setUnreadNotifications, incrementNotifications, reset } = useRealtime.getState();

    // Callers arrive together (first load, socket connect, tab focus): share one request instead of firing three.
    let inFlight: Promise<void> | null = null;
    const refreshCounts = (): Promise<void> => {
      inFlight ??= (async () => {
        try {
          const [notifications, messages] = await Promise.all([
            api.get<{ count: number }>('/notifications/unread-count'),
            api.get<{ unread: number }>('/chat/unread-count'),
          ]);
          setUnreadNotifications(notifications.data.count);
          setUnreadMessages(messages.data.unread);
        } catch {
          /* badges simply stay as they were */
        } finally {
          inFlight = null;
        }
      })();
      return inFlight;
    };
    void refreshCounts();

    const socket = getSocket();
    setConnection('connecting');
    let retriedAuth = false;
    socket.on('connect', () => { retriedAuth = false; setConnection('connected'); void refreshCounts(); });
    socket.on('disconnect', (reason) => { if (reason !== 'io client disconnect') setConnection('disconnected'); });
    socket.on('connect_error', async (err: Error & { data?: { code?: string } }) => {
      setConnection('disconnected');
      const code = err.data?.code;
      // The 15-minute access cookie expired while the tab slept: renew the session, then reconnect once.
      if ((code === 'TOKEN_EXPIRED' || code === 'UNAUTHORIZED') && !retriedAuth) {
        retriedAuth = true;
        if (await refreshSession()) socket.connect();
        else useAuth.getState().clear();
      } else if (code === 'SESSION_EXPIRED' || code === 'INVALID_TOKEN' || code?.startsWith('ACCOUNT_')) {
        socket.disconnect();
        useAuth.getState().clear();
      }
    });
    socket.on('ready', (payload: { unreadMessages: number }) => setUnreadMessages(payload.unreadMessages));
    socket.on('auth:revoked', () => { disconnectSocket(); useAuth.getState().clear(); toast.error('You were signed out. Please log in again.'); });

    socket.on('notification:new', (n: AppNotification) => {
      incrementNotifications();
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
      // Skip the toast when the notifications page is already open: the new row appears there.
      if (!window.location.pathname.startsWith('/notifications')) {
        const { text, href } = describeNotification(n);
        toast(n.actor ? `${n.actor.name} ${text}` : text, { action: { label: 'View', onClick: () => navigate(href) } });
      }
    });

    const unregisterChat = registerChatSocketHandlers(socket, queryClient);

    socket.connect();

    // Mobile browsers freeze background tabs; catch up when the user comes back.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (!socket.connected && !socket.active) socket.connect();
      void refreshCounts();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      unregisterChat();
      useChat.getState().reset();
      disconnectSocket();
      reset();
    };
  }, [userId, queryClient, navigate]);

  return null;
}
