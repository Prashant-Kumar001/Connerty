import { z } from 'zod';
import { RESERVED_USERNAMES, USERNAME_REGEX } from '../constants';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const idParam = z.object({ id: objectId });

/** Keyset (cursor) pagination for feeds and lists. */
export const cursorQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/** Offset pagination for admin tables. */
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME_REGEX, 'Username must be 3-20 characters: letters, numbers and underscores only')
  .refine((v) => !RESERVED_USERNAMES.includes(v), 'This username is reserved');

export const searchTerm = z
  .string()
  .trim()
  .min(1, 'Enter something to search for')
  .max(100)
  .transform((v) => v.replace(/^@/, ''));
