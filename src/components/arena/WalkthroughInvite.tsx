'use client';

import { Play } from 'lucide-react';
import { C } from '@/lib/design/tokens';

/**
 * The first thing a new visitor sees on the plant or in a lab: one idea, one button. The tap also
 * unlocks audio, which browsers block until the visitor touches the page.
 */
export function WalkthroughInvite({
  kicker,
  heading,
  blurb,
  minutes,
  onStart,
  onSkip,
  drawerOpen = false,
}: {
  kicker: string;
  heading: string;
  blurb: string;
  minutes: number;
  onStart: () => void;
  onSkip: () => void;
  /** On desktop, centre over the stage beside the open workbench drawer (same offset as ArenaBottomDock). */
  drawerOpen?: boolean;
}) {
  return (
    <div
      role="dialog"
      aria-label="Start with Gibbs"
      className={`pointer-events-auto absolute inset-x-3 bottom-24 z-40 mx-auto max-w-sm rounded-3xl border p-5 sm:bottom-28 ${
        drawerOpen ? 'md:right-[368px] xl:right-[388px]' : ''
      }`}
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        {kicker}
      </div>
      <h2 className="mt-1 text-lg font-bold leading-snug">{heading}</h2>
      <p className="mt-1 text-[13px]" style={{ color: C.textSecondary }}>
        {blurb}
      </p>
      <button
        type="button"
        onClick={onStart}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-extrabold"
        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
      >
        <Play className="h-4 w-4" aria-hidden="true" />
        Start with Gibbs · {minutes} min
      </button>
      <button
        type="button"
        onClick={onSkip}
        className="mt-3 w-full text-center text-[13px] underline underline-offset-4"
        style={{ color: C.textSecondary }}
      >
        Skip, let me explore
      </button>
    </div>
  );
}
