import type { Request } from "express";
import { Types, type QueryFilter } from "mongoose";
import {
  Bookmark,
  Comment,
  Like,
  Notification,
  Post,
  User,
  type IPost,
} from "../models";
import { notify, unnotify } from "../services/notification.service";
import {
  hydratePosts,
  visiblePostsFilter,
  AUTHOR_FIELDS,
} from "../services/post.service";
import {
  canViewAuthor,
  getFollowingIds,
  isBlockedEitherWay,
  isFollowing,
} from "../services/relationship.service";
import { deleteMedia, isOwnedMedia } from "../services/upload.service";
import { badRequest, conflict, forbidden, notFound } from "../utils/AppError";
import { asyncHandler } from "../utils/asyncHandler";
import { audit } from "../utils/audit";
import {
  beforeCursor,
  createdAtMs,
  decodeCursor,
  encodeCursor,
  slicePage,
} from "../utils/pagination";
import { created, noContent, ok } from "../utils/response";
import { escapeRegex, extractMentions } from "../utils/text";
import type { CreatePostInput } from "../validators/post";

type PostWithAuthor = Omit<IPost, "author"> & {
  _id: Types.ObjectId;
  author: {
    _id: Types.ObjectId;
    isPrivate: boolean;
    status: string;
    name: string;
    username: string;
    isVerified: boolean;
  };
};

const paging = (req: Request) =>
  req.query as unknown as { cursor?: string; limit: number };

/** Resolves @usernames to ids of real, active users (max 20, never the author). */
async function resolveMentions(
  content: string,
  authorId: Types.ObjectId,
): Promise<Types.ObjectId[]> {
  const names = extractMentions(content);
  if (!names.length) return [];
  const users = await User.find({
    username: { $in: names },
    status: "active",
    _id: { $ne: authorId },
  })
    .select("_id")
    .lean();
  return users.map((u) => u._id);
}

/**
 * Loads a post only if the viewer is allowed to see it. Every "no" - missing,
 * removed, blocked, private, followers-only - is the same 404, so the API never
 * confirms that a hidden post exists.
 */
export async function loadVisiblePost(
  id: string,
  viewerId?: Types.ObjectId,
  allowStaffView = false,
) {
  const post = (await Post.findById(id).populate(
    "author",
    AUTHOR_FIELDS,
  )) as unknown as (PostWithAuthor & { save: () => Promise<unknown> }) | null;
  const author = post?.author;
  if (
    !post ||
    !author ||
    author.status !== "active" ||
    (post.status !== "active" && !allowStaffView)
  ) {
    throw notFound("Post not found");
  }

  const isAuthor = viewerId ? String(viewerId) === String(author._id) : false;
  if (!isAuthor) {
    if (post.visibility === "private") throw notFound("Post not found");
    if (!(await canViewAuthor(viewerId, author)))
      throw notFound("Post not found");
    if (
      post.visibility === "followers" &&
      !(viewerId && (await isFollowing(viewerId, author._id)))
    ) {
      throw notFound("Post not found");
    }
  }
  return post;
}

/** Removes a post and everything attached to it. Used by the author, and by admins for hard deletes. */
export async function purgePost(post: {
  _id: Types.ObjectId;
  author: Types.ObjectId | { _id: Types.ObjectId };
  media: IPost["media"];
  repostOf?: Types.ObjectId;
}) {
  const authorId = "_id" in post.author ? post.author._id : post.author;
  const commentIds = (
    await Comment.find({ post: post._id }).select("_id").lean()
  ).map((c) => c._id);

  await Promise.all([
    Post.deleteOne({ _id: post._id }),
    Comment.deleteMany({ post: post._id }),
    Like.deleteMany({
      $or: [
        { targetType: "post", target: post._id },
        { targetType: "comment", target: { $in: commentIds } },
      ],
    }),
    Bookmark.deleteMany({ post: post._id }),
    Notification.deleteMany({
      $or: [
        { post: post._id },
        ...(commentIds.length ? [{ comment: { $in: commentIds } }] : []),
      ],
    }),
    User.updateOne(
      { _id: authorId, postsCount: { $gt: 0 } },
      { $inc: { postsCount: -1 } },
    ),
    post.repostOf
      ? Post.updateOne(
          { _id: post.repostOf, repostsCount: { $gt: 0 } },
          { $inc: { repostsCount: -1 } },
        )
      : null,
  ]);
  await deleteMedia(
    post.media.map((m) => ({ publicId: m.publicId, type: m.type })),
  );
}

