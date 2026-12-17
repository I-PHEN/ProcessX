/**
 * Our own visit counting: the event schema refuses anything outside the fixed list, the route stores
 * only what it should, and nothing identifies a visitor who has not signed in.
 *
 *   bun scripts/validate-events.ts
 *   TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable bun scripts/validate-events.ts
 *
 * The test database is wiped. Never point it at a real one.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EVENT_NAMES, EventRequestSchema } from '../src/lib/analytics/events';

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('Event schema');
await check('the fixed list includes the day-7 gate events', () => {
  for (const n of ['first_open', 'return_visit', 'walkthrough_start', 'walkthrough_complete', 'first_win']) {
    assert.ok((EVENT_NAMES as readonly string[]).includes(n), n);
  }
});
await check('unknown names, bad ids and oversized props are refused', () => {
  const vid = randomUUID();
  assert.ok(EventRequestSchema.safeParse({ vid, name: 'first_open' }).success);
  assert.ok(!EventRequestSchema.safeParse({ vid, name: 'page_view' }).success);
  assert.ok(!EventRequestSchema.safeParse({ vid: 'abc', name: 'first_open' }).success);
  assert.ok(!EventRequestSchema.safeParse({ vid, name: 'first_open', props: { a: 'x'.repeat(61) } }).success);
  const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`k${i}`, i]));
  assert.ok(!EventRequestSchema.safeParse({ vid, name: 'first_open', props: many }).success);
});

const TEST_DB = (process.env.TEST_DATABASE_URL ?? '').trim();
if (!TEST_DB) {
  console.log('\nSkipping the database suite: set TEST_DATABASE_URL to a throwaway Postgres.');
  console.log(`\n${passed} event checks passed.`);
  process.exit(0);
}

const ORIGIN = 'http://localhost:3001';
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
const route = await import('../src/app/api/events/route');
const { closePool } = await import('../src/lib/server/db');
const { resetRateLimits } = await import('../src/lib/server/rateLimit');

function post(body: unknown, headers: Record<string, string> = {}) {
  return route.POST(
    new Request(`${ORIGIN}/api/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-vercel-forwarded-for': '203.0.113.7', ...headers },
      body: JSON.stringify(body),
    }),
  );
}

console.log('\nWith no database');
await check('the route accepts and drops events quietly', async () => {
  assert.equal((await post({ vid: randomUUID(), name: 'first_open' })).status, 204);
});

await closePool();
process.env.DATABASE_URL = TEST_DB;
const pg = await import('pg');
const admin = new pg.default.Client({ connectionString: TEST_DB });
await admin.connect();
await admin.query('drop schema public cascade; create schema public;');
execFileSync('node', ['scripts/db-migrate.mjs'], { env: { ...process.env, DATABASE_URL: TEST_DB }, stdio: 'pipe' });

console.log('\nWith a database');
await check('a valid event is stored with no address or browser details', async () => {
  resetRateLimits();
  const vid = randomUUID();
  assert.equal((await post({ vid, name: 'walkthrough_start', props: { plant: 'pg' } }, { 'user-agent': 'Secret/1.0' })).status, 204);
  const { rows } = await admin.query('select * from px_event where vid = $1', [vid]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'walkthrough_start');
  assert.deepEqual(rows[0].props, { plant: 'pg' });
  assert.equal(rows[0].user_id, null);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['at', 'id', 'name', 'props', 'user_id', 'vid']);
});
await check('bad bodies are refused and nothing is stored', async () => {
  resetRateLimits();
  const before = Number((await admin.query('select count(*) from px_event')).rows[0].count);
  assert.equal((await post({ vid: randomUUID(), name: 'nope' })).status, 400);
  assert.equal((await post('not json')).status, 400);
  const after = Number((await admin.query('select count(*) from px_event')).rows[0].count);
  assert.equal(after, before);
});
await check('a predict_complete is kept only for today with a score of 0 to 100', async () => {
  resetRateLimits();
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const before = Number((await admin.query('select count(*) from px_event')).rows[0].count);
  assert.equal((await post({ vid: randomUUID(), name: 'predict_complete', props: { day: yesterday, score: 50 } })).status, 400);
  assert.equal((await post({ vid: randomUUID(), name: 'predict_complete', props: { day: today, score: 150 } })).status, 400);
  assert.equal((await post({ vid: randomUUID(), name: 'predict_complete', props: { day: today, score: 50.5 } })).status, 400);
  assert.equal((await post({ vid: randomUUID(), name: 'predict_complete' })).status, 400);
  assert.equal(Number((await admin.query('select count(*) from px_event')).rows[0].count), before);
  assert.equal((await post({ vid: randomUUID(), name: 'predict_complete', props: { day: today, score: 50 } })).status, 204);
  assert.equal(Number((await admin.query('select count(*) from px_event')).rows[0].count), before + 1);
});
await check('another site cannot post events', async () => {
  assert.equal((await post({ vid: randomUUID(), name: 'first_open' }, { origin: 'https://evil.example' })).status, 403);
});
await check('one visitor is limited to 60 events a minute', async () => {
  resetRateLimits();
  const vid = randomUUID();
  let last = 0;
  for (let i = 0; i < 61; i += 1) last = (await post({ vid, name: 'return_visit' })).status;
  assert.equal(last, 429);
});

await admin.end();
await closePool();
console.log(`\n${passed} event checks passed.`);
