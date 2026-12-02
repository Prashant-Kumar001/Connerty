import { Types } from 'mongoose';
import { env } from '../config/env';
import { Conversation, Follow, Message, User, buildParticipantsKey, type IMessage, type UserDocument } from '../models';
import { AppError, badRequest, forbidden, notFound } from '../utils/AppError';
import { decodeCursor, encodeCursor } from '../utils/pagination';
import { isOnline } from './presence';
import { emitToUser } from './realtime';
import { isBlockedEitherWay } from './relationship.service';
import { deleteMedia, isOwnedMedia } from './upload.service';
import type { SendMessageInput } from '../validators/chat';

type IdLike = Types.ObjectId | string;
const oid = (v: IdLike) => (typeof v === 'string' ? new Types.ObjectId(v) : v);
const EDIT_WINDOW_MS = 15 * 60 * 1000;

export const PARTICIPANT_FIELDS = 'name username avatar isVerified status lastSeenAt settings.showOnlineStatus';

type MessageRow = IMessage & { _id: Types.ObjectId };

export interface MessageView {
  id: string;
  conversationId: string;
  senderId: string;
  content: string;
  attachments: IMessage['attachments'];
  replyTo: { id: string; senderId: string; content: string; deleted: boolean } | null;
  deleted: boolean;
  createdAt: Date;
  deliveredAt: Date | null;
  readAt: Date | null;
  editedAt: Date | null;
  clientId?: string;
}

/** Shapes a message for the client. Messages deleted for everyone never expose their old content. */
export function toMessageView(
  m: MessageRow,
  replyTarget?: Pick<MessageRow, '_id' | 'sender' | 'content' | 'deletedForEveryoneAt'> | null,
  clientId?: string,
): MessageView {
  const deleted = Boolean(m.deletedForEveryoneAt);
  return {
    id: String(m._id),
    conversationId: String(m.conversation),
    senderId: String(m.sender),
    content: deleted ? '' : m.content,
    attachments: deleted ? [] : m.attachments,
    replyTo: replyTarget
      ? {
          id: String(replyTarget._id),
          senderId: String(replyTarget.sender),
          content: replyTarget.deletedForEveryoneAt ? '' : replyTarget.content.slice(0, 140),
          deleted: Boolean(replyTarget.deletedForEveryoneAt),
        }
      : null,
    deleted,
    createdAt: m.createdAt,
    deliveredAt: m.deliveredAt ?? null,
    readAt: m.readAt ?? null,
    editedAt: m.editedAt ?? null,
    ...(clientId ? { clientId } : {}),
  };
}

async function viewWithReply(m: MessageRow, clientId?: string): Promise<MessageView> {
  const target = m.replyTo
    ? await Message.findById(m.replyTo).select('sender content deletedForEveryoneAt').lean()
    : null;
  return toMessageView(m, target, clientId);
}

/** Everything that decides whether `sender` may start or continue a DM with `recipient`. */
export async function assertCanMessage(sender: UserDocument, recipientId: IdLike): Promise<UserDocument> {
  if (String(sender._id) === String(recipientId)) throw badRequest('You cannot message yourself', 'SELF_MESSAGE');
  if (env.requireEmailVerification && !sender.emailVerified) {
    throw new AppError(403, 'Please verify your email address first.', 'EMAIL_NOT_VERIFIED');
  }
  if (sender.status !== 'active') throw forbidden('Your account cannot send messages', 'ACCOUNT_RESTRICTED');

  const recipient = await User.findOne({ _id: recipientId, status: 'active' });
  if (!recipient) throw notFound('User not found');

  if (await isBlockedEitherWay(sender._id, recipient._id)) {
    // Same message either way so a blocked person can't tell who blocked whom.
    throw forbidden('You cannot message this user', 'MESSAGING_BLOCKED');
  }

  const policy = recipient.settings.allowMessagesFrom;
  if (policy === 'none') throw forbidden('This user is not accepting messages', 'MESSAGING_DISABLED');
  if (policy === 'followers') {
    // "followers" = people who follow the recipient.
    const follows = await Follow.exists({ follower: sender._id, following: recipient._id, status: 'accepted' });
    if (!follows) throw forbidden('This user only accepts messages from their followers', 'MESSAGING_FOLLOWERS_ONLY');
  }
  return recipient;
}

