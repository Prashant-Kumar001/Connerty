import { Schema, model, type Types } from 'mongoose';
import { NOTIFICATION_TYPES, SECURITY, type NotificationType } from '../constants';

export interface INotification {
  recipient: Types.ObjectId;
  /** Who triggered it. Absent for system notifications. */
  actor?: Types.ObjectId;
  type: NotificationType;
  post?: Types.ObjectId;
  comment?: Types.ObjectId;
  /** Short text for `system` notifications (e.g. a moderation warning). */
  message?: string;
  isRead: boolean;
  readAt?: Date;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    type: { type: String, enum: [...NOTIFICATION_TYPES], required: true },
    post: { type: Schema.Types.ObjectId, ref: 'Post' },
    comment: { type: Schema.Types.ObjectId, ref: 'Comment' },
    message: { type: String, maxlength: 300 },
    isRead: { type: Boolean, default: false },
    readAt: Date,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// Notification list + unread badge count
notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });
// Remove the notification when the underlying post/comment/actor is deleted
notificationSchema.index({ post: 1 });
notificationSchema.index({ actor: 1, type: 1 });
// Old notifications expire automatically
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: SECURITY.NOTIFICATION_TTL_SECONDS });

export const Notification = model<INotification>('Notification', notificationSchema);
