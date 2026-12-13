'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { AccountButton } from '@/components/account/AccountButton';
import { ProcessXMark, ProcessXName } from '@/components/brand/ProcessXMark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { ACCOUNTS_ENABLED, accountHint, accountHintServer, subscribeAccountHint } from '@/lib/account/state';
import { liveLabs } from '@/lib/arena/equipmentRegistry';
import { C } from '@/lib/design/tokens';
import { LabCard } from './LabCard';

/** Every lab, in the order the feed travels through the plant. */
export function LabsGallery() {
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  const labs = liveLabs();
  const lockedCount = ACCOUNTS_ENABLED && !hint ? labs.filter((l) => l.access === 'account').length : 0;

  return (
    <div className="relative min-h-dvh" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <header className="mx-auto flex w-full max-w-[1320px] items-center justify-between px-5 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            aria-label="Back to the ProcessX home page"
            className="px-icon-btn focus-ring"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <ProcessXMark size={26} />
          <span className="font-display text-xl font-medium tracking-tight">
            <ProcessXName />
          </span>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <AccountButton />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1320px] px-5 pb-20 pt-6 sm:px-8">
        <p className="px-kicker">All labs</p>
        <h1 className="px-h2">
          Every unit, <span className="italic" style={{ color: C.accentPrimary }}>on its own.</span>
        </h1>
        <p className="mt-3 max-w-[620px] text-[15px] leading-relaxed" style={{ color: C.textSecondary }}>
          Open any unit of the propylene glycol plant by itself: cut it open, run its physics and break it on
          purpose with Gibbs beside you.
          {lockedCount > 0 && ` ${lockedCount} of them open after a free sign-in.`}
        </p>

        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {labs.map((lab) => (
            <LabCard key={lab.id} lab={lab} locked={ACCOUNTS_ENABLED && !hint && lab.access === 'account'} />
          ))}
          <Link
            href="/plant"
            className="px-lab-card focus-ring group relative flex aspect-[4/3] flex-col justify-end overflow-hidden rounded-[22px] p-5"
          >
            <span className="px-card-art absolute inset-0 px-poster-overview" aria-hidden="true" />
            <span className="px-card-shade absolute inset-0" aria-hidden="true" />
            <span className="relative flex items-end justify-between gap-3">
              <span>
                <span className="font-mono text-[11px] font-semibold tracking-[0.14em]" style={{ color: C.accentPrimary }}>
                  ALL UNITS
                </span>
                <span className="font-display mt-1 block text-[1.5rem] font-medium leading-tight">The connected plant</span>
              </span>
              <span className="px-icon-btn h-10 w-10" style={{ color: C.textPrimary }}>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </span>
            </span>
          </Link>
        </div>
      </main>
    </div>
  );
}
