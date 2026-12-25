'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AccountButton } from '@/components/account/AccountButton';
import { AppHeader, AppTabBar } from '@/components/app/AppTabBar';
import { ACCOUNTS_ENABLED, accountHint, accountHintServer, subscribeAccountHint } from '@/lib/account/state';
import { liveLabs } from '@/lib/arena/equipmentRegistry';
import { C } from '@/lib/design/tokens';
import type { MachineTotals } from '@/lib/home/carryOn';
import { isLabFilter, LAB_FILTERS, labTiles, PLANT_GROUPS, type LabFilter } from '@/lib/home/labsView';
import { useMachineProgress } from '@/lib/home/useMachineProgress';
import { LabCard } from './LabCard';

/** The filter in use, kept for this visit: coming back from a lab finds the page as it was. */
const KEY = 'processx.labs.filter';
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const read = (): LabFilter => {
  try {
    const saved = sessionStorage.getItem(KEY);
    return isLabFilter(saved) ? saved : 'all';
  } catch {
    return 'all';
  }
};
function choose(next: LabFilter) {
  try {
    sessionStorage.setItem(KEY, next);
  } catch {
    // Without storage the page simply opens on All.
  }
  listeners.forEach((l) => l());
}

/** Everywhere you can go: two whole plants, then every machine as a picture, with one row of filters. */
export function LabsScreen({ totals }: { totals: readonly MachineTotals[] }) {
  const filter = useSyncExternalStore(subscribe, read, () => 'all' as const);
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  const tiles = labTiles(filter, liveLabs(), useMachineProgress(totals));

  return (
    <div className="min-h-dvh pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-12" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <AppHeader active="labs" />
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 pb-2 pt-4 lg:max-w-[1240px] lg:px-8 lg:pt-7">
        <h1 className="text-[24px] font-bold tracking-tight lg:text-[30px] lg:leading-none">Labs</h1>
        <span className="lg:hidden">
          <AccountButton />
        </span>
      </header>
      <main className="mx-auto max-w-3xl px-5 lg:max-w-[1240px] lg:px-8">
        <div className="mt-2 grid grid-cols-2 gap-2.5 sm:gap-3">
          {PLANT_GROUPS.map((p) => (
            <Link
              key={p.id}
              href={p.href}
              className="px-lab-card focus-ring group relative flex h-[104px] flex-col justify-end overflow-hidden rounded-[20px] p-3 sm:h-[132px] sm:p-4"
            >
              <span className={`px-card-art absolute inset-0 ${p.poster}`} aria-hidden="true" />
              <span className="px-card-shade absolute inset-0" aria-hidden="true" />
              <span className="relative flex items-end justify-between gap-2">
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold leading-tight sm:text-[18px]">{p.name}</span>
                  <span className="mt-0.5 hidden truncate text-[13px] sm:block" style={{ color: C.textSecondary }}>{p.line}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>

        <div role="group" aria-label="Show machines from" className="no-scrollbar -mx-5 mt-5 flex gap-1.5 overflow-x-auto sm:gap-2 px-5 lg:mx-0 lg:px-0">
          {LAB_FILTERS.map((f) => {
            const on = f.id === filter;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => choose(f.id)}
                aria-pressed={on}
                className="focus-ring h-10 shrink-0 rounded-full border px-3 text-[13.5px] font-semibold sm:px-4 sm:text-[14px] transition-colors"
                style={{ borderColor: on ? C.accentPrimary : C.glassBorder, backgroundColor: on ? C.accentPrimary : 'transparent', color: on ? C.onAccentPrimary : C.textPrimary }}
              >
                {f.label}
              </button>
            );
          })}
        </div>
        <p className="sr-only" aria-live="polite">{tiles.length} machines</p>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          {tiles.map(({ lab, note, done }) => (
            <LabCard key={lab.slug} lab={lab} note={note} done={done} small arrives={false} locked={ACCOUNTS_ENABLED && !hint && lab.access === 'account'} />
          ))}
        </div>
      </main>
      <AppTabBar active="labs" />
    </div>
  );
}
