'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { walkthroughOfferedAt } from '@/lib/arena/walkthroughSeen';
import { solvedCases } from '@/lib/fix/progress';
import type { MachineProgress, MachineTotals } from '@/lib/home/carryOn';
import { proveAnswers } from '@/lib/prove/progress';

const noopSubscribe = () => () => undefined;

/** What this device remembers of each machine; null until the page is live in the browser. */
export function useMachineProgress(totals: readonly MachineTotals[]): MachineProgress[] | null {
  // As a string, so an unchanged answer is the same value each time React asks.
  const saved = useSyncExternalStore(
    noopSubscribe,
    () =>
      JSON.stringify(
        totals.map(({ caseList, ...t }): MachineProgress => {
          const solved = solvedCases(t.slug);
          return {
            ...t,
            solved: Object.keys(solved).length,
            answered: Object.keys(proveAnswers(t.slug)).length,
            openedAt: walkthroughOfferedAt(t.slug),
            nextCase: caseList?.find((c) => !(c.id in solved)),
          };
        }),
      ),
    () => null,
  );
  return useMemo(() => (saved ? (JSON.parse(saved) as MachineProgress[]) : null), [saved]);
}
