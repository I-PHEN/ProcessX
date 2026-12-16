'use client';

import { useEffect, useRef, useState } from 'react';
import { C } from '@/lib/design/tokens';
import { answerYourTurn, type YourTurnChoice, type YourTurnQuestion } from '@/data/plant/director-scripts';
import type { PlantResult } from '@/lib/plant/schema';

const CHOICES: Array<{ id: YourTurnChoice; label: string }> = [
  { id: 'up', label: 'Goes up' },
  { id: 'same', label: 'Stays about the same' },
  { id: 'down', label: 'Goes down' },
];

/**
 * One prediction on the same plant, then the truth. `onRun` applies the change to the live plant
 * and returns the before and after results, so the student watches the answer arrive.
 */
export function YourTurnSheet({
  question,
  current,
  onRun,
  onDone,
  onSkip,
  drawerOpen = false,
}: {
  question: YourTurnQuestion;
  current: PlantResult;
  onRun: () => { before: PlantResult; after: PlantResult };
  onDone: (outcome: { guess: YourTurnChoice; truth: YourTurnChoice }) => void;
  /** Leave without answering; no win is recorded. */
  onSkip?: () => void;
  /** On desktop, centre over the stage beside the open workbench drawer (same offset as ArenaBottomDock). */
  drawerOpen?: boolean;
}) {
  const [guess, setGuess] = useState<YourTurnChoice | null>(null);
  const [outcome, setOutcome] = useState<{ truth: YourTurnChoice; before: number; after: number } | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const showingOutcome = outcome !== null;

  // Move focus to the heading when the sheet opens and again when the result appears.
  useEffect(() => {
    headingRef.current?.focus();
  }, [showingOutcome]);

  // Escape skips the question, but on the result it finishes like "Explore the plant" so the win counts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (outcome && guess) onDone({ guess, truth: outcome.truth });
      else if (!outcome) onSkip?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSkip, onDone, outcome, guess]);

  const run = () => {
    if (!guess) return;
    const { before, after } = onRun();
    setOutcome({ truth: answerYourTurn(question, before, after), before: question.measure(before), after: question.measure(after) });
  };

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
      {!outcome ? (
        <>
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
            Your turn
          </div>
          <h2 id="your-turn-heading" ref={headingRef} tabIndex={-1} className="mt-1 text-base font-bold leading-snug outline-none">{question.prompt}</h2>
          <p className="mt-1 text-[12.5px]" style={{ color: C.textSecondary }}>
            {question.detail(current)}
          </p>
          <div className="mt-3 grid gap-2">
            {CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={guess === c.id}
                onClick={() => setGuess(c.id)}
                className="rounded-xl border px-3 py-2.5 text-left text-sm font-semibold"
                style={{
                  borderColor: guess === c.id ? C.accentPrimary : C.glassBorder,
                  backgroundColor: guess === c.id ? 'rgba(245,165,36,0.08)' : 'transparent',
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={!guess}
            onClick={run}
            className="mt-4 w-full rounded-full py-3 text-sm font-extrabold disabled:opacity-40"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Lock in and run it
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
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
            {guess === outcome.truth ? 'You called it' : 'Not quite'}
          </div>
          <h2 id="your-turn-heading" ref={headingRef} tabIndex={-1} className="mt-1 text-xl font-bold outline-none">
            {question.format(outcome.before)} → {question.format(outcome.after)}
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed" style={{ color: C.textSecondary }}>
            {question.why(outcome.before, outcome.after)}
          </p>
          <button
            type="button"
            onClick={() => onDone({ guess: guess!, truth: outcome.truth })}
            className="mt-4 w-full rounded-full py-3 text-sm font-extrabold"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Explore the plant
          </button>
        </div>
      )}
    </div>
  );
}
