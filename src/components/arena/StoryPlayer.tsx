'use client';

/**
 * A guided story watched like a film, on a live machine: subtitles on the picture, one straight
 * progress line, and controls that appear on a tap or a mouse move and fade while it plays. The 3D
 * underneath stays touchable. Gradients only: no blur over the canvas.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, SkipBack, SkipForward, Subtitles, Volume2, VolumeX, X } from 'lucide-react';
import { MathText } from '@/components/ui/MathText';
import type { DirectorEngineState } from '@/lib/arena/useDirectorEngine';

const HIDE_AFTER_MS = 3000;
/** A press that moves further than this turned the machine; it was not a tap. */
const TAP_SLOP_PX = 8;

const round = 'focus-ring pointer-events-auto flex items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/70';

/** The part of a story's director that a player needs, whatever machine it is about. */
type StoryDirector = Pick<
  DirectorEngineState<unknown, unknown>,
  | 'status'
  | 'activeCue'
  | 'beatIndex'
  | 'captionsEnabled'
  | 'pausedByBargeIn'
  | 'pause'
  | 'resume'
  | 'prevBeat'
  | 'nextBeat'
  | 'toggleCaptions'
  | 'registerStoryBar'
> & { activeBeat: { title: string } | null };

export function StoryPlayer({
  director,
  muted,
  onMutedChange,
  onAsk,
  onLeave,
}: {
  director: StoryDirector;
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
  /** Pause to ask Gibbs something. */
  onAsk: () => void;
  onLeave: () => void;
}) {
  const {
    status,
    activeBeat,
    activeCue,
    beatIndex,
    captionsEnabled,
    pausedByBargeIn,
    pause,
    resume,
    prevBeat,
    nextBeat,
    toggleCaptions,
    registerStoryBar: storyBar,
  } = director;
  const playing = status === 'playing';
  const [awake, setAwake] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const awakeRef = useRef(true);

  const sleep = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    awakeRef.current = false;
    setAwake(false);
  }, []);
  const wake = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(sleep, HIDE_AFTER_MS);
    if (awakeRef.current) return;
    awakeRef.current = true;
    setAwake(true);
  }, [sleep]);

  useEffect(() => {
    timer.current = setTimeout(sleep, HIDE_AFTER_MS);
    let down: { x: number; y: number } | null = null;
    const onControl = (e: Event) => e.target instanceof Element && Boolean(e.target.closest('button, input, [role="dialog"]'));
    const onDown = (e: PointerEvent) => {
      down = onControl(e) ? null : { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (onControl(e)) return wake();
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP_PX) return;
      if (awakeRef.current && e.pointerType !== 'mouse') sleep();
      else wake();
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.buttons === 0) wake();
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointermove', onMove);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointermove', onMove);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [sleep, wake]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('button, input, textarea, [contenteditable]') && e.key !== 'Escape') return;
      if (e.key === ' ') {
        e.preventDefault();
        if (playing) pause(false);
        else resume();
      } else if (e.key === 'ArrowRight') nextBeat();
      else if (e.key === 'ArrowLeft') prevBeat();
      else if (e.key === 'Escape') onLeave();
      else return;
      wake();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nextBeat, onLeave, pause, playing, prevBeat, resume, wake]);

  const close = (
    <button type="button" onClick={onLeave} aria-label="Leave the story" title="Leave" className={`${round} h-9 w-9`}>
      <X className="h-4 w-4" aria-hidden="true" />
    </button>
  );

  // Asking Gibbs: his own bar is back at the bottom, with its Resume button. Only the way out stays.
  if (pausedByBargeIn) {
    return <div className="pointer-events-none absolute right-3 top-3 z-40">{close}</div>;
  }

  const controls = awake || !playing;
  const fade = `transition-opacity duration-300 ${controls ? 'opacity-100' : 'opacity-0'}`;
  const reach = controls ? '' : 'invisible';

  return (
    <div data-testid="story-player" className="pointer-events-none absolute inset-0 z-30 text-white" role="region" aria-label="Guided story">
      <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-black/75 to-transparent" aria-hidden="true" />
      <div className={`absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/60 to-transparent ${fade}`} aria-hidden="true" />

      <p className={`absolute left-4 right-32 top-4 truncate text-[15px] font-semibold ${fade}`}>{activeBeat?.title}</p>
      <div className="absolute right-3 top-3 flex gap-2">
        <span className={`flex gap-2 ${fade} ${reach}`}>
          <button
            type="button"
            onClick={toggleCaptions}
            aria-pressed={captionsEnabled}
            aria-label={captionsEnabled ? 'Hide subtitles' : 'Show subtitles'}
            className={`${round} h-9 w-9 ${captionsEnabled ? '' : 'opacity-60'}`}
          >
            <Subtitles className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onMutedChange(!muted)}
            aria-pressed={muted}
            aria-label={muted ? 'Turn the voice on' : 'Turn the voice off'}
            className={`${round} h-9 w-9`}
          >
            {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
          </button>
        </span>
        {close}
      </div>

      <div className={`absolute inset-x-0 bottom-[104px] flex items-center justify-center gap-5 ${fade} ${reach}`}>
        <button type="button" onClick={prevBeat} disabled={beatIndex === 0} aria-label="Previous step" className={`${round} h-10 w-10 disabled:opacity-35`}>
          <SkipBack className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => (playing ? pause(false) : resume())}
          aria-label={playing ? 'Pause the story' : 'Play the story'}
          className={`${round} h-14 w-14`}
        >
          {playing ? <Pause className="h-6 w-6" aria-hidden="true" /> : <Play className="h-6 w-6" aria-hidden="true" />}
        </button>
        <button type="button" onClick={nextBeat} aria-label="Next step" className={`${round} h-10 w-10`}>
          <SkipForward className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {captionsEnabled && activeCue && (
        <div
          key={activeCue.id}
          data-testid="story-subtitle"
          aria-live="polite"
          className="animate-in fade-in absolute inset-x-14 bottom-8 text-center text-[17px] font-semibold leading-snug duration-150 sm:text-[21px]"
          style={{ textShadow: '0 1px 4px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.9)' }}
        >
          {activeCue.lines.map((line, i) => (
            <p key={i} className="m-0">
              <MathText text={line} mode="prose" />
            </p>
          ))}
        </div>
      )}

      <button type="button" onClick={onAsk} aria-label="Pause and ask Gibbs" title="Ask Gibbs" className={`${round} absolute bottom-7 right-3 h-10 w-10`}>
        <Mic className="h-4 w-4" aria-hidden="true" />
      </button>

      <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20" aria-hidden="true">
        <div ref={storyBar} data-testid="story-progress" className="h-full w-full origin-left bg-amber-400" style={{ transform: 'scaleX(0)' }} />
      </div>
    </div>
  );
}
