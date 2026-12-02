import { createHmac } from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import type { Role } from '../constants';
import { randomToken } from './crypto';

const ISSUER = 'connectly';
const AUDIENCE = 'connectly-web';

export const COOKIE = {
  ACCESS: 'access_token',
  REFRESH: 'refresh_token',
  CSRF: 'csrf_token',
} as const;

export interface AccessPayload {
  sub: string;
  sid: string;
  role: Role;
  iat: number;
  exp: number;
}

export function signAccessToken(userId: string, sessionId: string, role: Role): string {
  return jwt.sign({ sid: sessionId, role }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: env.ACCESS_TOKEN_TTL_MINUTES * 60,
  });
}

/** Throws on a bad signature, wrong algorithm/issuer/audience, or expiry. */
export function verifyAccessToken(token: string): AccessPayload {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
    issuer: ISSUER,
    audience: AUDIENCE,
  });
  if (typeof payload === 'string' || !payload.sub || typeof payload['sid'] !== 'string') {
    throw new Error('Malformed access token');
  }
  return payload as unknown as AccessPayload;
}

/** Keyed hash: a database leak alone is not enough to forge or look up a refresh token. */
export const hashRefreshToken = (token: string): string =>
  createHmac('sha256', env.JWT_REFRESH_SECRET).update(token).digest('hex');

const REFRESH_MAX_AGE_MS = env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

const baseCookie = (): CookieOptions => ({
  secure: env.isProd,
  sameSite: env.COOKIE_SAMESITE,
  ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
});

export function setAuthCookies(res: Response, tokens: { accessToken: string; refreshToken: string }): void {
  res.cookie(COOKIE.ACCESS, tokens.accessToken, {
    ...baseCookie(),
    httpOnly: true,
    path: '/',
    maxAge: env.ACCESS_TOKEN_TTL_MINUTES * 60 * 1000,
  });
  // The refresh token is only ever sent to the auth endpoints.
  res.cookie(COOKIE.REFRESH, tokens.refreshToken, {
    ...baseCookie(),
    httpOnly: true,
    path: '/api/auth',
    maxAge: REFRESH_MAX_AGE_MS,
  });
  // Readable by the SPA on purpose: it echoes this value in the X-CSRF-Token header (double-submit).
  res.cookie(COOKIE.CSRF, randomToken(24), {
    ...baseCookie(),
    httpOnly: false,
    path: '/',
    maxAge: REFRESH_MAX_AGE_MS,
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(COOKIE.ACCESS, { ...baseCookie(), httpOnly: true, path: '/' });
  res.clearCookie(COOKIE.REFRESH, { ...baseCookie(), httpOnly: true, path: '/api/auth' });
  res.clearCookie(COOKIE.CSRF, { ...baseCookie(), httpOnly: false, path: '/' });
}
