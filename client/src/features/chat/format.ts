import type { ChatUser, MessageView } from '@/lib/types';
import { timeAgo } from '@/lib/utils';

export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const GROUP_GAP_MS = 5 * 60 * 1000;

export const clockTime = (iso: string) => new Date(iso).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
export const sameDay = (a: string, b: string) => startOfDay(new Date(a)) === startOfDay(new Date(b));

export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return date.toLocaleDateString('en', { weekday: 'long' });
  return date.toLocaleDateString('en', { month: 'short', day: 'numeric', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

/** The one-line preview shown in the inbox. */
export function previewText(message: MessageView | null, meId: string | undefined): string {
  if (!message) return 'No messages yet';
  const prefix = message.senderId === meId ? 'You: ' : '';
  if (message.deleted) return `${prefix}Message deleted`;
  if (message.content) return `${prefix}${message.content}`;
  const video = message.attachments.some((a) => a.type === 'video');
  return `${prefix}Sent ${video ? 'a video' : message.attachments.length > 1 ? 'photos' : 'a photo'}`;
}

export interface PresenceInfo { online: boolean; lastSeenAt: string | null }

export function presenceLabel(p: PresenceInfo): string {
  if (p.online) return 'Online';
  if (!p.lastSeenAt) return 'Offline';
  const ago = timeAgo(p.lastSeenAt);
  return ago === 'now' ? 'Active just now' : /^\d+[mhd]$/.test(ago) ? `Active ${ago} ago` : `Last seen ${ago}`;
}

export const fallbackPresence = (user: ChatUser): PresenceInfo => ({ online: user.online, lastSeenAt: user.lastSeenAt });
