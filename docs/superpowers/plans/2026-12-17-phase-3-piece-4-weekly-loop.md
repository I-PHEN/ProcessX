# Phase 3 · Piece 4: The weekly loop — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Students set a weekly goal of their own (1, 3 or 5 days) and keep a forgiving streak of weeks. Each Monday they get a short report by email and as a card in the app, which they can share as a picture. They can opt in to two notifications that carry real news: "streak at risk" and "alarm on your plant".

**Architecture:** All rules live in pure, checked functions under `src/lib/week/*`. That covers UTC week keys, tallies, the goal and the forgiving streak, the report and its email, the signed unsubscribe link, the share-card numbers, the "streak at risk" rule, the one-a-day cap and the plant-alarm check. The server records a **played day** (Daily Predict saved, a shift of the day scored, or a walkthrough finished while signed in) in a new table, along with the goal each week started with. One Vercel cron runs each day at 07:00 UTC. It sends notifications every day and sends the Monday report (Monday, with Tuesday and Wednesday only to finish a batch Gmail could not complete). Sends go out in batches and every send is logged, so nothing is sent twice. Home shows the week dots under "Hi", last week's card on the first open of the week, and the goal question once. The Me page holds the goal, the email switch and the notification switches. Web push uses the `web-push` library with VAPID keys taken from the deployment's settings.

**Tech Stack:** Next.js 16.1 App Router, React 19, TypeScript, Postgres via `pg`, zod 4, `next/og` (`ImageResponse`) for the share picture, `web-push` (new dependency) for notifications, nodemailer/Resend through the existing mailer, bun for checks. Vercel Cron (Hobby: one daily job, fired within the stated hour).

**Design document:** `docs/superpowers/specs/2026-12-16-phase-3-comeback-loop-design.md` § 7 (and § 2, § 4.4, § 5.2, § 5.4, § 6).

## Global Constraints

- Weeks run Monday to Sunday in UTC; a week is keyed by its Monday (`YYYY-MM-DD`). Day keys are UTC dates, as in Daily Predict and the shift of the day.
- The goal is 1, 3 or 5 days a week; the default is 3. The goal question is asked once, after the second played day; "Not now" keeps 3 and is never asked again. The goal can be changed on Me; a change applies to the current week and never rewrites past weeks.
- A day counts when a signed-in student finishes Daily Predict (`POST /api/predict`), a shift of the day (`PUT /api/account/shift`) or a walkthrough (`walkthrough_complete` reaching `/api/events` with a session). Guests have no week.
- The streak counts consecutive weeks that met their own goal. One missed week in any four is covered automatically ("streak saved"); a save only counts when a met week lies behind it. The current week adds one once met and never breaks the streak while it is still running.
- Monday report: only to signed-in students who played last week, who have a real email (never a passkey placeholder), and who have not switched it off. It contains days against the goal, the streak, accuracy and its change, the best and the hardest topic over the last four weeks, this week's topic, and one button "Open today's prediction". It has a one-click unsubscribe (RFC 8058 headers plus a link) and a switch on Me. Each run sends at most 400 emails (leaving room under Gmail's ~500 a day for sign-in links), one at a time in pages of 20. Each send is claimed in `px_report_send` before it goes out, so it never doubles. A failed send is retried on a later run at most 3 times.
- In-app week card: shown on the first open of Home in a new week (per device), only if there is a report for last week. It has the same content plus "Share my week", a 1080 × 1080 `next/og` picture with numbers only and no name.
- Notifications are opt-in web push, offered on Me and in the week card. On iPhone they work only in the installed app; Me says so and offers install. Only two kinds: "streak at risk" (Saturday, a streak of at least one week, goal not yet met and still reachable, at most once a week) and "alarm on your plant" (the stored living plant, caught up to now by the real simulator, raised an alarm after the last visit and after the last alarm notification). At most one notification a day in total; the streak goes first. Each kind has its own switch.
- Count with the existing `track()`: `week_goal_met` (Home, once per week per device), `push_opt_in` and `push_opt_out` (device switch with `{ source }`, kind switches with `{ kind }`).
- Push endpoints are accepted only over https on the known push services (Google FCM, Mozilla, Apple, Windows), so the server never posts to an address a client made up.
- The cron route answers only to `Authorization: Bearer <CRON_SECRET>`. Secrets (`CRON_SECRET`, `VAPID_PRIVATE_KEY`, Gmail or Resend keys) are entered by the user in Vercel. Never print them, put them in chat or commit them. Without VAPID keys, push stays off and Me does not offer it. Without email settings, the Monday job reports "email is off" and sends nothing.
- New tables are exported by `/api/account/export` and deleted with the account (`on delete cascade`).
- Calm, serious tone. No confetti, coins or flames.
- Phones first: every new sheet and control works at 375 px and with a keyboard (focus moves into sheets, Escape closes, switches are `role="switch"`).
- Home stays light: no solver and no `src/lib/plant/living.ts` import on Home or Me. `plantAlarm.ts` is imported only by the server job.
- Keep every existing check green and `perf:budget` unchanged.
- Do not edit `.github/workflows/*` (the push token lacks the `workflow` scope).
- On Windows link `node_modules` into a worktree with `cmd /c mklink /J node_modules C:\Users\Michael\flowsheet\node_modules`; before removing a worktree delete its `.next` and run `cmd /c rmdir node_modules`.
- Local test database: `cd C:/tmp/pgtest && node node_modules/@electric-sql/pglite-socket/dist/scripts/server.js -p 5433 -m 20`; `TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable'`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Out of scope (follow-ups)

- Instant alarm notifications. The free Vercel plan allows one daily cron, so a plant alarm is noticed at the 07:00 UTC run, not the moment it happens. A more frequent job needs Vercel Pro or an outside scheduler.
- Week dots on the Daily Predict result screen (§ 6.1 mentions them). This piece puts them on Home only.
- `week_goal_met` counted on the server at the moment the goal is met. It is counted when Home first shows the met week on a device, because `px_event` needs a visitor id that only the device has.
- Moving email to Resend. The mailer already switches by itself once `RESEND_API_KEY` and `EMAIL_FROM` are set.
- `validate:week` in `.github/workflows/ci.yml` (no `workflow` scope).

## File map

| File | Status | Responsibility |
|---|---|---|
| `src/lib/week/rules.ts` | new | Week keys, tallies, goals, the forgiving streak, the goal question, the week line |
| `src/lib/week/report.ts` | new | The Monday report from tallies and Daily Predict results; the report in words |
| `src/lib/week/email.ts` | new | The report email (HTML escaped, unsubscribe headers) |
| `src/lib/week/unsubscribe.ts` | new | Signed unsubscribe token and links |
| `src/lib/week/card.ts` | new | Share-card numbers, query string, parsing, share text |
| `src/lib/week/notify.ts` | new | Streak-at-risk rule, one-a-day pick, messages, allowed push endpoints |
| `src/lib/week/plantAlarm.ts` | new | New alarm on the stored living plant since the last visit (server only) |
| `src/lib/week/types.ts` | new | `WeekSettings`, `WeekSummary`, defaults |
| `src/lib/week/client.ts` | new | Browser: fetch and save the week; per-device "seen this week" flags |
| `src/lib/week/pushClient.ts` | new | Browser: push availability, switch on, switch off |
| `src/lib/server/weekStore.ts` | new | Played days, settings, tallies, report, summary, push subscriptions |
| `src/lib/server/push.ts` | new | Sends one web push (VAPID); test capture |
| `src/lib/server/weekJobs.ts` | new | The Monday report run, the daily notification run, cron auth |
| `src/lib/server/mailer.ts` | modify | `headers` on an email; export `escapeHtml` |
| `db/migrations/0006_week.sql` | new | `px_played_day`, `px_week_goal`, `px_week_settings`, `px_push_sub`, `px_push_log`, `px_report_send` |
| `src/app/api/account/week/route.ts` | new | `GET` summary, `PUT` settings |
| `src/app/api/account/push/route.ts` | new | `POST` subscribe a device, `DELETE` unsubscribe |
| `src/app/api/cron/daily/route.ts` | new | The daily job (Vercel cron) |
| `src/app/api/week/unsubscribe/route.ts` | new | One-click unsubscribe (`POST`, signed) |
| `src/app/unsubscribe/page.tsx` | new | The unsubscribe page the email links to |
| `src/app/api/week/card/route.tsx` | new | "Share my week" picture (`next/og`) |
| `src/app/api/predict/route.ts` | modify | Records a played day |
| `src/app/api/account/shift/route.ts` | modify | Records a played day |
| `src/app/api/events/route.ts` | modify | Records a played day on `walkthrough_complete` with a session |
| `src/app/api/account/export/route.ts` | modify | Exports the weekly loop tables |
| `public/sw.js` | modify | `push` and `notificationclick` handlers |
| `vercel.json` | new | The daily cron at 07:00 UTC |
| `src/components/week/Sheet.tsx` | new | Bottom sheet with focus handling |
| `src/components/week/WeekLine.tsx` | new | "2 of 3 days this week" dots |
| `src/components/week/GoalSheet.tsx` | new | The goal question |
| `src/components/week/WeekCard.tsx` | new | Last week's card, Share my week, push offer |
| `src/components/week/HomeWeek.tsx` | new | Home's week: line, card, goal question, `week_goal_met` |
| `src/components/week/WeekSettingsPanel.tsx` | new | Me: goal, Monday email, notifications |
| `src/components/home/HomeScreen.tsx` | modify | Week line under "Hi" |
| `src/components/home/MeScreen.tsx` | modify | Week settings panel |
| `scripts/validate-week.ts` | new | `npm run validate:week` |
| `scripts/validate-accounts.ts` | modify | Export and delete cover the new tables |
| `package.json` | modify | `validate:week`; `web-push`, `@types/web-push` |

---

### Task 1: Weeks, goals and the forgiving streak

**Files:**
- Create: `src/lib/week/rules.ts`, `scripts/validate-week.ts`
- Modify: `package.json` (add `"validate:week": "bun scripts/validate-week.ts",` after `validate:predict`)

**Interfaces:**
- Produces (`rules.ts`):
  - `type WeekGoal = 1 | 3 | 5`, `WEEK_GOALS: readonly WeekGoal[]`, `DEFAULT_GOAL: WeekGoal` (3), `PLAY_SOURCES`, `type PlaySource = 'predict' | 'shift' | 'walkthrough'`, `SAVE_EVERY_WEEKS` (4)
  - `dayKeyOf(ms: number): string`, `isDayKey(s: string): boolean`, `addDays(dayKey: string, n: number): string`, `dayOfWeek(dayKey: string): number` (0 = Monday … 6 = Sunday), `weekOf(dayKey: string): string`, `weekLabel(dayKey: string): string` ("7 Dec"), `isGoal(n: unknown): n is WeekGoal`
  - `interface WeekTally { week: string; days: number; goal: WeekGoal }`
  - `tallyWeeks(days: readonly string[], goals: Readonly<Record<string, number>>, fallback: WeekGoal): WeekTally[]`
  - `interface Streak { weeks: number; throughLastWeek: number; savedWeeks: string[]; lastWeekSaved: boolean; thisWeekMet: boolean }`
  - `computeStreak(tallies: readonly WeekTally[], currentWeek: string): Streak`
  - `shouldAskGoal(o: { goalAsked: boolean; playedDays: number }): boolean`
  - `weekLine(days: number, goal: WeekGoal, streakWeeks: number): { filled: number; total: number; label: string; streak: string | null }`

- [ ] **Step 1: Write the failing check**

Create `scripts/validate-week.ts`:

```ts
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
```

- [ ] **Step 2: Run to see it fail**

Run: `npm run validate:week`
Expected: FAIL, `Cannot find module '../src/lib/week/rules'`.

- [ ] **Step 3: The rules**

Create `src/lib/week/rules.ts`:

```ts
/**
 * The weekly loop's rules: UTC weeks (Monday to Sunday, keyed by the Monday), the student's own
 * goal, and the forgiving streak. Pure, so the server, Home and the checks all agree.
 */

export type WeekGoal = 1 | 3 | 5;
export const WEEK_GOALS: readonly WeekGoal[] = [1, 3, 5];
export const DEFAULT_GOAL: WeekGoal = 3;

/** What makes a day count. */
export const PLAY_SOURCES = ['predict', 'shift', 'walkthrough'] as const;
export type PlaySource = (typeof PLAY_SOURCES)[number];

/** One missed week is covered in any run of this many weeks. */
export const SAVE_EVERY_WEEKS = 4;

const DAY_MS = 86_400_000;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dayKeyOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isDayKey(s: string): boolean {
  if (!DAY_KEY.test(s)) return false;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(ms) && dayKeyOf(ms) === s;
}

export function addDays(dayKey: string, n: number): string {
  return dayKeyOf(Date.parse(`${dayKey}T00:00:00Z`) + n * DAY_MS);
}

/** 0 = Monday … 6 = Sunday. */
export function dayOfWeek(dayKey: string): number {
  return (new Date(`${dayKey}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** The Monday that starts the week of a day. */
export function weekOf(dayKey: string): string {
  return addDays(dayKey, -dayOfWeek(dayKey));
}

/** "7 Dec". */
export function weekLabel(dayKey: string): string {
  const [, m, d] = dayKey.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

export function isGoal(n: unknown): n is WeekGoal {
  return n === 1 || n === 3 || n === 5;
}

export interface WeekTally {
  /** The Monday. */
  week: string;
  /** Distinct days played that week. */
  days: number;
  /** The goal that week was played against. */
  goal: WeekGoal;
}

/** Played days (any order, repeats allowed) → one tally per week, oldest first. */
export function tallyWeeks(
  days: readonly string[],
  goals: Readonly<Record<string, number>>,
  fallback: WeekGoal,
): WeekTally[] {
  const byWeek = new Map<string, Set<string>>();
  for (const d of days) {
    const w = weekOf(d);
    const set = byWeek.get(w) ?? new Set<string>();
    set.add(d);
    byWeek.set(w, set);
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, set]) => {
      const g = goals[week];
      return { week, days: set.size, goal: isGoal(g) ? g : fallback };
    });
}

export interface Streak {
  /** Weeks in a row that met their goal, this week included once it is met. */
  weeks: number;
  /** The same, up to and including last week. */
  throughLastWeek: number;
  /** Missed weeks inside the streak that were covered, newest first. */
  savedWeeks: string[];
  /** Last week was missed and covered: "streak saved". */
  lastWeekSaved: boolean;
  thisWeekMet: boolean;
}

/**
 * Walks back from last week. A met week adds one. A missed week (played too little or not at all)
 * is covered if no other week was covered in the last four, and only once an older met week
 * confirms the streak really ran through it. Anything else ends the streak. The current week adds
 * one once met and never ends it.
 */
