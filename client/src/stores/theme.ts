import { create } from 'zustand';
import type { ThemePreference } from '@/lib/types';

const KEY = 'connectly-theme';

function readSaved(): ThemePreference {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
  } catch {
    return 'system';
  }
}

const prefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

function apply(theme: ThemePreference) {
  const dark = theme === 'dark' || (theme === 'system' && prefersDark());
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
}

interface ThemeState {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
}

export const useTheme = create<ThemeState>((set) => ({
  theme: readSaved(),
  setTheme: (theme) => {
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* private mode: the theme still applies for this visit */
    }
    apply(theme);
    set({ theme });
  },
}));

/** Call once at startup: applies the theme and follows the OS setting while on "system". */
export function initTheme(): void {
  apply(useTheme.getState().theme);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (useTheme.getState().theme === 'system') apply('system');
  });
}
