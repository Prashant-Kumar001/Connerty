import { create } from 'zustand';

interface Presence { online: boolean; lastSeenAt: string | null }

interface ChatState {
  /** The conversation currently open on screen, so incoming messages in it are read immediately. */
  activeConversationId: string | null;
  /** conversationId -> the other person is typing. Only `true` entries exist. */
  typing: Record<string, true>;
  presence: Record<string, Presence>;
  setActive: (id: string | null) => void;
  setTyping: (conversationId: string, typing: boolean) => void;
  setPresence: (userId: string, online: boolean, lastSeenAt: string | null) => void;
  seedPresence: (users: { id: string; online: boolean; lastSeenAt: string | null }[]) => void;
  reset: () => void;
}

// A "typing" signal that never gets a "stopped" (dropped connection) must not stick forever.
const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();

export const useChat = create<ChatState>((set, get) => ({
  activeConversationId: null,
  typing: {},
  presence: {},
  setActive: (activeConversationId) => set({ activeConversationId }),
  setTyping: (conversationId, typing) => {
    clearTimeout(typingTimers.get(conversationId));
    typingTimers.delete(conversationId);
    if (typing) {
      typingTimers.set(conversationId, setTimeout(() => get().setTyping(conversationId, false), 7000));
      if (!get().typing[conversationId]) set((s) => ({ typing: { ...s.typing, [conversationId]: true } }));
    } else if (get().typing[conversationId]) {
      set((s) => {
        const { [conversationId]: _gone, ...rest } = s.typing;
        return { typing: rest };
      });
    }
  },
  setPresence: (userId, online, lastSeenAt) => set((s) => ({ presence: { ...s.presence, [userId]: { online, lastSeenAt } } })),
  seedPresence: (users) =>
    set((s) => {
      const next = { ...s.presence };
      for (const u of users) if (!next[u.id]) next[u.id] = { online: u.online, lastSeenAt: u.lastSeenAt };
      return { presence: next };
    }),
  reset: () => {
    for (const timer of typingTimers.values()) clearTimeout(timer);
    typingTimers.clear();
    set({ activeConversationId: null, typing: {}, presence: {} });
  },
}));
