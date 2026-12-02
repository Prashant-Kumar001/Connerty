import { z } from 'zod';
import {
  LIMITS,
  MEDIA_TYPES,
  POST_VISIBILITIES,
  REPORT_REASONS,
  REPORT_TARGETS,
} from '../constants';
import { cursorQuery, objectId, searchTerm } from './common';

const mediaItem = z.strictObject({
  url: z.url().max(500),
  publicId: z.string().min(1).max(300),
  type: z.enum(MEDIA_TYPES),
  width: z.number().int().positive().max(20_000).optional(),
  height: z.number().int().positive().max(20_000).optional(),
  duration: z.number().positive().max(36_000).optional(),
});

const postText = z.string().trim().max(LIMITS.POST_MAX, `Posts cannot exceed ${LIMITS.POST_MAX} characters`);

/** A post is up to 10 images OR a single video - never a mix. */
const mediaList = z
  .array(mediaItem)
  .max(LIMITS.MAX_MEDIA_PER_POST)
  .refine(
    (items) => !items.some((m) => m.type === 'video') || items.length === 1,
    'A post can contain either up to 10 images or a single video',
  );

export const createPostBody = z
  .strictObject({
    content: postText.default(''),
    media: mediaList.default([]),
    visibility: z.enum(POST_VISIBILITIES).optional(),
    commentsDisabled: z.boolean().optional(),
  })
  .refine((d) => d.content.length > 0 || d.media.length > 0, {
    path: ['content'],
    message: 'Write something or attach media',
  });

export const updatePostBody = z
  .strictObject({
    content: postText,
    visibility: z.enum(POST_VISIBILITIES),
    commentsDisabled: z.boolean(),
  })
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'Nothing to update');

export const repostBody = z.strictObject({ content: postText.optional() });

export const feedQuery = cursorQuery.extend({
  type: z.enum(['following', 'trending']).default('following'),
});

export const searchPostsQuery = cursorQuery.extend({ q: searchTerm });

export const hashtagParam = z.object({
  tag: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[\p{L}\p{N}_]{1,50}$/u, 'Invalid hashtag'),
});

export const usernameTimelineParam = z.object({ username: z.string().trim().toLowerCase().min(3).max(20) });

// ── comments ────────────────────────────────────────────────
const commentText = z
  .string()
  .trim()
  .min(1, 'Comment cannot be empty')
  .max(LIMITS.COMMENT_MAX, `Comments cannot exceed ${LIMITS.COMMENT_MAX} characters`);

export const createCommentBody = z.strictObject({ content: commentText, parentId: objectId.optional() });
export const updateCommentBody = z.strictObject({ content: commentText });

// ── reports ─────────────────────────────────────────────────
export const createReportBody = z.strictObject({
  targetType: z.enum(REPORT_TARGETS),
  target: objectId,
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(LIMITS.REPORT_DETAILS_MAX).optional(),
});

// ── notifications ───────────────────────────────────────────
export const markReadBody = z.strictObject({
  ids: z.array(objectId).max(100).optional(),
  all: z.boolean().optional(),
}).refine((d) => d.all === true || (d.ids?.length ?? 0) > 0, 'Provide ids or all: true');

export type CreatePostInput = z.infer<typeof createPostBody>;
