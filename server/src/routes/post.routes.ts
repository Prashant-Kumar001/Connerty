import { Router } from "express";
import * as c from "../controllers/post.controller";
import * as comments from "../controllers/comment.controller";
import {
  authenticate,
  optionalAuth,
  requireVerifiedEmail,
} from "../middleware/auth";
import { searchLimiter, writeLimiter } from "../middleware/rateLimit";
import { validate } from "../middleware/validate";
import { cursorQuery, idParam } from "../validators/common";
import {
  createCommentBody,
  createPostBody,
  feedQuery,
  hashtagParam,
  repostBody,
  searchPostsQuery,
  updatePostBody,
} from "../validators/post";
import { z } from "zod";

const router = Router();

// Collections and search (fixed paths before "/:id")
router.get("/feed", optionalAuth, validate({ query: feedQuery }), c.getFeed);
router.get('/reels', optionalAuth, validate({ query: cursorQuery }), c.getReels);
router.get(
  "/bookmarks",
  authenticate,
  validate({ query: cursorQuery }),
  c.getBookmarks,
);
router.get(
  "/search",
  optionalAuth,
  searchLimiter,
  validate({ query: searchPostsQuery }),
  c.searchPosts,
);
router.get("/hashtags/trending", c.getTrendingHashtags);
router.get(
  "/hashtags/suggest",
  searchLimiter,
  validate({ query: z.object({ q: z.string().trim().max(50).default("") }) }),
  c.suggestHashtags,
);
router.get(
  "/hashtag/:tag",
  optionalAuth,
  validate({ params: hashtagParam, query: cursorQuery }),
  c.getHashtagPosts,
);

// Posts
router.post(
  "/",
  authenticate,
  requireVerifiedEmail,
  writeLimiter,
  validate({ body: createPostBody }),
  c.createPost,
);
router.get("/:id", optionalAuth, validate({ params: idParam }), c.getPost);
router.patch(
  "/:id",
  authenticate,
  writeLimiter,
  validate({ params: idParam, body: updatePostBody }),
  c.updatePost,
);
router.delete(
  "/:id",
  authenticate,
  validate({ params: idParam }),
  c.deletePost,
);
router.put(
  "/:id/pin",
  authenticate,
  validate({ params: idParam }),
  c.togglePin,
);

// Engagement
router.post(
  "/:id/like",
  authenticate,
  validate({ params: idParam }),
  c.likePost,
);
router.delete(
  "/:id/like",
  authenticate,
  validate({ params: idParam }),
  c.unlikePost,
);
router.post(
  "/:id/bookmark",
  authenticate,
  validate({ params: idParam }),
  c.bookmarkPost,
);
router.delete(
  "/:id/bookmark",
  authenticate,
  validate({ params: idParam }),
  c.unbookmarkPost,
);
router.post(
  "/:id/repost",
  authenticate,
  requireVerifiedEmail,
  writeLimiter,
  validate({ params: idParam, body: repostBody }),
  c.repostPost,
);
router.delete(
  "/:id/repost",
  authenticate,
  validate({ params: idParam }),
  c.unrepostPost,
);

// Comments on a post
router.get(
  "/:id/comments",
  optionalAuth,
  validate({ params: idParam, query: cursorQuery }),
  comments.listComments,
);
router.post(
  "/:id/comments",
  authenticate,
  requireVerifiedEmail,
  writeLimiter,
  validate({ params: idParam, body: createCommentBody }),
  comments.createComment,
);

export default router;
