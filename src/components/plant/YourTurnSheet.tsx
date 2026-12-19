'use client';

import { useEffect, useRef, useState } from 'react';
import { C } from '@/lib/design/tokens';
import { scoreYourTurn, type YourTurnChallenge } from '@/data/plant/director-scripts';
import type { PlantResult } from '@/lib/plant/schema';
import { formatPlantReadout } from '@/lib/plant/stageReadouts';

export type YourTurnPhase = 'predict' | 'watching' | 'reveal';

/**
 * Your turn after "Follow one molecule": call three knock-on effects, cut the cooling water, step
 * aside while Gibbs walks the effects back through the plant, then see which calls were right and
 * put the water back. The sheet stays mounted while watching, so the calls are kept.
 */
export function YourTurnSheet({
  challenge,
  phase,
  current,
  outcome,
  onCut,
  onRestore,
  onDone,
  onSkip,
  drawerOpen = false,
}: {
  challenge: YourTurnChallenge;
  phase: YourTurnPhase;
  /** The live plant: shows the recovery after the water goes back. */
  current: PlantResult;
  /** Before and after the cut, frozen when the follow-up ends. */
  outcome: { before: PlantResult; after: PlantResult } | null;
  onCut: () => void;
  onRestore: () => void;
  onDone: (score: { right: number; total: number }) => void;
  /** Leave without answering; no win is recorded. */
  onSkip?: () => void;
  /** On desktop, centre over the stage beside the open workbench drawer (same offset as ArenaBottomDock). */
  drawerOpen?: boolean;
}) {
  const [guesses, setGuesses] = useState<Record<string, boolean>>({});
  const [restored, setRestored] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const rows = phase === 'reveal' && outcome ? scoreYourTurn(challenge, guesses, outcome.before, outcome.after) : [];
  const right = rows.filter((r) => r.right).length;
  const allCalled = challenge.claims.every((c) => typeof guesses[c.id] === 'boolean');

  // Move focus to the heading when the sheet opens, when the reveal appears and after the restore.
  useEffect(() => {
    headingRef.current?.focus();
  }, [phase, restored]);

  // Escape skips before the cut; on the reveal it finishes like "Explore the plant", so the win counts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (phase === 'predict') onSkip?.();
      else if (phase === 'reveal') onDone({ right, total: rows.length });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, onSkip, onDone, right, rows.length]);

  if (phase === 'watching') return null;

  const kicker = (text: string) => (
    <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
      {text}
    </div>
  );
  const primary = 'mt-4 w-full rounded-full py-3 text-sm font-extrabold disabled:opacity-40';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="your-turn-heading"
      className={`pointer-events-auto absolute inset-x-0 bottom-0 z-40 mx-auto max-w-md rounded-t-3xl border-t p-5 pb-7 ${
        drawerOpen ? 'md:right-[368px] xl:right-[388px]' : ''
      }`}
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      {phase === 'predict' ? (
        <>
          {kicker('Your turn')}
          <h2 id="your-turn-heading" ref={headingRef} tabIndex={-1} className="mt-1 text-base font-bold leading-snug outline-none">
            {challenge.prompt}
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: C.textSecondary }}>
            {challenge.detail}
          </p>
          <div className="mt-3 grid gap-2">
            {challenge.claims.map((c) => (
              <div
                key={c.id}
                role="group"
                aria-label={c.prompt}
                className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                style={{ borderColor: C.glassBorder }}
              >
                <span className="text-sm font-semibold">{c.prompt}</span>
                <span className="flex shrink-0 gap-1.5">
                  {([true, false] as const).map((yes) => (
                    <button
                      key={String(yes)}
                      type="button"
                      aria-pressed={guesses[c.id] === yes}
                      onClick={() => setGuesses((g) => ({ ...g, [c.id]: yes }))}
                      className="rounded-full border px-3 py-1 text-[13px] font-bold"
                      style={{
                        borderColor: guesses[c.id] === yes ? C.accentPrimary : C.glassBorder,
                        backgroundColor: guesses[c.id] === yes ? 'rgba(245,165,36,0.08)' : 'transparent',
                      }}
                    >
                      {yes ? 'Yes' : 'No'}
                    </button>
                  ))}
                </span>
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={!allCalled}
            onClick={onCut}
            className={primary}
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            {challenge.cutLabel}
          </button>
          {onSkip && (
            <button
              type="button"
              onClick={onSkip}
              className="mt-2 w-full py-1.5 text-center text-[13px] underline underline-offset-4"
              style={{ color: C.textSecondary }}
            >
              Skip, let me explore
            </button>
          )}
        </>
      ) : (
        <div aria-live="polite">
          {kicker(right === rows.length ? 'You called it' : `You called ${right} of ${rows.length}`)}
          <h2 id="your-turn-heading" ref={headingRef} tabIndex={-1} className="mt-1 text-xl font-bold outline-none">
            {restored ? 'The plant is back' : 'What really happened'}
          </h2>
          {!restored ? (
            <>
              <ul className="mt-2 grid gap-1.5">
                {rows.map((r) => (
                  <li key={r.id} className="text-[13px] leading-snug">
                    <span className="font-semibold">{r.prompt}:</span>{' '}
                    <span style={{ color: C.textSecondary }}>
                      {r.truth ? 'Yes' : 'No'}, {r.before} → {r.after}. You said {r.guess ? 'yes' : 'no'}.
                    </span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => {
                  onRestore();
                  setRestored(true);
                }}
                className={primary}
                style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
              >
                {challenge.restoreLabel}
              </button>
            </>
          ) : (
            <>
              <p className="mt-2 text-[13px] leading-relaxed" style={{ color: C.textSecondary }}>
                R-100 is back at {formatPlantReadout('r100.tempC', current).text} and the column’s top product at{' '}
                {formatPlantReadout('t101.topPurity', current).text}.
              </p>
              <button
                type="button"
                onClick={() => onDone({ right, total: rows.length })}
                className={primary}
                style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
              >
                Explore the plant
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
