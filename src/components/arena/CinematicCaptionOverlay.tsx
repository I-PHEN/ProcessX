'use client';

/**
 * Netflix-style lower-third subtitle & transport overlay for ProcessX:
 * - Zero `backdrop-filter: blur()` over WebGL (uses solid high-contrast cinema scrim).
 * - Strict 1–2 line balanced cues with broadcast text-shadow and smooth cue fade.
 * - Direct DOM-ref progress hairline (`scaleX`) driven in rAF for zero 60 Hz React re-renders.
 * - Supports both Prerecorded/Live Director Tours and Live SSE Streaming Gibbs replies.
 */

import { MathText } from '@/components/ui/MathText';
import { useState, type CSSProperties, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Compass,
  FileText,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sliders,
  Subtitles,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import type { SubtitleCue } from '@/lib/audio/subtitleCues';
import type { DirectorPlaybackStatus } from '@/lib/arena/directorTypes';
import type { CaughtAndRewritten, GroundedMatch } from '@/lib/gibbs/engine';

export interface CaptionActionSummary {
  kind: string;
  narration: string;
  summaryDeltas?: Array<{ field: string; label: string; from: string; to: string }>;
}

export interface CaptionSocraticCard {
  prompt: string;
  options: Array<{ id: 'a' | 'b' | 'c'; label: string }>;
  correctOptionId: 'a' | 'b' | 'c';
  explanation: string;
  focusPartId?: string;
  provenanceId?: string;
}

export interface DirectorCaptionProps {
  scriptTitle: string;
  chapterLabel?: string;
  beatTitle: string;
  beatIndex: number;
  totalBeats: number;
  status: DirectorPlaybackStatus;
  hasAudio: boolean;
  muted: boolean;
  captionsEnabled: boolean;
  activeCue: SubtitleCue | null;
  registerProgressBar: (el: HTMLDivElement | null) => void;
  onTogglePlayPause: () => void;
  onPrevBeat: () => void;
  onNextBeat: () => void;
  onReplay: () => void;
  onToggleCaptions: () => void;
  onStop: () => void;
}

export interface LiveStreamCaptionProps {
  userText: string;
  assistantText: string;
  thinking: boolean;
  speaking: boolean;
  statusLabel: string | null;
  activeCue: SubtitleCue | null;
  captionsEnabled: boolean;
  expandedFullText: boolean;
  hasAudio: boolean;
  actions: CaptionActionSummary[];
  quizCard?: CaptionSocraticCard;
  selectedOptionId?: 'a' | 'b' | 'c';
  citations?: { provenanceIds: string[]; partIds: string[] };
  grounding?: {
    verified: boolean;
    checkedNumbers: number;
    unmatched: string[];
    receipt?: GroundedMatch[];
    caughtAndRewritten?: CaughtAndRewritten;
  };
  provenanceById: Map<string, string>;
  error?: string;
  onSelectQuizOption: (optId: 'a' | 'b' | 'c') => void;
  onFocusPart: (partId: string) => void;
  onOpenProvenance: (provId: string) => void;
  onToggleCaptions: () => void;
  onToggleExpanded: () => void;
  onClose: () => void;
}

export type CinematicCaptionOverlayProps =
  | ({ variant: 'director' } & DirectorCaptionProps)
  | ({ variant: 'live' } & LiveStreamCaptionProps);

/** "r100" → "R-100", "psv-100" → "PSV-100", "feed_nozzle" → "feed nozzle". */
function formatPartLabel(pid: string): string {
  const tag = pid.match(/^([a-z]{1,4})-?(\d{2,4}[a-z]?)$/i);
  if (tag) return `${tag[1].toUpperCase()}-${tag[2].toUpperCase()}`;
  return pid.replace(/[_-]+/g, ' ');
}

function renderLiveInline(text: string): ReactNode[] {
  const cleaned = text
    .replace(/\^\s*\\circ\s*/g, '°')
    .replace(/\\circ/g, '°')
    .replace(/\\alpha/g, 'α')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\approx/g, '≈');
  const tokens = cleaned.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-white">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code key={i} className="rounded bg-white/10 px-1 py-0.5 font-mono text-[11px] text-amber-300">
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <MathText key={i} text={tok} mode="prose" />;
  });
}

const SCRIM_STYLE: CSSProperties = {
  backgroundColor: 'rgba(9, 13, 21, 0.88)',
  borderColor: 'rgba(255, 255, 255, 0.13)',
  boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
};

const SUBTITLE_SHADOW: CSSProperties = {
  textShadow: '0 1px 3px rgba(0, 0, 0, 0.95), 0 0 1px rgba(0, 0, 0, 0.85)',
};

