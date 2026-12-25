'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { fmtAway, useLivingPeek } from '@/lib/plant/useLivingPeek';

/** One line of news from their own plant. Nothing at all until there is some. */
export function WhileAway() {
  const { savedAtMs, headline } = useLivingPeek();
  if (savedAtMs === null || !headline) return null;
  return (
    <section aria-labelledby="away-title" className="mt-6">
      <h2 id="away-title" className="text-[16px] font-bold">At your plant</h2>
      <Link href="/plant" className="px-lab-card focus-ring mt-2 flex items-center gap-3 rounded-[20px] p-4">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold">It ran for {fmtAway(Date.now() - savedAtMs)}</span>
          <span className="mt-0.5 block text-[13.5px]" style={{ color: C.textSecondary }}>{headline}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />
      </Link>
    </section>
  );
}
