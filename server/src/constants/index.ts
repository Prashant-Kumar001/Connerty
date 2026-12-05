/**
 * Central place for enums and limits. The same values are used by the Mongoose
 * schemas, the Zod validators (Phase 2) and the admin panel filters, so a rule
 * only ever has to change in one place.
 */

// ── Accounts ────────────────────────────────────────────────
export const ROLES = ["user", "moderator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const ACCOUNT_STATUSES = [
  "active",
  "suspended",
  "banned",
  "deactivated",
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

export const DM_PERMISSIONS = ["everyone", "followers", "none"] as const;
export type DmPermission = (typeof DM_PERMISSIONS)[number];

export const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

/** Usernames nobody may register: they collide with routes or impersonate staff. */
export const RESERVED_USERNAMES: readonly string[] = [
  "admin",
  "administrator",
  "root",
  "support",
  "help",
  "security",
  "staff",
  "moderator",
  "mod",
  "system",
  "official",
  "connectly",
  "api",
  "www",
  "mail",
  "null",
  "undefined",
  "me",
  "login",
  "logout",
  "register",
  "signup",
  "signin",
  "settings",
  "explore",
  "search",
  "home",
  "messages",
  "notifications",
  "bookmarks",
  "reels",
  "profile",
  "about",
  "terms",
  "privacy",
  "static",
];

// ── Content ─────────────────────────────────────────────────
export const POST_VISIBILITIES = ["public", "followers", "private"] as const;
export type PostVisibility = (typeof POST_VISIBILITIES)[number];

/** `hidden` = hidden by moderators pending review, `removed` = taken down. */
export const CONTENT_STATUSES = ["active", "hidden", "removed"] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const MEDIA_TYPES = ["image", "video"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

export const FOLLOW_STATUSES = ["pending", "accepted"] as const;
export type FollowStatus = (typeof FOLLOW_STATUSES)[number];

export const LIKE_TARGETS = ["post", "comment"] as const;
export type LikeTarget = (typeof LIKE_TARGETS)[number];

// ── Notifications ───────────────────────────────────────────
export const NOTIFICATION_TYPES = [
  "like",
  "comment",
  "reply",
  "follow",
  "follow_request",
  "follow_accepted",
  "mention",
  "repost",
  "quote",
  "system",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

// ── Moderation ──────────────────────────────────────────────
export const REPORT_TARGETS = ["post", "comment", "user", "message"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_REASONS = [
  "spam",
  "harassment",
  "hate_speech",
  "violence",
  "nudity",
  "misinformation",
  "impersonation",
  "self_harm",
  "other",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = [
  "open",
  "reviewing",
  "resolved",
  "dismissed",
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_ACTIONS = [
  "none",
  "content_hidden",
  "content_removed",
  "user_warned",
  "user_suspended",
  "user_banned",
] as const;
export type ReportAction = (typeof REPORT_ACTIONS)[number];

// ── Sessions ────────────────────────────────────────────────
export const SESSION_REVOKE_REASONS = [
  "logout",
  "logout_all",
  "reuse_detected",
  "password_change",
  "admin",
  "account_disabled",
] as const;
export type SessionRevokeReason = (typeof SESSION_REVOKE_REASONS)[number];

// ── Limits ──────────────────────────────────────────────────
export const LIMITS = {
  NAME_MAX: 50,
  BIO_MAX: 160,
  LOCATION_MAX: 60,
  WEBSITE_MAX: 200,
  POST_MAX: 1000,
  COMMENT_MAX: 500,
  MESSAGE_MAX: 2000,
  REPORT_DETAILS_MAX: 500,
  MAX_MEDIA_PER_POST: 10,
  MAX_ATTACHMENTS_PER_MESSAGE: 4,
  MAX_COMMENT_DEPTH: 3,
  MAX_HASHTAGS_PER_POST: 30,
  MAX_MENTIONS_PER_POST: 20,
  MAX_RECOVERY_CODES: 10,
} as const;

// ── Security policy ─────────────────────────────────────────
export const SECURITY = {
  /** Failed password attempts before the account is temporarily locked. */
  MAX_LOGIN_ATTEMPTS: 5,
  LOCK_DURATION_MS: 15 * 60 * 1000,
  EMAIL_VERIFICATION_TTL_MS: 24 * 60 * 60 * 1000,
  PASSWORD_RESET_TTL_MS: 30 * 60 * 1000,
  /** Notifications are auto-deleted after this many seconds (TTL index). */
  NOTIFICATION_TTL_SECONDS: 90 * 24 * 60 * 60,
} as const;
