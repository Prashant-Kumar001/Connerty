import { Schema, model, type Types } from 'mongoose';
import { LIKE_TARGETS, type LikeTarget } from '../constants';

/**
 * Likes live in their own collection (instead of an array on the post) so a
 * viral post never hits the 16MB document limit, and so the unique index makes
 * double-likes impossible even under concurrent requests.
 */
export interface ILike {
  user: Types.ObjectId;
  targetType: LikeTarget;
  target: Types.ObjectId;
  createdAt: Date;
}

const likeSchema = new Schema<ILike>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    targetType: { type: String, enum: [...LIKE_TARGETS], required: true },
    target: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

likeSchema.index({ user: 1, targetType: 1, target: 1 }, { unique: true });
// "Liked by" lists
likeSchema.index({ targetType: 1, target: 1, createdAt: -1 });
// "Posts I liked" tab
likeSchema.index({ user: 1, targetType: 1, createdAt: -1 });

export const Like = model<ILike>('Like', likeSchema);
