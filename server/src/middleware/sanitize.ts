import type { RequestHandler } from 'express';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 10;

function clean(value: unknown, depth = 0): void {
  if (depth > MAX_DEPTH || value === null || typeof value !== 'object') return;
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    // "$ne", "$gt", "a.b" are Mongo operators / paths; "__proto__" is prototype pollution.
    if (key.startsWith('$') || key.includes('.') || FORBIDDEN_KEYS.has(key)) {
      delete obj[key];
      continue;
    }
    clean(obj[key], depth + 1);
  }
}

/**
 * First line of defence against NoSQL operator injection ({"email": {"$ne": null}})
 * and prototype pollution. Zod's strict string/object schemas are the second.
 */
export const sanitizeInput: RequestHandler = (req, _res, next) => {
  clean(req.body);
  clean(req.query);
  clean(req.params);
  next();
};