function DirectorCaptionView({
  scriptTitle,
  chapterLabel,
  beatTitle,
  beatIndex,
  totalBeats,
  status,
  hasAudio,
  muted,
  captionsEnabled,
  activeCue,
  registerProgressBar,
  onTogglePlayPause,
  onPrevBeat,
  onNextBeat,
  onReplay,
  onToggleCaptions,
  onStop,
}: DirectorCaptionProps) {
  const isPlaying = status === 'playing';
  const isCompleted = status === 'completed';

  return (
    <div
      data-testid="cinematic-caption"
      className="pointer-events-auto relative w-full max-w-[min(94vw,600px)] overflow-hidden rounded-[14px] border px-3.5 pb-2.5 pt-2 text-slate-100"
      style={SCRIM_STYLE}
      role="region"
      aria-label="Guided lab cinematic captions"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium text-amber-300">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${isPlaying ? 'animate-pulse bg-amber-400' : 'bg-slate-400'}`}
            aria-hidden="true"
          />
          <span className="truncate">
            {chapterLabel ? `${chapterLabel} · ` : ''}
            {beatIndex + 1} of {totalBeats} · {beatTitle}
          </span>
          <span className="hidden items-center gap-1 rounded-full border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300 sm:inline-flex">
            {hasAudio && !muted ? (
              <>
                <Volume2 className="h-2.5 w-2.5 text-emerald-400" aria-hidden="true" />
                Voice
              </>
            ) : (
              <>
                <VolumeX className="h-2.5 w-2.5 text-slate-400" aria-hidden="true" />
                Captions
              </>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={beatIndex <= 0}
            onClick={onPrevBeat}
            aria-label="Previous beat"
            title="Previous beat"
            className="focus-ring flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15 disabled:opacity-35"
          >
            <SkipBack className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? 'Pause guided tour' : isCompleted ? 'Replay guided tour' : 'Play guided tour'}
            title={isPlaying ? 'Pause' : isCompleted ? 'Replay' : 'Play'}
            className="focus-ring flex h-6 items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/20 px-2 text-[10.5px] font-medium text-amber-200 hover:bg-amber-500/30"
          >
            {isPlaying ? (
              <Pause className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Play className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{isPlaying ? 'Pause' : isCompleted ? 'Replay' : 'Play'}</span>
          </button>
          <button
            type="button"
            disabled={beatIndex >= totalBeats - 1}
            onClick={onNextBeat}
            aria-label="Next beat"
            title="Next beat"
            className="focus-ring flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15 disabled:opacity-35"
          >
            <SkipForward className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onReplay}
            aria-label="Restart guided tour"
            title="Restart from beat 1"
            className="focus-ring flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onToggleCaptions}
            aria-pressed={captionsEnabled}
            aria-label={captionsEnabled ? 'Hide subtitles' : 'Show subtitles'}
            title="Toggle subtitles (CC)"
            className={`focus-ring flex h-6 w-6 items-center justify-center rounded-full border ${
              captionsEnabled
                ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                : 'border-white/15 bg-white/5 text-slate-400'
            }`}
          >
            <Subtitles className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onStop}
            aria-label="Exit guided tour"
            title="Close guided tour"
            className="focus-ring flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {captionsEnabled && (
        <div className="flex min-h-[44px] flex-col items-center justify-center py-0.5 text-center">
          {activeCue ? (
            <div
              key={activeCue.id}
              className="animate-in fade-in duration-150 space-y-0.5 text-[13.5px] font-medium leading-[1.35] tracking-[0.01em] text-[#f8fafc] sm:text-[15px]"
              style={SUBTITLE_SHADOW}
            >
              {activeCue.lines.map((line, i) => (
                <p key={i} className="m-0">
                  <MathText text={line} mode="prose" />
                </p>
              ))}
            </div>
          ) : (
            <p className="text-[12.5px] text-slate-300" style={SUBTITLE_SHADOW}>
              {scriptTitle}
            </p>
          )}
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] bg-white/10">
        <div
          ref={registerProgressBar}
          className="h-full w-full origin-left bg-amber-400"
          style={{ transform: 'scaleX(0)' }}
        />
      </div>
    </div>
  );
}

