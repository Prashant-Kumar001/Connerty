import { Schema, model, type Types } from 'mongoose';
import {
  CONTENT_STATUSES,
  LIMITS,
  MEDIA_TYPES,
  POST_VISIBILITIES,
  type ContentStatus,
  type MediaType,
  type PostVisibility,
} from '../constants';
import { extractHashtags } from '../utils/text';

export interface IPostMedia {
  url: string;
  publicId: string;
  type: MediaType;
  width?: number;
  height?: number;
  /** Seconds, videos only. */
  duration?: number;
}

export interface IModeration {
  by?: Types.ObjectId;
  reason?: string;
  at?: Date;
}

export interface IPost {
  author: Types.ObjectId;
  /** Plain text. Never stored as HTML, so it cannot carry script injection. */
  content: string;
  media: IPostMedia[];
  hashtags: string[];
  mentions: Types.ObjectId[];
  visibility: PostVisibility;

  /** Set for reposts (empty content) and quote posts (content present). */
  repostOf?: Types.ObjectId;

  // Denormalised counters
  likesCount: number;
  commentsCount: number;
  repostsCount: number;
  bookmarksCount: number;
  viewsCount: number;
  /** Time-decayed engagement score, recomputed by the trending job (Phase 2). */
  trendingScore: number;

  isEdited: boolean;
  editedAt?: Date;
  isPinned: boolean;
  commentsDisabled: boolean;

  status: ContentStatus;
  moderation?: IModeration;

  createdAt: Date;
  updatedAt: Date;
}

const postMediaSchema = new Schema<IPostMedia>(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
    type: { type: String, enum: [...MEDIA_TYPES], required: true },
    width: Number,
    height: Number,
    duration: Number,
  },
  { _id: false },
);

const moderationSchema = new Schema<IModeration>(
  {
    by: { type: Schema.Types.ObjectId, ref: 'User' },
    reason: { type: String, maxlength: 300 },
    at: Date,
  },
  { _id: false },
);

const postSchema = new Schema<IPost>(
  {
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    content: {
      type: String,
      default: '',
      trim: true,
      maxlength: [LIMITS.POST_MAX, `Posts cannot exceed ${LIMITS.POST_MAX} characters`],
    },
    media: {
      type: [postMediaSchema],
      default: [],
      validate: {
        validator: (v: unknown[]) => v.length <= LIMITS.MAX_MEDIA_PER_POST,
        message: `A post can have at most ${LIMITS.MAX_MEDIA_PER_POST} media items`,
      },
    },
    hashtags: { type: [String], default: [] },
    mentions: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    visibility: { type: String, enum: [...POST_VISIBILITIES], default: 'public' },
    repostOf: { type: Schema.Types.ObjectId, ref: 'Post' },

    likesCount: { type: Number, default: 0, min: 0 },
    commentsCount: { type: Number, default: 0, min: 0 },
    repostsCount: { type: Number, default: 0, min: 0 },
    bookmarksCount: { type: Number, default: 0, min: 0 },
    viewsCount: { type: Number, default: 0, min: 0 },
    trendingScore: { type: Number, default: 0 },

    isEdited: { type: Boolean, default: false },
    editedAt: Date,
    isPinned: { type: Boolean, default: false },
    commentsDisabled: { type: Boolean, default: false },

    status: { type: String, enum: [...CONTENT_STATUSES], default: 'active' },
    moderation: { type: moderationSchema },
  },
  { timestamps: true },
);

postSchema.pre('validate', function () {
  if (this.isModified('content')) {
    this.hashtags = extractHashtags(this.content);
  }
  const empty = this.content.trim().length === 0 && this.media.length === 0 && !this.repostOf;
  if (empty) this.invalidate('content', 'A post needs text, media, or a post to repost');
});

// Home feed + profile timeline: author IN (...), status = active, newest first
postSchema.index({ author: 1, status: 1, createdAt: -1 });
// Hashtag pages and trending hashtags
postSchema.index({ hashtags: 1, status: 1, createdAt: -1 });
// Discovery / trending feed (paginated by score, then _id)
postSchema.index({ status: 1, visibility: 1, trendingScore: -1, _id: -1 });
// Admin lists, trending-hashtag aggregation (last 24h)
postSchema.index({ createdAt: -1 });
// "Who reposted this" + quote lookups
postSchema.index({ repostOf: 1 });
// A user can plain-repost a given post only once (quote posts have text, so they're excluded)
postSchema.index(
  { author: 1, repostOf: 1 },
  { unique: true, partialFilterExpression: { repostOf: { $exists: true }, content: '' }, name: 'unique_plain_repost' },
);
// Keyword search
postSchema.index({ content: 'text' }, { name: 'post_text' });

export const Post = model<IPost>('Post', postSchema);
