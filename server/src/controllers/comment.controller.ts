import type { Request } from 'express';
import { Types } from 'mongoose';
import { LIMITS } from '../constants';
import { Comment, Like, Notification, Post, User, type IComment } from '../models';
import { notify, unnotify } from '../services/notification.service';
import { getBlockedIds } from '../services/relationship.service';
import { badRequest, forbidden, notFound } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { audit } from '../utils/audit';
import { afterCursor, beforeCursor, createdAtMs, decodeCursor, slicePage } from '../utils/pagination';
import { created, noContent, ok } from '../utils/response';
import { extractMentions } from '../utils/text';
import { loadVisiblePost } from './post.controller';

const AUTHOR = 'name username avatar isVerified';

interface CommentRow extends Omit<IComment, 'author' | 'replyToUser'> {
  _id: Types.ObjectId;
  author: { _id: Types.ObjectId; name: string; username: string; avatar?: { url: string }; isVerified: boolean } | null;
  replyToUser?: { _id: Types.ObjectId; username: string } | null;
}

async function hydrateComments(rows: CommentRow[], viewerId?: Types.ObjectId) {
  const liked = new Set<string>();
  if (viewerId && rows.length) {
    const likes = await Like.find({ user: viewerId, targetType: 'comment', target: { $in: rows.map((r) => r._id) } })
      .select('target')
      .lean();
    for (const l of likes) liked.add(String(l.target));
  }
  return rows
    .filter((r) => r.author)
    .map((r) => ({
      id: String(r._id),
      postId: String(r.post),
      parentId: r.parent ? String(r.parent) : null,
      depth: r.depth,
      content: r.content,
      author: {
        id: String(r.author!._id),
        name: r.author!.name,
        username: r.author!.username,
        avatarUrl: r.author!.avatar?.url ?? null,
        isVerified: r.author!.isVerified,
      },
      replyTo: r.replyToUser ? { id: String(r.replyToUser._id), username: r.replyToUser.username } : null,
      likesCount: r.likesCount,
      repliesCount: r.repliesCount,
      isEdited: r.isEdited,
      createdAt: r.createdAt,
      viewer: {
        liked: liked.has(String(r._id)),
        isAuthor: viewerId ? String(r.author!._id) === String(viewerId) : false,
      },
    }));
}

const paging = (req: Request) => req.query as unknown as { cursor?: string; limit: number };

