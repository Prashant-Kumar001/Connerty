import { Types, type QueryFilter } from 'mongoose';
import { Bookmark, Follow, Like, Post, User, type IPost } from '../models';
import { getBlockedIds, getFollowingIds } from './relationship.service';

type IdLike = Types.ObjectId | string;

export const AUTHOR_FIELDS = 'name username avatar isVerified isPrivate role status';

interface AuthorLean {
  _id: Types.ObjectId;
  name: string;
  username: string;
  avatar?: { url: string; publicId: string };
  isVerified: boolean;
  isPrivate: boolean;
}

export interface PostView {
  id: string;
  author: { id: string; name: string; username: string; avatarUrl?: string; isVerified: boolean };
  content: string;
  media: IPost['media'];
  hashtags: string[];
  visibility: IPost['visibility'];
  repostOf: PostView | null;
  likesCount: number;
  commentsCount: number;
  repostsCount: number;
  bookmarksCount: number;
  viewsCount: number;
  isEdited: boolean;
  isPinned: boolean;
  commentsDisabled: boolean;
  createdAt: Date;
  viewer: { liked: boolean; bookmarked: boolean; reposted: boolean; isAuthor: boolean };
}

type PostLean = Omit<IPost, 'author'> & { _id: Types.ObjectId; author: AuthorLean | Types.ObjectId };

const toAuthor = (a: AuthorLean) => ({
  id: String(a._id),
  name: a.name,
  username: a.username,
  ...(a.avatar?.url ? { avatarUrl: a.avatar.url } : {}),
  isVerified: a.isVerified,
});

/**
 * Turns raw post rows into the shape the client renders, resolving the viewer's
 * like / bookmark / repost state with three batched queries (never one per post).
 */
export async function hydratePosts(posts: PostLean[], viewerId?: IdLike): Promise<PostView[]> {
  if (posts.length === 0) return [];

  // Embedded originals of reposts / quotes
  const originalIds = posts.map((p) => p.repostOf).filter((id): id is Types.ObjectId => Boolean(id));
  const originals = originalIds.length
    ? ((await Post.find({ _id: { $in: originalIds }, status: 'active' })
        .populate('author', AUTHOR_FIELDS)
        .lean()) as unknown as PostLean[])
    : [];
  const originalById = new Map(originals.map((o) => [String(o._id), o]));

  const allIds = [...posts.map((p) => p._id), ...originals.map((o) => o._id)];

  let liked = new Set<string>();
  let bookmarked = new Set<string>();
  let reposted = new Set<string>();
  if (viewerId) {
    const [likes, marks, reposts] = await Promise.all([
      Like.find({ user: viewerId, targetType: 'post', target: { $in: allIds } }).select('target').lean(),
      Bookmark.find({ user: viewerId, post: { $in: allIds } }).select('post').lean(),
      Post.find({ author: viewerId, repostOf: { $in: allIds }, content: '' }).select('repostOf').lean(),
    ]);
    liked = new Set(likes.map((l) => String(l.target)));
    bookmarked = new Set(marks.map((b) => String(b.post)));
    reposted = new Set(reposts.map((r) => String(r.repostOf)));
  }

  const view = (p: PostLean, embedOriginal: boolean): PostView => {
    const author = p.author as AuthorLean;
    const id = String(p._id);
    const original = p.repostOf ? originalById.get(String(p.repostOf)) : undefined;
    return {
      id,
      author: toAuthor(author),
      content: p.content,
      media: p.media,
      hashtags: p.hashtags,
      visibility: p.visibility,
      repostOf: embedOriginal && original ? view(original, false) : null,
      likesCount: p.likesCount,
      commentsCount: p.commentsCount,
      repostsCount: p.repostsCount,
      bookmarksCount: p.bookmarksCount,
      viewsCount: p.viewsCount,
      isEdited: p.isEdited,
      isPinned: p.isPinned,
      commentsDisabled: p.commentsDisabled,
      createdAt: p.createdAt,
      viewer: {
        liked: liked.has(id),
        bookmarked: bookmarked.has(id),
        reposted: reposted.has(id),
        isAuthor: viewerId ? String(author._id) === String(viewerId) : false,
      },
    };
  };

  return posts.map((p) => view(p, true));
}

/**
 * Query fragment restricting results to posts this viewer is allowed to see:
 * active, not from blocked users, and respecting visibility + private accounts.
 */
export async function visiblePostsFilter(viewerId?: IdLike): Promise<QueryFilter<IPost>> {
  const blocked = await getBlockedIds(viewerId);

  // Authors whose posts are off-limits because their account is private and the viewer doesn't follow them
  const privateAuthors = await User.find({ isPrivate: true, status: 'active' }).select('_id').lean();
  let hiddenAuthors = privateAuthors.map((u) => u._id);
  if (viewerId && hiddenAuthors.length) {
    const followed = await Follow.find({
      follower: viewerId,
      status: 'accepted',
      following: { $in: hiddenAuthors },
    })
      .select('following')
      .lean();
    const allowed = new Set([...followed.map((f) => String(f.following)), String(viewerId)]);
    hiddenAuthors = hiddenAuthors.filter((id) => !allowed.has(String(id)));
  }

  // Content of banned, suspended and deactivated accounts is not shown to anyone.
  const inactive = await User.find({ status: { $ne: 'active' } }).select('_id').lean();

  const excluded = [...blocked, ...hiddenAuthors, ...inactive.map((u) => u._id)];
  const viewer = viewerId ? new Types.ObjectId(String(viewerId)) : null;

  const visibilityClauses: QueryFilter<IPost>[] = [{ visibility: 'public' }];
  if (viewer) {
    const following = await getFollowingIds(viewer);
    visibilityClauses.push({ author: viewer }); // my own posts, any visibility
    if (following.length) visibilityClauses.push({ visibility: 'followers', author: { $in: following } });
  }

  return {
    status: 'active',
    ...(excluded.length ? { author: { $nin: excluded } } : {}),
    $or: visibilityClauses,
  };
}