export async function getOrCreateConversation(a: IdLike, b: IdLike) {
  const key = buildParticipantsKey(a, b);
  const existing = await Conversation.findOne({ participantsKey: key });
  if (existing) return existing;
  try {
    return await Conversation.create({ participants: [oid(a), oid(b)] });
  } catch (err) {
    // Two people messaging each other at the same instant: the unique index picks one winner.
    if ((err as { code?: number }).code === 11000) {
      const winner = await Conversation.findOne({ participantsKey: key });
      if (winner) return winner;
    }
    throw err;
  }
}

/** Loads a conversation and proves the user is a participant. Non-participants get a 404, not a 403. */
export async function getConversationFor(userId: IdLike, conversationId: string) {
  const convo = await Conversation.findOne({ _id: conversationId, participants: userId });
  if (!convo) throw notFound('Conversation not found');
  return convo;
}

export const otherParticipant = (convo: { participants: Types.ObjectId[] }, me: IdLike): Types.ObjectId => {
  const other = convo.participants.find((p) => String(p) !== String(me));
  if (!other) throw new AppError(500, 'Malformed conversation', 'INTERNAL_ERROR');
  return other;
};

// ── sending ─────────────────────────────────────────────────

export async function sendMessage(sender: UserDocument, conversationId: string, input: SendMessageInput) {
  const convo = await getConversationFor(sender._id, conversationId);
  const recipientId = otherParticipant(convo, sender._id);
  await assertCanMessage(sender, recipientId);

  if (input.attachments.length) {
    if (!env.cloudinaryEnabled) throw new AppError(503, 'Media uploads are not configured on this server', 'UPLOADS_DISABLED');
    // Attachments must come from this user's own upload folder - nobody can attach someone else's files or arbitrary URLs.
    if (!input.attachments.every((a) => isOwnedMedia(a, sender.id as string))) {
      throw badRequest('Attachments must be uploaded through the media endpoint', 'INVALID_ATTACHMENT');
    }
  }

  let replyTo: Types.ObjectId | undefined;
  if (input.replyTo) {
    const target = await Message.findOne({ _id: input.replyTo, conversation: convo._id }).select('_id').lean();
    if (!target) throw badRequest('The message you are replying to no longer exists', 'INVALID_REPLY');
    replyTo = target._id;
  }

  const message = await Message.create({
    conversation: convo._id,
    sender: sender._id,
    content: input.content,
    attachments: input.attachments,
    ...(replyTo ? { replyTo } : {}),
  });

  const recipientKey = String(recipientId);
  const recipientOnline = isOnline(recipientKey);
  if (recipientOnline) {
    message.deliveredAt = new Date();
    await Message.updateOne({ _id: message._id }, { $set: { deliveredAt: message.deliveredAt } });
  }

  await Conversation.updateOne(
    { _id: convo._id },
    {
      $set: { lastMessage: message._id, lastMessageAt: message.createdAt },
      $inc: { [`unread.${recipientKey}`]: 1 },
      $pull: { hiddenFor: { $in: convo.participants } }, // a new message revives a "deleted" thread for both sides
    },
  );

  const view = await viewWithReply(message.toObject() as MessageRow);
  const senderId = String(sender._id);
  // The sender gets `clientId` back so the UI can swap its optimistic bubble for the saved message.
  emitToUser(senderId, 'message:new', { ...view, ...(input.clientId ? { clientId: input.clientId } : {}) });
  emitToUser(recipientKey, 'message:new', view);
  if (recipientOnline) emitToUser(senderId, 'message:delivered', { conversationId: String(convo._id), messageIds: [view.id], deliveredAt: message.deliveredAt });

  return { ...view, ...(input.clientId ? { clientId: input.clientId } : {}) };
}

// ── delivery & read receipts ────────────────────────────────

