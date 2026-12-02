import 'dotenv/config';
import { z } from 'zod';

/** Treat `KEY=` (empty string) the same as the variable being absent. */
const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalString = z.preprocess(emptyToUndefined, z.string().trim().optional());

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const secret = (name: string) =>
  z
    .string({ error: `${name} is required` })
    .min(32, `${name} must be at least 32 characters`)
    .refine(
      (v) => !v.toLowerCase().includes('change-me'),
      `${name} still has the placeholder value from .env.example - generate a real one`,
    );

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    CLIENT_URL: z.url({ error: 'CLIENT_URL must be a valid URL' }),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),

    MONGODB_URI: z
      .string({ error: 'MONGODB_URI is required' })
      .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must start with mongodb:// or mongodb+srv://'),

    JWT_ACCESS_SECRET: secret('JWT_ACCESS_SECRET'),
    JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET'),
    ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
    /** Unverified users can browse but not post/comment/message. Defaults to on in production. */
    REQUIRE_EMAIL_VERIFICATION: z.enum(['true', 'false']).optional(),
    ENCRYPTION_KEY: z
      .string({ error: 'ENCRYPTION_KEY is required' })
      .regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)'),

    COOKIE_DOMAIN: optionalString,
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),

    CLOUDINARY_CLOUD_NAME: optionalString,
    CLOUDINARY_API_KEY: optionalString,
    CLOUDINARY_API_SECRET: optionalString,
    CLOUDINARY_FOLDER: z.string().trim().min(1).default('connectly'),
    MAX_IMAGE_SIZE_MB: z.coerce.number().positive().max(50).default(10),
    MAX_VIDEO_SIZE_MB: z.coerce.number().positive().max(500).default(100),

    SMTP_HOST: optionalString,
    SMTP_PORT: z.coerce.number().int().default(587),
    SMTP_SECURE: bool,
    SMTP_USER: optionalString,
    SMTP_PASS: optionalString,
    EMAIL_FROM: z.string().default('Connectly <no-reply@connectly.local>'),

    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    /** Posts, comments, follows, reports per minute per IP. */
    WRITE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(40),

    ADMIN_NAME: z.string().trim().default('Site Admin'),
    ADMIN_USERNAME: optionalString,
    ADMIN_EMAIL: z.preprocess(emptyToUndefined, z.email().optional()),
    ADMIN_PASSWORD: optionalString,
  })
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, {
    path: ['JWT_REFRESH_SECRET'],
    message: 'JWT_REFRESH_SECRET must be different from JWT_ACCESS_SECRET',
  })
  .refine((e) => e.COOKIE_SAMESITE !== 'none' || e.NODE_ENV === 'production', {
    path: ['COOKIE_SAMESITE'],
    message: 'COOKIE_SAMESITE=none requires HTTPS (production)',
  })
  .refine(
    (e) =>
      e.NODE_ENV !== 'production' ||
      Boolean(e.CLOUDINARY_CLOUD_NAME && e.CLOUDINARY_API_KEY && e.CLOUDINARY_API_SECRET),
    { path: ['CLOUDINARY_CLOUD_NAME'], message: 'Cloudinary credentials are required in production' },
  );

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  // Logger isn't available yet (it depends on env), so print directly and stop.
  console.error('\nInvalid environment configuration:\n');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.') || '(root)'}: ${issue.message}`);
  }
  console.error(
    '\nCopy server/.env.example to server/.env and fill it in. Generate secrets with:\n' +
      `  node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"\n`,
  );
  process.exit(1);
}

const data = parsed.data;

export const env = Object.freeze({
  ...data,
  isProd: data.NODE_ENV === 'production',
  isDev: data.NODE_ENV === 'development',
  isTest: data.NODE_ENV === 'test',
  cloudinaryEnabled: Boolean(
    data.CLOUDINARY_CLOUD_NAME && data.CLOUDINARY_API_KEY && data.CLOUDINARY_API_SECRET,
  ),
  smtpEnabled: Boolean(data.SMTP_HOST),
  requireEmailVerification: data.REQUIRE_EMAIL_VERIFICATION
    ? data.REQUIRE_EMAIL_VERIFICATION === 'true'
    : data.NODE_ENV === 'production',
});

export type Env = typeof env;
