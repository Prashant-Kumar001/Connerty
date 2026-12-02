import { Schema, model, type Types } from 'mongoose';

export interface IBlock {
  blocker: Types.ObjectId;
  blocked: Types.ObjectId;
  createdAt: Date;
}

const blockSchema = new Schema<IBlock>(
  {
    blocker: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    blocked: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

blockSchema.pre('validate', function () {
  if (this.blocker && this.blocked && this.blocker.equals(this.blocked)) {
    this.invalidate('blocked', 'You cannot block yourself');
  }
});

blockSchema.index({ blocker: 1, blocked: 1 }, { unique: true });
blockSchema.index({ blocked: 1 }); // "am I blocked by X?" checks

export const Block = model<IBlock>('Block', blockSchema);
