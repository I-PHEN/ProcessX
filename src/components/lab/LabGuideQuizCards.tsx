'use client';

/**
 * Guide chapter list and quiz card for the labs whose catalogues are written in code (P-100, V-102).
 * Same look and behaviour as the guided labs and quizzes of T-101, E-100 and R-100.
 */

import { useState } from 'react';
import { CheckCircle2, Pause, Play } from 'lucide-react';
import { MathText } from '@/components/ui/MathText';
import type { DirectorPlaybackStatus } from '@/lib/arena/directorTypes';
import type { LabGuideChapter, LabQuizItem, QuizOptionId } from '@/lib/arena/labGuide';
import { C } from '@/lib/design/tokens';

export function LabGuideCard<TInput, TTab extends string>({
  tag,
  chapters,
  chapterIndex,
  onSelectChapter,
  directorStatus,
  directorScriptId,
  directorBeatIndex,
  onPlay,
  onPause,
  onResume,
}: {
  tag: string;
  chapters: Array<LabGuideChapter<TInput, TTab>>;
  chapterIndex: number;
  onSelectChapter: (idx: number, chapter: LabGuideChapter<TInput, TTab>) => void;
  directorStatus: DirectorPlaybackStatus;
  directorScriptId: string | null;
  directorBeatIndex: number;
  onPlay: (chapter: LabGuideChapter<TInput, TTab>) => void;
  onPause: () => void;
  onResume: () => void;
}) {
  return (
    <div className="space-y-2 rounded-[16px] border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
      <div className="flex items-center justify-between text-[12px] font-medium">
        <span style={{ color: C.accentPrimary }}>
          {tag} guided labs ({chapters.length})
        </span>
        <span className="font-mono text-[10px]" style={{ color: C.textMuted }}>
          Ch {chapterIndex + 1}/{chapters.length}
        </span>
      </div>
      <div className="space-y-1.5">
        {chapters.map((ch, idx) => {
          const selected = idx === chapterIndex;
          const playingThis = directorScriptId === ch.id && directorStatus === 'playing';
          const pausedThis = directorScriptId === ch.id && directorStatus === 'paused';
          return (
            <div
              key={ch.id}
              className="rounded-xl border p-2"
              style={{
                borderColor: selected ? C.accentPrimary : C.glassBorder,
                backgroundColor: selected ? C.bgElevated : 'transparent',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <button type="button" onClick={() => onSelectChapter(idx, ch)} className="focus-ring min-w-0 flex-1 text-left">
                  <div className="font-mono text-[10px] font-bold" style={{ color: C.textMuted }}>
                    CHAPTER {ch.number} · {ch.durationHint}
                  </div>
                  <div className="text-[12.5px] font-bold" style={{ color: C.textPrimary }}>
                    {ch.title}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (playingThis) onPause();
                    else if (pausedThis) onResume();
                    else onPlay(ch);
                  }}
                  className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                  style={{
                    borderColor: playingThis ? C.accentPrimary : C.ctaBorder,
                    backgroundColor: playingThis ? C.accentPrimary : C.ctaBg,
                    color: playingThis ? C.onAccentPrimary : C.ctaText,
                  }}
                >
                  {playingThis ? (
                    <>
                      <Pause className="h-3 w-3" aria-hidden="true" />
                      Step {directorBeatIndex + 1}
                    </>
                  ) : pausedThis ? (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      Play tour
                    </>
                  )}
                </button>
              </div>
              {selected && (
                <div className="mt-1.5 space-y-1.5 text-[11.5px] leading-snug" style={{ color: C.textSecondary }}>
                  <p>{ch.tagline}</p>
                  <p>
                    <MathText text={ch.narrative} />
                  </p>
                  <ul className="space-y-1">
                    {ch.keyTakeaways.map((k) => (
                      <li key={k} className="flex gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" style={{ color: C.statusSuccess }} aria-hidden="true" />
                        <span>
                          <MathText text={k} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function LabQuizCard<TInput>({
  tag,
  items,
  activeQuizId,
  onLoadQuizItem,
  completedIds,
  onMarkCompleted,
  onAskGibbs,
}: {
  tag: string;
  items: Array<LabQuizItem<TInput>>;
  activeQuizId: string | null;
  onLoadQuizItem: (q: LabQuizItem<TInput>) => void;
  completedIds: string[];
  onMarkCompleted: (id: string) => void;
  onAskGibbs?: (prompt: string) => void;
}) {
  const [choices, setChoices] = useState<Record<string, QuizOptionId>>({});
  const active = items.find((q) => q.id === activeQuizId) ?? items[0];
  if (!active) return null;
  const choice = choices[active.id];
  const idx = items.indexOf(active);
  const next = items[idx + 1] ?? null;
  return (
    <div className="space-y-2 rounded-[16px] border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
      <div className="flex items-center justify-between gap-2 text-[12px] font-medium">
        <span style={{ color: C.accentPrimary }}>
          {tag} quiz ({completedIds.length}/{items.length})
        </span>
        <div className="flex flex-wrap gap-1">
          {items.map((q, i) => (
            <button
              key={q.id}
              type="button"
              aria-label={`Question ${i + 1}`}
              onClick={() => onLoadQuizItem(q)}
              className="focus-ring h-5 w-5 rounded-full border text-[10px]"
              style={{
                borderColor: q.id === active.id ? C.accentPrimary : C.glassBorder,
                backgroundColor: completedIds.includes(q.id) ? 'rgba(22,163,74,0.18)' : q.id === active.id ? C.bgElevated : 'transparent',
                color: C.textPrimary,
              }}
            >
              {i + 1}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9.5px] uppercase" style={{ color: C.textMuted }}>
          {active.topic}
        </span>
        <span className="truncate text-[10.5px]" style={{ color: C.textMuted }}>
          Plant set to: {active.setupLabel}
        </span>
      </div>
      <p className="text-[12.5px] font-semibold leading-snug" style={{ color: C.textPrimary }}>
        <MathText text={active.question} />
      </p>
      <div className="space-y-1">
        {active.options.map((opt) => {
          const answered = Boolean(choice);
          const picked = choice === opt.id;
          const correct = opt.id === active.correctOptionId;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setChoices((p) => ({ ...p, [active.id]: opt.id }));
                if (correct) onMarkCompleted(active.id);
              }}
              className="focus-ring hover-band flex w-full items-start gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11.5px]"
              style={{
                borderColor: answered && correct ? C.statusSuccess : picked && !correct ? C.statusError : C.glassBorder,
                backgroundColor: C.bgElevated,
                color: C.textPrimary,
              }}
            >
              <strong className="font-mono uppercase">{opt.id}.</strong>
              <span>
                <MathText text={opt.label} />
              </span>
            </button>
          );
        })}
      </div>
      {choice && (
        <div className="space-y-1.5 rounded-xl border px-2.5 py-2 text-[11.5px] leading-snug" style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
          <p>
            <strong style={{ color: choice === active.correctOptionId ? C.statusSuccess : C.statusError }}>
              {choice === active.correctOptionId ? 'Right. ' : 'Not quite. '}
            </strong>
            <MathText text={active.explanation} />
          </p>
          <div className="flex flex-wrap gap-1.5">
            {next && (
              <button
                type="button"
                onClick={() => onLoadQuizItem(next)}
                className="focus-ring rounded-full border px-2.5 py-1 text-[11.5px] font-medium"
                style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}
              >
                Next question
              </button>
            )}
            {onAskGibbs && (
              <button
                type="button"
                onClick={() => onAskGibbs(`Explain the answer to this quiz question in the live plant: ${active.question}`)}
                className="focus-ring rounded-full border px-2.5 py-1 text-[11.5px]"
                style={{ borderColor: C.glassBorder, color: C.textSecondary }}
              >
                Ask Gibbs why
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
