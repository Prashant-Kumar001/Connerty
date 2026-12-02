import { Schema, model, type Types } from 'mongoose';
import { CONTENT_STATUSES, LIMITS, type ContentStatus } from '../constants';
import type { IModeration } from './Post';

export interface IComment {
  post: Types.ObjectId;
  author: Types.ObjectId;
  content: string;
  /** null/undefined = top-level comment on the post. */
  parent?: Types.ObjectId | null;
  /** 0 for top-level comments, capped at LIMITS.MAX_COMMENT_DEPTH - 1. */
  depth: number;
  /** The user being replied to (drives the "replying to @name" label + notification). */
  replyToUser?: Types.ObjectId;
  mentions: Types.ObjectId[];
  likesCount: number;
  repliesCount: number;
  isEdited: boolean;
  editedAt?: Date;
  status: ContentStatus;
  moderation?: IModeration;
  createdAt: Date;
  updatedAt: Date;
}

const commentSchema = new Schema<IComment>(
  {
    post: { type: Schema.Types.ObjectId, ref: 'Post', required: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    content: {
      type: String,
      required: [true, 'Comment cannot be empty'],
      trim: true,
      minlength: 1,
      maxlength: [LIMITS.COMMENT_MAX, `Comments cannot exceed ${LIMITS.COMMENT_MAX} characters`],
    },
    parent: { type: Schema.Types.ObjectId, ref: 'Comment', default: null },
    depth: { type: Number, default: 0, min: 0, max: LIMITS.MAX_COMMENT_DEPTH - 1 },
    replyToUser: { type: Schema.Types.ObjectId, ref: 'User' },
    mentions: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    likesCount: { type: Number, default: 0, min: 0 },
    repliesCount: { type: Number, default: 0, min: 0 },
    isEdited: { type: Boolean, default: false },
    editedAt: Date,
    status: { type: String, enum: [...CONTENT_STATUSES], default: 'active' },
    moderation: new Schema<IModeration>(
      {
        by: { type: Schema.Types.ObjectId, ref: 'User' },
        reason: { type: String, maxlength: 300 },
        at: Date,
      },
      { _id: false },
    ),
  },
  { timestamps: true },
);

// Top-level comments of a post (parent = null) and replies of a comment (parent = id)
commentSchema.index({ post: 1, parent: 1, status: 1, createdAt: -1 });
commentSchema.index({ parent: 1, createdAt: 1 });
// Profile "replies" tab + admin lookups
commentSchema.index({ author: 1, createdAt: -1 });

export const Comment = model<IComment>('Comment', commentSchema);
