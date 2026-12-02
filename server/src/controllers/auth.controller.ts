import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { env } from '../config/env';
import { SECURITY } from '../constants';
import { Session, User, type UserDocument } from '../models';
import {
  assertAccountActive,
  createSession,
  listActiveSessions,
  revokeAllForUser,
  revokeFamily,
  rotateSession,
} from '../services/session.service';
import { sendPasswordResetEmail, sendSecurityAlertEmail, sendVerificationEmail } from '../services/email.service';
import {
  generateRecoveryCodes,
  generateTotpSetup,
  hashRecoveryCode,
  verifyTotp,
} from '../services/twofactor.service';
import { AppError, badRequest, conflict, notFound, unauthorized } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { audit } from '../utils/audit';
import { decrypt, encrypt, randomToken, sha256 } from '../utils/crypto';
import { created, noContent, ok } from '../utils/response';
import { clearAuthCookies, COOKIE, hashRefreshToken, setAuthCookies } from '../utils/tokens';
import type { LoginInput, RegisterInput } from '../validators/auth';

/** Compared against when the account doesn't exist, so response time doesn't reveal that. */
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', env.BCRYPT_ROUNDS);

const invalidCredentials = () => unauthorized('Incorrect email/username or password', 'INVALID_CREDENTIALS');

const SENSITIVE_SELECT =
  '+password +failedLoginAttempts +lockUntil +twoFactor.secretEncrypted +twoFactor.recoveryCodeHashes';

async function issueSession(user: UserDocument, req: Request, res: Response, family?: string) {
  const tokens = await createSession(user, req, family);
  setAuthCookies(res, tokens);
  return tokens;
}

async function issueEmailVerification(user: UserDocument): Promise<void> {
  const token = randomToken(32);
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        emailVerificationTokenHash: sha256(token),
        emailVerificationExpires: new Date(Date.now() + SECURITY.EMAIL_VERIFICATION_TTL_MS),
      },
    },
  );
  await sendVerificationEmail(user, token);
}

/** Counts a failed attempt and locks the account once the threshold is reached. */
async function registerFailedLogin(user: UserDocument, req: Request, reason: string): Promise<void> {
  const updated = await User.findByIdAndUpdate(user._id, { $inc: { failedLoginAttempts: 1 } }, { returnDocument: 'after' }).select(
    '+failedLoginAttempts',
  );
  await audit(req, 'auth.login_failed', { actor: user._id, targetType: 'user', target: user._id, metadata: { reason } });

  if (updated && updated.failedLoginAttempts >= SECURITY.MAX_LOGIN_ATTEMPTS) {
    await User.updateOne(
      { _id: user._id },
      { $set: { lockUntil: new Date(Date.now() + SECURITY.LOCK_DURATION_MS), failedLoginAttempts: 0 } },
    );
    await audit(req, 'auth.account_locked', { actor: user._id, targetType: 'user', target: user._id });
    void sendSecurityAlertEmail(
      user,
      `Your account was temporarily locked for ${SECURITY.LOCK_DURATION_MS / 60000} minutes after too many failed sign-in attempts.`,
    );
  }
}

/** Accepts a 6-digit authenticator code or a single-use recovery code. */
async function verifySecondFactor(user: UserDocument, code: string): Promise<boolean> {
  const secretEncrypted = user.twoFactor.secretEncrypted;
  if (/^\d{6}$/.test(code)) {
    return secretEncrypted ? verifyTotp(decrypt(secretEncrypted), code, user.email) : false;
  }
  const hash = hashRecoveryCode(code);
  if (!user.twoFactor.recoveryCodeHashes.includes(hash)) return false;
  // Atomic: a recovery code can only ever be consumed once, even with parallel requests.
  const result = await User.updateOne(
    { _id: user._id, 'twoFactor.recoveryCodeHashes': hash },
    { $pull: { 'twoFactor.recoveryCodeHashes': hash } },
  );
  return result.modifiedCount === 1;
}

// ── Registration & login ────────────────────────────────────

export const register = asyncHandler(async (req, res) => {
  const { name, username, email, password } = req.body as RegisterInput;

  const [usernameTaken, emailTaken] = await Promise.all([
    User.exists({ username }),
    User.exists({ email }),
  ]);
  if (usernameTaken) throw conflict('That username is taken', 'USERNAME_TAKEN');
  if (emailTaken) throw conflict('An account with that email already exists', 'EMAIL_TAKEN');

  const user = await User.create({ name, username, email, password });
  await issueEmailVerification(user);
  await issueSession(user, req, res);
  await audit(req, 'auth.register', { actor: user._id, targetType: 'user', target: user._id });

  created(res, { user: user.toJSON() });
});

