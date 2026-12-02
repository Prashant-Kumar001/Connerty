// Real-time end-to-end test: Socket.io auth, chat, receipts, typing, presence, privacy, revocation.
// Needs a running server + seeded admin.
// Usage: ADMIN_PASSWORD=... [ADMIN_USERNAME=...] [BASE=http://localhost:5000] npm run test:realtime
import { createRequire } from "node:module";
import { BASE, Client, check, finish, sleep } from "./helpers.mjs";
const require = createRequire(import.meta.url);
const { io } = require("socket.io-client");

const ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:5173";
const tag = Math.random().toString(36).slice(2, 7);
const PASS = "Tr1cky-Horse-Battery";
const mk = (n) => ({
  name: `Chat ${n}`,
  username: `c${n}_${tag}`,
  email: `c${n}_${tag}@example.com`,
  password: PASS,
});

/** Connects a socket as `client`'s browser would (cookie + Origin) and records every event it receives. */
function connect(
  client,
  { origin = ORIGIN, cookie = client?.cookieHeader("/"), auth } = {},
) {
  const socket = io(BASE, {
    transports: ["websocket"],
    reconnection: false,
    extraHeaders: {
      ...(cookie ? { cookie } : {}),
      ...(origin ? { origin } : {}),
    },
    ...(auth ? { auth } : {}),
  });
  socket.log = [];
  socket.onAny((event, payload) =>
    socket.log.push({ event, payload, at: Date.now() }),
  );
  return socket;
}
const opened = (s, ms = 4000) =>
  new Promise((res, rej) => {
    s.once("connect", () => res(s));
    s.once("connect_error", (e) => rej(e));
    setTimeout(() => rej(new Error("connect timeout")), ms);
  });
const rejection = (s, ms = 4000) =>
  new Promise((res) => {
    s.once("connect", () => res({ connected: true }));
    s.once("connect_error", (e) =>
      res({ connected: false, message: e.message, code: e.data?.code }),
    );
    setTimeout(() => res({ connected: false, message: "timeout" }), ms);
  });
const waitFor = (s, event, pred = () => true, ms = 4000) =>
  new Promise((res, rej) => {
    const hit = s.log.find((l) => l.event === event && pred(l.payload));
    if (hit) return res(hit.payload);
    const t = setTimeout(() => {
      s.offAny(h);
      rej(new Error(`timeout waiting for "${event}"`));
    }, ms);
    const h = (e, p) => {
      if (e === event && pred(p)) {
        clearTimeout(t);
        s.offAny(h);
        res(p);
      }
    };
    s.onAny(h);
  });
const absent = async (
  s,
  event,
  pred = () => true,
  ms = 1200,
  since = Date.now(),
) => {
  await sleep(ms);
  return !s.log.some(
    (l) => l.event === event && l.at >= since && pred(l.payload),
  );
};
const emit = (s, event, payload) =>
  new Promise((res) => {
    const t = setTimeout(
      () => res({ ok: false, error: { code: "NO_ACK" } }),
      4000,
    );
    s.emit(event, payload, (r) => {
      clearTimeout(t);
      res(r);
    });
  });
const count = (s, event) => s.log.filter((l) => l.event === event).length;

async function register(u) {
  const c = new Client();
  const r = await c.post("/auth/register", u);
  if (r.status !== 201)
    throw new Error(`register failed ${r.status} ${JSON.stringify(r.json)}`);
  return { c, id: r.json.data.user.id, u };
}

