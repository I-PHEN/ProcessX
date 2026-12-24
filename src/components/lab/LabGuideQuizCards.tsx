'use client';

/**
 * Guide chapter list for the labs whose catalogues are written in code (P-100, V-102).
 * Same look and behaviour as the guided labs of T-101, E-100 and R-100.
 */

import { CheckCircle2, Pause, Play } from 'lucide-react';
import { MathText } from '@/components/ui/MathText';
import type { DirectorPlaybackStatus } from '@/lib/arena/directorTypes';
import type { LabGuideChapter } from '@/lib/arena/labGuide';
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
