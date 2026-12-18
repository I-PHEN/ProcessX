/**
 * The weekly loop: UTC weeks, the student's goal, the forgiving streak, the Monday report and its
 * email, the share card and the notification rules; with a test database, the stored days, the
 * summary, the Monday job, unsubscribing and the daily notifications.
 *
 *   bun scripts/validate-week.ts
 *   TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable bun scripts/validate-week.ts
 *
 * The test database is wiped. Never point it at a real one.
 */
import assert from 'node:assert/strict';
import type { Band } from '../src/lib/predict/types';
import { buildLivingSave, localDayKey, upsetsForDay } from '../src/lib/plant/living';
import { BASELINE_PLANT_INPUT } from '../src/lib/plant/schema';
import { createTankSim } from '../src/lib/plant/tanks';
import { alarmMessage, allowedPushEndpoint, pickNotification, streakAtRisk, streakMessage } from '../src/lib/week/notify';
import { newAlarmSince } from '../src/lib/week/plantAlarm';
import { cardParamsOf, cardQuery, parseCardParams, shareWeekText } from '../src/lib/week/card';
import { weekReportEmail } from '../src/lib/week/email';
import { buildWeekReport, reportLines } from '../src/lib/week/report';
import { unsubscribeToken, unsubscribeUrls, verifyUnsubscribe } from '../src/lib/week/unsubscribe';
import {
  addDays,
  computeStreak,
  dayKeyOf,
  dayOfWeek,
  isDayKey,
  shouldAskGoal,
  tallyWeeks,
  weekLabel,
  weekLine,
  weekOf,
  type WeekTally,
} from '../src/lib/week/rules';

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

console.log('Weeks, goals and the streak');
await check('weeks run Monday to Sunday, UTC', () => {
  assert.equal(weekOf('2026-12-14'), '2026-12-14');
  assert.equal(weekOf('2026-12-17'), '2026-12-14');
  assert.equal(weekOf('2026-12-20'), '2026-12-14');
  assert.equal(weekOf('2026-12-21'), '2026-12-21');
  assert.equal(weekOf('2027-01-01'), '2026-12-28');
  assert.equal(dayOfWeek('2026-12-14'), 0);
  assert.equal(dayOfWeek('2026-12-19'), 5);
  assert.equal(dayOfWeek('2026-12-20'), 6);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(dayKeyOf(Date.parse('2026-12-20T23:59:59Z')), '2026-12-20');
  assert.equal(weekLabel('2026-12-07'), '7 Dec');
  assert.ok(isDayKey('2026-12-17'));
  assert.ok(!isDayKey('2026-02-30'));
  assert.ok(!isDayKey('17-12-2026'));
});
await check('played days tally per week, each day once, with the goal stored for that week', () => {
  const t = tallyWeeks(
    ['2026-12-08', '2026-12-08', '2026-12-10', '2026-12-15', '2026-12-01'],
    { '2026-12-07': 1, '2026-12-14': 7 },
    3,
  );
  assert.deepEqual(t, [
    { week: '2026-11-30', days: 1, goal: 3 },
    { week: '2026-12-07', days: 2, goal: 1 },
    { week: '2026-12-14', days: 1, goal: 3 },
  ]);
});

const CURRENT = '2026-12-14';
/** Past weeks, newest first: M met (3 of 3), m played but missed (1 of 3), - not played at all. */
function past(pattern: string): WeekTally[] {
  return [...pattern].flatMap((c, i) =>
    c === '-' ? [] : [{ week: addDays(CURRENT, -7 * (i + 1)), days: c === 'M' ? 3 : 1, goal: 3 as const }],
  );
}

