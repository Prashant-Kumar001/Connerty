import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { ZodError, type ZodType } from "zod";
import { env } from "../config/env";
import { logger } from "../config/logger";
import {
  Conversation,
  Follow,
  Session,
  User,
  type UserDocument,
} from "../models";
import { resolveAccessToken } from "../middleware/auth";
import {
  assertCanMessage,
  getConversationFor,
  markConversationRead,
  markDeliveredOnConnect,
  otherParticipant,
  presenceFor,
  sendMessage,
  totalUnread,
} from "../services/chat.service";
import {
  addConnection,
  isOnline,
  presenceRoom,
  removeConnection,
} from "../services/presence";
import { setIO, userRoom } from "../services/realtime";
import { AppError } from "../utils/AppError";
import { COOKIE } from "../utils/tokens";
import {
  presenceWatchBody,
  socketConversationRef,
  socketSendMessage,
} from "../validators/chat";

interface SocketData {
  userId: string;
  sessionId: string;
  partners: Map<string, { otherId: string; checkedAt: number }>;
  typing: Map<string, NodeJS.Timeout>;
  watching: Set<string>;
  bucket: { tokens: number; updatedAt: number };
  sendBucket: { tokens: number; updatedAt: number };
  strikes: number;
}

type Ack = (
  response:
    | { ok: true; [key: string]: unknown }
    | { ok: false; error: { code: string; message: string } },
) => void;

const clientOrigin = new URL(env.CLIENT_URL).origin;
const PARTNER_CACHE_MS = 60_000;
const TYPING_TIMEOUT_MS = 6_000;
const SWEEP_INTERVAL_MS = 30_000;
const MAX_WATCHED = 200;
const MAX_PARTNER_CACHE = 100;


function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!key || key in out) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

class SocketAuthError extends Error {
  constructor(
    message: string,
    public readonly data: { code: string },
  ) {
    super(message);
  }
}

function takeToken(
  bucket: { tokens: number; updatedAt: number },
  capacity: number,
  refillPerSec: number,
): boolean {
  const now = Date.now();
  bucket.tokens = Math.min(
    capacity,
    bucket.tokens + ((now - bucket.updatedAt) / 1000) * refillPerSec,
  );
  bucket.updatedAt = now;
  if (bucket.tokens < 1) return false;
  bucket.tokens -= 1;
  return true;
}

function toAckError(err: unknown): { code: string; message: string } {
  if (err instanceof AppError) return { code: err.code, message: err.message };
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return {
      code: "VALIDATION_ERROR",
      message: first
        ? `${first.path.join(".") || "payload"}: ${first.message}`
        : "Invalid data",
    };
  }
  logger.error({ err }, "Socket handler error");
  return {
    code: "INTERNAL_ERROR",
    message: "Something went wrong on our side",
  };
}


