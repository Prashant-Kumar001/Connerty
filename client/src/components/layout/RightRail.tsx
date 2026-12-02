import { Link } from 'react-router-dom';
import { FollowButton } from '@/components/common/FollowButton';
import { SearchBox } from '@/components/common/SearchBox';
import { UserRow } from '@/components/common/UserRow';
import { Skeleton } from '@/components/ui/skeleton';
import { useSuggestions, useTrendingHashtags } from '@/features/social/queries';
import { formatCount } from '@/lib/utils';

function RailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-muted/60 pt-3 pb-2">
      <h2 className="px-4 pb-2 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function WhoToFollow() {
  const { data, isPending, isError, refetch } = useSuggestions(5);

  return (
    <RailSection title="Who to follow">
      {isPending && (
        <div className="grid gap-4 px-4 py-2" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="size-10 rounded-full" />
              <div className="grid flex-1 gap-1.5"><Skeleton className="h-3.5 w-28" /><Skeleton className="h-3 w-20" /></div>
              <Skeleton className="h-8 w-[88px] rounded-full" />
            </div>
          ))}
        </div>
      )}
      {isError && (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          Couldn't load suggestions.{' '}
          <button onClick={() => void refetch()} className="font-medium text-link underline-offset-4 hover:underline">Try again</button>
        </p>
      )}
      {data && data.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No suggestions right now. As more people join, you'll see them here.</p>}
      {data?.map((user) => (
        <div key={user.id} className="px-4 py-2.5 transition-colors hover:bg-accent/60">
          <UserRow
            user={user}
            note={user.mutualCount ? `${user.mutualCount} mutual ${user.mutualCount === 1 ? 'follower' : 'followers'}` : undefined}
            action={<FollowButton user={user} />}
          />
        </div>
      ))}
    </RailSection>
  );
}

function Trending() {
  const { data, isPending } = useTrendingHashtags();
  if (!isPending && (!data || data.length === 0)) return null; // nothing trending yet: hide the section rather than show an empty box

  return (
    <RailSection title="Trending">
      {isPending ? (
        <div className="grid gap-4 px-4 py-2" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => <div key={i} className="grid gap-1.5"><Skeleton className="h-4 w-24" /><Skeleton className="h-3 w-16" /></div>)}
        </div>
      ) : (
        data?.slice(0, 5).map((t) => (
          <Link key={t.tag} to={`/explore?tag=${encodeURIComponent(t.tag)}`} className="block px-4 py-2.5 transition-colors hover:bg-accent/60">
            <span className="block font-semibold">#{t.tag}</span>
            <span className="tnum text-[13px] text-muted-foreground">{formatCount(t.count)} {t.count === 1 ? 'post' : 'posts'} today</span>
          </Link>
        ))
      )}
    </RailSection>
  );
}

/** Desktop right column: search, people to follow, trending hashtags. Hidden below lg. */
export function RightRail() {
  return (
    <aside aria-label="Search and suggestions" className="sticky top-0 hidden h-dvh w-[300px] shrink-0 overflow-y-auto px-4 py-3 scrollbar-thin lg:block xl:w-[350px] xl:px-5">
      <div className="sticky top-0 z-30 -mx-1 bg-background px-1 pb-3">
        <SearchBox />
      </div>
      <div className="grid gap-4">
        <WhoToFollow />
        <Trending />
      </div>
      <footer className="px-2 pt-5 pb-8 text-[13px] leading-relaxed text-muted-foreground">
        <p>Connectly &copy; {new Date().getFullYear()}</p>
      </footer>
    </aside>
  );
}