export function computeStreak(tallies: readonly WeekTally[], currentWeek: string): Streak {
  const byWeek = new Map(tallies.map((t) => [t.week, t] as const));
  const met = (week: string) => {
    const t = byWeek.get(week);
    return t !== undefined && t.days >= t.goal;
  };
  let earliest: string | null = null;
  for (const t of tallies) if (earliest === null || t.week < earliest) earliest = t.week;

  let throughLastWeek = 0;
  const savedWeeks: string[] = [];
  let pending: string | null = null;
  let lastSave = Number.NEGATIVE_INFINITY;
  for (let i = 1; earliest !== null && i <= 520; i += 1) {
    const week = addDays(currentWeek, -7 * i);
    if (week < earliest) break;
    if (met(week)) {
      throughLastWeek += 1;
      if (pending !== null) {
        savedWeeks.push(pending);
        pending = null;
      }
      continue;
    }
    if (pending !== null || i - lastSave < SAVE_EVERY_WEEKS) break;
    pending = week;
    lastSave = i;
  }
  const thisWeekMet = met(currentWeek);
  return {
    weeks: throughLastWeek + (thisWeekMet ? 1 : 0),
    throughLastWeek,
    savedWeeks,
    lastWeekSaved: savedWeeks.includes(addDays(currentWeek, -7)),
    thisWeekMet,
  };
}

/** Asked once, after the second day played. */
export function shouldAskGoal(o: { goalAsked: boolean; playedDays: number }): boolean {
  return !o.goalAsked && o.playedDays >= 2;
}

/** Home's line under "Hi": the dots and their words. */
export function weekLine(
  days: number,
  goal: WeekGoal,
  streakWeeks: number,
): { filled: number; total: number; label: string; streak: string | null } {
  const label =
    days >= goal
      ? `Goal met · ${days} day${days === 1 ? '' : 's'} this week`
      : `${days} of ${goal} day${goal === 1 ? '' : 's'} this week`;
  return { filled: Math.min(days, goal), total: goal, label, streak: streakWeeks > 0 ? `${streakWeeks}-week streak` : null };
}
```

- [ ] **Step 4: Run to see it pass**

Run: `npm run validate:week`
Expected: `8 weekly loop checks passed.`

- [ ] **Step 5: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/week scripts/validate-week.ts
git add src/lib/week/rules.ts scripts/validate-week.ts package.json
git commit -m "Weekly loop: UTC weeks, the student's goal and a forgiving streak, with validate:week

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: The Monday report, its email, the unsubscribe link and the share card

**Files:**
- Create: `src/lib/week/report.ts`, `src/lib/week/email.ts`, `src/lib/week/unsubscribe.ts`, `src/lib/week/card.ts`
- Modify: `src/lib/server/mailer.ts`, `scripts/validate-week.ts`

**Interfaces:**
- Consumes: `accuracyPct` (`src/lib/predict/scoring.ts`), `TOPIC_LABELS`, `weekTopic` (`src/lib/predict/schedule.ts`), `Band`, `Topic` (`src/lib/predict/types.ts`), everything in Task 1.
- Produces:
  - `report.ts`: `interface WeekReport { week; goal; days; goalMet; streakWeeks; streakSaved; accuracy: number | null; accuracyChange: number | null; bestTopic: Topic | null; worstTopic: Topic | null; thisWeekTopic: Topic }`; `buildWeekReport(o: { week: string; goal: WeekGoal; days: number; streak: Streak; results: ReadonlyArray<{ day: string; band: Band }> }): WeekReport`; `reportLines(r: WeekReport): { heading: string; title: string; lines: string[] }`.
  - `email.ts`: `weekReportEmail(o: { to: string; firstName: string; report: WeekReport; openUrl: string; unsubscribeUrl: string; oneClickUrl: string }): OutgoingEmail`.
  - `unsubscribe.ts`: `unsubscribeToken(userId: string, secret: string): string`, `verifyUnsubscribe(userId: string, token: string, secret: string): boolean`, `unsubscribeUrls(base: string, userId: string, secret: string): { page: string; oneClick: string }`.
  - `card.ts`: `interface CardParams { week: string; days: number; goal: WeekGoal; streak: number; accuracy: number | null }`; `cardParamsOf(r: WeekReport): CardParams`; `cardQuery(p: CardParams): string`; `parseCardParams(q: URLSearchParams): CardParams | null`; `shareWeekText(p: CardParams, url: string): string`.
  - `mailer.ts`: `OutgoingEmail` gains `headers?: Record<string, string>`; `escapeHtml(s: string): string` is exported.

- [ ] **Step 1: Write the failing checks**

Append to `scripts/validate-week.ts` before the final `console.log` (move the imports to the top of the file):

```ts
import type { Band } from '../src/lib/predict/types';
import { cardParamsOf, cardQuery, parseCardParams, shareWeekText } from '../src/lib/week/card';
import { weekReportEmail } from '../src/lib/week/email';
import { buildWeekReport, reportLines } from '../src/lib/week/report';
import { unsubscribeToken, unsubscribeUrls, verifyUnsubscribe } from '../src/lib/week/unsubscribe';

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
```

- [ ] **Step 2: Run to see it fail**

Run: `npm run validate:week`
Expected: FAIL, `Cannot find module '../src/lib/week/card'`.

- [ ] **Step 3: Email headers in the mailer**

In `src/lib/server/mailer.ts`:

1. Replace the `OutgoingEmail` interface with:

```ts
export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Extra headers, e.g. List-Unsubscribe on the Monday report. */
  headers?: Record<string, string>;
}
```

2. In the Resend branch of `sendEmail`, replace the `body: JSON.stringify({ ... })` object with:

```ts
      body: JSON.stringify({
        from: process.env.EMAIL_FROM!.trim(),
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        ...(mail.headers ? { headers: mail.headers } : {}),
      }),
```

3. In the Gmail branch, replace the `transport.sendMail({ ... })` call with:

```ts
    await transport.sendMail({
      from: { name: 'ProcessX', address: user },
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: mail.headers,
    });
