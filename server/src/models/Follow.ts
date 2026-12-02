import { Schema, model, type Types } from 'mongoose';
import { FOLLOW_STATUSES, type FollowStatus } from '../constants';

export interface IFollow {
  follower: Types.ObjectId;
  following: Types.ObjectId;
  /** `pending` while a private account has not approved the request yet. */
  status: FollowStatus;
  createdAt: Date;
  updatedAt: Date;
}

const followSchema = new Schema<IFollow>(
  {
    follower: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    following: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: [...FOLLOW_STATUSES], default: 'accepted' },
  },
  { timestamps: true },
);

followSchema.pre('validate', function () {
  if (this.follower && this.following && this.follower.equals(this.following)) {
    this.invalidate('following', 'You cannot follow yourself');
  }
});

// One relationship per pair - also makes follow requests idempotent.
followSchema.index({ follower: 1, following: 1 }, { unique: true });
// "Who follows X" and "who does X follow" lists, newest first
followSchema.index({ following: 1, status: 1, createdAt: -1 });
followSchema.index({ follower: 1, status: 1, createdAt: -1 });

export const Follow = model<IFollow>('Follow', followSchema);