// ── Create / read / update / delete ─────────────────────────

export const createPost = asyncHandler(async (req, res) => {
  const me = req.user!;
  const input = req.body as CreatePostInput;

  // Media must have been uploaded by this very user (publicId lives under their own folder).
  if (input.media.some((m) => !isOwnedMedia(m, me.id as string))) {
    throw forbidden(
      "You can only attach media you uploaded",
      "MEDIA_NOT_OWNED",
    );
  }

  const mentions = await resolveMentions(input.content, me._id);
  const post = await Post.create({
    author: me._id,
    content: input.content,
    media: input.media,
    mentions,
    ...(input.visibility ? { visibility: input.visibility } : {}),
    ...(input.commentsDisabled !== undefined
      ? { commentsDisabled: input.commentsDisabled }
      : {}),
  });
  await User.updateOne({ _id: me._id }, { $inc: { postsCount: 1 } });

  if (post.visibility !== "private") {
    await Promise.all(
      mentions.map((m) =>
        notify({
          recipient: m,
          actor: me._id,
          type: "mention",
          post: post._id,
        }),
      ),
    );
  }

  await post.populate("author", AUTHOR_FIELDS);
  const [view] = await hydratePosts(
    [post.toObject() as unknown as PostWithAuthor],
    me._id,
  );
  created(res, { post: view });
});

export const getPost = asyncHandler(async (req, res) => {
  const post = await loadVisiblePost(req.params["id"] as string, req.user?._id);
  void Post.updateOne({ _id: post._id }, { $inc: { viewsCount: 1 } }).catch(
    () => undefined,
  );
  const [view] = await hydratePosts(
    [(post as unknown as { toObject: () => PostWithAuthor }).toObject()],
    req.user?._id,
  );
  ok(res, { post: view });
});

export const updatePost = asyncHandler(async (req, res) => {
  const me = req.user!;
  const post = await Post.findOne({
    _id: req.params["id"],
    author: me._id,
    status: "active",
  });
  if (!post) throw notFound("Post not found");

  const body = req.body as {
    content?: string;
    visibility?: IPost["visibility"];
    commentsDisabled?: boolean;
  };

  if (body.content !== undefined && body.content !== post.content) {
    if (post.repostOf && post.content === "")
      throw badRequest("A plain repost has no text to edit", "NOT_EDITABLE");
    if (body.content === "" && post.media.length === 0 && !post.repostOf)
      throw badRequest("A post cannot be empty", "EMPTY_POST");
    post.content = body.content;
    post.mentions = await resolveMentions(body.content, me._id);
    post.isEdited = true;
    post.editedAt = new Date();
  }
  if (body.visibility) post.visibility = body.visibility;
  if (body.commentsDisabled !== undefined)
    post.commentsDisabled = body.commentsDisabled;
  await post.save(); // re-runs hashtag extraction

  await post.populate("author", AUTHOR_FIELDS);
  const [view] = await hydratePosts(
    [post.toObject() as unknown as PostWithAuthor],
    me._id,
  );
  ok(res, { post: view });
});

export const deletePost = asyncHandler(async (req, res) => {
  const post = await Post.findOne({
    _id: req.params["id"],
    author: req.user!._id,
  });
  if (!post) throw notFound("Post not found");
  await purgePost(post);
  await audit(req, "post.deleted", { targetType: "post", target: post._id });
  noContent(res);
});

export const togglePin = asyncHandler(async (req, res) => {
  const me = req.user!;
  const post = await Post.findOne({
    _id: req.params["id"],
    author: me._id,
    status: "active",
    repostOf: { $exists: false },
  });
  if (!post) throw notFound("Post not found");
  const pin = !post.isPinned;
  if (pin)
    await Post.updateMany(
      { author: me._id, isPinned: true },
      { $set: { isPinned: false } },
    );
  await Post.updateOne({ _id: post._id }, { $set: { isPinned: pin } });
  ok(res, { isPinned: pin });
});

// ── Feeds ───────────────────────────────────────────────────

const combine = (...parts: QueryFilter<IPost>[]): QueryFilter<IPost> => ({
  $and: parts.filter((p) => Object.keys(p).length),
});

