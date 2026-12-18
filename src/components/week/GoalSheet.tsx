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
