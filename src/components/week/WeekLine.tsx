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
