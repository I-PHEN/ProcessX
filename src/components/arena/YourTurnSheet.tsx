'use client';

import { useEffect, useRef, useState } from 'react';
import type { YourTurnRow } from '@/lib/arena/labOverview';
import { C } from '@/lib/design/tokens';

export type YourTurnPhase = 'predict' | 'watching' | 'reveal';

/**
 * Your turn: call what the fault will do, make it happen, step aside while Gibbs walks through it,
 * then see which calls were right and put the machine back. The sheet stays mounted while watching,
 * so the calls are kept.
 */
export function YourTurnSheet({
  phase,
  prompt,
  detail,
  predictions,
  runLabel,
  score,
  costLine,
  restoreLabel,
  restoredHeading,
  restoredText,
  doneLabel,
  onRun,
  onRestore,
  onDone,
  onSkip,
  drawerOpen = false,
}: {
  phase: YourTurnPhase;
  prompt: string;
  detail: string;
  predictions: ReadonlyArray<{ id: string; prompt: string }>;
  runLabel: string;
  /** Rows for the reveal, from the student's calls; the solver decides the truth. */
  score: (guesses: Readonly<Record<string, boolean>>) => YourTurnRow[];
  /** What this fault costs in a real plant, from the machine block. */
  costLine?: string | null;
  restoreLabel: string;
  restoredHeading: string;
  restoredText: string;
  doneLabel: string;
  onRun: () => void;
  onRestore: () => void;
  onDone: () => void;
  /** Leave without answering; no win is recorded. */
  onSkip: () => void;
  /** On desktop, centre over the stage beside the open workbench drawer (same offset as ArenaBottomDock). */
  drawerOpen?: boolean;
}) {
  const [guesses, setGuesses] = useState<Record<string, boolean>>({});
  const [restored, setRestored] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const rows = phase === 'reveal' ? score(guesses) : [];
  const right = rows.filter((r) => r.right).length;
  const allCalled = predictions.every((c) => typeof guesses[c.id] === 'boolean');

  // Move focus to the heading when the sheet opens, when the reveal appears and after the restore.
  useEffect(() => {
    headingRef.current?.focus();
  }, [phase, restored]);

  // Escape skips before the fault; on the reveal it finishes, so the win counts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (phase === 'predict') onSkip();
      else if (phase === 'reveal') onDone();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, onSkip, onDone]);

  if (phase === 'watching') return null;

  const kicker = (text: string) => (
    <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
      {text}
    </div>
  );
  const primary = 'mt-4 w-full rounded-full py-3 text-sm font-extrabold disabled:opacity-40';
  const primaryStyle = { backgroundColor: C.accentPrimary, color: C.bgBase };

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
            {prompt}
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: C.textSecondary }}>
            {detail}
          </p>
          <div className="mt-3 grid gap-2">
            {predictions.map((c) => (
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
          <button type="button" disabled={!allCalled} onClick={onRun} className={primary} style={primaryStyle}>
            {runLabel}
          </button>
          <button
            type="button"
            onClick={onSkip}
            className="mt-2 w-full py-1.5 text-center text-[13px] underline underline-offset-4"
            style={{ color: C.textSecondary }}
          >
            Skip, let me explore
          </button>
        </>
      ) : (
        <div aria-live="polite">
          {kicker(right === rows.length ? 'You called it' : `You called ${right} of ${rows.length}`)}
          <h2 id="your-turn-heading" ref={headingRef} tabIndex={-1} className="mt-1 text-xl font-bold outline-none">
            {restored ? restoredHeading : 'What really happened'}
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
              {costLine && <p className="mt-3 text-[13px] font-semibold">{costLine}</p>}
              <button
                type="button"
                onClick={() => {
                  onRestore();
                  setRestored(true);
                }}
                className={primary}
                style={primaryStyle}
              >
                {restoreLabel}
              </button>
            </>
          ) : (
            <>
              <p className="mt-2 text-[13px] leading-relaxed" style={{ color: C.textSecondary }}>
                {restoredText}
              </p>
              <button type="button" onClick={onDone} className={primary} style={primaryStyle}>
                {doneLabel}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