async function main() {
  const A = await register(mk("a")),
    B = await register(mk("b")),
    C = await register(mk("c"));
  const open = [];

  // ───────── handshake security
  let res = await rejection(connect(null, { cookie: undefined }));
  check(
    "no credentials -> connect_error UNAUTHORIZED",
    !res.connected && res.code === "UNAUTHORIZED",
    JSON.stringify(res),
  );
  res = await rejection(connect(A.c, { origin: "http://evil.example" }));
  check(
    "foreign Origin handshake refused",
    !res.connected,
    JSON.stringify(res),
  );
  res = await rejection(
    connect(null, { cookie: "access_token=garbage.token.value" }),
  );
  check(
    "garbage token -> INVALID_TOKEN",
    !res.connected && res.code === "INVALID_TOKEN",
    JSON.stringify(res),
  );
  const forged = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: A.id, sid: "x", role: "admin", iss: "connectly", aud: "connectly-web", exp: 9999999999 })).toString("base64url")}.`;
  res = await rejection(connect(null, { cookie: `access_token=${forged}` }));
  check("forged alg:none token refused", !res.connected, JSON.stringify(res));
  res = await rejection(
    connect(null, { cookie: undefined, auth: { token: A.c.accessToken } }),
  );
  check(
    "Bearer token in handshake.auth works (non-browser clients)",
    res.connected === true,
    JSON.stringify(res),
  );

  // ───────── connect + ready
  const sA = await opened(connect(A.c));
  open.push(sA);
  const ready = await waitFor(sA, "ready");
  check(
    'authenticated socket receives "ready" with userId',
    ready.userId === A.id && ready.unreadMessages === 0,
    JSON.stringify(ready),
  );
  const sC = await opened(connect(C.c));
  open.push(sC);
  await waitFor(sC, "ready");

  // ───────── conversation + permissions over REST
  let r = await A.c.post("/chat/conversations", { userId: A.id });
  check(
    "cannot start a conversation with yourself",
    r.status === 400,
    String(r.status),
  );
  r = await A.c.post("/chat/conversations", { userId: B.id });
  check(
    "start conversation -> 201",
    r.status === 201 &&
      /^[a-f0-9]{24}$/.test(r.json?.data?.conversation?.id ?? ""),
    JSON.stringify(r.json),
  );
  const convoId = r.json.data.conversation.id;
  const again = await A.c.post("/chat/conversations", { userId: B.id });
  check(
    "starting again returns the same thread (no duplicates)",
    again.json?.data?.conversation?.id === convoId,
  );
  const reverse = await B.c.post("/chat/conversations", { userId: A.id });
  check(
    "other side gets the same thread too",
    reverse.json?.data?.conversation?.id === convoId,
  );

  // ───────── sending to an OFFLINE recipient
  const ack1 = await emit(sA, "message:send", {
    conversationId: convoId,
    content: "Hello B!",
    clientId: "tmp-1",
  });
  check(
    "send ack ok with saved message + clientId echoed",
    ack1.ok &&
      ack1.message?.content === "Hello B!" &&
      ack1.message?.clientId === "tmp-1" &&
      ack1.message?.senderId === A.id,
    JSON.stringify(ack1),
  );
  check(
    "offline recipient: not yet delivered",
    ack1.message?.deliveredAt === null,
  );
  const echo = await waitFor(
    sA,
    "message:new",
    (m) => m.id === ack1.message.id,
  );
  check(
    "sender's own socket gets message:new echo (multi-device)",
    echo.clientId === "tmp-1",
  );

  // ───────── recipient comes online -> delivered
  const sB = await opened(connect(B.c));
  open.push(sB);
  const readyB = await waitFor(sB, "ready");
  check(
    'recipient "ready" shows 1 unread',
    readyB.unreadMessages === 1,
    JSON.stringify(readyB),
  );
  const deliv = await waitFor(sA, "message:delivered", (p) =>
    p.messageIds.includes(ack1.message.id),
  );
  check(
    "sender notified: delivered when recipient connects",
    deliv.conversationId === convoId,
  );
  r = await B.c.get("/chat/conversations");
  const listed = r.json?.data?.conversations?.find((x) => x.id === convoId);
  check(
    "inbox lists conversation with unread=1 + last message + user card",
    listed?.unread === 1 &&
      listed?.lastMessage?.content === "Hello B!" &&
      listed?.user?.username === A.u.username,
    JSON.stringify(r.json).slice(0, 300),
  );
  check(
    "user card exposes no email/password",
    !JSON.stringify(r.json).includes("email") &&
      !JSON.stringify(r.json).includes("password"),
  );
  r = await B.c.get("/chat/unread-count");
  check("REST unread-count = 1", r.json?.data?.unread === 1);

  // ───────── live message while both online + read receipts
  const t0 = Date.now();
  const ack2 = await emit(sB, "message:send", {
    conversationId: convoId,
    content: "Hi A, got it",
    replyTo: ack1.message.id,
  });
  check(
    "reply with replyTo works and embeds the quoted message",
    ack2.ok &&
      ack2.message?.replyTo?.id === ack1.message.id &&
      ack2.message.replyTo.content === "Hello B!",
    JSON.stringify(ack2),
  );
  const liveA = await waitFor(
    sA,
    "message:new",
    (m) => m.id === ack2.message.id,
  );
  check("online recipient gets message:new instantly", !!liveA);
  check(
    "delivered immediately when recipient is online",
    (
      await waitFor(sB, "message:delivered", (p) =>
        p.messageIds.includes(ack2.message.id),
      )
    ).messageIds.length === 1,
  );

  const rd = await emit(sB, "message:read", { conversationId: convoId });
  check(
    "message:read ack ok",
    rd.ok === true && rd.read >= 1,
    JSON.stringify(rd),
  );
  const readEv = await waitFor(sA, "message:read", (p) =>
    p.messageIds.includes(ack1.message.id),
  );
  check(
    "sender receives read receipt",
    readEv.readerId === B.id && !!readEv.readAt,
  );
  const unreadClear = await waitFor(
    sB,
    "conversation:unread",
    (p) => p.conversationId === convoId,
  );
  check("reader's devices get unread=0", unreadClear.unread === 0);
  r = await B.c.get("/chat/unread-count");
  check("unread count back to 0", r.json?.data?.unread === 0);

  // ───────── typing
  const tStart = Date.now();
  await emit(sA, "typing:start", { conversationId: convoId });
  const ty = await waitFor(
    sB,
    "typing",
    (p) => p.typing === true && p.userId === A.id,
  );
  check(
    "typing:start reaches the other participant only",
    ty.conversationId === convoId,
  );
  check(
    "typing is NOT leaked to a stranger",
    await absent(sC, "typing", () => true, 300, tStart),
  );
  await emit(sA, "typing:stop", { conversationId: convoId });
  check(
    "typing:stop -> typing=false",
    !!(await waitFor(
      sB,
      "typing",
      (p) => p.typing === false && p.userId === A.id,
    )),
  );
  const before = count(sB, "typing");
  await emit(sA, "typing:start", { conversationId: convoId });
  await waitFor(sB, "typing", (p) => p.typing === true, 2000).catch(() => null);
  await sleep(7000);
  check(
    "typing auto-stops after ~6s if client goes silent",
    sB.log
      .filter((l) => l.event === "typing")
      .slice(before)
      .some((l) => l.payload.typing === false),
  );
  const stranger = await emit(sC, "typing:start", { conversationId: convoId });
  check(
    "stranger cannot send typing for someone else's conversation",
    stranger.ok === false && stranger.error.code === "NOT_FOUND",
    JSON.stringify(stranger),
  );

  // ───────── presence
  let w = await emit(sA, "presence:watch", { userIds: [B.id] });
  check(
    "presence:watch (conversation partner) shows B online",
    w.ok && w.presence?.[0]?.userId === B.id && w.presence[0].online === true,
    JSON.stringify(w),
  );
  w = await emit(sC, "presence:watch", { userIds: [B.id] });
  check(
    "stranger cannot watch presence (empty result)",
    w.ok && w.presence.length === 0,
    JSON.stringify(w),
  );
  sB.disconnect();
  const off = await waitFor(
    sA,
    "presence:update",
    (p) => p.userId === B.id && p.online === false,
  );
  check("watcher told B went offline with lastSeenAt", !!off.lastSeenAt);
  const sB2 = await opened(connect(B.c));
  open.push(sB2);
  const on = await waitFor(
    sA,
    "presence:update",
    (p) => p.userId === B.id && p.online === true && p.lastSeenAt === null,
  );
  check("watcher told B is back online", !!on);

  // privacy toggle
  await B.c.patch("/users/me", { settings: { showOnlineStatus: false } });
  w = await emit(sA, "presence:watch", { userIds: [B.id] });
  check(
    "showOnlineStatus=false hides presence + lastSeen",
    w.presence?.[0]?.online === false && w.presence[0].lastSeenAt === null,
    JSON.stringify(w),
  );
  const since = Date.now();
  sB2.disconnect();
  await sleep(600);
  check(
    "no presence broadcast for users who hide status",
    !sA.log.some(
      (l) =>
        l.event === "presence:update" &&
        l.at >= since &&
        l.payload.userId === B.id,
    ),
  );
  await B.c.patch("/users/me", { settings: { showOnlineStatus: true } });
  const sB3 = await opened(connect(B.c));
  open.push(sB3);
  await waitFor(sB3, "ready");

  // ───────── validation + authorization over the socket
  let e = await emit(sA, "message:send", {
    conversationId: convoId,
    content: "x".repeat(2001),
  });
  check(
    "over-length message rejected (VALIDATION_ERROR)",
    e.ok === false && e.error.code === "VALIDATION_ERROR",
    JSON.stringify(e),
  );
  e = await emit(sA, "message:send", {
    conversationId: convoId,
    content: "   ",
  });
  check("empty message rejected", e.ok === false);
  e = await emit(sA, "message:send", {
    conversationId: convoId,
    content: "hi",
    senderId: B.id,
  });
  check(
    "forged senderId rejected (strict payload)",
    e.ok === false && e.error.code === "VALIDATION_ERROR",
  );
  e = await emit(sA, "message:send", {
    conversationId: "not-an-id",
    content: "hi",
  });
  check(
    "malformed conversationId rejected",
    e.ok === false && e.error.code === "VALIDATION_ERROR",
  );
  e = await emit(sC, "message:send", {
    conversationId: convoId,
    content: "sneaky",
  });
  check(
    "non-participant cannot send into someone else's conversation",
    e.ok === false && e.error.code === "NOT_FOUND",
    JSON.stringify(e),
  );
  e = await emit(sC, "message:read", { conversationId: convoId });
  check(
    "non-participant cannot mark-read",
    e.ok === false && e.error.code === "NOT_FOUND",
  );
  e = await emit(sA, "message:send", {
    conversationId: convoId,
    content: "pic",
    attachments: [
      { url: "https://evil.example/x.png", publicId: "x", type: "image" },
    ],
  });
  check(
    "attachment from a foreign URL rejected",
    e.ok === false &&
      ["INVALID_ATTACHMENT", "UPLOADS_DISABLED"].includes(e.error.code),
    JSON.stringify(e),
  );
  e = await emit(sA, "message:send", {
    conversationId: convoId,
    content: { $ne: null },
  });
  check("NoSQL operator payload rejected", e.ok === false);
  e = await emit(sA, "message:send", "just a string");
  check("non-object payload rejected", e.ok === false);
  sA.emit("message:send", {
    conversationId: convoId,
    content: "no ack callback",
  });
  await sleep(300);
  check(
    "missing ack callback does not crash the server",
    (await (await fetch(`${BASE}/health`)).json()).status === "ok",
  );
  check(
    "stranger socket received nothing from A<->B chat",
    count(sC, "message:new") === 0 &&
      count(sC, "message:read") === 0 &&
      count(sC, "message:delivered") === 0,
  );

  // ───────── history, edit, delete
  r = await A.c.get(`/chat/conversations/${convoId}/messages?limit=2`);
  check(
    "message history newest-first with cursor",
    r.status === 200 &&
      r.json.data.messages.length === 2 &&
      r.json.meta.nextCursor,
    JSON.stringify(r.json).slice(0, 250),
  );
  const page2 = await A.c.get(
    `/chat/conversations/${convoId}/messages?limit=2&cursor=${encodeURIComponent(r.json.meta.nextCursor)}`,
  );
  const all = [...r.json.data.messages, ...page2.json.data.messages];
  check(
    "cursor pagination has no duplicates",
    new Set(all.map((m) => m.id)).size === all.length,
  );
  r = await C.c.get(`/chat/conversations/${convoId}/messages`);
  check(
    "stranger cannot read the history (404)",
    r.status === 404,
    String(r.status),
  );

  const unreadBefore = (await B.c.get("/chat/unread-count")).json.data.unread; // includes the ack-less message sent earlier
  const m3 = await emit(sA, "message:send", {
    conversationId: convoId,
    content: "typo here",
  });
  await waitFor(sB3, "message:new", (m) => m.id === m3.message.id);
  r = await A.c.patch(`/chat/messages/${m3.message.id}`, {
    content: "fixed text",
  });
  check(
    "sender can edit own message",
    r.status === 200 &&
      r.json.data.message.content === "fixed text" &&
      !!r.json.data.message.editedAt,
    JSON.stringify(r.json).slice(0, 200),
  );
  check(
    "recipient receives message:edited live",
    (await waitFor(sB3, "message:edited", (m) => m.id === m3.message.id))
      .content === "fixed text",
  );
  r = await B.c.patch(`/chat/messages/${m3.message.id}`, { content: "hijack" });
  check(
    "recipient cannot edit sender's message",
    r.status === 404,
    String(r.status),
  );
  r = await B.c.del(`/chat/messages/${m3.message.id}?scope=everyone`);
  check(
    "recipient cannot delete-for-everyone someone else's message (403)",
    r.status === 403,
    String(r.status),
  );
  r = await A.c.del(`/chat/messages/${m3.message.id}?scope=everyone`);
  check("sender deletes for everyone -> 204", r.status === 204);
  const del = await waitFor(
    sB3,
    "message:deleted",
    (p) => p.messageId === m3.message.id,
  );
  check("recipient told live; scope=everyone", del.scope === "everyone");
  r = await B.c.get(`/chat/conversations/${convoId}/messages`);
  const tomb = r.json.data.messages.find((m) => m.id === m3.message.id);
  check(
    "deleted message is a tombstone with no content",
    tomb?.deleted === true &&
      tomb.content === "" &&
      !JSON.stringify(r.json).includes("fixed text"),
  );
  r = await B.c.get("/chat/unread-count");
  check(
    "deleting an unread message fixes the recipient's badge (back to the pre-send count)",
    r.json?.data?.unread === unreadBefore,
    `before=${unreadBefore} now=${r.json?.data?.unread}`,
  );
  const m4 = await emit(sA, "message:send", {
    conversationId: convoId,
    content: "delete-for-me test",
  });
  r = await A.c.del(`/chat/messages/${m4.message.id}?scope=me`);
  r = await A.c.get(`/chat/conversations/${convoId}/messages`);
  check(
    "delete-for-me hides it from me only",
    !r.json.data.messages.some((m) => m.id === m4.message.id),
  );
  r = await B.c.get(`/chat/conversations/${convoId}/messages`);
  check(
    "...but the other person still sees it",
    r.json.data.messages.some((m) => m.id === m4.message.id),
  );

  // ───────── read receipts off
  await B.c.patch("/users/me", { settings: { showReadReceipts: false } });
  const m5 = await emit(sA, "message:send", {
    conversationId: convoId,
    content: "will B reveal reading?",
  });
  await waitFor(sB3, "message:new", (m) => m.id === m5.message.id);
  const sinceRead = Date.now();
  await emit(sB3, "message:read", { conversationId: convoId });
  check(
    "showReadReceipts=false: sender gets NO read receipt",
    await absent(
      sA,
      "message:read",
      (p) => p.messageIds.includes(m5.message.id),
      800,
      sinceRead,
    ),
  );
  r = await B.c.get("/chat/unread-count");
  check(
    "...but the reader's own unread count still clears",
    r.json?.data?.unread === 0,
  );
  await B.c.patch("/users/me", { settings: { showReadReceipts: true } });

  // ───────── mute + hide
  r = await B.c.patch(`/chat/conversations/${convoId}/mute`, { muted: true });
  await emit(sA, "message:send", {
    conversationId: convoId,
    content: "muted ping",
  });
  await sleep(300);
  r = await B.c.get("/chat/unread-count");
  check(
    "muted conversations are excluded from the unread badge",
    r.json?.data?.unread === 0,
    JSON.stringify(r.json),
  );
  await B.c.patch(`/chat/conversations/${convoId}/mute`, { muted: false });
  r = await A.c.del(`/chat/conversations/${convoId}`);
  check("hide conversation -> 204", r.status === 204);
  r = await A.c.get("/chat/conversations");
  check(
    "hidden thread disappears from my inbox",
    !r.json.data.conversations.some((x) => x.id === convoId),
  );
  r = await B.c.get("/chat/conversations");
  check(
    "...and stays in the other person's inbox",
    r.json.data.conversations.some((x) => x.id === convoId),
  );
  await emit(sB3, "message:send", {
    conversationId: convoId,
    content: "B writes again",
  });
  r = await A.c.get("/chat/conversations");
  check(
    "a new message revives the hidden thread",
    r.json.data.conversations.some((x) => x.id === convoId),
  );
  r = await A.c.get(`/chat/conversations/${convoId}/messages`);
  check(
    "...with a clean slate (old messages stay hidden for me)",
    r.json.data.messages.length === 1 &&
      r.json.data.messages[0].content === "B writes again",
    JSON.stringify(r.json.data.messages.map((m) => m.content)),
  );

  // ───────── DM policies + blocks
  await C.c.patch("/users/me", { settings: { allowMessagesFrom: "none" } });
  r = await A.c.post("/chat/conversations", { userId: C.id });
  check(
    "allowMessagesFrom=none: cannot start a chat (403)",
    r.status === 403 && r.json.error.code === "MESSAGING_DISABLED",
    JSON.stringify(r.json),
  );
  await C.c.patch("/users/me", {
    settings: { allowMessagesFrom: "followers" },
  });
  r = await A.c.post("/chat/conversations", { userId: C.id });
  check(
    "allowMessagesFrom=followers: non-follower refused",
    r.status === 403 && r.json.error.code === "MESSAGING_FOLLOWERS_ONLY",
    JSON.stringify(r.json),
  );
  await A.c.post(`/users/${C.id}/follow`);
  r = await A.c.post("/chat/conversations", { userId: C.id });
  check("...and allowed after following", r.status === 201, String(r.status));

  await B.c.post(`/users/${A.id}/block`);
  e = await emit(sA, "message:send", {
    conversationId: convoId,
    content: "blocked?",
  });
  check(
    "blocked: socket send refused (MESSAGING_BLOCKED)",
    e.ok === false && e.error.code === "MESSAGING_BLOCKED",
    JSON.stringify(e),
  );
  r = await B.c.post(`/chat/conversations/${convoId}/messages`, {
    content: "blocker also cannot send",
  });
  check(
    "blocker cannot send either (REST)",
    r.status === 403 && r.json.error.code === "MESSAGING_BLOCKED",
  );
  const sinceTyping = Date.now();
  e = await emit(sA, "typing:start", { conversationId: convoId });
  check(
    "blocked: typing indicator refused and not leaked",
    e.ok === false &&
      (await absent(sB3, "typing", (p) => p.userId === A.id, 400, sinceTyping)),
  );
  await B.c.del(`/users/${A.id}/block`);

  // ───────── flooding / frame size
  const results = await Promise.all(
    Array.from({ length: 30 }, (_, i) =>
      emit(sA, "message:send", {
        conversationId: convoId,
        content: `flood ${i}`,
      }),
    ),
  );
  const limited = results.filter(
    (x) => x.ok === false && x.error.code === "RATE_LIMITED",
  ).length;
  check(
    "per-socket send flood is rate limited",
    limited >= 5 && results.some((x) => x.ok),
    `limited=${limited}`,
  );

  const big = await opened(connect(C.c));
  open.push(big);
  const closed = new Promise((r2) =>
    big.once("disconnect", (reason) => r2(reason)),
  );
  big.emit("message:send", {
    conversationId: convoId,
    content: "z".repeat(200_000),
  });
  const why = await Promise.race([
    closed,
    sleep(3000).then(() => "still-open"),
  ]);
  check(
    "oversized frame (200KB) drops the connection",
    why !== "still-open",
    String(why),
  );

  // ───────── session revocation closes sockets
  const sA2 = await opened(connect(A.c));
  open.push(sA2);
  const gone = new Promise((r2) =>
    sA2.once("disconnect", (reason) => r2(reason)),
  );
  await A.c.post("/auth/logout-all");
  const rev = await Promise.race([gone, sleep(3000).then(() => "still-open")]);
  check(
    "logout-all disconnects live sockets immediately",
    rev !== "still-open",
    String(rev),
  );
  check(
    "...after sending auth:revoked",
    sA2.log.some((l) => l.event === "auth:revoked"),
  );
  res = await rejection(connect(A.c));
  check(
    "revoked session cannot reconnect",
    !res.connected,
    JSON.stringify(res),
  );

  const admin = new Client();
  await admin.post("/auth/login", {
    identifier: process.env.ADMIN_USERNAME ?? "siteadmin",
    password: process.env.ADMIN_PASSWORD,
  });
  const sB4 = await opened(connect(B.c));
  open.push(sB4);
  const bGone = new Promise((r2) =>
    sB4.once("disconnect", (reason) => r2(reason)),
  );
  r = await admin.post(`/admin/users/${B.id}/suspend`, {
    reason: "realtime test",
    days: 1,
  });
  const susp = await Promise.race([
    bGone,
    sleep(3000).then(() => "still-open"),
  ]);
  check(
    "admin suspension kicks the user's sockets",
    r.status === 200 && susp !== "still-open",
    `${r.status} ${susp}`,
  );

  for (const s of open) s.disconnect();
  finish();
}

main().catch((e) => {
  console.error("realtime e2e crashed:", e);
  process.exit(2);
});
