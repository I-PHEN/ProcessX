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
