'use client';

/**
 * Portable 60 FPS Director Engine hook (reusable by T-101 and future E-100 units).
 *
 * Drives multi-beat choreographed labs & AI demos:
 * - Zero 60 Hz React re-renders: updates the progress bar directly via DOM ref (`scaleX`)
 *   inside requestAnimationFrame and only calls React setState when the active cue changes.
 * - Prerecorded Guide scripts play zero-quota static studio WAVs synced to HTMLAudioElement.currentTime.
 * - Live LLM demos stream neural TTS via /api/tts and rescale cue timestamps to true audio duration.
 * - Clean pause / barge-in / exact-timestamp resume & muted silent-clock fallback.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { gibbsVoice } from '@/lib/audio/gibbsVoice';
import { planDirectorResume } from './directorResume';
import {
  findActiveCueIndex,
  splitIntoNetflixCues,
  type SubtitleCue,
} from '@/lib/audio/subtitleCues';
import type {
  DirectorBeat,
  DirectorPlaybackStatus,
  DirectorScript,
  GuideAudioManifest,
  StageVocabulary,
} from './directorTypes';

export interface UseDirectorEngineOptions<TInput, TResult, V extends StageVocabulary = StageVocabulary> {
  manifest: GuideAudioManifest | null;
  solve: (input: TInput) => TResult;
  getCurrentInput: () => TInput;
  onApplyBeat: (params: {
    beat: DirectorBeat<TInput, TResult, V>;
    resolvedInput: TInput;
    beatIndex: number;
    totalBeats: number;
  }) => void;
  muted: boolean;
  onComplete?: (script: DirectorScript<TInput, TResult, V>) => void;
  /** The voice has just reached `beat.spotlights[index]`. */
  onSpotlight?: (beat: DirectorBeat<TInput, TResult, V>, index: number) => void;
}

export interface DirectorEngineState<TInput, TResult, V extends StageVocabulary = StageVocabulary> {
  script: DirectorScript<TInput, TResult, V> | null;
  status: DirectorPlaybackStatus;
  beatIndex: number;
  totalBeats: number;
  activeBeat: DirectorBeat<TInput, TResult, V> | null;
  cues: SubtitleCue[];
  cueIndex: number;
  activeCue: SubtitleCue | null;
  captionsEnabled: boolean;
  pausedByBargeIn: boolean;
  hasAudio: boolean;
  toggleCaptions: () => void;
  setCaptionsEnabled: (next: boolean) => void;
  registerProgressBar: (el: HTMLDivElement | null) => void;
  /** One line for the whole script, filling smoothly from the first step to the last. */
  registerStoryBar: (el: HTMLDivElement | null) => void;
  playScript: (nextScript: DirectorScript<TInput, TResult, V>, startBeatIndex?: number) => void;
  jumpToBeat: (idx: number) => void;
  nextBeat: () => void;
  prevBeat: () => void;
  pause: (byBargeIn?: boolean) => void;
  resume: () => void;
  replay: () => void;
  stop: () => void;
}

