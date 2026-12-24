'use client';

/**
 * Talking with Gibbs: the student's words small, his words large, one amber line, and a way out.
 * Tapping the line always does the next obvious thing: send, interrupt him, or start again.
 */
import { useEffect, useRef } from 'react';
import { Play, X } from 'lucide-react';
import type {
  CaptionActionSummary,
  CaptionSocraticCard,
} from '@/components/arena/CinematicCaptionOverlay';
import { AmberLine, type TalkPhase } from '@/components/lab/AmberLine';
import { MathText } from '@/components/ui/MathText';
import type { SubtitleCue } from '@/lib/audio/subtitleCues';

const SHADOW = { textShadow: '0 1px 4px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.9)' };

const TAP_LABEL: Record<TalkPhase, string> = {
  opening: 'Opening the microphone',
  listening: 'Send what I said',
  sending: 'Start again',
  thinking: 'Stop Gibbs and speak',
  speaking: 'Stop Gibbs and speak',
  idle: 'Talk to Gibbs',
};

export interface TalkViewProps {
  phase: TalkPhase;
  /** The student has begun to speak. */
  heard: boolean;
  userText?: string;
  cue: SubtitleCue | null;
  statusLabel: string | null;
  note: string | null;
  actions?: CaptionActionSummary[];
  quizCard?: CaptionSocraticCard;
  selectedOptionId?: 'a' | 'b' | 'c';
  onSelectQuizOption: (id: 'a' | 'b' | 'c') => void;
  getLevel: () => number;
  onTap: () => void;
  /** What he has just asked about the waiting story; stays up while he listens for the answer. */
  offer?: string | null;
  /** A story is waiting behind this talk. */
  onBackToStory?: () => void;
  onLeave: () => void;
}

export function TalkView({
  phase,
  heard,
  userText,
  cue,
  statusLabel,
  note,
  actions,
  quizCard,
  selectedOptionId,
  onSelectQuizOption,
  getLevel,
  onTap,
  offer = null,
  onBackToStory,
  onLeave,
}: TalkViewProps) {
  const lineRef = useRef<HTMLButtonElement>(null);
  const tapRef = useRef(onTap);
  const leaveRef = useRef(onLeave);
  useEffect(() => {
    tapRef.current = onTap;
    leaveRef.current = onLeave;
  });

  useEffect(() => {
    lineRef.current?.focus({ preventScroll: true });
    // Caught before the page's own keys: a paused story would otherwise resume on Space.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== ' ') return;
      if (e.key === ' ' && e.target instanceof Element && e.target.closest('button, input, textarea, [contenteditable]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') leaveRef.current();
      else if (!e.repeat) tapRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const hisTurn = phase === 'thinking' || phase === 'speaking';
  const changes = hisTurn ? (actions?.flatMap((a) => a.summaryDeltas ?? []).slice(-2) ?? []) : [];
  const status =
    phase === 'opening'
      ? 'Opening the microphone'
      : phase === 'listening'
        ? heard
          ? 'Tap the line to send now'
          : offer
            ? 'Say yes, or ask me something else'
            : 'Listening'
        : phase === 'sending'
          ? 'Got it'
          : phase === 'thinking'
            ? (statusLabel ?? 'Thinking')
            : phase === 'speaking'
              ? 'Tap the line to interrupt'
              : 'Tap the line to talk';

  return (
    <div
      data-testid="talk-view"
      data-phase={phase}
      role="region"
      aria-label="Talking with Gibbs"
      className="flex w-full flex-col items-center gap-2 text-center text-white"
      style={SHADOW}
    >
      {changes.length > 0 && (
        <p className="m-0 text-[13px] font-semibold tabular-nums text-amber-300">
          {changes.map((d) => `${d.label} ${d.from} → ${d.to}`).join('  ·  ')}
        </p>
      )}
      {hisTurn && userText && !offer && (
        <p data-testid="talk-user" className="m-0 line-clamp-2 max-w-[34rem] text-[13px] font-medium leading-snug text-white/75">
          {userText}
        </p>
      )}
      {offer && phase !== 'sending' && (
        <p data-testid="talk-offer" aria-live="polite" className="m-0 animate-in fade-in text-[17px] font-semibold leading-snug duration-150 sm:text-[21px]">
          {offer}
        </p>
      )}
      {hisTurn && cue && !offer && (
        <div
          key={cue.id}
          data-testid="talk-subtitle"
          aria-live="polite"
          className="animate-in fade-in text-[17px] font-semibold leading-snug duration-150 sm:text-[21px]"
        >
          {cue.lines.map((line, i) => (
            <p key={i} className="m-0">
              <MathText text={line} mode="prose" />
            </p>
          ))}
        </div>
      )}

      {quizCard && phase !== 'thinking' && phase !== 'sending' && (
        <div className="pointer-events-auto flex w-full max-w-[34rem] flex-col gap-1.5">
          <p className="m-0 text-[14px] font-semibold leading-snug">
            <MathText text={quizCard.prompt} mode="prose" />
          </p>
          {quizCard.options
            .filter((o) => !selectedOptionId || o.id === selectedOptionId || o.id === quizCard.correctOptionId)
            .map((o) => {
              const right = Boolean(selectedOptionId) && o.id === quizCard.correctOptionId;
              const wrong = o.id === selectedOptionId && !right;
              return (
                <button
                  key={o.id}
                  type="button"
                  disabled={Boolean(selectedOptionId)}
                  onClick={() => onSelectQuizOption(o.id)}
                  className={`focus-ring min-h-10 rounded-xl px-3 py-2 text-left text-[14px] font-medium leading-snug ${
                    right ? 'bg-emerald-700' : wrong ? 'bg-red-800' : 'bg-black/60 hover:bg-black/80'
                  }`}
                >
                  <MathText text={o.label} mode="prose" />
                </button>
              );
            })}
          {selectedOptionId && (
            <p className="m-0 text-[13px] leading-snug text-white/90">
              <MathText text={quizCard.explanation} mode="prose" />
            </p>
          )}
        </div>
      )}

      {note && (
        <p role="status" className="m-0 max-w-[34rem] text-[13px] font-medium leading-snug text-amber-200">
          {note}
        </p>
      )}

      {onBackToStory && phase !== 'sending' && (
        <button
          type="button"
          onClick={onBackToStory}
          className={`focus-ring pointer-events-auto inline-flex h-10 items-center gap-2 rounded-full px-5 text-[14px] font-semibold ${
            offer ? 'bg-amber-400 text-black hover:bg-amber-300' : 'bg-black/60 text-white hover:bg-black/80'
          }`}
          style={{ textShadow: 'none' }}
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          Back to the story
        </button>
      )}

      <div className="pointer-events-auto grid w-full max-w-[34rem] grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2">
        <span aria-hidden="true" />
        <button
          ref={lineRef}
          type="button"
          onClick={onTap}
          disabled={phase === 'opening'}
          aria-label={TAP_LABEL[phase]}
          className="block w-full cursor-pointer rounded-2xl outline-none focus-visible:bg-white/10"
        >
          <AmberLine phase={phase} getLevel={getLevel} />
        </button>
        <button
          type="button"
          onClick={onLeave}
          aria-label={onBackToStory ? 'End the talk and go back to the story' : 'End the talk'}
          title="End the talk"
          className="focus-ring flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/70"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p className="m-0 h-4 text-[12px] font-medium leading-4 text-white/70">{status}</p>
    </div>
  );
}
