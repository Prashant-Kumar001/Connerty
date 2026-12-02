import { Bookmark } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { PostList } from '@/features/posts/PostList';
import { useBookmarkedPosts } from '@/features/posts/queries';
import { usePageTitle } from '@/hooks/usePageTitle';

export default function BookmarksPage() {
  usePageTitle('Bookmarks');
  const query = useBookmarkedPosts();
  return (
    <>
      <PageHeader title="Bookmarks" subtitle="Only you can see these" />
      <PostList
        query={query}
        // Un-bookmarking a post here removes it from the list straight away.
        filter={(post) => post.viewer.bookmarked}
        empty={<EmptyState icon={Bookmark} title="Nothing saved yet" description="Tap the bookmark on any post to keep it here for later." />}
      />
    </>
  );
}
