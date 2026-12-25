'use client';

import Link from 'next/link';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { getEquipmentBySlug } from '@/lib/arena/equipmentRegistry';
import { C } from '@/lib/design/tokens';
import { carryLine, carryOn, carryState, progressSum, type MachineTotals } from '@/lib/home/carryOn';
import { useMachineProgress } from '@/lib/home/useMachineProgress';

const SHOWN = 5;

/** Me: how far they have got, in three numbers and the machines behind them. Kept on this device. */
export function ProgressPanel({ totals }: { totals: readonly MachineTotals[] }) {
  const progress = useMachineProgress(totals);
  const all = progress ?? [];
  const sum = progressSum(progress ?? totals.map((t) => ({ ...t, solved: 0, answered: 0, openedAt: null })));
  const started = carryOn(all.filter((p) => carryState(p) !== 'new'), all.length);
  const figures = [
    { label: 'Cases solved', value: sum.solved, of: sum.cases },
    { label: 'Questions answered', value: sum.answered, of: sum.questions },
    { label: 'Machines opened', value: sum.opened, of: sum.machines },
  ];
  return (
    <section aria-labelledby="progress-title" className="rounded-3xl p-5 lg:p-6" style={{ backgroundColor: C.bgElevated }}>
      <h2 id="progress-title" className="text-[16px] font-bold">
        How far you&rsquo;ve got
      </h2>
      <dl className="mt-4 grid grid-cols-3 gap-3">
        {figures.map((f) => (
          <div key={f.label} className="flex flex-col-reverse justify-end">
            <dt className="mt-1 text-[12.5px] leading-tight sm:text-[13.5px]" style={{ color: C.textSecondary }}>
              {f.label}
            </dt>
            <dd className="font-display text-[2.1rem] font-medium leading-none tabular-nums sm:text-[2.5rem]">
              {f.value}
              <span className="ml-1 text-[0.95rem]" style={{ color: C.textMuted }}>
                / {f.of}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      {started.length > 0 ? (
        <ul className="-mx-2 mt-5 border-t pt-2" style={{ borderColor: C.glassBorder }}>
          {started.slice(0, SHOWN).map((p) => {
            const lab = getEquipmentBySlug(p.slug);
            if (!lab) return null;
            const done = Math.min(1, (p.solved + p.answered) / (p.cases + p.questions));
            return (
              <li key={p.slug}>
                <Link href={lab.href} className="focus-ring hover-band flex items-center gap-3.5 rounded-2xl p-2">
                  <span className={`px-card-art px-lab-art h-11 w-14 shrink-0 rounded-lg px-lab-art-${lab.slug}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-bold leading-tight sm:flex sm:items-baseline sm:justify-between sm:gap-3">
                      <span className="block">{lab.shortTitle}</span>
                      <span className="mt-0.5 block text-[12.5px] font-normal sm:mt-0" style={{ color: C.textSecondary }}>
                        {carryLine(p)}
                      </span>
                    </span>
                    <span className="mt-2 block h-[3px] overflow-hidden rounded-full" style={{ backgroundColor: C.chipBg }} aria-hidden="true">
                      <span className="block h-full origin-left rounded-full" style={{ backgroundColor: C.accentPrimary, transform: `scaleX(${done})` }} />
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Link href="/plants" className="focus-ring hover-band -mx-2 mt-4 flex items-center justify-between gap-3 rounded-2xl px-2 py-2.5 text-[14.5px] font-semibold" style={{ color: C.accentPrimary }}>
          Open your first machine
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
    </section>
  );
}
