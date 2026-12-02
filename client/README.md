# Connectly

A secure, real-time social network built with **MongoDB, Express, React, Node.js and TypeScript**, using **shadcn/ui + Tailwind** for the interface.

> Build status: **All 5 phases complete.** Secure REST API, admin/moderation, real-time chat and notifications, and the full React app: feed, composer, post detail with nested comments, profiles, explore/search, direct messages, notifications, settings, and the admin panel.

## Quick start

```bash
# 1. Install everything (npm workspaces: server + client)
npm install

# 2. Start MongoDB (Docker) - or point MONGODB_URI at Atlas / a local install
npm run db:up

# 3. Configure the server
cp server/.env.example server/.env
#    generate the three secrets and paste them into server/.env:
node -e "console.log('JWT_ACCESS_SECRET='  + require('crypto').randomBytes(64).toString('hex'))"
node -e "console.log('JWT_REFRESH_SECRET=' + require('crypto').randomBytes(64).toString('hex'))"
node -e "console.log('ENCRYPTION_KEY='     + require('crypto').randomBytes(32).toString('hex'))"

# 4. (client) configure
cp client/.env.example client/.env

# 5. Create the first administrator (set ADMIN_EMAIL / ADMIN_USERNAME / ADMIN_PASSWORD in server/.env first)
npm run seed:admin

# 6. Run the API on http://localhost:5000 ...
npm run dev:server

# 7. ... and the web app on http://localhost:5173 (second terminal)
npm run dev:client
```

Open **<http://localhost:5173>** (use exactly this address: the server's CORS and CSRF origin check expects it, and Vite proxies `/api` and `/socket.io` so the HTTP-only cookies stay same-origin). To point the dev proxy at a different API port set `VITE_DEV_PROXY_TARGET` in `client/.env`.

Sign in with the seeded administrator and choose **Admin** in the sidebar for the overview, users, posts, reports and audit log. Moderators see the same panel without the admin-only controls.

Emails (verification, password reset) are printed to the server log until you configure SMTP. Media uploads need Cloudinary credentials; without them upload endpoints return a clean `503`.

### Tests

Both suites run against a live server and a real MongoDB, so point them at a **dev database** (they create users). Pass your seeded admin password and, if needed, the server address:

```bash
ADMIN_PASSWORD='...' BASE=http://localhost:5000 npm run test:e2e        # 115 checks: auth, CSRF, lockout, token-reuse detection, 2FA, privacy, moderation
ADMIN_PASSWORD='...' BASE=http://localhost:5000 npm run test:realtime   # 80 checks: socket auth, chat, receipts, typing, presence, privacy, revocation
```

Both fire many write requests, so wait a minute between runs or the rate limiter will (correctly) answer 429 (or raise `WRITE_RATE_LIMIT_MAX` in your dev `.env`).

## API overview (`/api`)

All responses are `{ success, data, meta? }` or `{ success: false, error: { code, message, details?, requestId } }`. Lists use cursor pagination (`?cursor=&limit=`); admin tables use `?page=&limit=`.

| Area | Endpoints |
| --- | --- |
| Auth | `POST /auth/register` `login` `refresh` `logout` `logout-all` · `GET /auth/me` `sessions` · `DELETE /auth/sessions/:id` · `POST /auth/verify-email` `resend-verification` `forgot-password` `reset-password` `change-password` `deactivate` · `POST /auth/2fa/setup` `enable` `disable` |
| Users | `GET /users/search` `suggestions` `:username` `:username/followers` `:username/following` · `PATCH /users/me` · `POST /users/me/avatar` `cover` · `POST/DELETE /users/:id/follow` `/block` · `GET /users/me/follow-requests` `blocked` |
| Posts | `GET /posts/feed?type=following\|trending` `bookmarks` `search` `hashtag/:tag` `hashtags/trending` `hashtags/suggest` `:id` · `POST /posts` · `PATCH/DELETE /posts/:id` · `PUT /posts/:id/pin` · `POST/DELETE /posts/:id/like` `bookmark` `repost` |
| Comments | `GET /posts/:id/comments` · `POST /posts/:id/comments` · `GET /comments/:id/replies` · `PATCH/DELETE /comments/:id` · `POST/DELETE /comments/:id/like` |
| Other | `POST /media` (multipart `files`) · `GET /notifications` `unread-count` · `POST /notifications/read` · `POST /reports` |
| Admin | `GET /admin/stats` `users` `users/:id` `posts` `reports` `audit-logs` · `PATCH /admin/users/:id` `reports/:id` `posts/:id/status` `comments/:id/status` · `POST /admin/users/:id/suspend` `ban` `restore` `force-logout` `reset-2fa` · `DELETE /admin/posts/:id` `comments/:id` |