export const getFeed = asyncHandler(async (req, res) => {
  const viewer = req.user;
  const { cursor, limit } = paging(req);
  const type = (req.query["type"] as "following" | "trending") ?? "following";
  const visible = await visiblePostsFilter(viewer?._id);

  if (type === "following") {
    if (!viewer) throw forbidden("Sign in to see your feed", "AUTH_REQUIRED");
    const following = await getFollowingIds(viewer._id);
    const rows = (await Post.find(
      combine(
        visible,
        { author: { $in: [...following, viewer._id] } },
        beforeCursor(decodeCursor(cursor)),
      ),
    )
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .populate("author", AUTHOR_FIELDS)
      .lean()) as unknown as PostWithAuthor[];

    const { items, nextCursor } = slicePage(rows, limit, createdAtMs);
    return ok(
      res,
      { posts: await hydratePosts(items, viewer._id) },
      { nextCursor },
    );
  }

  // Discovery: public posts from the last 7 days ranked by the time-decayed engagement score.
  const decoded = decodeCursor(cursor);
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  const rows = (await Post.find(
    combine(
      visible,
      {
        visibility: "public",
        createdAt: { $gte: weekAgo },
        repostOf: { $exists: false },
      },
      beforeCursor(decoded, "trendingScore"),
    ),
  )
    .sort({ trendingScore: -1, _id: -1 })
    .limit(limit + 1)
    .populate("author", AUTHOR_FIELDS)
    .lean()) as unknown as PostWithAuthor[];

  const { items, nextCursor } = slicePage(rows, limit, (r) => r.trendingScore);
  ok(res, { posts: await hydratePosts(items, viewer?._id) }, { nextCursor });
});

/** Reels: public, single-video posts from everyone you may see, newest first. */
export const getReels = asyncHandler(async (req, res) => {
  const { cursor, limit } = paging(req);
  const visible = await visiblePostsFilter(req.user?._id);
  const rows = (await Post.find(
    combine(
      visible,
      { visibility: 'public', repostOf: { $exists: false }, 'media.0.type': 'video' },
      beforeCursor(decodeCursor(cursor)),
    ),
  )
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('author', AUTHOR_FIELDS)
    .lean()) as unknown as PostWithAuthor[];

  const { items, nextCursor } = slicePage(rows, limit, createdAtMs);
  ok(res, { posts: await hydratePosts(items, req.user?._id) }, { nextCursor });
});


export const getUserPosts = asyncHandler(async (req, res) => {
  const viewer = req.user;
  const owner = await User.findOne({
    username: req.params["username"],
    status: "active",
  });
  if (!owner) throw notFound("User not found");

  const { cursor, limit } = paging(req);
  const canView = await canViewAuthor(viewer?._id, owner);
  if (!canView)
    return ok(res, { posts: [], locked: true }, { nextCursor: null });

  const tab = req.query["tab"] === "media" ? "media" : "posts";
  const visible = await visiblePostsFilter(viewer?._id);
  const decoded = decodeCursor(cursor);

  const rows = (await Post.find(
    combine(
      visible,
      { author: owner._id },
      tab === "media" ? { "media.0": { $exists: true } } : {},
      beforeCursor(decoded),
    ),
  )
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate("author", AUTHOR_FIELDS)
    .lean()) as unknown as PostWithAuthor[];

  const { items, nextCursor } = slicePage(rows, limit, createdAtMs);
  let posts = await hydratePosts(items, viewer?._id);

  // The pinned post leads the first page of the "posts" tab.
  if (!cursor && tab === "posts") {
    const pinned = (await Post.findOne(
      combine(visible, { author: owner._id, isPinned: true }),
    )
      .populate("author", AUTHOR_FIELDS)
      .lean()) as unknown as PostWithAuthor | null;
    if (pinned) {
      const [pinnedView] = await hydratePosts([pinned], viewer?._id);
      if (pinnedView)
        posts = [pinnedView, ...posts.filter((p) => p.id !== pinnedView.id)];
    }
  }
  ok(res, { posts, locked: false }, { nextCursor });
});

