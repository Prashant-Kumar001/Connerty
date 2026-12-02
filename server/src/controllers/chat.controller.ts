import { Types } from 'mongoose';
import { Conversation, Message, User } from '../models';
import {
  PARTICIPANT_FIELDS,
  assertCanMessage,
  deleteMessage,
  editMessage,
  getConversationFor,
  getOrCreateConversation,
  listConversations,
  markConversationRead,
  otherParticipant,
  sendMessage,
  toMessageView,
  toParticipantCard,
  totalUnread,
} from '../services/chat.service';
import { notFound } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { beforeCursor, createdAtMs, decodeCursor, slicePage } from '../utils/pagination';
import { created, noContent, ok } from '../utils/response';
import type { SendMessageInput } from '../validators/chat';

const idOf = (req: { params: Record<string, string | undefined> }) => req.params['id'] as string;

export const getConversations = asyncHandler(async (req, res) => {
  const { cursor, limit } = req.query as unknown as { cursor?: string; limit: number };
  const { items, nextCursor } = await listConversations(req.user!._id, cursor, limit);
  ok(res, { conversations: items }, { nextCursor });
});

export const unreadCount = asyncHandler(async (req, res) => {
  ok(res, { unread: await totalUnread(req.user!._id) });
});

/** Opens (or creates) the thread with a user. Creating one still requires permission to message them. */
export const startConversation = asyncHandler(async (req, res) => {
  const { userId } = req.body as { userId: string };
  const me = req.user!;
  const recipient = await assertCanMessage(me, userId);
  const convo = await getOrCreateConversation(me._id, recipient._id);
  // Re-opening a thread the user had "deleted" brings it back into their inbox.
  await Conversation.updateOne({ _id: convo._id }, { $pull: { hiddenFor: me._id } });

  const user = await User.findById(recipient._id).select(PARTICIPANT_FIELDS).lean();
  created(res, { conversation: { id: String(convo._id), user: toParticipantCard(user as never), unread: 0 } });
});

export const getMessages = asyncHandler(async (req, res) => {
  const { cursor, limit } = req.query as unknown as { cursor?: string; limit: number };
  const convo = await getConversationFor(req.user!._id, idOf(req));
  const rows = await Message.find({
    conversation: convo._id,
    deletedFor: { $ne: req.user!._id },
    ...beforeCursor(decodeCursor(cursor)),
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();

  const { items, nextCursor } = slicePage(rows, limit, createdAtMs);
  const replyIds = items.map((m) => m.replyTo).filter((id): id is Types.ObjectId => Boolean(id));
  const targets = replyIds.length
    ? await Message.find({ _id: { $in: replyIds } }).select('sender content deletedForEveryoneAt').lean()
    : [];
  const targetById = new Map(targets.map((t) => [String(t._id), t]));

  // Newest first. The client reverses for display and passes nextCursor to load older messages.
  ok(res, { messages: items.map((m) => toMessageView(m as never, m.replyTo ? targetById.get(String(m.replyTo)) : null)) }, { nextCursor });
});

export const postMessage = asyncHandler(async (req, res) => {
  const message = await sendMessage(req.user!, idOf(req), req.body as SendMessageInput);
  created(res, { message });
});

export const readConversation = asyncHandler(async (req, res) => {
  ok(res, await markConversationRead(req.user!, idOf(req)));
});

/** "Delete" a thread from my inbox only. The other person keeps their copy. */
export const hideConversation = asyncHandler(async (req, res) => {
  const convo = await getConversationFor(req.user!._id, idOf(req));
  // Also hide everything sent so far, so if the thread revives it starts clean.
  await Message.updateMany({ conversation: convo._id }, { $addToSet: { deletedFor: req.user!._id } });
  await Conversation.updateOne(
    { _id: convo._id },
    { $addToSet: { hiddenFor: req.user!._id }, $set: { [`unread.${String(req.user!._id)}`]: 0 } },
  );
  noContent(res);
});

export const muteConversation = asyncHandler(async (req, res) => {
  const { muted } = req.body as { muted: boolean };
  const convo = await getConversationFor(req.user!._id, idOf(req));
  await Conversation.updateOne(
    { _id: convo._id },
    muted ? { $addToSet: { mutedBy: req.user!._id } } : { $pull: { mutedBy: req.user!._id } },
  );
  ok(res, { muted });
});

export const patchMessage = asyncHandler(async (req, res) => {
  const { content } = req.body as { content: string };
  ok(res, { message: await editMessage(req.user!, idOf(req), content) });
});

export const removeMessage = asyncHandler(async (req, res) => {
  const { scope } = req.query as unknown as { scope: 'me' | 'everyone' };
  await deleteMessage(req.user!, idOf(req), scope);
  noContent(res);
});

/** Used by the client to render the conversation header after a hard refresh. */
export const getConversation = asyncHandler(async (req, res) => {
  const convo = await getConversationFor(req.user!._id, idOf(req));
  const other = await User.findOne({ _id: otherParticipant(convo, req.user!._id) }).select(PARTICIPANT_FIELDS).lean();
  if (!other || other.status === 'banned') throw notFound('Conversation not found');
  const unread = (convo.unread as unknown as Map<string, number>).get(String(req.user!._id)) ?? 0;
  ok(res, {
    conversation: {
      id: String(convo._id),
      user: toParticipantCard(other as never),
      unread,
      muted: convo.mutedBy.some((id) => String(id) === String(req.user!._id)),
    },
  });
});
