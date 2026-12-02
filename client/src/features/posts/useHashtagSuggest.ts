import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useDebounce } from '@/hooks/useDebounce';
import { api } from '@/lib/api';

/** The `#word` the caret is currently inside, if any. */
export function activeHashtag(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = /(?:^|\s)#([\p{L}\p{N}_]{1,50})$/u.exec(before);
  if (!match?.[1]) return null;
  return { start: caret - match[1].length - 1, query: match[1].toLowerCase() };
}

export function useHashtagSuggest(text: string, caret: number) {
  const active = useMemo(() => activeHashtag(text, caret), [text, caret]);
  const query = useDebounce(active?.query ?? '', 200);
  const { data } = useQuery({
    queryKey: ['hashtag-suggest', query],
    enabled: query.length > 0 && active !== null,
    queryFn: async () => (await api.get<{ hashtags: { tag: string; count: number }[] }>('/posts/hashtags/suggest', { q: query })).data.hashtags,
    staleTime: 60_000,
  });
  return { active, suggestions: active && query === active.query ? (data ?? []).slice(0, 5) : [] };
}
