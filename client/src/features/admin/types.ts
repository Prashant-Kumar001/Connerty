export type AdminRole = 'user' | 'moderator' | 'admin';
export type AdminAccountStatus = 'active' | 'suspended' | 'banned' | 'deactivated';
export type ContentStatus = 'active' | 'hidden' | 'removed';
export type ReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';
export type ReportAction = 'none' | 'content_hidden' | 'content_removed' | 'user_warned' | 'user_suspended' | 'user_banned';
export type ReportTargetType = 'post' | 'comment' | 'user' | 'message';

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export interface DailyPoint { date: string; count: number }

export interface AdminStats {
  users: { total: number; new24h: number; new7d: number; active24h: number; suspended: number; banned: number; unverified: number };
  content: { posts: number; posts24h: number; hiddenPosts: number; comments: number; messages: number };
  moderation: { openReports: number; reviewingReports: number };
  charts: { signups: DailyPoint[]; posts: DailyPoint[] };
  mostReported: { id: string; name: string; username: string; avatarUrl: string | null; status: AdminAccountStatus; openReports: number }[];
}

export interface AdminUser {
  id: string;
  name: string;
  username: string;
  email: string;
  avatarUrl: string | null;
  role: AdminRole;
  status: AdminAccountStatus;
  suspension: { reason?: string; until?: string; by?: string } | null;
  isVerified: boolean;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  lastLoginAt: string | null;
  lastSeenAt: string | null;
  createdAt: string;
}

export interface AdminUserDetail {
  user: AdminUser;
  reportsAgainst: number;
  recentActivity: { id: string; action: string; ip: string | null; createdAt: string; metadata: Record<string, unknown> | null }[];
}

export interface AdminPost {
  id: string;
  content: string;
  media: { url: string; type: 'image' | 'video' }[];
  status: ContentStatus;
  moderation: { reason?: string; at?: string } | null;
  likesCount: number;
  commentsCount: number;
  createdAt: string;
  author: { id: string; name: string; username: string; avatarUrl: string | null } | null;
}

export interface ReportPreview {
  exists: boolean;
  status?: string;
  text?: string;
  mediaCount?: number;
  postId?: string;
}

export interface AdminReport {
  id: string;
  targetType: ReportTargetType;
  target: string;
  reason: string;
  details?: string;
  status: ReportStatus;
  actionTaken?: ReportAction;
  resolutionNote: string | null;
  createdAt: string;
  reporter: string | null;
  offender: { id: string; name: string; username: string; avatarUrl: string | null; status: AdminAccountStatus } | null;
  preview: ReportPreview;
}

export interface AuditEntry {
  id: string;
  action: string;
  actor: string | null;
  targetType: string | null;
  target: string | null;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  createdAt: string;
}
