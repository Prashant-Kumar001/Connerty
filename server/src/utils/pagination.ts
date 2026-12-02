import { Types } from 'mongoose';

/**
 * Cursor pagination. Offset pagination (skip/limit) gets slower the deeper you
 * go and shows duplicates when new posts arrive, so feeds use a keyset cursor:
 * the sort value of the last item plus its _id as a tie-breaker.
 */
export interface Cursor {
  sort: number;
  id: string;
}

export function encodeCursor(sort: number, id: Types.ObjectId | string): string {
  return Buffer.from(`${sort}_${String(id)}`).toString('base64url');
}

export function decodeCursor(raw?: string | null): Cursor | null {
  if (!raw) return null;
  try {
    const [sortPart, id] = Buffer.from(raw, 'base64url').toString('utf8').split('_');
    const sort = Number(sortPart);
    if (!Number.isFinite(sort) || !id || !Types.ObjectId.isValid(id)) return null;
    return { sort, id };
  } catch {
    return null;
  }
}

/** Filter for "items after the cursor" when sorting `field` descending (newest/highest first). */
export function beforeCursor(cursor: Cursor | null, field: 'createdAt' | 'trendingScore' = 'createdAt') {
  if (!cursor) return {};
  const value = field === 'createdAt' ? new Date(cursor.sort) : cursor.sort;
  const id = new Types.ObjectId(cursor.id);
  return { $or: [{ [field]: { $lt: value } }, { [field]: value, _id: { $lt: id } }] };
}

/** Filter for "items after the cursor" when sorting createdAt ascending (oldest first). */
export function afterCursor(cursor: Cursor | null) {
  if (!cursor) return {};
  const value = new Date(cursor.sort);
  const id = new Types.ObjectId(cursor.id);
  return { $or: [{ createdAt: { $gt: value } }, { createdAt: value, _id: { $gt: id } }] };
}

/** Queries fetch `limit + 1` rows; the extra row only tells us whether another page exists. */
export function slicePage<T extends { _id: Types.ObjectId }>(
  rows: T[],
  limit: number,
  sortValue: (row: T) => number,
): { items: T[]; nextCursor: string | null } {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  return { items, nextCursor: hasMore && last ? encodeCursor(sortValue(last), last._id) : null };
}

export const createdAtMs = (row: { createdAt: Date }): number => new Date(row.createdAt).getTime();

/** Offset pagination for admin tables, where jumping to page N matters more than speed. */
export function pageMeta(total: number, page: number, limit: number) {
  return { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) };
}