/** When a user comes online, everything sent to them while they were away becomes "delivered". */
export async function markDeliveredOnConnect(userId: string): Promise<void> {
  const convos = await Conversation.find({ participants: userId }).select('_id').lean();
  if (!convos.length) return;
  const pending = await Message.find({
    conversation: { $in: convos.map((c) => c._id) },
    sender: { $ne: userId },
    deliveredAt: { $exists: false },
  })
    .select('_id conversation sender')
    .lean();
  if (!pending.length) return;

  const now = new Date();
  await Message.updateMany({ _id: { $in: pending.map((m) => m._id) } }, { $set: { deliveredAt: now } });

  const grouped = new Map<string, { conversationId: string; senderId: string; ids: string[] }>();
  for (const m of pending) {
    const key = String(m.conversation);
    const entry = grouped.get(key) ?? { conversationId: key, senderId: String(m.sender), ids: [] };
    entry.ids.push(String(m._id));
    grouped.set(key, entry);
  }
  for (const g of grouped.values()) {
    emitToUser(g.senderId, 'message:delivered', { conversationId: g.conversationId, messageIds: g.ids, deliveredAt: now });
  }
}

export async function markConversationRead(user: UserDocument, conversationId: string) {
  const convo = await getConversationFor(user._id, conversationId);
  const me = String(user._id);
  const other = String(otherParticipant(convo, me));
  const now = new Date();

  await Conversation.updateOne({ _id: convo._id }, { $set: { [`unread.${me}`]: 0 } });

  let readIds: string[] = [];
  // With read receipts off the sender never learns the message was read, so we don't record it either.
  if (user.settings.showReadReceipts) {
    const unread = await Message.find({ conversation: convo._id, sender: other, readAt: { $exists: false } })
      .select('_id')
      .lean();
    readIds = unread.map((m) => String(m._id));
    if (readIds.length) {
      await Message.updateMany(
        { _id: { $in: unread.map((m) => m._id) } },
        { $set: { readAt: now }, $min: { deliveredAt: now } },
      );
      emitToUser(other, 'message:read', { conversationId: String(convo._id), readerId: me, messageIds: readIds, readAt: now });
    }
  }
  // Other devices of the reader clear their badge too.
  emitToUser(me, 'conversation:unread', { conversationId: String(convo._id), unread: 0 });
  return { conversationId: String(convo._id), read: readIds.length };
}

// ── editing & deleting ──────────────────────────────────────

export async function editMessage(user: UserDocument, messageId: string, content: string) {
  const message = await Message.findOne({ _id: messageId, sender: user._id });
  if (!message || message.deletedForEveryoneAt) throw notFound('Message not found');
  if (message.attachments.length && !message.content) throw badRequest('Media-only messages cannot be edited', 'NOT_EDITABLE');
  if (Date.now() - message.createdAt.getTime() > EDIT_WINDOW_MS) {
    throw badRequest('Messages can only be edited for 15 minutes after sending', 'EDIT_WINDOW_CLOSED');
  }
  const convo = await getConversationFor(user._id, String(message.conversation));
  await assertCanMessage(user, otherParticipant(convo, user._id));

  message.content = content;
  message.editedAt = new Date();
  await message.save();

  const view = await viewWithReply(message.toObject() as MessageRow);
  emitToUser(String(user._id), 'message:edited', view);
  emitToUser(String(otherParticipant(convo, user._id)), 'message:edited', view);
  return view;
}

export async function deleteMessage(user: UserDocument, messageId: string, scope: 'me' | 'everyone') {
  const message = await Message.findById(messageId);
  if (!message) throw notFound('Message not found');
  const convo = await getConversationFor(user._id, String(message.conversation)); // 404 if not a participant
  const me = String(user._id);
  const other = String(otherParticipant(convo, me));

  if (scope === 'me') {
    await Message.updateOne({ _id: message._id }, { $addToSet: { deletedFor: user._id } });
    emitToUser(me, 'message:deleted', { conversationId: String(convo._id), messageId: String(message._id), scope: 'me' });
    return;
  }

  if (String(message.sender) !== me) throw forbidden('You can only delete your own messages for everyone', 'NOT_SENDER');
  if (message.deletedForEveryoneAt) return;

  const media = message.attachments.map((a) => ({ publicId: a.publicId, type: a.type }));
  await Message.updateOne(
    { _id: message._id },
    { $set: { deletedForEveryoneAt: new Date(), content: '', attachments: [] } },
  );
  // An unread message that disappears must not keep inflating the recipient's badge.
  if (!message.readAt) {
    await Conversation.updateOne({ _id: convo._id, [`unread.${other}`]: { $gt: 0 } }, { $inc: { [`unread.${other}`]: -1 } });
  }
  void deleteMedia(media);

  const payload = { conversationId: String(convo._id), messageId: String(message._id), scope: 'everyone' };
  emitToUser(me, 'message:deleted', payload);
  emitToUser(other, 'message:deleted', payload);
}

