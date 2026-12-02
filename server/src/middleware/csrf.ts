import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { forbidden } from '../utils/AppError';
import { safeEqual } from '../utils/crypto';
import { COOKIE } from '../utils/tokens';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const clientOrigin = new URL(env.CLIENT_URL).origin;

/** Pre-login endpoints have no session to hijack, so only the Origin check applies to them. */
const TOKEN_EXEMPT = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/verify-email',
]);

function originOf(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value).origin;
  } catch {
    return 'invalid';
  }
}

/**
 * Layer 1 - Origin check. A state-changing request that declares an Origin (or
 * Referer) other than our own client is rejected outright.
 */
export const originCheck: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = originOf(req.get('origin')) ?? originOf(req.get('referer'));
  if (origin && origin !== clientOrigin) {
    return next(forbidden('Cross-origin request blocked', 'CSRF_ORIGIN'));
  }
  next();
};

/**
 * Layer 2 - double-submit token. Whenever the browser would attach auth cookies
 * automatically, the request must also carry an X-CSRF-Token header that
 * matches the csrf_token cookie. Another site can make the browser send
 * cookies, but it cannot read ours to copy the value into a header.
 */
export const csrfProtection: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method) || TOKEN_EXEMPT.has(req.path)) return next();

  const usesCookieAuth = Boolean(req.cookies?.[COOKIE.ACCESS] || req.cookies?.[COOKIE.REFRESH]);
  if (!usesCookieAuth) return next(); // Bearer-token clients carry no ambient credentials.

  const cookieToken: unknown = req.cookies?.[COOKIE.CSRF];
  const headerToken = req.get('x-csrf-token');
  if (typeof cookieToken !== 'string' || !headerToken || !safeEqual(cookieToken, headerToken)) {
    return next(forbidden('Invalid or missing CSRF token', 'CSRF_TOKEN'));
  }
  next();
};
