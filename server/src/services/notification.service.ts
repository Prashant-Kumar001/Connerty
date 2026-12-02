import type { Types } from 'mongoose';
import { logger } from '../config/logger';
import type { NotificationType } from '../constants';
import { Block, Notification } from '../models';
import { emitToUser } from './realtime';

type IdLike = Types.ObjectId | string;

interface NotifyInput {
  recipient: IdLike;
  actor?: IdLike;
  type: NotificationType;
  post?: IdLike;
  comment?: IdLike;
  message?: string;
}

/** Types where repeating the action (like, unlike, like...) must not re-notify. */
const DEDUPED: ReadonlySet<NotificationType> = new Set(['like', 'follow', 'follow_request', 'repost']);

const ACTOR_FIELDS = 'name username avatar isVerified';

/**
 * Persists a notification and pushes it to the recipient's open sockets.
 * Best-effort: a notification failure must never fail the action that caused it.
 */
export async function notify(input: NotifyInput): Promise<void> {
  try {
    const { recipient, actor } = input;
    if (actor && String(actor) === String(recipient)) return; // never notify yourself

    if (actor && (await Block.exists({ blocker: recipient, blocked: actor }))) return;

    if (DEDUPED.has(input.type)) {
      const exists = await Notification.exists({
        recipient,
        type: input.type,
        ...(actor ? { actor } : {}),
        ...(input.post ? { post: input.post } : {}),
        ...(input.comment ? { comment: input.comment } : {}),
      });
      if (exists) return;
    }

    const doc = await Notification.create(input);
    await doc.populate('actor', ACTOR_FIELDS);
    emitToUser(String(recipient), 'notification:new', doc.toJSON());
  } catch (err) {
    logger.error({ err, type: input.type }, 'Failed to create notification');
  }
}

/** Removes the notification again when the action is undone (unlike, unfollow). */
export async function unnotify(filter: {
  recipient: IdLike;
  actor: IdLike;
  type: NotificationType;
  post?: IdLike;
  comment?: IdLike;
}): Promise<void> {
  try {
    await Notification.deleteMany(filter);
  } catch (err) {
    logger.error({ err }, 'Failed to remove notification');
  }
}
