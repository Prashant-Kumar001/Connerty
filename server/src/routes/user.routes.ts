import { Router } from 'express';
import { z } from 'zod';
import * as users from '../controllers/user.controller';
import { getUserPosts } from '../controllers/post.controller';
import { authenticate, optionalAuth } from '../middleware/auth';
import { searchLimiter, uploadLimiter, writeLimiter } from '../middleware/rateLimit';
import { upload } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { cursorQuery, idParam } from '../validators/common';
import { feedQuery } from '../validators/post';
import {
  followerIdParam,
  suggestionsQuery,
  updateProfileBody,
  userSearchQuery,
  usernameParam,
} from '../validators/user';

const router = Router();

// Fixed paths first, so "/search" and "/me" are never read as a :username.
router.get('/search', optionalAuth, searchLimiter, validate({ query: userSearchQuery }), users.searchUsers);
router.get('/suggestions', authenticate, validate({ query: suggestionsQuery }), users.getSuggestions);

router.patch('/me', authenticate, validate({ body: updateProfileBody }), users.updateProfile);
router.post('/me/avatar', authenticate, uploadLimiter, upload.single('file'), users.uploadAvatar);
router.post('/me/cover', authenticate, uploadLimiter, upload.single('file'), users.uploadCover);
router.delete(
  '/me/images/:field',
  authenticate,
  validate({ params: z.object({ field: z.enum(['avatar', 'cover']) }) }),
  users.removeImage,
);

router.get('/me/follow-requests', authenticate, users.listFollowRequests);
router.post('/me/follow-requests/:followerId/accept', authenticate, validate({ params: followerIdParam }), users.acceptFollowRequest);
router.delete('/me/follow-requests/:followerId', authenticate, validate({ params: followerIdParam }), users.declineFollowRequest);
router.get('/me/blocked', authenticate, users.listBlocked);

router.post('/:id/follow', authenticate, writeLimiter, validate({ params: idParam }), users.follow);
router.delete('/:id/follow', authenticate, validate({ params: idParam }), users.unfollow);
router.post('/:id/block', authenticate, writeLimiter, validate({ params: idParam }), users.blockUser);
router.delete('/:id/block', authenticate, validate({ params: idParam }), users.unblockUser);

router.get('/:username', optionalAuth, validate({ params: usernameParam }), users.getProfile);
router.get('/:username/followers', optionalAuth, validate({ params: usernameParam, query: cursorQuery }), users.getFollowers);
router.get('/:username/following', optionalAuth, validate({ params: usernameParam, query: cursorQuery }), users.getFollowing);
router.get(
  '/:username/posts',
  optionalAuth,
  validate({
    params: usernameParam,
    query: feedQuery.pick({ cursor: true, limit: true }).extend({ tab: z.enum(['posts', 'media']).default('posts') }),
  }),
  getUserPosts,
);

export default router;
