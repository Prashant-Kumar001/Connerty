import type { Request } from 'express';
import { Types, type QueryFilter } from 'mongoose';
import {
  AuditLog,
  Comment,
  Message,
  Post,
  Report,
  User,
  type IAuditLog,
  type IPost,
  type IReport,
  type IUser,
  type UserDocument,
} from '../models';
import { notify } from '../services/notification.service';
import { revokeAllForUser } from '../services/session.service';
import { sendSecurityAlertEmail } from '../services/email.service';
import { badRequest, conflict, forbidden, notFound } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { audit } from '../utils/audit';
import { pageMeta } from '../utils/pagination';
import { noContent, ok } from '../utils/response';
import { escapeRegex } from '../utils/text';
import { purgePost } from './post.controller';
import { purgeComment } from './comment.controller';

type Paged = { page: number; limit: number };
const paged = (req: Request) => req.query as unknown as Paged;
const skipOf = ({ page, limit }: Paged) => (page - 1) * limit;

/**
 * Who may act on whom. Nobody can act on themselves or on an admin; moderators
 * can only act on regular users; admins can act on users and moderators.
 */
function assertCanModerate(actor: UserDocument, target: Pick<IUser, 'role'> & { _id: Types.ObjectId }): void {
  if (String(actor._id) === String(target._id)) throw forbidden('You cannot do that to your own account', 'SELF_ACTION');
  if (target.role === 'admin') throw forbidden('Administrator accounts cannot be moderated', 'PROTECTED_ACCOUNT');
  if (actor.role === 'moderator' && target.role !== 'user') {
    throw forbidden('Moderators can only moderate regular users', 'INSUFFICIENT_ROLE');
  }
}

async function loadUser(id: string): Promise<UserDocument> {
  const user = await User.findById(id);
  if (!user) throw notFound('User not found');
  return user;
}

// ── Dashboard ───────────────────────────────────────────────

const dayAgo = () => new Date(Date.now() - 24 * 3600 * 1000);
const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 3600 * 1000);

async function dailySeries(model: typeof User | typeof Post, days: number) {
  const since = daysAgo(days - 1);
  since.setUTCHours(0, 0, 0, 0);
  const rows = await (model as typeof User).aggregate<{ _id: string; count: number }>([
    { $match: { createdAt: { $gte: since } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } }, count: { $sum: 1 } } },
  ]);
  const byDay = new Map(rows.map((r) => [r._id, r.count]));
  // Fill gaps so charts always get one point per day.
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(since.getTime() + i * 24 * 3600 * 1000).toISOString().slice(0, 10);
    return { date: d, count: byDay.get(d) ?? 0 };
  });
}

export const getStats = asyncHandler(async (_req, res) => {
  const [
    totalUsers, newUsers24h, newUsers7d, activeNow24h, suspended, banned, unverified,
    totalPosts, posts24h, hiddenPosts, totalComments, totalMessages,
    openReports, reviewingReports, signups, postsPerDay, topReported,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ createdAt: { $gte: dayAgo() } }),
    User.countDocuments({ createdAt: { $gte: daysAgo(7) } }),
    User.countDocuments({ lastSeenAt: { $gte: dayAgo() } }),
    User.countDocuments({ status: 'suspended' }),
    User.countDocuments({ status: 'banned' }),
    User.countDocuments({ emailVerified: false }),
    Post.countDocuments({ status: 'active' }),
    Post.countDocuments({ createdAt: { $gte: dayAgo() } }),
    Post.countDocuments({ status: { $ne: 'active' } }),
    Comment.countDocuments({ status: 'active' }),
    Message.estimatedDocumentCount(),
    Report.countDocuments({ status: 'open' }),
    Report.countDocuments({ status: 'reviewing' }),
    dailySeries(User, 14),
    dailySeries(Post, 14),
    Report.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { status: { $in: ['open', 'reviewing'] }, targetUser: { $exists: true } } },
      { $group: { _id: '$targetUser', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 5 },
    ]),
  ]);

  const offenders = await User.find({ _id: { $in: topReported.map((t) => t._id) } })
    .select('name username avatar status')
    .lean();
  const countById = new Map(topReported.map((t) => [String(t._id), t.count]));

  ok(res, {
    users: { total: totalUsers, new24h: newUsers24h, new7d: newUsers7d, active24h: activeNow24h, suspended, banned, unverified },
    content: { posts: totalPosts, posts24h, hiddenPosts, comments: totalComments, messages: totalMessages },
    moderation: { openReports, reviewingReports },
    charts: { signups, posts: postsPerDay },
    mostReported: offenders
      .map((u) => ({
        id: String(u._id), name: u.name, username: u.username, avatarUrl: u.avatar?.url ?? null,
        status: u.status, openReports: countById.get(String(u._id)) ?? 0,
      }))
      .sort((a, b) => b.openReports - a.openReports),
  });
});

