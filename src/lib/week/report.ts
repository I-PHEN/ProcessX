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