await check('the streak counts weeks that met their goal; this week counts once met and never breaks it', () => {
  assert.equal(computeStreak([], CURRENT).weeks, 0);
  assert.deepEqual(computeStreak(past('MMM'), CURRENT), {
    weeks: 3,
    throughLastWeek: 3,
    savedWeeks: [],
    lastWeekSaved: false,
    thisWeekMet: false,
  });
  const now = computeStreak([...past('MMM'), { week: CURRENT, days: 3, goal: 3 }], CURRENT);
  assert.equal(now.weeks, 4);
  assert.equal(now.throughLastWeek, 3);
  assert.ok(now.thisWeekMet);
  assert.equal(computeStreak([...past('MMM'), { week: CURRENT, days: 1, goal: 3 }], CURRENT).weeks, 3);
  // Each week is judged against its own goal.
  const mixed = computeStreak(
    [
      { week: '2026-12-07', days: 1, goal: 1 },
      { week: '2026-11-30', days: 2, goal: 3 },
      { week: '2026-11-23', days: 2, goal: 3 },
    ],
    CURRENT,
  );
  assert.equal(mixed.weeks, 1);
});
await check('one missed week in four is covered ("streak saved")', () => {
  const saved = computeStreak(past('mMM'), CURRENT);
  assert.equal(saved.weeks, 2);
  assert.ok(saved.lastWeekSaved);
  assert.deepEqual(saved.savedWeeks, ['2026-12-07']);
  const none = computeStreak(past('-MM'), CURRENT); // a week not played at all is a miss too
  assert.equal(none.weeks, 2);
  assert.ok(none.lastWeekSaved);
  const twice = computeStreak(past('mMMMmM'), CURRENT); // misses four weeks apart: both covered
  assert.equal(twice.weeks, 4);
  assert.deepEqual(twice.savedWeeks, ['2026-12-07', '2026-11-09']);
});
await check('two misses close together end the streak; a save needs a met week behind it', () => {
  const two = computeStreak(past('mmMM'), CURRENT);
  assert.equal(two.weeks, 0);
  assert.deepEqual(two.savedWeeks, []);
  assert.equal(two.lastWeekSaved, false);
  const close = computeStreak(past('mMMmM'), CURRENT); // misses three weeks apart
  assert.equal(close.weeks, 2);
  assert.deepEqual(close.savedWeeks, ['2026-12-07']);
  const lone = computeStreak(past('Mm'), CURRENT); // the oldest week was a miss: nothing to save
  assert.equal(lone.weeks, 1);
  assert.deepEqual(lone.savedWeeks, []);
});
await check('the goal question comes once, after the second day played', () => {
  assert.equal(shouldAskGoal({ goalAsked: false, playedDays: 1 }), false);
  assert.equal(shouldAskGoal({ goalAsked: false, playedDays: 2 }), true);
  assert.equal(shouldAskGoal({ goalAsked: true, playedDays: 9 }), false);
});
await check('the week line on Home', () => {
  assert.deepEqual(weekLine(2, 3, 0), { filled: 2, total: 3, label: '2 of 3 days this week', streak: null });
  assert.deepEqual(weekLine(0, 1, 4), { filled: 0, total: 1, label: '0 of 1 day this week', streak: '4-week streak' });
  assert.deepEqual(weekLine(4, 3, 1), { filled: 3, total: 3, label: 'Goal met · 4 days this week', streak: '1-week streak' });
});

console.log('\nThe Monday report');
const rows = (day: string, bands: Band[]) => bands.map((band) => ({ day, band }));
// Weeks: 7 Dec heat transfer, 30 Nov fluid flow, 23 Nov separations, 9 Nov heat transfer (too old).
const RESULTS = [
  ...rows('2026-12-08', ['green', 'green', 'yellow']),
  ...rows('2026-12-10', ['green', 'red', 'green']),
  ...rows('2026-12-01', ['green', 'red', 'red']),
  ...rows('2026-11-24', ['yellow', 'yellow', 'yellow']),
  ...rows('2026-11-10', ['red', 'red', 'red']),
];
const STREAK = { weeks: 4, throughLastWeek: 4, savedWeeks: [], lastWeekSaved: false, thisWeekMet: false };
const REPORT = buildWeekReport({ week: '2026-12-07', goal: 3, days: 3, streak: STREAK, results: RESULTS });

