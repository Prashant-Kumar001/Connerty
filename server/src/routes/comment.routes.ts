import { Router } from 'express';
import * as c from '../controllers/comment.controller';
import { authenticate, optionalAuth } from '../middleware/auth';
import { writeLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { cursorQuery, idParam } from '../validators/common';
import { updateCommentBody } from '../validators/post';

const router = Router();

router.get('/:id/replies', optionalAuth, validate({ params: idParam, query: cursorQuery }), c.listReplies);
router.patch('/:id', authenticate, writeLimiter, validate({ params: idParam, body: updateCommentBody }), c.updateComment);
router.delete('/:id', authenticate, validate({ params: idParam }), c.deleteComment);
router.post('/:id/like', authenticate, validate({ params: idParam }), c.likeComment);
router.delete('/:id/like', authenticate, validate({ params: idParam }), c.unlikeComment);

export default router;
