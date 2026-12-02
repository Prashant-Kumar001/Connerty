export type Role = 'user' | 'moderator' | 'admin';
export type ThemePreference = 'light' | 'dark' | 'system';
export type DmPermission = 'everyone' | 'followers' | 'none';

export interface ImageRef {
  url: string;
  publicId: string;
}

/** The signed-in user, as returned by /auth/me. Never includes password or 2FA secrets. */
export interface SelfUser {
  id: string;
  name: string;
  username: string;
  email: string;
  role: Role;
  status: 'active' | 'suspended' | 'banned' | 'deactivated';
  avatar?: ImageRef;
  cover?: ImageRef;
  bio: string;
  location: string;
  website: string;
  isVerified: boolean;
  isPrivate: boolean;
  emailVerified: boolean;
  twoFactor: { enabled: boolean };
  followersCount: number;
  followingCount: number;
  postsCount: number;
  settings: {
    theme: ThemePreference;
    showOnlineStatus: boolean;
    showReadReceipts: boolean;
    allowMessagesFrom: DmPermission;
    emailNotifications: boolean;
  };
  createdAt: string;
}

/** Compact public profile used in lists, suggestions and search results. */
export interface UserCard {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  isVerified: boolean;
  isPrivate: boolean;
  bio: string;
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
  isRequested: boolean;
  isMe: boolean;
  mutualCount?: number;
}

export interface TrendingHashtag {
  tag: string;
  count: number;
  people: number;
}

export type NotificationType =
  | 'like'
  | 'comment'
  | 'reply'
  | 'follow'
  | 'follow_request'
  | 'follow_accepted'
  | 'mention'
  | 'repost'
  | 'quote'
  | 'system';

export interface AppNotification {
  id: string;
  type: NotificationType;
  isRead: boolean;
  createdAt: string;
  message: string | null;
  commentId: string | null;
  actor: { id: string; name: string; username: string; avatarUrl: string | null; isVerified: boolean } | null;
  post: { id: string; preview: string; hasMedia: boolean } | null;
}

export interface SessionInfo {
  id: string;
  userAgent: string;
  ip: string | null;
  lastUsedAt: string;
  current: boolean;
}

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

// ── Posts ────────────────────────────────────────────────────────────────
export interface MediaItem {
  url: string;
  publicId: string;
  type: 'image' | 'video';
  width?: number;
  height?: number;
  duration?: number;
}

export type PostVisibility = 'public' | 'followers' | 'private';

export interface PostAuthor {
  id: string;
  name: string;
  username: string;
  avatarUrl?: string;
  isVerified: boolean;
}

export interface PostView {
  id: string;
  author: PostAuthor;
  content: string;
  media: MediaItem[];
  hashtags: string[];
  visibility: PostVisibility;
  /** Set on reposts and quote posts: the original, embedded. */
  repostOf: PostView | null;
  likesCount: number;
  commentsCount: number;
  repostsCount: number;
  bookmarksCount: number;
  viewsCount: number;
  isEdited: boolean;
  isPinned: boolean;
  commentsDisabled: boolean;
  createdAt: string;
  viewer: { liked: boolean; bookmarked: boolean; reposted: boolean; isAuthor: boolean };
}

export interface CommentView {
  id: string;
  postId: string;
  parentId: string | null;
  depth: number;
  content: string;
  author: { id: string; name: string; username: string; avatarUrl: string | null; isVerified: boolean };
  replyTo: { id: string; username: string } | null;
  likesCount: number;
  repliesCount: number;
  isEdited: boolean;
  createdAt: string;
  viewer: { liked: boolean; isAuthor: boolean };
}

// ── Profiles ─────────────────────────────────────────────────────────────
export interface PublicProfile {
  id: string;
  name: string;
  username: string;
  avatar?: ImageRef;
  cover?: ImageRef;
  bio: string;
  location: string;
  website: string;
  role: Role;
  isVerified: boolean;
  isPrivate: boolean;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  createdAt: string;
}

export interface Relation {
  isFollowing: boolean;
  isRequested: boolean;
  isFollowedBy: boolean;
  isBlocked: boolean;
  isMe: boolean;
}

export interface ProfileResponse {
  user: PublicProfile;
  relation: Relation;
  canViewPosts: boolean;
}

export type ReportReason = 'spam' | 'harassment' | 'hate_speech' | 'violence' | 'nudity' | 'misinformation' | 'impersonation' | 'self_harm' | 'other';
export type ReportTarget = 'post' | 'comment' | 'user' | 'message';

// ── Chat ─────────────────────────────────────────────────────────────────
export interface ChatUser {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  isVerified: boolean;
  online: boolean;
  lastSeenAt: string | null;
}

export interface ChatAttachment {
  url: string;
  publicId: string;
  type: 'image' | 'video';
}

export interface MessageView {
  id: string;
  conversationId: string;
  senderId: string;
  content: string;
  attachments: ChatAttachment[];
  replyTo: { id: string; senderId: string; content: string; deleted: boolean } | null;
  deleted: boolean;
  createdAt: string;
  deliveredAt: string | null;
  readAt: string | null;
  editedAt: string | null;
  /** Present on the sender's own optimistic copy until the server confirms it. */
  clientId?: string;
  /** Client-only: 'sending' | 'failed' while an optimistic message is in flight. */
  pending?: 'sending' | 'failed';
}

export interface ConversationView {
  id: string;
  user: ChatUser;
  lastMessage: MessageView | null;
  lastMessageAt: string;
  unread: number;
  muted: boolean;
}
