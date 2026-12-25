'use client';

import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { AccountButton } from '@/components/account/AccountButton';
import { ProcessXMark, ProcessXName } from '@/components/brand/ProcessXMark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { C } from '@/lib/design/tokens';
import type { MachineTotals } from '@/lib/home/carryOn';
import { MachinePicker } from './MachinePicker';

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
        <Link href="/plant" className="focus-ring hover-band mt-8 flex items-center gap-4 rounded-[20px] border p-2.5 pr-5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
          <span className="px-card-art px-poster-overview h-16 w-24 shrink-0 rounded-xl" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-bold leading-tight">See them work together</span>
            <span className="mt-1 block text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>
              A whole plant, from feed tank to product
            </span>
          </span>
          <ArrowRight className="h-5 w-5 shrink-0" style={{ color: C.accentPrimary }} aria-hidden="true" />
        </Link>
      </main>
    </div>
  );
}