// ── conversation list ───────────────────────────────────────

interface ParticipantRow {
  _id: Types.ObjectId;
  name: string;
  username: string;
  avatar?: { url: string };
  isVerified: boolean;
  status: string;
  lastSeenAt?: Date;
  settings?: { showOnlineStatus?: boolean };
}

/** Presence is only revealed for users who have not turned "show online status" off. */
export function presenceFor(u: Pick<ParticipantRow, '_id' | 'lastSeenAt' | 'settings'>) {
  const visible = u.settings?.showOnlineStatus !== false;
  return {
    online: visible && isOnline(String(u._id)),
    lastSeenAt: visible ? (u.lastSeenAt ?? null) : null,
  };
}

export const toParticipantCard = (u: ParticipantRow) => ({
  id: String(u._id),
  name: u.name,
  username: u.username,
  avatarUrl: u.avatar?.url ?? null,
  isVerified: u.isVerified,
  ...presenceFor(u),
});

export async function listConversations(userId: IdLike, rawCursor: string | undefined, limit: number) {
  const cursor = decodeCursor(rawCursor);
  const me = String(userId);
  const rows = await Conversation.find({
    participants: userId,
    hiddenFor: { $ne: userId },
    ...(cursor
      ? {
          $or: [
            { lastMessageAt: { $lt: new Date(cursor.sort) } },
            { lastMessageAt: new Date(cursor.sort), _id: { $lt: new Types.ObjectId(cursor.id) } },
          ],
        }
      : {}),
  })
    .sort({ lastMessageAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  const otherIds = page.map((c) => otherParticipant(c, me));
  const [users, lastMessages] = await Promise.all([
    User.find({ _id: { $in: otherIds } }).select(PARTICIPANT_FIELDS).lean(),
    Message.find({ _id: { $in: page.map((c) => c.lastMessage).filter(Boolean) } }).lean(),
  ]);
  const userById = new Map(users.map((u) => [String(u._id), u as unknown as ParticipantRow]));
  const msgById = new Map(lastMessages.map((m) => [String(m._id), m as unknown as MessageRow]));

  const items = page.flatMap((c) => {
    const other = userById.get(String(otherParticipant(c, me)));
    if (!other || other.status === 'banned') return []; // never show banned accounts
    let last = c.lastMessage ? msgById.get(String(c.lastMessage)) : undefined;
    if (last?.deletedFor?.some((id) => String(id) === me)) last = undefined; // deleted for me
    const unreadMap = c.unread as unknown as Record<string, number> | undefined;
    return [
      {
        id: String(c._id),
        user: toParticipantCard(other),
        lastMessage: last ? toMessageView(last) : null,
        lastMessageAt: c.lastMessageAt,
        unread: unreadMap?.[me] ?? 0,
        muted: c.mutedBy.some((id) => String(id) === me),
      },
    ];
  });

  const lastRow = page[page.length - 1];
  return {
    items,
    nextCursor: hasMore && lastRow ? encodeCursor(new Date(lastRow.lastMessageAt).getTime(), lastRow._id) : null,
  };
}

export async function totalUnread(userId: IdLike): Promise<number> {
  const me = String(userId);
  const rows = await Conversation.find({ participants: userId, hiddenFor: { $ne: userId }, mutedBy: { $ne: userId } })
    .select('unread')
    .lean();
  return rows.reduce((sum, c) => sum + ((c.unread as unknown as Record<string, number> | undefined)?.[me] ?? 0), 0);
}
