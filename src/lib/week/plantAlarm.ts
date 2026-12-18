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
