import type { RequestHandler } from 'express';
import { env } from '../config/env';
import type { Role } from '../constants';
import { Session, User } from '../models';
import { AppError, forbidden, unauthorized } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { COOKIE, verifyAccessToken } from '../utils/tokens';

function readAccessToken(req: Parameters<RequestHandler>[0]): string | undefined {
  const cookie: unknown = req.cookies?.[COOKIE.ACCESS];
  if (typeof cookie === 'string' && cookie) return cookie;
  const header = req.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice(7).trim() || undefined;
  return undefined;
}

/**
 * Verifies a raw access token, the session behind it, and the live account
 * state. Shared by the HTTP middleware and the Socket.io handshake so both
 * enforce exactly the same rules.
 */
export async function resolveAccessToken(token: string) {
  const payload = verifyAccessToken(token); // throws TokenExpired / JsonWebToken errors

  const [user, session] = await Promise.all([
    User.findById(payload.sub),
    Session.findById(payload.sid).select('family revokedAt expiresAt').lean(),
  ]);

  if (!user || !session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
    throw unauthorized('Session is no longer valid', 'SESSION_EXPIRED');
  }
  if (user.passwordChangedAfter(payload.iat)) {
    throw unauthorized('Password changed. Please sign in again.', 'SESSION_EXPIRED');
  }
  if (user.status !== 'active') {
    // Timed suspensions lift themselves; everything else blocks the request.
    const until = user.suspension?.until;
    if (!(user.status === 'suspended' && until && until.getTime() <= Date.now())) {
      throw new AppError(
        403,
        user.status === 'banned'
          ? 'This account has been banned.'
          : user.status === 'suspended'
            ? 'Your account is suspended.'
            : 'This account has been deactivated.',
        `ACCOUNT_${user.status.toUpperCase()}`,
      );
    }
    user.status = 'active';
    user.set('suspension', undefined);
    await user.save();
  }

  return { user, sessionId: payload.sid, family: session.family };
}

async function resolve(req: Parameters<RequestHandler>[0]): Promise<void> {
  const token = readAccessToken(req);
  if (!token) throw unauthorized();
  const { user, sessionId, family } = await resolveAccessToken(token);
  req.user = user;
  req.sessionId = sessionId;
  req.sessionFamily = family;
}

/** Requires a valid session. */
export const authenticate: RequestHandler = asyncHandler(async (req, _res, next) => {
  await resolve(req);
  next();
});

/** Attaches `req.user` when a valid session exists, but lets anonymous visitors through. */
export const optionalAuth: RequestHandler = asyncHandler(async (req, _res, next) => {
  if (readAccessToken(req)) {
    try {
      await resolve(req);
    } catch {
      /* an expired or invalid token simply means "anonymous" here */
    }
  }
  next();
});

/**
 * Role check. The role is read from the database on every request (not from
 * the JWT), so demoting an admin takes effect immediately.
 */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden('You do not have access to this area', 'FORBIDDEN_ROLE'));
    next();
  };

export const requireAdmin = requireRole('admin');
export const requireStaff = requireRole('admin', 'moderator');

/** Blocks unverified emails from creating content, when verification is enforced. */
export const requireVerifiedEmail: RequestHandler = (req, _res, next) => {
  if (env.requireEmailVerification && req.user && !req.user.emailVerified) {
    return next(new AppError(403, 'Please verify your email address first.', 'EMAIL_NOT_VERIFIED'));
  }
  next();
};
