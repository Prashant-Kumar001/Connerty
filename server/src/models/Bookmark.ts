import { Schema, model, type Types } from 'mongoose';

export interface IBookmark {
  user: Types.ObjectId;
  post: Types.ObjectId;
  createdAt: Date;
}

const bookmarkSchema = new Schema<IBookmark>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    post: { type: Schema.Types.ObjectId, ref: 'Post', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

bookmarkSchema.index({ user: 1, post: 1 }, { unique: true });
bookmarkSchema.index({ user: 1, createdAt: -1 }); // saved-posts page
bookmarkSchema.index({ post: 1 }); // cleanup when a post is deleted

export const Bookmark = model<IBookmark>('Bookmark', bookmarkSchema);
