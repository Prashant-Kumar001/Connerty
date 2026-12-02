import { Router } from 'express';
import * as a from '../controllers/admin.controller';
import { authenticate, requireAdmin, requireStaff } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  adminUpdateUserBody,
  auditQuery,
  banBody,
  contentStatusBody,
  listPostsQuery,
  listReportsQuery,
  listUsersQuery,
  resolveReportBody,
  restoreBody,
  suspendBody,
} from '../validators/admin';
import { idParam } from '../validators/common';

const router = Router();

// Everything below requires a signed-in admin or moderator. The role is re-checked
// against the database on each request, so a demotion takes effect immediately.
router.use(authenticate, requireStaff);

router.get('/stats', a.getStats);

// Users
router.get('/users', validate({ query: listUsersQuery }), a.listUsers);
router.get('/users/:id', validate({ params: idParam }), a.getUser);
router.patch('/users/:id', requireAdmin, validate({ params: idParam, body: adminUpdateUserBody }), a.updateUser);
router.post('/users/:id/suspend', validate({ params: idParam, body: suspendBody }), a.suspend);
router.post('/users/:id/ban', requireAdmin, validate({ params: idParam, body: banBody }), a.ban);
router.post('/users/:id/restore', validate({ params: idParam, body: restoreBody }), a.restore);
router.post('/users/:id/force-logout', validate({ params: idParam }), a.forceLogout);
router.post('/users/:id/reset-2fa', requireAdmin, validate({ params: idParam }), a.resetTwoFactor);

// Content
router.get('/posts', validate({ query: listPostsQuery }), a.listPosts);
router.patch('/posts/:id/status', validate({ params: idParam, body: contentStatusBody }), a.setPostStatus);
router.delete('/posts/:id', requireAdmin, validate({ params: idParam }), a.hardDeletePost);
router.patch('/comments/:id/status', validate({ params: idParam, body: contentStatusBody }), a.setCommentStatus);
router.delete('/comments/:id', requireAdmin, validate({ params: idParam }), a.hardDeleteComment);

// Reports
router.get('/reports', validate({ query: listReportsQuery }), a.listReports);
router.patch('/reports/:id', validate({ params: idParam, body: resolveReportBody }), a.resolveReport);

// Audit trail (administrators only)
router.get('/audit-logs', requireAdmin, validate({ query: auditQuery }), a.listAuditLogs);

export default router;
