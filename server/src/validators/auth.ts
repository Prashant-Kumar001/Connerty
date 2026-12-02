import { z } from 'zod';
import { LIMITS } from '../constants';
import { usernameSchema } from './common';

const COMMON_PASSWORDS = new Set([
  'password123', 'password1234', 'password12345', 'passw0rd123', 'qwertyuiop', 'qwerty12345',
  '1234567890', '12345678910', 'letmein123', 'iloveyou123', 'admin12345', 'welcome123',
  'changeme123', 'abc1234567', 'p@ssword123',
]);

/**
 * bcrypt only reads the first 72 bytes, so longer passwords would be silently
 * truncated. We reject them instead of weakening them without telling the user.
 */
export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password is too long')
  .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Password is too long (72 bytes maximum)')
  .refine(
    (v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v),
    'Password must include an uppercase letter, a lowercase letter and a number',
  )
  .refine((v) => !COMMON_PASSWORDS.has(v.toLowerCase()), 'That password is too common');

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address'));

const tokenSchema = z.string().trim().min(20).max(200);

export const registerBody = z
  .strictObject({
    name: z.string().trim().min(1, 'Name is required').max(LIMITS.NAME_MAX),
    username: usernameSchema,
    email: emailSchema,
    password: passwordSchema,
  })
  .refine((d) => !d.password.toLowerCase().includes(d.username), {
    path: ['password'],
    message: 'Password must not contain your username',
  })
  .refine((d) => !d.password.toLowerCase().includes(d.email.split('@')[0] ?? '\u0000'), {
    path: ['password'],
    message: 'Password must not contain your email name',
  });

export const loginBody = z.strictObject({
  /** Email address or username. */
  identifier: z.string().trim().toLowerCase().min(3).max(254),
  password: z.string().min(1).max(128),
  /** 6-digit authenticator code, or a recovery code. */
  totp: z.string().trim().min(6).max(16).optional(),
});

export const forgotPasswordBody = z.strictObject({ email: emailSchema });

export const resetPasswordBody = z.strictObject({ token: tokenSchema, password: passwordSchema });

export const verifyEmailBody = z.strictObject({ token: tokenSchema });

export const changePasswordBody = z
  .strictObject({
    currentPassword: z.string().min(1).max(128),
    newPassword: passwordSchema,
  })
  .refine((d) => d.currentPassword !== d.newPassword, {
    path: ['newPassword'],
    message: 'New password must be different from the current one',
  });

export const twoFactorEnableBody = z.strictObject({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') });

export const twoFactorDisableBody = z.strictObject({
  password: z.string().min(1).max(128),
  code: z.string().trim().min(6).max(16),
});

export const deactivateBody = z.strictObject({ password: z.string().min(1).max(128) });

export type RegisterInput = z.infer<typeof registerBody>;
export type LoginInput = z.infer<typeof loginBody>;