function LiveStreamCaptionView({
  userText,
  assistantText,
  thinking,
  speaking,
  statusLabel,
  activeCue,
  captionsEnabled,
  expandedFullText,
  hasAudio,
  actions,
  quizCard,
  selectedOptionId,
  citations,
  grounding,
  provenanceById,
  error,
  onSelectQuizOption,
  onFocusPart,
  onOpenProvenance,
  onToggleCaptions,
  onToggleExpanded,
  onClose,
}: LiveStreamCaptionProps) {
  // Two-line captions only make sense while Gibbs is still talking. Once the reply is
  // finished, always show the whole answer so nobody has to dig for it.
  const hasReply = assistantText.trim().length > 0;
  const replyDone = !thinking && !speaking && hasReply;
  const showFullText = expandedFullText || replyDone;
  const [receiptOpenForTurn, setReceiptOpenForTurn] = useState<string | null>(null);
  const receiptOpen = receiptOpenForTurn === userText;
  return (
    <div
      data-testid="cinematic-caption"
      className="pointer-events-auto relative w-full max-w-[min(94vw,600px)] space-y-2 rounded-[14px] border px-3.5 py-2.5 text-slate-100"
      style={SCRIM_STYLE}
      role="region"
      aria-label="Gibbs live streaming captions"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium text-sky-300">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              thinking || speaking ? 'animate-pulse bg-sky-400' : 'bg-emerald-400'
            }`}
            aria-hidden="true"
          />
          <span className="truncate">
            {thinking
              ? statusLabel ?? 'Gibbs is thinking…'
              : speaking
                ? 'Gibbs is speaking'
                : `You asked: “${userText}”`}
          </span>
          {hasAudio && (
            <span className="hidden rounded-full border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300 sm:inline">
              Voice
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {hasReply && !replyDone && (
            <button
              type="button"
              onClick={onToggleExpanded}
              aria-pressed={expandedFullText}
              title={expandedFullText ? 'Switch back to 2-line captions' : 'View full reply'}
              className={`focus-ring inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-[10.5px] font-medium ${
                expandedFullText
                  ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                  : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/15'
              }`}
            >
              <FileText className="h-2.5 w-2.5" aria-hidden="true" />
              <span>{expandedFullText ? 'Captions' : 'Full text'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleCaptions}
            aria-pressed={captionsEnabled}
            aria-label={captionsEnabled ? 'Hide live captions' : 'Show live captions'}
            className={`focus-ring flex h-6 w-6 items-center justify-center rounded-full border ${
              captionsEnabled
                ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                : 'border-white/15 bg-white/5 text-slate-400'
            }`}
          >
            <Subtitles className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide live caption"
            className="focus-ring flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {actions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {actions.map((act, idx) => (
            <div
              key={idx}
              className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-medium text-amber-200"
            >
              {act.kind === 'update_sliders' ? (
                <Sliders className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              ) : (
                <Compass className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              )}
              {act.kind === 'update_sliders' && act.summaryDeltas && act.summaryDeltas.length > 0 ? (
                act.summaryDeltas.map((d) => (
                  <span key={d.field} className="inline-flex items-center gap-1">
                    {d.label}: {d.from}
                    <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
                    {d.to}
                  </span>
                ))
              ) : (
                <span className="max-w-[320px] truncate">{act.narration}</span>
              )}
            </div>
          ))}
        </div>
      )}

      {captionsEnabled && (
        showFullText ? (
          <div className="max-h-[min(42svh,320px)] space-y-1.5 overflow-y-auto overscroll-contain rounded-lg bg-black/30 px-3 py-2 text-[12.5px] leading-relaxed text-slate-200">
            {assistantText
              .split('\n')
              .filter((l) => l.trim().length > 0)
              .map((line, i) => (
                <p key={i} className="m-0">
                  {renderLiveInline(line.trim())}
                </p>
              ))}
          </div>
        ) : (
          <div className="flex min-h-[44px] flex-col items-center justify-center py-0.5 text-center">
            {activeCue ? (
              <div
                key={activeCue.id}
                className="animate-in fade-in duration-150 space-y-0.5 text-[13.5px] font-medium leading-[1.35] tracking-[0.01em] text-[#f8fafc] sm:text-[15px]"
                style={SUBTITLE_SHADOW}
              >
                {activeCue.lines.map((line, i) => (
                  <p key={i} className="m-0">
                    <MathText text={line} mode="prose" />
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-slate-300" style={SUBTITLE_SHADOW}>
                {error ? '' : statusLabel ?? 'Reading the equipment...'}
              </p>
            )}
          </div>
        )
      )}

      {quizCard && (
        <div className="rounded-xl border border-white/15 bg-black/35 p-2.5">
          <div className="text-[11.5px] font-semibold text-white">
            {quizCard.prompt}
          </div>
          <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-3">
            {quizCard.options.map((opt) => {
              const answered = Boolean(selectedOptionId);
              const chosen = selectedOptionId === opt.id;
              const right = opt.id === quizCard.correctOptionId;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSelectQuizOption(opt.id)}
                  className="focus-ring rounded-lg border px-2 py-1 text-left text-[10.5px] text-slate-100"
                  style={{
                    borderColor:
                      answered && right
                        ? '#22c55e'
                        : chosen && !right
                          ? '#ef4444'
                          : 'rgba(255,255,255,0.16)',
                    backgroundColor: 'rgba(255,255,255,0.06)',
                  }}
                >
                  <strong className="uppercase">{opt.id}.</strong> {opt.label}
                </button>
              );
            })}
          </div>
          {selectedOptionId && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-200">
              {selectedOptionId === quizCard.correctOptionId ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
              )}
              <span>{quizCard.explanation}</span>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-400/35 bg-red-500/15 px-2.5 py-1.5 text-[11px] font-medium text-red-200">
          {error}
        </div>
      )}

      {grounding && (grounding.checkedNumbers > 0 || grounding.caughtAndRewritten) && !thinking && (
        <div className="space-y-1.5 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {grounding.caughtAndRewritten && (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-amber-400/45 bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-200"
                title={`Draft 1 quoted unverified figure(s): ${grounding.caughtAndRewritten.caughtNumbers.join(', ')}. The deterministic solver verifier caught and rewrote the reply.`}
              >
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                Caught ({grounding.caughtAndRewritten.caughtNumbers.join(', ')}) → rewritten to solver truth
              </span>
            )}
            <button
              type="button"
              onClick={() => setReceiptOpenForTurn((prev) => (prev === userText ? null : userText))}
              aria-expanded={receiptOpen}
              className="focus-ring inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors"
              style={{
                borderColor: grounding.verified ? 'rgba(134, 239, 172, 0.38)' : 'rgba(252, 211, 77, 0.45)',
                backgroundColor: grounding.verified ? 'rgba(34, 197, 94, 0.14)' : 'rgba(245, 158, 11, 0.14)',
                color: grounding.verified ? '#86efac' : '#fcd34d',
              }}
              title="Click to inspect the live solver receipt behind Gibbs's numbers"
            >
              {grounding.verified ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {grounding.verified
                  ? `Verified · ${grounding.checkedNumbers} solver ${grounding.checkedNumbers === 1 ? 'check' : 'checks'}`
                  : `${grounding.unmatched.length} unverified (${grounding.unmatched.join(', ')})`}
              </span>
              <ChevronDown
                className={`h-3 w-3 shrink-0 transition-transform ${receiptOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>

          {receiptOpen && (
            <div
              data-testid="gibbs-math-receipt"
              className="rounded-xl border border-white/12 bg-slate-950/85 px-2.5 py-2 text-[11px] text-slate-200"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                <span>Live Solver Math Receipt</span>
                <span className={grounding.verified ? 'text-emerald-300' : 'text-amber-300'}>
                  {grounding.verified ? '0 unverified figures' : `${grounding.unmatched.length} flagged`}
                </span>
              </div>
              {grounding.caughtAndRewritten && (
                <div className="mb-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-100">
                  Draft 1 guessed{' '}
                  <strong className="font-mono">{grounding.caughtAndRewritten.caughtNumbers.join(', ')}</strong> — not
                  in the live solver. Rejected and rewritten against deterministic simulation outputs.
                </div>
              )}
              {grounding.receipt && grounding.receipt.length > 0 ? (
                <ul className="space-y-1">
                  {grounding.receipt.map((row, idx) => (
                    <li
                      key={`${row.quoted}-${idx}`}
                      className="flex items-center justify-between gap-2 border-t border-white/8 pt-1 first:border-t-0 first:pt-0"
                    >
                      <span className="truncate text-slate-300">{row.source}</span>
                      <span className="shrink-0 font-mono text-[10.5px] text-emerald-300">
                        {row.quoted} <span className="text-slate-400">≈ {row.solverValue}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[10.5px] text-slate-300">
                  Every quoted number matched live solver telemetry or cited unit sources.
                </p>
              )}
              {grounding.unmatched.length > 0 && (
                <p className="mt-1.5 text-[10.5px] text-amber-200">
                  Could not confirm against live solver:{' '}
                  <span className="font-mono">{grounding.unmatched.join(', ')}</span> — treat as approximate.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {citations && (citations.partIds.length > 0 || citations.provenanceIds.length > 0) && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {citations.partIds.map((pid) => (
            <button
              key={pid}
              type="button"
              onClick={() => onFocusPart(pid)}
              className="focus-ring rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10.5px] font-medium text-slate-200 hover:bg-white/15"
            >
              Show {formatPartLabel(pid)}
            </button>
          ))}
          {citations.provenanceIds.map((prId) => (
            <button
              key={prId}
              type="button"
              onClick={() => onOpenProvenance(prId)}
              className="focus-ring rounded-full border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-medium text-amber-100 hover:bg-amber-500/25"
              title="Open this source"
            >
              {provenanceById.get(prId) ?? prId}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function CinematicCaptionOverlay(props: CinematicCaptionOverlayProps) {
  if (props.variant === 'director') {
    return <DirectorCaptionView {...props} />;
  }
  return <LiveStreamCaptionView {...props} />;
}
