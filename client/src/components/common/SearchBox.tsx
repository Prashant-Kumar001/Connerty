import { Hash, Search, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useHashtagSearch, useUserSearch } from '@/features/social/queries';
import { useDebounce } from '@/hooks/useDebounce';
import { cn } from '@/lib/utils';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

interface Option {
  key: string;
  to: string;
  render: React.ReactNode;
}

/**
 * Global search. Debounced (250ms) so typing doesn't fire a request per
 * keystroke; people and hashtags load in parallel. Works as an ARIA combobox:
 * arrow keys move, Enter opens, Escape closes.
 */
export function SearchBox({ className, autoFocus }: { className?: string; autoFocus?: boolean }) {
  const navigate = useNavigate();
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const query = useDebounce(value.trim().replace(/^[@#]/, ''), 250);
  const hashtagMode = value.trim().startsWith('#');
  const users = useUserSearch(hashtagMode ? '' : query);
  const tags = useHashtagSearch(query);
  const pending = value.trim().replace(/^[@#]/, '') !== query || users.isFetching || tags.isFetching;

  const options: Option[] = [];
  if (query) {
    for (const t of tags.data ?? []) {
      options.push({
        key: `tag-${t.tag}`,
        to: `/explore?tag=${encodeURIComponent(t.tag)}`,
        render: (
          <>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Hash className="size-4" /></span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate font-semibold">#{t.tag}</span>
              <span className="text-[13px] text-muted-foreground">{t.count} {t.count === 1 ? 'post' : 'posts'}</span>
            </span>
          </>
        ),
      });
    }
    for (const u of users.data ?? []) {
      options.push({
        key: `user-${u.id}`,
        to: `/${u.username}`,
        render: (
          <>
            <UserAvatar name={u.name} src={u.avatarUrl} size="md" />
            <span className="min-w-0 leading-tight">
              <span className="flex items-center gap-1 font-semibold"><span className="truncate">{u.name}</span>{u.isVerified && <VerifiedBadge />}</span>
              <span className="block truncate text-[13px] text-muted-foreground">@{u.username}</span>
            </span>
          </>
        ),
      });
    }
    options.push({
      key: 'all',
      to: `/explore?q=${encodeURIComponent(value.trim())}`,
      render: (
        <>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Search className="size-4" /></span>
          <span className="truncate">Search posts for <span className="font-semibold">“{value.trim()}”</span></span>
        </>
      ),
    });
  }

  const go = (option: Option | undefined) => {
    if (!option) return;
    setOpen(false);
    setValue('');
    navigate(option.to);
  };

  useEffect(() => setActive(0), [query, options.length]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const showList = open && value.trim().length > 0;

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted-foreground" />
      <input
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList ? `${listId}-${active}` : undefined}
        aria-label="Search people, posts and hashtags"
        autoComplete="off"
        autoFocus={autoFocus}
        spellCheck={false}
        placeholder="Search"
        value={value}
        onChange={(e) => { setValue(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, options.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
          else if (e.key === 'Enter' && value.trim()) { e.preventDefault(); go(options[active] ?? { key: 'all', to: `/explore?q=${encodeURIComponent(value.trim())}`, render: null }); }
          else if (e.key === 'Escape') { setOpen(false); (e.target as HTMLInputElement).blur(); }
        }}
        className="h-11 w-full rounded-full border border-transparent bg-muted pr-10 pl-11 text-[15px] transition-[border-color,background-color,box-shadow] outline-none placeholder:text-muted-foreground focus:border-ring focus:bg-background focus:ring-[3px] focus:ring-ring/25"
      />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => { setValue(''); setOpen(false); }} className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-foreground/80 text-background hover:bg-foreground">
          <X className="size-3.5" />
        </button>
      )}

      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-busy={pending}
          className="absolute inset-x-0 top-[calc(100%+8px)] z-40 max-h-[70dvh] overflow-y-auto rounded-xl border bg-popover p-1.5 shadow-lg animate-in fade-in-0 zoom-in-95"
        >
          {options.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">Searching…</li>}
          {options.map((option, i) => (
            <li
              key={option.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => { e.preventDefault(); go(option); }}
              className={cn('flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2', i === active && 'bg-accent')}
            >
              {option.render}
            </li>
          ))}
          {query && !pending && (users.data?.length ?? 0) === 0 && (tags.data?.length ?? 0) === 0 && (
            <li className="px-3 pb-2 text-[13px] text-muted-foreground" role="presentation">No people or hashtags match “{query}”.</li>
          )}
        </ul>
      )}
    </div>
  );
}
