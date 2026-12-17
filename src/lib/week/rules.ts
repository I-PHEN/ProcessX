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
