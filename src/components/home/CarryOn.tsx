'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { liveLabs } from '@/lib/arena/equipmentRegistry';
import { walkthroughOfferedAt } from '@/lib/arena/walkthroughSeen';
import { C } from '@/lib/design/tokens';
import { solvedCases } from '@/lib/fix/progress';
import { anyStarted, carryLine, carryOn, carryState, type MachineProgress, type MachineTotals } from '@/lib/home/carryOn';
import { proveAnswers } from '@/lib/prove/progress';

const SHADE = 'linear-gradient(0deg, var(--bg-base) 8%, color-mix(in srgb, var(--bg-base) 74%, transparent) 42%, transparent 82%)';

const noopSubscribe = () => () => undefined;

/** Wide screens only: three machines to go back to, or start with, and the way to the rest. */
export function CarryOn({ totals }: { totals: readonly MachineTotals[] }) {
  // As a string, so an unchanged answer is the same value each time React asks.
  const saved = useSyncExternalStore(
    noopSubscribe,
    () =>
      JSON.stringify(
        totals.map((t): MachineProgress => ({
          ...t,
          solved: Object.keys(solvedCases(t.slug)).length,
          answered: Object.keys(proveAnswers(t.slug)).length,
          openedAt: walkthroughOfferedAt(t.slug),
        })),
      ),
    () => null,
  );
  const labs = liveLabs();
  const all = saved ? (JSON.parse(saved) as MachineProgress[]) : [];
  const picks = carryOn(all, 3);
  return (
    <section aria-labelledby="carry-title" className="mt-6 hidden lg:block">
      <h2 id="carry-title" className="text-[16px] font-bold">{anyStarted(all) ? 'Carry on' : 'Start here'}</h2>
      <div className="mt-3 grid h-[132px] grid-cols-4 gap-4">
        {picks.map((p) => {
          const lab = labs.find((l) => l.slug === p.slug);
          if (!lab) return null;
          const done = carryState(p) === 'going' ? (p.solved + p.answered) / (p.cases + p.questions) : 0;
          return (
            <Link key={p.slug} href={lab.href} className="px-lab-card focus-ring group relative flex flex-col justify-end overflow-hidden rounded-[20px] p-4">
              <span className={`px-card-art px-lab-art absolute inset-0 px-lab-art-${lab.slug}`} aria-hidden="true" />
              {/* A short card: the shade has to reach higher than on the tall ones for the title to read. */}
              <span className="absolute inset-0" style={{ background: SHADE }} aria-hidden="true" />
              <span className="relative text-[15px] font-bold leading-tight">{lab.shortTitle}</span>
              <span className="relative mt-0.5 text-[13px]" style={{ color: C.textSecondary }}>{carryLine(p)}</span>
              {done > 0 && (
                <span className="absolute inset-x-0 bottom-0 h-[3px] origin-left" style={{ backgroundColor: C.accentPrimary, transform: `scaleX(${done})` }} aria-hidden="true" />
              )}
            </Link>
          );
        })}
        {picks.length > 0 && (
          <Link href="/plants" className="px-lab-card focus-ring flex flex-row items-center justify-between gap-3 rounded-[20px] p-5">
            <span>
              <span className="block text-[15px] font-bold">All machines</span>
              <span className="mt-0.5 block text-[13px]" style={{ color: C.textSecondary }}>{labs.length} to open</span>
            </span>
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        )}
      </div>
    </section>
  );
}
