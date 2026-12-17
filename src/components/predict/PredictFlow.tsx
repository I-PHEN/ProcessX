'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { EquationLine } from '@/components/predict/EquationLine';
import { PredictGraph } from '@/components/predict/PredictGraph';
import { PredictResult } from '@/components/predict/PredictResult';
import { accountHint, accountHintServer, subscribeAccountHint } from '@/lib/account/state';
import { track } from '@/lib/analytics/track';
import { recordWin } from '@/lib/capture/firstWin';
import { C } from '@/lib/design/tokens';
import { todayKey } from '@/lib/frontDoor/memory';
import { dailyQuestions, TOPIC_LABELS, weekTopic } from '@/lib/predict/schedule';
import { accuracyPct, bandWord, scoreGuess } from '@/lib/predict/scoring';
import { solveQuestion } from '@/lib/predict/solve';
import { readRecord, writeRecord } from '@/lib/predict/store';
import type { Band, Confidence, PredictAnswer, PredictRecord } from '@/lib/predict/types';

const CONFIDENCE: Array<{ id: Confidence; label: string }> = [
  { id: 'guess', label: 'A guess' },
  { id: 'fairly', label: 'Fairly sure' },
  { id: 'very', label: 'Very sure' },
];

/** True once the server has the result. */
async function upload(record: PredictRecord): Promise<boolean> {
  if (record.uploaded || record.answers.length !== 3) return false;
  const res = await fetch('/api/predict', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ day: record.day, answers: record.answers }),
  }).catch(() => null);
  if (!res?.ok) return false;
  writeRecord({ ...record, uploaded: true });
  return true;
}

/**
 * Today's three: predict (drag the line, say how sure), reveal (the real answer draws in, the
 * equation lights the term that drove it, why in a few sentences), then the result.
 */