await check("days against the goal, accuracy and its change, this week's topic", () => {
  assert.equal(REPORT.goalMet, true);
  assert.equal(REPORT.streakWeeks, 4);
  assert.equal(REPORT.accuracy, 75);
  assert.equal(REPORT.accuracyChange, 42);
  assert.equal(REPORT.thisWeekTopic, 'reactors');
  const quiet = buildWeekReport({
    week: '2026-12-07',
    goal: 5,
    days: 1,
    streak: { ...STREAK, weeks: 2, throughLastWeek: 2, lastWeekSaved: true, savedWeeks: ['2026-12-07'] },
    results: [],
  });
  assert.equal(quiet.goalMet, false);
  assert.equal(quiet.streakSaved, true);
  assert.equal(quiet.accuracy, null);
  assert.equal(quiet.accuracyChange, null);
});
await check('best and hardest topic over the last four weeks, only when they differ', () => {
  assert.equal(REPORT.bestTopic, 'heat-transfer');
  assert.equal(REPORT.worstTopic, 'fluid-flow');
  const one = buildWeekReport({ week: '2026-12-07', goal: 3, days: 3, streak: STREAK, results: rows('2026-12-08', ['green', 'red', 'green']) });
  assert.equal(one.bestTopic, null);
  assert.equal(one.worstTopic, null);
  const level = buildWeekReport({
    week: '2026-12-07',
    goal: 3,
    days: 3,
    streak: STREAK,
    results: [...rows('2026-12-08', ['green']), ...rows('2026-12-01', ['green'])],
  });
  assert.equal(level.bestTopic, null);
});
await check('the report in words', () => {
  const r = reportLines(REPORT);
  assert.equal(r.heading, 'Your week of 7 Dec');
  assert.equal(r.title, 'Goal met · 3 of 3 days');
  assert.deepEqual(r.lines, [
    '4-week streak',
    'Accuracy 75%, up 42 points',
    'Best on Heat transfer; hardest was Fluid flow',
    'This week: Reactors',
  ]);
  const q = reportLines({
    ...REPORT,
    days: 1,
    goalMet: false,
    streakWeeks: 2,
    streakSaved: true,
    accuracy: null,
    accuracyChange: null,
    bestTopic: null,
    worstTopic: null,
  });
  assert.equal(q.title, '1 of 3 days');
  assert.deepEqual(q.lines, [
    '2-week streak · streak saved: one missed week in four is covered',
    'No predictions last week',
    'This week: Reactors',
  ]);
});
await check('the email escapes every name and value, and carries the one-click unsubscribe headers', () => {
  const mail = weekReportEmail({
    to: 'ama@example.com',
    firstName: '<b>Ama & "Kofi"</b>',
    report: REPORT,
    openUrl: 'https://processx.example/predict?from=report',
    unsubscribeUrl: 'https://processx.example/unsubscribe?u=1&t=x',
    oneClickUrl: 'https://processx.example/api/week/unsubscribe?u=1&t=x',
  });
  assert.equal(mail.to, 'ama@example.com');
  assert.equal(mail.subject, 'Your ProcessX week: Goal met · 3 of 3 days');
  assert.ok(mail.html.includes('&lt;b&gt;Ama &amp; &quot;Kofi&quot;&lt;/b&gt;'));
  assert.ok(!mail.html.includes('<b>Ama'));
  assert.ok(mail.html.includes('https://processx.example/unsubscribe?u=1&amp;t=x'));
  assert.ok(mail.html.includes('Open today&#39;s prediction'));
  assert.ok(mail.text.includes('Accuracy 75%, up 42 points'));
  assert.ok(mail.text.includes('https://processx.example/unsubscribe?u=1&t=x'));
  assert.deepEqual(mail.headers, {
    'List-Unsubscribe': '<https://processx.example/api/week/unsubscribe?u=1&t=x>',
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  });
});
await check('unsubscribe links are signed: another user or a changed token is refused', () => {
  const secret = 'x'.repeat(40);
  const t = unsubscribeToken('user-1', secret);
  assert.ok(verifyUnsubscribe('user-1', t, secret));
  assert.ok(!verifyUnsubscribe('user-2', t, secret));
  assert.ok(!verifyUnsubscribe('user-1', t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A'), secret));
  assert.ok(!verifyUnsubscribe('user-1', t, 'y'.repeat(40)));
  assert.ok(!verifyUnsubscribe('user-1', '', secret));
  assert.ok(!verifyUnsubscribe('user-1', t, 'short'));
  const links = unsubscribeUrls('https://processx.example', 'user-1', secret);
  assert.equal(links.page, `https://processx.example/unsubscribe?u=user-1&t=${t}`);
  assert.equal(links.oneClick, `https://processx.example/api/week/unsubscribe?u=user-1&t=${t}`);
});
await check('the share card: its numbers round-trip, odd ones are refused, the text gives no answers away', () => {
  const p = cardParamsOf(REPORT);
  assert.deepEqual(p, { week: '2026-12-07', days: 3, goal: 3, streak: 4, accuracy: 75 });
  assert.equal(cardQuery(p), 'w=2026-12-07&d=3&g=3&s=4&a=75');
  assert.deepEqual(parseCardParams(new URLSearchParams(cardQuery(p))), p);
  assert.deepEqual(parseCardParams(new URLSearchParams('w=2026-12-07&d=0&g=1&s=0')), {
    week: '2026-12-07',
    days: 0,
    goal: 1,
    streak: 0,
    accuracy: null,
  });
  for (const bad of [
    'w=2026-12-08&d=1&g=3&s=0',
    'w=2026-12-07&d=8&g=3&s=0',
    'w=2026-12-07&d=1&g=2&s=0',
    'w=2026-12-07&d=1&g=3&s=-1',
    'w=2026-12-07&d=1&g=3&s=0&a=101',
    'w=2026-12-07&d=1.5&g=3&s=0',
    'd=1&g=3&s=0',
  ]) {
    assert.equal(parseCardParams(new URLSearchParams(bad)), null, bad);
  }
  assert.equal(
    shareWeekText(p, 'https://processx.example/predict'),
    'My ProcessX week of 7 Dec: 3 of 3 days · 4-week streak · accuracy 75%\nhttps://processx.example/predict',
  );
});

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** The first night from 1 Dec 2026 with a storage switch of 12 minutes or more (it raises LAH-102). */
function longSwitch() {
  for (let d = 0; d < 60; d += 1) {
    const day = localDayKey(Date.UTC(2026, 11, 1) + d * DAY, 0);
    const sw = upsetsForDay(day, 0).find((u) => u.id === 'storage_switch' && u.endMs - u.startMs >= 12 * MIN);
    if (sw) return sw;
  }
  throw new Error('no long storage switch in 60 days');
}

/** A lined-out plant saved (the student left) at `atMs`, on a plant clock that starts then. */
function savedAt(atMs: number) {
  return buildLivingSave({
    nowMs: atMs,
    clock: { clockEpochMs: atMs, tzOffsetMin: 0, held: {} },
    input: BASELINE_PLANT_INPUT,
    cooler: { setPointC: 40, cwAvailable: true },
    sim: createTankSim(),
  });
}

console.log('\nNotifications');
const AT_RISK = { today: '2026-12-19', goal: 3 as const, daysThisWeek: 1, playedToday: false, streakWeeks: 2, sentThisWeek: false };
await check('streak at risk: on Saturday, with a streak to lose and the goal still in reach, once a week', () => {
  assert.equal(streakAtRisk(AT_RISK), true);
  assert.equal(streakAtRisk({ ...AT_RISK, today: '2026-12-18' }), false); // Friday
  assert.equal(streakAtRisk({ ...AT_RISK, streakWeeks: 0 }), false);
  assert.equal(streakAtRisk({ ...AT_RISK, daysThisWeek: 3 }), false); // already met
  assert.equal(streakAtRisk({ ...AT_RISK, goal: 5, daysThisWeek: 2 }), false); // 3 needed, 2 days left
  assert.equal(streakAtRisk({ ...AT_RISK, daysThisWeek: 2, playedToday: true }), true); // 1 needed, Sunday left
  assert.equal(streakAtRisk({ ...AT_RISK, daysThisWeek: 1, playedToday: true }), false); // 2 needed, Sunday left
  assert.equal(streakAtRisk({ ...AT_RISK, sentThisWeek: true }), false);
});
await check('one notification a day at most; the streak goes first; each kind has its own switch', () => {
  const base = { today: '2026-12-19', lastSentDay: '2026-12-18', prefs: { streak: true, alarm: true }, streakRisk: true, newAlarm: true };
  assert.equal(pickNotification(base), 'streak');
  assert.equal(pickNotification({ ...base, lastSentDay: '2026-12-19' }), null);
  assert.equal(pickNotification({ ...base, streakRisk: false }), 'alarm');
  assert.equal(pickNotification({ ...base, prefs: { streak: false, alarm: true } }), 'alarm');
  assert.equal(pickNotification({ ...base, prefs: { streak: false, alarm: false } }), null);
  assert.equal(pickNotification({ ...base, lastSentDay: null, streakRisk: false, newAlarm: false }), null);
});
await check('the messages are plain and open the right page', () => {
  assert.deepEqual(streakMessage({ needed: 1, streakWeeks: 3 }), {
    title: 'Your streak is at risk',
    body: "1 more day by Sunday keeps your 3-week streak. Today's prediction takes 3 minutes.",
    url: '/predict?from=push',
    tag: 'streak',
  });
  assert.equal(
    streakMessage({ needed: 2, streakWeeks: 1 }).body,
    "2 more days by Sunday keeps your 1-week streak. Today's prediction takes 3 minutes.",
  );
  assert.deepEqual(alarmMessage({ tag: 'LAH-102', kind: 'LAH' }), {
    title: 'Alarm on your plant',
    body: 'LAH-102 (level high) went off while you were away. Open your plant to see what happened.',
    url: '/plant?from=push',
    tag: 'alarm',
  });
});
await check('push endpoints must be https on a known push service', () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QGx',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ]) {
    assert.ok(allowedPushEndpoint(ok), ok);
  }
  for (const bad of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://localhost/x',
    'https://169.254.169.254/latest',
    'https://evil.example/fcm.googleapis.com',
    'https://fcm.googleapis.com.evil.example/x',
    'https://fcm.googleapis.com:8443/x',
    'not a url',
    `https://fcm.googleapis.com/${'x'.repeat(1000)}`,
  ]) {
    assert.ok(!allowedPushEndpoint(bad), bad);
  }
});
await check('a real alarm on the plant while away is found; none before the last visit or the last push', () => {
  const sw = longSwitch();
  const left = sw.startMs - HOUR;
  const save = savedAt(left);
  const later = sw.endMs + 2 * HOUR;
  const alarm = newAlarmSince(save, later, 0);
  assert.ok(alarm, 'an alarm is found');
  assert.equal(alarm.tag, 'LAH-102');
  assert.ok(alarm.raisedMs > sw.startMs && alarm.raisedMs < sw.endMs);
  assert.equal(newAlarmSince(save, sw.startMs, 0), null, 'nothing before the switch');
  assert.equal(newAlarmSince(save, later, later), null, 'nothing after the last push');
  assert.equal(newAlarmSince({ ...save, savedAtMs: later }, later, 0), null, 'nothing before the last visit');
  assert.equal(save.sim.timeS, 0, 'the stored copy is not changed');
});

