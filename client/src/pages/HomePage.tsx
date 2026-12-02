import { useQueryClient } from '@tanstack/react-query';
import { Flame, RefreshCw, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { UserAvatar } from '@/components/common/UserAvatar';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { postKeys } from '@/features/posts/cache';
import { PostList } from '@/features/posts/PostList';
import { useFeed } from '@/features/posts/queries';
import { usePageTitle } from '@/hooks/usePageTitle';
import { useAuth } from '@/stores/auth';
import { useComposer } from '@/stores/composer';

type FeedType = 'following' | 'trending';
const STORAGE_KEY = 'connectly-feed';

function readStoredFeed(): FeedType {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'trending' ? 'trending' : 'following';
  } catch {
    return 'following';
  }
}

function ComposePrompt() {
  const user = useAuth((s) => s.user);
  const openComposer = useComposer((s) => s.setOpen);
  if (!user) return null;
  return (
    <div className="flex items-center gap-3 border-b px-4 py-3">
      <UserAvatar name={user.name} src={user.avatar?.url} size="md" />
      <button
        type="button"
        onClick={() => openComposer(true)}
        className="h-10 min-w-0 flex-1 truncate rounded-full px-1 text-left text-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40"
      >
        What's happening?
      </button>
      <Button size="sm" onClick={() => openComposer(true)}>Post</Button>
    </div>
  );
}

export default function HomePage() {
  usePageTitle('Home');
  const queryClient = useQueryClient();
  const [type, setType] = useState<FeedType>(readStoredFeed);
  const query = useFeed(type);

  const choose = (next: string) => {
    const value: FeedType = next === 'trending' ? 'trending' : 'following';
    setType(value);
    try { localStorage.setItem(STORAGE_KEY, value); } catch { /* private mode: the choice just isn't remembered */ }
  };

  return (
    <>
      <PageHeader
        title="Home"
        brandOnMobile
        actions={
          <Button variant="ghost" size="icon" aria-label="Refresh feed" disabled={query.isFetching} onClick={() => void queryClient.invalidateQueries({ queryKey: postKeys.feed(type) })}>
            <RefreshCw className={query.isFetching ? 'size-[18px] animate-spin' : 'size-[18px]'} />
          </Button>
        }
      />
      <Tabs value={type} onValueChange={choose} className="sticky top-14 z-10 bg-background/85 backdrop-blur-md max-lg:top-[calc(3.5rem+env(safe-area-inset-top))]">
        <TabsList aria-label="Feed" className="w-full">
          <TabsTrigger value="following" className="flex-1">Following</TabsTrigger>
          <TabsTrigger value="trending" className="flex-1">Trending</TabsTrigger>
        </TabsList>
      </Tabs>
      <ComposePrompt />

      <PostList
        key={type}
        query={query}
        empty={
          type === 'following' ? (
            <EmptyState
              icon={Users}
              title="Your feed is quiet"
              description="Posts from you and the people you follow show up here."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="ink" onClick={() => choose('trending')}>See what's trending</Button>
                  <Button asChild variant="outline"><Link to="/explore">Find people</Link></Button>
                </div>
              }
            />
          ) : (
            <EmptyState icon={Flame} title="Nothing trending yet" description="Popular posts from the last week appear here. Be the first to post." />
          )
        }
      />
    </>
  );
}
