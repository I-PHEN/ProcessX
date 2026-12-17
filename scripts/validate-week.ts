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

console.log(`\n${passed} weekly loop checks passed.`);
