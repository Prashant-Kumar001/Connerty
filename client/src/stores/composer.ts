import { create } from 'zustand';
import type { PostView } from '@/lib/types';

/** What the "new post" dialog is doing: writing a fresh post, quoting one, or editing one of mine. */
export type ComposerMode = { kind: 'new' } | { kind: 'quote'; post: PostView } | { kind: 'edit'; post: PostView };

interface ComposerState {
  open: boolean;
  /** Bumps on every open so the dialog's form starts fresh each time. */
  session: number;
  mode: ComposerMode;
  /** Opens a blank composer. Kept as `setOpen` so existing buttons work unchanged. */
  setOpen: (open: boolean) => void;
  openQuote: (post: PostView) => void;
  openEdit: (post: PostView) => void;
}

export const useComposer = create<ComposerState>((set) => ({
  open: false,
  session: 0,
  mode: { kind: 'new' },
  setOpen: (open) => set((s) => (open ? { open: true, session: s.session + 1, mode: { kind: 'new' } } : { open: false })),
  openQuote: (post) => set((s) => ({ open: true, session: s.session + 1, mode: { kind: 'quote', post } })),
  openEdit: (post) => set((s) => ({ open: true, session: s.session + 1, mode: { kind: 'edit', post } })),
}));
