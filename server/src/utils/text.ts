import { LIMITS } from '../constants';

// Unicode-aware so #café, #東京 and #día work. A hashtag can't directly follow a
// letter, number or "&" (avoids matching URL fragments like page#section or &#39;).
const HASHTAG_RE = /(?:^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_]{1,50})/gu;
const MENTION_RE = /(?:^|[^\p{L}\p{N}_])@([a-zA-Z0-9_]{3,20})/gu;

/** Returns unique, lowercased hashtags (without the "#"), in order of appearance. */
export function extractHashtags(text: string, max: number = LIMITS.MAX_HASHTAGS_PER_POST): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(HASHTAG_RE)) {
    const tag = match[1]?.toLowerCase();
    if (!tag || /^\d+$/.test(tag)) continue; // "#123" is not a hashtag
    found.add(tag);
    if (found.size >= max) break;
  }
  return [...found];
}

/** Returns unique, lowercased usernames (without the "@"). Resolve to users in the controller. */
export function extractMentions(text: string, max: number = LIMITS.MAX_MENTIONS_PER_POST): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(MENTION_RE)) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    found.add(name);
    if (found.size >= max) break;
  }
  return [...found];
}

/** Escapes user input before it is placed inside a RegExp (used by search). */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
