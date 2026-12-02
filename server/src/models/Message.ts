import { Schema, model, type Types } from 'mongoose';
import { LIMITS, MEDIA_TYPES, type MediaType } from '../constants';

export interface IMessageAttachment {
  url: string;
  publicId: string;
  type: MediaType;
}

export interface IMessage {
  conversation: Types.ObjectId;
  sender: Types.ObjectId;
  content: string;
  attachments: IMessageAttachment[];
  replyTo?: Types.ObjectId;
  /** Set when the recipient's client acknowledges receipt over the socket. */
  deliveredAt?: Date;
  /** Set when the recipient opens the thread. */
  readAt?: Date;
  editedAt?: Date;
  /** "Delete for me" - hides the message from these users only. */
  deletedFor: Types.ObjectId[];
  /** "Delete for everyone" - content is blanked by the controller, row kept for moderation. */
  deletedForEveryoneAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const attachmentSchema = new Schema<IMessageAttachment>(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
    type: { type: String, enum: [...MEDIA_TYPES], required: true },
  },
  { _id: false },
);

const messageSchema = new Schema<IMessage>(
  {
    conversation: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    sender: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    content: {
      type: String,
      default: '',
      trim: true,
      maxlength: [LIMITS.MESSAGE_MAX, `Messages cannot exceed ${LIMITS.MESSAGE_MAX} characters`],
    },
    attachments: {
      type: [attachmentSchema],
      default: [],
      validate: {
        validator: (v: unknown[]) => v.length <= LIMITS.MAX_ATTACHMENTS_PER_MESSAGE,
        message: `A message can have at most ${LIMITS.MAX_ATTACHMENTS_PER_MESSAGE} attachments`,
      },
    },
    replyTo: { type: Schema.Types.ObjectId, ref: 'Message' },
    deliveredAt: Date,
    readAt: Date,
    editedAt: Date,
    deletedFor: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    deletedForEveryoneAt: Date,
  },
  { timestamps: true },
);

messageSchema.pre('validate', function () {
  if (this.content.trim().length === 0 && this.attachments.length === 0 && !this.deletedForEveryoneAt) {
    this.invalidate('content', 'A message needs text or an attachment');
  }
});

// Thread view: newest first with cursor pagination
messageSchema.index({ conversation: 1, createdAt: -1 });
// Marking a thread as read
messageSchema.index({ conversation: 1, sender: 1, readAt: 1 });

export const Message = model<IMessage>('Message', messageSchema);