// ── Users ───────────────────────────────────────────────────

const adminUserView = (u: IUser & { _id: Types.ObjectId }) => ({
  id: String(u._id),
  name: u.name,
  username: u.username,
  email: u.email,
  avatarUrl: u.avatar?.url ?? null,
  role: u.role,
  status: u.status,
  suspension: u.suspension ?? null,
  isVerified: u.isVerified,
  emailVerified: u.emailVerified,
  twoFactorEnabled: u.twoFactor?.enabled ?? false,
  followersCount: u.followersCount,
  followingCount: u.followingCount,
  postsCount: u.postsCount,
  lastLoginAt: u.lastLoginAt ?? null,
  lastSeenAt: u.lastSeenAt ?? null,
  createdAt: u.createdAt,
});

export const listUsers = asyncHandler(async (req, res) => {
  const p = paged(req);
  const { search, role, status } = req.query as { search?: string; role?: string; status?: string };

  const filter: QueryFilter<IUser> = {
    ...(role ? { role: role as IUser['role'] } : {}),
    ...(status ? { status: status as IUser['status'] } : {}),
    ...(search
      ? {
          $or: [
            { username: { $regex: escapeRegex(search), $options: 'i' } },
            { name: { $regex: escapeRegex(search), $options: 'i' } },
            { email: { $regex: escapeRegex(search), $options: 'i' } },
          ],
        }
      : {}),
  };

  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skipOf(p)).limit(p.limit).lean(),
    User.countDocuments(filter),
  ]);
  ok(res, { users: users.map(adminUserView) }, pageMeta(total, p.page, p.limit));
});

export const getUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params['id']).lean();
  if (!user) throw notFound('User not found');
  const [reportsAgainst, recentActivity] = await Promise.all([
    Report.countDocuments({ targetUser: user._id }),
    AuditLog.find({ $or: [{ actor: user._id }, { target: user._id }] }).sort({ createdAt: -1 }).limit(15).lean(),
  ]);
  ok(res, {
    user: adminUserView(user),
    reportsAgainst,
    recentActivity: recentActivity.map((a) => ({ id: String(a._id), action: a.action, ip: a.ip ?? null, createdAt: a.createdAt, metadata: a.metadata ?? null })),
  });
});

/** Admin only: change role / verified badge. */
export const updateUser = asyncHandler(async (req, res) => {
  const actor = req.user!;
  const user = await loadUser(req.params['id'] as string);
  const { role, isVerified } = req.body as { role?: IUser['role']; isVerified?: boolean };

  if (role !== undefined && role !== user.role) {
    if (String(user._id) === String(actor._id)) throw forbidden('You cannot change your own role', 'SELF_ACTION');
    if (user.role === 'admin' && (await User.countDocuments({ role: 'admin' })) <= 1) {
      throw conflict('There must always be at least one administrator', 'LAST_ADMIN');
    }
    const before = user.role;
    user.role = role;
    await audit(req, 'admin.role_changed', { targetType: 'user', target: user._id, metadata: { from: before, to: role } });
    // Their open sessions keep working (role is re-read from the DB on every request).
  }
  if (isVerified !== undefined && isVerified !== user.isVerified) {
    user.isVerified = isVerified;
    await audit(req, 'admin.verified_badge', { targetType: 'user', target: user._id, metadata: { isVerified } });
  }
  await user.save();
  ok(res, { user: adminUserView(user.toObject()) });
});

async function suspendUser(req: Request, user: UserDocument, reason: string, days?: number) {
  user.status = 'suspended';
  user.set('suspension', {
    reason,
    by: req.user!._id,
    ...(days ? { until: new Date(Date.now() + days * 24 * 3600 * 1000) } : {}),
  });
  await user.save();
  await revokeAllForUser(user._id, 'admin');
  await audit(req, 'admin.user_suspended', { targetType: 'user', target: user._id, metadata: { reason, days: days ?? null } });
  void sendSecurityAlertEmail(user, `Your account has been suspended${days ? ` for ${days} day${days === 1 ? '' : 's'}` : ''}. Reason: ${reason}`);
}

