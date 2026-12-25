'use client';

import { Loader2, Play } from 'lucide-react';
import { C } from '@/lib/design/tokens';

/**
 * The one welcome a new visitor gets on the plant or in a lab: be walked through it, or explore. The
 * tap also unlocks audio, which browsers block until the visitor touches the page.
 */
export function WalkthroughInvite({
  kicker,
  heading,
  blurb,
  minutes,
  ready,
  onStart,
  onSkip,
  drawerOpen = false,
}: {
  kicker: string;
  heading: string;
  blurb: string;
  minutes: number;
  /** The machine is on the stage. The card comes before it, so there is something to read meanwhile. */
  ready: boolean;
  onStart: () => void;
  onSkip: () => void;
  /** On desktop, centre over the stage beside the open workbench drawer (same offset as ArenaBottomDock). */
  drawerOpen?: boolean;
}) {
  return (
    <div
      role="dialog"
      aria-label="Welcome"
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
        // Never taken early and played later: a phone only lets his voice start inside the tap itself.
        disabled={!ready}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-extrabold transition-opacity duration-300 disabled:opacity-60"
        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
      >
        {ready ? <Play className="h-4 w-4" aria-hidden="true" /> : <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
        {ready ? `Walk me through · ${minutes} min` : 'Getting it ready…'}
      </button>
      <button
        type="button"
        onClick={onSkip}
        className="mt-2 w-full rounded-full border py-3 text-sm font-bold"
        style={{ borderColor: C.glassBorder, color: C.textPrimary }}
      >
        Let me explore
      </button>
    </div>
  );
}
