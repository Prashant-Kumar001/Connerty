import type { Request } from 'express';
import { Types } from 'mongoose';
import { logger } from '../config/logger';
import { AuditLog } from '../models';

type IdLike = Types.ObjectId | string;

const toId = (v?: IdLike): Types.ObjectId | undefined =>
  v === undefined ? undefined : typeof v === 'string' ? new Types.ObjectId(v) : v;

interface AuditOptions {
  actor?: IdLike;
  targetType?: string;
  target?: IdLike;
  metadata?: Record<string, unknown>;
}

/**
 * Records a security or admin event. Never throws: an audit failure must not
 * break the user's request, but it is logged loudly.
 */
export async function audit(req: Request | undefined, action: string, opts: AuditOptions = {}): Promise<void> {
  try {
    const actor = toId(opts.actor ?? req?.user?._id);
    const target = toId(opts.target);
    await AuditLog.create({
      action,
      ...(actor ? { actor } : {}),
      ...(opts.targetType ? { targetType: opts.targetType } : {}),
      ...(target ? { target } : {}),
      ...(opts.metadata ? { metadata: opts.metadata } : {}),
      ...(req?.ip ? { ip: req.ip } : {}),
      ...(req?.get('user-agent') ? { userAgent: req.get('user-agent')!.slice(0, 300) } : {}),
    });
  } catch (err) {
    logger.error({ err, action }, 'Failed to write audit log');
  }
}
