import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  CONTENT_STATUSES,
  REPORT_ACTIONS,
  REPORT_STATUSES,
  REPORT_TARGETS,
  ROLES,
} from '../constants';
import { objectId, pageQuery } from './common';

const reason = z.string().trim().min(3, 'Please give a reason').max(300);

export const listUsersQuery = pageQuery.extend({
  search: z.string().trim().max(50).optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(ACCOUNT_STATUSES).optional(),
});

export const adminUpdateUserBody = z
  .strictObject({ role: z.enum(ROLES), isVerified: z.boolean() })
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'Nothing to update');

export const suspendBody = z.strictObject({
  reason,
  /** Omit for an indefinite suspension. */
  days: z.number().int().min(1).max(365).optional(),
});

export const banBody = z.strictObject({ reason });

export const restoreBody = z.strictObject({ note: z.string().trim().max(300).optional() });

export const listPostsQuery = pageQuery.extend({
  status: z.enum(CONTENT_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
  authorId: objectId.optional(),
});

export const contentStatusBody = z.strictObject({
  status: z.enum(CONTENT_STATUSES),
  reason: z.string().trim().max(300).optional(),
});

export const listReportsQuery = pageQuery.extend({
  status: z.enum(REPORT_STATUSES).optional(),
  targetType: z.enum(REPORT_TARGETS).optional(),
});

export const resolveReportBody = z.strictObject({
  status: z.enum(REPORT_STATUSES),
  actionTaken: z.enum(REPORT_ACTIONS).optional(),
  resolutionNote: z.string().trim().max(500).optional(),
  /** Used with actionTaken = user_suspended. */
  suspendDays: z.number().int().min(1).max(365).optional(),
});

export const auditQuery = pageQuery.extend({
  action: z.string().trim().max(100).optional(),
  actorId: objectId.optional(),
});
