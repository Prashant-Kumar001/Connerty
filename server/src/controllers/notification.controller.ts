import { Types } from 'mongoose';
import { Notification } from '../models';
import { asyncHandler } from '../utils/asyncHandler';
import { beforeCursor, createdAtMs, decodeCursor, slicePage } from '../utils/pagination';
import { noContent, ok } from '../utils/response';

export const listNotifications = asyncHandler(async (req, res) => {
  const me = req.user!;
  const { cursor, limit, unread } = req.query as unknown as { cursor?: string; limit: number; unread?: string };

  const rows = await Notification.find({
    recipient: me._id,
    ...(unread === 'true' ? { isRead: false } : {}),
    ...beforeCursor(decodeCursor(cursor)),
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('actor', 'name username avatar isVerified')
    .populate('post', 'content media status')
    .lean();

  const { items, nextCursor } = slicePage(rows, limit, createdAtMs);
  const notifications = items
    // Drop notifications whose actor or post has since been removed.
    .filter((n) => (n.type === 'system' || n.actor) && (!n.post || (n.post as { status?: string }).status === 'active'))
    .map((n) => {
      const actor = n.actor as unknown as { _id: Types.ObjectId; name: string; username: string; avatar?: { url: string }; isVerified: boolean } | null;
      const post = n.post as unknown as { _id: Types.ObjectId; content: string; media: unknown[] } | null;
      return {
        id: String(n._id),
        type: n.type,
        isRead: n.isRead,
        createdAt: n.createdAt,
        message: n.message ?? null,
        commentId: n.comment ? String(n.comment) : null,
        actor: actor
          ? { id: String(actor._id), name: actor.name, username: actor.username, avatarUrl: actor.avatar?.url ?? null, isVerified: actor.isVerified }
          : null,
        post: post ? { id: String(post._id), preview: post.content.slice(0, 120), hasMedia: post.media.length > 0 } : null,
      };
    });

  ok(res, { notifications }, { nextCursor });
});

export const unreadCount = asyncHandler(async (req, res) => {
  ok(res, { count: await Notification.countDocuments({ recipient: req.user!._id, isRead: false }) });
});

export const markRead = asyncHandler(async (req, res) => {
  const { ids, all } = req.body as { ids?: string[]; all?: boolean };
  await Notification.updateMany(
    { recipient: req.user!._id, isRead: false, ...(all ? {} : { _id: { $in: ids } }) },
    { $set: { isRead: true, readAt: new Date() } },
  );
  ok(res, { count: await Notification.countDocuments({ recipient: req.user!._id, isRead: false }) });
});

export const deleteNotification = asyncHandler(async (req, res) => {
  await Notification.deleteOne({ _id: req.params['id'], recipient: req.user!._id });
  noContent(res);
});