export function useDirectorEngine<TInput extends object, TResult, V extends StageVocabulary = StageVocabulary>(
  options: UseDirectorEngineOptions<TInput, TResult, V>,
): DirectorEngineState<TInput, TResult, V> {
  const { manifest, solve, getCurrentInput, onApplyBeat, muted, onComplete, onSpotlight } = options;

  const [script, setScript] = useState<DirectorScript<TInput, TResult, V> | null>(null);
  const [status, setStatus] = useState<DirectorPlaybackStatus>('idle');
  const [beatIndex, setBeatIndex] = useState<number>(0);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [cueIndex, setCueIndex] = useState<number>(0);
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(true);
  const [pausedByBargeIn, setPausedByBargeIn] = useState<boolean>(false);
  const [hasAudio, setHasAudio] = useState<boolean>(false);

  const scriptRef = useRef(script);
  const statusRef = useRef(status);
  const beatIndexRef = useRef(beatIndex);
  const cuesRef = useRef(cues);
  const cueIndexRef = useRef(cueIndex);
  const mutedRef = useRef(muted);
  const manifestRef = useRef(manifest);
  const solveRef = useRef(solve);
  const getCurrentInputRef = useRef(getCurrentInput);
  const onApplyBeatRef = useRef(onApplyBeat);
  const onCompleteRef = useRef(onComplete);
  const onSpotlightRef = useRef(onSpotlight);
  const spotSecRef = useRef<number[]>([]);
  const spotIndexRef = useRef(-1);

  useEffect(() => {
    scriptRef.current = script;
    statusRef.current = status;
    beatIndexRef.current = beatIndex;
    cuesRef.current = cues;
    cueIndexRef.current = cueIndex;
    mutedRef.current = muted;
    manifestRef.current = manifest;
    solveRef.current = solve;
    getCurrentInputRef.current = getCurrentInput;
    onApplyBeatRef.current = onApplyBeat;
    onCompleteRef.current = onComplete;
    onSpotlightRef.current = onSpotlight;
  });

  const progressBarElRef = useRef<HTMLDivElement | null>(null);
  const storyBarElRef = useRef<HTMLDivElement | null>(null);
  /** Where the current step starts and how much of the whole script it is, both 0..1. */
  const storySpanRef = useRef({ start: 0, share: 1 });
  const rafRef = useRef<number | null>(null);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playTokenRef = useRef<number>(0);
  const activeSegmentIdRef = useRef<string | null>(null);
  const usingAudioRef = useRef<boolean>(false);
  const durationSecRef = useRef<number>(4.5);
  const silentStartMsRef = useRef<number>(0);
  const accumulatedElapsedSecRef = useRef<number>(0);
  const activeNarrationRef = useRef<string>('');
  const runningInputRef = useRef<TInput | null>(null);
  const prevResultRef = useRef<TResult | null>(null);
  const pausedByBargeInRef = useRef(false);
  const activeAudioUrlRef = useRef<string | null>(null);
  const activeSourceRef = useRef<'guide' | 'live_demo'>('guide');
  const onAudioEndRef = useRef<() => void>(() => {});
  const onAudioUnavailableRef = useRef<() => void>(() => {});

  const setBarProgress = useCallback((fraction: number) => {
    const clamped = Math.max(0, Math.min(1, fraction));
    if (progressBarElRef.current) progressBarElRef.current.style.transform = `scaleX(${clamped.toFixed(4)})`;
    const { start, share } = storySpanRef.current;
    if (storyBarElRef.current) storyBarElRef.current.style.transform = `scaleX(${(start + share * clamped).toFixed(4)})`;
  }, []);

  const clearTimers = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (advanceTimerRef.current !== null) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  const launchBeatRef = useRef<
    (nextScript: DirectorScript<TInput, TResult, V>, targetIdx: number) => void
  >(() => {});

  const startClockLoop = useCallback(
    (myToken: number, nextScript: DirectorScript<TInput, TResult, V>, idx: number) => {
      clearTimers();

      const tick = () => {
        if (myToken !== playTokenRef.current || statusRef.current !== 'playing') {
          rafRef.current = null;
          return;
        }

        if (mutedRef.current && usingAudioRef.current) {
          usingAudioRef.current = false;
          setHasAudio(false);
          silentStartMsRef.current = performance.now();
        }

        let elapsedSec = 0;
        let totalDur = Math.max(1.2, durationSecRef.current);

        const clock = gibbsVoice.getPlaybackClock();
        if (
          usingAudioRef.current &&
          clock.playing &&
          clock.segmentId === activeSegmentIdRef.current
        ) {
          elapsedSec = clock.currentTime;
          if (clock.duration > 0) {
            totalDur = clock.duration;
            durationSecRef.current = clock.duration;
          }
          accumulatedElapsedSecRef.current = elapsedSec;
          silentStartMsRef.current = performance.now();
        } else {
          const now = performance.now();
          elapsedSec =
            accumulatedElapsedSecRef.current + (now - silentStartMsRef.current) * 0.001;
        }

        setBarProgress(totalDur > 0 ? elapsedSec / totalDur : 0);

        const nextCueIdx = findActiveCueIndex(cuesRef.current, elapsedSec);
        if (nextCueIdx >= 0 && nextCueIdx !== cueIndexRef.current) {
          cueIndexRef.current = nextCueIdx;
          setCueIndex(nextCueIdx);
        }

        let spot = -1;
        while (spot + 1 < spotSecRef.current.length && spotSecRef.current[spot + 1] <= elapsedSec + 0.1) spot += 1;
        if (spot !== spotIndexRef.current) {
          spotIndexRef.current = spot;
          if (spot >= 0) onSpotlightRef.current?.(nextScript.beats[idx], spot);
        }

        // In silent mode (muted or audio blocked), auto-advance cleanly at cue end
        if (!usingAudioRef.current && elapsedSec >= totalDur + 0.35) {
          if (idx + 1 < nextScript.beats.length) {
            launchBeatRef.current(nextScript, idx + 1);
          } else {
            statusRef.current = 'completed';
            setStatus('completed');
            setBarProgress(1);
            onCompleteRef.current?.(nextScript);
          }
          rafRef.current = null;
          return;
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [clearTimers, setBarProgress],
  );

  const launchBeat = useCallback(
    (nextScript: DirectorScript<TInput, TResult, V>, idx: number) => {
      if (idx < 0 || idx >= nextScript.beats.length) return;

      clearTimers();
      const myToken = ++playTokenRef.current;
      const beat = nextScript.beats[idx];

      // Resolve sequential operating input across beats up to idx when starting/jumping
      let baseInput = getCurrentInputRef.current();
      let prevRes: TResult | null = null;
      if (idx === 0 || !runningInputRef.current) {
        for (let stepIdx = 0; stepIdx <= idx; stepIdx++) {
          const stepBeat = nextScript.beats[stepIdx];
          if (stepBeat.inputPatch) {
            baseInput = { ...baseInput, ...stepBeat.inputPatch };
          }
          if (stepIdx < idx) {
            prevRes = solveRef.current(baseInput);
          }
        }
      } else {
        prevRes = prevResultRef.current;
        baseInput = beat.inputPatch
          ? { ...runningInputRef.current, ...beat.inputPatch }
          : { ...runningInputRef.current };
      }

      runningInputRef.current = baseInput;
      const result = solveRef.current(baseInput);
      prevResultRef.current = result;

      onApplyBeatRef.current({
        beat,
        resolvedInput: baseInput,
        beatIndex: idx,
        totalBeats: nextScript.beats.length,
      });

      const narration = beat.buildNarration({ result, prevResult: prevRes });
      activeNarrationRef.current = narration;

      const manifestEntry =
        nextScript.source === 'guide' && beat.audioKey
          ? manifestRef.current?.beats?.[beat.audioKey] ?? null
          : null;

      const initialCues =
        manifestEntry && manifestEntry.narration === narration && manifestEntry.cues.length > 0
          ? manifestEntry.cues
          : splitIntoNetflixCues(narration, manifestEntry?.durationSec);

      const fallbackEnd =
        initialCues.length > 0 ? initialCues[initialCues.length - 1].endSec : 4.2;
      const durationSec = manifestEntry?.durationSec ?? Math.max(beat.fallbackDurationSec ?? 3.8, fallbackEnd);

      const fresh = manifestEntry?.narration === narration ? manifestEntry.spotSec : undefined;
      spotIndexRef.current = -1;
      spotSecRef.current =
        fresh ?? (beat.spotlights ?? []).map((s) => (Math.max(0, narration.indexOf(s.phrase)) / narration.length) * durationSec);

      const segmentId = `${nextScript.id}:${beat.id}:${myToken}`;
      activeSegmentIdRef.current = segmentId;
      durationSecRef.current = durationSec;
      accumulatedElapsedSecRef.current = 0;
      silentStartMsRef.current = performance.now();

      scriptRef.current = nextScript;
      statusRef.current = 'playing';
      beatIndexRef.current = idx;
      cuesRef.current = initialCues;
      cueIndexRef.current = 0;

      setScript(nextScript);
      setStatus('playing');
      setBeatIndex(idx);
      setCues(initialCues);
      setCueIndex(0);
      setPausedByBargeIn(false);
      const lengths = nextScript.beats.map((b) => (b.audioKey && manifestRef.current?.beats?.[b.audioKey]?.durationSec) || durationSec);
      const whole = lengths.reduce((sum, sec) => sum + sec, 0);
      storySpanRef.current = {
        start: lengths.slice(0, idx).reduce((sum, sec) => sum + sec, 0) / whole,
        share: lengths[idx] / whole,
      };
      setBarProgress(0);

      const scheduleAdvance = () => {
        if (myToken !== playTokenRef.current || statusRef.current !== 'playing') return;
        setBarProgress(1);
        advanceTimerRef.current = setTimeout(() => {
          if (myToken !== playTokenRef.current || statusRef.current !== 'playing') return;
          if (idx + 1 < nextScript.beats.length) {
            launchBeatRef.current(nextScript, idx + 1);
          } else {
            statusRef.current = 'completed';
            setStatus('completed');
            onCompleteRef.current?.(nextScript);
          }
        }, 280);
      };

      const switchToSilentFallback = () => {
        if (myToken !== playTokenRef.current) return;
        usingAudioRef.current = false;
        setHasAudio(false);
        silentStartMsRef.current = performance.now();
      };

      activeAudioUrlRef.current = nextScript.source === 'guide' ? manifestEntry?.audioUrl ?? null : null;
      activeSourceRef.current = nextScript.source;
      onAudioEndRef.current = scheduleAdvance;
      onAudioUnavailableRef.current = switchToSilentFallback;
      pausedByBargeInRef.current = false;

      if (!mutedRef.current && nextScript.source === 'guide' && manifestEntry?.audioUrl) {
        usingAudioRef.current = true;
        setHasAudio(true);
        gibbsVoice.playStaticUrl(manifestEntry.audioUrl, {
          segmentId,
          onDurationKnown: (dur) => {
            if (myToken !== playTokenRef.current) return;
            durationSecRef.current = dur;
          },
          onEnd: scheduleAdvance,
          onAudioUnavailable: switchToSilentFallback,
        });
      } else if (!mutedRef.current && nextScript.source === 'live_demo' && narration.trim()) {
        usingAudioRef.current = true;
        setHasAudio(true);
        gibbsVoice.stop();
        gibbsVoice.enqueueLiveText(narration, segmentId, {
          onDurationKnown: (dur) => {
            if (myToken !== playTokenRef.current || dur <= 0.2) return;
            durationSecRef.current = dur;
            const rescaled = splitIntoNetflixCues(activeNarrationRef.current, dur);
            cuesRef.current = rescaled;
            setCues(rescaled);
          },
          onEnd: scheduleAdvance,
          onAudioUnavailable: switchToSilentFallback,
        });
      } else {
        usingAudioRef.current = false;
        setHasAudio(false);
      }

      startClockLoop(myToken, nextScript, idx);
    },
    [clearTimers, setBarProgress, startClockLoop],
  );

  useEffect(() => {
    launchBeatRef.current = launchBeat;
  }, [launchBeat]);

  const playScript = useCallback(
    (nextScript: DirectorScript<TInput, TResult, V>, startBeatIndex = 0) => {
      runningInputRef.current = null;
      prevResultRef.current = null;
      launchBeat(nextScript, Math.max(0, Math.min(nextScript.beats.length - 1, startBeatIndex)));
    },
    [launchBeat],
  );

  const pause = useCallback(
    (byBargeIn = false) => {
      const playing = statusRef.current === 'playing';
      // Asking Gibbs from a story already paused by hand still has to hand the voice over to him.
      if (!playing && !(byBargeIn && statusRef.current === 'paused' && !pausedByBargeInRef.current)) return;
      clearTimers();

      const clock = gibbsVoice.getPlaybackClock();
      if (
        usingAudioRef.current &&
        clock.segmentId === activeSegmentIdRef.current &&
        clock.currentTime > 0
      ) {
        accumulatedElapsedSecRef.current = clock.currentTime;
      } else if (playing) {
        accumulatedElapsedSecRef.current +=
          (performance.now() - silentStartMsRef.current) * 0.001;
      }

      if (byBargeIn) {
        // Barge-in stops audio so the user can speak immediately; cue timestamp stays preserved!
        gibbsVoice.stop();
        usingAudioRef.current = false;
        setHasAudio(false);
      } else {
        gibbsVoice.pause();
      }

      statusRef.current = 'paused';
      setStatus('paused');
      setPausedByBargeIn(byBargeIn);
      pausedByBargeInRef.current = byBargeIn;
    },
    [clearTimers],
  );

  const resume = useCallback(() => {
    const curScript = scriptRef.current;
    if (!curScript) return;
    if (statusRef.current === 'completed') {
      launchBeat(curScript, 0);
      return;
    }
    if (statusRef.current !== 'paused') return;

    const myToken = playTokenRef.current;
    silentStartMsRef.current = performance.now();
    statusRef.current = 'playing';
    setStatus('playing');
    setPausedByBargeIn(false);

    const beat = curScript.beats[beatIndexRef.current];
    if (pausedByBargeInRef.current && beat && runningInputRef.current) {
      // Gibbs may have turned the camera to answer: the step's own picture comes back with its voice.
      onApplyBeatRef.current({
        beat,
        resolvedInput: runningInputRef.current,
        beatIndex: beatIndexRef.current,
        totalBeats: curScript.beats.length,
      });
      spotIndexRef.current = -1;
    }

    if (!mutedRef.current && usingAudioRef.current && gibbsVoice.isPaused()) {
      void gibbsVoice.resume();
    } else if (pausedByBargeInRef.current) {
      // Ask Gibbs stopped the clip outright; start it again just before where it stopped.
      const plan = planDirectorResume({
        muted: mutedRef.current,
        source: activeSourceRef.current,
        audioUrl: activeAudioUrlRef.current,
        elapsedSec: accumulatedElapsedSecRef.current,
        durationSec: durationSecRef.current,
      });
      if (plan.kind === 'audio' && activeSegmentIdRef.current) {
        accumulatedElapsedSecRef.current = plan.startAtSec;
        usingAudioRef.current = true;
        setHasAudio(true);
        gibbsVoice.playStaticUrl(
          plan.url,
          {
            segmentId: activeSegmentIdRef.current,
            onEnd: () => onAudioEndRef.current(),
            onAudioUnavailable: () => onAudioUnavailableRef.current(),
          },
          plan.startAtSec,
        );
      }
    }
    pausedByBargeInRef.current = false;
    startClockLoop(myToken, curScript, beatIndexRef.current);
  }, [launchBeat, startClockLoop]);

  const jumpToBeat = useCallback(
    (idx: number) => {
      const curScript = scriptRef.current;
      if (!curScript) return;
      runningInputRef.current = null;
      launchBeat(curScript, Math.max(0, Math.min(curScript.beats.length - 1, idx)));
    },
    [launchBeat],
  );

  const nextBeat = useCallback(() => {
    const curScript = scriptRef.current;
    if (!curScript) return;
    const nextIdx = beatIndexRef.current + 1;
    if (nextIdx < curScript.beats.length) {
      launchBeat(curScript, nextIdx);
    } else {
      playTokenRef.current++;
      clearTimers();
      gibbsVoice.stop();
      statusRef.current = 'completed';
      setStatus('completed');
      setBarProgress(1);
      onCompleteRef.current?.(curScript);
    }
  }, [clearTimers, launchBeat, setBarProgress]);

  const prevBeat = useCallback(() => {
    const curScript = scriptRef.current;
    if (!curScript) return;
    runningInputRef.current = null;
    const target = Math.max(0, beatIndexRef.current - 1);
    launchBeat(curScript, target);
  }, [launchBeat]);

  const replay = useCallback(() => {
    const curScript = scriptRef.current;
    if (!curScript) return;
    runningInputRef.current = null;
    prevResultRef.current = null;
    launchBeat(curScript, 0);
  }, [launchBeat]);

  const stop = useCallback(() => {
    playTokenRef.current++;
    clearTimers();
    gibbsVoice.stop();
    usingAudioRef.current = false;
    activeSegmentIdRef.current = null;
    runningInputRef.current = null;
    prevResultRef.current = null;
    scriptRef.current = null;
    statusRef.current = 'idle';
    cuesRef.current = [];
    cueIndexRef.current = 0;

    setScript(null);
    setStatus('idle');
    setBeatIndex(0);
    setCues([]);
    setCueIndex(0);
    setPausedByBargeIn(false);
    setHasAudio(false);
    setBarProgress(0);
  }, [clearTimers, setBarProgress]);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const registerProgressBar = useCallback((el: HTMLDivElement | null) => {
    progressBarElRef.current = el;
  }, []);

  const registerStoryBar = useCallback((el: HTMLDivElement | null) => {
    storyBarElRef.current = el;
  }, []);

  const toggleCaptions = useCallback(() => {
    setCaptionsEnabled((v) => !v);
  }, []);

  const totalBeats = script?.beats.length ?? 0;
  const activeBeat = script?.beats[beatIndex] ?? null;
  const activeCue = cues[cueIndex] ?? cues[0] ?? null;

  return {
    script,
    status,
    beatIndex,
    totalBeats,
    activeBeat,
    cues,
    cueIndex,
    activeCue,
    captionsEnabled,
    pausedByBargeIn,
    hasAudio: hasAudio && !muted,
    toggleCaptions,
    setCaptionsEnabled,
    registerProgressBar,
    registerStoryBar,
    playScript,
    jumpToBeat,
    nextBeat,
    prevBeat,
    pause,
    resume,
    replay,
    stop,
  };
}
