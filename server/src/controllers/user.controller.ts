import { Types } from "mongoose";
import { Block, Follow, User, type IUser, type UserDocument } from "../models";
import { notify, unnotify } from "../services/notification.service";
import {
  canViewAuthor,
  getBlockedIds,
  getFollowingIds,
  isBlockedEitherWay,
} from "../services/relationship.service";
import { deleteMedia, uploadFile } from "../services/upload.service";
import { badRequest, forbidden, notFound } from "../utils/AppError";
import { asyncHandler } from "../utils/asyncHandler";
import { audit } from "../utils/audit";
import {
  beforeCursor,
  createdAtMs,
  decodeCursor,
  slicePage,
} from "../utils/pagination";
import { created, noContent, ok } from "../utils/response";
import { escapeRegex } from "../utils/text";
import { removeTempFiles } from "../middleware/upload";

const CARD_FIELDS =
  "name username avatar isVerified isPrivate bio followersCount followingCount role";

type UserCardSource = Pick<
  IUser,
  | "name"
  | "username"
  | "avatar"
  | "isVerified"
  | "isPrivate"
  | "bio"
  | "followersCount"
  | "followingCount"
> & { _id: Types.ObjectId };

export const toUserCard = (u: UserCardSource) => ({
  id: String(u._id),
  name: u.name,
  username: u.username,
  avatarUrl: u.avatar?.url ?? null,
  isVerified: u.isVerified,
  isPrivate: u.isPrivate,
  bio: u.bio,
  followersCount: u.followersCount,
  followingCount: u.followingCount,
});

async function relationFlags(
  viewerId: Types.ObjectId | undefined,
  ids: Types.ObjectId[],
) {
  const following = new Set<string>();
  const requested = new Set<string>();
  if (viewerId && ids.length) {
    const rows = await Follow.find({
      follower: viewerId,
      following: { $in: ids },
    })
      .select("following status")
      .lean();
    for (const r of rows)
      (r.status === "accepted" ? following : requested).add(
        String(r.following),
      );
  }
  return { following, requested };
}

const withFlags = <T extends { id: string }>(
  card: T,
  flags: { following: Set<string>; requested: Set<string> },
  viewerId?: Types.ObjectId,
) => ({
  ...card,
  isFollowing: flags.following.has(card.id),
  isRequested: flags.requested.has(card.id),
  isMe: viewerId ? String(viewerId) === card.id : false,
});

async function loadActiveUser(id: string): Promise<UserDocument> {
  const user = await User.findOne({ _id: id, status: "active" });
  if (!user) throw notFound("User not found");
  return user;
}

// ── Profiles ────────────────────────────────────────────────

