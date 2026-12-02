import { create } from 'zustand';
import { api, setSessionLostHandler } from '@/lib/api';
import type { SelfUser } from '@/lib/types';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

interface LoginInput {
  identifier: string;
  password: string;
  totp?: string;
}

interface AuthState {
  user: SelfUser | null;
  status: AuthStatus;
  /** Restores the session on page load (uses the HTTP-only cookies). */
  bootstrap: () => Promise<void>;
  /** Resolves with `requiresTwoFactor: true` when the password was right but a code is still needed. */
  login: (input: LoginInput) => Promise<{ requiresTwoFactor: boolean }>;
  register: (input: { name: string; username: string; email: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: SelfUser) => void;
  patchUser: (patch: Partial<SelfUser>) => void;
  /** Called when the server says the session is gone (expired, revoked, banned). */
  clear: () => void;
}

let bootstrapping: Promise<void> | null = null;

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  status: 'loading',

  bootstrap: () => {
    // React StrictMode runs effects twice in development; share one request so we don't probe the session twice.
    bootstrapping ??= (async () => {
      try {
        const { data } = await api.get<{ user: SelfUser }>('/auth/me');
        set({ user: data.user, status: 'authenticated' });
      } catch {
        set({ user: null, status: 'anonymous' });
      } finally {
        bootstrapping = null;
      }
    })();
    return bootstrapping;
  },

  login: async (input) => {
    const { data } = await api.post<{ user?: SelfUser; requiresTwoFactor?: boolean }>('/auth/login', input);
    if (data.requiresTwoFactor || !data.user) return { requiresTwoFactor: true };
    set({ user: data.user, status: 'authenticated' });
    return { requiresTwoFactor: false };
  },

  register: async (input) => {
    const { data } = await api.post<{ user: SelfUser }>('/auth/register', input);
    set({ user: data.user, status: 'authenticated' });
  },

  logout: async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* the session may already be gone - we still sign out locally */
    }
    get().clear();
  },

  setUser: (user) => set({ user, status: 'authenticated' }),
  patchUser: (patch) => set((s) => (s.user ? { user: { ...s.user, ...patch } } : s)),
  clear: () => set({ user: null, status: 'anonymous' }),
}));

// A refresh that fails means the session is over: drop to the signed-out state everywhere.
setSessionLostHandler(() => {
  if (useAuth.getState().status === 'authenticated') useAuth.getState().clear();
});