```

4. Change `function escapeHtml(s: string): string {` to `export function escapeHtml(s: string): string {`.

- [ ] **Step 4: The report**

Create `src/lib/week/report.ts`:

```ts
/**
 * The Monday report: last week against the goal, the streak, Daily Predict accuracy and its change,
 * the best and hardest topic over the last four weeks (one of each topic), and this week's topic.
 * Pure: the email, the in-app card and the share picture are all built from it.
 */
import { accuracyPct } from '@/lib/predict/scoring';
import { TOPIC_LABELS, weekTopic } from '@/lib/predict/schedule';
import type { Band, Topic } from '@/lib/predict/types';
import { addDays, weekLabel, weekOf, type Streak, type WeekGoal } from './rules';

export interface WeekReport {
  /** Monday of the week reported on. */
  week: string;
  goal: WeekGoal;
  days: number;
  goalMet: boolean;
  /** Streak up to and including the reported week. */
  streakWeeks: number;
  /** The reported week was missed and covered. */
  streakSaved: boolean;
  /** Daily Predict accuracy that week, 0 to 100; null if they did not predict. */
  accuracy: number | null;
  /** Points up (+) or down (−) on the week before; null when either week has no predictions. */
  accuracyChange: number | null;
  /** Over the four weeks ending with the reported one; null until two topics differ. */
  bestTopic: Topic | null;
  worstTopic: Topic | null;
  thisWeekTopic: Topic;
}

/** `streak` is computed with the week after the reported one as the current week. */
export function buildWeekReport(o: {
  week: string;
  goal: WeekGoal;
  days: number;
  streak: Streak;
  results: ReadonlyArray<{ day: string; band: Band }>;
}): WeekReport {
  const bandsIn = (week: string) => o.results.filter((r) => weekOf(r.day) === week).map((r) => r.band);
  const now = bandsIn(o.week);
  const before = bandsIn(addDays(o.week, -7));
  const accuracy = now.length > 0 ? accuracyPct(now) : null;
  const accuracyChange = accuracy !== null && before.length > 0 ? accuracy - accuracyPct(before) : null;

  const from = addDays(o.week, -21);
  const byTopic = new Map<Topic, Band[]>();
  for (const r of o.results) {
    const w = weekOf(r.day);
    if (w < from || w > o.week) continue;
    const topic = weekTopic(r.day);
    byTopic.set(topic, [...(byTopic.get(topic) ?? []), r.band]);
  }
  const ranked = [...byTopic.entries()]
    .map(([topic, bands]) => ({ topic, pct: accuracyPct(bands) }))
    .sort((a, b) => b.pct - a.pct || a.topic.localeCompare(b.topic));
  const spread = ranked.length >= 2 && ranked[0].pct > ranked[ranked.length - 1].pct;

  return {
    week: o.week,
    goal: o.goal,
    days: o.days,
    goalMet: o.days >= o.goal,
    streakWeeks: o.streak.throughLastWeek,
    streakSaved: o.streak.lastWeekSaved,
    accuracy,
    accuracyChange,
    bestTopic: spread ? ranked[0].topic : null,
    worstTopic: spread ? ranked[ranked.length - 1].topic : null,
    thisWeekTopic: weekTopic(addDays(o.week, 7)),
  };
}

/** The report in plain words, shared by the email and the card. */
export function reportLines(r: WeekReport): { heading: string; title: string; lines: string[] } {
  const of = `${r.days} of ${r.goal} day${r.goal === 1 ? '' : 's'}`;
  const title = r.goalMet ? `Goal met · ${of}` : of;
  const lines: string[] = [];
  lines.push(
    r.streakWeeks > 0
      ? `${r.streakWeeks}-week streak${r.streakSaved ? ' · streak saved: one missed week in four is covered' : ''}`
      : 'A new streak starts this week',
  );
  if (r.accuracy === null) {
    lines.push('No predictions last week');
  } else {
    const c = r.accuracyChange;
    const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
    const change = c === null ? '' : c > 0 ? `, up ${pts(c)}` : c < 0 ? `, down ${pts(-c)}` : ', same as the week before';
    lines.push(`Accuracy ${r.accuracy}%${change}`);
  }
  if (r.bestTopic && r.worstTopic) {
    lines.push(`Best on ${TOPIC_LABELS[r.bestTopic]}; hardest was ${TOPIC_LABELS[r.worstTopic]}`);
  }
  lines.push(`This week: ${TOPIC_LABELS[r.thisWeekTopic]}`);
  return { heading: `Your week of ${weekLabel(r.week)}`, title, lines };
}
```

- [ ] **Step 5: The email**

Create `src/lib/week/email.ts`:

```ts
/**
 * The Monday report as an email: one button to today's prediction, and a way out in one click
 * (RFC 8058 List-Unsubscribe headers for mail apps, and a plain link in the footer).
 */
import { escapeHtml as e, type OutgoingEmail } from '@/lib/server/mailer';
import { reportLines, type WeekReport } from './report';

export function weekReportEmail(o: {
  to: string;
  firstName: string;
  report: WeekReport;
  openUrl: string;
  /** The page with the "Stop the Monday emails" button. */
  unsubscribeUrl: string;
  /** The address mail apps POST to for one-click unsubscribe. */
  oneClickUrl: string;
}): OutgoingEmail {
  const { heading, title, lines } = reportLines(o.report);
  const name = o.firstName.trim();
  const hi = name ? `Hi ${name},` : 'Hi,';
  const text = [
    hi,
    '',
    `${heading}: ${title}`,
    ...lines.map((l) => `· ${l}`),
    '',
    `Open today's prediction: ${o.openUrl}`,
    '',
    `You get this because you played ProcessX last week. Stop these emails: ${o.unsubscribeUrl}`,
  ].join('\n');
  const items = lines
    .map((l) => `<tr><td style="font-size:15px;line-height:1.5;color:#3a4250;padding:2px 0">${e(l)}</td></tr>`)
    .join('\n');
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#14181f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:16px;padding:28px">
<tr><td style="font-size:14px;color:#6b7280;padding-bottom:6px">${e(hi)}</td></tr>
<tr><td style="font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#1f6feb;padding-bottom:4px">${e(heading)}</td></tr>
<tr><td style="font-size:22px;font-weight:600;padding-bottom:12px">${e(title)}</td></tr>
${items}
<tr><td style="padding:20px 0"><a href="${e(o.openUrl)}" style="display:inline-block;background:#1f6feb;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px">Open today&#39;s prediction</a></td></tr>
<tr><td style="font-size:12px;line-height:1.5;color:#6b7280">You get this because you played ProcessX last week. <a href="${e(o.unsubscribeUrl)}" style="color:#6b7280">Stop these emails</a>, or switch them off on the Me page.</td></tr>
</table></td></tr></table></body></html>`;
  return {
    to: o.to,
    subject: `Your ProcessX week: ${title}`,
    text,
    html,
    headers: {
      'List-Unsubscribe': `<${o.oneClickUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}
```

- [ ] **Step 6: The signed unsubscribe link**

Create `src/lib/week/unsubscribe.ts`:

```ts
/**
 * Unsubscribe links work without signing in, so each carries an HMAC of the user id made with the
 * deployment's BETTER_AUTH_SECRET. Without the secret nobody can make a link for someone else.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export function unsubscribeToken(userId: string, secret: string): string {
  return createHmac('sha256', secret).update(`processx-unsubscribe:v1:${userId}`).digest('base64url');
}

export function verifyUnsubscribe(userId: string, token: string, secret: string): boolean {
  if (!userId || !token || secret.length < 32) return false;
  const want = Buffer.from(unsubscribeToken(userId, secret));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function unsubscribeUrls(base: string, userId: string, secret: string): { page: string; oneClick: string } {
  const t = unsubscribeToken(userId, secret);
  const make = (path: string) => {
    const u = new URL(path, base);
    u.searchParams.set('u', userId);
    u.searchParams.set('t', t);
    return u.toString();
  };
  return { page: make('/unsubscribe'), oneClick: make('/api/week/unsubscribe') };
}
```

- [ ] **Step 7: The share card's numbers**

Create `src/lib/week/card.ts`:

```ts
/**
 * "Share my week": the picture is drawn from a few numbers in its address. No name, no answers.
 * Anything out of range is refused, so the picture route never draws nonsense.
 */
import type { WeekReport } from './report';
import { dayOfWeek, isDayKey, isGoal, weekLabel, type WeekGoal } from './rules';

export interface CardParams {
  week: string;
  days: number;
  goal: WeekGoal;
  streak: number;
  accuracy: number | null;
}

export function cardParamsOf(r: WeekReport): CardParams {
  return { week: r.week, days: r.days, goal: r.goal, streak: r.streakWeeks, accuracy: r.accuracy };
}

export function cardQuery(p: CardParams): string {
  const q = new URLSearchParams({ w: p.week, d: String(p.days), g: String(p.goal), s: String(p.streak) });
  if (p.accuracy !== null) q.set('a', String(p.accuracy));
  return q.toString();
}

const int = (v: string | null, lo: number, hi: number): number | null => {
  if (v === null || !/^\d{1,3}$/.test(v)) return null;
  const n = Number(v);
  return n >= lo && n <= hi ? n : null;
};

export function parseCardParams(q: URLSearchParams): CardParams | null {
  const week = q.get('w') ?? '';
  if (!isDayKey(week) || dayOfWeek(week) !== 0) return null;
  const days = int(q.get('d'), 0, 7);
  const goal = int(q.get('g'), 1, 5);
  const streak = int(q.get('s'), 0, 520);
  const rawA = q.get('a');
  const accuracy = rawA === null ? null : int(rawA, 0, 100);
  if (days === null || goal === null || !isGoal(goal) || streak === null) return null;
  if (rawA !== null && accuracy === null) return null;
  return { week, days, goal, streak, accuracy };
}

export function shareWeekText(p: CardParams, url: string): string {
  const parts = [`${p.days} of ${p.goal} day${p.goal === 1 ? '' : 's'}`];
  if (p.streak > 0) parts.push(`${p.streak}-week streak`);
  if (p.accuracy !== null) parts.push(`accuracy ${p.accuracy}%`);
  return `My ProcessX week of ${weekLabel(p.week)}: ${parts.join(' · ')}\n${url}`;
}
```

- [ ] **Step 8: Run to see it pass**

Run: `npm run validate:week`, then `npm run validate:accounts` (the mailer change must not break the sign-in email checks).
Expected: `14 weekly loop checks passed.`; accounts pure checks still pass.

- [ ] **Step 9: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/week src/lib/server/mailer.ts scripts/validate-week.ts
git add src/lib/week src/lib/server/mailer.ts scripts/validate-week.ts
git commit -m "Weekly loop: the Monday report, its email with one-click unsubscribe, and the share card numbers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Notification rules and the plant alarm check

**Files:**
- Create: `src/lib/week/notify.ts`, `src/lib/week/plantAlarm.ts`
- Modify: `scripts/validate-week.ts`

**Interfaces:**
- Consumes: `dayOfWeek`, `WeekGoal` (Task 1); `catchUp`, `LivingClock`, `LivingPlantSave`, `AwayAlarm` (`src/lib/plant/living.ts`); `TankSimState` (`src/lib/plant/tanks.ts`).
- Produces:
  - `notify.ts`: `type PushKind = 'streak' | 'alarm'`; `interface PushMessage { title: string; body: string; url: string; tag: PushKind }`; `interface PushPrefs { streak: boolean; alarm: boolean }`; `streakAtRisk(o: { today: string; goal: WeekGoal; daysThisWeek: number; playedToday: boolean; streakWeeks: number; sentThisWeek: boolean }): boolean`; `pickNotification(o: { today: string; lastSentDay: string | null; prefs: PushPrefs; streakRisk: boolean; newAlarm: boolean }): PushKind | null`; `streakMessage(o: { needed: number; streakWeeks: number }): PushMessage`; `alarmMessage(o: { tag: string; kind: string }): PushMessage`; `allowedPushEndpoint(raw: string): boolean`.
  - `plantAlarm.ts`: `newAlarmSince(save: LivingPlantSave, nowMs: number, seenMs: number): AwayAlarm | null` (never changes `save`).

- [ ] **Step 1: Write the failing checks**

Append to `scripts/validate-week.ts` before the final `console.log` (imports to the top):

```ts
import { buildLivingSave, localDayKey, upsetsForDay } from '../src/lib/plant/living';
import { BASELINE_PLANT_INPUT } from '../src/lib/plant/schema';
import { createTankSim } from '../src/lib/plant/tanks';
import { alarmMessage, allowedPushEndpoint, pickNotification, streakAtRisk, streakMessage } from '../src/lib/week/notify';
import { newAlarmSince } from '../src/lib/week/plantAlarm';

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
```

- [ ] **Step 2: Run to see it fail**

Run: `npm run validate:week`
Expected: FAIL, `Cannot find module '../src/lib/week/notify'`.

- [ ] **Step 3: The notification rules**

Create `src/lib/week/notify.ts`:

```ts
/**
 * Notifications carry real news only: a streak about to be lost, or a real alarm on the student's
 * plant. At most one a day; the streak (time-bound, once a week) goes before an alarm. Pure.
 */
import { dayOfWeek, type WeekGoal } from './rules';

export type PushKind = 'streak' | 'alarm';

export interface PushMessage {
  title: string;
  body: string;
  /** Same-site path the notification opens. */
  url: string;
  tag: PushKind;
}

export interface PushPrefs {
  streak: boolean;
  alarm: boolean;
}

const SATURDAY = 5;

/**
 * Saturday (the daily job runs at 07:00 UTC), at least one week of streak to lose, this week's goal
 * not met yet and still reachable with the days left, and not sent already this week.
 */
export function streakAtRisk(o: {
  today: string;
  goal: WeekGoal;
  daysThisWeek: number;
  playedToday: boolean;
  streakWeeks: number;
  sentThisWeek: boolean;
}): boolean {
  if (o.sentThisWeek || o.streakWeeks < 1) return false;
  const dow = dayOfWeek(o.today);
  if (dow !== SATURDAY) return false;
  const needed = o.goal - o.daysThisWeek;
  if (needed <= 0) return false;
  const daysLeft = 7 - dow - (o.playedToday ? 1 : 0);
  return needed <= daysLeft;
}

export function pickNotification(o: {
  today: string;
  lastSentDay: string | null;
  prefs: PushPrefs;
  streakRisk: boolean;
  newAlarm: boolean;
}): PushKind | null {
  if (o.lastSentDay === o.today) return null;
  if (o.prefs.streak && o.streakRisk) return 'streak';
  if (o.prefs.alarm && o.newAlarm) return 'alarm';
  return null;
}

export function streakMessage(o: { needed: number; streakWeeks: number }): PushMessage {
  return {
    title: 'Your streak is at risk',
    body: `${o.needed} more day${o.needed === 1 ? '' : 's'} by Sunday keeps your ${o.streakWeeks}-week streak. Today's prediction takes 3 minutes.`,
    url: '/predict?from=push',
    tag: 'streak',
  };
}

const ALARM_WORDS: Record<string, string> = {
  LAHH: 'level very high',
  LAH: 'level high',
  LAL: 'level low',
  LALL: 'level very low',
  TAH: 'temperature high',
};

export function alarmMessage(o: { tag: string; kind: string }): PushMessage {
  const words = ALARM_WORDS[o.kind];
  return {
    title: 'Alarm on your plant',
    body: `${o.tag}${words ? ` (${words})` : ''} went off while you were away. Open your plant to see what happened.`,
    url: '/plant?from=push',
    tag: 'alarm',
  };
}

/** Browsers' push services. The server only ever posts to these. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export function allowedPushEndpoint(raw: string): boolean {
  if (raw.length > 1000) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.port === '' && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}
```

- [ ] **Step 4: The plant alarm check**

Create `src/lib/week/plantAlarm.ts`:

```ts
/**
 * Server only (it loads the tank simulator): did the student's living plant raise a new alarm since
 * they last left it and since the last alarm notification? Runs the stored copy forward to now with
 * the same catch-up the plant page uses, so the alarm is the one they will see when they open it.
 */
import { catchUp, type AwayAlarm, type LivingClock, type LivingPlantSave } from '@/lib/plant/living';
import type { TankSimState } from '@/lib/plant/tanks';

export function newAlarmSince(save: LivingPlantSave, nowMs: number, seenMs: number): AwayAlarm | null {
  const after = Math.max(seenMs, save.savedAtMs);
  if (!(nowMs > after)) return null;
  const sim = structuredClone(save.sim) as TankSimState;
  const clock: LivingClock = { clockEpochMs: save.clockEpochMs, tzOffsetMin: save.tzOffsetMin, held: { ...save.held } };
  const report = catchUp(sim, clock, nowMs);
  return report.alarms.find((a) => a.raisedMs > after) ?? null;
}
```

- [ ] **Step 5: Run to see it pass**

Run: `npm run validate:week && npm run validate:living`
Expected: `19 weekly loop checks passed.`; living checks unchanged.

- [ ] **Step 6: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/week scripts/validate-week.ts
git add src/lib/week/notify.ts src/lib/week/plantAlarm.ts scripts/validate-week.ts
git commit -m "Weekly loop: streak-at-risk and plant-alarm notification rules, one a day at most

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Played days, settings and the week summary

**Files:**
- Create: `db/migrations/0006_week.sql`, `src/lib/week/types.ts`, `src/lib/server/weekStore.ts`, `src/app/api/account/week/route.ts`
- Modify: `src/app/api/predict/route.ts`, `src/app/api/account/shift/route.ts`, `src/app/api/events/route.ts`, `src/app/api/account/export/route.ts`, `scripts/validate-accounts.ts`, `scripts/validate-week.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2; `requireAccount`, `json` (`accountRoute.ts`); `getPool` (`db.ts`); `readJsonWithLimit`; `isPlaceholderEmail` (`auth.ts`).
- Produces:
  - `types.ts`: `interface WeekSettings { goal: WeekGoal; goalAsked: boolean; emailReport: boolean; pushStreak: boolean; pushAlarm: boolean }`, `DEFAULT_SETTINGS`, `interface WeekSummary { today; week; days; playedToday; playedDays; goal; streak: Streak; askGoal; report: WeekReport | null; settings: WeekSettings; hasEmail: boolean; pushKey: string | null }`.
  - `weekStore.ts`: `recordPlayedDay(db: Pool, userId: string, day: string, source: PlaySource): Promise<void>` (never throws); `readSettings(db: Pool, userId: string): Promise<WeekSettings>`; `saveSettings(db: Pool, userId: string, patch: Partial<WeekSettings>, today: string): Promise<WeekSettings>`; `loadTallies(db: Pool, userId: string, today: string, fallback: WeekGoal): Promise<{ tallies: WeekTally[]; days: string[] }>`; `reportFor(db: Pool, userId: string, week: string, tallies: WeekTally[]): Promise<WeekReport | null>`; `weekSummary(db: Pool, userId: string, today: string, extras: { hasEmail: boolean; pushKey: string | null }): Promise<WeekSummary>`.
  - `GET /api/account/week` → `WeekSummary`; `PUT /api/account/week` body `Partial<WeekSettings>` (strict) → `{ settings: WeekSettings }`.

- [ ] **Step 1: Write the failing checks**

Append to `scripts/validate-week.ts` before the final `console.log`:

```ts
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

  await admin.end();
  await closePool();
}
```

- [ ] **Step 2: Run to see it fail**

Start the test database, then run: `TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:week`
Expected: FAIL, `Cannot find module '../src/lib/server/weekStore'`.

- [ ] **Step 3: The tables**

Create `db/migrations/0006_week.sql`:

```sql
-- Phase 3 piece 4: the weekly loop. Every row belongs to one user and goes when the user is deleted.

-- A day that counts toward the weekly goal: Daily Predict saved, a shift of the day scored, or a
-- walkthrough finished, while signed in.
create table if not exists px_played_day (
  user_id text not null references "user" ("id") on delete cascade,
  day date not null,
  source text not null check (source in ('predict', 'shift', 'walkthrough')),
  primary key (user_id, day, source)
);
create index if not exists px_played_day_day_idx on px_played_day (day);

-- The goal each week was played against: fixed when the week's first day is played, and when the
-- student changes it during that week, so a new goal never rewrites past weeks.
create table if not exists px_week_goal (
  user_id text not null references "user" ("id") on delete cascade,
  week date not null,
  goal smallint not null check (goal in (1, 3, 5)),
  primary key (user_id, week)
);

-- The student's choices. No row means the defaults.
create table if not exists px_week_settings (
  user_id text primary key references "user" ("id") on delete cascade,
  goal smallint not null default 3 check (goal in (1, 3, 5)),
  goal_asked boolean not null default false,
  email_report boolean not null default true,
  push_streak boolean not null default true,
  push_alarm boolean not null default true,
  -- Plant clock ms of the last alarm a notification was sent for.
  alarm_seen_ms bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- Devices with notifications switched on. An endpoint belongs to whoever subscribed it last.
create table if not exists px_push_sub (
  endpoint text primary key check (char_length(endpoint) <= 1000),
  user_id text not null references "user" ("id") on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists px_push_sub_user_idx on px_push_sub (user_id);

-- Notifications sent. The primary key is the cap: one a day per person.
create table if not exists px_push_log (
  user_id text not null references "user" ("id") on delete cascade,
  day date not null,
  kind text not null check (kind in ('streak', 'alarm')),
  sent_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- The Monday report send log: claimed before sending, so a report never goes twice.
create table if not exists px_report_send (
  user_id text not null references "user" ("id") on delete cascade,
  week date not null,
  status text not null check (status in ('sending', 'sent', 'failed', 'skipped')),
  attempts smallint not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, week)
);
```

- [ ] **Step 4: Shared types**

Create `src/lib/week/types.ts`:

```ts
/** What the week route returns and accepts; shared by the server, Home and Me. */
import type { WeekReport } from './report';
import { DEFAULT_GOAL, type Streak, type WeekGoal } from './rules';

export interface WeekSettings {
  goal: WeekGoal;
  goalAsked: boolean;
  emailReport: boolean;
  pushStreak: boolean;
  pushAlarm: boolean;
}

export const DEFAULT_SETTINGS: WeekSettings = {
  goal: DEFAULT_GOAL,
  goalAsked: false,
  emailReport: true,
  pushStreak: true,
  pushAlarm: true,
};

export interface WeekSummary {
  today: string;
  /** This week's Monday. */
  week: string;
  /** Days played this week. */
  days: number;
  playedToday: boolean;
  /** Days played in total (two years back). */
  playedDays: number;
  /** This week's goal. */
  goal: WeekGoal;
  streak: Streak;
  askGoal: boolean;
  /** Last week's report, if they played last week. */
  report: WeekReport | null;
  settings: WeekSettings;
  /** False for passkey-only accounts: no Monday email to offer. */
  hasEmail: boolean;
  /** VAPID public key when push is set up on this deployment. */
  pushKey: string | null;
}
```

- [ ] **Step 5: The store**

Create `src/lib/server/weekStore.ts`:

```ts
/**
 * The weekly loop's data: played days, the goal each week started with, the student's settings,
 * and the summary Home and Me show. Every function takes the pool, so routes, the daily job and the
 * checks share them.
 */
import type { Pool } from 'pg';
import type { Band } from '@/lib/predict/types';
import { buildWeekReport, type WeekReport } from '@/lib/week/report';
import {
  addDays,
  computeStreak,
  DEFAULT_GOAL,
  isGoal,
  shouldAskGoal,
  tallyWeeks,
  weekOf,
  type PlaySource,
  type WeekGoal,
  type WeekTally,
} from '@/lib/week/rules';
import { DEFAULT_SETTINGS, type WeekSettings, type WeekSummary } from '@/lib/week/types';

/** Records that a day counted. Never throws: the thing the student finished must still save. */
export async function recordPlayedDay(db: Pool, userId: string, day: string, source: PlaySource): Promise<void> {
  try {
    await db.query('insert into px_played_day (user_id, day, source) values ($1, $2::date, $3) on conflict do nothing', [
      userId,
      day,
      source,
    ]);
    await db.query(
      `insert into px_week_goal (user_id, week, goal)
       values ($1, $2::date, coalesce((select goal from px_week_settings where user_id = $1), $3))
       on conflict (user_id, week) do nothing`,
      [userId, weekOf(day), DEFAULT_GOAL],
    );
  } catch (err) {
    console.error('[week] could not record a played day', (err as Error).message);
  }
}

export async function readSettings(db: Pool, userId: string): Promise<WeekSettings> {
  const { rows } = await db.query<{
    goal: number;
    goal_asked: boolean;
    email_report: boolean;
    push_streak: boolean;
    push_alarm: boolean;
  }>('select goal, goal_asked, email_report, push_streak, push_alarm from px_week_settings where user_id = $1', [userId]);
  const r = rows[0];
  if (!r) return { ...DEFAULT_SETTINGS };
  return {
    goal: isGoal(r.goal) ? r.goal : DEFAULT_GOAL,
    goalAsked: r.goal_asked,
    emailReport: r.email_report,
    pushStreak: r.push_streak,
    pushAlarm: r.push_alarm,
  };
}

/** A new goal also becomes this week's goal; past weeks keep theirs. */
export async function saveSettings(
  db: Pool,
  userId: string,
  patch: Partial<WeekSettings>,
  today: string,
): Promise<WeekSettings> {
  const next: WeekSettings = { ...(await readSettings(db, userId)), ...patch };
  await db.query(
    `insert into px_week_settings (user_id, goal, goal_asked, email_report, push_streak, push_alarm, updated_at)
     values ($1, $2, $3, $4, $5, $6, now())
     on conflict (user_id) do update set goal = excluded.goal, goal_asked = excluded.goal_asked,
       email_report = excluded.email_report, push_streak = excluded.push_streak,
       push_alarm = excluded.push_alarm, updated_at = now()`,
    [userId, next.goal, next.goalAsked, next.emailReport, next.pushStreak, next.pushAlarm],
  );
  if (patch.goal !== undefined) {
    await db.query(
      `insert into px_week_goal (user_id, week, goal) values ($1, $2::date, $3)
       on conflict (user_id, week) do update set goal = excluded.goal`,
      [userId, weekOf(today), next.goal],
    );
  }
  return next;
}

/** Every played day and each week's goal, two years back, as tallies. */
export async function loadTallies(
  db: Pool,
  userId: string,
  today: string,
  fallback: WeekGoal,
): Promise<{ tallies: WeekTally[]; days: string[] }> {
  const since = addDays(weekOf(today), -728);
  const [d, g] = await Promise.all([
    db.query<{ day: string }>(
      `select distinct to_char(day, 'YYYY-MM-DD') as day from px_played_day
       where user_id = $1 and day >= $2::date order by day`,
      [userId, since],
    ),
    db.query<{ week: string; goal: number }>(
      `select to_char(week, 'YYYY-MM-DD') as week, goal from px_week_goal where user_id = $1 and week >= $2::date`,
      [userId, since],
    ),
  ]);
  const days = d.rows.map((r) => r.day);
  const goals = Object.fromEntries(g.rows.map((r) => [r.week, r.goal]));
  return { days, tallies: tallyWeeks(days, goals, fallback) };
}

/** The report on `week` (a Monday), or null if they did not play that week. */
export async function reportFor(db: Pool, userId: string, week: string, tallies: WeekTally[]): Promise<WeekReport | null> {
  const t = tallies.find((x) => x.week === week);
  if (!t) return null;
  const { rows } = await db.query<{ day: string; band: string }>(
    `select to_char(day, 'YYYY-MM-DD') as day, band from px_predict_result
     where user_id = $1 and day >= $2::date and day <= $3::date order by day, q_index`,
    [userId, addDays(week, -21), addDays(week, 6)],
  );
  return buildWeekReport({
    week,
    goal: t.goal,
    days: t.days,
    streak: computeStreak(tallies, addDays(week, 7)),
    results: rows.map((r) => ({ day: r.day, band: r.band as Band })),
  });
}

export async function weekSummary(
  db: Pool,
  userId: string,
  today: string,
  extras: { hasEmail: boolean; pushKey: string | null },
): Promise<WeekSummary> {
  const settings = await readSettings(db, userId);
  const { tallies, days } = await loadTallies(db, userId, today, settings.goal);
  const week = weekOf(today);
  const current = tallies.find((t) => t.week === week);
  return {
    today,
    week,
    days: current?.days ?? 0,
    playedToday: days.includes(today),
    playedDays: days.length,
    goal: current?.goal ?? settings.goal,
    streak: computeStreak(tallies, week),
    askGoal: shouldAskGoal({ goalAsked: settings.goalAsked, playedDays: days.length }),
    report: await reportFor(db, userId, addDays(week, -7), tallies),
    settings,
    hasEmail: extras.hasEmail,
    pushKey: extras.pushKey,
  };
}
```

- [ ] **Step 6: The week route**

Create `src/app/api/account/week/route.ts`:

```ts
/** GET: this week, the streak, last week's report and the settings. PUT: change the settings. */
import { z } from 'zod';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { isPlaceholderEmail } from '@/lib/server/auth';
import { readJsonWithLimit } from '@/lib/server/validation';
import { saveSettings, weekSummary } from '@/lib/server/weekStore';
import { dayKeyOf } from '@/lib/week/rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PatchSchema = z.strictObject({
  goal: z.union([z.literal(1), z.literal(3), z.literal(5)]).optional(),
  goalAsked: z.boolean().optional(),
  emailReport: z.boolean().optional(),
  pushStreak: z.boolean().optional(),
  pushAlarm: z.boolean().optional(),
});

export async function GET(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  return json(
    await weekSummary(ctx.db, ctx.user.id, dayKeyOf(Date.now()), {
      hasEmail: !isPlaceholderEmail(ctx.user.email),
      pushKey: null,
    }),
  );
}

export async function PUT(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 500);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = PatchSchema.safeParse(body.data);
  if (!parsed.success || Object.keys(parsed.data).length === 0) return json({ error: 'Those settings do not look right.' }, 400);
  return json({ settings: await saveSettings(ctx.db, ctx.user.id, parsed.data, dayKeyOf(Date.now())) });
}
```

- [ ] **Step 7: Count the days where they are finished**

1. In `src/app/api/predict/route.ts`, add `import { recordPlayedDay } from '@/lib/server/weekStore';` with the other imports, and right after the `for (const r of graded.rows) { ... }` insert loop add:

```ts
  await recordPlayedDay(ctx.db, ctx.user.id, parsed.data.day, 'predict');
```

2. In `src/app/api/account/shift/route.ts`, add `import { recordPlayedDay } from '@/lib/server/weekStore';` and, right after the `insert into px_active_day` query in `PUT`, add:

```ts
  await recordPlayedDay(ctx.db, ctx.user.id, day, 'shift');
```

3. In `src/app/api/events/route.ts`, add the imports `import { recordPlayedDay } from '@/lib/server/weekStore';` and `import { dayKeyOf } from '@/lib/week/rules';`, and replace the final `return NO_CONTENT();` with:

```ts
  if (user && parsed.data.name === 'walkthrough_complete') {
    // A walkthrough is finished on the device only; with a session it also counts toward the week.
    await recordPlayedDay(db, user.id, dayKeyOf(Date.now()), 'walkthrough');
  }
  return NO_CONTENT();
```

- [ ] **Step 8: Export the new tables**

Replace `src/app/api/account/export/route.ts` with:

```ts
/** Everything ProcessX keeps about the signed-in person, as one JSON download. */
import { isPlaceholderEmail } from '@/lib/server/auth';
import { json, requireAccount } from '@/lib/server/accountRoute';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const { db, user } = ctx;
  const [
    u,
    accounts,
    passkeys,
    sessions,
    progress,
    plants,
    days,
    living,
    shifts,
    predicts,
    played,
    weekGoals,
    weekSettings,
    pushDevices,
    pushSent,
    reports,
  ] = await Promise.all([
    db.query('select id, name, email, image, "createdAt" from "user" where id = $1', [user.id]),
    db.query('select "providerId", "createdAt" from account where "userId" = $1 order by "createdAt"', [user.id]),
    db.query(
      'select name, "deviceType", "backedUp", "createdAt" from passkey where "userId" = $1 order by "createdAt"',
      [user.id],
    ),
    db.query(
      'select "createdAt", "expiresAt", "userAgent" from session where "userId" = $1 order by "createdAt"',
      [user.id],
    ),
    db.query('select data, updated_at from px_progress where user_id = $1', [user.id]),
    db.query(
      'select id, name, input, created_at, updated_at from px_saved_plant where user_id = $1 order by created_at',
      [user.id],
    ),
    db.query(`select to_char(day, 'YYYY-MM-DD') as day from px_active_day where user_id = $1 order by day`, [
      user.id,
    ]),
    db.query('select data, updated_at from px_living_plant where user_id = $1', [user.id]),
    db.query(
      `select to_char(day, 'YYYY-MM-DD') as day, shift_id, score from px_shift_score where user_id = $1 order by day`,
      [user.id],
    ),
    db.query(
      `select to_char(day, 'YYYY-MM-DD') as day, q_index, template_id, value, guess, truth, band, confidence, created_at from px_predict_result where user_id = $1 order by day, q_index`,
      [user.id],
    ),
    db.query(
      `select to_char(day, 'YYYY-MM-DD') as day, source from px_played_day where user_id = $1 order by day, source`,
      [user.id],
    ),
    db.query(`select to_char(week, 'YYYY-MM-DD') as week, goal from px_week_goal where user_id = $1 order by week`, [
      user.id,
    ]),
    db.query(
      'select goal, goal_asked, email_report, push_streak, push_alarm, updated_at from px_week_settings where user_id = $1',
      [user.id],
    ),
    // The push address itself works like a key, so only when each device was added is exported.
    db.query('select created_at from px_push_sub where user_id = $1 order by created_at', [user.id]),
    db.query(
      `select to_char(day, 'YYYY-MM-DD') as day, kind, sent_at from px_push_log where user_id = $1 order by day`,
      [user.id],
    ),
    db.query(
      `select to_char(week, 'YYYY-MM-DD') as week, status, attempts, updated_at from px_report_send where user_id = $1 order by week`,
      [user.id],
    ),
  ]);
  const me = u.rows[0];
  if (!me) return json({ error: 'Please sign in.' }, 401);
  const out = {
    exportedAt: new Date().toISOString(),
    about:
      'Everything ProcessX stores about you. Voice recordings are never stored. Sign-in secrets (tokens, passkey keys) are left out on purpose.',
    user: {
      id: me.id,
      name: me.name,
      email: isPlaceholderEmail(me.email) ? null : me.email,
      image: me.image,
      createdAt: me.createdAt,
    },
    signInMethods: accounts.rows.map((a) => ({
      method: a.providerId === 'credential' ? 'email' : a.providerId,
      addedAt: a.createdAt,
    })),
    passkeys: passkeys.rows,
    sessions: sessions.rows,
    progress: progress.rows[0] ?? null,
    savedPlants: plants.rows,
    activeDays: days.rows.map((d) => d.day),
    livingPlant: living.rows[0] ?? null,
    shiftScores: shifts.rows,
    dailyPredict: predicts.rows,
    weeklyLoop: {
      playedDays: played.rows,
      weekGoals: weekGoals.rows,
      settings: weekSettings.rows[0] ?? null,
      notificationDevices: pushDevices.rows,
      notificationsSent: pushSent.rows,
      mondayReports: reports.rows,
    },
  };
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(out, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="processx-my-data-${day}.json"`,
      'Cache-Control': 'no-store',
    },
  });
}
```

- [ ] **Step 9: The accounts check covers the new tables**

In `scripts/validate-accounts.ts`:

1. In the export check, add `weeklyLoop: { playedDays: Array<{ source: string }> };` to the type passed to `JSON.parse(text) as { ... }`, and after `assert.ok(Array.isArray(data.dailyPredict), ...)` add:

```ts
  assert.ok(data.weeklyLoop.playedDays.some((d) => d.source === 'shift'), 'the scored shift counted as a played day');