const TEST_DB = (process.env.TEST_DATABASE_URL ?? '').trim();
if (TEST_DB) {
  const { execFileSync } = await import('node:child_process');
  const { randomBytes } = await import('node:crypto');
  delete process.env.POSTGRES_URL;
  process.env.DATABASE_URL = TEST_DB;
  process.env.BETTER_AUTH_URL = 'http://localhost:3001';
  process.env.BETTER_AUTH_SECRET = randomBytes(36).toString('base64');
  const pg = await import('pg');
  const admin = new pg.default.Client({ connectionString: TEST_DB });
  await admin.connect();
  await admin.query('drop schema public cascade; create schema public;');
  execFileSync('node', ['scripts/db-migrate.mjs'], { env: { ...process.env }, stdio: 'pipe' });
  const { closePool, getPool } = await import('../src/lib/server/db');
  const store = await import('../src/lib/server/weekStore');
  const weekRoute = await import('../src/app/api/account/week/route');
  const pushRoute = await import('../src/app/api/account/push/route');
  const db = getPool()!;
  const addUser = (id: string, email = `${id}@example.com`) =>
    admin.query(`insert into "user" (id, name, email, "emailVerified") values ($1, $2, $3, true)`, [id, `Ama ${id}`, email]);

  console.log('\nStored days and the week summary');
  await addUser('ama');
  await check('a played day is stored once per kind, and the week keeps the goal it started with', async () => {
    await store.recordPlayedDay(db, 'ama', '2026-12-14', 'predict');
    await store.recordPlayedDay(db, 'ama', '2026-12-14', 'predict');
    await store.recordPlayedDay(db, 'ama', '2026-12-14', 'shift');
    const days = await admin.query("select count(*)::int as n from px_played_day where user_id = 'ama'");
    assert.equal(days.rows[0].n, 2);
    const goal = await admin.query("select goal from px_week_goal where user_id = 'ama' and week = '2026-12-14'");
    assert.equal(goal.rows[0].goal, 3);
    await store.recordPlayedDay(db, 'nobody', '2026-12-14', 'predict'); // an unknown user is logged, never thrown
  });
  await check("the summary: this week's days, the streak, the goal question, last week's report", async () => {
    for (const day of ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-15']) {
      await store.recordPlayedDay(db, 'ama', day, 'walkthrough');
    }
    for (const [i, band] of (['green', 'green', 'yellow'] as const).entries()) {
      await admin.query(
        `insert into px_predict_result (user_id, day, q_index, template_id, value, guess, truth, band, confidence)
         values ('ama', '2026-12-08', $1, 't', 1, 1, 1, $2, 'fairly')`,
        [i, band],
      );
    }
    const s = await store.weekSummary(db, 'ama', '2026-12-17', { hasEmail: true, pushKey: null });
    assert.equal(s.week, '2026-12-14');
    assert.equal(s.days, 2);
    assert.equal(s.goal, 3);
    assert.equal(s.playedToday, false);
    assert.equal(s.playedDays, 8);
    assert.equal(s.streak.weeks, 2);
    assert.equal(s.askGoal, true);
    assert.ok(s.report);
    assert.equal(s.report.week, '2026-12-07');
    assert.equal(s.report.goalMet, true);
    assert.equal(s.report.accuracy, 83);
    assert.equal(s.report.thisWeekTopic, 'reactors');
  });
  await check('a new goal counts from this week; past weeks keep theirs', async () => {
    const saved = await store.saveSettings(db, 'ama', { goal: 1, goalAsked: true }, '2026-12-17');
    assert.equal(saved.goal, 1);
    const s = await store.weekSummary(db, 'ama', '2026-12-17', { hasEmail: true, pushKey: null });
    assert.equal(s.goal, 1);
    assert.equal(s.askGoal, false);
    assert.ok(s.streak.thisWeekMet);
    assert.equal(s.streak.weeks, 3);
    const past = await admin.query("select goal from px_week_goal where user_id = 'ama' and week = '2026-12-07'");
    assert.equal(past.rows[0].goal, 3);
  });
  await check('the week route needs a signed-in student', async () => {
    const res = await weekRoute.GET(new Request('http://localhost:3001/api/account/week'));
    assert.equal(res.status, 401);
  });

  await check('a device is stored once, follows whoever signed in last, and goes when switched off', async () => {
    await addUser('kofi');
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/device-1', keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } };
    await store.savePushSubscription(db, 'ama', sub);
    await store.savePushSubscription(db, 'ama', sub);
    await store.savePushSubscription(db, 'kofi', sub);
    assert.deepEqual((await admin.query('select user_id from px_push_sub')).rows, [{ user_id: 'kofi' }]);
    await store.removePushSubscription(db, 'ama', sub.endpoint); // not Ama's any more: nothing happens
    assert.equal((await admin.query('select count(*)::int as n from px_push_sub')).rows[0].n, 1);
    await store.removePushSubscription(db, 'kofi', sub.endpoint);
    assert.equal((await admin.query('select count(*)::int as n from px_push_sub')).rows[0].n, 0);
    const res = await pushRoute.POST(
      new Request('http://localhost:3001/api/account/push', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3001' },
        body: JSON.stringify(sub),
      }),
    );
    assert.equal(res.status, 401);
  });
  const jobs = await import('../src/lib/server/weekJobs');
  const mailer = await import('../src/lib/server/mailer');
  const push = await import('../src/lib/server/push');
  const unsubRoute = await import('../src/app/api/week/unsubscribe/route');
  const cronRoute = await import('../src/app/api/cron/daily/route');
  process.env.GMAIL_USER = 'sender@example.com';
  process.env.GMAIL_APP_PASSWORD = 'test-app-password';
  const outbox: Array<{ to: string; subject: string; text: string; headers?: Record<string, string> }> = [];
  mailer.captureEmailsForTests(outbox as never);
  const pushes: Array<{ target: { endpoint: string }; message: { tag: string; body: string } }> = [];
  push.capturePushesForTests(pushes as never, ['https://fcm.googleapis.com/fcm/send/gone']);
  process.env.VAPID_PUBLIC_KEY = 'test-public';
  process.env.VAPID_PRIVATE_KEY = 'test-private';
  process.env.VAPID_SUBJECT = 'mailto:test@example.com';
  const KEYS = { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) };
  const MONDAY = Date.parse('2026-12-21T07:00:00Z');
  const play = async (user: string, days: string[]) => {
    for (const d of days) await store.recordPlayedDay(db, user, d, 'predict');
  };

  console.log('\nThe Monday report, unsubscribing and notifications');
  await check('the Monday report goes once to each student who played last week, and to nobody else', async () => {
    await addUser('rep-a');
    await addUser('rep-pass', 'x1@passkey.processx.invalid');
    await addUser('rep-off');
    await addUser('rep-idle');
    await play('rep-a', ['2026-12-15', '2026-12-16']);
    await play('rep-pass', ['2026-12-15']);
    await play('rep-off', ['2026-12-15']);
    await play('rep-idle', ['2026-12-01']);
    await store.saveSettings(db, 'rep-off', { emailReport: false }, '2026-12-17');
    const first = await jobs.sendWeeklyReports(db, MONDAY);
    assert.equal(first.sent, 2);
    assert.deepEqual(outbox.map((m) => m.to).sort(), ['ama@example.com', 'rep-a@example.com']);
    const mail = outbox.find((m) => m.to === 'rep-a@example.com')!;
    assert.equal(mail.subject, 'Your ProcessX week: 2 of 3 days');
    assert.match(mail.headers?.['List-Unsubscribe'] ?? '', /^<http:\/\/localhost:3001\/api\/week\/unsubscribe\?u=rep-a&t=/);
    assert.ok(mail.text.includes('http://localhost:3001/predict?from=report'));
    assert.equal((await jobs.sendWeeklyReports(db, MONDAY + HOUR)).sent, 0);
    assert.equal(outbox.length, 2);
    assert.equal((await jobs.sendWeeklyReports(db, Date.parse('2026-12-24T07:00:00Z'))).reason, 'not a report day');
  });
  await check('a failed send is tried again on the next run, at most three times', async () => {
    await admin.query("update px_report_send set status = 'failed', attempts = 1 where user_id = 'rep-a'");
    await admin.query("update px_report_send set status = 'failed', attempts = 3 where user_id = 'ama'");
    const retry = await jobs.sendWeeklyReports(db, Date.parse('2026-12-22T07:00:00Z'));
    assert.equal(retry.sent, 1);
    assert.equal(outbox[outbox.length - 1].to, 'rep-a@example.com');
    const row = await admin.query("select status, attempts from px_report_send where user_id = 'rep-a'");
    assert.deepEqual(row.rows[0], { status: 'sent', attempts: 2 });
  });
  await check('a send that fails is not tried again in the same run, only on a later one', async () => {
    await addUser('rep-flaky');
    await play('rep-flaky', ['2026-12-16']);
    let thrown = 0;
    const flaky = {
      push(mail: unknown) {
        if (thrown === 0) {
          thrown += 1;
          throw new Error('mail server down');
        }
        return outbox.push(mail as never);
      },
    };
    mailer.captureEmailsForTests(flaky as never);
    const first = await jobs.sendWeeklyReports(db, Date.parse('2026-12-23T07:00:00Z'));
    assert.equal(thrown, 1, 'one attempt in the run');
    assert.equal(first.failed, 1);
    assert.equal(first.sent, 0);
    const row = () => admin.query("select status, attempts from px_report_send where user_id = 'rep-flaky'");
    assert.deepEqual((await row()).rows[0], { status: 'failed', attempts: 1 });
    const second = await jobs.sendWeeklyReports(db, Date.parse('2026-12-23T09:00:00Z'));
    mailer.captureEmailsForTests(outbox as never);
    assert.equal(second.sent, 1);
    assert.deepEqual((await row()).rows[0], { status: 'sent', attempts: 2 });
  });
  await check('the one-click unsubscribe switches the email off; a forged link changes nothing', async () => {
    const { unsubscribeUrls } = await import('../src/lib/week/unsubscribe');
    const links = unsubscribeUrls('http://localhost:3001', 'rep-a', process.env.BETTER_AUTH_SECRET!);
    const forged = await unsubRoute.POST(new Request(links.oneClick.replace('u=rep-a', 'u=ama'), { method: 'POST' }));
    assert.equal(forged.status, 303);
    assert.match(forged.headers.get('location') ?? '', /\/unsubscribe\?bad=1$/);
    const ok = await unsubRoute.POST(
      new Request(links.oneClick, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'List-Unsubscribe=One-Click',
      }),
    );
    assert.equal(ok.status, 303);
    assert.match(ok.headers.get('location') ?? '', /\/unsubscribe\?done=1$/);
    assert.equal((await store.readSettings(db, 'rep-a')).emailReport, false);
    assert.equal((await store.readSettings(db, 'ama')).emailReport, true);
  });
  await check('streak at risk goes out once, on Saturday, and never twice in a day', async () => {
    await addUser('nana');
    await play('nana', ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-15']);
    await store.savePushSubscription(db, 'nana', { endpoint: 'https://fcm.googleapis.com/fcm/send/nana', keys: KEYS });
    assert.equal((await jobs.sendDailyPushes(db, Date.parse('2026-12-18T07:00:00Z'))).sent, 0);
    assert.equal((await jobs.sendDailyPushes(db, Date.parse('2026-12-19T07:00:00Z'))).sent, 1);
    assert.equal(pushes[0].message.tag, 'streak');
    assert.equal(pushes[0].target.endpoint, 'https://fcm.googleapis.com/fcm/send/nana');
    assert.equal((await jobs.sendDailyPushes(db, Date.parse('2026-12-19T09:00:00Z'))).sent, 0);
    assert.equal((await jobs.sendDailyPushes(db, Date.parse('2026-12-20T07:00:00Z'))).sent, 0);
  });
  await check('the streak notice counts completed weeks only, not the week in progress', async () => {
    assert.match(pushes[0].message.body, /^2 more days by Sunday keeps your 1-week streak/);
    // computeStreak().weeks would add the week in progress once met; the job must use throughLastWeek.
    const { computeStreak } = await import('../src/lib/week/rules');
    const t = [
      { week: '2026-12-07', days: 3, goal: 3 as const },
      { week: '2026-12-14', days: 3, goal: 3 as const },
    ];
    const s = computeStreak(t, '2026-12-14');
    assert.equal(s.weeks, 2);
    assert.equal(s.throughLastWeek, 1);
  });
  await check('a real alarm on the plant is pushed once; a device that is gone is removed', async () => {
    await addUser('esi');
    const sw = longSwitch();
    const left = sw.startMs - HOUR;
    const save = savedAt(left);
    await admin.query('insert into px_living_plant (user_id, data, saved_at_ms) values ($1, $2::jsonb, $3)', [
      'esi',
      JSON.stringify(save),
      save.savedAtMs,
    ]);
    await store.savePushSubscription(db, 'esi', { endpoint: 'https://fcm.googleapis.com/fcm/send/esi', keys: KEYS });
    await store.savePushSubscription(db, 'esi', { endpoint: 'https://fcm.googleapis.com/fcm/send/gone', keys: KEYS });
    const now = sw.endMs + 2 * HOUR;
    const before = pushes.length;
    await jobs.sendDailyPushes(db, now);
    const mine = pushes.slice(before).filter((p) => p.target.endpoint.endsWith('/esi'));
    assert.equal(mine.length, 1);
    assert.equal(mine[0].message.tag, 'alarm');
    assert.equal((await admin.query("select count(*)::int as n from px_push_sub where user_id = 'esi'")).rows[0].n, 1);
    const seen = await admin.query("select alarm_seen_ms::text as ms from px_week_settings where user_id = 'esi'");
    assert.ok(Number(seen.rows[0].ms) > left);
    const again = pushes.length;
    await jobs.sendDailyPushes(db, now + HOUR);
    assert.equal(pushes.slice(again).filter((p) => p.target.endpoint.endsWith('/esi')).length, 0);
  });
  await check('the daily job needs the cron secret', async () => {
    const url = 'http://localhost:3001/api/cron/daily';
    process.env.CRON_SECRET = 'cron-secret-for-tests-0123456789';
    assert.equal((await cronRoute.GET(new Request(url))).status, 401);
    assert.equal((await cronRoute.GET(new Request(url, { headers: { authorization: 'Bearer wrong' } }))).status, 401);
    const ok = await cronRoute.GET(new Request(url, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
    assert.equal(ok.status, 200);
    delete process.env.CRON_SECRET;
    assert.equal((await cronRoute.GET(new Request(url, { headers: { authorization: 'Bearer undefined' } }))).status, 401);
  });
  await check('GET on the unsubscribe address redirects to the page on the configured host and changes nothing', async () => {
    const { unsubscribeUrls } = await import('../src/lib/week/unsubscribe');
    const links = unsubscribeUrls('http://localhost:3001', 'rep-flaky', process.env.BETTER_AUTH_SECRET!);
    const before = (await store.readSettings(db, 'rep-flaky')).emailReport;
    const res = await unsubRoute.GET(new Request(links.oneClick.replace('localhost:3001', 'evil.example')));
    assert.equal(res.status, 303);
    const loc = res.headers.get('location') ?? '';
    assert.ok(loc.startsWith('http://localhost:3001/unsubscribe?u=rep-flaky&t='), loc);
    assert.equal((await store.readSettings(db, 'rep-flaky')).emailReport, before);
  });
  await check('unsubscribing is limited per verified student, not per shared address', async () => {
    const { unsubscribeUrls } = await import('../src/lib/week/unsubscribe');
    for (const id of ['rl-a', 'rl-b']) await addUser(id);
    const hit = (id: string) =>
      unsubRoute.POST(new Request(unsubscribeUrls('http://localhost:3001', id, process.env.BETTER_AUTH_SECRET!).oneClick, { method: 'POST' }));
    // Many students from one address (headers identical): none is throttled by the others.
    for (let i = 0; i < 12; i++) {
      assert.match((await hit(i % 2 ? 'rl-a' : 'rl-b')).headers.get('location') ?? '', /done=1$/);
    }
  });
  await check('a stale sending claim counts as a failed try; a fresh one is left alone', async () => {
    await addUser('rep-stale');
    await addUser('rep-fresh');
    await play('rep-stale', ['2026-12-15']);
    await play('rep-fresh', ['2026-12-15']);
    await admin.query(
      `insert into px_report_send (user_id, week, status, attempts, updated_at) values
       ('rep-stale', '2026-12-14', 'sending', 1, now() - interval '2 hours'),
       ('rep-fresh', '2026-12-14', 'sending', 1, now() - interval '5 minutes')`,
    );
    const run = await jobs.sendWeeklyReports(db, Date.parse('2026-12-22T11:00:00Z'));
    assert.ok(run.sent >= 1);
    const rows = await admin.query("select user_id, status, attempts from px_report_send where user_id in ('rep-stale','rep-fresh') order by user_id");
    assert.deepEqual(rows.rows, [
      { user_id: 'rep-fresh', status: 'sending', attempts: 1 },
      { user_id: 'rep-stale', status: 'sent', attempts: 2 },
    ]);
    await admin.query("update px_report_send set status = 'sending', attempts = 3, updated_at = now() - interval '2 hours' where user_id = 'rep-stale'");
    assert.equal((await jobs.sendWeeklyReports(db, Date.parse('2026-12-22T12:00:00Z'))).sent, 0, 'three tries is the cap');
  });
  await check('without push keys the daily job writes nothing', async () => {
    const keep = process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    const logs = (await admin.query('select count(*)::int as n from px_push_log')).rows[0].n;
    const seen = (await admin.query('select coalesce(sum(alarm_seen_ms),0)::text as n from px_week_settings')).rows[0].n;
    const run = await jobs.sendDailyPushes(db, Date.parse('2026-12-26T07:00:00Z'));
    process.env.VAPID_PRIVATE_KEY = keep;
    assert.equal(run.considered, 0);
    assert.equal((await admin.query('select count(*)::int as n from px_push_log')).rows[0].n, logs);
    assert.equal((await admin.query('select coalesce(sum(alarm_seen_ms),0)::text as n from px_week_settings')).rows[0].n, seen);
  });
  await check('one student whose turn throws does not stop the others, and the reports still run', async () => {
    await addUser('boom');
    await addUser('after-boom');
    await store.savePushSubscription(db, 'boom', { endpoint: 'https://fcm.googleapis.com/fcm/send/boom', keys: KEYS });
    await store.savePushSubscription(db, 'after-boom', { endpoint: 'https://fcm.googleapis.com/fcm/send/zzz-after', keys: KEYS });
    await play('after-boom', ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-15']);
    // A plant row that is not valid jsonb for the reader cannot be stored, so make the student's read throw instead.
    await admin.query(
      `create or replace function px_boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$`,
    );
    await admin.query(`create trigger px_boom_t before insert on px_push_log for each row when (new.user_id = 'boom') execute function px_boom()`);
    await play('boom', ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-15']);
    const before = pushes.length;
    const run = await jobs.sendDailyPushes(db, Date.parse('2026-12-19T10:00:00Z'));
    await admin.query('drop trigger px_boom_t on px_push_log');
    assert.equal(run.errors, 1);
    assert.ok(pushes.slice(before).some((p) => p.target.endpoint.endsWith('/zzz-after')), 'the next student still got theirs');
    // And at the route: a push half that throws leaves the reports half running.
    process.env.CRON_SECRET = 'cron-secret-for-tests-0123456789';
    const orig = db.query.bind(db);
    (db as { query: unknown }).query = (text: unknown, ...rest: unknown[]) =>
      typeof text === 'string' && text.includes('from px_push_sub order by') ? Promise.reject(new Error('db down')) : (orig as never as (...a: unknown[]) => unknown)(text, ...rest);
    const res = await cronRoute.GET(new Request('http://localhost:3001/api/cron/daily', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
    (db as { query: unknown }).query = orig;
    delete process.env.CRON_SECRET;
    assert.equal(res.status, 200);
    const body = (await res.json()) as { pushes: { error?: string }; reports: unknown };
    assert.equal(body.pushes.error, 'failed');
    assert.ok(body.reports && typeof body.reports === 'object');
  });
  mailer.captureEmailsForTests(null);
  push.capturePushesForTests(null);
  await admin.end();
  await closePool();
}

console.log(`\n${passed} weekly loop checks passed.`);
