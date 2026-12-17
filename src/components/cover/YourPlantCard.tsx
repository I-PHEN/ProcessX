'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight, Activity } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { ACCOUNTS_ENABLED, accountHint, accountHintServer, openAccountPanel, subscribeAccountHint } from '@/lib/account/state';
import { fmtAway, useLivingPeek } from '@/lib/plant/useLivingPeek';

/** "Your plant kept running": the way back in for someone who has left a plant running. */
export function YourPlantCard() {
  const { savedAtMs, headline } = useLivingPeek();
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  if (savedAtMs === null) return null;
  const away = Date.now() - savedAtMs;
  return (
    <>
      <Link
        href="/plant"
        className="px-rise focus-ring group mt-5 flex max-w-[440px] items-center gap-3 rounded-2xl border px-4 py-3 backdrop-blur-xl"
        style={{ borderColor: C.accentPrimary, background: C.glassBgStrong }}
      >
        <Activity className="h-5 w-5 shrink-0" style={{ color: C.accentPrimary }} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: C.textMuted }}>
            Your plant · running for {fmtAway(away)} since you left
          </span>
          <span className="mt-0.5 block text-[14px] font-semibold" style={{ color: C.textPrimary }}>
            {headline ?? 'See what it did while you were away'}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 text-[13px] font-semibold" style={{ color: C.accentPrimary }}>
          Open my plant
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </Link>
      {ACCOUNTS_ENABLED && !hint && (
        <button
          type="button"
          onClick={() => openAccountPanel('living')}
          className="focus-ring mt-2 text-[13px] underline underline-offset-4"
          style={{ color: C.textSecondary }}
        >
          Sign in to get your own Home
        </button>
      )}
      <Link
        href="/predict"
        className="focus-ring mt-2 block text-[13px] font-semibold"
        style={{ color: C.accentPrimary }}
      >
        Today&rsquo;s prediction · 3 min →
      </Link>
    </>
  );
}