export const login = asyncHandler(async (req, res) => {
  const { identifier, password, totp } = req.body as LoginInput;

  const user = await User.findOne(identifier.includes('@') ? { email: identifier } : { username: identifier }).select(
    SENSITIVE_SELECT,
  );

  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    await audit(req, 'auth.login_failed', { metadata: { reason: 'unknown_account' } });
    throw invalidCredentials();
  }

  if (user.isLocked()) {
    const minutes = Math.max(1, Math.ceil(((user.lockUntil?.getTime() ?? 0) - Date.now()) / 60000));
    throw new AppError(
      429,
      `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      'ACCOUNT_LOCKED',
    );
  }

  if (!(await user.comparePassword(password))) {
    await registerFailedLogin(user, req, 'bad_password');
    throw invalidCredentials();
  }

  // Account state is only revealed to someone who knows the password.
  const wasDeactivated = user.status === 'deactivated';
  if (!wasDeactivated) await assertAccountActive(user);

  if (user.twoFactor.enabled) {
    if (!totp) return ok(res, { requiresTwoFactor: true }); // 200: the password step succeeded
    if (!(await verifySecondFactor(user, totp))) {
      await registerFailedLogin(user, req, 'bad_2fa_code');
      throw unauthorized('Invalid authentication code', 'INVALID_2FA');
    }
  }

  // Signing in again reactivates a self-deactivated account - but only once every factor has passed.
  if (wasDeactivated) {
    user.status = 'active';
    await user.save();
    await audit(req, 'auth.reactivated', { actor: user._id });
  }

  await User.updateOne(
    { _id: user._id },
    { $set: { failedLoginAttempts: 0, lastLoginAt: new Date() }, $unset: { lockUntil: 1 } },
  );
  await issueSession(user, req, res);
  await audit(req, 'auth.login', { actor: user._id, targetType: 'user', target: user._id });

  ok(res, { user: user.toJSON() });
});

export const refresh = asyncHandler(async (req, res) => {
  const token: unknown = req.cookies?.[COOKIE.REFRESH];
  if (typeof token !== 'string' || !token) throw unauthorized('No session', 'NO_SESSION');

  try {
    const { user, ...tokens } = await rotateSession(token, req);
    setAuthCookies(res, tokens);
    ok(res, { user: user.toJSON() });
  } catch (err) {
    // A dead session should also clear the browser's cookies (but not on a harmless race).
    if (err instanceof AppError && err.code !== 'REFRESH_RACE') clearAuthCookies(res);
    throw err;
  }
});

export const logout = asyncHandler(async (req, res) => {
  const token: unknown = req.cookies?.[COOKIE.REFRESH];
  if (typeof token === 'string' && token) {
    const session = await Session.findOne({ refreshTokenHash: hashRefreshToken(token) }).select('family user').lean();
    if (session) {
      await revokeFamily(session.family, 'logout');
      await audit(req, 'auth.logout', { actor: session.user });
    }
  }
  clearAuthCookies(res);
  noContent(res);
});

export const logoutAll = asyncHandler(async (req, res) => {
  await revokeAllForUser(req.user!._id, 'logout_all');
  await audit(req, 'auth.logout_all');
  clearAuthCookies(res);
  noContent(res);
});

export const me = asyncHandler(async (req, res) => {
  ok(res, { user: req.user!.toJSON() });
});

// ── Email verification ──────────────────────────────────────

export const verifyEmail = asyncHandler(async (req, res) => {
  const { token } = req.body as { token: string };
  const user = await User.findOne({
    emailVerificationTokenHash: sha256(token),
    emailVerificationExpires: { $gt: new Date() },
  });
  if (!user) throw badRequest('This verification link is invalid or has expired', 'INVALID_TOKEN');

  await User.updateOne(
    { _id: user._id },
    {
      $set: { emailVerified: true },
      $unset: { emailVerificationTokenHash: 1, emailVerificationExpires: 1 },
    },
  );
  await audit(req, 'auth.email_verified', { actor: user._id });
  ok(res, { verified: true });
});

export const resendVerification = asyncHandler(async (req, res) => {
  if (req.user!.emailVerified) throw badRequest('Your email is already verified', 'ALREADY_VERIFIED');
  await issueEmailVerification(req.user!);
  ok(res, { sent: true });
});

// ── Password reset / change ─────────────────────────────────

export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body as { email: string };
  const user = await User.findOne({ email, status: { $in: ['active', 'deactivated'] } });

  if (user) {
    const token = randomToken(32);
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          passwordResetTokenHash: sha256(token),
          passwordResetExpires: new Date(Date.now() + SECURITY.PASSWORD_RESET_TTL_MS),
        },
      },
    );
    await sendPasswordResetEmail(user, token);
    await audit(req, 'auth.password_reset_requested', { actor: user._id });
  }
  // Identical response whether or not the email exists - no account enumeration.
  ok(res, { message: 'If an account exists for that email, a reset link is on its way.' });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body as { token: string; password: string };
  const user = await User.findOne({
    passwordResetTokenHash: sha256(token),
    passwordResetExpires: { $gt: new Date() },
  }).select('+password');
  if (!user) throw badRequest('This reset link is invalid or has expired', 'INVALID_TOKEN');

  if (password.toLowerCase().includes(user.username)) {
    throw badRequest('Password must not contain your username', 'WEAK_PASSWORD');
  }

  user.password = password; // hashed by the pre-save hook, which also stamps passwordChangedAt
  user.set('passwordResetTokenHash', undefined);
  user.set('passwordResetExpires', undefined);
  user.failedLoginAttempts = 0;
  user.set('lockUntil', undefined);
  await user.save();

  await revokeAllForUser(user._id, 'password_change');
  await audit(req, 'auth.password_reset', { actor: user._id });
  void sendSecurityAlertEmail(user, 'Your password was just changed using a reset link.');
  ok(res, { reset: true });
});

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body as { currentPassword: string; newPassword: string };
  const user = await User.findById(req.user!._id).select('+password');
  if (!user) throw unauthorized();

  if (!(await user.comparePassword(currentPassword))) {
    await audit(req, 'auth.password_change_failed');
    throw new AppError(400, 'Your current password is incorrect', 'INVALID_CREDENTIALS');
  }
  if (newPassword.toLowerCase().includes(user.username)) {
    throw badRequest('Password must not contain your username', 'WEAK_PASSWORD');
  }

  user.password = newPassword;
  await user.save();

  // Every device is signed out, then this one gets a brand-new session so the user stays logged in here.
  await revokeAllForUser(user._id, 'password_change');
  await issueSession(user, req, res);
  await audit(req, 'auth.password_changed');
  void sendSecurityAlertEmail(user, 'Your password was just changed.');
  ok(res, { changed: true });
});

// ── Sessions ────────────────────────────────────────────────

export const getSessions = asyncHandler(async (req, res) => {
  ok(res, { sessions: await listActiveSessions(req.user!._id, req.sessionFamily) });
});

export const revokeSession = asyncHandler(async (req, res) => {
  const session = await Session.findOne({ _id: req.params['id'], user: req.user!._id }).select('family').lean();
  if (!session) throw notFound('Session not found');
  await revokeFamily(session.family, 'logout');
  await audit(req, 'auth.session_revoked', { targetType: 'session', target: String(session._id) });
  noContent(res);
});

// ── Two-factor authentication ───────────────────────────────

export const twoFactorSetup = asyncHandler(async (req, res) => {
  if (req.user!.twoFactor.enabled) throw conflict('Two-factor authentication is already enabled', 'ALREADY_ENABLED');
  const setup = await generateTotpSetup(req.user!.email);
  // Stored encrypted but not active until the user proves they can generate a code.
  await User.updateOne({ _id: req.user!._id }, { $set: { 'twoFactor.secretEncrypted': encrypt(setup.secretBase32) } });
  ok(res, { secret: setup.secretBase32, otpauthUrl: setup.otpauthUrl, qrCode: setup.qrDataUrl });
});

export const twoFactorEnable = asyncHandler(async (req, res) => {
  const { code } = req.body as { code: string };
  const user = await User.findById(req.user!._id).select('+twoFactor.secretEncrypted');
  if (!user) throw unauthorized();
  if (user.twoFactor.enabled) throw conflict('Two-factor authentication is already enabled', 'ALREADY_ENABLED');
  if (!user.twoFactor.secretEncrypted) throw badRequest('Start the setup first', 'SETUP_REQUIRED');

  if (!verifyTotp(decrypt(user.twoFactor.secretEncrypted), code, user.email)) {
    throw badRequest('That code is not correct. Check your authenticator app and try again.', 'INVALID_2FA');
  }

  const { plain, hashes } = generateRecoveryCodes();
  await User.updateOne(
    { _id: user._id },
    { $set: { 'twoFactor.enabled': true, 'twoFactor.recoveryCodeHashes': hashes } },
  );
  await audit(req, '2fa.enabled');
  void sendSecurityAlertEmail(user, 'Two-factor authentication was turned on for your account.');
  // The only time the recovery codes are ever shown.
  ok(res, { enabled: true, recoveryCodes: plain });
});

export const twoFactorDisable = asyncHandler(async (req, res) => {
  const { password, code } = req.body as { password: string; code: string };
  const user = await User.findById(req.user!._id).select(SENSITIVE_SELECT);
  if (!user) throw unauthorized();
  if (!user.twoFactor.enabled) throw badRequest('Two-factor authentication is not enabled', 'NOT_ENABLED');

  if (!(await user.comparePassword(password))) throw new AppError(400, 'Your password is incorrect', 'INVALID_CREDENTIALS');
  if (!(await verifySecondFactor(user, code))) throw badRequest('Invalid authentication code', 'INVALID_2FA');

  await User.updateOne(
    { _id: user._id },
    {
      $set: { 'twoFactor.enabled': false, 'twoFactor.recoveryCodeHashes': [] },
      $unset: { 'twoFactor.secretEncrypted': 1 },
    },
  );
  await audit(req, '2fa.disabled');
  void sendSecurityAlertEmail(user, 'Two-factor authentication was turned off for your account.');
  ok(res, { enabled: false });
});

export const deactivate = asyncHandler(async (req, res) => {
  const { password } = req.body as { password: string };
  const user = await User.findById(req.user!._id).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    throw new AppError(400, 'Your password is incorrect', 'INVALID_CREDENTIALS');
  }
  user.status = 'deactivated';
  await user.save();
  await revokeAllForUser(user._id, 'account_disabled');
  await audit(req, 'auth.deactivated');
  clearAuthCookies(res);
  noContent(res);
});
