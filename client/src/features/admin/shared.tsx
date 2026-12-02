import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDebounce } from '@/hooks/useDebounce';
import { cn } from '@/lib/utils';
import type { AdminAccountStatus, AdminRole, ContentStatus, PageMeta, ReportStatus } from './types';

export const fullDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never';

export function RoleBadge({ role }: { role: AdminRole }) {
  return <Badge tone={role === 'admin' ? 'ink' : role === 'moderator' ? 'accent' : 'neutral'}>{role}</Badge>;
}

export function AccountStatusBadge({ status }: { status: AdminAccountStatus }) {
  return <Badge tone={status === 'active' ? 'good' : status === 'deactivated' ? 'neutral' : 'danger'}>{status}</Badge>;
}

export function ContentStatusBadge({ status }: { status: ContentStatus }) {
  return <Badge tone={status === 'active' ? 'good' : status === 'hidden' ? 'accent' : 'danger'}>{status}</Badge>;
}

export function ReportStatusBadge({ status }: { status: ReportStatus }) {
  return <Badge tone={status === 'open' ? 'danger' : status === 'reviewing' ? 'accent' : status === 'resolved' ? 'good' : 'neutral'}>{status}</Badge>;
}

/** Text box that reports its value after the typing pauses, so each keystroke isn't a request. */
export function SearchField({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  const [draft, setDraft] = useState(value);
  const settled = useDebounce(draft.trim(), 300);
  useEffect(() => { if (settled !== value) onChange(settled); }, [settled]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={cn('relative min-w-48 flex-1', className)}>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-9 rounded-full pl-10 text-sm" maxLength={100} />
    </div>
  );
}

export function Pagination({ meta, onPage, fetching }: { meta: PageMeta | undefined; onPage: (p: number) => void; fetching?: boolean }) {
  if (!meta || meta.total === 0) return null;
  const from = (meta.page - 1) * meta.limit + 1;
  const to = Math.min(meta.total, meta.page * meta.limit);
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm">
      <p className={cn('tnum text-muted-foreground', fetching && 'opacity-60')}>{from}–{to} of {meta.total.toLocaleString()}</p>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}><ChevronLeft /></Button>
        <span className="tnum px-2 text-muted-foreground">Page {meta.page} of {meta.pages}</span>
        <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={meta.page >= meta.pages} onClick={() => onPage(meta.page + 1)}><ChevronRight /></Button>
      </div>
    </nav>
  );
}

/** Filters live in the query string, so a reload or a shared link keeps the view. */
export function useQueryState<T extends Record<string, string>>(defaults: T): [T & { page: number }, (patch: Partial<T> & { page?: number }) => void] {
  const [params, setParams] = useSearchParams();
  const values: Record<string, string> = {};
  for (const key of Object.keys(defaults)) values[key] = params.get(key) ?? defaults[key] ?? '';
  const state = { ...values, page: Math.max(1, Number(params.get('page')) || 1) } as unknown as T & { page: number };
  const update = (patch: Partial<T> & { page?: number }) => {
    const next = new URLSearchParams(params);
    const resetPage = Object.keys(patch).some((k) => k !== 'page');
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === '' || (k === 'page' && v === 1)) next.delete(k);
      else next.set(k, String(v));
    }
    if (resetPage && !('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };
  return [state, update];
}