export function initSocket(httpServer: HttpServer): {
  io: Server;
  stop: () => void;
} {
  const io = new Server(httpServer, {
    serveClient: false,
    // Chat payloads are tiny (text + media URLs). A small cap stops anyone pushing huge frames.
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 25_000,
    pingTimeout: 20_000,
    connectTimeout: 15_000,
    cors: { origin: env.CLIENT_URL, credentials: true },
    // Cross-site WebSocket hijacking guard: browsers always send Origin, so a mismatch is hostile.
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, !origin || origin === clientOrigin);
    },
  });
  setIO(io);

  io.use(async (socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const bearer =
        typeof socket.handshake.auth?.["token"] === "string"
          ? (socket.handshake.auth["token"] as string)
          : undefined;
      const token = cookies[COOKIE.ACCESS] ?? bearer;
      if (!token)
        throw new SocketAuthError("Authentication required", {
          code: "UNAUTHORIZED",
        });

      const { user, sessionId } = await resolveAccessToken(token);
      const data: SocketData = {
        userId: String(user._id),
        sessionId,
        partners: new Map(),
        typing: new Map(),
        watching: new Set(),
        bucket: { tokens: 60, updatedAt: Date.now() },
        sendBucket: { tokens: 15, updatedAt: Date.now() },
        strikes: 0,
      };
      Object.assign(socket.data, data);
      next();
    } catch (err) {
      const code =
        err instanceof SocketAuthError || err instanceof AppError
          ? err instanceof AppError
            ? err.code
            : err.data.code
          : (err as { name?: string }).name === "TokenExpiredError"
            ? "TOKEN_EXPIRED"
            : "INVALID_TOKEN";
      const error = new Error(
        code === "TOKEN_EXPIRED" ? "Session expired" : "Authentication failed",
      ) as Error & { data: { code: string } };
      error.data = { code };
      next(error);
    }
  });

  io.on("connection", (socket) => void onConnection(io, socket));

  const sweep = setInterval(() => {
    void (async () => {
      try {
        const sockets = [...io.sockets.sockets.values()];
        if (!sockets.length) return;
        const sessionIds = [
          ...new Set(sockets.map((s) => (s.data as SocketData).sessionId)),
        ];
        const userIds = [
          ...new Set(sockets.map((s) => (s.data as SocketData).userId)),
        ];
        const [alive, inactive] = await Promise.all([
          Session.find({
            _id: { $in: sessionIds },
            revokedAt: { $exists: false },
            expiresAt: { $gt: new Date() },
          })
            .select("_id")
            .lean(),
          User.find({ _id: { $in: userIds }, status: { $ne: "active" } })
            .select("_id")
            .lean(),
        ]);
        const aliveSet = new Set(alive.map((s) => String(s._id)));
        const inactiveSet = new Set(inactive.map((u) => String(u._id)));
        for (const s of sockets) {
          const d = s.data as SocketData;
          if (!aliveSet.has(d.sessionId) || inactiveSet.has(d.userId)) {
            s.emit("auth:revoked", { reason: "session_ended" });
            s.disconnect(true);
          }
        }
      } catch (err) {
        logger.error({ err }, "Socket session sweep failed");
      }
    })();
  }, SWEEP_INTERVAL_MS);
  sweep.unref();

  return {
    io,
    stop: () => {
      clearInterval(sweep);
      setIO(null);
      void io.close();
    },
  };
}