### Chat REST API (`/api/chat`)

| Endpoint | Purpose |
| --- | --- |
| `GET /conversations` | Inbox (cursor paginated): other user + presence, last message, unread, muted |
| `POST /conversations` `{ userId }` | Open or create the 1-on-1 thread (checks blocks and the recipient's DM policy) |
| `GET /conversations/:id` | Header info for one thread |
| `GET /conversations/:id/messages` | History, **newest first**; pass `meta.nextCursor` to load older messages |
| `POST /conversations/:id/messages` | REST fallback for sending (the app normally sends over the socket) |
| `POST /conversations/:id/read` | Mark read, update receipts |
| `PATCH /conversations/:id/mute` `{ muted }` | Mute: stays out of the unread badge |
| `DELETE /conversations/:id` | Remove from *my* inbox only; a new message revives it |
| `PATCH /messages/:id` | Edit own text message (15 minute window) |
| `DELETE /messages/:id?scope=me\|everyone` | Delete for me, or for everyone (sender only) |
| `GET /unread-count` | Total unread across non-muted threads |

## Real-time (Socket.io)

Connect to the API origin; the browser sends the HTTP-only `access_token` cookie automatically (non-browser clients can pass `auth: { token }`). Sockets use the same session checks as the REST API: a bad or expired token is refused with `connect_error` (`error.data.code` = `UNAUTHORIZED`, `INVALID_TOKEN`, `TOKEN_EXPIRED` ...), a foreign `Origin` is refused, and sockets close immediately when the session is revoked (logout-all, password change, admin suspension or ban).

Client → server (each takes an optional ack callback and answers `{ ok: true, ... }` or `{ ok: false, error: { code, message } }`):

| Event | Payload | Notes |
| --- | --- | --- |
| `message:send` | `{ conversationId, content, attachments?, replyTo?, clientId? }` | Ack returns the saved `message` with your `clientId` echoed, so the UI can swap the optimistic bubble |
| `message:read` | `{ conversationId }` | Clears unread; sender gets `message:read` unless you turned read receipts off |
| `typing:start` / `typing:stop` | `{ conversationId }` | Server auto-stops after 6s of silence |
| `presence:watch` / `presence:unwatch` | `{ userIds: [...] }` | Ack returns current presence. Only people you follow or chat with can be watched |

Server → client:

| Event | Payload |
| --- | --- |
| `ready` | `{ userId, unreadMessages }` |
| `message:new` · `message:edited` | message object (includes `clientId` on the sender's own sockets) |
| `message:delivered` | `{ conversationId, messageIds, deliveredAt }` |
| `message:read` | `{ conversationId, readerId, messageIds, readAt }` |
| `message:deleted` | `{ conversationId, messageId, scope }` |
| `conversation:unread` | `{ conversationId, unread }` (sync badge across your devices) |
| `typing` | `{ conversationId, userId, typing }` |
| `presence:update` | `{ userId, online, lastSeenAt }` (never sent for users who hide their online status) |
| `notification:new` | notification object with populated actor (likes, comments, follows, mentions...) |
| `auth:revoked` | `{ reason }`, immediately followed by disconnect |

Messages are plain text; attachments must come from `POST /api/media?purpose=message` (files in the sender's own Cloudinary folder). Frames above 64KB drop the connection, and each socket is rate limited.

Moderators can view, suspend, restore, hide content and resolve reports. Banning, role changes, 2FA resets, permanent deletion and the audit log are admin-only.

### Production notes

- Set `NODE_ENV=production`, `TRUST_PROXY=1` (behind one proxy), real Cloudinary and SMTP credentials; email verification is then enforced for posting.
- The rate limiter and the presence registry keep state in memory, which is correct for one instance. To run several, use a shared Redis store for `middleware/rateLimit.ts` and the Socket.io Redis adapter (with presence moved to Redis).
- Serve the API and the React app from the same site so the `SameSite=Lax` cookies work; for a cross-site deployment set `COOKIE_SAMESITE=none` (HTTPS required).

## Project structure

```
connectly/
├── docker-compose.yml        # local MongoDB (auth enabled, bound to localhost)
├── package.json              # npm workspaces + root scripts
├── server/
│   ├── .env.example
│   ├── tsconfig.json / tsconfig.build.json
│   └── src/
│       ├── config/           # env (Zod-validated), logger (pino, redacted), db
│       ├── constants/        # enums + limits shared by schemas and validators
│       ├── models/           # Mongoose schemas (13 collections)
│       ├── utils/            # crypto (AES-256-GCM, SHA-256), text (hashtags/mentions)
│       ├── controllers/      # request handlers (auth, user, post, comment, admin, ...)
│       ├── routes/           # route tables + per-route middleware
│       ├── middleware/       # auth, roles, CSRF, rate limits, sanitising, uploads, errors
│       ├── validators/       # Zod schemas (strict: unknown fields are rejected)
│       ├── services/         # sessions, 2FA, email, notifications, uploads, post hydration
│       ├── jobs/             # trending-score recomputation
│       ├── scripts/          # seedAdmin
│       ├── sockets/          # Socket.io server: auth, chat, typing, presence
│       ├── app.ts            # Express app factory
│       └── server.ts         # entry point + graceful shutdown
└── client/                   # Vite + React 19 + Tailwind v4 + shadcn/ui
    └── src/
        ├── components/       # ui/ (shadcn kit), common/ (avatar, follow button, search), layout/ (shell, nav, rails, composer)
        ├── features/         # posts (cards, cache, media), comments, profile, chat (thread, inbox, realtime, send),
        │                     # admin (queries, user dialog, charts), notifications, social, settings (2FA, sessions...)
        ├── lib/              # axios client (CSRF + silent refresh), socket, uploads, schemas, types
        ├── pages/            # auth/, admin/ (overview, users, posts, reports, audit), messages/, Home, Post, Profile, Explore, ...
        ├── router/           # route table + guards (RequireAuth, GuestOnly, RequireRole)
        └── stores/           # zustand: auth, theme, realtime counters, composer, chat (typing + presence)
```

## Data model

| Collection | Purpose |
| --- | --- |
| `User` | Profile, role (`user` / `moderator` / `admin`), account status, 2FA, lockout counters, settings |
| `Session` | One row per device; hashed refresh token, rotation family, reuse detection |
| `Follow` | Follow graph with `pending` / `accepted` (private accounts) |
| `Block` | User blocks |
| `Post` | Text, media, hashtags, mentions, visibility, reposts/quotes, counters, moderation state |
| `Comment` | Nested comments (max depth 3) |
| `Like` | Likes for posts and comments (unique per user + target) |
| `Bookmark` | Saved posts |
| `Conversation` / `Message` | 1-on-1 DMs with unread counts, delivery and read receipts |
| `Notification` | Likes, comments, follows, mentions; auto-expires after 90 days |
| `Report` | User reports feeding the admin moderation queue |
| `AuditLog` | Append-only log of security and admin events |

## Security design

- **Passwords:** bcrypt (cost from `BCRYPT_ROUNDS`, default 12); the hash is never selected or serialised by default.
- **Sessions:** short-lived access JWT + opaque refresh token in HTTP-only cookies. Only the SHA-256 of the refresh token is stored. Tokens rotate on every refresh; reusing an old one revokes the whole device family.
- **Brute force:** failed-attempt counter with temporary account lockout (5 attempts / 15 minutes), plus rate limiting (Phase 2).
- **2FA:** TOTP secrets are encrypted at rest with AES-256-GCM; recovery codes are stored hashed.
- **Injection / XSS:** post text is stored as plain text (never HTML); websites must be `http(s)`; `strictQuery` is on; all input passes through Zod (Phase 2).
- **Config safety:** the server refuses to boot with placeholder or weak secrets, identical access/refresh secrets, or `SameSite=None` outside production.
- **Accountability:** `AuditLog` entries cannot be updated or deleted through the app.
- **Roles:** `admin` and `moderator` roles gate the admin panel and moderation endpoints (Phase 2 API, Phase 5 UI).

## Roadmap

1. **Phase 1** - Setup, dependencies, env template, schemas (done)
2. **Phase 2** - Express server, security middleware, Cloudinary, REST API for Auth, Users, Posts, **and the admin/moderation API** (done)
3. **Phase 3** - Socket.io: real-time chat, presence, typing, notifications (done)
4. **Phase 4** - Frontend setup, Tailwind + shadcn theme (light/dark), auth pages, responsive 3-column layout, notifications + settings (done)
5. **Phase 5** - Feed, post composer, post detail + nested comments, profiles, explore/search, chat UI, **and the admin panel UI** (done)

## Deploy: API on Render, app on Vercel

```
browser ──► Vercel (React app)
              ├─ /api/*        ──forwarded──► Render (Express API) ──► MongoDB Atlas
              └─ /socket.io/*  ──forwarded──►        "
```

Vercel forwards `/api` and `/socket.io` to Render, so the browser only ever talks to **one origin** (your Vercel address). That keeps the HTTP-only login cookies and CSRF protection first-party, with no CORS or cross-site cookie settings to get wrong. (Calling `onrender.com` directly from `vercel.app` would be cross-site, and Safari blocks that login cookie.)

**1. Pick your Vercel address first.** Choose a project name now, e.g. `connectly-yourname`, so the address will be `https://connectly-yourname.vercel.app`.

**2. MongoDB Atlas.** Create a free M0 cluster, add a database user, and under *Network Access* allow `0.0.0.0/0` (Render's free tier has no fixed IP). Copy the `mongodb+srv://...` string and add the database name: `.../connectly?retryWrites=true&w=majority`.

**3. Cloudinary.** Required in production. Create a free account and note the cloud name, API key and API secret.

**4. Push the repo to GitHub** (never commit a real `.env`; `.gitignore` already excludes it).

**5. Render (the API).** *New → Blueprint*, pick the repo. `render.yaml` sets everything except these, which Render asks for:

| Variable | Value |
| --- | --- |
| `CLIENT_URL` | your Vercel address from step 1, no trailing slash |
| `MONGODB_URI` | the Atlas string from step 2 |
| `ENCRYPTION_KEY` | 64 hex chars: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `CLOUDINARY_*` | from step 3 |
| `SMTP_*` | optional now; needed for verification / password-reset emails |

When it's live, copy its address (e.g. `https://connectly-api.onrender.com`).

**6. Point Vercel at Render.** In `vercel.json`, replace both `YOUR-SERVICE.onrender.com` with your Render host and push.

**7. Vercel (the app).** *Add New → Project*, import the repo, name it as in step 1, and leave the defaults. Everything (build command, output folder, forwarding rules) comes from `vercel.json`, and no environment variables are needed.

**8. Create the admin account** (once). Render's free tier has no shell, so run the seed from your computer against Atlas. In `server/.env` set `MONGODB_URI` to the Atlas string and add `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, then `npm run seed:admin`. Remove those lines afterwards.

**9. Turn email verification on.** `render.yaml` ships with `REQUIRE_EMAIL_VERIFICATION=false` because without SMTP nobody could verify. Once SMTP works, set it to `true`.

Good to know:

- **Live chat uses long-polling on Vercel.** Vercel can't forward WebSockets, so the Vercel build sets `VITE_SOCKET_TRANSPORTS=polling`. Messages, typing and read receipts all still arrive live, just through normal HTTP requests. For true WebSockets, put the app and API on subdomains of one domain you own (`app.example.com`, `api.example.com`).
- **Single API instance only.** Presence, typing and rate limits live in memory, so don't scale past one without adding a Redis adapter.
- **Free tier sleeps** after ~15 minutes idle, so the first request is slow and live connections drop. Use Render's `starter` plan for a real launch.
- **`TRUST_PROXY=2`** (Vercel, then Render) is already set so rate limits see each visitor's real IP instead of Vercel's.
- Health checks: `/health` (Render uses it) and `/api/health`, which also reports the database state.
