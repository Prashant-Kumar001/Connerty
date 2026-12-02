import { Types } from 'mongoose';
import { Block, Follow } from '../models';

type IdLike = Types.ObjectId | string;
const oid = (v: IdLike) => (typeof v === 'string' ? new Types.ObjectId(v) : v);

/** Users the viewer blocked OR who blocked the viewer. Content from both is hidden. */
export async function getBlockedIds(viewerId?: IdLike): Promise<Types.ObjectId[]> {
  if (!viewerId) return [];
  const rows = await Block.find({ $or: [{ blocker: viewerId }, { blocked: viewerId }] })
    .select('blocker blocked')
    .lean();
  const me = String(viewerId);
  const ids = new Set<string>();
  for (const r of rows) ids.add(String(r.blocker) === me ? String(r.blocked) : String(r.blocker));
  return [...ids].map((id) => new Types.ObjectId(id));
}

/** Ids of users the viewer follows (accepted follows only). */
export async function getFollowingIds(viewerId: IdLike): Promise<Types.ObjectId[]> {
  const rows = await Follow.find({ follower: viewerId, status: 'accepted' }).select('following').lean();
  return rows.map((r) => r.following);
}

export async function isFollowing(viewerId: IdLike, targetId: IdLike): Promise<boolean> {
  return Boolean(await Follow.exists({ follower: viewerId, following: targetId, status: 'accepted' }));
}

export async function isBlockedEitherWay(a: IdLike, b: IdLike): Promise<boolean> {
  return Boolean(
    await Block.exists({
      $or: [
        { blocker: oid(a), blocked: oid(b) },
        { blocker: oid(b), blocked: oid(a) },
      ],
    }),
  );
}

/**
 * Can `viewer` see the posts of `author`? Public accounts: everyone (except
 * blocks). Private accounts: only accepted followers and the author.
 */
export async function canViewAuthor(
  viewerId: IdLike | undefined,
  author: { _id: Types.ObjectId; isPrivate: boolean },
): Promise<boolean> {
  if (viewerId && String(viewerId) === String(author._id)) return true;
  if (viewerId && (await isBlockedEitherWay(viewerId, author._id))) return false;
  if (!author.isPrivate) return true;
  return viewerId ? isFollowing(viewerId, author._id) : false;
}
