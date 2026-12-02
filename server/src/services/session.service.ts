import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { Types } from 'mongoose';
import { env } from '../config/env';
import type { SessionRevokeReason } from '../constants';
import { Session, User, type UserDocument } from '../models';
import { AppError, unauthorized } from '../utils/AppError';
import { audit } from '../utils/audit';
import { disconnectUser } from './realtime';
import { randomToken } from '../utils/crypto';
import { hashRefreshToken, signAccessToken } from '../utils/tokens';

const REFRESH_TTL_MS = env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
/** Two tabs refreshing at the same instant is normal; a replay minutes later is theft. */
const REFRESH_GRACE_MS = 10_000;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

/** Throws a descriptive 403 unless the account may use the app right now. */
export async function assertAccountActive(user: UserDocument): Promise<void> {
  if (user.status === 'active') return;

  if (user.status === 'suspended') {
    const until = user.suspension?.until;
    if (until && until.getTime() <= Date.now()) {
      // Timed suspension has elapsed - restore automatically.
      user.status = 'active';
      user.set('suspension', undefined);
      await user.save();
      return;
    }
    throw new AppError(
      403,
      until ? `Your account is suspended until ${until.toISOString().slice(0, 10)}.` : 'Your account is suspended.',
      'ACCOUNT_SUSPENDED',
      user.suspension?.reason ? { reason: user.suspension.reason } : undefined,
    );
  }
  if (user.status === 'banned') throw new AppError(403, 'This account has been banned.', 'ACCOUNT_BANNED');
  throw new AppError(403, 'This account has been deactivated.', 'ACCOUNT_DEACTIVATED');
}

/** Creates a session row and the matching token pair. `family` is reused when rotating. */
export async function createSession(
  user: UserDocument,
  req: Request,
  family: string = randomUUID(),
): Promise<TokenPair & { sessionId: string; family: string }> {
  const refreshToken = randomToken(48);
  const session = await Session.create({
    user: user._id,
    family,
    refreshTokenHash: hashRefreshToken(refreshToken),
    userAgent: req.get('user-agent')?.slice(0, 300),
    ip: req.ip,
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  });
  return {
    accessToken: signAccessToken(user.id as string, session.id as string, user.role),
    refreshToken,
    sessionId: session.id as string,
    family,
  };
}

/**
 * Refresh-token rotation with reuse detection.
 *  - every refresh retires the presented token and issues a new one;
 *  - presenting a retired token later means it leaked, so the whole device
 *    family is revoked and the user must sign in again.
 */
export async function rotateSession(refreshToken: string, req: Request) {
  const session = await Session.findOne({ refreshTokenHash: hashRefreshToken(refreshToken) });
  if (!session) throw unauthorized('Invalid session', 'INVALID_SESSION');
  if (session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
    throw unauthorized('Session expired. Please sign in again.', 'SESSION_EXPIRED');
  }

  if (session.rotatedAt) {
    if (Date.now() - session.rotatedAt.getTime() < REFRESH_GRACE_MS) {
      throw new AppError(409, 'This session was just refreshed. Retry your request.', 'REFRESH_RACE');
    }
    await revokeFamily(session.family, 'reuse_detected');
    await audit(req, 'auth.refresh_token_reuse', {
      actor: session.user,
      targetType: 'session',
      metadata: { family: session.family },
    });
    throw unauthorized('Your session was invalidated for your security. Please sign in again.', 'TOKEN_REUSE');
  }

  const user = await User.findById(session.user);
  if (!user) throw unauthorized('Invalid session', 'INVALID_SESSION');
  await assertAccountActive(user);
  if (user.passwordChangedAt && user.passwordChangedAt > session.createdAt) {
    throw unauthorized('Password changed. Please sign in again.', 'SESSION_EXPIRED');
  }

  // Atomic claim: if two requests race, exactly one wins the rotation.
  const claimed = await Session.findOneAndUpdate(
    { _id: session._id, rotatedAt: { $exists: false } },
    { $set: { rotatedAt: new Date(), lastUsedAt: new Date() } },
  );
  if (!claimed) throw new AppError(409, 'This session was just refreshed. Retry your request.', 'REFRESH_RACE');

  const tokens = await createSession(user, req, session.family);
  return { user, ...tokens };
}

export async function revokeFamily(family: string, reason: SessionRevokeReason): Promise<void> {
  await Session.updateMany(
    { family, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
}

export async function revokeAllForUser(
  userId: Types.ObjectId | string,
  reason: SessionRevokeReason,
  exceptFamily?: string,
): Promise<void> {
  await Session.updateMany(
    {
      user: userId,
      revokedAt: { $exists: false },
      ...(exceptFamily ? { family: { $ne: exceptFamily } } : {}),
    },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
  // Revoking every device also closes their live sockets; "all except this one" is left to the periodic sweep.
  if (!exceptFamily) disconnectUser(String(userId));
}

/** One entry per device: the newest, un-rotated, un-revoked session of each family. */
export async function listActiveSessions(userId: Types.ObjectId | string, currentFamily?: string) {
  const rows = await Session.find({
    user: userId,
    revokedAt: { $exists: false },
    rotatedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  })
    .sort({ lastUsedAt: -1 })
    .limit(50)
    .lean();

  return rows.map((s) => ({
    id: String(s._id),
    userAgent: s.userAgent ?? 'Unknown device',
    ip: s.ip ?? null,
    lastUsedAt: s.lastUsedAt,
    current: s.family === currentFamily,
  }));
}
