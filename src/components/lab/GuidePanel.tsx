'use client';

import {
  ArrowLeft,
  ArrowRight,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { getDirectorScriptForChapter } from '@/data/distillation/director-scripts';
import guideCatalogJson from '@/data/distillation/guide-chapters.json';
import type { DirectorPlaybackStatus } from '@/lib/arena/directorTypes';
import { C } from '@/lib/design/tokens';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { resolveProvenanceEntries } from '@/lib/distillation/knowledge';
import type { GuideChapter, GuideChaptersCatalog } from '@/lib/distillation/schema';
import { TIER_STYLE } from './LabTypes';

const guideCatalog = guideCatalogJson as GuideChaptersCatalog;

export interface GuidePanelProps {
  chapterIndex: number;
  onSelectChapter: (idx: number, chapter: GuideChapter) => void;
  onResetChapter: (chapter: GuideChapter) => void;
  onOpenProvenance: (provenanceId: string) => void;
  onAskGibbs?: (prompt: string) => void;
  directorStatus?: DirectorPlaybackStatus;
  directorScriptId?: string | null;
  directorBeatIndex?: number;
  directorHasAudio?: boolean;
  onPlayGuidedLab?: (chapter: GuideChapter, beatIdx?: number) => void;
  onPauseGuidedLab?: () => void;
  onResumeGuidedLab?: () => void;
  onReplayGuidedLab?: (chapter: GuideChapter) => void;
}

export function GuidePanel({
  chapterIndex,
  onSelectChapter,
  onResetChapter,
  onOpenProvenance,
  onAskGibbs,
  directorStatus = 'idle',
  directorScriptId = null,
  directorBeatIndex = 0,
  directorHasAudio = true,
  onPlayGuidedLab,
  onPauseGuidedLab,
  onResumeGuidedLab,
  onReplayGuidedLab,
}: GuidePanelProps) {
  const chapters = guideCatalog.chapters;
  const active = chapters[chapterIndex] ?? chapters[0];
  const provenance = resolveProvenanceEntries(active.provenanceIds);
  const script = getDirectorScriptForChapter(active.id);
  const isThisChapterActive = directorScriptId === active.id && directorStatus !== 'idle';
  const isPlaying = isThisChapterActive && directorStatus === 'playing';
  const isPaused = isThisChapterActive && directorStatus === 'paused';

  return (
    <div className="space-y-4">
      {/* Chapter progress strip */}
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-bold tracking-[0.14em]" style={{ color: C.accentPrimary }}>
          Episode {active.index} of {chapters.length}
        </span>
        <button
          type="button"
          onClick={() => onResetChapter(active)}
          className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-bold"
          style={{ borderColor: C.glassBorder, color: C.textSecondary }}
        >
          <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
          Reset stage
        </button>
      </div>

      {/* Chapter selector pills (01..06) */}
      <div className="grid grid-cols-6 gap-1.5">
        {chapters.map((ch, idx) => {
          const isCur = idx === chapterIndex;
          return (
            <button
              key={ch.id}
              type="button"
              onClick={() => onSelectChapter(idx, ch)}
              className="focus-ring rounded-lg border py-1.5 font-mono text-[10.5px] font-bold transition-colors"
              style={{
                borderColor: isCur ? C.accentPrimary : C.glassBorder,
                backgroundColor: isCur ? C.accentPrimary : C.bgBase,
                color: isCur ? C.onAccentPrimary : C.textSecondary,
              }}
            >
              0{ch.index}
            </button>
          );
        })}
      </div>

      {/* Active Chapter Card */}
      <div
        className="rounded-[16px] border p-4"
        style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
      >
        <h3 className="font-display text-[22px] font-medium leading-tight" style={{ color: C.textPrimary }}>
          {active.title}
        </h3>
        <p className="mt-1.5 text-[12.5px] font-semibold leading-snug" style={{ color: C.textPrimary }}>
          {active.subtitle}
        </p>

        {/* Guided Tour Director Transport */}
        {script && onPlayGuidedLab && (
          <div
            className="mt-3 rounded-xl border p-2.5"
            style={{ borderColor: C.chipBorder, backgroundColor: C.bgElevated }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="play-guided-lab-btn"
                onClick={() => {
                  if (isPlaying) onPauseGuidedLab?.();
                  else if (isPaused) onResumeGuidedLab?.();
                  else onPlayGuidedLab(active, 0);
                }}
                className="focus-ring inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10px] font-extrabold tracking-[0.06em]"
                style={{
                  borderColor: C.ctaBorder,
                  backgroundColor: isPlaying ? C.accentPrimary : C.ctaBg,
                  color: isPlaying ? C.onAccentPrimary : C.ctaText,
                }}
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3 w-3" aria-hidden="true" />
                    Pause
                  </>
                ) : isPaused ? (
                  <>
                    <Play className="h-3 w-3" aria-hidden="true" />
                    Resume
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3" aria-hidden="true" />
                    Play
                  </>
                )}
              </button>

              <div className="flex items-center gap-1.5">
                <span
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold"
                  style={{ borderColor: C.glassBorder, color: C.textSecondary }}
                >
                  <Volume2 className="h-2.5 w-2.5" style={{ color: C.accentPrimary }} aria-hidden="true" />
                  {directorHasAudio ? 'Studio voice' : 'Synced captions'}
                </span>
                {isThisChapterActive && (
                  <button
                    type="button"
                    onClick={() => onReplayGuidedLab?.(active)}
                    aria-label="Replay this episode"
                    className="focus-ring hover-band flex h-6 w-6 items-center justify-center rounded-full border"
                    style={{ borderColor: C.glassBorder, color: C.textSecondary }}
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Interactive beat timeline strip */}
            <div className="mt-2 grid grid-cols-1 gap-1">
              {script.beats.map((b, bIdx) => {
                const isCurBeat = isThisChapterActive && directorBeatIndex === bIdx;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onPlayGuidedLab(active, bIdx)}
                    className="focus-ring hover-band flex items-center justify-between rounded-lg border px-2 py-1 text-left font-mono text-[9.5px] font-semibold transition-colors"
                    style={{
                      borderColor: isCurBeat ? C.accentPrimary : C.glassBorder,
                      backgroundColor: isCurBeat ? C.chipBg : C.bgBase,
                      color: isCurBeat ? C.accentPrimary : C.textSecondary,
                    }}
                  >
                    <span className="truncate">
                      {bIdx + 1}. {b.title}
                    </span>
                    <span className="ml-2 shrink-0 text-[10px] opacity-75">
                      {isCurBeat && isPlaying ? 'LIVE' : 'JUMP'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <p className="mt-2.5 text-[12.5px] leading-relaxed" style={{ color: C.textSecondary }}>
          <MathText text={active.body} />
        </p>

        <EquationBlock equation={active.equation} compact className="mt-3" />

        {/* Provenance links */}
        <div className="mt-3 flex flex-wrap gap-1">
          {provenance.map((p) => {
            const st = TIER_STYLE[p.tier];
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpenProvenance(p.id)}
                className="focus-ring rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold"
                style={{ backgroundColor: st.bg, color: st.color, borderColor: st.border }}
              >
                {st.label} · {p.label}
              </button>
            );
          })}
        </div>

        {onAskGibbs && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t pt-2.5" style={{ borderColor: C.glassBorder }}>
            <button
              type="button"
              onClick={() =>
                onAskGibbs(
                  `Explain "${active.title}" interactively using the live column telemetry.`,
                )
              }
              className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold"
              style={{ borderColor: C.chipBorder, backgroundColor: C.chipBg, color: C.chipText }}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Ask Gibbs
            </button>
            <button
              type="button"
              onClick={() =>
                onAskGibbs(
                  `Quiz me with a 3-option concept check on "${active.title}".`,
                )
              }
              className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold"
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated, color: C.textPrimary }}
            >
              Quiz me on this
            </button>
          </div>
        )}
      </div>

      {/* Prev / Next Navigation */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={chapterIndex <= 0}
          onClick={() => onSelectChapter(chapterIndex - 1, chapters[chapterIndex - 1])}
          className="focus-ring hover-band inline-flex items-center gap-1.5 rounded-full border px-4 py-2 font-mono text-[11px] font-bold disabled:opacity-40"
          style={{ borderColor: C.glassBorder, color: C.textPrimary, backgroundColor: C.bgBase }}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          PREVIOUS
        </button>
        <button
          type="button"
          disabled={chapterIndex >= chapters.length - 1}
          onClick={() => onSelectChapter(chapterIndex + 1, chapters[chapterIndex + 1])}
          className="focus-ring inline-flex items-center gap-1.5 rounded-full border px-4 py-2 font-mono text-[11px] font-bold disabled:opacity-40"
          style={{
            borderColor: C.ctaBorder,
            backgroundColor: C.ctaBg,
            color: C.ctaText,
          }}
        >
          Next episode
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
