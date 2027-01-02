/**
 * Feedback and the owner's page: when the small question may be asked, what may be sent, who is an
 * owner, and the weekly sums. With a throwaway Postgres it also plays the real routes: saving, the
 * sheet failing, owners and everyone else, the counts, and the weekly email going once.
 *
 *   bun scripts/validate-feedback.ts
 *   TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable bun scripts/validate-feedback.ts
 *
 * The test database is wiped. Never point it at a real one. No email is ever sent.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EVENT_NAMES } from '../src/lib/analytics/events';
import { LAB_OVERVIEWS } from '../src/data/labOverviews';
import { CloudProgressSchema } from '../src/lib/account/progress';
import {
  afterAsking,
  ASK_WAIT_MS,
  ASKS_PER_DAY,
  askedKey,
  deviceOf,
  FeedbackSchema,
  isLabId,
  LAB_IDS,
  labOfPage,
  mayAsk,
  nextAskStep,
  parseAskLog,
} from '../src/lib/feedback/rules';
import { justFinished, onJustFinished, type Moment } from '../src/lib/feedback/moment';
import { ownerWeekEmail } from '../src/lib/owner/email';
import { dayStory, endWords, FEATURES, peopleAndFeatures, personName, usedFeature, type Person, type UseRow } from '../src/lib/owner/use';
import { changeWords, feedbackTitle, isOwner, lastTwoWeeks, NO_TOTALS, parseOwnerEmails, peopleSentence, spans, weekRows, type FeedbackItem } from '../src/lib/owner/rules';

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

console.log('When to ask');
await check('every lab with a story is one feedback knows', () => {
  for (const o of LAB_OVERVIEWS) assert.ok(isLabId(o.overview.slug), o.overview.slug);
  assert.ok(isLabId('plant'));
  assert.ok(!isLabId('toString') && !isLabId(undefined));
});
await check('the power station asks after its story, and only when it was heard to the end', () => {
  const power = readFileSync('src/components/power/PowerArena.tsx', 'utf8');
  assert.match(power, /<FeedbackAsk lab="power"/);
  assert.match(/onComplete: \(\) => \{([\s\S]*?)\n {4}\}/.exec(power.replaceAll('\r\n', '\n'))![1], /justFinished\(\{ lab: 'power', after: 'story' \}\)/);
  assert.equal(power.split('justFinished({').length, 2);
});
await check('once per lab ever, and at most twice a day', () => {
  let log = parseAskLog(null);
  const today = '2026-12-24';
  const asked = new Set<string>();
  let shown = 0;
  for (const lab of [...LAB_IDS, ...LAB_IDS]) {
    if (!mayAsk({ today, log, labAsked: asked.has(lab) })) continue;
    asked.add(lab);
    log = afterAsking(log, today);
    shown += 1;
  }
  assert.equal(shown, ASKS_PER_DAY);
  assert.ok(mayAsk({ today: '2026-12-25', log, labAsked: false }), 'a new day may ask again');
  assert.ok(!mayAsk({ today: '2026-12-25', log, labAsked: true }), 'but never in the same lab');
});
await check('broken storage reads as nothing asked, and never throws', () => {
  for (const raw of ['', 'x', '[]', '{"day":1}', '{"day":"d","count":-1}', '{"day":"d","count":1.5}']) assert.deepEqual(parseAskLog(raw), { day: '', count: 0 });
});
await check('the labs asked in fit what a signed-in student carries between devices', () => {
  assert.ok(CloudProgressSchema.safeParse({ tours: LAB_IDS.map(askedKey) }).success);
});
await check('never over a story, a case or Prove; waits a little behind anything else', () => {
  assert.equal(nextAskStep({ busy: true, covered: false, waitedMs: 0 }), 'drop');
  assert.equal(nextAskStep({ busy: true, covered: true, waitedMs: 0 }), 'drop');
  assert.equal(nextAskStep({ busy: false, covered: true, waitedMs: 0 }), 'wait');
  assert.equal(nextAskStep({ busy: false, covered: true, waitedMs: ASK_WAIT_MS }), 'drop');
  assert.equal(nextAskStep({ busy: false, covered: false, waitedMs: 0 }), 'show');
});
await check('a finished moment reaches whoever listens, until they stop', () => {
  const heard: Moment[] = [];
  const stop = onJustFinished((m) => heard.push(m));
  justFinished({ lab: 'pump', after: 'story' });
  stop();
  justFinished({ lab: 'pump', after: 'fix' });
  assert.deepEqual(heard, [{ lab: 'pump', after: 'story' }]);
});
await check('phone, tablet or laptop', () => {
  assert.equal(deviceOf('Mozilla/5.0 (Linux; Android 13; SM-A037F) Chrome/120 Mobile Safari/537.36', 5), 'phone');
  assert.equal(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5), 'phone');
  assert.equal(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'tablet');
  assert.equal(deviceOf('Mozilla/5.0 (Linux; Android 13; SM-T500) Chrome/120 Safari/537.36', 5), 'tablet');
  assert.equal(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120', 10), 'laptop');
  assert.equal(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), 'laptop');
});

const vid = randomUUID();
const moment = (more: object = {}) => ({ kind: 'moment', id: randomUUID(), vid, lab: 'pump', after: 'story', answer: 'no', device: 'phone', ...more });
const form = (more: object = {}) => ({ kind: 'form', id: randomUUID(), vid, message: 'The probe is confusing', unit: 'P-100', page: '/lab/pump', device: 'laptop', ...more });

console.log('\nWhat may be sent');
await check('an answer needs a real lab, a moment and yes or no', () => {
  assert.ok(FeedbackSchema.safeParse(moment()).success);
  for (const bad of [{ lab: 'kitchen' }, { after: 'prove' }, { answer: 'maybe' }, { vid: 'me' }, { id: '1' }, { device: 'fridge' }, { message: 'x'.repeat(501) }, { item: 'x'.repeat(61) }]) {
    assert.ok(!FeedbackSchema.safeParse(moment(bad)).success, JSON.stringify(bad).slice(0, 60));
  }
});
await check('a form needs only a message; a rating is never assumed', () => {
  const ok = FeedbackSchema.parse(form());
  assert.ok(ok.kind === 'form' && ok.rating === undefined && ok.contact === undefined);
  assert.ok(FeedbackSchema.safeParse(form({ rating: null })).success);
  for (const bad of [{ message: '' }, { message: '   \u0000 ' }, { message: 'x'.repeat(2001) }, { rating: 0 }, { rating: 6 }, { rating: 2.5 }, { contact: 'x'.repeat(121) }]) {
    assert.ok(!FeedbackSchema.safeParse(form(bad)).success, JSON.stringify(bad).slice(0, 60));
  }
});
await check('control characters are dropped and new lines kept', () => {
  const f = FeedbackSchema.parse(form({ message: ' one\u0000\u0007\ntwo ' }));
  assert.equal(f.message, 'one\ntwo');
});
await check('the lab a form came from is read off its page', () => {
  assert.equal(labOfPage('/lab/heat-exchanger'), 'heat-exchanger');
  assert.equal(labOfPage('/lab'), 'distillation');
  assert.equal(labOfPage('/plant'), 'plant');
  assert.equal(labOfPage('/power'), 'power');
  assert.equal(labOfPage('/me'), null);
  assert.equal(labOfPage('/lab/constructor'), null);
});

console.log('\nWho is an owner');
await check('the setting is a list, in any case; nothing set means nobody', () => {
  assert.deepEqual(parseOwnerEmails(' Ama@Example.com, kofi@example.com ,,ama@example.com, nonsense, a@b,<x@y.z>'), ['ama@example.com', 'kofi@example.com', 'a@b']);
  for (const raw of [undefined, null, '', ' , ']) assert.deepEqual(parseOwnerEmails(raw), []);
});
await check('only a verified address on the list', () => {
  const owners = parseOwnerEmails('ama@example.com');
  assert.ok(isOwner({ email: 'AMA@example.com', emailVerified: true }, owners));
  assert.ok(!isOwner({ email: 'ama@example.com', emailVerified: false }, owners));
  assert.ok(!isOwner({ email: 'ama@example.com' }, owners));
  assert.ok(!isOwner({ email: 'ama@example.com.evil.example', emailVerified: true }, owners));
  assert.ok(!isOwner({ email: '', emailVerified: true }, owners));
  assert.ok(!isOwner({ email: 'ama@example.com', emailVerified: true }, []));
  assert.ok(!isOwner(null, owners));
});
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
await check('the page is linked from nowhere, kept off devices, and no browser code reads the setting', () => {
  const sources = walk('src').filter((f) => /\.tsx?$/.test(f));
  for (const f of sources) {
    const text = readFileSync(f, 'utf8');
    if (/OWNER_EMAILS/.test(text)) assert.ok(/src[\\/]lib[\\/](server|owner)[\\/]/.test(f), `${f} names the setting`);
    if (/href=["'{`]+\/owner/.test(text)) assert.fail(`${f} links to /owner`);
    if (/^'use client'/.test(text)) assert.ok(!/import (?!type)[^;]*from '@\/lib\/server\/(owner|feedbackStore)/.test(text), `${f} brings server code to the browser`);
  }
  assert.ok(!readFileSync('public/robots.txt', 'utf8').includes('owner'));
  assert.match(readFileSync('public/sw.js', 'utf8'), /\/\^\\\/owner/);
});
await check('the counted events are all on the list', () => {
  for (const n of ['lab_opened', 'fix_solved', 'prove_answered', 'prove_finished', 'feedback_answered']) assert.ok((EVENT_NAMES as readonly string[]).includes(n), n);
});

await check('everything the features list needs is recorded', () => {
  for (const f of FEATURES) assert.ok((EVENT_NAMES as readonly string[]).includes(f.event), f.event);
  for (const n of ['story_step', 'part_opened', 'control_moved', 'shift_finished', 'evening_finished']) assert.ok((EVENT_NAMES as readonly string[]).includes(n), n);
});
await check('a hand on a control, a part opened, a story step and both games are recorded where they happen', () => {
  const src = (f: string) => readFileSync(`src/${f}`, 'utf8').replaceAll('\r\n', '\n');
  for (const f of ['arena/MachineLab', 'cstr/CstrLabArena', 'heatExchanger/HeatExchangerLabArena', 'lab/DistillationLabArena', 'plant/PlantArena', 'power/PowerArena']) assert.match(src(`components/${f}.tsx`), /trackOnce\('control_moved'/, f);
  for (const f of ['lib/arena/usePartSpotlight.ts', 'components/plant/PlantArena.tsx', 'components/power/PowerArena.tsx']) assert.match(src(f), /trackOnce\('part_opened'/, f);
  for (const f of ['lib/arena/useLabOverview.ts', 'components/plant/PlantArena.tsx', 'components/power/PowerArena.tsx']) assert.match(src(f), /trackOnce\('story_step'/, f);
  assert.match(src('components/plant/PlantArena.tsx'), /const handleShiftDone[\s\S]{0,200}track\('shift_finished'/);
  assert.match(src('components/power/PowerArena.tsx'), /if \(!runner\.demo\) \{[\s\S]{0,200}track\('evening_finished'/, 'the demo is not somebody playing');
});
await check('a slider dragged for a minute is recorded once; another lab, and another day, again', async () => {
  const sent: Array<{ name: string; props?: Record<string, unknown> }> = [];
  const g = globalThis as Record<string, unknown>;
  const store = new Map<string, string>();
  const was = { window: g.window, fetch: g.fetch, now: Date.now };
  g.window = { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }, location: { pathname: '/lab/pump' } };
  g.fetch = async (_: string, init: { body: string }) => void sent.push(JSON.parse(init.body));
  try {
    const { trackOnce } = await import('../src/lib/analytics/track');
    for (let i = 0; i < 600; i += 1) trackOnce('control_moved', { lab: 'pump' });
    trackOnce('control_moved', { lab: 'boiler' });
    trackOnce('part_opened', { lab: 'pump', part: 'impeller' });
    trackOnce('part_opened', { lab: 'pump', part: 'volute' });
    assert.deepEqual(sent.map((e) => [e.name, ...Object.values(e.props!)].join(' ')), ['control_moved pump', 'control_moved boiler', 'part_opened pump impeller', 'part_opened pump volute']);
    Date.now = () => was.now() + 86_400_000;
    trackOnce('control_moved', { lab: 'pump' });
    assert.equal(sent.length, 5);
  } finally {
    Object.assign(g, { window: was.window, fetch: was.fetch });
    if (was.window === undefined) delete g.window;
    Date.now = was.now;
  }
});

console.log('\nWho uses what');
const row = (no: number, day: string, name: string, more: Partial<UseRow> = {}): UseRow => ({ no, firstDay: '2026-12-10', day, name, lab: null, n: 1, step: null, of: null, ...more });
const SPAN = { from: '2026-12-07', today: '2027-01-03' };
await check('each feature: how many people, and how many came back to it on another day', () => {
  const u = peopleAndFeatures(
    [
      row(1, '2026-12-10', 'walkthrough_complete', { lab: 'pump' }),
      row(1, '2026-12-10', 'walkthrough_complete', { lab: 'boiler' }),
      row(1, '2026-12-11', 'predict_complete'),
      row(1, '2026-12-12', 'predict_complete'),
      row(2, '2026-12-12', 'predict_complete', { n: 3 }),
      row(3, '2026-12-12', 'first_open'),
      row(3, '2026-12-12', 'lab_opened', { lab: 'pump' }),
    ],
    new Map(),
    SPAN,
  );
  const of = (id: string) => u.features.find((f) => f.id === id)!;
  assert.equal(u.came, 3);
  assert.deepEqual([of('story').people, of('story').again], [1, 0], 'two stories in one day is not coming back');
  assert.deepEqual([of('predict').people, of('predict').again], [2, 1]);
  assert.deepEqual([of('fix').people, of('fix').again], [0, 0]);
  assert.deepEqual(u.any, { people: 2, again: 1 }, 'somebody who only looked used nothing');
  assert.deepEqual(u.features.map((f) => f.id), FEATURES.map((f) => f.id), 'a feature nobody used is still listed');
});
await check('opening the app, a lab or a story is only looking; finishing is using', () => {
  const [p] = peopleAndFeatures(
    [
      row(1, '2026-12-10', 'first_open'),
      row(1, '2026-12-11', 'lab_opened', { lab: 'pump' }),
      row(1, '2026-12-12', 'walkthrough_start', { lab: 'pump' }),
      row(1, '2026-12-13', 'ask_gibbs', { lab: 'pump' }),
    ],
    new Map(),
    SPAN,
  ).people;
  assert.deepEqual(p.days.map((d) => usedFeature(d, null)), [false, false, false, true]);
  assert.deepEqual([usedFeature(p.days[3], 'gibbs'), usedFeature(p.days[3], 'story')], [true, false]);
});
await check('a story left half way says where; one finished the same day does not', () => {
  const day = (rows: UseRow[]) => dayStory(peopleAndFeatures(rows, new Map(), SPAN).people[0].days[0]);
  const at = (step: number) => row(1, '2026-12-10', 'story_step', { lab: 'pump', step, of: 8 });
  const began = row(1, '2026-12-10', 'walkthrough_start', { lab: 'pump' });
  assert.equal(day([began, at(3)]), 'Left the story of the pump at step 3 of 8.');
  assert.equal(day([began]), 'Started the story of the pump and did not finish it.');
  assert.equal(day([began, at(8), row(1, '2026-12-10', 'walkthrough_complete', { lab: 'pump' })]), 'Finished the story of the pump.');
});
await check('a day reads like a person wrote it', () => {
  const day = (...rows: UseRow[]) => dayStory(peopleAndFeatures(rows, new Map(), SPAN).people[0].days[0]);
  const d = '2026-12-10';
  assert.equal(
    day(row(1, d, 'ask_gibbs', { lab: 'pump', n: 2 }), row(1, d, 'part_opened', { lab: 'pump', n: 3 }), row(1, d, 'control_moved', { lab: 'pump' })),
    'Moved a control on the pump, opened 3 parts of the pump, asked Gibbs 2 questions about the pump.',
  );
  assert.equal(day(row(1, d, 'fix_solved', { lab: 'heat-exchanger' }), row(1, d, 'prove_answered', { lab: 'plant', n: 4 })), 'Solved a Fix case on the heat exchanger, answered 4 Prove questions on the plant.');
  assert.equal(day(row(1, d, 'predict_complete'), row(1, d, 'shift_finished', { lab: 'plant' }), row(1, d, 'evening_finished', { lab: 'power' })), 'Played Daily Predict, finished the Shift of the Day, ran the evening at the power station.');
  assert.equal(day(row(1, d, 'lab_opened', { lab: 'pump' }), row(1, d, 'lab_opened', { lab: 'boiler' })), 'Looked at the pump and the boiler, and used nothing.');
  assert.equal(day(row(1, d, 'return_visit')), 'Opened the app and used nothing.');
});
await check('no lab is named that we do not have', () => {
  const [p] = peopleAndFeatures([row(1, '2026-12-10', 'fix_solved', { lab: '<b>junk</b>' }), row(1, '2026-12-11', 'lab_opened', { lab: 'toString' })], new Map(), SPAN).people;
  assert.deepEqual(p.days.map(dayStory), ['Solved a Fix case.', 'Opened the app and used nothing.']);
});
await check('how it ended: gone, back today, or still coming', () => {
  const person = (...days: string[]): Person => ({ no: 4, firstDay: days[0], devices: ['phone'], days: days.map((day) => ({ day, did: [] })) });
  assert.equal(endWords(person('2026-12-10'), '2027-01-03'), 'Has not come back.');
  assert.equal(endWords(person('2027-01-03'), '2027-01-03'), null, 'the first day is not over');
  assert.equal(endWords(person('2026-12-10', '2026-12-12'), '2027-01-03'), 'Last here 22 days ago.');
  assert.equal(endWords(person('2026-12-10', '2027-01-02'), '2027-01-03'), null);
  assert.equal(personName(person('2026-12-10')), 'Person 4, phone');
  assert.equal(personName({ ...person('2026-12-10'), devices: [] }), 'Person 4');
  assert.equal(personName({ ...person('2026-12-10'), devices: ['phone', 'laptop'] }), 'Person 4, phone and laptop');
});
await check('a long list sends the newest people, in order, and counts everybody', () => {
  const rows = Array.from({ length: 260 }, (_, i) => row(260 - i, '2026-12-10', 'predict_complete'));
  const u = peopleAndFeatures(rows, new Map(), SPAN);
  assert.deepEqual([u.came, u.people.length, u.earlier, u.people[0].no, u.people.at(-1)!.no], [260, 200, 60, 61, 260]);
  assert.equal(u.features.find((f) => f.id === 'predict')!.people, 260);
});

console.log('\nThe weekly sums');
await check('days, weeks and months start where they should', () => {
  const s = spans('2026-12-24');
  assert.deepEqual(s.today, { from: '2026-12-24', to: '2026-12-25' });
  assert.deepEqual(s.week, { from: '2026-12-21', to: '2026-12-25' });
  assert.deepEqual(s.month, { from: '2026-12-01', to: '2026-12-25' });
  assert.deepEqual(lastTwoWeeks('2027-01-04'), { last: { from: '2026-12-28', to: '2027-01-04' }, before: { from: '2026-12-21', to: '2026-12-28' } });
  assert.deepEqual(lastTwoWeeks('2027-01-06').last, lastTwoWeeks('2027-01-04').last);
});
const now = { ...NO_TOTALS, people: 12, cameBack: 5, signUps: 1, notReally: 2 };
const before = { ...NO_TOTALS, people: 9, cameBack: 5, signUps: 3 };
await check('each number against the week before, in words', () => {
  assert.equal(changeWords(3, 1), '2 more');
  const rows = weekRows(now, before);
  assert.equal(rows.length, Object.keys(NO_TOTALS).length);
  assert.deepEqual(rows.slice(0, 3).map((r) => r.change), ['3 more', 'same', '2 fewer']);
});
await check('the headline reads like a person wrote it', () => {
  assert.equal(peopleSentence({ people: 0, cameBack: 0 }, 'this week'), 'Nobody has come this week yet.');
  assert.equal(peopleSentence({ people: 1, cameBack: 0 }, 'this week'), '1 person came this week. Nobody had been here before.');
  assert.equal(peopleSentence({ people: 31, cameBack: 12 }, 'this week'), '31 people came this week. 12 had been here before.');
  assert.equal(peopleSentence({ people: 2, cameBack: 2 }, 'this week'), '2 people came this week. All of them had been here before.');
});
const item = (more: Partial<FeedbackItem> = {}): FeedbackItem => ({ id: randomUUID(), kind: 'moment', at: '2026-12-23T10:00:00.000Z', where: 'Pump', after: 'fix', answer: 'no', rating: null, message: null, contact: null, device: 'phone', mine: false, ...more });
await check('the email is short, escapes what people wrote, and never repeats a contact', () => {
  const nasty = '<img src=x onerror=alert(1)> & "quotes"';
  const mail = ownerWeekEmail({
    to: 'ama@example.com',
    week: lastTwoWeeks('2026-12-28').last,
    now,
    before,
    feedback: [item({ message: nasty, contact: '+233 20 000 0000' }), ...Array.from({ length: 9 }, () => item({ message: 'y'.repeat(900) }))],
    openUrl: 'https://example.com/owner',
  });
  assert.equal(mail.subject, 'ProcessX last week: 12 people, 5 came back');
  assert.ok(!mail.html.includes('<img') && mail.html.includes('&lt;img'));
  assert.ok(!mail.html.includes('+233') && !mail.text.includes('+233') && mail.text.includes('wants a reply'));
  assert.equal(mail.text.split('\n').filter((l) => l.startsWith('· ')).length, 5);
  assert.ok(mail.text.length < 2_200, `${mail.text.length} characters`);
  assert.ok(mail.text.includes('21 Dec to 27 Dec'));
  assert.equal(feedbackTitle(item()), 'Not really · Pump, after a Fix case');
});

await check('the database change only adds', () => {
  const file = 'db/migrations/0007_feedback.sql';
  assert.ok(existsSync(file));
  const sql = readFileSync(file, 'utf8').replace(/--.*$/gm, '');
  for (const s of sql.split(';').map((x) => x.trim()).filter(Boolean)) assert.match(s, /^create (table|index) if not exists /i);
});

const TEST_DB = (process.env.TEST_DATABASE_URL ?? '').trim();
if (!TEST_DB) {
  console.log('\nSkipping the database suite: set TEST_DATABASE_URL to a throwaway Postgres.');
  console.log(`\n${passed} feedback checks passed.`);
  process.exit(0);
}
assert.ok(/@(127\.0\.0\.1|localhost)[:/]/.test(TEST_DB), 'the test database must be on this machine: it is wiped');

const ORIGIN = 'http://localhost:3001';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'FEEDBACK_SHEET_URL', 'OWNER_EMAILS', 'BETTER_AUTH_URL', 'RESEND_API_KEY', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'EMAIL_DEV_LOG']) delete process.env[k];
process.env.BETTER_AUTH_SECRET = 'feedback-checks-only-0123456789abcdef';
const feedbackRoute = await import('../src/app/api/feedback/route');
const eventsRoute = await import('../src/app/api/events/route');
const ownerRoute = await import('../src/app/api/owner/route');
const { closePool, getPool } = await import('../src/lib/server/db');
const { getAuth, resetAuthForTests } = await import('../src/lib/server/auth');
const { resetRateLimits } = await import('../src/lib/server/rateLimit');
const mailer = await import('../src/lib/server/mailer');
const { sendOwnerReport } = await import('../src/lib/server/ownerReport');
const { ownerData } = await import('../src/lib/server/ownerStats');

const post = (route: { POST: (r: Request) => Promise<Response> }, body: unknown, headers: Record<string, string> = {}) =>
  route.POST(new Request(`${ORIGIN}/api/x`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers }, body: JSON.stringify(body) }));

// Quiet the log lines the failing-sheet checks cause on purpose.
const realError = console.error;
const quietly = async <T>(fn: () => Promise<T>): Promise<T> => {
  console.error = () => undefined;
  try {
    return await fn();
  } finally {
    console.error = realError;
  }
};
const realFetch = globalThis.fetch;
let sheet: { ok: boolean; rows: Array<Record<string, unknown>> } = { ok: true, rows: [] };
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  assert.equal(String(url), 'https://sheet.example/exec', 'nothing else may be called');
  sheet.rows.push(JSON.parse(String(init?.body)));
  return new Response(JSON.stringify({ ok: sheet.ok }));
}) as typeof fetch;

console.log('\nWithout a database');
await check('with no database and no sheet it says so; with the sheet alone the message still gets through', async () => {
  assert.equal((await post(feedbackRoute, form())).status, 503);
  process.env.FEEDBACK_SHEET_URL = 'https://sheet.example/exec';
  assert.equal((await post(feedbackRoute, form({ message: '=SUM(A1)' }))).status, 200);
  assert.equal(sheet.rows[0].confused, "'=SUM(A1)", 'never a formula');
  assert.equal(sheet.rows[0].rating, '', 'no rating given, none sent');
  sheet.ok = false;
  assert.equal((await quietly(() => post(feedbackRoute, form()))).status, 502);
});
await check('with no database nobody is an owner', async () => {
  process.env.OWNER_EMAILS = 'ama@example.com';
  await assert.rejects(ownerRoute.GET(new Request(`${ORIGIN}/api/owner`)), (e: { digest?: string }) => /404/.test(e.digest ?? ''));
  delete process.env.OWNER_EMAILS;
});

await closePool();
process.env.DATABASE_URL = TEST_DB;
resetAuthForTests();
const pg = await import('pg');
const admin = new pg.default.Client({ connectionString: TEST_DB });
await admin.connect();
await admin.query('drop schema public cascade; create schema public;');
const migrate = () => execFileSync('node', ['scripts/db-migrate.mjs'], { env: { ...process.env }, stdio: 'pipe' });
migrate();
const db = getPool()!;

console.log('\nSaving');
await check('a sheet that is down never loses a message', async () => {
  sheet = { ok: false, rows: [] };
  const f = form({ rating: 4, contact: 'kofi@example.com' });
  assert.equal((await quietly(() => post(feedbackRoute, f))).status, 200);
  await new Promise((r) => setTimeout(r, 20));
  const { rows } = await admin.query('select * from px_feedback where id = $1', [f.id]);
  assert.equal(rows[0].message, 'The probe is confusing');
  assert.equal(rows[0].lab, 'pump');
  assert.equal(rows[0].rating, 4);
  assert.equal(sheet.rows.length, 1);
  assert.equal((await post(feedbackRoute, f)).status, 200, 'a second press of Send is fine');
  assert.equal((await admin.query('select count(*)::int as n from px_feedback')).rows[0].n, 1);
  assert.equal(sheet.rows.length, 1, 'and is not sent to the sheet twice');
});
await check('an answer is kept at once; a line can be added to it, once, by the same visitor', async () => {
  sheet = { ok: true, rows: [] };
  const m = moment();
  assert.equal((await post(feedbackRoute, m)).status, 200);
  assert.equal((await post(feedbackRoute, { ...m, vid: randomUUID(), message: 'not mine' })).status, 200);
  assert.equal((await post(feedbackRoute, { ...m, answer: 'yes', message: 'what is NPSH?' })).status, 200);
  assert.equal((await post(feedbackRoute, { ...m, message: 'changed' })).status, 200);
  const { rows } = await admin.query('select * from px_feedback where id = $1', [m.id]);
  assert.equal(rows[0].message, 'what is NPSH?');
  assert.equal(rows[0].answer, 'no', 'the answer itself never changes');
  assert.equal(sheet.rows.length, 0, 'answers are for our own page');
  await admin.query('delete from px_feedback where id = $1', [m.id]);
});
await check('bots, other sites, junk and floods are turned away', async () => {
  const count = async () => (await admin.query('select count(*)::int as n from px_feedback')).rows[0].n as number;
  const start = await count();
  assert.equal((await post(feedbackRoute, form({ website: 'spam.example' }))).status, 200);
  assert.equal((await post(feedbackRoute, form(), { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(feedbackRoute, { hello: 1 })).status, 400);
  assert.equal((await post(feedbackRoute, form({ message: 'x'.repeat(20_000) }))).status, 413);
  assert.equal(await count(), start);
  resetRateLimits();
  const flood = randomUUID();
  let last = 0;
  for (let i = 0; i < 11; i += 1) last = (await post(feedbackRoute, form({ vid: flood }))).status;
  assert.equal(last, 429);
  await admin.query('delete from px_feedback');
  resetRateLimits();
});

console.log('\nWho gets in');
const outbox: Array<{ to: string; subject: string; text: string }> = [];
mailer.captureEmailsForTests(outbox as never);
process.env.GMAIL_USER = 'sender@example.com';
process.env.GMAIL_APP_PASSWORD = 'test-app-password';
/** Signs in with an emailed link, as a person does, and gives back the cookies. */
async function signIn(email: string): Promise<string> {
  const auth = getAuth()!;
  const at = outbox.length;
  const asked = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/magic-link`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ email, callbackURL: '/me' }) }),
  );
  assert.equal(asked.status, 200);
  const link = /https?:\/\/\S+\/api\/auth\/magic-link\/verify\?\S+/.exec(outbox[at].text)![0];
  const back = await auth.handler(new Request(link));
  outbox.length = at;
  return back.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}
const ownerGet = (cookie: string, q = '') => ownerRoute.GET(new Request(`${ORIGIN}/api/owner${q}`, { headers: { cookie } }));
const is404 = (p: Promise<Response>) => assert.rejects(p, (e: { digest?: string }) => /404/.test(e.digest ?? ''));
const ama = await signIn('ama@example.com');
const kofi = await signIn('kofi@example.com');
const idOf = async (email: string) => (await admin.query('select id from "user" where email = $1', [email])).rows[0].id as string;
await check('the owner gets in; a student, a guest and a forged cookie get a 404', async () => {
  process.env.OWNER_EMAILS = 'AMA@Example.com';
  const res = await ownerGet(ama);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.ok(!(await res.text()).includes('ama@example.com'), 'the owner address is not sent back');
  await is404(ownerGet(kofi));
  await is404(ownerGet(''));
  await is404(ownerGet('px.session_token=made-up.signature'));
});
await check('taking the address out, or losing the verified mark, closes the door at once', async () => {
  process.env.OWNER_EMAILS = 'kofi2@example.com';
  await is404(ownerGet(ama));
  delete process.env.OWNER_EMAILS;
  await is404(ownerGet(ama));
  process.env.OWNER_EMAILS = 'ama@example.com';
  await admin.query('update "user" set "emailVerified" = false where email = $1', ['ama@example.com']);
  await is404(ownerGet(ama));
  await admin.query('update "user" set "emailVerified" = true where email = $1', ['ama@example.com']);
  assert.equal((await ownerGet(ama)).status, 200);
});

console.log('\nThe numbers');
const MONDAY = Date.parse('2026-12-21T07:00:00Z');
const [v1, v2, v3, mine] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const amaId = await idOf('ama@example.com');
const kofiId = await idOf('kofi@example.com');
const ev = (v: string, name: string, at: string, props: object | null = null, user: string | null = null) =>
  admin.query('insert into px_event (vid, user_id, name, props, at) values ($1, $2, $3, $4, $5)', [v, user, name, props ? JSON.stringify(props) : null, `${at}T10:00:00Z`]);
await admin.query('update "user" set "createdAt" = $1', ['2026-12-15T10:00:00Z']);
await ev(v1, 'first_open', '2026-12-08');
await ev(v1, 'return_visit', '2026-12-16');
await ev(v1, 'lab_opened', '2026-12-16', { lab: 'pump' });
await ev(v1, 'lab_opened', '2026-12-16', { lab: 'pump' });
await ev(v1, 'walkthrough_start', '2026-12-16', { plant: 'pump' });
await ev(v1, 'walkthrough_complete', '2026-12-16', { plant: 'pump' });
await ev(v2, 'first_open', '2026-12-20', null, kofiId);
await ev(v2, 'walkthrough_start', '2026-12-20', { plant: 'pg' }, kofiId);
await ev(v2, 'ask_gibbs', '2026-12-20', { during: 'walkthrough' }, kofiId);
await ev(v2, 'fix_solved', '2026-12-20', { lab: 'pump', case: 'c1' }, kofiId);
await ev(v3, 'first_open', '2026-12-21');
await ev(v3, 'lab_opened', '2026-12-21', { lab: '<b>junk</b>' });
await ev(mine, 'first_open', '2026-12-14');
await ev(mine, 'lab_opened', '2026-12-16', { lab: 'pump' }, amaId);
await ev(mine, 'prove_answered', '2026-12-17', { lab: 'pump', item: 'a' });
const answer = (id: string, v: string, user: string | null, a: string, at: string, message: string | null = null) =>
  admin.query(`insert into px_feedback (id, kind, vid, user_id, lab, after, answer, message, at) values ($1, 'moment', $2, $3, 'pump', 'story', $4, $5, $6)`, [id, v, user, a, message, `${at}T10:00:00Z`]);
await answer(randomUUID(), v1, null, 'yes', '2026-12-16');
await answer(randomUUID(), v2, kofiId, 'no', '2026-12-20', 'too fast');
await answer(randomUUID(), mine, amaId, 'no', '2026-12-20', 'my own test');
const OWNERS = ['ama@example.com'];
await check('people, who came back and sign-ups, with the owner left out on their own device too', async () => {
  const d = await ownerData(db, OWNERS, { today: '2026-12-20', range: 'week', onlyNotReally: false });
  assert.deepEqual([d.totals.today.people, d.totals.today.cameBack], [1, 0]);
  assert.deepEqual([d.totals.week.people, d.totals.week.cameBack, d.totals.week.signUps], [2, 1, 1]);
  assert.deepEqual([d.totals.month.people, d.totals.month.cameBack], [2, 1]);
  assert.equal(d.totals.week.proveAnswered, 0, 'signed out, but on the owner device');
  assert.deepEqual([d.totals.week.madeSense, d.totals.week.notReally], [1, 1]);
  assert.equal(d.days.length, 28);
  assert.deepEqual(d.days.filter((x) => x.people > 0), [{ day: '2026-12-08', people: 1 }, { day: '2026-12-16', people: 1 }, { day: '2026-12-20', people: 1 }]);
});
await check('each lab: opened by people, stories, and what was done there', async () => {
  const d = await ownerData(db, OWNERS, { today: '2026-12-21', range: 'all', onlyNotReally: false });
  const lab = (id: string) => d.labs.find((l) => l.lab === id)!;
  assert.deepEqual(d.labs.map((l) => l.lab), LAB_IDS, 'junk labs never show');
  assert.deepEqual([lab('pump').opened, lab('pump').started, lab('pump').finished, lab('pump').fix], [1, 1, 1, 1]);
  assert.deepEqual([lab('plant').started, lab('plant').finished, lab('plant').gibbs], [1, 0, 1]);
  const week = await ownerData(db, OWNERS, { today: '2026-12-21', range: 'week', onlyNotReally: false });
  assert.equal(week.labs.find((l) => l.lab === 'pump')!.opened, 0, 'a new week starts empty');
});
await check('one account on two devices is one person; a shared computer is not', async () => {
  const [phone, laptop, shared] = [randomUUID(), randomUUID(), randomUUID()];
  for (const n of ['efua', 'yaw']) await signIn(`${n}@example.com`);
  const [efua, yaw] = [await idOf('efua@example.com'), await idOf('yaw@example.com')];
  await ev(phone, 'first_open', '2026-11-02', { path: '/', device: 'phone' });
  await ev(phone, 'predict_complete', '2026-11-03', { day: '2026-11-03', score: 60 }, efua);
  await ev(laptop, 'return_visit', '2026-11-04', { path: '/', device: 'laptop' }, efua);
  await ev(laptop, 'part_opened', '2026-11-04', { lab: 'pump', part: 'impeller' });
  await ev(shared, 'predict_complete', '2026-11-04', { day: '2026-11-04', score: 10 }, efua);
  await ev(shared, 'predict_complete', '2026-11-04', { day: '2026-11-04', score: 90 }, yaw);
  await ev(shared, 'lab_opened', '2026-11-05', { lab: 'pump' });
  const d = await ownerData(db, OWNERS, { today: '2026-11-05', range: 'week', onlyNotReally: false });
  assert.equal(d.totals.week.people, 3, 'Efua, Yaw, and whoever was signed out at the shared computer');
  assert.deepEqual(d.use.people.map(personName), ['Person 1, phone and laptop', 'Person 2', 'Person 3']);
  assert.deepEqual(d.use.people[0].days.map((x) => x.day), ['2026-11-02', '2026-11-03', '2026-11-04']);
  assert.deepEqual([d.use.features.find((f) => f.id === 'predict')!.people, d.use.features.find((f) => f.id === 'predict')!.again], [2, 1]);
  const sent = JSON.stringify(d.use);
  for (const secret of [phone, laptop, shared, efua, yaw, 'efua@', 'yaw@']) assert.ok(!sent.includes(secret), 'nobody can be looked up from the page');
  await admin.query('delete from px_event where vid = any($1)', [[phone, laptop, shared]]);
});
await check('the picture: the last 28 days, the owner left out, first days and numbers that stay', async () => {
  const d = await ownerData(db, OWNERS, { today: '2026-12-21', range: 'week', onlyNotReally: false });
  assert.deepEqual([d.use.from, d.use.today, d.use.came], ['2026-11-24', '2026-12-21', 3]);
  assert.deepEqual(d.use.people.map((p) => [p.no, p.firstDay, p.days.length]), [[1, '2026-12-08', 2], [2, '2026-12-20', 1], [3, '2026-12-21', 1]]);
  assert.equal(dayStory(d.use.people[0].days[1]), 'Finished the story of the pump.');
  assert.equal(dayStory(d.use.people[1].days[0]), 'Started the story of the plant and did not finish it, solved a Fix case on the pump, asked Gibbs a question about the plant.');
  const later = await ownerData(db, OWNERS, { today: '2027-01-08', range: 'week', onlyNotReally: false });
  assert.deepEqual(later.use.people.map((p) => p.no), [1, 2, 3], 'a number belongs to a person, not to a place in the list');
  assert.equal(later.use.people[0].firstDay, '2026-12-08', 'the first day is known even when it is before the picture');
});
await check('where people stop in a story, and a made-up step cannot break the page', async () => {
  const [a, b, c, done] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  for (const [v, steps] of [[a, [1, 2, 3]], [b, [1, 2, 3]], [c, [1]], [done, [1, 2, 3, 4, 5]]] as const) {
    await ev(v, 'walkthrough_start', '2026-10-06', { plant: 'boiler' });
    for (const step of steps) await ev(v, 'story_step', '2026-10-06', { lab: 'boiler', step, of: 5 });
  }
  await ev(done, 'walkthrough_complete', '2026-10-06', { plant: 'boiler' });
  await ev(c, 'story_step', '2026-10-06', { lab: 'decanter', step: 'three', of: 1e300 });
  await ev(c, 'story_step', '2026-10-06', { lab: 'decanter', step: -4, of: true });
  const d = await ownerData(db, OWNERS, { today: '2026-10-06', range: 'week', onlyNotReally: false });
  assert.deepEqual(d.labs.find((l) => l.lab === 'boiler')!.stop, { step: 3, of: 5, people: 2 });
  assert.equal(d.labs.find((l) => l.lab === 'pump')!.stop, null);
  assert.ok(dayStory(d.use.people.find((p) => p.days[0].did.some((x) => x.lab === 'decanter'))!.days[0]).length > 0);
  await admin.query('delete from px_event where vid = any($1)', [[a, b, c, done]]);
});
await check('feedback is newest first, "not really" can be picked out, and the owner sees their own test marked', async () => {
  const body = (await (await ownerGet(ama, '?range=all')).json()) as { feedback: FeedbackItem[]; range: string };
  assert.equal(body.range, 'all');
  assert.equal(body.feedback.length, 3);
  assert.equal(body.feedback.at(-1)!.answer, 'yes');
  const only = (await (await ownerGet(ama, '?only=no&range=nonsense')).json()) as { feedback: FeedbackItem[]; range: string };
  assert.equal(only.range, 'week');
  assert.deepEqual(only.feedback.map((f) => f.mine).sort(), [false, true]);
  assert.ok(only.feedback.every((f) => f.answer === 'no'));
});
await check('a visit and an answer sent through the real routes are counted', async () => {
  const v = randomUUID();
  assert.equal((await post(eventsRoute, { vid: v, name: 'lab_opened', props: { lab: 'boiler' } })).status, 204);
  assert.equal((await post(feedbackRoute, moment({ vid: v, lab: 'boiler', answer: 'yes' }), { cookie: kofi })).status, 200);
  const today = new Date().toISOString().slice(0, 10);
  const d = await ownerData(db, OWNERS, { today, range: 'week', onlyNotReally: false });
  assert.equal(d.labs.find((l) => l.lab === 'boiler')!.opened, 1);
  assert.equal(d.totals.today.madeSense, 1);
  const saved = await admin.query('select user_id from px_feedback where vid = $1', [v]);
  assert.equal(saved.rows[0].user_id, kofiId);
  await admin.query('delete from px_feedback where vid = $1', [v]);
});

console.log('\nThe weekly email');
await check('nobody set means nothing is sent and nothing is claimed', async () => {
  delete process.env.OWNER_EMAILS;
  assert.equal((await sendOwnerReport(db, MONDAY)).reason, 'no owner is set');
  assert.equal(outbox.length, 0);
  assert.equal((await admin.query('select count(*)::int as n from px_owner_report')).rows[0].n, 0);
});
await check('last week against the one before, once to each owner, however often the job runs', async () => {
  process.env.OWNER_EMAILS = 'ama@example.com, yaw@example.com';
  assert.equal((await sendOwnerReport(db, Date.parse('2026-12-24T07:00:00Z'))).reason, 'not a report day');
  const [a, b] = await Promise.all([sendOwnerReport(db, MONDAY), sendOwnerReport(db, MONDAY)]);
  assert.equal(a.sent + b.sent, 2);
  assert.equal((await sendOwnerReport(db, MONDAY + 3_600_000)).sent, 0);
  assert.equal((await sendOwnerReport(db, MONDAY + 86_400_000)).sent, 0);
  assert.deepEqual(outbox.map((m) => m.to).sort(), ['ama@example.com', 'yaw@example.com']);
  const mail = outbox[0];
  assert.equal(mail.subject, 'ProcessX last week: 2 people, 1 came back');
  assert.ok(mail.text.includes('People: 2 (1 more, was 1)'), mail.text);
  assert.ok(mail.text.includes('too fast') && !mail.text.includes('my own test'));
  assert.ok(mail.text.includes(`${ORIGIN}/owner`));
  const { rows } = await admin.query('select owner_hash from px_owner_report');
  assert.ok(rows.every((r) => /^[0-9a-f]{64}$/.test(r.owner_hash)), 'no address is stored');
});
await check('a send that failed is tried again the next day, and only for whom it failed', async () => {
  process.env.OWNER_EMAILS = 'ama@example.com';
  outbox.length = 0;
  const nextWeek = MONDAY + 7 * 86_400_000;
  mailer.captureEmailsForTests({ push: () => { throw new Error('smtp down for ama@example.com'); } } as never);
  assert.deepEqual(await quietly(() => sendOwnerReport(db, nextWeek)), { sent: 0, failed: 1 });
  mailer.captureEmailsForTests(outbox as never);
  assert.equal((await sendOwnerReport(db, nextWeek + 86_400_000)).sent, 1);
  assert.equal((await sendOwnerReport(db, nextWeek + 2 * 86_400_000)).sent, 0);
});
await check('running the migrations again changes nothing', async () => {
  const n = async () => (await admin.query('select count(*)::int as n from px_feedback')).rows[0].n;
  const was = await n();
  migrate();
  assert.equal(await n(), was);
});

globalThis.fetch = realFetch;
await admin.end();
await closePool();
console.log(`\n${passed} feedback checks passed.`);
