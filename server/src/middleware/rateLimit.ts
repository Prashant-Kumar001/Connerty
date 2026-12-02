import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

interface LimiterOptions {
  windowMs: number;
  limit: number;
  message: string;
  skipSuccessfulRequests?: boolean;
}

const make = ({ windowMs, limit, message, skipSuccessfulRequests = false }: LimiterOptions) =>
  rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, error: { code: 'RATE_LIMITED', message } },
  });

/** Every API request, per IP. */
export const globalLimiter = make({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_MAX,
  message: 'Too many requests. Please slow down.',
});

/** Registration, password reset and other unauthenticated auth actions. */
export const authLimiter = make({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.AUTH_RATE_LIMIT_MAX,
  message: 'Too many attempts. Please try again later.',
});

/** Login: only failed attempts count, so normal users are never throttled. */
export const loginLimiter = make({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.AUTH_RATE_LIMIT_MAX,
  message: 'Too many failed login attempts. Please try again later.',
  skipSuccessfulRequests: true,
});

/** Creating posts, comments, reports, follows. */
export const writeLimiter = make({
  windowMs: 60 * 1000,
  limit: env.WRITE_RATE_LIMIT_MAX,
  message: "You're doing that too fast. Please wait a moment.",
});

export const uploadLimiter = make({
  windowMs: 10 * 60 * 1000,
  limit: 40,
  message: 'Upload limit reached. Please try again in a few minutes.',
});

export const searchLimiter = make({
  windowMs: 60 * 1000,
  limit: 90,
  message: 'Too many searches. Please slow down.',
});