```

2. In the deletion check, add these entries to the `[table, col]` list after `['px_shift_score', 'user_id'],`:

```ts
    ['px_predict_result', 'user_id'],
    ['px_played_day', 'user_id'],
    ['px_week_goal', 'user_id'],
    ['px_week_settings', 'user_id'],
    ['px_push_sub', 'user_id'],
    ['px_push_log', 'user_id'],
    ['px_report_send', 'user_id'],
```

- [ ] **Step 10: Run to see it pass**

With the test database up:

```bash
npm run validate:week
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:week
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:accounts
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:predict
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:events
```

Expected: `19 weekly loop checks passed.`, then `23 weekly loop checks passed.` (one `[week] could not record a played day` line from the unknown-user case is expected); accounts, predict and events pass with migration 0006.

- [ ] **Step 11: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/week src/lib/server/weekStore.ts src/app/api scripts/validate-week.ts scripts/validate-accounts.ts
git add db/migrations/0006_week.sql src/lib/week/types.ts src/lib/server/weekStore.ts src/app/api/account/week src/app/api/predict/route.ts src/app/api/account/shift/route.ts src/app/api/events/route.ts src/app/api/account/export/route.ts scripts/validate-week.ts scripts/validate-accounts.ts
git commit -m "Weekly loop: played days from Daily Predict, shifts and walkthroughs; the week summary and settings; export

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Web push: the library, devices, the service worker and the browser side

**Files:**
- Create: `src/lib/server/push.ts`, `src/app/api/account/push/route.ts`, `src/lib/week/pushClient.ts`
- Modify: `package.json`, `package-lock.json` (via npm), `src/lib/server/weekStore.ts`, `src/app/api/account/week/route.ts`, `public/sw.js`, `scripts/validate-week.ts`

**Interfaces:**
- Consumes: `PushMessage`, `allowedPushEndpoint` (Task 3); `requireAccount`, `json`; `readJsonWithLimit`; `track` (`src/lib/analytics/track.ts`); `currentInstallPlatform` (`src/lib/frontDoor/install.ts`).
- Produces:
  - `push.ts`: `interface PushTarget { endpoint: string; p256dh: string; auth: string }`; `vapidPublicKey(): string | null`; `pushConfigured(): boolean`; `sendPush(target: PushTarget, message: PushMessage): Promise<'sent' | 'gone' | 'failed'>`; `capturePushesForTests(outbox: Array<{ target: PushTarget; message: PushMessage }> | null, goneEndpoints?: string[]): void`.
  - `weekStore.ts`: `interface PushSubscriptionInput { endpoint: string; keys: { p256dh: string; auth: string } }`; `savePushSubscription(db: Pool, userId: string, sub: PushSubscriptionInput): Promise<void>`; `removePushSubscription(db: Pool, userId: string, endpoint: string): Promise<void>`.
  - `POST /api/account/push` body `PushSubscriptionInput` → `{ ok: true }`; `DELETE /api/account/push` body `{ endpoint }` → `{ ok: true }`.
  - `pushClient.ts`: `type PushAvailability = 'ready' | 'needs-install' | 'unsupported'`; `pushAvailability(): PushAvailability`; `pushSubscribedHere(): Promise<boolean>`; `enablePush(publicKey: string, source: 'me' | 'week-card'): Promise<'on' | 'denied' | 'unavailable'>`; `disablePush(): Promise<void>`.
  - `GET /api/account/week` now returns `pushKey` when VAPID keys are set.

- [ ] **Step 1: Add the dependency**

This adds a new runtime dependency (`web-push`, MIT, no native code) and its types:

```bash
npm install web-push@^3.6.7
npm install -D @types/web-push@^3.6.4
```

Expected: `package.json` gains `"web-push": "^3.6.7"` under `dependencies` and `"@types/web-push": "^3.6.4"` under `devDependencies`; `package-lock.json` updates.

- [ ] **Step 2: Write the failing check**

In `scripts/validate-week.ts`, add `const pushRoute = await import('../src/app/api/account/push/route');` after the `weekRoute` import inside the `if (TEST_DB)` block, and insert before `await admin.end();`:

```ts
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
```

- [ ] **Step 3: Run to see it fail**

Run: `TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:week`
Expected: FAIL, `Cannot find module '../src/app/api/account/push/route'`.

- [ ] **Step 4: Store devices**

Append to `src/lib/server/weekStore.ts`:

```ts
export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** A device belongs to whoever switched notifications on last (a shared phone changes hands). */
export async function savePushSubscription(db: Pool, userId: string, sub: PushSubscriptionInput): Promise<void> {
  await db.query(
    `insert into px_push_sub (endpoint, user_id, p256dh, auth) values ($1, $2, $3, $4)
     on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh,
       auth = excluded.auth, created_at = now()`,
    [sub.endpoint, userId, sub.keys.p256dh, sub.keys.auth],
  );
}

