import { create } from "zustand";

interface RealtimeState {
  /** Socket connection state, shown as a small banner when the link drops. */
  connection: "idle" | "connecting" | "connected" | "disconnected";
  unreadNotifications: number;
  unreadMessages: number;
  setConnection: (state: RealtimeState["connection"]) => void;
  setUnreadNotifications: (count: number) => void;
  incrementNotifications: () => void;
  setUnreadMessages: (count: number) => void;
  reset: () => void;
}

export const useRealtime = create<RealtimeState>((set) => ({
  connection: "idle",
  unreadNotifications: 0,
  unreadMessages: 0,
  setConnection: (connection) => set({ connection }),
  setUnreadNotifications: (unreadNotifications) =>
    set({ unreadNotifications: Math.max(0, unreadNotifications) }),
  incrementNotifications: () =>
    set((s) => ({ unreadNotifications: s.unreadNotifications + 1 })),
  setUnreadMessages: (unreadMessages) =>
    set({ unreadMessages: Math.max(0, unreadMessages) }),
  reset: () =>
    set({ connection: "idle", unreadNotifications: 0, unreadMessages: 0 }),
}));