export function PredictFlow({ day: dayProp }: { day?: string }) {
  // pinned at mount: a session that crosses UTC midnight keeps one day's questions, record and upload
  const [day] = useState(() => dayProp ?? todayKey());
  const solved = useMemo(() => dailyQuestions(day).map(solveQuestion), [day]);
  const [record, setRecord] = useState<PredictRecord>(
    () => readRecord(day) ?? { day, answers: [], bands: [], completedAt: null, uploaded: false },
  );
  // Reloading mid-reveal returns to that reveal with the saved guess: a guess is final once locked in.
  const resumed = record.completedAt === null && record.answers.length > 0 ? record.answers[record.answers.length - 1] : null;
  const [step, setStep] = useState(() => (resumed ? Math.min(resumed.index, 2) : 0));
  const [revealed, setRevealed] = useState(() => resumed !== null);
  const [guess, setGuess] = useState(() => resumed?.guess ?? solved[0].before);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [justFinished, setJustFinished] = useState(false);
  const finishedRef = useRef(record.completedAt !== null);
  const uploadingRef = useRef(false);
  const questionRef = useRef<HTMLHeadingElement>(null);
  const revealRef = useRef<HTMLParagraphElement>(null);
  const movedRef = useRef(false);
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  const done = record.completedAt !== null;

  // A result finished while signed out reaches the account as soon as the student signs in.
  useEffect(() => {
    if (!done || !hint || record.uploaded || uploadingRef.current) return;
    uploadingRef.current = true;
    void upload(record)
      .then((ok) => {
        if (ok) setRecord((r) => (r.day === record.day ? { ...r, uploaded: true } : r));
      })
      .finally(() => {
        uploadingRef.current = false;
      });
  }, [done, hint, record]);

  // Keep focus with the content: the reveal after locking in, the question after Next.
  useEffect(() => {
    if (!movedRef.current) return;
    if (revealed) revealRef.current?.focus();
    else questionRef.current?.focus();
  }, [step, revealed]);

  const live = (
    <div aria-live="polite" role="status" className="sr-only">
      {announcement}
    </div>
  );

  if (done) {
    return (
      <>
        {live}
        <PredictResult day={day} bands={record.bands} focusHeading={justFinished} />
      </>
    );
  }

  const q = solved[step];
  const t = q.template;
  const band: Band | null = revealed ? scoreGuess(t.bands, guess, q.after) : null;

  const lockIn = () => {
    if (!confidence || record.answers.some((a) => a.index === q.index)) return;
    const answer: PredictAnswer = { index: q.index, guess, confidence };
    const next: PredictRecord = {
      ...record,
      answers: [...record.answers.filter((a) => a.index !== q.index), answer],
      bands: [...record.bands.slice(0, step), scoreGuess(t.bands, guess, q.after)],
    };
    writeRecord(next);
    setRecord(next);
    movedRef.current = true;
    setAnnouncement(`${bandWord(scoreGuess(t.bands, guess, q.after))} · real answer ${q.after.toFixed(t.decimals)} ${t.unit}`);
    setRevealed(true);
  };

  const nextQuestion = () => {
    if (step < 2) {
      movedRef.current = true;
      setAnnouncement('');
      setStep(step + 1);
      setGuess(solved[step + 1].before);
      setConfidence(null);
      setRevealed(false);
      return;
    }
    const finished: PredictRecord = { ...record, completedAt: Date.now() };
    writeRecord(finished);
    setRecord(finished);
    setAnnouncement('');
    setJustFinished(true);
    if (!finishedRef.current) {
      finishedRef.current = true;
      track('predict_complete', { day, score: accuracyPct(finished.bands) });
      recordWin('predict');
    }
  };

  return (
    <>
    {live}
    <article className="rounded-3xl p-5" style={{ backgroundColor: C.bgElevated }} aria-labelledby="predict-q">
      <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        <span>Daily Predict · {TOPIC_LABELS[weekTopic(day)]}</span>
        <span style={{ color: C.textMuted }}>{step + 1} of 3</span>
      </div>
      <h1 id="predict-q" ref={questionRef} tabIndex={-1} className="mt-2 text-[18px] font-bold leading-snug outline-none">{t.change(q.value)}</h1>
      <p className="mt-1 text-[14px]" style={{ color: C.textSecondary }}>{t.question}</p>

      <PredictGraph
        range={t.range}
        decimals={t.decimals}
        unit={t.unit}
        label={t.measureLabel}
        before={q.before}
        guess={guess}
        onGuess={revealed ? undefined : setGuess}
        truth={revealed ? q.after : undefined}
      />

      {!revealed ? (
        <>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="How sure are you?">
            {CONFIDENCE.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={confidence === c.id}
                onClick={() => setConfidence(c.id)}
                className="focus-ring rounded-full border px-3 py-1.5 text-[12.5px] font-semibold"
                style={{ borderColor: confidence === c.id ? C.accentPrimary : C.glassBorder, color: confidence === c.id ? C.accentPrimary : C.textSecondary }}
              >
                {c.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={!confidence}
            onClick={lockIn}
            className="focus-ring mt-4 w-full rounded-full py-3 text-sm font-extrabold disabled:opacity-40"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Lock in my guess
          </button>
        </>
      ) : (
        <div>
          <p ref={revealRef} tabIndex={-1} className="mt-3 text-[13px] font-bold outline-none" style={{ color: band === 'green' ? C.statusSuccess : band === 'yellow' ? C.statusWarning : C.statusError }}>
            {band ? bandWord(band) : ''} · real answer {q.after.toFixed(t.decimals)} {t.unit}
          </p>
          <div className="mt-3">
            <EquationLine text={t.equation.text} highlight={t.equation.highlight} />
          </div>
          <p className="mt-3 text-[13.5px] leading-relaxed" style={{ color: C.textSecondary }}>{t.why(q.before, q.after, q.value)}</p>
          <Link href={t.unitHref} className="focus-ring mt-2 inline-block text-[13px] underline underline-offset-4" style={{ color: C.textSecondary }}>
            See it in 3D
          </Link>
          <button
            type="button"
            onClick={nextQuestion}
            className="focus-ring mt-4 w-full rounded-full py-3 text-sm font-extrabold"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            {step < 2 ? 'Next prediction' : 'See my result'}
          </button>
        </div>
      )}
    </article>
    </>
  );
}

export function PredictPageShell() {
  const home = typeof window !== 'undefined' && accountHint() ? '/home' : '/';
  return (
    <div className="min-h-dvh pb-[calc(2rem+env(safe-area-inset-bottom))]" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <header className="mx-auto flex max-w-md items-center px-5 pt-4">
        <Link href={home} aria-label="Back" className="px-icon-btn focus-ring">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
      </header>
      <main className="mx-auto max-w-md px-5 pt-3">
        <PredictFlow />
      </main>
    </div>
  );
}
