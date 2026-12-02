import type { Response } from 'express';

/** Every successful response has the shape { success: true, data, meta? }. */
export function ok<T>(res: Response, data: T, meta?: Record<string, unknown>, status = 200): Response {
  return res.status(status).json({ success: true, data, ...(meta ? { meta } : {}) });
}

export const created = <T>(res: Response, data: T): Response => ok(res, data, undefined, 201);

export const noContent = (res: Response): Response => res.status(204).end();