async function onConnection(io: Server, socket: Socket): Promise<void> {
  const d = socket.data as SocketData;
  const { userId } = d;

  await socket.join(userRoom(userId));
  const cameOnline = addConnection(userId, socket.id);

  if (cameOnline) {
    void broadcastPresence(io, userId, true);
    void markDeliveredOnConnect(userId).catch((err) =>
      logger.error({ err }, "markDeliveredOnConnect failed"),
    );
  }
  socket.emit("ready", {
    userId,
    unreadMessages: await totalUnread(userId).catch(() => 0),
  });

  /** Wraps a handler with rate limiting, validation, error translation and the ack contract. */
  const on = <T>(
    event: string,
    schema: ZodType<T>,
    handler: (payload: T) => Promise<Record<string, unknown> | void>,
    opts: { send?: boolean } = {},
  ) => {
    socket.on(event, async (raw: unknown, ack?: Ack) => {
      const reply: Ack = typeof ack === "function" ? ack : () => undefined;

      if (
        !takeToken(d.bucket, 60, 10) ||
        (opts.send && !takeToken(d.sendBucket, 15, 1))
      ) {
        d.strikes += 1;
        reply({
          ok: false,
          error: {
            code: "RATE_LIMITED",
            message: "You're doing that too fast.",
          },
        });
        // Persistent flooding gets the connection dropped.
        if (d.strikes >= 30) socket.disconnect(true);
        return;
      }
      try {
        const payload = schema.parse(raw);
        const result = (await handler(payload)) ?? {};
        reply({ ok: true, ...result });
      } catch (err) {
        reply({ ok: false, error: toAckError(err) });
      }
    });
  };

  const freshUser = async (): Promise<UserDocument> => {
    const user = await User.findById(userId);
    if (!user || user.status !== "active") {
      socket.disconnect(true);
      throw new AppError(403, "Account is not active", "ACCOUNT_RESTRICTED");
    }
    return user;
  };

  /** Resolves (and briefly caches) the other participant, proving membership. */
  const partnerOf = async (conversationId: string): Promise<string> => {
    const cached = d.partners.get(conversationId);
    if (cached && Date.now() - cached.checkedAt < PARTNER_CACHE_MS)
      return cached.otherId;
    const convo = await getConversationFor(userId, conversationId);
    const otherId = String(otherParticipant(convo, userId));
    if (d.partners.size >= MAX_PARTNER_CACHE)
      d.partners.delete(d.partners.keys().next().value as string);
    d.partners.set(conversationId, { otherId, checkedAt: Date.now() });
    return otherId;
  };

  // ── messaging ──
  on(
    "message:send",
    socketSendMessage,
    async ({ conversationId, ...input }) => {
      const message = await sendMessage(
        await freshUser(),
        conversationId,
        input,
      );
      stopTyping(conversationId, true);
      return { message };
    },
    { send: true },
  );

  on("message:read", socketConversationRef, async ({ conversationId }) => {
    return {
      ...(await markConversationRead(await freshUser(), conversationId)),
    };
  });

  // ── typing indicators ──
  const stopTyping = (conversationId: string, notify: boolean) => {
    const timer = d.typing.get(conversationId);
    if (!timer) return;
    clearTimeout(timer);
    d.typing.delete(conversationId);
    const otherId = d.partners.get(conversationId)?.otherId;
    if (notify && otherId)
      io.to(userRoom(otherId)).emit("typing", {
        conversationId,
        userId,
        typing: false,
      });
  };

  on("typing:start", socketConversationRef, async ({ conversationId }) => {
    const otherId = await partnerOf(conversationId);
    // Don't leak "typing" to someone who can no longer receive messages (block, DMs disabled).
    const sender = await freshUser();
    await assertCanMessage(sender, otherId);

    const existing = d.typing.get(conversationId);
    if (existing) clearTimeout(existing);
    else
      io.to(userRoom(otherId)).emit("typing", {
        conversationId,
        userId,
        typing: true,
      });
    // Safety net: if the client never sends typing:stop (tab closed, network drop), we stop it for them.
    d.typing.set(
      conversationId,
      setTimeout(() => stopTyping(conversationId, true), TYPING_TIMEOUT_MS),
    );
  });

  on("typing:stop", socketConversationRef, async ({ conversationId }) => {
    await partnerOf(conversationId);
    stopTyping(conversationId, true);
  });

  // ── presence ──
  on("presence:watch", presenceWatchBody, async ({ userIds }) => {
    const requested = [...new Set(userIds)].filter((id) => id !== userId);
    // You may only watch people you follow or already chat with - presence is not a public directory.
    const [following, convos] = await Promise.all([
      Follow.find({
        follower: userId,
        status: "accepted",
        following: { $in: requested },
      })
        .select("following")
        .lean(),
      Conversation.find({ participants: userId }).select("participants").lean(),
    ]);
    const allowed = new Set<string>(following.map((f) => String(f.following)));
    for (const c of convos)
      for (const p of c.participants) allowed.add(String(p));
    const ids = requested.filter((id) => allowed.has(id));

    const room = ids.slice(0, Math.max(0, MAX_WATCHED - d.watching.size));
    for (const id of room) {
      d.watching.add(id);
      await socket.join(presenceRoom(id));
    }
    const users = await User.find({ _id: { $in: room }, status: "active" })
      .select("lastSeenAt settings.showOnlineStatus")
      .lean();
    return {
      presence: users.map((u) => ({
        userId: String(u._id),
        ...presenceFor(u),
      })),
    };
  });

  on("presence:unwatch", presenceWatchBody, async ({ userIds }) => {
    for (const id of userIds) {
      d.watching.delete(id);
      await socket.leave(presenceRoom(id));
    }
  });

  socket.on("disconnect", () => {
    for (const conversationId of [...d.typing.keys()])
      stopTyping(conversationId, true);
    const wentOffline = removeConnection(userId, socket.id);
    if (wentOffline) {
      const now = new Date();
      void User.updateOne({ _id: userId }, { $set: { lastSeenAt: now } }).catch(
        (err) => logger.error({ err }, "lastSeenAt update failed"),
      );
      void broadcastPresence(io, userId, false, now);
    }
  });
}

/** Tells everyone watching this user that they came online / went offline - unless they hide it. */
async function broadcastPresence(
  io: Server,
  userId: string,
  online: boolean,
  lastSeenAt?: Date,
): Promise<void> {
  try {
    const user = await User.findById(userId)
      .select("settings.showOnlineStatus")
      .lean();
    if (!user || user.settings?.showOnlineStatus === false) return;
    // Another device may still be connected (race between disconnect and reconnect).
    const actual = online ? true : isOnline(userId);
    io.to(presenceRoom(userId)).emit("presence:update", {
      userId,
      online: actual,
      lastSeenAt: actual ? null : (lastSeenAt ?? new Date()),
    });
  } catch (err) {
    logger.error({ err }, "Presence broadcast failed");
  }
}
