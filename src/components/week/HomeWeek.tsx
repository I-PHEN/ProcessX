'use client';

import { useEffect, useState } from 'react';
import { accountHint } from '@/lib/account/state';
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
    if (!accountHint()) return; // a guest has no week: no request, no 401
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
