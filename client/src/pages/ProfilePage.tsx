import { Ban, Lock, UserX } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PostList } from '@/features/posts/PostList';
import { useUserPosts } from '@/features/posts/queries';
import { ProfileHeader } from '@/features/profile/ProfileHeader';
import { useBlockMutation, useProfile } from '@/features/profile/queries';
import { usePageTitle } from '@/hooks/usePageTitle';
import { getErrorMessage } from '@/lib/api';
import type { ProfileResponse } from '@/lib/types';
import { useComposer } from '@/stores/composer';

function ProfileSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading profile">
      <Skeleton className="h-32 rounded-none sm:h-44" />
      <div className="px-4 pb-4">
        <Skeleton className="-mt-12 size-24 rounded-full border-4 border-background sm:-mt-14 sm:size-28" />
        <Skeleton className="mt-3 h-6 w-48" />
        <Skeleton className="mt-2 h-4 w-28" />
        <Skeleton className="mt-4 h-4 w-full max-w-sm" />
      </div>
    </div>
  );
}

function Timeline({ profile }: { profile: ProfileResponse }) {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'media' ? 'media' : 'posts';
  const { user, relation } = profile;
  const openComposer = useComposer((s) => s.setOpen);
  const query = useUserPosts(user.username, tab, profile.canViewPosts);

  if (!profile.canViewPosts) {
    return <EmptyState icon={Lock} title="These posts are private" description={`Follow @${user.username} to see their posts. They'll need to approve your request.`} />;
  }

  return (
    <>
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'media' ? { tab: 'media' } : {}, { replace: true })}>
        <TabsList aria-label="Profile sections">
          <TabsTrigger value="posts">Posts</TabsTrigger>
          <TabsTrigger value="media">Media</TabsTrigger>
        </TabsList>
      </Tabs>
      <PostList
        key={tab}
        query={query}
        empty={
          relation.isMe ? (
            <EmptyState icon={Lock} title={tab === 'media' ? 'No photos or videos yet' : "You haven't posted yet"} description="Share a thought with your followers." action={<Button variant="ink" onClick={() => openComposer(true)}>Write a post</Button>} />
          ) : (
            <EmptyState icon={Lock} title={tab === 'media' ? 'No photos or videos' : 'No posts yet'} description={`@${user.username} hasn't shared anything${tab === 'media' ? ' with media' : ''} yet.`} />
          )
        }
      />
    </>
  );
}

export default function ProfilePage() {
  const { username = '' } = useParams();
  const { data: profile, isPending, isError, error } = useProfile(username);
  const unblock = useBlockMutation(username);
  usePageTitle(profile ? `${profile.user.name} (@${profile.user.username})` : `@${username}`);

  const notFound = isError && (error as { status?: number }).status === 404;

  return (
    <>
      <PageHeader title={profile?.user.name ?? (notFound ? 'Profile' : 'Loading…')} subtitle={profile ? `${profile.user.postsCount} ${profile.user.postsCount === 1 ? 'post' : 'posts'}` : undefined} back />
      {isPending && <ProfileSkeleton />}
      {notFound && (
        <EmptyState icon={UserX} title="This account doesn't exist" description={`Nobody goes by @${username}. Check the spelling, or search for someone else.`} action={<Button asChild variant="ink"><Link to="/explore">Search people</Link></Button>} />
      )}
      {isError && !notFound && <EmptyState icon={UserX} title="Couldn't load this profile" description={getErrorMessage(error)} />}
      {profile && (
        <>
          <ProfileHeader profile={profile} />
          {profile.relation.isBlocked ? (
            <EmptyState
              icon={Ban}
              title={`You blocked @${profile.user.username}`}
              description="You can't see each other's posts. Unblock to see their posts again."
              action={<Button variant="outline" disabled={unblock.isPending} onClick={() => unblock.mutate({ id: profile.user.id, block: false })}>Unblock</Button>}
            />
          ) : (
            <Timeline profile={profile} />
          )}
        </>
      )}
    </>
  );
}
