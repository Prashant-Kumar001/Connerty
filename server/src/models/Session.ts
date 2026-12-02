import { Schema, model, type Types } from 'mongoose';
import { SESSION_REVOKE_REASONS, type SessionRevokeReason } from '../constants';

/**
 * One row per logged-in device. Refresh tokens are opaque random strings; only
 * their SHA-256 hash is stored, so a database leak does not yield usable tokens.
 *
 * Rotation + reuse detection: every refresh issues a new token in the same
 * `family` and marks the old row `rotatedAt`. If a rotated token is ever
 * presented again, someone stole it - the whole family is revoked.
 */
export interface ISession {
  user: Types.ObjectId;
  family: string;
  refreshTokenHash: string;
  userAgent?: string;
  ip?: string;
  lastUsedAt: Date;
  expiresAt: Date;
  rotatedAt?: Date;
  revokedAt?: Date;
  revokedReason?: SessionRevokeReason;
  createdAt: Date;
  updatedAt: Date;
}

const sessionSchema = new Schema<ISession>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    family: { type: String, required: true },
    refreshTokenHash: { type: String, required: true, unique: true },
    userAgent: { type: String, maxlength: 300 },
    ip: { type: String, maxlength: 64 },
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    rotatedAt: Date,
    revokedAt: Date,
    revokedReason: { type: String, enum: [...SESSION_REVOKE_REASONS] },
  },
  { timestamps: true },
);

// MongoDB removes expired sessions automatically.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ user: 1, revokedAt: 1, expiresAt: 1 }); // "active sessions" screen
sessionSchema.index({ family: 1 });

export const Session = model<ISession>('Session', sessionSchema);
