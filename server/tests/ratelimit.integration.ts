/** Verifies the rate limiters really fire. Run with: npm run test:ratelimit (needs MongoDB). */
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';

Object.assign(process.env, {
  NODE_ENV: 'test',
  CLIENT_URL: 'http://localhost:5173',
  MONGODB_URI: process.env['MONGODB_URI'] ?? 'mongodb://127.0.0.1:27017/connectly_ratelimit_test',
  JWT_ACCESS_SECRET: randomBytes(64).toString('hex'),
  JWT_REFRESH_SECRET: randomBytes(64).toString('hex'),
  ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  BCRYPT_ROUNDS: '10',
  AUTH_RATE_LIMIT_MAX: '3',
  RATE_LIMIT_MAX: '25',
});

let failed = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (!ok) failed++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`);
};

async function main() {
  const { createApp } = await import('../src/app');
  const { connectDB, disconnectDB, ensureIndexes } = await import('../src/config/db');
  const mongoose = (await import('mongoose')).default;
  await connectDB();
  await mongoose.connection.dropDatabase();
  await ensureIndexes();
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (url: string, body: unknown) =>
    fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  console.log('Auth limiter (3 failed logins allowed per window)');
  const statuses: number[] = [];
  for (let i = 0; i < 5; i++) statuses.push((await post('/api/auth/login', { identifier: 'nobody', password: 'Wrong-Password1' })).status);
  check('first 3 failed logins answer 401, then 429', statuses.join() === '401,401,401,429,429', statuses);
  const limited = await post('/api/auth/login', { identifier: 'nobody', password: 'x' });
  const body: any = await limited.json();
  check('429 uses the standard error shape', body.error?.code === 'RATE_LIMITED' && limited.headers.has('retry-after'), body);
  check('standard RateLimit headers are sent', limited.headers.has('ratelimit') || limited.headers.has('ratelimit-policy'));

  const regs: number[] = [];
  for (let i = 0; i < 5; i++) {
    regs.push((await post('/api/auth/register', { name: 'A', username: `someone${i}`, email: `someone${i}@example.com`, password: 'Str0ngPassw0rd!x' })).status);
  }
  check('register has its own budget: 3 sign-ups allowed, then 429', regs.join() === '201,201,201,429,429', regs);

  console.log('\nGlobal limiter (25 requests per window)');
  const g: number[] = [];
  for (let i = 0; i < 30; i++) g.push((await fetch(base + '/api/posts/hashtags/trending')).status);
  check('requests beyond the global limit get 429', g.includes(429) && g.slice(0, 5).every((s) => s === 200), g.join());
  check('/health is exempt so load balancers never get throttled', (await fetch(base + '/health')).status === 200);

  console.log(failed ? `\n${failed} failed` : '\nall passed');
  server.close();
  await disconnectDB();
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
