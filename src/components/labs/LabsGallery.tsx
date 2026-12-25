'use client';

import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { AccountButton } from '@/components/account/AccountButton';
import { ProcessXMark, ProcessXName } from '@/components/brand/ProcessXMark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { C } from '@/lib/design/tokens';
import type { MachineTotals } from '@/lib/home/carryOn';
import { MachinePicker } from './MachinePicker';

const PLANTS = [
  { href: '/power', name: 'Keep the lights on', line: 'Run a power station for one evening', poster: 'px-poster-power' },
  { href: '/plant', name: 'The propylene glycol plant', line: 'From feed tank to product tank', poster: 'px-poster-overview' },
] as const;

/** Every machine: a few to start with, the rest by what they do. */
export function LabsGallery({ totals }: { totals: readonly MachineTotals[] }) {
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
        <h1 className="px-h2 !mt-0">
          Pick a <span className="italic" style={{ color: C.accentPrimary }}>machine.</span>
        </h1>
        <p className="mb-8 mt-3 max-w-[560px] text-[15px] leading-relaxed" style={{ color: C.textSecondary }}>
          Cut it open, run its physics and break it on purpose, with Gibbs beside you.
        </p>
        <MachinePicker totals={totals} />
        <h2 className="mb-2 mt-8 text-[17px] font-bold sm:mb-3 sm:mt-10">See them work together</h2>
        <div className="grid gap-2 sm:grid-cols-2 sm:gap-3">
          {PLANTS.map((p) => (
            <Link key={p.href} href={p.href} className="focus-ring hover-band flex items-center gap-4 rounded-[20px] border p-2.5 pr-5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
              <span className={`px-card-art ${p.poster} h-16 w-24 shrink-0 rounded-xl`} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-bold leading-tight">{p.name}</span>
                <span className="mt-1 block text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>
                  {p.line}
                </span>
              </span>
              <ArrowRight className="h-5 w-5 shrink-0" style={{ color: C.accentPrimary }} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