export async function removePushSubscription(db: Pool, userId: string, endpoint: string): Promise<void> {
  await db.query('delete from px_push_sub where endpoint = $1 and user_id = $2', [endpoint, userId]);
}
```

- [ ] **Step 5: Sending a push**

Create `src/lib/server/push.ts`:

```ts
/**
 * Web push to the devices a student switched notifications on for. The VAPID keys come from the
 * deployment's settings (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT); without them push is
 * off and Me does not offer it. web-push is imported only when a notification is actually sent.
 */
import type { PushMessage } from '@/lib/week/notify';

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export function vapidPublicKey(): string | null {
  const key = process.env.VAPID_PUBLIC_KEY?.trim();
  return key || null;
}

export function pushConfigured(): boolean {
  return Boolean(vapidPublicKey() && process.env.VAPID_PRIVATE_KEY?.trim() && process.env.VAPID_SUBJECT?.trim());
}

/** For tests: every push goes here instead of out; endpoints listed as gone answer "gone". */
let testOutbox: Array<{ target: PushTarget; message: PushMessage }> | null = null;
let testGone = new Set<string>();
export function capturePushesForTests(
  outbox: Array<{ target: PushTarget; message: PushMessage }> | null,
  goneEndpoints: string[] = [],
): void {
  testOutbox = outbox;
  testGone = new Set(goneEndpoints);
}

/** 'gone' means the browser dropped this subscription: delete it. */
export async function sendPush(target: PushTarget, message: PushMessage): Promise<'sent' | 'gone' | 'failed'> {
  if (testOutbox) {
    if (testGone.has(target.endpoint)) return 'gone';
    testOutbox.push({ target, message });
    return 'sent';
  }
  if (!pushConfigured()) return 'failed';
  const webpush = (await import('web-push')).default;
  try {
    await webpush.sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify(message),
      {
        vapidDetails: {
          subject: process.env.VAPID_SUBJECT!.trim(),
          publicKey: vapidPublicKey()!,
          privateKey: process.env.VAPID_PRIVATE_KEY!.trim(),
        },
        TTL: 12 * 3600,
        timeout: 10_000,
      },
    );
    return 'sent';
  } catch (err) {
    const code = (err as { statusCode?: number }).statusCode;
    if (code === 404 || code === 410) return 'gone';
    console.error('[push] send failed', code ?? (err as Error).message);
    return 'failed';
  }
}
```

- [ ] **Step 6: The device route**

Create `src/app/api/account/push/route.ts`:

```ts
/**
 * POST: switch notifications on for this device (its push subscription). DELETE: switch them off.
 * Only https endpoints on the browsers' own push services are accepted.
 */
import { z } from 'zod';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { readJsonWithLimit } from '@/lib/server/validation';
import { removePushSubscription, savePushSubscription } from '@/lib/server/weekStore';
import { allowedPushEndpoint } from '@/lib/week/notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Base64Url = /^[A-Za-z0-9_-]+=*$/;
const Endpoint = z.string().max(1000).refine(allowedPushEndpoint, 'Not a push service.');
const SubscribeSchema = z.object({
  endpoint: Endpoint,
  keys: z.object({
    p256dh: z.string().min(20).max(200).regex(Base64Url),
    auth: z.string().min(8).max(100).regex(Base64Url),
  }),
});
const UnsubscribeSchema = z.object({ endpoint: Endpoint });

export async function POST(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 2_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = SubscribeSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'That device does not look right.' }, 400);
  await savePushSubscription(ctx.db, ctx.user.id, parsed.data);
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 1_500);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = UnsubscribeSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'That device does not look right.' }, 400);
  await removePushSubscription(ctx.db, ctx.user.id, parsed.data.endpoint);
  return json({ ok: true });
}
```

- [ ] **Step 7: Offer the public key in the summary**

In `src/app/api/account/week/route.ts`, add `import { pushConfigured, vapidPublicKey } from '@/lib/server/push';` and replace `pushKey: null,` in `GET` with:

```ts
      pushKey: pushConfigured() ? vapidPublicKey() : null,
```

- [ ] **Step 8: The service worker shows and opens notifications**

Append to `public/sw.js`:

```js
// Notifications (sent by the daily job): only "streak at risk" and "alarm on your plant".
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' ? data.title.slice(0, 80) : 'ProcessX';
  const body = typeof data.body === 'string' ? data.body.slice(0, 240) : '';
  // Only a path on this site may be opened.
  const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/home';
  const tag = typeof data.tag === 'string' ? data.tag.slice(0, 20) : 'processx';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/home', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of windows) {
        if (new URL(w.url).origin === self.location.origin && 'focus' in w) {
          await w.focus();
          if ('navigate' in w) await w.navigate(url).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
```

- [ ] **Step 9: The browser side**

Create `src/lib/week/pushClient.ts`:

```ts
/**
 * Switching notifications on and off on this device. The service worker is registered in production
 * only (ServiceWorkerRegister), so in `next dev` push reports "unavailable". On iPhone and iPad,
 * push exists only in the installed app; Safari in a tab has no PushManager.
 */
import { track } from '@/lib/analytics/track';
import { currentInstallPlatform } from '@/lib/frontDoor/install';

export type PushAvailability = 'ready' | 'needs-install' | 'unsupported';

export function pushAvailability(): PushAvailability {
  if (typeof window === 'undefined') return 'unsupported';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ready';
  return currentInstallPlatform() === 'ios' ? 'needs-install' : 'unsupported';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration('/')) ?? null;
}

export async function pushSubscribedHere(): Promise<boolean> {
  try {
    const reg = await registration();
    return Boolean(await reg?.pushManager.getSubscription());
  } catch {
    return false;
  }
}

/** Asks the browser first (it needs the tap that called this), then registers the device. */
export async function enablePush(publicKey: string, source: 'me' | 'week-card'): Promise<'on' | 'denied' | 'unavailable'> {
  if (pushAvailability() !== 'ready') return 'unavailable';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  const reg = await registration();
  if (!reg) return 'unavailable';
  try {
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
    const body = sub.toJSON();
    const res = await fetch('/api/account/push', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: body.endpoint, keys: body.keys }),
    });
    if (!res.ok) {
      await sub.unsubscribe().catch(() => false);
      return 'unavailable';
    }
    track('push_opt_in', { source });
    return 'on';
  } catch {
    return 'unavailable';
  }
}

export async function disablePush(): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription().catch(() => null);
  if (!sub) return;
  await fetch('/api/account/push', {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: sub.endpoint }),
  }).catch(() => undefined);
  await sub.unsubscribe().catch(() => false);
  track('push_opt_out', { source: 'me' });
}
```

- [ ] **Step 10: Run to see it pass**

Run: `npm run validate:week`, then `TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:week`
Expected: `19 weekly loop checks passed.`, then `24 weekly loop checks passed.`

- [ ] **Step 11: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/week src/lib/server/push.ts src/lib/server/weekStore.ts src/app/api/account public/sw.js scripts/validate-week.ts
git add package.json package-lock.json src/lib/server/push.ts src/lib/server/weekStore.ts src/app/api/account/push src/app/api/account/week/route.ts src/lib/week/pushClient.ts public/sw.js scripts/validate-week.ts
git commit -m "Weekly loop: opt-in web push (web-push + VAPID), device route, service worker handlers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The daily job: Monday report, notifications, unsubscribing

**Files:**
- Create: `src/lib/server/weekJobs.ts`, `src/app/api/cron/daily/route.ts`, `src/app/api/week/unsubscribe/route.ts`, `src/app/unsubscribe/page.tsx`, `vercel.json`
- Modify: `scripts/validate-week.ts`

**Interfaces:**
- Consumes: Tasks 1–5; `sendEmail`, `emailConfigured` (`mailer.ts`); `authBaseUrl`, `PASSKEY_EMAIL_DOMAIN` (`auth.ts`); `parseLivingSave` (`living.ts`); `checkRateLimitDurable`, `requestClientKey` (`rateLimit.ts`).
- Produces:
  - `weekJobs.ts`: `REPORTS_PER_RUN` (400); `interface JobClock { deadlineMs?: number; clock?: () => number }`; `interface ReportRun { sent: number; failed: number; skipped: number; reason?: string }`; `sendWeeklyReports(db: Pool, nowMs: number, opts?: JobClock & { maxPerRun?: number }): Promise<ReportRun>`; `interface PushRun { sent: number; gone: number; considered: number }`; `sendDailyPushes(db: Pool, nowMs: number, opts?: JobClock): Promise<PushRun>`; `cronAuthorized(header: string | null, secret: string | undefined): boolean`.
  - `GET /api/cron/daily` (Bearer `CRON_SECRET`) → `{ day, pushes: PushRun, reports: ReportRun }`.
  - `POST /api/week/unsubscribe?u=&t=` → 303 to `/unsubscribe?done=1` (or `?bad=1`).
  - `/unsubscribe` page.

- [ ] **Step 1: Write the failing checks**

In `scripts/validate-week.ts`, insert before `await admin.end();`:

```ts
  const jobs = await import('../src/lib/server/weekJobs');
  const mailer = await import('../src/lib/server/mailer');
  const push = await import('../src/lib/server/push');
  const unsubRoute = await import('../src/app/api/week/unsubscribe/route');
  const cronRoute = await import('../src/app/api/cron/daily/route');
  process.env.GMAIL_USER = 'sender@example.com';
  process.env.GMAIL_APP_PASSWORD = 'test-app-password';
  const outbox: Array<{ to: string; subject: string; text: string; headers?: Record<string, string> }> = [];
  mailer.captureEmailsForTests(outbox as never);
  const pushes: Array<{ target: { endpoint: string }; message: { tag: string } }> = [];
  push.capturePushesForTests(pushes as never, ['https://fcm.googleapis.com/fcm/send/gone']);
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
  mailer.captureEmailsForTests(null);
  push.capturePushesForTests(null);
```

- [ ] **Step 2: Run to see it fail**

Run: `TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:week`
Expected: FAIL, `Cannot find module '../src/lib/server/weekJobs'`.

- [ ] **Step 3: The jobs**

Create `src/lib/server/weekJobs.ts`:

```ts
/**
 * What the daily cron does.
 *
 * - Notifications, every day: for each student with a device switched on, at most one a day:
 *   "streak at risk" (Saturday) before "alarm on your plant" (the stored plant caught up to now).
 * - The Monday report, Monday (Tuesday and Wednesday only finish what Monday could not send):
 *   to each student who played last week, has a real email and has not switched it off. Each send is
 *   claimed in px_report_send first, so two runs can never send the same report; a failed send is
 *   tried again on a later run, three times at most. A run sends at most REPORTS_PER_RUN, one at a
 *   time, so Gmail's ~500 a day still leaves room for sign-in links.
 */
import { timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import { parseLivingSave, type AwayAlarm } from '@/lib/plant/living';
import { weekReportEmail } from '@/lib/week/email';
import { alarmMessage, pickNotification, streakAtRisk, streakMessage } from '@/lib/week/notify';
import { newAlarmSince } from '@/lib/week/plantAlarm';
import { addDays, computeStreak, dayKeyOf, dayOfWeek, weekOf } from '@/lib/week/rules';
import { unsubscribeUrls } from '@/lib/week/unsubscribe';
import { authBaseUrl, PASSKEY_EMAIL_DOMAIN } from './auth';
import { emailConfigured, sendEmail } from './mailer';
import { sendPush, type PushTarget } from './push';
import { loadTallies, readSettings, reportFor } from './weekStore';

export const REPORTS_PER_RUN = 400;
const PAGE = 20;
const MAX_ATTEMPTS = 3;

export interface JobClock {
  /** Stop starting new sends after this wall-clock time (the function has a time limit). */
  deadlineMs?: number;
  clock?: () => number;
}

export interface ReportRun {
  sent: number;
  failed: number;
  skipped: number;
  reason?: string;
}

async function markReport(db: Pool, userId: string, week: string, status: 'sent' | 'failed' | 'skipped') {
  await db.query('update px_report_send set status = $3, updated_at = now() where user_id = $1 and week = $2::date', [
    userId,
    week,
    status,
  ]);
}

export async function sendWeeklyReports(
  db: Pool,
  nowMs: number,
  opts: JobClock & { maxPerRun?: number } = {},
): Promise<ReportRun> {
  const out: ReportRun = { sent: 0, failed: 0, skipped: 0 };
  const today = dayKeyOf(nowMs);
  if (dayOfWeek(today) > 2) return { ...out, reason: 'not a report day' };
  if (!emailConfigured()) return { ...out, reason: 'email is off' };
  const secret = process.env.BETTER_AUTH_SECRET ?? '';
  if (secret.length < 32) return { ...out, reason: 'no signing secret' };

  const week = addDays(weekOf(today), -7);
  const base = authBaseUrl();
  const max = opts.maxPerRun ?? REPORTS_PER_RUN;
  const clock = opts.clock ?? Date.now;
  const deadline = opts.deadlineMs ?? clock() + 240_000;
  const more = () => out.sent + out.failed < max && clock() < deadline;

  while (more()) {
    const { rows } = await db.query<{ id: string; name: string; email: string }>(
      `select u.id, u.name, u.email from "user" u
       where u.email not like $3
         and exists (select 1 from px_played_day p where p.user_id = u.id and p.day >= $1::date and p.day < $2::date)
         and coalesce((select s.email_report from px_week_settings s where s.user_id = u.id), true)
         and not exists (select 1 from px_report_send r where r.user_id = u.id and r.week = $1::date
                         and (r.status <> 'failed' or r.attempts >= $5))
       order by u.id limit $4`,
      [week, addDays(week, 7), `%@${PASSKEY_EMAIL_DOMAIN}`, PAGE, MAX_ATTEMPTS],
    );
    if (rows.length === 0) break;
    for (const u of rows) {
      if (!more()) break;
      const claim = await db.query(
        `insert into px_report_send (user_id, week, status) values ($1, $2::date, 'sending')
         on conflict (user_id, week) do update set status = 'sending', attempts = px_report_send.attempts + 1, updated_at = now()
           where px_report_send.status = 'failed' and px_report_send.attempts < $3
         returning user_id`,
        [u.id, week, MAX_ATTEMPTS],
      );
      if (claim.rowCount === 0) continue;
      const settings = await readSettings(db, u.id);
      const { tallies } = await loadTallies(db, u.id, today, settings.goal);
      const report = await reportFor(db, u.id, week, tallies);
      if (!report) {
        await markReport(db, u.id, week, 'skipped');
        out.skipped += 1;
        continue;
      }
      const links = unsubscribeUrls(base, u.id, secret);
      const mail = weekReportEmail({
        to: u.email,
        firstName: u.name.split(/\s+/)[0] ?? '',
        report,
        openUrl: `${base}/predict?from=report`,
        unsubscribeUrl: links.page,
        oneClickUrl: links.oneClick,
      });
      try {
        await sendEmail(mail);
        await markReport(db, u.id, week, 'sent');
        out.sent += 1;
      } catch (err) {
        console.error('[week] report email failed', (err as Error).message);
        await markReport(db, u.id, week, 'failed');
        out.failed += 1;
      }
    }
  }
  return out;
}

export interface PushRun {
  sent: number;
  gone: number;
  considered: number;
}

export async function sendDailyPushes(db: Pool, nowMs: number, opts: JobClock = {}): Promise<PushRun> {
  const out: PushRun = { sent: 0, gone: 0, considered: 0 };
  const today = dayKeyOf(nowMs);
  const week = weekOf(today);
  const clock = opts.clock ?? Date.now;
  const deadline = opts.deadlineMs ?? clock() + 90_000;
  const { rows: users } = await db.query<{ user_id: string }>(
    'select distinct user_id from px_push_sub order by user_id limit 5000',
  );
  for (const { user_id: userId } of users) {
    if (clock() >= deadline) break;
    out.considered += 1;
    const settings = await readSettings(db, userId);
    if (!settings.pushStreak && !settings.pushAlarm) continue;
    const { rows: log } = await db.query<{ last_day: string | null; streak_sent: boolean }>(
      `select to_char(max(day), 'YYYY-MM-DD') as last_day,
              coalesce(bool_or(kind = 'streak' and day >= $2::date), false) as streak_sent
       from px_push_log where user_id = $1`,
      [userId, week],
    );
    const lastSentDay = log[0]?.last_day ?? null;
    if (lastSentDay === today) continue;

    let risk = false;
    let needed = 0;
    let streakWeeks = 0;
    if (settings.pushStreak) {
      const { tallies, days } = await loadTallies(db, userId, today, settings.goal);
      const current = tallies.find((t) => t.week === week);
      const goal = current?.goal ?? settings.goal;
      const daysThisWeek = current?.days ?? 0;
      needed = goal - daysThisWeek;
      streakWeeks = computeStreak(tallies, week).throughLastWeek;
      risk = streakAtRisk({
        today,
        goal,
        daysThisWeek,
        playedToday: days.includes(today),
        streakWeeks,
        sentThisWeek: log[0]?.streak_sent ?? false,
      });
    }

    let alarm: AwayAlarm | null = null;
    if (settings.pushAlarm && !risk) {
      const { rows } = await db.query<{ data: unknown; seen: string | null }>(
        `select l.data, (select s.alarm_seen_ms from px_week_settings s where s.user_id = l.user_id)::text as seen
         from px_living_plant l where l.user_id = $1`,
        [userId],
      );
      const save = parseLivingSave(rows[0]?.data);
      if (save) alarm = newAlarmSince(save, nowMs, Number(rows[0]?.seen ?? 0));
    }

    const kind = pickNotification({
      today,
      lastSentDay,
      prefs: { streak: settings.pushStreak, alarm: settings.pushAlarm },
      streakRisk: risk,
      newAlarm: alarm !== null,
    });
    if (!kind) continue;
    // The daily cap: whoever inserts today's row sends; anyone else does nothing.
    const claim = await db.query(
      `insert into px_push_log (user_id, day, kind) values ($1, $2::date, $3)
       on conflict (user_id, day) do nothing returning user_id`,
      [userId, today, kind],
    );
    if (claim.rowCount === 0) continue;
    const message = kind === 'streak' || !alarm ? streakMessage({ needed, streakWeeks }) : alarmMessage({ tag: alarm.tag, kind: alarm.kind });
    if (kind === 'alarm' && alarm) {
      await db.query(
        `insert into px_week_settings (user_id, alarm_seen_ms) values ($1, $2)
         on conflict (user_id) do update set alarm_seen_ms = excluded.alarm_seen_ms`,
        [userId, Math.round(alarm.raisedMs)],
      );
    }
    const { rows: subs } = await db.query<PushTarget>('select endpoint, p256dh, auth from px_push_sub where user_id = $1', [
      userId,
    ]);
    for (const s of subs) {
      const result = await sendPush(s, message);
      if (result === 'sent') out.sent += 1;
      if (result === 'gone') {
        await db.query('delete from px_push_sub where endpoint = $1', [s.endpoint]);
        out.gone += 1;
      }
    }
  }
  return out;
}

/** Vercel sends `Authorization: Bearer <CRON_SECRET>` when the CRON_SECRET setting exists. */
export function cronAuthorized(header: string | null, secret: string | undefined): boolean {
  const s = (secret ?? '').trim();
  if (s.length < 16 || !header) return false;
  const want = Buffer.from(`Bearer ${s}`);
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}
```

- [ ] **Step 4: The cron route and its schedule**

Create `src/app/api/cron/daily/route.ts`:

```ts
/**
 * The one daily job (Vercel Hobby allows one cron a day): notifications first, then the Monday
 * report. Only Vercel's cron, which sends the CRON_SECRET, may run it.
 */
import { json } from '@/lib/server/accountRoute';
import { getPool } from '@/lib/server/db';
import { cronAuthorized, sendDailyPushes, sendWeeklyReports } from '@/lib/server/weekJobs';
import { dayKeyOf } from '@/lib/week/rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!cronAuthorized(req.headers.get('authorization'), process.env.CRON_SECRET)) {
    return json({ error: 'Not allowed.' }, 401);
  }
  const db = getPool();
  if (!db) return json({ skipped: 'no database' });
  const t0 = Date.now();
  const pushes = await sendDailyPushes(db, t0, { deadlineMs: t0 + 90_000 });
  const reports = await sendWeeklyReports(db, t0, { deadlineMs: t0 + 270_000 });
  console.info('[cron] daily', JSON.stringify({ pushes, reports }));
  return json({ day: dayKeyOf(t0), pushes, reports });
}
```

Create `vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "crons": [{ "path": "/api/cron/daily", "schedule": "0 7 * * *" }]
}
```

- [ ] **Step 5: Unsubscribing**

Create `src/app/api/week/unsubscribe/route.ts`:

```ts
/**
 * One-click unsubscribe from the Monday email. Mail apps POST here (RFC 8058) and the unsubscribe
 * page's button does too. No session needed: the signed token proves the link came from us.
 */
import { getPool } from '@/lib/server/db';
import { checkRateLimitDurable, requestClientKey } from '@/lib/server/rateLimit';
import { verifyUnsubscribe } from '@/lib/week/unsubscribe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const back = (req: Request, query: string) => Response.redirect(new URL(`/unsubscribe?${query}`, req.url), 303);

export async function POST(req: Request) {
  const url = new URL(req.url);
  const userId = url.searchParams.get('u') ?? '';
  const token = url.searchParams.get('t') ?? '';
  const quota = await checkRateLimitDurable(`unsubscribe:${requestClientKey(req)}`, 30, 60_000);
  if (!quota.allowed) return back(req, 'bad=1');
  const db = getPool();
  if (!db || !verifyUnsubscribe(userId, token, process.env.BETTER_AUTH_SECRET ?? '')) return back(req, 'bad=1');
  await db.query(
    `insert into px_week_settings (user_id, email_report)
     select id, false from "user" where id = $1
     on conflict (user_id) do update set email_report = false, updated_at = now()`,
    [userId],
  );
  return back(req, 'done=1');
}
```

Create `src/app/unsubscribe/page.tsx`:

```tsx
import type { Metadata } from 'next';
import Link from 'next/link';
import { C } from '@/lib/design/tokens';

export const metadata: Metadata = {
  title: 'Monday email — ProcessX',
  robots: { index: false },
};

type Search = Promise<Record<string, string | string[] | undefined>>;

/** Where the email's "Stop these emails" link lands: one button, then a plain confirmation. */
export default async function UnsubscribePage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const one = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : '');
  const done = one('done') === '1';
  const bad = one('bad') === '1';
  const action = `/api/week/unsubscribe?u=${encodeURIComponent(one('u'))}&t=${encodeURIComponent(one('t'))}`;
  return (
    <main className="mx-auto grid min-h-dvh max-w-md place-content-center px-6" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <h1 className="text-[22px] font-bold tracking-tight">The Monday email</h1>
      {done ? (
        <p className="mt-2 text-[14.5px] leading-relaxed" style={{ color: C.textSecondary }}>
          Done. You will not get the Monday email any more. You can switch it back on from the Me page.
        </p>
      ) : bad ? (
        <p className="mt-2 text-[14.5px] leading-relaxed" style={{ color: C.textSecondary }}>
          That link did not work. Sign in and switch the Monday email off on the Me page.
        </p>
      ) : (
        <form method="post" action={action} className="mt-4">
          <p className="text-[14.5px] leading-relaxed" style={{ color: C.textSecondary }}>
            Stop the weekly report? Your streak and your plant are not affected.
          </p>
          <button
            type="submit"
            className="focus-ring mt-4 w-full rounded-full py-3 text-sm font-extrabold"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Stop the Monday emails
          </button>
        </form>
      )}
      <Link href="/me" className="focus-ring mt-5 text-center text-[13px] underline underline-offset-4" style={{ color: C.textMuted }}>
        Go to Me
      </Link>
    </main>
  );
}
```

- [ ] **Step 6: Run to see it pass**

Run: `npm run validate:week`, then `TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:week`
Expected: `19 weekly loop checks passed.`, then `30 weekly loop checks passed.`

- [ ] **Step 7: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/server/weekJobs.ts src/app/api/cron src/app/api/week src/app/unsubscribe scripts/validate-week.ts
git add src/lib/server/weekJobs.ts src/app/api/cron src/app/api/week/unsubscribe src/app/unsubscribe vercel.json scripts/validate-week.ts
git commit -m "Weekly loop: the daily cron sends the Monday report (logged, never doubled) and the two notifications; one-click unsubscribe

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Home: the week line, the goal question, last week's card and Share my week

**Files:**
- Create: `src/lib/week/client.ts`, `src/components/week/Sheet.tsx`, `src/components/week/WeekLine.tsx`, `src/components/week/GoalSheet.tsx`, `src/components/week/WeekCard.tsx`, `src/components/week/HomeWeek.tsx`, `src/app/api/week/card/route.tsx`
- Modify: `src/components/home/HomeScreen.tsx`

**Interfaces:**
- Consumes: `WeekSummary`, `WeekSettings` (Task 4); `weekLine`, `WEEK_GOALS`, `DEFAULT_GOAL`, `weekLabel` (Task 1); `reportLines`, `WeekReport` (Task 2); `cardParamsOf`, `cardQuery`, `parseCardParams`, `shareWeekText` (Task 2); `pushAvailability`, `pushSubscribedHere`, `enablePush` (Task 5); `openInstallSheet`; `track`; `C`.
- Produces:
  - `client.ts`: `fetchWeek(): Promise<WeekSummary | null>`; `saveWeek(patch: Partial<WeekSettings>): Promise<WeekSettings | null>`; `weekFlag(flag: 'card' | 'goalMet', week: string): boolean`; `setWeekFlag(flag: 'card' | 'goalMet', week: string): void`.
  - Components: `Sheet({ labelledBy, onClose, children })`, `WeekLine({ days, goal, streakWeeks })`, `GoalSheet({ onPick, onClose })`, `WeekCard({ report, pushKey, onClose })`, `HomeWeek()`.
  - `GET /api/week/card?w&d&g&s[&a]` → 1080 × 1080 PNG.

- [ ] **Step 1: The browser's week**

Create `src/lib/week/client.ts`:

```ts
/** The browser side of the week: load it, save settings, and remember per device what was shown. */
import type { WeekSettings, WeekSummary } from './types';

export async function fetchWeek(): Promise<WeekSummary | null> {
  try {
    const res = await fetch('/api/account/week', { credentials: 'same-origin' });
    return res.ok ? ((await res.json()) as WeekSummary) : null;
  } catch {
    return null;
  }
}

