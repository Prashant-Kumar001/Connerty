import { useQuery } from '@tanstack/react-query';
import { Hash, Search, SearchX, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { FollowButton } from '@/components/common/FollowButton';
import { UserRow } from '@/components/common/UserRow';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PostList } from '@/features/posts/PostList';
import { useFeed, useHashtagPosts, useSearchPosts } from '@/features/posts/queries';
import { useSuggestions, useTrendingHashtags } from '@/features/social/queries';
import { useDebounce } from '@/hooks/useDebounce';
import { usePageTitle } from '@/hooks/usePageTitle';
import { api, getErrorMessage } from '@/lib/api';
import type { UserCard } from '@/lib/types';
import { formatCount } from '@/lib/utils';

function PeopleResults({ q }: { q: string }) {
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['search', 'users', 'full', q],
    queryFn: async () => (await api.get<{ users: UserCard[] }>('/users/search', { q, limit: 20 })).data.users,
    staleTime: 30_000,
  });

  if (isPending) return <div aria-busy="true">{Array.from({ length: 5 }, (_, i) => <div key={i} className="flex items-center gap-3 border-b px-4 py-3"><Skeleton className="size-10 rounded-full" /><div className="grid flex-1 gap-1.5"><Skeleton className="h-3.5 w-32" /><Skeleton className="h-3 w-20" /></div></div>)}</div>;
  if (isError) return <EmptyState icon={SearchX} title="Search failed" description={getErrorMessage(error)} action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>} />;
  if (data.length === 0) return <EmptyState icon={SearchX} title={`No people match “${q}”`} description="Check the spelling, or try a username." />;
  return (
    <>
      {data.map((u) => (
        <div key={u.id} className="border-b px-4 py-3 transition-colors hover:bg-accent/40">
          <UserRow user={u} note={u.bio || undefined} action={u.isMe ? undefined : <FollowButton user={u} />} />
        </div>
      ))}
    </>
  );
}

function SearchResults({ q }: { q: string }) {
  const [tab, setTab] = useState<'people' | 'posts'>('people');
  const posts = useSearchPosts(q);
  return (
    <>
      <Tabs value={tab} onValueChange={(v) => setTab(v === 'posts' ? 'posts' : 'people')}>
        <TabsList aria-label="Search results">
          <TabsTrigger value="people">People</TabsTrigger>
          <TabsTrigger value="posts">Posts</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === 'people' ? <PeopleResults q={q} /> : <PostList query={posts} empty={<EmptyState icon={SearchX} title={`No posts match “${q}”`} description="Try different words, or search for a #hashtag." />} />}
    </>
  );
}

function Discover() {
  const trending = useTrendingHashtags();
  const people = useSuggestions(5);
  const feed = useFeed('trending');

  return (
    <>
      {trending.data && trending.data.length > 0 && (
        <section aria-labelledby="trending-h" className="border-b">
          <h2 id="trending-h" className="px-4 pt-4 pb-1 text-xl font-semibold">Trending now</h2>
          {trending.data.slice(0, 5).map((t) => (
            <Link key={t.tag} to={`/explore?tag=${encodeURIComponent(t.tag)}`} className="block px-4 py-2.5 transition-colors hover:bg-accent/50">
              <span className="block font-semibold">#{t.tag}</span>
              <span className="tnum text-[13px] text-muted-foreground">{formatCount(t.count)} {t.count === 1 ? 'post' : 'posts'} · {formatCount(t.people)} {t.people === 1 ? 'person' : 'people'}</span>
            </Link>
          ))}
        </section>
      )}
      {people.data && people.data.length > 0 && (
        <section aria-labelledby="people-h" className="border-b">
          <h2 id="people-h" className="px-4 pt-4 pb-1 text-xl font-semibold">People to follow</h2>
          {people.data.map((u) => (
            <div key={u.id} className="px-4 py-2.5 transition-colors hover:bg-accent/50">
              <UserRow user={u} note={u.mutualCount ? `${u.mutualCount} mutual ${u.mutualCount === 1 ? 'follower' : 'followers'}` : u.bio || undefined} action={<FollowButton user={u} />} />
            </div>
          ))}
        </section>
      )}
      <h2 className="px-4 pt-4 pb-1 text-xl font-semibold">Popular posts</h2>
      <PostList query={feed} empty={<EmptyState icon={Hash} title="Nothing popular yet" description="Posts with the most likes and replies this week show up here." />} />
    </>
  );
}

function TagResults({ tag }: { tag: string }) {
  const query = useHashtagPosts(tag);
  return <PostList query={query} empty={<EmptyState icon={Hash} title={`No posts with #${tag}`} description="Be the first to use it." />} />;
}

export default function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const tag = (params.get('tag') ?? '').replace(/^#/, '').toLowerCase();
  const urlQuery = (params.get('q') ?? '').trim();
  const [text, setText] = useState(urlQuery);
  const debounced = useDebounce(text.trim(), 300);

  // Typing updates the URL after a pause; arriving from elsewhere (search box, back button) updates the input.
  useEffect(() => {
    if (debounced === urlQuery) return;
    setParams(debounced ? { q: debounced } : {}, { replace: true });
  }, [debounced]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setText(urlQuery); }, [urlQuery]);

  usePageTitle(tag ? `#${tag}` : urlQuery ? `Search: ${urlQuery}` : 'Explore');

  const hashQuery = urlQuery.startsWith('#') ? urlQuery.slice(1).toLowerCase() : '';

  return (
    <>
      <PageHeader title={tag ? `#${tag}` : 'Explore'} back={Boolean(tag)} />
      {!tag && (
        <div className="border-b px-4 py-2.5">
          <form role="search" onSubmit={(e) => e.preventDefault()} className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search people, posts and #hashtags" aria-label="Search" className="h-11 rounded-full bg-muted pr-10 pl-11 [&::-webkit-search-cancel-button]:hidden" />
            {text && (
              <button type="button" aria-label="Clear search" onClick={() => setText('')} className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
                <X className="size-4" />
              </button>
            )}
          </form>
        </div>
      )}
      {tag ? <TagResults tag={tag} /> : hashQuery ? <TagResults tag={hashQuery} /> : urlQuery ? <SearchResults q={urlQuery} /> : <Discover />}
    </>
  );
}
