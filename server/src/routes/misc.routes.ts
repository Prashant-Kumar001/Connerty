import { Router } from 'express';
import { z } from 'zod';
import { uploadMedia } from '../controllers/media.controller';
import * as n from '../controllers/notification.controller';
import { createReport } from '../controllers/report.controller';
import { authenticate, requireVerifiedEmail } from '../middleware/auth';
import { uploadLimiter, writeLimiter } from '../middleware/rateLimit';
import { upload } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { cursorQuery, idParam } from '../validators/common';
import { createReportBody, markReadBody } from '../validators/post';

export const mediaRouter = Router();
mediaRouter.post(
  '/',
  authenticate,
  requireVerifiedEmail,
  uploadLimiter,
  validate({ query: z.object({ purpose: z.enum(['post', 'message']).default('post') }) }),
  upload.array('files', 10),
  uploadMedia,
);

export const notificationRouter = Router();
notificationRouter.use(authenticate);
notificationRouter.get(
  '/',
  validate({ query: cursorQuery.extend({ unread: z.enum(['true', 'false']).optional() }) }),
  n.listNotifications,
);
notificationRouter.get('/unread-count', n.unreadCount);
notificationRouter.post('/read', validate({ body: markReadBody }), n.markRead);
notificationRouter.delete('/:id', validate({ params: idParam }), n.deleteNotification);

export const reportRouter = Router();
reportRouter.post('/', authenticate, writeLimiter, validate({ body: createReportBody }), createReport);