export async function saveWeek(patch: Partial<WeekSettings>): Promise<WeekSettings | null> {
  try {
    const res = await fetch('/api/account/week', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    });
    return res.ok ? ((await res.json()) as { settings: WeekSettings }).settings : null;
  } catch {
    return null;
  }
}

const FLAGS_KEY = 'processx.week.v1';
type Flag = 'card' | 'goalMet';

function readFlags(): Partial<Record<Flag, string>> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(FLAGS_KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Partial<Record<Flag, string>>) : {};
  } catch {
    return {};
  }
}

/** True when this device already did `flag` for `week` (showed the card, counted the goal met). */
export function weekFlag(flag: Flag, week: string): boolean {
  return readFlags()[flag] === week;
}

export function setWeekFlag(flag: Flag, week: string): void {
  try {
    window.localStorage.setItem(FLAGS_KEY, JSON.stringify({ ...readFlags(), [flag]: week }));
  } catch {
    // storage blocked: the card may show again, which is harmless
  }
}
```

- [ ] **Step 2: The sheet, the line and the goal question**

Create `src/components/week/Sheet.tsx`:

```tsx
'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { C } from '@/lib/design/tokens';

/**
 * A bottom sheet with the install sheet's manners: focus moves to its heading (give the h2
 * tabIndex={-1}) and back when it closes, Escape closes, Tab stays inside.
 */
export function Sheet({ labelledBy, onClose, children }: { labelledBy: string; onClose: () => void; children: ReactNode }) {
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheetRef.current?.querySelector<HTMLElement>('h2')?.focus();
    return () => {
      if (before?.isConnected) before.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !sheetRef.current) return;
      const items = Array.from(sheetRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]'));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && sheetRef.current.contains(active);
      if (e.shiftKey && (!inside || active === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/45" onClick={onClose}>
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl border-t p-5"
        style={{
          backgroundColor: C.bgElevated,
          borderColor: C.glassBorder,
          color: C.textPrimary,
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))',
        }}
      >
        {children}
      </div>
    </div>
  );
}
```

Create `src/components/week/WeekLine.tsx`:

```tsx
import { C } from '@/lib/design/tokens';
import { weekLine, type WeekGoal } from '@/lib/week/rules';

/** Under "Hi Ama": one dot per goal day, filled as days are played, and the streak. */
export function WeekLine({ days, goal, streakWeeks }: { days: number; goal: WeekGoal; streakWeeks: number }) {
  const line = weekLine(days, goal, streakWeeks);
  return (
    <div className="mb-4 mt-1 flex items-center gap-2 text-[13px]" style={{ color: C.textSecondary }}>
      <span className="flex gap-1" aria-hidden="true">
        {Array.from({ length: line.total }, (_, i) => (
          <span
            key={i}
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: i < line.filled ? C.accentPrimary : 'transparent', border: `1.5px solid ${C.accentPrimary}` }}
          />
        ))}
      </span>
      <span>
        {line.label}
        {line.streak ? ` · ${line.streak}` : ''}
      </span>
    </div>
  );
}
```

Create `src/components/week/GoalSheet.tsx`:

```tsx
'use client';

import { C } from '@/lib/design/tokens';
import { DEFAULT_GOAL, WEEK_GOALS, type WeekGoal } from '@/lib/week/rules';
import { Sheet } from './Sheet';

/** Asked once, after the second day played. "Not now" keeps 3. */
export function GoalSheet({ onPick, onClose }: { onPick: (goal: WeekGoal) => void; onClose: () => void }) {
  return (
    <Sheet labelledBy="goal-title" onClose={onClose}>
      <h2 id="goal-title" tabIndex={-1} className="text-[19px] font-bold outline-none">
        How many days a week?
      </h2>
      <p className="mt-1.5 text-[13.5px] leading-relaxed" style={{ color: C.textSecondary }}>
        Pick a goal you can keep. A day counts when you finish Daily Predict, a shift or a walkthrough. Miss one week
        in four and your streak is kept.
      </p>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {WEEK_GOALS.map((g) => (
          <button
            key={g}
            type="button"
            className="focus-ring rounded-2xl py-3 text-center"
            style={{
              backgroundColor: g === DEFAULT_GOAL ? C.accentPrimary : C.bgBase,
              color: g === DEFAULT_GOAL ? C.bgBase : C.textPrimary,
            }}
            onClick={() => onPick(g)}
          >
            <span className="block text-[22px] font-extrabold">{g}</span>
            <span className="block text-[11.5px]">{g === 1 ? 'day' : 'days'}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-[12px]" style={{ color: C.textMuted }}>
        You can change it any time on Me.
      </p>
      <button
        type="button"
        className="focus-ring mt-1 block w-full py-2 text-center text-[13px]"
        style={{ color: C.textSecondary }}
        onClick={onClose}
      >
        Not now (keep 3)
      </button>
    </Sheet>
  );
}
```

- [ ] **Step 3: Last week's card**

Create `src/components/week/WeekCard.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import { Share2 } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { openInstallSheet } from '@/lib/frontDoor/install';
import { cardParamsOf, cardQuery, shareWeekText } from '@/lib/week/card';
import { enablePush, pushAvailability, pushSubscribedHere, type PushAvailability } from '@/lib/week/pushClient';
import { reportLines, type WeekReport } from '@/lib/week/report';
import { Sheet } from './Sheet';

/** The Monday report in the app, once per week per device, with Share my week and the push offer. */
export function WeekCard({ report, pushKey, onClose }: { report: WeekReport; pushKey: string | null; onClose: () => void }) {
  const { heading, title, lines } = reportLines(report);
  const [note, setNote] = useState('');
  const [offer, setOffer] = useState<PushAvailability | null>(null);

  useEffect(() => {
    if (!pushKey) return;
    let cancelled = false;
    void pushSubscribedHere().then((on) => {
      if (!cancelled && !on) setOffer(pushAvailability());
    });
    return () => {
      cancelled = true;
    };
  }, [pushKey]);

  const share = async () => {
    const p = cardParamsOf(report);
    const text = shareWeekText(p, `${window.location.origin}/predict`);
    try {
      const res = await fetch(`/api/week/card?${cardQuery(p)}`);
      if (!res.ok) throw new Error('no picture');
      const blob = await res.blob();
      const file = new File([blob], 'processx-week.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return;
      }
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = 'processx-week.png';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
      setNote('Picture saved. Share it on WhatsApp from your downloads.');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    }
  };

  const turnOn = async () => {
    if (!pushKey) return;
    const result = await enablePush(pushKey, 'week-card');
    setOffer(null);
    setNote(
      result === 'on'
        ? 'Done. You will hear from us only when your streak is at risk or your plant raises an alarm.'
        : result === 'denied'
          ? 'Notifications are blocked for this site. You can allow them in your browser settings.'
          : 'Notifications are not available in this browser.',
    );
  };

  return (
    <Sheet labelledBy="week-title" onClose={onClose}>
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        {heading}
      </div>
      <h2 id="week-title" tabIndex={-1} className="mt-1.5 text-[21px] font-bold outline-none">
        {title}
      </h2>
      <ul className="mt-3 grid gap-1.5 text-[14px]" style={{ color: C.textSecondary }}>
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => void share()}
        className="focus-ring mt-5 flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-extrabold"
        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
      >
        <Share2 className="h-4 w-4" aria-hidden="true" />
        Share my week
      </button>
      {offer === 'ready' && (
        <button
          type="button"
          onClick={() => void turnOn()}
          className="focus-ring mt-2 block w-full rounded-full border py-2.5 text-center text-[13.5px] font-semibold"
          style={{ borderColor: C.glassBorder, color: C.textPrimary }}
        >
          Tell me when my streak is at risk
        </button>
      )}
      {offer === 'needs-install' && (
        <button
          type="button"
          onClick={() => {
            onClose();
            openInstallSheet();
          }}
          className="focus-ring mt-2 block w-full rounded-full border py-2.5 text-center text-[13px]"
          style={{ borderColor: C.glassBorder, color: C.textSecondary }}
        >
          On iPhone, install ProcessX to be told when your streak is at risk
        </button>
      )}
      {note && (
        <p role="status" className="mt-3 text-center text-[12.5px]" style={{ color: C.textSecondary }}>
          {note}
        </p>
      )}
      <button
        type="button"
        onClick={onClose}
        className="focus-ring mt-2 block w-full py-2 text-center text-[13px]"
        style={{ color: C.textMuted }}
      >
        Close
      </button>
    </Sheet>
  );
}
```

- [ ] **Step 4: Home's week**

Create `src/components/week/HomeWeek.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics/track';
import { fetchWeek, saveWeek, setWeekFlag, weekFlag } from '@/lib/week/client';
import type { WeekGoal } from '@/lib/week/rules';
import type { WeekSummary } from '@/lib/week/types';
import { GoalSheet } from './GoalSheet';
import { WeekCard } from './WeekCard';
import { WeekLine } from './WeekLine';

/**
 * Home's week: the dots line under "Hi"; last week's card on the first open of a new week (this
 * device); then, once, the goal question. Counts week_goal_met once per week per device.
 */
export function HomeWeek() {
  const [summary, setSummary] = useState<WeekSummary | null>(null);
  const [sheet, setSheet] = useState<'card' | 'goal' | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchWeek().then((s) => {
      if (cancelled || !s) return;
      setSummary(s);
      if (s.days >= s.goal && !weekFlag('goalMet', s.week)) {
        setWeekFlag('goalMet', s.week);
        track('week_goal_met', { week: s.week, goal: s.goal, days: s.days });
      }
      if (s.report && !weekFlag('card', s.week)) setSheet('card');
      else if (s.askGoal) setSheet('goal');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Same height as the line, so nothing jumps when it arrives.
  if (!summary) return <div className="mb-4 mt-1 h-5" aria-hidden="true" />;

  const closeCard = () => {
    setWeekFlag('card', summary.week);
    setSheet(summary.askGoal ? 'goal' : null);
  };

  const answerGoal = (goal: WeekGoal | null) => {
    setSheet(null);
    const patch = goal ? { goal, goalAsked: true } : { goalAsked: true };
    setSummary({ ...summary, askGoal: false, goal: goal ?? summary.goal, settings: { ...summary.settings, ...patch } });
    void saveWeek(patch)
      .then(() => fetchWeek())
      .then((s) => {
        if (s) setSummary(s);
      });
  };

  return (
    <>
      <WeekLine days={summary.days} goal={summary.goal} streakWeeks={summary.streak.weeks} />
      {sheet === 'card' && summary.report && <WeekCard report={summary.report} pushKey={summary.pushKey} onClose={closeCard} />}
      {sheet === 'goal' && <GoalSheet onPick={(g) => answerGoal(g)} onClose={() => answerGoal(null)} />}
    </>
  );
}
```

In `src/components/home/HomeScreen.tsx`, add `import { HomeWeek } from '@/components/week/HomeWeek';` and replace

```tsx
        <h1 className="mb-4 mt-3 text-[24px] font-bold tracking-tight">{firstName ? `Hi ${firstName}` : 'Hi'}</h1>
```

with

```tsx
        <h1 className="mt-3 text-[24px] font-bold tracking-tight">{firstName ? `Hi ${firstName}` : 'Hi'}</h1>
        <HomeWeek />
```

- [ ] **Step 5: The share picture**

Create `src/app/api/week/card/route.tsx`:

```tsx
/**
 * "Share my week": a 1080 × 1080 picture (WhatsApp shows square pictures whole). Drawn from a few
 * checked numbers in the address: no name, no answers, nothing to look up.
 */
import { ImageResponse } from 'next/og';
import { parseCardParams } from '@/lib/week/card';
import { weekLabel } from '@/lib/week/rules';

export const runtime = 'nodejs';

const BG = '#0b1220';
const INK = '#e8eef7';
const SOFT = '#9fb0c6';
const ACCENT = '#3ddc97';

export async function GET(req: Request) {
  const p = parseCardParams(new URL(req.url).searchParams);
  if (!p) return new Response('Not found', { status: 404 });
  const filled = Math.min(p.days, p.goal);
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 96,
          backgroundColor: BG,
          color: INK,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 40, fontWeight: 700, color: ACCENT, letterSpacing: 4 }}>PROCESSX · MY WEEK</div>
          <div style={{ display: 'flex', fontSize: 44, color: SOFT, marginTop: 16 }}>{`Week of ${weekLabel(p.week)}`}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 150, fontWeight: 800, lineHeight: 1 }}>{`${p.days} of ${p.goal}`}</div>
          <div style={{ display: 'flex', fontSize: 52, color: SOFT, marginTop: 12 }}>
            {p.days >= p.goal ? 'days · goal met' : 'days played'}
          </div>
          <div style={{ display: 'flex', marginTop: 40 }}>
            {Array.from({ length: p.goal }, (_, i) => (
              <div
                key={i}
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 32,
                  marginRight: 24,
                  border: `6px solid ${ACCENT}`,
                  backgroundColor: i < filled ? ACCENT : 'transparent',
                }}
              />
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 46 }}>
          {p.streak > 0 && <div style={{ display: 'flex' }}>{`${p.streak}-week streak`}</div>}
          {p.accuracy !== null && <div style={{ display: 'flex', marginTop: 12 }}>{`Prediction accuracy ${p.accuracy}%`}</div>}
          <div style={{ display: 'flex', marginTop: 40, fontSize: 36, color: SOFT }}>Predict what a real plant will do · 3 min a day</div>
        </div>
      </div>
    ),
    { width: 1080, height: 1080, headers: { 'Cache-Control': 'public, max-age=86400' } },
  );
}
```

- [ ] **Step 6: Typecheck, lint, checks, bundle check**

Run: `npx tsc --noEmit -p . && npx eslint src/components/week src/components/home src/lib/week src/app/api/week && npm run validate:week && npm run validate:front-door`
Then `npx next build` and confirm in the build output that `/home` grew by no more than about 10 kB. If it grew by much more, a server module (`living.ts`, `weekStore.ts`, `mailer.ts`) has leaked into a component import; remove it.

- [ ] **Step 7: Try it in the browser**

With accounts on (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `EMAIL_DEV_LOG=1`) run `npm run dev`, sign in with the emailed link, then at 375 px:
1. Home shows "0 of 3 days this week" with three empty dots under "Hi".
2. Finish today's Daily Predict; Home shows "1 of 3 days this week".
3. In the database add a second played day (`insert into px_played_day (user_id, day, source) values ('<id>', current_date - 1, 'shift')`); reload Home: the goal question opens; pick 1; the line reads "Goal met · 2 days this week".
4. Add rows for last week (three `px_played_day` rows dated last Monday to Wednesday); clear `processx.week.v1` in localStorage; reload Home: last week's card opens with the report; "Share my week" shares or downloads a square picture; Close; reloading does not show it again.
5. Open `/api/week/card?w=2026-12-07&d=3&g=3&s=4&a=75` directly: a square picture; `?w=2026-12-08&d=3&g=3&s=4` → 404.
6. No console errors; Escape closes each sheet and focus returns to the page.

- [ ] **Step 8: Commit**

```bash
git add src/lib/week/client.ts src/components/week src/components/home/HomeScreen.tsx src/app/api/week/card
git commit -m "Home: the week line under Hi, the goal question once, last week's card and Share my week

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Me: the weekly goal, the Monday email and notifications

