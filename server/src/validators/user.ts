import { z } from 'zod';
import { DM_PERMISSIONS, LIMITS, THEMES } from '../constants';
import { cursorQuery, objectId, searchTerm } from './common';

const websiteSchema = z
  .string()
  .trim()
  .max(LIMITS.WEBSITE_MAX)
  .refine((v) => {
    if (v === '') return true;
    try {
      const { protocol } = new URL(v);
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Website must be a valid http(s) URL');

export const updateProfileBody = z
  .strictObject({
    name: z.string().trim().min(1).max(LIMITS.NAME_MAX),
    bio: z.string().trim().max(LIMITS.BIO_MAX),
    location: z.string().trim().max(LIMITS.LOCATION_MAX),
    website: websiteSchema,
    isPrivate: z.boolean(),
    settings: z
      .strictObject({
        theme: z.enum(THEMES),
        showOnlineStatus: z.boolean(),
        showReadReceipts: z.boolean(),
        allowMessagesFrom: z.enum(DM_PERMISSIONS),
        emailNotifications: z.boolean(),
      })
      .partial(),
  })
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'Nothing to update');

export const usernameParam = z.object({ username: z.string().trim().toLowerCase().min(3).max(20) });

export const userSearchQuery = z.object({
  q: searchTerm,
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

export const suggestionsQuery = z.object({ limit: z.coerce.number().int().min(1).max(20).default(6) });

export const followListQuery = cursorQuery;

export const followerIdParam = z.object({ followerId: objectId });
