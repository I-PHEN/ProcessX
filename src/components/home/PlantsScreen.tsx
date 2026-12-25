'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AccountButton } from '@/components/account/AccountButton';
import { AppHeader, AppTabBar } from '@/components/app/AppTabBar';
import { MachinePicker } from '@/components/labs/MachinePicker';
import { C } from '@/lib/design/tokens';
import { walkthroughOffered } from '@/lib/arena/walkthroughSeen';
import type { MachineTotals } from '@/lib/home/carryOn';
import { fmtAway, useLivingPeek } from '@/lib/plant/useLivingPeek';

const noopSubscribe = () => () => undefined;

/** Whole plants first, then single units. A new plant is one more entry here. */
const WHOLE_PLANTS = [
  { id: 'pg', href: '/plant', name: 'Propylene glycol plant', poster: 'px-poster-overview', tag: null as string | null, line: null as string | null },
  { id: 'power', href: '/power', name: 'Keep the lights on', poster: 'px-poster-power', tag: 'NEW', line: 'Run a power station for one evening' },
];

export function PlantsScreen({ totals }: { totals: readonly MachineTotals[] }) {
  const offered = useSyncExternalStore(noopSubscribe, () => walkthroughOffered('pg'), () => true);
  const { savedAtMs } = useLivingPeek();

  return (
    <div className="min-h-dvh pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-12" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <AppHeader active="plants" />
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 pb-2 pt-4 lg:max-w-[1240px] lg:px-8 lg:pt-7">
        <h1 className="text-[22px] font-bold tracking-tight lg:text-[30px] lg:leading-none">Plants &amp; labs</h1>
        <span className="lg:hidden">
          <AccountButton />
        </span>
      </header>
      <main className="mx-auto max-w-3xl px-5 lg:max-w-[1240px] lg:px-8">
        <h2 className="mt-3 text-[17px] font-bold">{WHOLE_PLANTS.length > 1 ? 'Whole plants' : 'The whole plant'}</h2>
        <div className={`mt-2 grid gap-3 ${WHOLE_PLANTS.length > 1 ? 'sm:grid-cols-2' : ''}`}>
          {WHOLE_PLANTS.map((p) => (
            <Link
              key={p.id}
              href={p.href}
              className="px-lab-card focus-ring group relative flex aspect-[16/10] flex-col justify-end sm:aspect-[16/9] lg:aspect-[21/9] overflow-hidden rounded-3xl p-4"
            >
              <span className={`px-card-art absolute inset-0 ${p.poster}`} aria-hidden="true" />
              <span className="px-card-shade absolute inset-0" aria-hidden="true" />
              <span className="relative flex items-end justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-[16px] font-bold">
                    {p.name}
                    {p.tag && (
                      <span
                        className="ml-2 rounded px-1.5 py-0.5 align-middle text-[9px] font-extrabold tracking-[0.1em]"
                        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
                      >
                        {p.tag}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-[12.5px]" style={{ color: C.textSecondary }}>
                    {p.line ? p.line : !offered
                      ? 'Start with Gibbs · 3 min'
                      : savedAtMs !== null
                        ? `Yours · running for ${fmtAway(Date.now() - savedAtMs)}`
                        : 'Open the plant'}
                  </span>
                </span>
                <span
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full"
                  style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
                >
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </span>
            </Link>
          ))}
        </div>

        <div className="mt-7">
          <MachinePicker totals={totals} />
        </div>
      </main>
      <AppTabBar active="plants" />
    </div>
  );
}
