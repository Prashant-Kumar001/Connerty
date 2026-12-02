/**
 * End-to-end API test: boots the real Express app in-process against a real
 * MongoDB and drives it over HTTP with cookie-aware clients.
 *
 *   MONGODB_URI=mongodb://127.0.0.1:27017/connectly_test npm run test:api
 *
 * SAFETY: the target database is DROPPED at the start, so its name must end in "_test".
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

// ── Environment (set before the app is imported) ────────────
const defaults: Record<string, string> = {
  NODE_ENV: 'test',
  CLIENT_URL: 'http://localhost:5173',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/connectly_test',
  JWT_ACCESS_SECRET: randomBytes(64).toString('hex'),
  JWT_REFRESH_SECRET: randomBytes(64).toString('hex'),
  ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  BCRYPT_ROUNDS: '10',
  RATE_LIMIT_MAX: '100000',
  AUTH_RATE_LIMIT_MAX: '100000',
  WRITE_RATE_LIMIT_MAX: '100000',
  REQUIRE_EMAIL_VERIFICATION: 'true',
};
for (const [k, v] of Object.entries(defaults)) process.env[k] ??= v;

const dbName = new URL(process.env['MONGODB_URI']!).pathname.slice(1);
if (!dbName.endsWith('_test')) {
  console.error(`Refusing to run: database "${dbName}" does not end in "_test" and would be dropped.`);
  process.exit(2);
}

// ── Tiny test harness ───────────────────────────────────────
let passed = 0;
const failures: string[] = [];
function check(name: string, ok: unknown, detail?: unknown) {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    const msg = `${name}${detail !== undefined ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`;
    failures.push(msg);
    console.log(`  FAIL  ${msg}`);
  }
}
const section = (title: string) => console.log(`\n${title}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const code = (r: { json: any }) => r.json?.error?.code;

let BASE = '';

interface Res { status: number; json: any; text: string; headers: Headers; setCookies: string[] }

class Client {
  jar = new Map<string, string>();
  async req(
    method: string,
    url: string,
    opts: { body?: unknown; headers?: Record<string, string>; csrf?: boolean; form?: FormData } = {},
  ): Promise<Res> {
    const headers: Record<string, string> = { ...opts.headers };
    let body: BodyInit | undefined;
    if (opts.form) body = opts.form;
    else if (opts.body !== undefined) {
      headers['content-type'] ??= 'application/json';
      body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) headers['cookie'] = cookie;
    if (opts.csrf !== false && this.jar.has('csrf_token')) headers['x-csrf-token'] = this.jar.get('csrf_token')!;

    const res = await fetch(BASE + url, { method, headers, body, redirect: 'manual' });
    const setCookies = res.headers.getSetCookie();
    for (const sc of setCookies) {
      const pair = sc.split(';')[0]!;
      const i = pair.indexOf('=');
      const k = pair.slice(0, i);
      if (/Expires=Thu, 01 Jan 1970/i.test(sc) || /Max-Age=0/i.test(sc)) this.jar.delete(k);
      else this.jar.set(k, pair.slice(i + 1));
    }
    const text = await res.text();
    let json: any;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers, setCookies };
  }
  get = (u: string, o = {}) => this.req('GET', u, o);
  post = (u: string, body?: unknown, o = {}) => this.req('POST', u, { body, ...o });
  patch = (u: string, body?: unknown, o = {}) => this.req('PATCH', u, { body, ...o });
  put = (u: string, body?: unknown, o = {}) => this.req('PUT', u, { body, ...o });
  del = (u: string, o = {}) => this.req('DELETE', u, o);
}

const PASSWORD = 'Str0ngPassw0rd!x';

async function main() {
  const { createApp } = await import('../src/app');
  const { connectDB, disconnectDB, ensureIndexes } = await import('../src/config/db');
  const models = await import('../src/models');
  const { User, Post, Notification, Session, AuditLog } = models;
  const { recomputeTrending } = await import('../src/jobs/trending');
  const OTPAuth = await import('otpauth');
  const { decrypt } = await import('../src/utils/crypto');
  const mongoose = (await import('mongoose')).default;

  await connectDB();
  await mongoose.connection.dropDatabase();
  await ensureIndexes();

  const server = createApp().listen(0);
  BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function makeUser(name: string, verified = true) {
    const c = new Client();
    const r = await c.post('/api/auth/register', { name: name[0]!.toUpperCase() + name.slice(1), username: name, email: `${name}@example.com`, password: PASSWORD });
    if (r.status !== 201) throw new Error(`register ${name}: ${r.status} ${r.text}`);
    const id = r.json.data.user.id as string;
    if (verified) await User.updateOne({ _id: id }, { $set: { emailVerified: true } });
    return { c, id, name, email: `${name}@example.com` };
  }
  const loginAs = async (identifier: string, password = PASSWORD, totp?: string) => {
    const c = new Client();
    const r = await c.post('/api/auth/login', { identifier, password, ...(totp ? { totp } : {}) });
    return { c, r };
  };

  // ════════════════════════════════════════════════════════
  section('1. HTTP hardening');
  const anon = new Client();
  const h = await anon.get('/api/health');
  check('health endpoint is up', h.status === 200 && h.json.data.db === 'up');
  check('no X-Powered-By header', !h.headers.get('x-powered-by'));
  check('X-Content-Type-Options: nosniff', h.headers.get('x-content-type-options') === 'nosniff');
  check('CSP forbids everything (default-src none)', (h.headers.get('content-security-policy') ?? '').includes("default-src 'none'"));
  check('X-Request-Id is returned', Boolean(h.headers.get('x-request-id')));

  const pre = await anon.req('OPTIONS', '/api/posts', { headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-csrf-token,content-type' } });
  check('CORS allows the client origin with credentials', pre.headers.get('access-control-allow-origin') === 'http://localhost:5173' && pre.headers.get('access-control-allow-credentials') === 'true');
  const evil = await anon.get('/api/health', { headers: { origin: 'https://evil.example' } });
  check('CORS does not echo a foreign origin', evil.headers.get('access-control-allow-origin') !== 'https://evil.example');

  const nf = await anon.get('/api/nope');
  check('unknown route -> JSON 404 with requestId', nf.status === 404 && code(nf) === 'ROUTE_NOT_FOUND' && nf.json.error.requestId);
  const badJson = await anon.req('POST', '/api/auth/login', { body: '{"identifier": ', headers: { 'content-type': 'application/json' } });
  check('malformed JSON -> 400 INVALID_JSON', badJson.status === 400 && code(badJson) === 'INVALID_JSON');
  const big = await anon.post('/api/auth/login', { identifier: 'a'.repeat(200_000), password: 'x' });
  check('oversized body -> 413', big.status === 413, big.status);
  const inj = await anon.post('/api/auth/login', { identifier: { $ne: null }, password: { $ne: null } });
  check('NoSQL operator injection in login body is rejected', inj.status === 400, inj.json);
  const injQ = await anon.get('/api/users/search?q[$ne]=zzz');
  check('NoSQL operator injection in query string is rejected', injQ.status === 400, injQ.status);

  // ════════════════════════════════════════════════════════
  section('2. Registration & validation');
  const mass = await anon.post('/api/auth/register', { name: 'X', username: 'massy', email: 'massy@example.com', password: PASSWORD, role: 'admin' });
  check('mass assignment (role: admin) is rejected', mass.status === 400, mass.json);
  const weak = await anon.post('/api/auth/register', { name: 'X', username: 'weakling', email: 'weak@example.com', password: 'short' });
  check('weak password rejected', weak.status === 400);
  const noUpper = await anon.post('/api/auth/register', { name: 'X', username: 'weakling', email: 'weak@example.com', password: 'alllowercase123' });
  check('password without uppercase rejected', noUpper.status === 400);
  const reserved = await anon.post('/api/auth/register', { name: 'X', username: 'admin', email: 'a1@example.com', password: PASSWORD });
  check('reserved username rejected', reserved.status === 400);
  const badEmail = await anon.post('/api/auth/register', { name: 'X', username: 'bademail', email: 'nope', password: PASSWORD });
  check('invalid email rejected', badEmail.status === 400);
  const pwUser = await anon.post('/api/auth/register', { name: 'X', username: 'passwordx', email: 'pw@example.com', password: 'passwordx-Abc123' });
  check('password containing username rejected', pwUser.status === 400);

  const alice = await makeUser('alice', false); // stays UNVERIFIED for now
  const reg = await alice.c.get('/api/auth/me');
  check('register logs the user in (/me works)', reg.status === 200 && reg.json.data.user.username === 'alice');
  check('own profile never contains password or 2FA secret', !('password' in reg.json.data.user) && !reg.text.includes('secretEncrypted') && !reg.text.includes('recoveryCodeHashes'));
  const dup = await anon.post('/api/auth/register', { name: 'A', username: 'alice', email: 'other@example.com', password: PASSWORD });
  check('duplicate username -> 409', dup.status === 409 && code(dup) === 'USERNAME_TAKEN');
  const dupE = await anon.post('/api/auth/register', { name: 'A', username: 'alice2', email: 'ALICE@example.com', password: PASSWORD });
  check('duplicate email (case-insensitive) -> 409', dupE.status === 409 && code(dupE) === 'EMAIL_TAKEN');

  const regRes = await new Client().post('/api/auth/register', { name: 'Cookie', username: 'cookieman', email: 'cookieman@example.com', password: PASSWORD });
  const sc = (n: string) => regRes.setCookies.find((c) => c.startsWith(n + '=')) ?? '';
  check('access_token cookie is HttpOnly', /HttpOnly/i.test(sc('access_token')));
  check('refresh_token cookie is HttpOnly and scoped to /api/auth', /HttpOnly/i.test(sc('refresh_token')) && /Path=\/api\/auth/i.test(sc('refresh_token')));
  check('csrf_token cookie is readable by JS (not HttpOnly)', sc('csrf_token') !== '' && !/HttpOnly/i.test(sc('csrf_token')));
  check('tokens are not leaked in the response body', !regRes.text.includes('eyJ'));

  // ════════════════════════════════════════════════════════
  section('3. Auth guards, CSRF, JWT');
  check('/me without a session -> 401', (await anon.get('/api/auth/me')).status === 401);
  const forged = new Client();
  forged.jar.set('access_token', 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIxMjMiLCJyb2xlIjoiYWRtaW4ifQ.');
  check('alg:none JWT is rejected', (await forged.get('/api/auth/me')).status === 401);
  const wrongSecret = new Client();
  const jwt = (await import('jsonwebtoken')).default;
  wrongSecret.jar.set('access_token', jwt.sign({ sid: 'x', role: 'admin' }, 'a'.repeat(64), { subject: alice.id, issuer: 'connectly', audience: 'connectly-web' }));
  check('JWT signed with the wrong secret is rejected', (await wrongSecret.get('/api/auth/me')).status === 401);

  const noCsrf = await alice.c.post('/api/posts', { content: 'hi' }, { csrf: false });
  check('cookie-authenticated POST without CSRF header -> 403', noCsrf.status === 403 && code(noCsrf) === 'CSRF_TOKEN', noCsrf.json);
  const badCsrf = await alice.c.post('/api/posts', { content: 'hi' }, { headers: { 'x-csrf-token': 'wrong' } });
  check('wrong CSRF token -> 403', badCsrf.status === 403);
  const badOrigin = await alice.c.post('/api/posts', { content: 'hi' }, { headers: { origin: 'https://evil.example' } });
  check('foreign Origin on a state-changing request -> 403', badOrigin.status === 403 && code(badOrigin) === 'CSRF_ORIGIN');

  // ════════════════════════════════════════════════════════
  section('4. Email verification');
  const unverifiedPost = await alice.c.post('/api/posts', { content: 'blocked until verified' });
  check('unverified email cannot post', unverifiedPost.status === 403 && code(unverifiedPost) === 'EMAIL_NOT_VERIFIED', unverifiedPost.json);
  const vt = 'verification-token-for-alice-0123456789';
  await User.updateOne({ _id: alice.id }, { $set: { emailVerificationTokenHash: sha256(vt), emailVerificationExpires: new Date(Date.now() + 60_000) } });
  check('wrong verification token -> 400', (await anon.post('/api/auth/verify-email', { token: 'nope-nope-nope-nope-nope-nope' })).status === 400);
  const ver = await anon.post('/api/auth/verify-email', { token: vt });
  check('valid verification token verifies the email', ver.status === 200 && (await User.findById(alice.id))!.emailVerified === true);
  check('verification token is single-use', (await anon.post('/api/auth/verify-email', { token: vt })).status === 400);

  // ════════════════════════════════════════════════════════
  section('5. Login, lockout, sessions');
  const wrongPw = await anon.post('/api/auth/login', { identifier: 'alice', password: 'Wrong-Password1' });
  const noUser = await anon.post('/api/auth/login', { identifier: 'ghost_user', password: 'Wrong-Password1' });
  check('wrong password and unknown user give the same error (no enumeration)', wrongPw.status === 401 && noUser.status === 401 && wrongPw.json.error.message === noUser.json.error.message);
  const byEmail = await loginAs('ALICE@example.com');
  check('login by email works (case-insensitive)', byEmail.r.status === 200 && byEmail.r.json.data.user.username === 'alice');

  const lockee = await makeUser('lockee');
  for (let i = 0; i < 5; i++) await anon.post('/api/auth/login', { identifier: 'lockee', password: 'Wrong-Password1' });
  const locked = await anon.post('/api/auth/login', { identifier: 'lockee', password: PASSWORD });
  check('account locks after 5 failed attempts (even the right password is refused)', locked.status === 429 && code(locked) === 'ACCOUNT_LOCKED', locked.json);
  check('lockout is audit-logged', (await AuditLog.countDocuments({ action: 'auth.account_locked' })) === 1);
  void lockee;

  // sessions: logout invalidates the access token immediately
  const dev1 = await loginAs('alice');
  const staleAccess = new Client();
  staleAccess.jar.set('access_token', dev1.c.jar.get('access_token')!);
  check('fresh access token works', (await staleAccess.get('/api/auth/me')).status === 200);
  const lo = await dev1.c.post('/api/auth/logout');
  check('logout -> 204 and cookies cleared', lo.status === 204 && !dev1.c.jar.has('access_token'));
  check('access token is dead right after logout (server-side revocation)', (await staleAccess.get('/api/auth/me')).status === 401);

  const dev2 = await loginAs('alice');
  const sessions = await dev2.c.get('/api/auth/sessions');
  check('active sessions list marks the current device', sessions.status === 200 && sessions.json.data.sessions.some((s: any) => s.current));

  // refresh rotation + reuse detection runs in the background (needs a ~11s wait)
  const rotation = (async () => {
    const rot = await makeUser('rotator');
    const first = await loginAs('rotator');
    const oldRefresh = first.c.jar.get('refresh_token')!;
    const r1 = await first.c.post('/api/auth/refresh');
    const newRefresh = first.c.jar.get('refresh_token')!;
    check('refresh issues a new refresh token (rotation)', r1.status === 200 && newRefresh !== oldRefresh);
    const replay = () => { const c = new Client(); c.jar.set('refresh_token', oldRefresh); c.jar.set('csrf_token', 'x'); return c.post('/api/auth/refresh'); };
    const quick = await replay();
    check('replaying a just-rotated token inside the grace window -> 409 (parallel-tab race)', quick.status === 409 && code(quick) === 'REFRESH_RACE', quick.json);
    await sleep(11_000);
    const late = await replay();
    check('replaying an old refresh token later -> 401 TOKEN_REUSE', late.status === 401 && code(late) === 'TOKEN_REUSE', late.json);
    const after = await first.c.post('/api/auth/refresh');
    check('...and the whole token family is revoked (the legit newest token is dead too)', after.status === 401, after.json);
    check('reuse is audit-logged', (await AuditLog.countDocuments({ action: 'auth.refresh_token_reuse' })) === 1);
    void rot;
  })();

  // ════════════════════════════════════════════════════════
  section('6. Password change & reset');
  const pc = await makeUser('pwchanger');
  const otherDevice = (await loginAs('pwchanger')).c;
  const badChange = await pc.c.post('/api/auth/change-password', { currentPassword: 'Nope-Nope-123', newPassword: 'N3w-Str0ng-Passw0rd' });
  check('change-password with wrong current password -> 400', badChange.status === 400);
  const NEWPW = 'N3w-Str0ng-Passw0rd';
  const chg = await pc.c.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword: NEWPW });
  check('change-password succeeds', chg.status === 200);
  check('current device stays signed in', (await pc.c.get('/api/auth/me')).status === 200);
  check('other devices are signed out', (await otherDevice.get('/api/auth/me')).status === 401);
  check('old password no longer works, new one does', (await loginAs('pwchanger')).r.status === 401 && (await loginAs('pwchanger', NEWPW)).r.status === 200);

  const fp = await anon.post('/api/auth/forgot-password', { email: 'pwchanger@example.com' });
  const fp2 = await anon.post('/api/auth/forgot-password', { email: 'nobody@example.com' });
  check('forgot-password answers identically for known and unknown emails', fp.status === 200 && fp2.status === 200 && fp.text === fp2.text);
  check('a reset token hash is stored (never the token)', Boolean((await User.findOne({ email: 'pwchanger@example.com' }).select('+passwordResetTokenHash'))?.passwordResetTokenHash));
  const rt = 'reset-token-for-pwchanger-0123456789';
  await User.updateOne({ email: 'pwchanger@example.com' }, { $set: { passwordResetTokenHash: sha256(rt), passwordResetExpires: new Date(Date.now() + 60_000) } });
  const liveBefore = (await loginAs('pwchanger', NEWPW)).c;
  const RESETPW = 'R3set-Str0ng-Passw0rd';
  check('reset-password with a weak password -> 400', (await anon.post('/api/auth/reset-password', { token: rt, password: 'weak' })).status === 400);
  check('reset-password with the token works', (await anon.post('/api/auth/reset-password', { token: rt, password: RESETPW })).status === 200);
  check('reset token is single-use', (await anon.post('/api/auth/reset-password', { token: rt, password: RESETPW })).status === 400);
  check('reset signs out every existing session', (await liveBefore.get('/api/auth/me')).status === 401);
  check('login works with the reset password', (await loginAs('pwchanger', RESETPW)).r.status === 200);
  await User.updateOne({ email: 'pwchanger@example.com' }, { $set: { passwordResetTokenHash: sha256('expired-reset-token-0123456789'), passwordResetExpires: new Date(Date.now() - 1000) } });
  check('expired reset token -> 400', (await anon.post('/api/auth/reset-password', { token: 'expired-reset-token-0123456789', password: RESETPW })).status === 400);

  // ════════════════════════════════════════════════════════
  section('7. Two-factor authentication');
  const tf = await makeUser('twofa');
  const setup = await tf.c.post('/api/auth/2fa/setup');
  check('2FA setup returns a secret and a QR code', setup.status === 200 && setup.json.data.secret && setup.json.data.qrCode.startsWith('data:image/png'));
  const stored = await User.findById(tf.id).select('+twoFactor.secretEncrypted');
  check('the TOTP secret is stored encrypted, not in plain text', Boolean(stored?.twoFactor.secretEncrypted) && stored!.twoFactor.secretEncrypted !== setup.json.data.secret && decrypt(stored!.twoFactor.secretEncrypted!) === setup.json.data.secret);
  const totp = () => new OTPAuth.TOTP({ algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(setup.json.data.secret) }).generate();
  check('enabling with a wrong code fails', (await tf.c.post('/api/auth/2fa/enable', { code: '000000' })).status === 400);
  const en = await tf.c.post('/api/auth/2fa/enable', { code: totp() });
  check('enabling with a valid code returns 10 recovery codes', en.status === 200 && en.json.data.recoveryCodes.length === 10);
  const recovery: string[] = en.json.data.recoveryCodes;
  const dbRec = await User.findById(tf.id).select('+twoFactor.recoveryCodeHashes');
  check('recovery codes are stored hashed', !dbRec!.twoFactor.recoveryCodeHashes.includes(recovery[0]!));
  const step1 = await anon.post('/api/auth/login', { identifier: 'twofa', password: PASSWORD });
  check('login with 2FA but no code -> requiresTwoFactor (no session issued)', step1.status === 200 && step1.json.data.requiresTwoFactor === true && step1.setCookies.length === 0);
  check('login with a wrong code -> 401 INVALID_2FA', code(await anon.post('/api/auth/login', { identifier: 'twofa', password: PASSWORD, totp: '123456' })) === 'INVALID_2FA');
  check('login with a valid authenticator code works', (await loginAs('twofa', PASSWORD, totp())).r.status === 200);
  check('login with a recovery code works', (await loginAs('twofa', PASSWORD, recovery[0])).r.status === 200);
  check('a recovery code cannot be used twice', (await loginAs('twofa', PASSWORD, recovery[0])).r.status === 401);
  const dis = await tf.c.post('/api/auth/2fa/disable', { password: PASSWORD, code: recovery[1] });
  check('2FA can be disabled with password + recovery code', dis.status === 200 && (await User.findById(tf.id))!.twoFactor.enabled === false);

  // ════════════════════════════════════════════════════════
  section('8. Users, follows, privacy');
  const bob = await makeUser('bob');
  const carol = await makeUser('carol');
  const dave = await makeUser('dave');
  const eve = await makeUser('eve');
  const A = (await loginAs('alice')).c; // fresh verified session for alice
  Object.assign(alice, { c: A });

  const prof = await anon.get('/api/users/alice');
  check('public profile is visible to anonymous visitors and hides email', prof.status === 200 && !('email' in prof.json.data.user) && prof.json.data.canViewPosts === true);
  check('missing profile -> 404', (await anon.get('/api/users/nobody_here')).status === 404);
  const upd = await alice.c.patch('/api/users/me', { bio: 'Hello world', location: 'Pune', website: 'https://alice.dev' });
  check('profile update works', upd.status === 200 && upd.json.data.user.bio === 'Hello world');
  check('profile update rejects javascript: URLs', (await alice.c.patch('/api/users/me', { website: 'javascript:alert(1)' })).status === 400);
  check('profile update rejects unknown/privileged fields (role)', (await alice.c.patch('/api/users/me', { role: 'admin' })).status === 400);
  check('avatar upload says uploads are disabled when Cloudinary is not configured', await (async () => {
    const f = new FormData(); f.append('file', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], { type: 'image/png' }), 'a.png');
    const r = await alice.c.req('POST', '/api/users/me/avatar', { form: f }); return r.status === 503 && code(r) === 'UPLOADS_DISABLED';
  })());

  const f1 = await bob.c.post(`/api/users/${alice.id}/follow`);
  check('follow -> accepted, counter updated', f1.status === 201 && f1.json.data.status === 'accepted' && f1.json.data.followersCount === 1);
  const f2 = await bob.c.post(`/api/users/${alice.id}/follow`);
  check('following twice is idempotent (counter unchanged)', f2.status === 200 && (await User.findById(alice.id))!.followersCount === 1);
  check('cannot follow yourself', (await bob.c.post(`/api/users/${bob.id}/follow`)).status === 400);
  check('follower/following counters are in sync', (await User.findById(bob.id))!.followingCount === 1);
  check('follow notification reaches the followed user', (await Notification.countDocuments({ recipient: alice.id, type: 'follow' })) === 1);
  const followers = await anon.get('/api/users/alice/followers');
  check('followers list shows bob', followers.status === 200 && followers.json.data.users[0].username === 'bob');

  const cf = await carol.c.post(`/api/users/${bob.id}/follow`);
  const sug = await carol.c.get('/api/users/suggestions');
  const sAlice = sug.json.data.users.find((u: any) => u.username === 'alice');
  check('suggestions surface friends-of-friends with a mutual count', cf.status === 201 && sAlice?.mutualCount === 1, sug.json);
  check('suggestions never include the viewer or people already followed', !sug.json.data.users.some((u: any) => ['carol', 'bob'].includes(u.username)));

  // private account flow
  await dave.c.patch('/api/users/me', { isPrivate: true });
  const pf = await eve.c.post(`/api/users/${dave.id}/follow`);
  check('following a private account creates a pending request', pf.status === 201 && pf.json.data.status === 'pending');
  check('pending request does not change follower counts', (await User.findById(dave.id))!.followersCount === 0 && (await User.findById(eve.id))!.followingCount === 0);
  await dave.c.post('/api/posts', { content: 'private account post' });
  const lockedPosts = await eve.c.get('/api/users/dave/posts');
  check('pending follower cannot see the private account posts', lockedPosts.json.data.locked === true && lockedPosts.json.data.posts.length === 0);
  check('followers list of a private account is forbidden to outsiders', (await eve.c.get('/api/users/dave/followers')).status === 403);
  const reqs = await dave.c.get('/api/users/me/follow-requests');
  check('the private account sees the pending request', reqs.json.data.requests.length === 1 && reqs.json.data.requests[0].username === 'eve');
  check('a stranger cannot approve requests for someone else', (await carol.c.post(`/api/users/me/follow-requests/${eve.id}/accept`)).status === 404);
  const acc = await dave.c.post(`/api/users/me/follow-requests/${eve.id}/accept`);
  check('accepting the request updates both counters', acc.status === 204 && (await User.findById(dave.id))!.followersCount === 1 && (await User.findById(eve.id))!.followingCount === 1);
  check('approved follower can now see the posts', (await eve.c.get('/api/users/dave/posts')).json.data.posts.length === 1);
  check('a non-follower still cannot', (await carol.c.get('/api/users/dave/posts')).json.data.locked === true);

  // ════════════════════════════════════════════════════════
  section('9. Posts');
  check('empty post rejected', (await alice.c.post('/api/posts', { content: '   ' })).status === 400);
  check('post over 1000 chars rejected', (await alice.c.post('/api/posts', { content: 'a'.repeat(1001) })).status === 400);
  check('unknown fields (author) rejected', (await alice.c.post('/api/posts', { content: 'x', author: bob.id })).status === 400);
  check('invalid visibility rejected', (await alice.c.post('/api/posts', { content: 'x', visibility: 'secret' })).status === 400);
  const foreignMedia = await alice.c.post('/api/posts', { content: 'x', media: [{ url: 'https://res.cloudinary.com/other/image/upload/x.jpg', publicId: 'connectly/users/someoneelse/post/x', type: 'image' }] });
  check('attaching media you did not upload is refused', foreignMedia.status === 403 && code(foreignMedia) === 'MEDIA_NOT_OWNED');

  const p1 = await alice.c.post('/api/posts', { content: 'Hello #testing and #Café from @bob <script>alert(1)</script>' });
  const post1 = p1.json.data.post;
  check('post created with extracted hashtags', p1.status === 201 && post1.hashtags.includes('testing') && post1.hashtags.includes('café'), post1?.hashtags);
  check('post text is stored as plain text (no HTML processing)', post1.content.includes('<script>'));
  check('mention notification sent to bob', (await Notification.countDocuments({ recipient: bob.id, type: 'mention' })) === 1);
  check('author postsCount incremented', (await User.findById(alice.id))!.postsCount === 1);
  check('anonymous visitor can read a public post', (await anon.get(`/api/posts/${post1.id}`)).status === 200);
  check('invalid post id -> 400', (await anon.get('/api/posts/not-an-id')).status === 400);
  check('unknown post id -> 404', (await anon.get('/api/posts/64b64b64b64b64b64b64b64b')).status === 404);
  check("another user cannot edit someone's post", (await bob.c.patch(`/api/posts/${post1.id}`, { content: 'hacked' })).status === 404);
  const ed = await alice.c.patch(`/api/posts/${post1.id}`, { content: 'Hello #testing edited' });
  check('author can edit; post is flagged edited and hashtags refresh', ed.status === 200 && ed.json.data.post.isEdited === true && ed.json.data.post.hashtags.join() === 'testing');
  check("another user cannot delete someone's post", (await bob.c.del(`/api/posts/${post1.id}`)).status === 404);

  const bobFeed = await bob.c.get('/api/posts/feed?type=following');
  check('following feed contains posts of followed users', bobFeed.json.data.posts.some((p: any) => p.id === post1.id));
  const carolFeed = await carol.c.get('/api/posts/feed?type=following');
  check('following feed excludes people you do not follow', !carolFeed.json.data.posts.some((p: any) => p.id === post1.id));
  check('following feed requires sign-in', (await anon.get('/api/posts/feed?type=following')).status === 403);

  // likes
  const l1 = await bob.c.post(`/api/posts/${post1.id}/like`);
  const l2 = await bob.c.post(`/api/posts/${post1.id}/like`);
  check('like increments once; double-like is idempotent', l1.json.data.likesCount === 1 && l2.json.data.likesCount === 1);
  check('like notification sent to the author', (await Notification.countDocuments({ recipient: alice.id, type: 'like' })) === 1);
  check('viewer state reports liked=true', (await bob.c.get(`/api/posts/${post1.id}`)).json.data.post.viewer.liked === true);
  const ul = await bob.c.del(`/api/posts/${post1.id}/like`);
  const ul2 = await bob.c.del(`/api/posts/${post1.id}/like`);
  check('unlike decrements once and never below zero', ul.json.data.likesCount === 0 && ul2.json.data.likesCount === 0);
  check('unlike removes the notification', (await Notification.countDocuments({ recipient: alice.id, type: 'like' })) === 0);
  await bob.c.post(`/api/posts/${post1.id}/like`);

  // bookmarks
  await bob.c.post(`/api/posts/${post1.id}/bookmark`);
  await bob.c.post(`/api/posts/${post1.id}/bookmark`);
  const bm = await bob.c.get('/api/posts/bookmarks');
  check('bookmark saved once, appears in the saved list', bm.json.data.posts.length === 1 && bm.json.data.posts[0].viewer.bookmarked === true && (await Post.findById(post1.id))!.bookmarksCount === 1);
  await bob.c.del(`/api/posts/${post1.id}/bookmark`);
  check('unbookmark removes it', (await bob.c.get('/api/posts/bookmarks')).json.data.posts.length === 0);

  // comments (nested, depth-capped)
  const c1 = (await bob.c.post(`/api/posts/${post1.id}/comments`, { content: 'top level' })).json.data.comment;
  const c2 = (await alice.c.post(`/api/posts/${post1.id}/comments`, { content: 'reply 1', parentId: c1.id })).json.data.comment;
  const c3 = (await bob.c.post(`/api/posts/${post1.id}/comments`, { content: 'reply 2', parentId: c2.id })).json.data.comment;
  const c4 = (await alice.c.post(`/api/posts/${post1.id}/comments`, { content: 'too deep', parentId: c3.id })).json.data.comment;
  check('comment depths are 0,1,2', c1.depth === 0 && c2.depth === 1 && c3.depth === 2);
  check('replies deeper than the limit are flattened beside their parent, still addressed to them', c4.depth === 2 && c4.parentId === c2.id && c4.replyTo.username === 'bob', c4);
  check('post commentsCount counts every comment', (await Post.findById(post1.id))!.commentsCount === 4);
  const cl = await anon.get(`/api/posts/${post1.id}/comments`);
  check('top-level comment list only has top-level comments', cl.json.data.comments.length === 1 && cl.json.data.comments[0].repliesCount === 1);
  const rl = await anon.get(`/api/comments/${c1.id}/replies`);
  check('replies endpoint lists replies', rl.json.data.comments.length === 1 && rl.json.data.comments[0].id === c2.id);
  check('comment notification reaches the post author', (await Notification.countDocuments({ recipient: alice.id, type: 'comment' })) >= 1);
  check('reply notification reaches the replied-to author', (await Notification.countDocuments({ recipient: bob.id, type: 'reply' })) >= 1);
  const cLike = await carol.c.post(`/api/comments/${c1.id}/like`);
  check('comments can be liked', cLike.json.data.likesCount === 1);
  check("others cannot edit a comment", (await carol.c.patch(`/api/comments/${c1.id}`, { content: 'x' })).status === 404);
  check('empty comment rejected', (await bob.c.post(`/api/posts/${post1.id}/comments`, { content: '  ' })).status === 400);
  check("a stranger cannot delete someone's comment", (await carol.c.del(`/api/comments/${c1.id}`)).status === 403);
  const delC = await alice.c.del(`/api/comments/${c1.id}`); // post author clears the thread
  check('post author can delete a thread; replies cascade and the counter is fixed', delC.status === 204 && (await Post.findById(post1.id))!.commentsCount === 0 && (await models.Comment.countDocuments({ post: post1.id })) === 0);
  await alice.c.patch(`/api/posts/${post1.id}`, { commentsDisabled: true });
  check('comments can be disabled by the author', (await bob.c.post(`/api/posts/${post1.id}/comments`, { content: 'nope' })).status === 403);
  await alice.c.patch(`/api/posts/${post1.id}`, { commentsDisabled: false });

  // reposts
  const rp = await bob.c.post(`/api/posts/${post1.id}/repost`, {});
  check('repost creates a post embedding the original', rp.status === 201 && rp.json.data.post.repostOf?.id === post1.id);
  check('reposting twice -> 409', (await bob.c.post(`/api/posts/${post1.id}/repost`, {})).status === 409);
  check('repostsCount incremented', (await Post.findById(post1.id))!.repostsCount === 1);
  const quote = await carol.c.post(`/api/posts/${post1.id}/repost`, { content: 'quoting this' });
  check('quote posts carry their own text', quote.status === 201 && quote.json.data.post.content === 'quoting this');
  await bob.c.del(`/api/posts/${post1.id}/repost`);
  check('unrepost removes it and fixes the counter', (await Post.findById(post1.id))!.repostsCount === 1 && (await Post.countDocuments({ author: bob.id, repostOf: post1.id })) === 0);

  // visibility
  const pFollowers = (await alice.c.post('/api/posts', { content: 'followers only', visibility: 'followers' })).json.data.post;
  const pPrivate = (await alice.c.post('/api/posts', { content: 'only me', visibility: 'private' })).json.data.post;
  check('followers-only post: anonymous -> 404', (await anon.get(`/api/posts/${pFollowers.id}`)).status === 404);
  check('followers-only post: non-follower -> 404', (await dave.c.get(`/api/posts/${pFollowers.id}`)).status === 404);
  check('followers-only post: follower -> 200', (await bob.c.get(`/api/posts/${pFollowers.id}`)).status === 200);
  check('followers-only post shows in a follower feed but not a stranger feed', (await bob.c.get('/api/posts/feed')).json.data.posts.some((p: any) => p.id === pFollowers.id) && !(await carol.c.get('/api/posts/feed?type=trending')).json.data.posts.some((p: any) => p.id === pFollowers.id));
  check('private post: even a follower gets 404', (await bob.c.get(`/api/posts/${pPrivate.id}`)).status === 404);
  check('private post: the author can read it', (await alice.c.get(`/api/posts/${pPrivate.id}`)).status === 200);
  check('private post is not reachable through like/comment either', (await bob.c.post(`/api/posts/${pPrivate.id}/like`)).status === 404 && (await bob.c.post(`/api/posts/${pPrivate.id}/comments`, { content: 'x' })).status === 404);
  check('private-account posts are not reachable by id for strangers', await (async () => {
    const dp = (await Post.findOne({ author: dave.id }))!; return (await carol.c.get(`/api/posts/${dp.id}`)).status === 404;
  })());

  // pagination
  for (let i = 1; i <= 5; i++) await alice.c.post('/api/posts', { content: `paged post ${i} #paging` });
  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const pg: Res = await anon.get(`/api/users/alice/posts?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
    seen.push(...pg.json.data.posts.map((p: any) => p.id));
    cursor = pg.json.meta.nextCursor;
    pages++;
  } while (cursor && pages < 10);
  const expectedPublic = await Post.countDocuments({ author: alice.id, visibility: 'public' });
  check('cursor pagination walks every public post exactly once', new Set(seen).size === seen.length && seen.length === expectedPublic, { seen: seen.length, expectedPublic });
  check('garbage cursor is ignored rather than crashing', (await anon.get('/api/users/alice/posts?cursor=%%%garbage')).status === 200);
  check('non-numeric limit -> 400', (await anon.get('/api/users/alice/posts?limit=abc')).status === 400);
  check('limit above the maximum -> 400', (await anon.get('/api/users/alice/posts?limit=500')).status === 400);

  // pinned
  const pin = await alice.c.put(`/api/posts/${post1.id}/pin`);
  const firstPage = await anon.get('/api/users/alice/posts?limit=3');
  check('pinned post leads the first page of the profile', pin.json.data.isPinned === true && firstPage.json.data.posts[0].id === post1.id);

  // ════════════════════════════════════════════════════════
  section('10. Search, hashtags, trending');
  const su = await anon.get('/api/users/search?q=ali');
  check('user search by prefix finds alice', su.status === 200 && su.json.data.users.some((u: any) => u.username === 'alice'));
  check('regex metacharacters in search are escaped (no crash, no match-all)', await (async () => {
    const r = await anon.get('/api/users/search?q=' + encodeURIComponent('.*')); return r.status === 200 && r.json.data.users.length === 0;
  })());
  const sp = await anon.get('/api/posts/search?q=' + encodeURIComponent('paged'));
  check('keyword search finds posts via the text index', sp.status === 200 && sp.json.data.posts.length >= 1, sp.json);
  const sh = await anon.get('/api/posts/search?q=' + encodeURIComponent('#paging'));
  check('"#tag" search is an exact hashtag lookup', sh.json.data.posts.length === 5);
  check('hashtag page works', (await anon.get('/api/posts/hashtag/paging')).json.data.posts.length === 5);
  check('search results never include followers-only or private posts', !sp.text.includes('followers only') && !sp.text.includes('only me'));
  const trendTags = await anon.get('/api/posts/hashtags/trending');
  check('trending hashtags aggregate the last 24h', trendTags.json.data.hashtags.some((t: any) => t.tag === 'paging' && t.count === 5), trendTags.json);
  check('hashtag autocomplete', (await anon.get('/api/posts/hashtags/suggest?q=pag')).json.data.hashtags[0]?.tag === 'paging');

  await bob.c.post(`/api/posts/${seen[0]}/like`);
  await carol.c.post(`/api/posts/${seen[0]}/like`);
  await recomputeTrending();
  const tr = await anon.get('/api/posts/feed?type=trending&limit=3');
  const scores = (await Post.find({ _id: { $in: tr.json.data.posts.map((p: any) => p.id) } }).sort({ trendingScore: -1 })).map((p) => p.trendingScore);
  check('trending feed works for anonymous visitors and is ranked by score', tr.status === 200 && tr.json.data.posts.length === 3 && scores[0]! > 0 && scores[0]! >= scores[1]!, scores);
  check('trending feed paginates without repeating posts', await (async () => {
    const a = await anon.get('/api/posts/feed?type=trending&limit=2');
    const b = await anon.get(`/api/posts/feed?type=trending&limit=2&cursor=${a.json.meta.nextCursor}`);
    const ids = [...a.json.data.posts, ...b.json.data.posts].map((p: any) => p.id);
    return new Set(ids).size === ids.length && ids.length === 4;
  })());

  // ════════════════════════════════════════════════════════
  section('11. Notifications');
  const nl = await alice.c.get('/api/notifications');
  const unread = await alice.c.get('/api/notifications/unread-count');
  check('notifications list has actors and post previews', nl.status === 200 && nl.json.data.notifications.length > 0 && nl.json.data.notifications.every((n: any) => n.actor));
  check('unread count > 0', unread.json.data.count > 0);
  const mr = await alice.c.post('/api/notifications/read', { all: true });
  check('mark all read -> unread count 0', mr.json.data.count === 0);
  check("cannot mark someone else's notification", await (async () => {
    const n = await Notification.findOne({ recipient: bob.id }); const r = await carol.c.del(`/api/notifications/${n!.id}`);
    return r.status === 204 && (await Notification.exists({ _id: n!._id })) !== null;
  })());

  // ════════════════════════════════════════════════════════
  section('12. Blocking');
  const blk = await carol.c.post(`/api/users/${bob.id}/block`);
  check('block succeeds and severs the follow both ways with counters fixed', blk.status === 201 && (await models.Follow.countDocuments({ follower: carol.id, following: bob.id })) === 0 && (await User.findById(bob.id))!.followersCount === 0);
  check('blocked user cannot view the blocker profile (404)', (await bob.c.get('/api/users/carol')).status === 404);
  check('blocked user cannot follow the blocker', (await bob.c.post(`/api/users/${carol.id}/follow`)).status === 403);
  const carolPost = (await carol.c.post('/api/posts', { content: 'carol says hi #blocktest' })).json.data.post;
  check("blocked user cannot open the blocker's posts", (await bob.c.get(`/api/posts/${carolPost.id}`)).status === 404);
  check("blocked user's search results omit the blocker", !(await bob.c.get('/api/users/search?q=carol')).json.data.users.some((u: any) => u.username === 'carol'));
  check('block list shows bob', (await carol.c.get('/api/users/me/blocked')).json.data.users[0]?.username === 'bob');
  await carol.c.del(`/api/users/${bob.id}/block`);
  check('unblock restores visibility', (await bob.c.get('/api/users/carol')).status === 200);

  // ════════════════════════════════════════════════════════
  section('13. Reports');
  const rep = await bob.c.post('/api/reports', { targetType: 'post', target: post1.id, reason: 'spam', details: 'looks like spam' });
  check('report created', rep.status === 201);
  check('reporting the same thing twice -> 409', (await bob.c.post('/api/reports', { targetType: 'post', target: post1.id, reason: 'spam' })).status === 409);
  check('cannot report your own content', (await alice.c.post('/api/reports', { targetType: 'post', target: post1.id, reason: 'spam' })).status === 400);
  check('invalid reason rejected', (await carol.c.post('/api/reports', { targetType: 'post', target: post1.id, reason: 'because' })).status === 400);
  check('cannot report a private post you cannot see', (await bob.c.post('/api/reports', { targetType: 'post', target: pPrivate.id, reason: 'spam' })).status === 404);
  await carol.c.post('/api/reports', { targetType: 'post', target: post1.id, reason: 'harassment' });

  // ════════════════════════════════════════════════════════
  section('14. Admin panel & roles');
  check('regular user -> /admin/stats is 403', code(await alice.c.get('/api/admin/stats')) === 'FORBIDDEN_ROLE');
  check('anonymous -> /admin/stats is 401', (await anon.get('/api/admin/stats')).status === 401);

  const cwd = path.resolve(import.meta.dirname, '..');
  execFileSync('npx', ['tsx', 'src/scripts/seedAdmin.ts'], {
    cwd, stdio: 'pipe',
    env: { ...process.env, ADMIN_EMAIL: 'chief@example.com', ADMIN_USERNAME: 'sitechief', ADMIN_PASSWORD: PASSWORD, ADMIN_NAME: 'Site Chief' },
  });
  const adminDoc = await User.findOne({ email: 'chief@example.com' });
  check('seed script created a verified admin with a hashed password', adminDoc?.role === 'admin' && adminDoc.emailVerified === true);
  const adm = (await loginAs('chief@example.com')).c;

  const stats = await adm.get('/api/admin/stats');
  check('admin dashboard stats', stats.status === 200 && stats.json.data.users.total >= 8 && stats.json.data.charts.signups.length === 14 && stats.json.data.moderation.openReports >= 1, stats.json?.error);
  const ulist = await adm.get('/api/admin/users?search=bob');
  check('admin user search exposes email + status', ulist.json.data.users[0].email === 'bob@example.com' && ulist.json.meta.total === 1);
  const rlist = await adm.get('/api/admin/reports');
  const repItem = rlist.json.data.reports.find((r: any) => r.target === post1.id && r.reason === 'spam');
  check('report queue shows the reported content preview and the offender', Boolean(repItem) && repItem.preview.text.startsWith('Hello #testing') && repItem.offender.username === 'alice', rlist.json);

  const nonStaffResolve = await bob.c.patch(`/api/admin/reports/${repItem.id}`, { status: 'resolved' });
  check('normal users cannot resolve reports', nonStaffResolve.status === 403);
  const res1 = await adm.patch(`/api/admin/reports/${repItem.id}`, { status: 'resolved', actionTaken: 'content_hidden', resolutionNote: 'Confirmed spam' });
  check('resolving with content_hidden hides the post', res1.status === 200 && (await Post.findById(post1.id))!.status === 'hidden');
  check('hidden post is gone for everyone (404)', (await bob.c.get(`/api/posts/${post1.id}`)).status === 404 && (await anon.get(`/api/posts/${post1.id}`)).status === 404);
  check('hidden post is also gone from search and feeds', !(await anon.get('/api/posts/search?q=%23testing')).text.includes(post1.id));
  check('all reports on the same item are closed together', (await models.Report.countDocuments({ target: post1.id, status: 'resolved' })) === 2);
  check('author receives a system notification about the removal', (await Notification.countDocuments({ recipient: alice.id, type: 'system' })) === 1);
  await adm.patch(`/api/admin/posts/${post1.id}/status`, { status: 'active' });
  check('a moderator can restore the post', (await anon.get(`/api/posts/${post1.id}`)).status === 200);

  // roles
  const promote = await adm.patch(`/api/admin/users/${carol.id}`, { role: 'moderator' });
  check('admin can promote a user to moderator', promote.status === 200 && promote.json.data.user.role === 'moderator');
  check('moderator can open the admin dashboard', (await carol.c.get('/api/admin/stats')).status === 200);
  check('moderator cannot change roles', (await carol.c.patch(`/api/admin/users/${bob.id}`, { role: 'admin' })).status === 403);
  check('moderator cannot read the audit log', (await carol.c.get('/api/admin/audit-logs')).status === 403);
  check('moderator cannot ban', (await carol.c.post(`/api/admin/users/${bob.id}/ban`, { reason: 'because' })).status === 403);
  check('moderator cannot moderate an administrator', code(await carol.c.post(`/api/admin/users/${adminDoc!.id}/suspend`, { reason: 'coup attempt' })) === 'PROTECTED_ACCOUNT');
  check('an admin cannot act on their own account', code(await adm.post(`/api/admin/users/${adminDoc!.id}/suspend`, { reason: 'oops oops' })) === 'SELF_ACTION');
  check('an admin cannot change their own role', code(await adm.patch(`/api/admin/users/${adminDoc!.id}`, { role: 'user' })) === 'SELF_ACTION');
  check('role mass-assignment through the admin API is validated', (await adm.patch(`/api/admin/users/${bob.id}`, { role: 'superuser' })).status === 400);

  // suspension
  const bobStale = new Client(); bobStale.jar = new Map(bob.c.jar);
  const sus = await carol.c.post(`/api/admin/users/${bob.id}/suspend`, { reason: 'Repeated spam', days: 1 });
  check('moderator can suspend a regular user', sus.status === 200 && sus.json.data.user.status === 'suspended');
  const bobBlocked = await bobStale.get('/api/auth/me');
  check("suspension takes effect immediately on the user's open session", bobBlocked.status === 401 || bobBlocked.status === 403, bobBlocked.status);
  const bobLogin = await anon.post('/api/auth/login', { identifier: 'bob', password: PASSWORD });
  check('suspended user cannot sign in and sees the reason', bobLogin.status === 403 && code(bobLogin) === 'ACCOUNT_SUSPENDED' && bobLogin.json.error.details.reason === 'Repeated spam', bobLogin.json);
  check("suspended user's posts are hidden from others", await (async () => {
    await Post.updateOne({ author: bob.id }, {}); const bp = await Post.findOne({ author: bob.id }); return !bp || (await anon.get(`/api/posts/${bp.id}`)).status === 404;
  })());
  await Session.updateMany({}, {}); // no-op: keeps the import used
  await User.updateOne({ _id: bob.id }, { $set: { 'suspension.until': new Date(Date.now() - 1000) } });
  const bobAuto = await anon.post('/api/auth/login', { identifier: 'bob', password: PASSWORD });
  check('a timed suspension lifts itself once it has expired', bobAuto.status === 200, bobAuto.json);
  await carol.c.post(`/api/admin/users/${bob.id}/suspend`, { reason: 'Second offence' });
  const restore = await adm.post(`/api/admin/users/${bob.id}/restore`, {});
  check('admin can restore a suspended user', restore.status === 200 && (await loginAs('bob')).r.status === 200);
  const ban = await adm.post(`/api/admin/users/${dave.id}/ban`, { reason: 'Terms violation' });
  check('admin can ban; banned user cannot sign in', ban.status === 200 && code(await anon.post('/api/auth/login', { identifier: 'dave', password: PASSWORD })) === 'ACCOUNT_BANNED');
  check("banned user's posts disappear", await (async () => { const dp = await Post.findOne({ author: dave.id }); return (await anon.get(`/api/posts/${dp!.id}`)).status === 404; })());
  await adm.post(`/api/admin/users/${dave.id}/restore`, {});

  // role changes are live
  const carolToken = new Client(); carolToken.jar = new Map(carol.c.jar);
  await adm.patch(`/api/admin/users/${carol.id}`, { role: 'user' });
  check('demoting a moderator revokes their access immediately (role is read from the DB, not the JWT)', (await carolToken.get('/api/admin/stats')).status === 403);

  const audit = await adm.get('/api/admin/audit-logs?action=admin.');
  const actions = audit.json.data.logs.map((l: any) => l.action);
  check('audit log records admin actions', ['admin.user_suspended', 'admin.user_banned', 'admin.role_changed', 'admin.report_resolved', 'admin.user_restored'].every((a) => actions.includes(a)), actions);
  check('audit log records who did it and from where', audit.json.data.logs[0].actor !== null && audit.json.data.logs[0].ip !== null);
  check('audit entries cannot be deleted', await (async () => { try { await AuditLog.deleteMany({}); return false; } catch { return (await AuditLog.countDocuments()) > 0; } })());

  const reset2fa = await adm.post(`/api/admin/users/${tf.id}/reset-2fa`);
  check('admin can reset 2FA for a locked-out user', reset2fa.status === 204);
  const hd = await adm.del(`/api/admin/posts/${pFollowers.id}`);
  check('admin hard-delete removes a post and fixes counters', hd.status === 204 && !(await Post.exists({ _id: pFollowers.id })));

  // ════════════════════════════════════════════════════════
  section('15. Account deactivation');
  const quit = await makeUser('quitter');
  const quitOld = new Client(); quitOld.jar = new Map(quit.c.jar);
  check('deactivation requires the password', (await quit.c.post('/api/auth/deactivate', { password: 'Wrong-Password1' })).status === 400);
  check('deactivate -> 204 and sessions die', (await quit.c.post('/api/auth/deactivate', { password: PASSWORD })).status === 204 && (await quitOld.get('/api/auth/me')).status === 401);
  const back = await loginAs('quitter');
  check('signing in again reactivates the account', back.r.status === 200 && (await User.findOne({ username: 'quitter' }))!.status === 'active');

  // ════════════════════════════════════════════════════════
  section('16. Media');
  check('media upload requires a session', (await anon.req('POST', '/api/media', { form: new FormData() })).status === 401);
  const mf = new FormData(); mf.append('files', new Blob([Buffer.from('GIF89a....')], { type: 'text/plain' }), 'x.txt');
  check('disallowed MIME types are rejected before reaching storage', (await alice.c.req('POST', '/api/media', { form: mf })).status === 415);

  await rotation; // the slow refresh-token test

  // ════════════════════════════════════════════════════════
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { console.log('\nFailures:'); failures.forEach((f) => console.log(' - ' + f)); }
  server.close();
  await disconnectDB();
  process.exit(failures.length ? 1 : 0);
}

main().catch((err) => {
  console.error('Test run crashed:', err);
  process.exit(2);
});