export const listComments = asyncHandler(async (req, res) => {
  const post = await loadVisiblePost(req.params['id'] as string, req.user?._id);
  const { cursor, limit } = paging(req);
  const blocked = await getBlockedIds(req.user?._id);

  const rows = (await Comment.find({
    post: post._id,
    parent: null,
    status: 'active',
    ...(blocked.length ? { author: { $nin: blocked } } : {}),
    ...beforeCursor(decodeCursor(cursor)),
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('author', AUTHOR)
    .populate('replyToUser', 'username')
    .lean()) as unknown as CommentRow[];

  const { items, nextCursor } = slicePage(rows, limit, createdAtMs);
  ok(res, { comments: await hydrateComments(items, req.user?._id) }, { nextCursor });
});

export const listReplies = asyncHandler(async (req, res) => {
  const parent = await Comment.findOne({ _id: req.params['id'], status: 'active' }).select('post').lean();
  if (!parent) throw notFound('Comment not found');
  await loadVisiblePost(String(parent.post), req.user?._id);

  const { cursor, limit } = paging(req);
  const blocked = await getBlockedIds(req.user?._id);
  const rows = (await Comment.find({
    parent: parent._id,
    status: 'active',
    ...(blocked.length ? { author: { $nin: blocked } } : {}),
    ...afterCursor(decodeCursor(cursor)),
  })
    .sort({ createdAt: 1, _id: 1 })
    .limit(limit + 1)
    .populate('author', AUTHOR)
    .populate('replyToUser', 'username')
    .lean()) as unknown as CommentRow[];

  const { items, nextCursor } = slicePage(rows, limit, createdAtMs);
  ok(res, { comments: await hydrateComments(items, req.user?._id) }, { nextCursor });
});

export const createComment = asyncHandler(async (req, res) => {
  const me = req.user!;
  const { content, parentId } = req.body as { content: string; parentId?: string };
  const post = await loadVisiblePost(req.params['id'] as string, me._id);
  if (post.commentsDisabled && String(post.author._id) !== String(me._id)) {
    throw forbidden('Comments are turned off for this post', 'COMMENTS_DISABLED');
  }

  let parentId_: Types.ObjectId | null = null;
  let depth = 0;
  let replyToUser: Types.ObjectId | undefined;
  let notifyParentAuthor: Types.ObjectId | undefined;

  if (parentId) {
    const parent = await Comment.findOne({ _id: parentId, post: post._id, status: 'active' });
    if (!parent) throw notFound('The comment you are replying to no longer exists');
    replyToUser = parent.author;
    notifyParentAuthor = parent.author;

    if (parent.depth >= LIMITS.MAX_COMMENT_DEPTH - 1) {
      // Too deep to nest further: attach next to the parent, still addressed to its author.
      parentId_ = parent.parent ?? parent._id;
      depth = parent.depth;
    } else {
      parentId_ = parent._id;
      depth = parent.depth + 1;
    }
  }

  const names = extractMentions(content);
  const mentioned = names.length
    ? await User.find({ username: { $in: names }, status: 'active', _id: { $ne: me._id } }).select('_id').lean()
    : [];

  const comment = await Comment.create({
    post: post._id,
    author: me._id,
    content,
    parent: parentId_,
    depth,
    ...(replyToUser ? { replyToUser } : {}),
    mentions: mentioned.map((m) => m._id),
  });

  await Promise.all([
    Post.updateOne({ _id: post._id }, { $inc: { commentsCount: 1 } }),
    parentId_ ? Comment.updateOne({ _id: parentId_ }, { $inc: { repliesCount: 1 } }) : null,
  ]);

  // One notification per person: a reply notifies the parent's author, not also the post's author.
  const notified = new Set<string>();
  const send = async (recipient: Types.ObjectId, type: 'comment' | 'reply' | 'mention') => {
    if (notified.has(String(recipient))) return;
    notified.add(String(recipient));
    await notify({ recipient, actor: me._id, type, post: post._id, comment: comment._id });
  };
  if (notifyParentAuthor) await send(notifyParentAuthor, 'reply');
  await send(post.author._id, 'comment');
  for (const m of mentioned) await send(m._id, 'mention');

  await comment.populate([
    { path: 'author', select: AUTHOR },
    { path: 'replyToUser', select: 'username' },
  ]);
  const [view] = await hydrateComments([comment.toObject() as unknown as CommentRow], me._id);
  created(res, { comment: view });
});

export const updateComment = asyncHandler(async (req, res) => {
  const me = req.user!;
  const comment = await Comment.findOne({ _id: req.params['id'], author: me._id, status: 'active' });
  if (!comment) throw notFound('Comment not found');
  const { content } = req.body as { content: string };
  if (content === comment.content) throw badRequest('Nothing changed', 'NO_CHANGE');

  comment.content = content;
  comment.isEdited = true;
  comment.editedAt = new Date();
  await comment.save();
  await comment.populate([
    { path: 'author', select: AUTHOR },
    { path: 'replyToUser', select: 'username' },
  ]);
  const [view] = await hydrateComments([comment.toObject() as unknown as CommentRow], me._id);
  ok(res, { comment: view });
});

/** Deletes a comment together with all of its replies, and fixes every counter. */
export async function purgeComment(commentId: Types.ObjectId): Promise<number> {
  const root = await Comment.findById(commentId).select('post parent').lean();
  if (!root) return 0;

  const ids: Types.ObjectId[] = [root._id];
  let frontier: Types.ObjectId[] = [root._id];
  while (frontier.length && ids.length < 2000) {
    const children = await Comment.find({ parent: { $in: frontier } }).select('_id').lean();
    frontier = children.map((c) => c._id);
    ids.push(...frontier);
  }

  await Promise.all([
    Comment.deleteMany({ _id: { $in: ids } }),
    Like.deleteMany({ targetType: 'comment', target: { $in: ids } }),
    Notification.deleteMany({ comment: { $in: ids } }),
    Post.updateOne(
      { _id: root.post },
      [{ $set: { commentsCount: { $max: [0, { $subtract: ['$commentsCount', ids.length] }] } } }],
      { updatePipeline: true },
    ),
    root.parent ? Comment.updateOne({ _id: root.parent, repliesCount: { $gt: 0 } }, { $inc: { repliesCount: -1 } }) : null,
  ]);
  return ids.length;
}

export const deleteComment = asyncHandler(async (req, res) => {
  const me = req.user!;
  const comment = await Comment.findById(req.params['id']).select('author post').lean();
  if (!comment) throw notFound('Comment not found');

  const post = await Post.findById(comment.post).select('author').lean();
  const isOwner = String(comment.author) === String(me._id);
  const isPostAuthor = post ? String(post.author) === String(me._id) : false; // authors may clear their own threads
  if (!isOwner && !isPostAuthor) throw forbidden('You cannot delete this comment');

  const removed = await purgeComment(comment._id);
  await audit(req, 'comment.deleted', { targetType: 'comment', target: comment._id, metadata: { removed, byPostAuthor: !isOwner } });
  noContent(res);
});

export const likeComment = asyncHandler(async (req, res) => {
  const me = req.user!;
  const comment = await Comment.findOne({ _id: req.params['id'], status: 'active' });
  if (!comment) throw notFound('Comment not found');
  await loadVisiblePost(String(comment.post), me._id);

  try {
    await Like.create({ user: me._id, targetType: 'comment', target: comment._id });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return ok(res, { liked: true, likesCount: comment.likesCount });
    throw err;
  }
  const updated = await Comment.findByIdAndUpdate(comment._id, { $inc: { likesCount: 1 } }, { returnDocument: 'after' }).select('likesCount');
  await notify({ recipient: comment.author, actor: me._id, type: 'like', post: comment.post, comment: comment._id });
  ok(res, { liked: true, likesCount: updated?.likesCount ?? comment.likesCount + 1 });
});

export const unlikeComment = asyncHandler(async (req, res) => {
  const me = req.user!;
  const id = req.params['id'] as string;
  const removed = await Like.deleteOne({ user: me._id, targetType: 'comment', target: id });
  if (removed.deletedCount === 1) {
    await Comment.updateOne({ _id: id, likesCount: { $gt: 0 } }, { $inc: { likesCount: -1 } });
    const c = await Comment.findById(id).select('author post').lean();
    if (c) await unnotify({ recipient: c.author, actor: me._id, type: 'like', comment: id });
  }
  const count = (await Comment.findById(id).select('likesCount').lean())?.likesCount ?? 0;
  ok(res, { liked: false, likesCount: count });
});