export const getProfile = asyncHandler(async (req, res) => {
  const viewer = req.user;
  const user = await User.findOne({
    username: req.params["username"],
    status: "active",
  });
  if (!user) throw notFound("User not found");

  // Someone who blocked you looks nonexistent to you. The reverse is not true: if *you* blocked them you
  // still need to open their profile to see the block and lift it (their posts stay hidden, see canViewPosts).
  if (
    viewer &&
    String(viewer._id) !== String(user._id) &&
    (await Block.exists({ blocker: user._id, blocked: viewer._id }))
  ) {
    throw notFound("User not found");
  }

  let relation = {
    isFollowing: false,
    isRequested: false,
    isFollowedBy: false,
    isBlocked: false,
    isMe: false,
  };
  if (viewer) {
    const [outgoing, incoming, blocked] = await Promise.all([
      Follow.findOne({ follower: viewer._id, following: user._id })
        .select("status")
        .lean(),
      Follow.exists({
        follower: user._id,
        following: viewer._id,
        status: "accepted",
      }),
      Block.exists({ blocker: viewer._id, blocked: user._id }),
    ]);
    relation = {
      isFollowing: outgoing?.status === "accepted",
      isRequested: outgoing?.status === "pending",
      isFollowedBy: Boolean(incoming),
      isBlocked: Boolean(blocked),
      isMe: String(viewer._id) === String(user._id),
    };
  }

  ok(res, {
    user: user.toPublicProfile(),
    relation,
    // Private accounts show their header to everyone, but their posts only to approved followers.
    canViewPosts: await canViewAuthor(viewer?._id, user),
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const { settings, ...rest } = req.body as Partial<IUser> & {
    settings?: Partial<IUser["settings"]>;
  };
  const user = req.user!;

  user.set(rest);
  if (settings)
    for (const [key, value] of Object.entries(settings))
      user.set(`settings.${key}`, value);
  await user.save();

  // A newly-public account automatically approves everyone waiting in its request queue.
  if (rest.isPrivate === false) await approveAllPending(user);

  await audit(req, "user.profile_updated", {
    metadata: { fields: Object.keys(req.body as object) },
  });
  ok(res, { user: user.toJSON() });
});

async function approveAllPending(user: UserDocument): Promise<void> {
  const pending = await Follow.find({ following: user._id, status: "pending" })
    .select("follower")
    .lean();
  if (!pending.length) return;
  await Follow.updateMany(
    { following: user._id, status: "pending" },
    { $set: { status: "accepted" } },
  );
  await Promise.all([
    User.updateOne(
      { _id: user._id },
      { $inc: { followersCount: pending.length } },
    ),
    ...pending.map((p) =>
      User.updateOne({ _id: p.follower }, { $inc: { followingCount: 1 } }),
    ),
  ]);
}

async function setImage(
  req: Parameters<Parameters<typeof asyncHandler>[0]>[0],
  field: "avatar" | "cover",
) {
  const file = req.file;
  if (!file) throw badRequest("Choose an image to upload", "NO_FILE");
  try {
    const user = req.user!;
    const media = await uploadFile(file, user.id as string, field, true);
    const previous = user.get(field) as { publicId: string } | undefined;
    user.set(field, { url: media.url, publicId: media.publicId });
    await user.save();
    if (previous?.publicId)
      await deleteMedia([{ publicId: previous.publicId, type: "image" }]);
    return user;
  } finally {
    await removeTempFiles([file]);
  }
}

export const uploadAvatar = asyncHandler(async (req, res) => {
  ok(res, { user: (await setImage(req, "avatar")).toJSON() });
});

export const uploadCover = asyncHandler(async (req, res) => {
  ok(res, { user: (await setImage(req, "cover")).toJSON() });
});

export const removeImage = asyncHandler(async (req, res) => {
  const field = req.params["field"] === "cover" ? "cover" : "avatar";
  const user = req.user!;
  const previous = user.get(field) as { publicId: string } | undefined;
  user.set(field, undefined);
  await user.save();
  if (previous?.publicId)
    await deleteMedia([{ publicId: previous.publicId, type: "image" }]);
  ok(res, { user: user.toJSON() });
});

// ── Follow graph ────────────────────────────────────────────

export const follow = asyncHandler(async (req, res) => {
  const me = req.user!;
  const target = await loadActiveUser(req.params["id"] as string);
  if (String(target._id) === String(me._id))
    throw badRequest("You cannot follow yourself", "SELF_FOLLOW");
  if (await isBlockedEitherWay(me._id, target._id))
    throw forbidden("You cannot follow this user", "BLOCKED");

  const status = target.isPrivate ? "pending" : "accepted";
  try {
    await Follow.create({ follower: me._id, following: target._id, status });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      // Already following / already requested: idempotent success.
      const existing = await Follow.findOne({
        follower: me._id,
        following: target._id,
      })
        .select("status")
        .lean();
      return ok(res, {
        status: existing?.status ?? status,
        followersCount: target.followersCount,
      });
    }
    throw err;
  }

  if (status === "accepted") {
    const [updatedTarget] = await Promise.all([
      User.findByIdAndUpdate(
        target._id,
        { $inc: { followersCount: 1 } },
        { returnDocument: "after" },
      ).select("followersCount"),
      User.updateOne({ _id: me._id }, { $inc: { followingCount: 1 } }),
    ]);
    await notify({ recipient: target._id, actor: me._id, type: "follow" });
    return created(res, {
      status,
      followersCount:
        updatedTarget?.followersCount ?? target.followersCount + 1,
    });
  }

  await notify({
    recipient: target._id,
    actor: me._id,
    type: "follow_request",
  });
  created(res, { status, followersCount: target.followersCount });
});

export const unfollow = asyncHandler(async (req, res) => {
  const me = req.user!;
  const targetId = req.params["id"] as string;
  const removed = await Follow.findOneAndDelete({
    follower: me._id,
    following: targetId,
  });
  let followersCount: number | undefined;

  if (removed?.status === "accepted") {
    const [updatedTarget] = await Promise.all([
      User.findByIdAndUpdate(
        targetId,
        { $inc: { followersCount: -1 } },
        { returnDocument: "after" },
      ).select("followersCount"),
      User.updateOne({ _id: me._id }, { $inc: { followingCount: -1 } }),
    ]);
    followersCount = updatedTarget?.followersCount;
  }
  if (removed) {
    await unnotify({ recipient: targetId, actor: me._id, type: "follow" });
    await unnotify({
      recipient: targetId,
      actor: me._id,
      type: "follow_request",
    });
  }
  ok(res, {
    status: "none",
    ...(followersCount !== undefined ? { followersCount } : {}),
  });
});

export const listFollowRequests = asyncHandler(async (req, res) => {
  const rows = await Follow.find({
    following: req.user!._id,
    status: "pending",
  })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate<{ follower: UserCardSource }>("follower", CARD_FIELDS)
    .lean();
  ok(res, {
    requests: rows.filter((r) => r.follower).map((r) => toUserCard(r.follower)),
  });
});

export const acceptFollowRequest = asyncHandler(async (req, res) => {
  const me = req.user!;
  const followerId = req.params["followerId"] as string;
  const updated = await Follow.findOneAndUpdate(
    { follower: followerId, following: me._id, status: "pending" },
    { $set: { status: "accepted" } },
  );
  if (!updated) throw notFound("Follow request not found");

  await Promise.all([
    User.updateOne({ _id: me._id }, { $inc: { followersCount: 1 } }),
    User.updateOne({ _id: followerId }, { $inc: { followingCount: 1 } }),
  ]);
  await unnotify({
    recipient: me._id,
    actor: followerId,
    type: "follow_request",
  });
  await notify({
    recipient: followerId,
    actor: me._id,
    type: "follow_accepted",
  });
  noContent(res);
});

export const declineFollowRequest = asyncHandler(async (req, res) => {
  const me = req.user!;
  const followerId = req.params["followerId"] as string;
  await Follow.deleteOne({
    follower: followerId,
    following: me._id,
    status: "pending",
  });
  await unnotify({
    recipient: me._id,
    actor: followerId,
    type: "follow_request",
  });
  noContent(res);
});

async function followList(
  req: Parameters<Parameters<typeof asyncHandler>[0]>[0],
  direction: "followers" | "following",
) {
  const owner = await User.findOne({
    username: req.params["username"],
    status: "active",
  });
  if (!owner) throw notFound("User not found");
  if (!(await canViewAuthor(req.user?._id, owner))) {
    throw forbidden("This account is private", "PRIVATE_ACCOUNT");
  }

  const { cursor, limit } = req.query as unknown as {
    cursor?: string;
    limit: number;
  };
  const key = direction === "followers" ? "follower" : "following";
  const rows = await Follow.find({
    [direction === "followers" ? "following" : "follower"]: owner._id,
    status: "accepted",
    ...beforeCursor(decodeCursor(cursor)),
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate<{ follower: UserCardSource; following: UserCardSource }>(
      key,
      CARD_FIELDS,
    )
    .lean();

  const { items, nextCursor } = slicePage(rows, limit, createdAtMs);
  const users = items.map((r) => r[key]).filter(Boolean);
  const flags = await relationFlags(
    req.user?._id,
    users.map((u) => u._id),
  );
  return {
    users: users.map((u) => withFlags(toUserCard(u), flags, req.user?._id)),
    nextCursor,
  };
}

export const getFollowers = asyncHandler(async (req, res) => {
  const { users, nextCursor } = await followList(req, "followers");
  ok(res, { users }, { nextCursor });
});

export const getFollowing = asyncHandler(async (req, res) => {
  const { users, nextCursor } = await followList(req, "following");
  ok(res, { users }, { nextCursor });
});

// ── Search & suggestions ────────────────────────────────────

export const searchUsers = asyncHandler(async (req, res) => {
  const { q, limit } = req.query as unknown as { q: string; limit: number };
  const safe = escapeRegex(q);
  const blocked = await getBlockedIds(req.user?._id);

  const users = await User.find({
    status: "active",
    ...(blocked.length ? { _id: { $nin: blocked } } : {}),
    // Username prefix uses the unique index; name matches anywhere, case-insensitively.
    $or: [
      { username: { $regex: `^${safe}`, $options: "i" } },
      { name: { $regex: safe, $options: "i" } },
    ],
  })
    .select(CARD_FIELDS)
    .sort({ followersCount: -1 })
    .limit(limit)
    .lean();

  // Exact and prefix username matches float to the top.
  const lower = q.toLowerCase();
  users.sort((a, b) => {
    const rank = (u: { username: string }) =>
      u.username === lower ? 0 : u.username.startsWith(lower) ? 1 : 2;
    return rank(a) - rank(b);
  });

  const flags = await relationFlags(
    req.user?._id,
    users.map((u) => u._id),
  );
  ok(res, {
    users: users.map((u) => withFlags(toUserCard(u), flags, req.user?._id)),
  });
});

/** "People you may know": friends-of-friends ranked by mutual connections, padded with popular users. */
export const getSuggestions = asyncHandler(async (req, res) => {
  const me = req.user!;
  const { limit } = req.query as unknown as { limit: number };

  const [followingIds, blocked, pending] = await Promise.all([
    getFollowingIds(me._id),
    getBlockedIds(me._id),
    Follow.find({ follower: me._id, status: "pending" })
      .select("following")
      .lean(),
  ]);
  const exclude = [
    me._id,
    ...followingIds,
    ...blocked,
    ...pending.map((p) => p.following),
  ];

  const mutual = followingIds.length
    ? await Follow.aggregate<{ _id: Types.ObjectId; mutualCount: number }>([
        {
          $match: {
            follower: { $in: followingIds },
            status: "accepted",
            following: { $nin: exclude },
          },
        },
        { $group: { _id: "$following", mutualCount: { $sum: 1 } } },
        { $sort: { mutualCount: -1 } },
        { $limit: limit * 3 },
      ])
    : [];

  const mutualUsers = mutual.length
    ? await User.find({
        _id: { $in: mutual.map((m) => m._id) },
        status: "active",
      })
        .select(CARD_FIELDS)
        .lean()
    : [];
  const mutualCountById = new Map(
    mutual.map((m) => [String(m._id), m.mutualCount]),
  );
  mutualUsers.sort(
    (a, b) =>
      (mutualCountById.get(String(b._id)) ?? 0) -
      (mutualCountById.get(String(a._id)) ?? 0),
  );

  let picked = mutualUsers.slice(0, limit);

  if (picked.length < limit) {
    // Not enough friends-of-friends (new accounts): fall back to recently active, popular people.
    const have = new Set([...exclude, ...picked.map((u) => u._id)].map(String));
    const popular = await User.find({
      status: "active",
      _id: { $nin: [...have].map((id) => new Types.ObjectId(id)) },
      postsCount: { $gt: 0 },
    })
      .select(CARD_FIELDS)
      .sort({ followersCount: -1, lastSeenAt: -1 })
      .limit(limit - picked.length)
      .lean();
    picked = [...picked, ...popular];
  }

  ok(res, {
    users: picked.map((u) => ({
      ...toUserCard(u),
      isFollowing: false,
      isRequested: false,
      isMe: false,
      mutualCount: mutualCountById.get(String(u._id)) ?? 0,
    })),
  });
});

// ── Blocking ────────────────────────────────────────────────

export const blockUser = asyncHandler(async (req, res) => {
  const me = req.user!;
  const targetId = req.params["id"] as string;
  if (String(me._id) === targetId)
    throw badRequest("You cannot block yourself", "SELF_BLOCK");
  const target = await User.findById(targetId).select("_id");
  if (!target) throw notFound("User not found");

  try {
    await Block.create({ blocker: me._id, blocked: target._id });
  } catch (err) {
    if ((err as { code?: number }).code === 11000)
      return ok(res, { blocked: true });
    throw err;
  }

  // Blocking severs the follow relationship in both directions and keeps the counters honest.
  const links = await Follow.find({
    $or: [
      { follower: me._id, following: target._id },
      { follower: target._id, following: me._id },
    ],
  }).lean();
  if (links.length) {
    await Follow.deleteMany({ _id: { $in: links.map((l) => l._id) } });
    await Promise.all(
      links
        .filter((l) => l.status === "accepted")
        .flatMap((l) => [
          User.updateOne(
            { _id: l.following },
            { $inc: { followersCount: -1 } },
          ),
          User.updateOne({ _id: l.follower }, { $inc: { followingCount: -1 } }),
        ]),
    );
  }
  await audit(req, "user.blocked", { targetType: "user", target: target._id });
  created(res, { blocked: true });
});

export const unblockUser = asyncHandler(async (req, res) => {
  await Block.deleteOne({ blocker: req.user!._id, blocked: req.params["id"] });
  ok(res, { blocked: false });
});

export const listBlocked = asyncHandler(async (req, res) => {
  const rows = await Block.find({ blocker: req.user!._id })
    .sort({ createdAt: -1 })
    .limit(200)
    .populate<{ blocked: UserCardSource }>("blocked", CARD_FIELDS)
    .lean();
  ok(res, {
    users: rows.filter((r) => r.blocked).map((r) => toUserCard(r.blocked)),
  });
});
