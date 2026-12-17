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