async function banUser(req: Request, user: UserDocument, reason: string) {
  user.status = 'banned';
  user.set('suspension', { reason, by: req.user!._id });
  await user.save();
  await revokeAllForUser(user._id, 'admin');
  await audit(req, 'admin.user_banned', { targetType: 'user', target: user._id, metadata: { reason } });
}

export const suspend = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params['id'] as string);
  assertCanModerate(req.user!, user);
  const { reason, days } = req.body as { reason: string; days?: number };
  await suspendUser(req, user, reason, days);
  ok(res, { user: adminUserView(user.toObject()) });
});

export const ban = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params['id'] as string);
  assertCanModerate(req.user!, user);
  await banUser(req, user, (req.body as { reason: string }).reason);
  ok(res, { user: adminUserView(user.toObject()) });
});

export const restore = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params['id'] as string);
  assertCanModerate(req.user!, user);
  if (user.status === 'active') throw badRequest('This account is already active', 'ALREADY_ACTIVE');
  user.status = 'active';
  user.set('suspension', undefined);
  await user.save();
  await audit(req, 'admin.user_restored', { targetType: 'user', target: user._id, metadata: { note: (req.body as { note?: string }).note ?? null } });
  ok(res, { user: adminUserView(user.toObject()) });
});

export const forceLogout = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params['id'] as string);
  assertCanModerate(req.user!, user);
  await revokeAllForUser(user._id, 'admin');
  await audit(req, 'admin.force_logout', { targetType: 'user', target: user._id });
  noContent(res);
});

/** Admin only: for users who lost their authenticator and recovery codes (verify identity first!). */
export const resetTwoFactor = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params['id'] as string);
  if (String(user._id) === String(req.user!._id)) throw forbidden('Use your security settings instead', 'SELF_ACTION');
  await User.updateOne(
    { _id: user._id },
    { $set: { 'twoFactor.enabled': false, 'twoFactor.recoveryCodeHashes': [] }, $unset: { 'twoFactor.secretEncrypted': 1 } },
  );
  await revokeAllForUser(user._id, 'admin');
  await audit(req, 'admin.2fa_reset', { targetType: 'user', target: user._id });
  void sendSecurityAlertEmail(user, 'Two-factor authentication was removed from your account by an administrator.');
  noContent(res);
});

// ── Content moderation ──────────────────────────────────────

export const listPosts = asyncHandler(async (req, res) => {
  const p = paged(req);
  const { status, search, authorId } = req.query as { status?: string; search?: string; authorId?: string };
  const filter: QueryFilter<IPost> = {
    ...(status ? { status: status as IPost['status'] } : {}),
    ...(authorId ? { author: new Types.ObjectId(authorId) } : {}),
    ...(search ? { content: { $regex: escapeRegex(search), $options: 'i' } } : {}),
  };
  const [posts, total] = await Promise.all([
    Post.find(filter).sort({ createdAt: -1 }).skip(skipOf(p)).limit(p.limit).populate('author', 'name username avatar status').lean(),
    Post.countDocuments(filter),
  ]);
  ok(
    res,
    {
      posts: posts.map((post) => {
        const a = post.author as unknown as { _id: Types.ObjectId; name: string; username: string; avatar?: { url: string } } | null;
        return {
          id: String(post._id),
          content: post.content,
          media: post.media,
          status: post.status,
          moderation: post.moderation ?? null,
          likesCount: post.likesCount,
          commentsCount: post.commentsCount,
          createdAt: post.createdAt,
          author: a ? { id: String(a._id), name: a.name, username: a.username, avatarUrl: a.avatar?.url ?? null } : null,
        };
      }),
    },
    pageMeta(total, p.page, p.limit),
  );
});