export const getHashtagPosts = asyncHandler(async (req, res) => {
  const { cursor, limit } = paging(req);
  const visible = await visiblePostsFilter(req.user?._id);
  const rows = (await Post.find(
    combine(
      visible,
      { hashtags: req.params["tag"], visibility: "public" },
      beforeCursor(decodeCursor(cursor)),
    ),
  )
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate("author", AUTHOR_FIELDS)
    .lean()) as unknown as PostWithAuthor[];
  const { items, nextCursor } = slicePage(rows, limit, createdAtMs);
  ok(res, { posts: await hydratePosts(items, req.user?._id) }, { nextCursor });
});

export const searchPosts = asyncHandler(async (req, res) => {
  const { cursor, limit } = paging(req);
  const q = (req.query["q"] as string).trim();
  const visible = await visiblePostsFilter(req.user?._id);

  // "#tag" is an exact hashtag lookup; anything else is a full-text keyword search.
  const match: QueryFilter<IPost> = q.startsWith("#")
    ? {
        hashtags: q
          .slice(1)
          .toLowerCase()
          .replace(/[^\p{L}\p{N}_]/gu, ""),
      }
    : { $text: { $search: q.replace(/["\\]/g, " ") } };

  const rows = (await Post.find(
    combine(
      visible,
      { visibility: "public" },
      match,
      beforeCursor(decodeCursor(cursor)),
    ),
  )
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate("author", AUTHOR_FIELDS)
    .lean()) as unknown as PostWithAuthor[];
  const { items, nextCursor } = slicePage(rows, limit, createdAtMs);
  ok(res, { posts: await hydratePosts(items, req.user?._id) }, { nextCursor });
});

let hashtagCache: {
  at: number;
  tags: { tag: string; count: number }[];
} | null = null;

export const getTrendingHashtags = asyncHandler(async (_req, res) => {
  if (!hashtagCache || Date.now() - hashtagCache.at > 5 * 60 * 1000) {
    const tags = await Post.aggregate<{ tag: string; count: number }>([
      {
        $match: {
          status: "active",
          visibility: "public",
          createdAt: { $gte: new Date(Date.now() - 24 * 3600 * 1000) },
          "hashtags.0": { $exists: true },
        },
      },
      { $unwind: "$hashtags" },
      {
        $group: {
          _id: "$hashtags",
          count: { $sum: 1 },
          authors: { $addToSet: "$author" },
        },
      },
      {
        $project: {
          _id: 0,
          tag: "$_id",
          count: 1,
          people: { $size: "$authors" },
        },
      },
      { $match: { people: { $gte: 1 } } },
      { $sort: { count: -1, people: -1 } },
      { $limit: 10 },
    ]);
    hashtagCache = { at: Date.now(), tags };
  }
  ok(res, { hashtags: hashtagCache.tags });
});

/** Hashtag autocomplete for the search box. */
export const suggestHashtags = asyncHandler(async (req, res) => {
  const prefix = escapeRegex(
    ((req.query["q"] as string) ?? "").replace(/^#/, "").toLowerCase(),
  );
  if (!prefix) return ok(res, { hashtags: [] });
  const tags = await Post.aggregate<{ tag: string; count: number }>([
    {
      $match: {
        status: "active",
        visibility: "public",
        hashtags: { $regex: `^${prefix}` },
      },
    },
    { $unwind: "$hashtags" },
    { $match: { hashtags: { $regex: `^${prefix}` } } },
    { $group: { _id: "$hashtags", count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: 6 },
    { $project: { _id: 0, tag: "$_id", count: 1 } },
  ]);
  ok(res, { hashtags: tags });
});

// ── Likes, bookmarks, reposts ───────────────────────────────

export const likePost = asyncHandler(async (req, res) => {
  const me = req.user!;
  const post = await loadVisiblePost(req.params["id"] as string, me._id);
  try {
    await Like.create({ user: me._id, targetType: "post", target: post._id });
  } catch (err) {
    if ((err as { code?: number }).code === 11000)
      return ok(res, { liked: true, likesCount: post.likesCount });
    throw err;
  }
  const updated = await Post.findByIdAndUpdate(
    post._id,
    { $inc: { likesCount: 1 } },
    { returnDocument: "after" },
  ).select("likesCount");
  await notify({
    recipient: post.author._id,
    actor: me._id,
    type: "like",
    post: post._id,
  });
  ok(res, {
    liked: true,
    likesCount: updated?.likesCount ?? post.likesCount + 1,
  });
});

export const unlikePost = asyncHandler(async (req, res) => {
  const me = req.user!;
  const postId = req.params["id"] as string;
  const removed = await Like.deleteOne({
    user: me._id,
    targetType: "post",
    target: postId,
  });
  let likesCount: number | undefined;
  if (removed.deletedCount === 1) {
    const updated = await Post.findOneAndUpdate(
      { _id: postId, likesCount: { $gt: 0 } },
      { $inc: { likesCount: -1 } },
      { returnDocument: "after" },
    ).select("likesCount");
    likesCount = updated?.likesCount;
    const post = await Post.findById(postId).select("author").lean();
    if (post)
      await unnotify({
        recipient: post.author,
        actor: me._id,
        type: "like",
        post: postId,
      });
  }
  const count =
    likesCount ??
    (await Post.findById(postId).select("likesCount").lean())?.likesCount ??
    0;
  ok(res, { liked: false, likesCount: count });
});

export const bookmarkPost = asyncHandler(async (req, res) => {
  const me = req.user!;
  const post = await loadVisiblePost(req.params["id"] as string, me._id);
  try {
    await Bookmark.create({ user: me._id, post: post._id });
    await Post.updateOne({ _id: post._id }, { $inc: { bookmarksCount: 1 } });
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
  }
  ok(res, { bookmarked: true });
});

export const unbookmarkPost = asyncHandler(async (req, res) => {
  const removed = await Bookmark.deleteOne({
    user: req.user!._id,
    post: req.params["id"],
  });
  if (removed.deletedCount === 1) {
    await Post.updateOne(
      { _id: req.params["id"], bookmarksCount: { $gt: 0 } },
      { $inc: { bookmarksCount: -1 } },
    );
  }
  ok(res, { bookmarked: false });
});

export const getBookmarks = asyncHandler(async (req, res) => {
  const me = req.user!;
  const { cursor, limit } = paging(req);
  const rows = await Bookmark.find({
    user: me._id,
    ...beforeCursor(decodeCursor(cursor)),
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();
  const { items, nextCursor } = slicePage(rows, limit, createdAtMs);

  const visible = await visiblePostsFilter(me._id);
  const posts = (await Post.find(
    combine(visible, { _id: { $in: items.map((b) => b.post) } }),
  )
    .populate("author", AUTHOR_FIELDS)
    .lean()) as unknown as PostWithAuthor[];
  const byId = new Map(posts.map((p) => [String(p._id), p]));
  const ordered = items
    .map((b) => byId.get(String(b.post)))
    .filter((p): p is PostWithAuthor => Boolean(p));

  ok(res, { posts: await hydratePosts(ordered, me._id) }, { nextCursor });
});

export const repostPost = asyncHandler(async (req, res) => {
  const me = req.user!;
  const { content = "" } = req.body as { content?: string };

  let target = await loadVisiblePost(req.params["id"] as string, me._id);
  // Reposting a plain repost reposts the original instead (no chains of chains).
  if (target.repostOf && target.content === "")
    target = await loadVisiblePost(String(target.repostOf), me._id);

  if (target.visibility !== "public" || target.author.isPrivate) {
    throw forbidden("This post cannot be reposted", "NOT_REPOSTABLE");
  }
  if (await isBlockedEitherWay(me._id, target.author._id))
    throw notFound("Post not found");

  const mentions = content ? await resolveMentions(content, me._id) : [];
  let repost;
  try {
    repost = await Post.create({
      author: me._id,
      content,
      repostOf: target._id,
      mentions,
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000)
      throw conflict("You already reposted this", "ALREADY_REPOSTED");
    throw err;
  }
  await Promise.all([
    User.updateOne({ _id: me._id }, { $inc: { postsCount: 1 } }),
    Post.updateOne({ _id: target._id }, { $inc: { repostsCount: 1 } }),
  ]);
  await notify({
    recipient: target.author._id,
    actor: me._id,
    type: content ? "quote" : "repost",
    post: target._id,
  });

  await repost.populate("author", AUTHOR_FIELDS);
  const [view] = await hydratePosts(
    [repost.toObject() as unknown as PostWithAuthor],
    me._id,
  );
  created(res, { post: view, repostsCount: target.repostsCount + 1 });
});

export const unrepostPost = asyncHandler(async (req, res) => {
  const me = req.user!;
  const repost = await Post.findOne({
    author: me._id,
    repostOf: req.params["id"],
    content: "",
  });
  if (repost) await purgePost(repost);
  ok(res, { reposted: false });
});