**Files:**
- Create: `src/components/week/WeekSettingsPanel.tsx`
- Modify: `src/components/home/MeScreen.tsx`

**Interfaces:**
- Consumes: `fetchWeek`, `saveWeek` (Task 7); `enablePush`, `disablePush`, `pushAvailability`, `pushSubscribedHere` (Task 5); `WEEK_GOALS`; `WeekSettings`, `WeekSummary`; `openInstallSheet`; `track`; `C`.
- Produces: `WeekSettingsPanel()`, shown on Me to signed-in students.

- [ ] **Step 1: The panel**

Create `src/components/week/WeekSettingsPanel.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics/track';
import { C } from '@/lib/design/tokens';
import { openInstallSheet } from '@/lib/frontDoor/install';
import { fetchWeek, saveWeek } from '@/lib/week/client';
import { disablePush, enablePush, pushAvailability, pushSubscribedHere, type PushAvailability } from '@/lib/week/pushClient';
import { WEEK_GOALS, type WeekGoal } from '@/lib/week/rules';
import type { WeekSettings, WeekSummary } from '@/lib/week/types';

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className="focus-ring flex w-full items-center gap-3 rounded-2xl px-1 py-2.5 text-left text-[14px] font-semibold"
    >
      <span className="flex-1">
        {label}
        {hint && (
          <span className="block text-[12px] font-normal" style={{ color: C.textMuted }}>
            {hint}
          </span>
        )}
      </span>
      <span
        className="relative h-6 w-10 shrink-0 rounded-full transition-colors"
        style={{ backgroundColor: checked ? C.accentPrimary : C.chipBg }}
        aria-hidden="true"
      >
        <span className="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all" style={{ left: checked ? '1.125rem' : '0.125rem' }} />
      </span>
    </button>
  );
}

/** Me: the weekly goal, the Monday email, and the two notifications (each with its own switch). */
export function WeekSettingsPanel() {
  const [summary, setSummary] = useState<WeekSummary | null>(null);
  const [deviceOn, setDeviceOn] = useState(false);
  const [availability, setAvailability] = useState<PushAvailability>('unsupported');
  const [note, setNote] = useState('');

  useEffect(() => {
    let cancelled = false;
    void fetchWeek().then((s) => {
      if (!cancelled) setSummary(s);
    });
    void pushSubscribedHere().then((on) => {
      if (cancelled) return;
      setDeviceOn(on);
      setAvailability(pushAvailability());
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!summary) return null;
  const settings = summary.settings;

  const update = async (patch: Partial<WeekSettings>) => {
    setNote('');
    setSummary({ ...summary, settings: { ...settings, ...patch }, goal: patch.goal ?? summary.goal });
    if (!(await saveWeek(patch))) setNote('Could not save that. Check your connection and try again.');
  };

  const pickGoal = (goal: WeekGoal) => void update({ goal, goalAsked: true });

  const toggleDevice = async () => {
    if (!summary.pushKey) return;
    setNote('');
    if (deviceOn) {
      await disablePush();
      setDeviceOn(false);
      return;
    }
    const result = await enablePush(summary.pushKey, 'me');
    setDeviceOn(result === 'on');
    if (result === 'denied') setNote('Notifications are blocked for this site. Allow them in your browser settings, then try again.');
    if (result === 'unavailable') setNote('Notifications are not available in this browser.');
  };

  const toggleKind = (kind: 'streak' | 'alarm') => {
    const next = kind === 'streak' ? !settings.pushStreak : !settings.pushAlarm;
    track(next ? 'push_opt_in' : 'push_opt_out', { kind });
    void update(kind === 'streak' ? { pushStreak: next } : { pushAlarm: next });
  };

  return (
    <section className="mt-6 rounded-3xl p-4" style={{ backgroundColor: C.bgElevated }} aria-labelledby="week-settings-title">
      <h2 id="week-settings-title" className="px-1 text-[15px] font-bold">
        Your week
      </h2>
      <div className="mt-3 px-1 text-[13px]" style={{ color: C.textSecondary }} id="goal-label">
        Weekly goal
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-labelledby="goal-label">
        {WEEK_GOALS.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={settings.goal === g}
            onClick={() => pickGoal(g)}
            className="focus-ring rounded-2xl py-2.5 text-center text-[13.5px] font-semibold"
            style={{
              backgroundColor: settings.goal === g ? C.accentPrimary : C.bgBase,
              color: settings.goal === g ? C.bgBase : C.textPrimary,
            }}
          >
            {g} {g === 1 ? 'day' : 'days'}
          </button>
        ))}
      </div>

      <div className="mt-3 border-t pt-2" style={{ borderColor: C.glassBorder }}>
        {summary.hasEmail && (
          <SwitchRow
            label="Monday report by email"
            hint="Your week, your accuracy and this week's topic."
            checked={settings.emailReport}
            onChange={() => void update({ emailReport: !settings.emailReport })}
          />
        )}
        {summary.pushKey && availability === 'ready' && (
          <SwitchRow
            label="Notifications on this device"
            hint="Only real news, at most one a day."
            checked={deviceOn}
            onChange={() => void toggleDevice()}
          />
        )}
        {summary.pushKey && availability === 'needs-install' && (
          <button
            type="button"
            onClick={openInstallSheet}
            className="focus-ring w-full px-1 py-2.5 text-left text-[13.5px]"
            style={{ color: C.textSecondary }}
          >
            On iPhone, notifications work in the installed app. <span className="underline underline-offset-4">Install ProcessX</span>
          </button>
        )}
        {summary.pushKey && availability === 'unsupported' && (
          <p className="px-1 py-2.5 text-[13px]" style={{ color: C.textMuted }}>
            This browser cannot show notifications.
          </p>
        )}
        {summary.pushKey && deviceOn && (
          <div className="pl-3">
            <SwitchRow
              label="Streak at risk"
              hint="Once a week at most, when your goal is still in reach."
              checked={settings.pushStreak}
              onChange={() => toggleKind('streak')}
            />
            <SwitchRow
              label="Alarm on my plant"
              hint="When your plant raises a new alarm while you are away."
              checked={settings.pushAlarm}
              onChange={() => toggleKind('alarm')}
            />
          </div>
        )}
      </div>
      {note && (
        <p role="status" className="mt-2 px-1 text-[12.5px]" style={{ color: C.statusWarning }}>
          {note}
        </p>
      )}
    </section>
  );
}
```

- [ ] **Step 2: Put it on Me**

In `src/components/home/MeScreen.tsx`, add `import { WeekSettingsPanel } from '@/components/week/WeekSettingsPanel';` and, right after the closing `</div>` of the avatar-and-name block (before `<div className="mt-6 grid gap-2">`), add:

```tsx
        {ACCOUNTS_ENABLED && hint && <WeekSettingsPanel />}
```

- [ ] **Step 3: Typecheck, lint, checks**

Run: `npx tsc --noEmit -p . && npx eslint src/components/week src/components/home && npm run validate:week && npm run validate:front-door`

- [ ] **Step 4: Try it in the browser**

Push needs the service worker, which registers in production only. Add a local pair of VAPID test keys and a cron secret to `.env.local` (git-ignored; confirm with `git check-ignore .env.local`) without printing them:

```bash
node -e "const w=require('web-push');const k=w.generateVAPIDKeys();require('fs').appendFileSync('.env.local','\nVAPID_PUBLIC_KEY='+k.publicKey+'\nVAPID_PRIVATE_KEY='+k.privateKey+'\nVAPID_SUBJECT=mailto:dev@example.com\nCRON_SECRET='+require('crypto').randomBytes(24).toString('hex')+'\n')"
npx next build && npx next start -p 3001
```

Signed in, at 375 px and on desktop Chrome:
1. Me shows "Your week": the goal buttons (the current one pressed), "Monday report by email" (hidden for a passkey-only account), "Notifications on this device".
2. Pick 5 days: Home's line now reads "… of 5 days this week".
3. Switch notifications on: the browser asks; allow; the two kind switches appear; `px_push_sub` has one row; `px_event` has `push_opt_in` with `{"source":"me"}`.
4. In DevTools → Application → Service workers, use "Push" with `{"title":"Alarm on your plant","body":"Test","url":"/plant","tag":"alarm"}`: a notification shows; clicking it opens `/plant`.
5. Switch "Alarm on my plant" off: `px_week_settings.push_alarm` is false and `push_opt_out` with `{"kind":"alarm"}` is counted. Switch the device off: the row in `px_push_sub` goes.
6. Switch the Monday email off and on: `px_week_settings.email_report` follows.
7. No console errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/week/WeekSettingsPanel.tsx src/components/home/MeScreen.tsx
git commit -m "Me: weekly goal, Monday email switch, and notifications with a switch for each kind

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Full check, walk-through, PR

- [ ] **Step 1: Everything green**

With the test database up:

```bash
npx tsc --noEmit -p . && npx eslint .
for s in validate:column validate:exchanger validate:cstr validate:plant validate:pump validate:piping validate:tanks validate:flash validate:missions validate:guides validate:living validate:env validate:walkthrough validate:events validate:front-door validate:predict validate:week test:poison; do npm run -s $s || exit 1; done
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:accounts
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:events
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:predict
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:week
npx next build && npm run validate:camera && npm run validate:batcher
```

Expected: `19 weekly loop checks passed.` without a database and `30 weekly loop checks passed.` with one; everything else as on main. Then `npx next start -p 3001` in the background and `npm run perf:budget` (unchanged from main).

- [ ] **Step 2: Walk-through**

With the production build from Task 8 Step 4 running (`.env.local` with `DATABASE_URL`, `BETTER_AUTH_SECRET`, `EMAIL_DEV_LOG=1`, the local VAPID keys and `CRON_SECRET`), signed in, at 375 px and desktop:
1. Home: the week line under "Hi"; finishing Daily Predict, a shift of the day, or the plant walkthrough each moves it by one day (once per day).
2. After the second played day the goal question opens once; "Not now" keeps 3 and never asks again.
3. With last week's rows in place and `processx.week.v1` cleared, last week's card opens once; "Share my week" makes the square picture.
4. Run the job by hand, reading the secret from `.env.local` without printing it: `curl -s -H "Authorization: Bearer $(grep ^CRON_SECRET= .env.local | cut -d= -f2)" http://localhost:3001/api/cron/daily`. The JSON shows `pushes` and `reports`. On a Monday to Wednesday with last week's rows, the server log shows the report email (`EMAIL_DEV_LOG`), and a second run sends nothing. On other days `reports.reason` is `"not a report day"`.
5. Open the email's "Stop these emails" link: the page's button switches the email off; Me shows the switch off.
6. Export my data: `weeklyLoop` holds the played days, week goals, settings, devices (dates only), notifications and reports.
7. No console errors.

- [ ] **Step 3: Settings the user enters in Vercel (do not set them yourself)**

Tell the user, in the PR description and in your reply, that they need to add these in Vercel → Project → Settings → Environment Variables (Production). Values go there only, never in chat or in the repository.
- `CRON_SECRET`: any long random string. Vercel's cron sends it automatically.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: generated once on their own machine with `npx web-push generate-vapid-keys`. These must stay the same from then on, because changing them cuts off every device that switched notifications on.
- `VAPID_SUBJECT`: `mailto:` followed by the address that sends ProcessX email.
- Email is already set up (`GMAIL_USER`, `GMAIL_APP_PASSWORD`); nothing new is needed for the Monday report.
The cron in `vercel.json` takes effect on the next production deploy; on the Hobby plan it fires once a day within the 07:00 UTC hour.

- [ ] **Step 4: PR**

```bash
git push -u origin HEAD
gh pr create --title "Phase 3 piece 4: the weekly loop" --body "$(cat <<'EOF'
## What this adds
- **Weekly goal and a forgiving streak.** Students pick 1, 3 or 5 days a week (asked once after their second day; changeable on Me). A day counts when they finish Daily Predict, a shift of the day or a walkthrough. The streak counts weeks that met their goal; one missed week in four is covered ("streak saved"). Weeks are Monday to Sunday, UTC.
- **Home:** "2 of 3 days this week" dots under "Hi", and last week's card on the first open of a week, with **Share my week** (a square `next/og` picture for WhatsApp, numbers only).
- **Monday report email** to students who played last week: days against the goal, streak, accuracy and its change, best and hardest topic, this week's topic, and one button to today's prediction. One-click unsubscribe (RFC 8058 headers and a link) plus a switch on Me. Sent by a daily Vercel cron (07:00 UTC). Each send is claimed in a send log so it never doubles; at most 400 a run; retried up to 3 times.
- **Opt-in notifications** (web push, `web-push` + VAPID): only "streak at risk" (Saturday, once a week) and "alarm on your plant" (the stored plant caught up by the real simulator). At most one a day; a switch for each. On iPhone, Me points to installing first.
- Counted: `week_goal_met`, `push_opt_in`, `push_opt_out`. New tables (migration 0006) are exported and deleted with the account.

## Settings to add in Vercel (Production)
- `CRON_SECRET`: a long random string.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: from `npx web-push generate-vapid-keys` on your machine. Keep them fixed.
- `VAPID_SUBJECT`: `mailto:` + the sending address.
Without the VAPID keys, notifications stay hidden; everything else works.

## Checks
- `validate:week`: 19 pure checks (weeks, tallies, streak and saves, goal question, report and its words, email escaping and headers, signed unsubscribe, share card, streak-at-risk, one-a-day pick, messages, allowed push endpoints, plant alarm), 30 with a test DB (played days, summary, goal changes, devices, the Monday run never doubling and retrying, unsubscribe, Saturday push, alarm push and gone devices, cron secret).
- `validate:accounts` covers the new tables in export and delete. All existing checks, `next build`, camera, batcher, `perf:budget` unchanged.

## Not in this PR
- Instant alarm pushes (one cron a day on the free plan; an alarm is noticed at 07:00 UTC).
- Week dots on the Daily Predict result screen.
- `validate:week` in `.github/workflows/ci.yml` (the push token has no `workflow` scope).
- New dependency: `web-push` (+ `@types/web-push`).

Design: `docs/superpowers/specs/2026-12-16-phase-3-comeback-loop-design.md` § 7. Plan: `docs/superpowers/plans/2026-12-17-phase-3-piece-4-weekly-loop.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Do not merge without the user's OK.