async function moderate(
  req: Request,
  kind: 'post' | 'comment',
  id: string,
  status: 'active' | 'hidden' | 'removed',
  reason?: string,
) {
  const model = kind === 'post' ? Post : Comment;
  const doc = await (model as typeof Post).findById(id);
  if (!doc) throw notFound(`${kind === 'post' ? 'Post' : 'Comment'} not found`);

  const owner = await User.findById(doc.author).select('role');
  if (owner) assertCanModerate(req.user!, owner);

  doc.status = status;
  doc.moderation = status === 'active' ? undefined : { by: req.user!._id, ...(reason ? { reason } : {}), at: new Date() };
  await doc.save();
  await audit(req, `admin.${kind}_${status}`, { targetType: kind, target: doc._id, metadata: { reason: reason ?? null } });

  if (status !== 'active') {
    await notify({
      recipient: doc.author,
      type: 'system',
      message: `One of your ${kind === 'post' ? 'posts' : 'comments'} was ${status === 'hidden' ? 'hidden' : 'removed'} for violating the community guidelines.${reason ? ` Reason: ${reason}` : ''}`.slice(0, 300),
    });
  }
  return doc;
}

export const setPostStatus = asyncHandler(async (req, res) => {
  const { status, reason } = req.body as { status: 'active' | 'hidden' | 'removed'; reason?: string };
  await moderate(req, 'post', req.params['id'] as string, status, reason);
  ok(res, { status });
});

export const setCommentStatus = asyncHandler(async (req, res) => {
  const { status, reason } = req.body as { status: 'active' | 'hidden' | 'removed'; reason?: string };
  await moderate(req, 'comment', req.params['id'] as string, status, reason);
  ok(res, { status });
});

/** Admin only: permanent deletion (also removes media and counters). Prefer "removed" for evidence. */
export const hardDeletePost = asyncHandler(async (req, res) => {
  const post = await Post.findById(req.params['id']);
  if (!post) throw notFound('Post not found');
  await purgePost(post);
  await audit(req, 'admin.post_deleted', { targetType: 'post', target: post._id });
  noContent(res);
});

export const hardDeleteComment = asyncHandler(async (req, res) => {
  const comment = await Comment.findById(req.params['id']).select('_id');
  if (!comment) throw notFound('Comment not found');
  await purgeComment(comment._id);
  await audit(req, 'admin.comment_deleted', { targetType: 'comment', target: comment._id });
  noContent(res);
});

// ── Reports ─────────────────────────────────────────────────

async function targetPreview(type: string, id: Types.ObjectId) {
  switch (type) {
    case 'post': {
      const p = await Post.findById(id).select('content media status').lean();
      return p ? { exists: true, status: p.status, text: p.content.slice(0, 300), mediaCount: p.media.length } : { exists: false };
    }
    case 'comment': {
      const c = await Comment.findById(id).select('content status post').lean();
      return c ? { exists: true, status: c.status, text: c.content.slice(0, 300), postId: String(c.post) } : { exists: false };
    }
    case 'message': {
      const m = await Message.findById(id).select('content attachments').lean();
      return m ? { exists: true, text: m.content.slice(0, 300), mediaCount: m.attachments.length } : { exists: false };
    }
    default: {
      const u = await User.findById(id).select('username name status').lean();
      return u ? { exists: true, status: u.status, text: `@${u.username} (${u.name})` } : { exists: false };
    }
  }
}

export const listReports = asyncHandler(async (req, res) => {
  const p = paged(req);
  const { status, targetType } = req.query as { status?: string; targetType?: string };
  const filter: QueryFilter<IReport> = {
    ...(status ? { status: status as IReport['status'] } : { status: { $in: ['open', 'reviewing'] as IReport['status'][] } }),
    ...(targetType ? { targetType: targetType as IReport['targetType'] } : {}),
  };
  const [reports, total] = await Promise.all([
    Report.find(filter)
      .sort({ createdAt: 1 }) // oldest first: first reported, first reviewed
      .skip(skipOf(p))
      .limit(p.limit)
      .populate('reporter', 'username')
      .populate('targetUser', 'name username avatar status')
      .lean(),
    Report.countDocuments(filter),
  ]);

  const items = await Promise.all(
    reports.map(async (r) => {
      const reporter = r.reporter as unknown as { username: string } | null;
      const offender = r.targetUser as unknown as { _id: Types.ObjectId; name: string; username: string; avatar?: { url: string }; status: string } | null;
      return {
        id: String(r._id),
        targetType: r.targetType,
        target: String(r.target),
        reason: r.reason,
        details: r.details,
        status: r.status,
        actionTaken: r.actionTaken,
        resolutionNote: r.resolutionNote ?? null,
        createdAt: r.createdAt,
        reporter: reporter?.username ?? null,
        offender: offender ? { id: String(offender._id), name: offender.name, username: offender.username, avatarUrl: offender.avatar?.url ?? null, status: offender.status } : null,
        preview: await targetPreview(r.targetType, r.target),
      };
    }),
  );
  ok(res, { reports: items }, pageMeta(total, p.page, p.limit));
});

