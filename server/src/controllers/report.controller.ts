import type { Types } from 'mongoose';
import type { ReportReason, ReportTarget } from '../constants';
import { Comment, Conversation, Message, Post, Report, User } from '../models';
import { notFound, badRequest, conflict } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { audit } from '../utils/audit';
import { created } from '../utils/response';

/** Finds who owns the reported item, verifying the reporter is allowed to know it exists. */
async function resolveOwner(type: ReportTarget, id: string, reporterId: Types.ObjectId): Promise<Types.ObjectId> {
  switch (type) {
    case 'post': {
      const p = await Post.findById(id).select('author visibility').lean();
      if (!p || (p.visibility === 'private' && String(p.author) !== String(reporterId))) throw notFound('Nothing to report here');
      return p.author;
    }
    case 'comment': {
      const c = await Comment.findById(id).select('author').lean();
      if (!c) throw notFound('Nothing to report here');
      return c.author;
    }
    case 'user': {
      const u = await User.findById(id).select('_id').lean();
      if (!u) throw notFound('Nothing to report here');
      return u._id;
    }
    case 'message': {
      const m = await Message.findById(id).select('sender conversation').lean();
      const convo = m ? await Conversation.findById(m.conversation).select('participants').lean() : null;
      // You can only report messages from a conversation you are part of.
      if (!m || !convo || !convo.participants.some((p) => String(p) === String(reporterId))) {
        throw notFound('Nothing to report here');
      }
      return m.sender;
    }
  }
}

export const createReport = asyncHandler(async (req, res) => {
  const me = req.user!;
  const { targetType, target, reason, details } = req.body as {
    targetType: ReportTarget;
    target: string;
    reason: ReportReason;
    details?: string;
  };

  const owner = await resolveOwner(targetType, target, me._id);
  if (String(owner) === String(me._id)) throw badRequest('You cannot report yourself', 'SELF_REPORT');

  try {
    await Report.create({ reporter: me._id, targetType, target, targetUser: owner, reason, details: details ?? '' });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict('You already reported this', 'ALREADY_REPORTED');
    throw err;
  }
  await audit(req, 'report.created', { targetType, target, metadata: { reason } });
  created(res, { reported: true });
});
