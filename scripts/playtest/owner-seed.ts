/**
 * Fills a throwaway Postgres with sixteen made-up people for scripts/playtest/owner.mjs, signs the
 * owner in, and prints the cookie. The database is wiped, so it must be on this machine. No email is sent.
 *
 *   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5447/postgres?sslmode=disable \
 *   BETTER_AUTH_SECRET=... BETTER_AUTH_URL=http://localhost:3061 bun scripts/playtest/owner-seed.ts
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const url = process.env.DATABASE_URL ?? '';
assert.ok(/@(127\.0\.0\.1|localhost)[:/]/.test(url), 'the database must be on this machine: it is wiped');
for (const k of ['POSTGRES_URL', 'RESEND_API_KEY', 'FEEDBACK_SHEET_URL']) delete process.env[k];
Object.assign(process.env, { GMAIL_USER: 'sender@example.com', GMAIL_APP_PASSWORD: 'test-app-password' });

const db = new pg.Client({ connectionString: url });
await db.connect();
await db.query('drop schema public cascade; create schema public;');
execFileSync('node', ['scripts/db-migrate.mjs'], { env: process.env, stdio: 'pipe' });

/** S story, G Gibbs, D Daily Predict, F Fix, P Prove, H the Shift, L left a story at step 3, o only looked. Days from the first of 28. */
const PEOPLE: Array<[string, Record<number, string>]> = [
  ['laptop', { 0: 'S', 1: 'SG', 2: 'D', 4: 'GD', 7: 'SD', 8: 'D', 9: 'DG', 11: 'D', 14: 'SD', 15: 'D', 16: 'D', 18: 'GD', 21: 'D', 22: 'SD', 23: 'D', 25: 'D', 27: 'DG' }],
  ['phone', { 0: 'S' }],
  ['phone', { 1: 'o' }],
  ['laptop', { 2: 'S', 3: 'F', 8: 'SF', 15: 'F', 22: 'SG' }],
  ['phone', { 3: 'S', 4: 'o' }],
  ['phone', { 5: 'L' }],
  ['laptop', { 7: 'SG', 8: 'GF', 9: 'G', 14: 'SG', 15: 'G', 16: 'GP', 21: 'G', 23: 'GS', 24: 'G' }],
  ['phone', { 8: 'S' }],
  ['phone', { 9: 'SG', 10: 'G', 16: 'G', 17: 'SG', 24: 'G' }],
  ['laptop', { 11: 'SF' }],
  ['phone', { 14: 'S', 15: 'D', 16: 'D', 18: 'D', 19: 'D', 22: 'D', 24: 'D', 25: 'D', 26: 'D' }],
  ['phone', { 16: 'L' }],
  ['phone', { 18: 'S', 19: 'H' }],
  ['laptop', { 21: 'SG', 22: 'G', 24: 'SG', 27: 'G' }],
  ['phone', { 23: 'S' }],
  ['phone', { 25: 'SD', 26: 'D', 27: 'D' }],
];
const today = Math.floor(Date.now() / 86_400_000);
const LABS = ['pump', 'boiler', 'compressor'];
let n = 0;
for (const [device, days] of PEOPLE) {
  const vid = randomUUID();
  let first = true;
  for (const [d, did] of Object.entries(days)) {
    // Just after midnight, so that today's rows are never in the future.
    const at = new Date((today - 27 + Number(d)) * 86_400_000 + (n += 1) * 200).toISOString();
    const lab = LABS[n % LABS.length];
    const ev = (name: string, props: object = {}) => db.query('insert into px_event (vid, name, props, at) values ($1, $2, $3, $4)', [vid, name, JSON.stringify(props), at]);
    await ev(first ? 'first_open' : 'return_visit', { path: '/', device });
    first = false;
    await ev('lab_opened', { lab });
    for (const what of did) {
      if (what === 'S' || what === 'L') {
        await ev('walkthrough_start', { plant: lab });
        for (let step = 1; step <= (what === 'S' ? 6 : 3); step += 1) await ev('story_step', { lab, step, of: 6 });
        if (what === 'S') await ev('walkthrough_complete', { plant: lab });
      }
      if (what === 'G') await ev('ask_gibbs', { lab, spoken: false });
      if (what === 'D') await ev('predict_complete', { day: at.slice(0, 10), score: 70 });
      if (what === 'F') await ev('fix_solved', { lab, case: 'c1' });
      if (what === 'P') await ev('prove_answered', { lab, item: 'a', mark: 'right' });
      if (what === 'H') await ev('shift_finished', { lab: 'plant', score: 61 });
    }
  }
}
await db.end();

const { getAuth } = await import('../../src/lib/server/auth');
const mailer = await import('../../src/lib/server/mailer');
const outbox: Array<{ text: string }> = [];
mailer.captureEmailsForTests(outbox as never);
const base = process.env.BETTER_AUTH_URL!;
await getAuth()!.handler(new Request(`${base}/api/auth/sign-in/magic-link`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ email: 'owner@example.com', callbackURL: '/me' }) }));
const link = /https?:\/\/\S+\/api\/auth\/magic-link\/verify\?\S+/.exec(outbox[0].text)![0];
const back = await getAuth()!.handler(new Request(link));
console.log(`COOKIE=${back.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')}`);
process.exit(0);