export const resolveReport = asyncHandler(async (req, res) => {
  const actor = req.user!;
  const { status, actionTaken = 'none', resolutionNote, suspendDays } = req.body as {
    status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
    actionTaken?: string;
    resolutionNote?: string;
    suspendDays?: number;
  };
  const report = await Report.findById(req.params['id']);
  if (!report) throw notFound('Report not found');

  if (actionTaken !== 'none' && status !== 'resolved') {
    throw badRequest('Enforcement actions can only be applied when resolving a report', 'INVALID_ACTION');
  }
  const note = resolutionNote ?? `Resolved via report ${report.id as string}`;

  // Content actions apply to the reported post/comment; user actions to its owner.
  if (actionTaken === 'content_hidden' || actionTaken === 'content_removed') {
    if (report.targetType !== 'post' && report.targetType !== 'comment') {
      throw badRequest('Only posts and comments can be hidden or removed', 'INVALID_ACTION');
    }
    await moderate(req, report.targetType, String(report.target), actionTaken === 'content_hidden' ? 'hidden' : 'removed', note);
  } else if (actionTaken === 'user_suspended' || actionTaken === 'user_banned' || actionTaken === 'user_warned') {
    if (!report.targetUser) throw badRequest('This report has no user to act on', 'INVALID_ACTION');
    const offender = await loadUser(String(report.targetUser));
    assertCanModerate(actor, offender);
    if (actionTaken === 'user_suspended') await suspendUser(req, offender, note, suspendDays ?? 7);
    else if (actionTaken === 'user_banned') {
      if (actor.role !== 'admin') throw forbidden('Only administrators can ban accounts', 'INSUFFICIENT_ROLE');
      await banUser(req, offender, note);
    } else {
      await notify({ recipient: offender._id, type: 'system', message: `Warning: ${note}`.slice(0, 300) });
      await audit(req, 'admin.user_warned', { targetType: 'user', target: offender._id, metadata: { note } });
    }
  }

  const finished = status === 'resolved' || status === 'dismissed';
  const targetFilter: QueryFilter<IReport> = {
    targetType: report.targetType,
    target: report.target,
    status: { $in: ['open', 'reviewing'] as IReport['status'][] },
  };

  report.status = status;
  report.actionTaken = actionTaken as typeof report.actionTaken;
  if (resolutionNote) report.resolutionNote = resolutionNote;
  report.reviewedBy = actor._id;
  report.reviewedAt = new Date();
  await report.save();

  // Everyone who reported the same item gets the same outcome - no duplicate work in the queue.
  if (finished) {
    await Report.updateMany(
      { $and: [targetFilter, { _id: { $ne: report._id } }] },
      { $set: { status, actionTaken: actionTaken as IReport['actionTaken'], reviewedBy: actor._id, reviewedAt: new Date(), ...(resolutionNote ? { resolutionNote } : {}) } },
    );
  }
  await audit(req, 'admin.report_resolved', { targetType: 'report', target: report._id, metadata: { status, actionTaken } });
  ok(res, { id: report.id as string, status: report.status, actionTaken: report.actionTaken });
});

// ── Audit log ───────────────────────────────────────────────

export const listAuditLogs = asyncHandler(async (req, res) => {
  const p = paged(req);
  const { action, actorId } = req.query as { action?: string; actorId?: string };
  const filter: QueryFilter<IAuditLog> = {
    ...(action ? { action: { $regex: `^${escapeRegex(action)}` } } : {}),
    ...(actorId ? { actor: new Types.ObjectId(actorId) } : {}),
  };
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skipOf(p)).limit(p.limit).populate('actor', 'username').lean(),
    AuditLog.countDocuments(filter),
  ]);
  ok(
    res,
    {
      logs: logs.map((l) => ({
        id: String(l._id),
        action: l.action,
        actor: (l.actor as unknown as { username: string } | null)?.username ?? null,
        targetType: l.targetType ?? null,
        target: l.target ? String(l.target) : null,
        metadata: l.metadata ?? null,
        ip: l.ip ?? null,
        createdAt: l.createdAt,
      })),
    },
    pageMeta(total, p.page, p.limit),
  );
});
