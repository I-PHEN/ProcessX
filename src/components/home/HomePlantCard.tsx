'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { fmtAway, useLivingPeek } from '@/lib/plant/useLivingPeek';

/** The student's own plant as a picture: one status line, one tap in. */
export function HomePlantCard() {
  const { savedAtMs, headline } = useLivingPeek();
  const status =
    savedAtMs === null
      ? 'Open your plant'
      : `Running for ${fmtAway(Date.now() - savedAtMs)} · ${headline ?? 'see what it did'}`;
  return (
    <Link
      href="/plant"
      className="px-lab-card focus-ring group relative mt-4 flex aspect-[16/10] flex-col justify-end overflow-hidden rounded-3xl p-4"
    >
      <span className="px-card-art absolute inset-0 px-poster-overview" aria-hidden="true" />
      <span className="px-card-shade absolute inset-0" aria-hidden="true" />
      <span className="relative flex items-end justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[16px] font-bold">Your plant</span>
          <span className="mt-0.5 block truncate text-[12.5px]" style={{ color: C.textSecondary }}>
            {status}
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
  );
}
