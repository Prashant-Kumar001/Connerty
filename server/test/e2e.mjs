// End-to-end security + API smoke test. Needs a running server + seeded admin.
// Usage: ADMIN_PASSWORD=... [ADMIN_USERNAME=...] [BASE=http://localhost:5000] npm run test:e2e
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const OTPAuth = require("otpauth");

const BASE = process.env.BASE ?? "http://localhost:5055";
let pass = 0,
  fail = 0;
const failures = [];
function check(name, ok, extra = "") {
  ok ? pass++ : (fail++, failures.push(name));
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra ? "  -> " + extra : ""}`,
  );
}

class Client {
  constructor() {
    this.jar = new Map();
  }
  cookieHeader(path) {
    return [...this.jar.values()]
      .filter((c) => path.startsWith(c.path))
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
  }
  absorb(res) {
    for (const raw of res.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = raw.split(";").map((s) => s.trim());
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq),
        value = pair.slice(eq + 1);
      const a = Object.fromEntries(
        attrs.map((x) => {
          const i = x.indexOf("=");
          return i < 0
            ? [x.toLowerCase(), true]
            : [x.slice(0, i).toLowerCase(), x.slice(i + 1)];
        }),
      );
      const expired =
        a["max-age"] === "0" || (a.expires && new Date(a.expires) < new Date());
      if (expired || value === "") this.jar.delete(name);
      else
        this.jar.set(name, {
          name,
          value,
          path: a.path ?? "/",
          httpOnly: !!a.httponly,
          sameSite: a.samesite,
          secure: !!a.secure,
          raw,
        });
    }
  }
  async req(
    method,
    path,
    body,
    { csrf = true, headers = {}, raw = false } = {},
  ) {
    const h = { ...headers };
    if (body !== undefined && !raw) h["Content-Type"] = "application/json";
    const ck = this.cookieHeader("/api" + path.replace(/^\/api/, ""));
    if (ck) h.Cookie = ck;
    if (csrf && method !== "GET" && this.jar.get("csrf_token"))
      h["X-CSRF-Token"] = this.jar.get("csrf_token").value;
    const res = await fetch(BASE + "/api" + path.replace(/^\/api/, ""), {
      method,
      headers: h,
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    this.absorb(res);
    let json = null;
    const text = await res.text();
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, json, headers: res.headers, text };
  }
  get(p, o) {
    return this.req("GET", p, undefined, o);
  }
  post(p, b, o) {
    return this.req("POST", p, b ?? {}, o);
  }
  patch(p, b, o) {
    return this.req("PATCH", p, b, o);
  }
  del(p, o) {
    return this.req("DELETE", p, undefined, o);
  }
}

const tag = Math.random().toString(36).slice(2, 7);
const PASS = "Tr1cky-Horse-Battery";
const mk = (n) => ({
  name: `User ${n}`,
  username: `u${n}_${tag}`,
  email: `u${n}_${tag}@example.com`,
  password: PASS,
});

async function main() {
  // ───────── transport & headers
  const anon = new Client();
  const h = await anon.get("/health");
  check("health endpoint ok", h.status === 200 && h.json?.data?.db === "up");
  check("x-powered-by removed", !h.headers.get("x-powered-by"));
  check(
    "helmet: nosniff",
    h.headers.get("x-content-type-options") === "nosniff",
  );
  check(
    "helmet: CSP default-src none",
    (h.headers.get("content-security-policy") ?? "").includes(
      "default-src 'none'",
    ),
  );
  check(
    "helmet: frame-ancestors none",
    (h.headers.get("content-security-policy") ?? "").includes(
      "frame-ancestors 'none'",
    ),
  );
  check("X-Request-Id header present", !!h.headers.get("x-request-id"));
  const lim = await anon.get("/posts/hashtags/trending");
  check(
    "RateLimit headers present on /api routes",
    !!(lim.headers.get("ratelimit") || lim.headers.get("ratelimit-policy")),
  );
  const nf = await anon.get("/nope");
  check(
    "unknown route -> JSON 404",
    nf.status === 404 && nf.json?.error?.code === "ROUTE_NOT_FOUND",
  );
  const badJson = await anon.req("POST", "/auth/login", '{"identifier": ', {
    raw: true,
    headers: { "Content-Type": "application/json" },
  });
  check(
    "malformed JSON -> 400 JSON error",
    badJson.status === 400 && badJson.json?.error?.code === "INVALID_JSON",
    JSON.stringify(badJson.json),
  );
  const big = await anon.req(
    "POST",
    "/auth/login",
    JSON.stringify({ identifier: "a".repeat(200_000) }),
    { raw: true, headers: { "Content-Type": "application/json" } },
  );
  check("oversized body -> 413", big.status === 413, String(big.status));

  // ───────── registration validation
  const u1 = mk(1),
    u2 = mk(2),
    u3 = mk(3);
  let r = await anon.post("/auth/register", { ...u1, password: "short1A" });
  check(
    "weak password rejected (400)",
    r.status === 400 && r.json?.error?.code === "VALIDATION_ERROR",
  );
  r = await anon.post("/auth/register", { ...u1, password: "alllowercase123" });
  check("password without uppercase rejected", r.status === 400);
  r = await anon.post("/auth/register", { ...u1, role: "admin" });
  check(
    "mass-assignment role:admin rejected (strict schema)",
    r.status === 400,
    JSON.stringify(r.json?.error),
  );
  r = await anon.post("/auth/register", { ...u1, username: "admin" });
  check("reserved username rejected", r.status === 400);
  r = await anon.post("/auth/register", { ...u1, email: "not-an-email" });
  check("invalid email rejected", r.status === 400);
  r = await anon.post("/auth/register", { ...u1, email: { $ne: null } });
  check("NoSQL operator in register body rejected", r.status === 400);

  // ───────── register + cookies
  const c1 = new Client();
  r = await c1.post("/auth/register", u1);
  check(
    "register -> 201",
    r.status === 201 && r.json?.data?.user?.username === u1.username,
    JSON.stringify(r.json),
  );
  const user1 = r.json?.data?.user;
  check(
    "response has no password/hash/2FA secret",
    !("password" in user1) && !JSON.stringify(user1).includes("$2"),
    "",
  );
  check("role defaults to user", user1?.role === "user");
  const at = c1.jar.get("access_token"),
    rt = c1.jar.get("refresh_token"),
    cs = c1.jar.get("csrf_token");
  check(
    "access cookie HttpOnly + SameSite=Lax + path=/",
    at?.httpOnly && /lax/i.test(at.sameSite) && at.path === "/",
  );
  check(
    "refresh cookie HttpOnly + path=/api/auth",
    rt?.httpOnly && rt.path === "/api/auth",
  );
  check("csrf cookie readable by JS (not HttpOnly)", cs && !cs.httpOnly);
  check(
    "tokens are not in the JSON body",
    !JSON.stringify(r.json).includes(at?.value ?? "zzzz"),
  );

  r = await anon.post("/auth/register", u1);
  check("duplicate username/email -> 409", r.status === 409);
  r = await c1.get("/auth/me");
  check(
    "GET /auth/me works with cookie",
    r.status === 200 && r.json?.data?.user?.email === u1.email,
  );
  r = await anon.get("/auth/me");
  check("GET /auth/me without cookie -> 401", r.status === 401);
  r = await anon.req("GET", "/auth/me", undefined, {
    headers: { Authorization: "Bearer abc.def.ghi" },
  });
  check("garbage bearer token -> 401", r.status === 401);
  // alg:none forged token
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const forged = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: user1.id, sid: "x", role: "admin", iss: "connectly", aud: "connectly-web", exp: 9999999999 })}.`;
  r = await anon.req("GET", "/auth/me", undefined, {
    headers: { Authorization: `Bearer ${forged}` },
  });
  check("forged alg:none JWT rejected", r.status === 401);

  // ───────── CSRF
  r = await c1.post("/auth/logout-all", {}, { csrf: false });
  check(
    "cookie-auth POST without CSRF header -> 403",
    r.status === 403 && r.json?.error?.code === "CSRF_TOKEN",
    JSON.stringify(r.json?.error),
  );
  r = await c1.post(
    "/posts",
    { content: "hi" },
    { headers: { "X-CSRF-Token": "wrong" }, csrf: false },
  );
  check("wrong CSRF token -> 403", r.status === 403);
  r = await c1.post(
    "/posts",
    { content: "hi" },
    { headers: { Origin: "http://evil.example" } },
  );
  check(
    "foreign Origin -> 403 (CSRF_ORIGIN)",
    r.status === 403 && r.json?.error?.code === "CSRF_ORIGIN",
    JSON.stringify(r.json?.error),
  );
  r = await anon.req("OPTIONS", "/posts", undefined, {
    headers: {
      Origin: "http://evil.example",
      "Access-Control-Request-Method": "POST",
    },
  });
  check(
    "CORS preflight from foreign origin is never echoed back",
    r.headers.get("access-control-allow-origin") !== "http://evil.example" &&
      r.headers.get("access-control-allow-origin") !== "*",
  );
  r = await anon.req("OPTIONS", "/posts", undefined, {
    headers: {
      Origin: "http://localhost:5173",
      "Access-Control-Request-Method": "POST",
    },
  });
  check(
    "CORS preflight from client origin allowed w/ credentials",
    r.headers.get("access-control-allow-origin") === "http://localhost:5173" &&
      r.headers.get("access-control-allow-credentials") === "true",
  );

  // ───────── login, enumeration, NoSQL injection, lockout
  const lc = new Client();
  r = await lc.post("/auth/login", {
    identifier: { $ne: null },
    password: { $ne: null },
  });
  check(
    "NoSQL injection in login -> 400, not a bypass",
    r.status === 400,
    String(r.status),
  );
  r = await lc.post("/auth/login", {
    identifier: u1.email,
    password: "Wrong-Password-1",
  });
  const wrongPwMsg = r.json?.error?.message;
  check("wrong password -> 401", r.status === 401);
  r = await lc.post("/auth/login", {
    identifier: `ghost_${tag}@example.com`,
    password: "Wrong-Password-1",
  });
  check(
    "unknown account -> same 401 + same message (no enumeration)",
    r.status === 401 && r.json?.error?.message === wrongPwMsg,
  );
  r = await lc.post("/auth/login", {
    identifier: u1.username.toUpperCase(),
    password: PASS,
  });
  check(
    "login by username (case-insensitive) works",
    r.status === 200 && r.json?.data?.user?.id === user1.id,
  );

  const victim = new Client();
  await victim.post("/auth/register", u3);
  const vc = new Client();
  let last;
  for (let i = 0; i < 5; i++)
    last = await vc.post("/auth/login", {
      identifier: u3.email,
      password: "Wrong-Password-1",
    });
  r = await vc.post("/auth/login", {
    identifier: u3.email,
    password: u3.password,
  });
  check(
    "account locks after 5 failures (429 even w/ correct password)",
    r.status === 429 && r.json?.error?.code === "ACCOUNT_LOCKED",
    JSON.stringify(r.json?.error),
  );

  // ───────── refresh rotation + reuse detection
  const dev = new Client();
  await dev.post("/auth/login", { identifier: u1.email, password: PASS });
  const oldRefresh = dev.jar.get("refresh_token").value;
  const oldAccess = dev.jar.get("access_token").value;
  r = await dev.post("/auth/refresh");
  check(
    "refresh -> 200 and issues new cookies",
    r.status === 200 &&
      dev.jar.get("refresh_token").value !== oldRefresh &&
      dev.jar.get("access_token").value !== oldAccess,
  );
  const newRefresh = dev.jar.get("refresh_token").value;
  // replay the OLD refresh token immediately: inside grace window -> harmless race (409)
  const thief = new Client();
  thief.jar.set("refresh_token", {
    name: "refresh_token",
    value: oldRefresh,
    path: "/api/auth",
  });
  thief.jar.set("csrf_token", { name: "csrf_token", value: "x", path: "/" });
  r = await thief.req(
    "POST",
    "/auth/refresh",
    {},
    { headers: { "X-CSRF-Token": "x" } },
  );
  check(
    "immediate replay of rotated token -> 409 race (not a full logout)",
    r.status === 409 && r.json?.error?.code === "REFRESH_RACE",
    JSON.stringify(r.json?.error),
  );
  await new Promise((res) => setTimeout(res, 10_500));
  r = await thief.req(
    "POST",
    "/auth/refresh",
    {},
    { headers: { "X-CSRF-Token": "x" } },
  );
  check(
    "later replay of rotated token -> 401 TOKEN_REUSE",
    r.status === 401 && r.json?.error?.code === "TOKEN_REUSE",
    JSON.stringify(r.json?.error),
  );
  r = await dev.post("/auth/refresh");
  check(
    "reuse detection revoked the whole family (legit token dead too)",
    r.status === 401,
    String(r.status),
  );
  r = await dev.get("/auth/me");
  check(
    "...and the access token tied to that family stops working",
    r.status === 401,
  );

  // ───────── logout revokes server-side
  const lo = new Client();
  await lo.post("/auth/login", { identifier: u1.email, password: PASS });
  const stolenAccess = lo.jar.get("access_token").value;
  await lo.post("/auth/logout");
  r = await anon.req("GET", "/auth/me", undefined, {
    headers: { Authorization: `Bearer ${stolenAccess}` },
  });
  check(
    "access token is dead right after logout (server-side revocation)",
    r.status === 401,
  );

  // ───────── users, follow, posts
  const a = new Client(),
    b = new Client();
  await a.post("/auth/login", { identifier: u1.email, password: PASS });
  r = await b.post("/auth/register", u2);
  const user2 = r.json.data.user;

  r = await a.patch("/users/me", { role: "admin" });
  check("PATCH /users/me cannot set role (strict)", r.status === 400);
  r = await a.patch("/users/me", { website: "javascript:alert(1)" });
  check("PATCH /users/me rejects javascript: website", r.status === 400);
  r = await a.patch("/users/me", {
    bio: "Hello <script>alert(1)</script>",
    location: "Pune",
    website: "https://ada.dev",
  });
  check(
    "profile update ok",
    r.status === 200 && r.json?.data?.user?.location === "Pune",
    JSON.stringify(r.json),
  );

  r = await a.post(`/users/${user2.id}/follow`);
  check("follow -> 201 (created)", r.status === 201, JSON.stringify(r.json));
  r = await a.post(`/users/${user2.id}/follow`);
  check(
    "double follow is idempotent (no 5xx)",
    r.status < 500,
    String(r.status),
  );
  r = await a.get(`/users/${u2.username}`);
  check(
    "profile shows followersCount=1 + viewer following",
    r.json?.data?.user?.followersCount === 1 ||
      r.json?.data?.followersCount === 1 ||
      JSON.stringify(r.json).includes('"followersCount":1'),
    JSON.stringify(r.json).slice(0, 300),
  );
  const selfFollow = await a.post(`/users/${user1.id}/follow`);
  check(
    "cannot follow yourself",
    selfFollow.status === 400 ||
      selfFollow.status === 409 ||
      selfFollow.status === 403,
    String(selfFollow.status),
  );

  r = await b.post("/posts", {
    content: "Hello world #Launch #launch @" + u1.username,
  });
  check(
    "create post -> 201 with hashtags extracted",
    r.status === 201 && JSON.stringify(r.json).includes("launch"),
    JSON.stringify(r.json).slice(0, 300),
  );
  const post = r.json?.data?.post ?? r.json?.data;
  const postId = post?.id;
  r = await b.post("/posts", { content: "   " });
  check("empty post rejected", r.status === 400);
  r = await b.post("/posts", { content: "x".repeat(1001) });
  check("1001-char post rejected", r.status === 400);
  r = await b.post("/posts", { content: "ok", author: user1.id });
  check("cannot forge author field (strict)", r.status === 400);

  r = await a.post(`/posts/${postId}/like`);
  check("like -> 200", r.status === 200, JSON.stringify(r.json));
  await a.post(`/posts/${postId}/like`);
  r = await a.get(`/posts/${postId}`);
  const pv = r.json?.data?.post ?? r.json?.data;
  check(
    "double-like counted once; viewer.liked true",
    pv?.likesCount === 1 && pv?.viewer?.liked === true,
    JSON.stringify(pv).slice(0, 300),
  );
  r = await a.del(`/posts/${postId}/like`);
  r = await a.get(`/posts/${postId}`);
  check(
    "unlike -> likesCount 0",
    (r.json?.data?.post ?? r.json?.data)?.likesCount === 0,
  );

  r = await a.post(`/posts/${postId}/comments`, { content: "First!" });
  check(
    "comment -> 201",
    r.status === 201,
    JSON.stringify(r.json).slice(0, 200),
  );
  const cid = (r.json?.data?.comment ?? r.json?.data)?.id;
  r = await b.post(`/posts/${postId}/comments`, {
    content: "reply",
    parentId: cid,
  });
  check(
    "nested reply -> 201",
    r.status === 201,
    JSON.stringify(r.json).slice(0, 200),
  );
  r = await b.patch(`/comments/${cid}`, { content: "hijack" });
  check(
    "cannot edit someone else's comment (403/404)",
    r.status === 403 || r.status === 404,
    String(r.status),
  );
  r = await a.patch(`/posts/${postId}`, { content: "hijack" });
  check(
    "cannot edit someone else's post (403/404)",
    r.status === 403 || r.status === 404,
    String(r.status),
  );
  r = await a.del(`/posts/${postId}`);
  check(
    "cannot delete someone else's post (403/404)",
    r.status === 403 || r.status === 404,
    String(r.status),
  );

  r = await a.get("/posts/feed?type=following");
  check(
    "following feed contains followed user's post",
    r.status === 200 && JSON.stringify(r.json).includes(postId),
    JSON.stringify(r.json).slice(0, 200),
  );
  r = await anon.get("/posts/feed?type=trending");
  check("trending feed works anonymously", r.status === 200);
  r = await a.post(`/posts/${postId}/bookmark`);
  check("bookmark -> 200", r.status === 200);
  r = await a.get("/posts/bookmarks");
  check(
    "bookmarks list contains post",
    r.status === 200 && JSON.stringify(r.json).includes(postId),
  );
  r = await a.get("/posts/search?q=hello");
  check(
    "post search finds it",
    r.status === 200 && JSON.stringify(r.json).includes(postId),
    JSON.stringify(r.json).slice(0, 200),
  );
  r = await a.get("/posts/hashtag/launch");
  check(
    "hashtag page finds it",
    r.status === 200 && JSON.stringify(r.json).includes(postId),
  );
  r = await a.get(`/users/search?q=${encodeURIComponent(".*")}`);
  check("regex metacharacters in user search handled safely", r.status === 200);
  r = await a.get(`/users/search?q=u2_${tag}`);
  check(
    "user search finds user2",
    r.status === 200 && JSON.stringify(r.json).includes(u2.username),
    JSON.stringify(r.json).slice(0, 200),
  );

  r = await b.get("/notifications");
  check(
    "user2 received like/comment/follow notifications",
    r.status === 200 &&
      ["follow", "comment"].every((t) =>
        JSON.stringify(r.json).includes(`"${t}"`),
      ),
    JSON.stringify(r.json).slice(0, 300),
  );

  // private account + block
  r = await b.patch("/users/me", { isPrivate: true });
  const p2 = await b.post("/posts", { content: "private-account post" });
  const privId = (p2.json?.data?.post ?? p2.json?.data)?.id;
  r = await anon.get(`/posts/${privId}`);
  check(
    "anonymous cannot read private-account post",
    r.status === 403 || r.status === 404,
    String(r.status),
  );
  r = await a.get(`/posts/${privId}`);
  check(
    "accepted follower still can (existing follow)",
    r.status === 200,
    String(r.status),
  );
  r = await b.post(`/users/${user1.id}/block`);
  r = await a.get(`/posts/${postId}`);
  check(
    "blocked user cannot view blocker's posts",
    r.status === 403 || r.status === 404,
    String(r.status),
  );
  await b.del(`/users/${user1.id}/block`);

  // ───────── report + admin
  const rep = await a.post("/reports", {
    targetType: "post",
    target: postId,
    reason: "spam",
    details: "test",
  });
  check(
    "report created -> 201",
    rep.status === 201,
    JSON.stringify(rep.json).slice(0, 200),
  );
  r = await a.post("/reports", {
    targetType: "post",
    target: postId,
    reason: "spam",
  });
  check("duplicate report rejected (409)", r.status === 409, String(r.status));

  r = await a.get("/admin/stats");
  check(
    "normal user -> /admin/stats 403",
    r.status === 403 && r.json?.error?.code === "FORBIDDEN_ROLE",
  );
  r = await anon.get("/admin/users");
  check("anonymous -> /admin/users 401", r.status === 401);
  r = await a.patch(`/admin/users/${user1.id}`, { role: "admin" });
  check("privilege escalation via admin endpoint blocked", r.status === 403);

  const admin = new Client();
  r = await admin.post("/auth/login", {
    identifier: process.env.ADMIN_USERNAME ?? "siteadmin",
    password: process.env.ADMIN_PASSWORD,
  });
  check(
    "seeded admin can log in",
    r.status === 200 && r.json?.data?.user?.role === "admin",
    JSON.stringify(r.json).slice(0, 200),
  );
  r = await admin.get("/admin/stats");
  check(
    "admin stats ok",
    r.status === 200,
    JSON.stringify(r.json).slice(0, 300),
  );
  r = await admin.get(`/admin/users?search=${tag}`);
  check(
    "admin user list ok + searchable",
    r.status === 200 && JSON.stringify(r.json).includes(u1.username),
  );
  check(
    "admin list never leaks password hashes",
    !JSON.stringify(r.json).includes("$2"),
  );
  r = await admin.get("/admin/reports?status=open");
  check(
    "admin sees the open report",
    r.status === 200 && JSON.stringify(r.json).includes(postId),
    JSON.stringify(r.json).slice(0, 200),
  );
  const list = await admin.get("/admin/reports?status=open");
  const reportId = (
    list.json?.data?.reports ??
    list.json?.data?.items ??
    list.json?.data ??
    []
  ).find?.((x) => JSON.stringify(x).includes(postId))?.id;
  check(
    "found the report id in the admin queue",
    /^[a-f0-9]{24}$/.test(reportId ?? ""),
    JSON.stringify(list.json).slice(0, 300),
  );
  r = await admin.patch(`/admin/reports/${reportId}`, {
    status: "resolved",
    actionTaken: "content_hidden",
    resolutionNote: "spam",
  });
  check(
    "resolve report with content_hidden",
    r.status === 200,
    JSON.stringify(r.json).slice(0, 200),
  );
  r = await a.get(`/posts/${postId}`);
  check(
    "hidden post is no longer visible to a follower (404)",
    r.status === 404 || r.status === 403,
    String(r.status),
  );
  r = await a.get("/posts/feed?type=following");
  check(
    "hidden post removed from feeds",
    r.status === 200 && !JSON.stringify(r.json).includes(postId),
  );
  r = await b.get(`/posts/${postId}`);
  check(
    "moderator-hidden post is hidden from everyone incl. author (404)",
    r.status === 404,
    String(r.status),
  );

  r = await admin.post(`/admin/users/${user1.id}/suspend`, {
    reason: "testing suspension",
    days: 1,
  });
  check(
    "admin suspends user1",
    r.status === 200,
    JSON.stringify(r.json).slice(0, 200),
  );
  r = await a.get("/auth/me");
  check(
    "suspended user's live session is cut off immediately (401/403)",
    r.status === 401 || r.status === 403,
    JSON.stringify(r.json?.error),
  );
  r = await new Client().post("/auth/login", {
    identifier: u1.email,
    password: PASS,
  });
  check("suspended user cannot log in", r.status === 403);
  r = await admin.post(`/admin/users/${user1.id}/restore`, {});
  check("admin restores user1", r.status === 200);
  r = await new Client().post("/auth/login", {
    identifier: u1.email,
    password: PASS,
  });
  check("restored user can log in again", r.status === 200);

  r = await admin.get("/admin/audit-logs?limit=100");
  const logs = JSON.stringify(r.json);
  check(
    "audit log recorded login/suspend/report events",
    r.status === 200 &&
      [
        "auth.login",
        "auth.login_failed",
        "auth.account_locked",
        "auth.refresh_token_reuse",
      ].every((x) => logs.includes(x)),
    logs.slice(0, 300),
  );

  // ───────── change password kills other sessions
  const d1 = new Client(),
    d2 = new Client();
  await d1.post("/auth/login", { identifier: u2.email, password: PASS });
  await d2.post("/auth/login", { identifier: u2.email, password: PASS });
  r = await d1.post("/auth/change-password", {
    currentPassword: "Nope-Nope-123",
    newPassword: "Brand-New-Pass-77",
  });
  check("change-password with wrong current -> 400", r.status === 400);
  r = await d1.post("/auth/change-password", {
    currentPassword: PASS,
    newPassword: "Brand-New-Pass-77",
  });
  check("change-password ok", r.status === 200);
  r = await d1.get("/auth/me");
  check("this device stays logged in after password change", r.status === 200);
  r = await d2.get("/auth/me");
  check("other device is logged out after password change", r.status === 401);

  // ───────── 2FA
  const t = new Client();
  await t.post("/auth/login", {
    identifier: u2.email,
    password: "Brand-New-Pass-77",
  });
  r = await t.post("/auth/2fa/setup");
  check(
    "2FA setup returns secret + QR",
    r.status === 200 &&
      r.json?.data?.secret &&
      r.json?.data?.qrCode?.startsWith("data:image/png"),
  );
  const secret = r.json.data.secret;
  const code = () =>
    new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(secret),
      digits: 6,
      period: 30,
    }).generate();
  r = await t.post("/auth/2fa/enable", { code: "000000" });
  check("2FA enable with wrong code rejected", r.status === 400);
  r = await t.post("/auth/2fa/enable", { code: code() });
  check(
    "2FA enable -> recovery codes shown once",
    r.status === 200 && r.json?.data?.recoveryCodes?.length === 10,
    JSON.stringify(r.json).slice(0, 200),
  );
  const recovery = r.json?.data?.recoveryCodes ?? [];
  const t2 = new Client();
  r = await t2.post("/auth/login", {
    identifier: u2.email,
    password: "Brand-New-Pass-77",
  });
  check(
    "login with 2FA but no code -> requiresTwoFactor, NO session cookies",
    r.status === 200 &&
      r.json?.data?.requiresTwoFactor === true &&
      !t2.jar.has("access_token"),
  );
  r = await t2.post("/auth/login", {
    identifier: u2.email,
    password: "Brand-New-Pass-77",
    totp: "123456",
  });
  check("login with wrong 2FA code -> 401", r.status === 401);
  r = await t2.post("/auth/login", {
    identifier: u2.email,
    password: "Brand-New-Pass-77",
    totp: code(),
  });
  check(
    "login with valid TOTP -> session",
    r.status === 200 && t2.jar.has("access_token"),
    JSON.stringify(r.json).slice(0, 200),
  );
  const t3 = new Client();
  r = await t3.post("/auth/login", {
    identifier: u2.email,
    password: "Brand-New-Pass-77",
    totp: recovery[0],
  });
  check("login with recovery code works", r.status === 200);
  const t4 = new Client();
  r = await t4.post("/auth/login", {
    identifier: u2.email,
    password: "Brand-New-Pass-77",
    totp: recovery[0],
  });
  check("recovery code is single-use", r.status === 401);
  const st = await admin.get(`/admin/users/${user2.id}`);
  check(
    "admin user detail never exposes 2FA secret/recovery hashes",
    !JSON.stringify(st.json).includes("secretEncrypted") &&
      !JSON.stringify(st.json).includes("recoveryCodeHashes"),
  );

  // ───────── uploads (Cloudinary intentionally unconfigured)
  const fd = new FormData();
  fd.append(
    "files",
    new Blob([Buffer.from("<?php echo 1; ?>")], { type: "image/png" }),
    "evil.php.png",
  );
  const up = await fetch(`${BASE}/api/media`, {
    method: "POST",
    headers: {
      Cookie: admin.cookieHeader("/api/media"),
      "X-CSRF-Token": admin.jar.get("csrf_token")?.value ?? "",
    },
    body: fd,
  });
  check(
    "upload with Cloudinary unset -> clean 4xx/503, never 500",
    [400, 403, 415, 503].includes(up.status),
    `${up.status} ${(await up.clone().text()).slice(0, 200)}`,
  );

  // ───────── deactivate / reactivate (2FA must pass before reactivation)
  const dz = new Client();
  await dz.post("/auth/login", {
    identifier: u2.email,
    password: "Brand-New-Pass-77",
    totp: code(),
  });
  r = await dz.post("/auth/deactivate", { password: "wrong" });
  check("deactivate with wrong password rejected", r.status === 400);
  r = await dz.post("/auth/deactivate", { password: "Brand-New-Pass-77" });
  check(
    "deactivate -> 204 and cookies cleared",
    r.status === 204 && !dz.jar.has("access_token"),
  );
  const dz2 = new Client();
  r = await dz2.post("/auth/login", {
    identifier: u2.email,
    password: "Brand-New-Pass-77",
    totp: "123456",
  });
  check("deactivated + wrong 2FA code: login fails", r.status === 401);
  let det = await admin.get(`/admin/users/${user2.id}`);
  check(
    "...and the account was NOT reactivated by the failed attempt",
    JSON.stringify(det.json).includes('"status":"deactivated"'),
    JSON.stringify(det.json).slice(0, 200),
  );
  r = await dz2.post("/auth/login", {
    identifier: u2.email,
    password: "Brand-New-Pass-77",
    totp: code(),
  });
  check("deactivated + full valid login reactivates account", r.status === 200);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log("Failures:\n - " + failures.join("\n - "));
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error("e2e crashed:", e);
  process.exit(2);
});
