'use client';

/**
 * GibbsVoiceBar — Zero-Web-Speech Voice-First copilot dock centered beneath the column.
 *
 * - Uses standard MediaRecorder + AudioContext mic metering -> POST /api/stt (zero browser Speech APIs).
 * - Renders live SSE replies as Netflix-style 1-2 line lower-third subtitles via CinematicCaptionOverlay,
 *   while pipelining voice playback through /api/tts.
 * - Coordinates cleanly with Guided Lab / Live Demo Director (automatic barge-in pause + Resume chip).
 */

import { MathText } from '@/components/ui/MathText';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  History,
  Keyboard,
  Mic,
  MicOff,
  Play,
  Radio,
  Send,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CinematicCaptionOverlay,
  type CaptionActionSummary,
  type CaptionSocraticCard,
} from '@/components/arena/CinematicCaptionOverlay';
import {
  accountHint,
  accountHintServer,
  openAccountPanel,
  subscribeAccountHint,
} from '@/lib/account/state';
import type { ArenaMode } from '@/lib/arena/types';
import { gibbsVoice } from '@/lib/audio/gibbsVoice';
import {
  extractCompletedSentences,
  findActiveCueIndex,
  splitIntoNetflixCues,
} from '@/lib/audio/subtitleCues';
import {
  exhaustTutorQuota,
  getQuotaSnapshot,
  getServerQuotaSnapshot,
  MAX_LIVE_CONSECUTIVE_TURNS,
  MAX_LIVE_DURATION_MS,
  MAX_TUTOR_TURNS_PER_DAY,
  MAX_VOICE_TURNS_PER_DAY,
  recordTutorTurn,
  subscribeQuota,
} from '@/lib/audio/voiceQuota';
import { C } from '@/lib/design/tokens';
import type { CaughtAndRewritten, GroundedMatch } from '@/lib/gibbs/engine';
import type {
  GibbsClientAction,
  GibbsUiContext,
} from '@/lib/distillation/gibbs';
import { getProvenanceCatalog } from '@/lib/distillation/knowledge';
import {
  forgetLearner,
  hasLearnerMemory,
  hasLearnerMemoryServer,
  loadLearner,
  recordLabVisit,
  recordMissedCheck,
  recordQuestion,
  subscribeLearner,
} from '@/lib/gibbs/learnerMemory';

type GenericStreamEvent<TAction extends CaptionActionSummary> =
  | { type: 'status'; text: string }
  | { type: 'action'; action: TAction }
  | { type: 'quiz_card'; card: CaptionSocraticCard }
  | { type: 'delta'; text: string }
  | { type: 'citations'; provenanceIds: string[]; partIds: string[] }
  | {
      type: 'grounding';
      verified: boolean;
      checkedNumbers: number;
      unmatched: string[];
      receipt?: GroundedMatch[];
      caughtAndRewritten?: CaughtAndRewritten;
    }
  | { type: 'done'; modelUsed: string }
  | { type: 'error'; message: string };

interface VoiceTurn<TAction extends CaptionActionSummary> {
  id: string;
  userText: string;
  assistantText: string;
  actions: TAction[];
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
  error?: string;
}

export interface PendingGibbsPrompt {
  nonce: number;
  text: string;
}

export interface PausedDirectorSummary {
  title: string;
  beatIndex: number;
  totalBeats: number;
}

export interface GibbsVoiceBarProps<
  TContext extends { mode: ArenaMode } = GibbsUiContext,
  TAction extends CaptionActionSummary = GibbsClientAction,
> {
  equipment?: 'distillation' | 'heat-exchanger' | 'cstr' | 'plant' | 'pump' | 'flash-drum' | 'decanter';
  context: TContext;
  /**
   * Fills in live readings at the moment a question is sent, so the page does not have to
   * re-render to keep them fresh in `context` (the plant's tank farm ticks every 100 ms).
   */
  resolveContext?: (context: TContext) => TContext;
  pendingPrompt: PendingGibbsPrompt | null;
  onExecuteAction: (action: TAction) => void;
  onFocusPart: (partId: string) => void;
  onOpenProvenance: (provenanceId: string) => void;
  provenanceEntries?: Array<{ id: string; label: string }>;
  quickChipsByMode?: Record<ArenaMode, string[]>;
  placeholder?: string;
  statusText?: string;
  muted?: boolean;
  onMutedChange?: (muted: boolean) => void;
  onBargeIn?: () => void;
  pausedDirectorInfo?: PausedDirectorSummary | null;
  onResumeDirector?: () => void;
  onDismissPausedDirector?: () => void;
  onLiveCaptionVisibilityChange?: (visible: boolean) => void;
}

const subscribeNoop = () => () => {};
const getMicSupport = () =>
  typeof window !== 'undefined' &&
  Boolean(navigator.mediaDevices?.getUserMedia) &&
  typeof MediaRecorder !== 'undefined';
const getServerMicSupport = () => false;

function normalizeHistoryText(raw: string): string {
  return raw
    .replace(/\^\s*\\circ\s*/g, '°')
    .replace(/\\circ/g, '°')
    .replace(/\\alpha/g, 'α')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\approx/g, '≈');
}

function renderInline(text: string): React.ReactNode[] {
  const cleaned = normalizeHistoryText(text);
  const tokens = cleaned.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold" style={{ color: C.textPrimary }}>
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="rounded px-1 py-0.5 font-mono text-[10.5px]"
          style={{ backgroundColor: C.bgBase, color: C.accentPrimary }}
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <MathText key={i} text={tok} mode="prose" />;
  });
}

function HistoryProse({ text }: { text: string }) {
  const lines = text.split('\n').filter((l) => l.trim().length > 0);
  return (
    <div className="space-y-1 text-[11.5px] leading-snug" style={{ color: C.textSecondary }}>
      {lines.map((line, i) => (
        <p key={i}>{renderInline(line.trim().replace(/^#{1,4}\s+/, ''))}</p>
      ))}
    </div>
  );
}

function pickSupportedRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c));
}

export function GibbsVoiceBar<
  TContext extends { mode: ArenaMode } = GibbsUiContext,
  TAction extends CaptionActionSummary = GibbsClientAction,
>({
  equipment = 'distillation',
  context,
  resolveContext,
  pendingPrompt,
  onExecuteAction,
  onFocusPart,
  onOpenProvenance,
  provenanceEntries,
  quickChipsByMode,
  placeholder,
  statusText,
  muted: controlledMuted,
  onMutedChange,
  onBargeIn,
  pausedDirectorInfo,
  onResumeDirector,
  onDismissPausedDirector,
  onLiveCaptionVisibilityChange,
}: GibbsVoiceBarProps<TContext, TAction>) {
  const micSupported = useSyncExternalStore(subscribeNoop, getMicSupport, getServerMicSupport);
  const quota = useSyncExternalStore(subscribeQuota, getQuotaSnapshot, getServerQuotaSnapshot);
  const remembered = useSyncExternalStore(subscribeLearner, hasLearnerMemory, hasLearnerMemoryServer);

  useEffect(() => {
    recordLabVisit(equipment);
  }, [equipment]);

  const [turns, setTurns] = useState<Array<VoiceTurn<TAction>>>([]);
  const [liveMode, setLiveMode] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [localMuted, setLocalMuted] = useState(false);
  const muted = controlledMuted ?? localMuted;

  const [captionOpen, setCaptionOpen] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [expandedFullText, setExpandedFullText] = useState(false);
  const [liveCueIdx, setLiveCueIdx] = useState(0);
  const [hasLiveAudio, setHasLiveAudio] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [capNotice, setCapNotice] = useState<string | null>(null);

  const contextRef = useRef(context);
  const resolveContextRef = useRef(resolveContext);
  const turnsRef = useRef(turns);
  const mutedRef = useRef(muted);
  const onExecuteActionRef = useRef(onExecuteAction);
  const onBargeInRef = useRef(onBargeIn);
  const liveModeRef = useRef(liveMode);
  const liveTurnCountRef = useRef(0);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const micAudioCtxRef = useRef<AudioContext | null>(null);
  const micRmsRef = useRef(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const handledNonceRef = useRef<number>(0);
  const barRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null, null]);
  const startListeningRef = useRef<() => void>(() => {});
  const clipAccumSecRef = useRef<Record<string, number>>({});
  const silentStartMsRef = useRef<number>(0);

  useEffect(() => {
    contextRef.current = context;
    resolveContextRef.current = resolveContext;
    turnsRef.current = turns;
    mutedRef.current = muted;
    onExecuteActionRef.current = onExecuteAction;
    onBargeInRef.current = onBargeIn;
    liveModeRef.current = liveMode;
  });

  const provenanceById = useMemo(() => {
    const map = new Map<string, string>();
    const list = provenanceEntries ?? getProvenanceCatalog().entries;
    list.forEach((e) => map.set(e.id, e.label));
    return map;
  }, [provenanceEntries]);

  const activeTurn = turns[turns.length - 1] ?? null;
  const liveCaptionVisible = Boolean(captionOpen && activeTurn);

  useEffect(() => {
    onLiveCaptionVisibilityChange?.(liveCaptionVisible);
  }, [liveCaptionVisible, onLiveCaptionVisibilityChange]);

  const activeAssistantText = activeTurn?.assistantText;
  const liveCues = useMemo(
    () => (activeAssistantText ? splitIntoNetflixCues(activeAssistantText) : []),
    [activeAssistantText],
  );

  // Sync live Netflix cues with streaming tokens & neural TTS playback clock (zero React spam)
  useEffect(() => {
    if (!captionOpen || !activeTurn || expandedFullText || liveCues.length === 0) {
      return;
    }

    if (thinking && !speaking) {
      // While tokens stream before audio starts, track the incoming tail cue smoothly
      const id = requestAnimationFrame(() => {
        setLiveCueIdx(Math.max(0, liveCues.length - 1));
      });
      return () => cancelAnimationFrame(id);
    }

    let raf = 0;
    let lastIdx = -1;
    const turnPrefix = `${activeTurn.id}:`;
    const totalEstDur = liveCues[liveCues.length - 1]?.endSec ?? Math.max(2, liveCues.length * 2.2);

    const tick = () => {
      const clock = gibbsVoice.getPlaybackClock();
      let elapsed = 0;
      if (hasLiveAudio && clock.playing && clock.segmentId?.startsWith(turnPrefix)) {
        const segOffset = clipAccumSecRef.current[clock.segmentId] ?? 0;
        const spokenElapsed = segOffset + clock.currentTime;
        elapsed = spokenElapsed;
      } else {
        elapsed = (performance.now() - silentStartMsRef.current) * 0.001;
      }

      const nextIdx = findActiveCueIndex(liveCues, Math.min(elapsed, totalEstDur));
      if (nextIdx >= 0 && nextIdx !== lastIdx) {
        lastIdx = nextIdx;
        setLiveCueIdx(nextIdx);
      }

      if (speaking || thinking || elapsed < totalEstDur) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [captionOpen, activeTurn, expandedFullText, liveCues, thinking, speaking, hasLiveAudio]);

  // 60 FPS animated waveform bars from audio playback OR live microphone RMS
  useEffect(() => {
    if (!speaking && !listening) {
      barRefs.current.forEach((el) => {
        if (el) el.style.transform = 'scaleY(0.28)';
      });
      return;
    }
    let raf = 0;
    const tick = (now: number) => {
      const t = now * 0.008;
      const amp = speaking ? Math.max(0.25, gibbsVoice.amplitude()) : Math.max(0.28, micRmsRef.current);
      for (let i = 0; i < 5; i++) {
        const el = barRefs.current[i];
        if (!el) continue;
        const wave = 0.35 + 0.65 * Math.abs(Math.sin(t + i * 0.85));
        const scale = Math.max(0.22, Math.min(1.0, 0.22 + amp * wave * 0.78));
        el.style.transform = `scaleY(${scale.toFixed(2)})`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [speaking, listening]);

  const cleanupRecordingHandles = useCallback(() => {
    if (recordStopTimerRef.current) {
      clearTimeout(recordStopTimerRef.current);
      recordStopTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    if (micAudioCtxRef.current) {
      void micAudioCtxRef.current.close().catch(() => {});
      micAudioCtxRef.current = null;
    }
    micRmsRef.current = 0;
  }, []);

  const stopListening = useCallback(
    (discard = false) => {
      const rec = recorderRef.current;
      if (rec) {
        if (discard) {
          rec.ondataavailable = null;
          rec.onstop = null;
          rec.onerror = null;
        }
        try {
          if (rec.state !== 'inactive') rec.stop();
        } catch {
          // ignore stop quirks
        }
        recorderRef.current = null;
      }
      if (discard) cleanupRecordingHandles();
      setListening(false);
    },
    [cleanupRecordingHandles],
  );

  const stopLiveLoop = useCallback(
    (notice?: string) => {
      if (liveTimerRef.current) {
        clearTimeout(liveTimerRef.current);
        liveTimerRef.current = null;
      }
      liveTurnCountRef.current = 0;
      setLiveMode(false);
      stopListening(true);
      if (notice) setCapNotice(notice);
    },
    [stopListening],
  );

  useEffect(() => {
    return gibbsVoice.subscribeHdCapReached(() => {
      setHasLiveAudio(false);
      setCapNotice('Studio voice demo cap reached. Live captions continue silently.');
    });
  }, []);

  const interruptAll = useCallback(() => {
    stopListening(true);
    abortRef.current?.abort();
    abortRef.current = null;
    gibbsVoice.stop();
    setTranscribing(false);
    setThinking(false);
    setSpeaking(false);
    setHasLiveAudio(false);
    setStatusLabel(null);
  }, [stopListening]);

  const awaitingSignInRef = useRef<string | null>(null);
  const sendTurn = useCallback(
    async (rawText: string, isVoice = false) => {
      const userText = rawText.trim();
      if (!userText) return;

      const snap = getQuotaSnapshot();
      gibbsVoice.warmUp();
      if (snap.tutorRemaining <= 0) {
        interruptAll();
        stopLiveLoop(
          `Daily Gibbs AI demo cap reached (${MAX_TUTOR_TURNS_PER_DAY}/${MAX_TUTOR_TURNS_PER_DAY} turns today). All 3D physics sliders, Autopsy & Guided Labs remain live.`,
        );
        return;
      }
      if (isVoice && snap.voiceRemaining <= 0) {
        interruptAll();
        stopLiveLoop(
          `Demo voice cap reached (${MAX_VOICE_TURNS_PER_DAY}/${MAX_VOICE_TURNS_PER_DAY} voice turns today). Type below or explore the 3D workbench.`,
        );
        setKeyboardOpen(true);
        return;
      }

      onBargeInRef.current?.();
      interruptAll();
      recordTutorTurn(isVoice);
      if (isVoice && liveModeRef.current) {
        liveTurnCountRef.current += 1;
      }

      const turnId = `t_${Date.now()}`;
      clipAccumSecRef.current = {};
      silentStartMsRef.current = performance.now();

      setCaptionOpen(true);
      setExpandedFullText(false);
      setLiveCueIdx(0);
      setHistoryOpen(false);
      setMicNotice(null);
      setCapNotice(null);

      const ctrl = new AbortController();
      abortRef.current = ctrl;

      const historyMessages = [
        ...turnsRef.current
          .filter((t) => t.assistantText.trim() && !t.error)
          .slice(-6)
          .flatMap((t) => [
            { role: 'user' as const, content: t.userText },
            { role: 'assistant' as const, content: t.assistantText },
          ]),
        { role: 'user' as const, content: userText },
      ];

      setTurns((prev) => [...prev, { id: turnId, userText, assistantText: '', actions: [] }]);
      setThinking(true);
      // Spec 5.4: no hardcoded "Reading T-101…" line; natural action status arrives only when tools run.
      setStatusLabel(statusText ?? null);

      let replyBuffer = '';
      let spokenOffset = 0;
      let clipCounter = 0;
      let runningClipSec = 0;
      let firstSentenceEnqueued = false;

      const enqueueClip = (text: string, isFinal: boolean) => {
        const clean = text.trim();
        if (!clean || mutedRef.current || ctrl.signal.aborted) {
          if (isFinal && clipCounter === 0) setSpeaking(false);
          return;
        }
        clipCounter += 1;
        const segId = `${turnId}:c${clipCounter}`;
        clipAccumSecRef.current[segId] = runningClipSec;

        setHasLiveAudio(true);
        setSpeaking(true);

        gibbsVoice.enqueueLiveText(clean, segId, {
          onDurationKnown: (dur) => {
            if (dur > 0) runningClipSec += dur;
          },
          onStart: (dur) => {
            setSpeaking(true);
            setHasLiveAudio(true);
            if (dur > 0 && runningClipSec === clipAccumSecRef.current[segId]) {
              runningClipSec += dur;
            }
          },
          onAudioUnavailable: () => {
            setHasLiveAudio(false);
            if (isFinal) setSpeaking(false);
          },
          onEnd: () => {
            if (!isFinal) return;
            setSpeaking(false);
            if (liveModeRef.current && !ctrl.signal.aborted) {
              const postSnap = getQuotaSnapshot();
              if (
                liveTurnCountRef.current >= MAX_LIVE_CONSECUTIVE_TURNS ||
                postSnap.voiceRemaining <= 0 ||
                postSnap.tutorRemaining <= 0
              ) {
                stopLiveLoop(
                  `Hands-free Live paused after ${MAX_LIVE_CONSECUTIVE_TURNS} turns to conserve quota.`,
                );
                return;
              }
              setTimeout(() => {
                const latest = getQuotaSnapshot();
                if (
                  liveModeRef.current &&
                  latest.voiceRemaining > 0 &&
                  latest.tutorRemaining > 0 &&
                  liveTurnCountRef.current < MAX_LIVE_CONSECUTIVE_TURNS
                ) {
                  startListeningRef.current();
                }
              }, 260);
            }
          },
        });
      };

      try {
        const res = await fetch('/api/tutor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            equipment,
            messages: historyMessages,
            context: resolveContextRef.current ? resolveContextRef.current(contextRef.current) : contextRef.current,
            learner: loadLearner() ?? undefined,
          }),
          signal: ctrl.signal,
        });

        if (!res.ok || !res.body) {
          const errJson = (await res.json().catch(() => null)) as
            | { error?: string; code?: string }
            | null;
          const msg = errJson?.error ?? `Tutor error (HTTP ${res.status})`;
          if (res.status === 429 && errJson?.code === 'TUTOR_CAP') {
            exhaustTutorQuota();
            stopLiveLoop(msg);
          }
          if (res.status === 401 && errJson?.code === 'SIGN_IN_REQUIRED') {
            // Free questions used up: ask them to sign in, then ask this same question for them.
            stopLiveLoop(msg);
            awaitingSignInRef.current = userText;
            openAccountPanel('gibbs');
          }
          setTurns((prev) => prev.map((t) => (t.id === turnId ? { ...t, error: msg } : t)));
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let turnFailed = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;

            let ev: GenericStreamEvent<TAction>;
            try {
              ev = JSON.parse(jsonStr) as GenericStreamEvent<TAction>;
            } catch {
              continue;
            }

            if (ev.type === 'status') {
              setStatusLabel(ev.text);
            } else if (ev.type === 'action') {
              onExecuteActionRef.current(ev.action);
              setTurns((prev) =>
                prev.map((t) =>
                  t.id === turnId ? { ...t, actions: [...t.actions, ev.action] } : t,
                ),
              );
            } else if (ev.type === 'quiz_card') {
              setTurns((prev) =>
                prev.map((t) => (t.id === turnId ? { ...t, quizCard: ev.card } : t)),
              );
            } else if (ev.type === 'delta') {
              if (!replyBuffer) silentStartMsRef.current = performance.now();
              setStatusLabel(null);
              replyBuffer += ev.text;
              setTurns((prev) =>
                prev.map((t) =>
                  t.id === turnId ? { ...t, assistantText: t.assistantText + ev.text } : t,
                ),
              );

              // Pipeline Sentence 1 straight into Gemini TTS while remaining tokens stream (max 2 clips/turn)
              if (!firstSentenceEnqueued && !mutedRef.current) {
                const { sentences, nextOffset } = extractCompletedSentences(
                  replyBuffer,
                  spokenOffset,
                );
                if (sentences.length > 0) {
                  firstSentenceEnqueued = true;
                  spokenOffset = nextOffset;
                  enqueueClip(sentences.join(' '), false);
                }
              }
            } else if (ev.type === 'citations') {
              setTurns((prev) =>
                prev.map((t) =>
                  t.id === turnId
                    ? { ...t, citations: { provenanceIds: ev.provenanceIds, partIds: ev.partIds } }
                    : t,
                ),
              );
            } else if (ev.type === 'grounding') {
              setTurns((prev) =>
                prev.map((t) =>
                  t.id === turnId
                    ? {
                        ...t,
                        grounding: {
                          verified: ev.verified,
                          checkedNumbers: ev.checkedNumbers,
                          unmatched: ev.unmatched,
                          receipt: ev.receipt,
                          caughtAndRewritten: ev.caughtAndRewritten,
                        },
                      }
                    : t,
                ),
              );
            } else if (ev.type === 'error') {
              turnFailed = true;
              setTurns((prev) => prev.map((t) => (t.id === turnId ? { ...t, error: ev.message } : t)));
            }
          }
        }

        if (!ctrl.signal.aborted && !turnFailed && replyBuffer.trim()) {
          recordQuestion(userText);
        }

        if (!ctrl.signal.aborted) {
          const remainder = replyBuffer.slice(spokenOffset).trim();
          if (remainder) {
            enqueueClip(remainder, true);
          } else if (firstSentenceEnqueued) {
            // Only Sentence 1 was queued; wait gently for its playback completion if speaking
            if (!gibbsVoice.isSpeaking()) setSpeaking(false);
          } else {
            setSpeaking(false);
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
          const msg = isOffline
            ? "You're offline — 3D labs, physics solvers & sound keep working locally. Reconnect to chat with Gibbs."
            : err instanceof Error
              ? err.message
              : 'Network error reaching Gibbs';
          setTurns((prev) => prev.map((t) => (t.id === turnId ? { ...t, error: msg } : t)));
        }
      } finally {
        setThinking(false);
        setStatusLabel(null);
        if (abortRef.current === ctrl) abortRef.current = null;
      }
    },
    [equipment, interruptAll, statusText, stopLiveLoop],
  );

  const startListening = useCallback(() => {
    gibbsVoice.warmUp();
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      stopLiveLoop(
        "You're offline — 3D labs, physics solvers & sound keep working locally. Reconnect to talk to Gibbs.",
      );
      return;
    }
    const snap = getQuotaSnapshot();
    if (snap.tutorRemaining <= 0) {
      stopLiveLoop(
        `Daily Gibbs AI demo cap reached (${MAX_TUTOR_TURNS_PER_DAY}/${MAX_TUTOR_TURNS_PER_DAY} turns today). All 3D controls & Guided Labs remain live.`,
      );
      return;
    }
    if (snap.voiceRemaining <= 0) {
      stopLiveLoop(
        `Demo voice cap reached (${MAX_VOICE_TURNS_PER_DAY}/${MAX_VOICE_TURNS_PER_DAY} voice turns today). Use keyboard input below.`,
      );
      setKeyboardOpen(true);
      return;
    }

    if (!micSupported) {
      setMicNotice('Microphone unavailable here — type to Gibbs below instead.');
      setKeyboardOpen(true);
      setTimeout(() => inputRef.current?.focus(), 40);
      return;
    }

    onBargeInRef.current?.();
    interruptAll();

    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;

        // Live RMS meter for 60 FPS mic waveform animation
        try {
          const ctx = new AudioContext();
          micAudioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const bins = new Uint8Array(analyser.frequencyBinCount);
          const sampleRms = () => {
            if (!micAudioCtxRef.current) return;
            analyser.getByteTimeDomainData(bins);
            let sum = 0;
            for (let i = 0; i < bins.length; i++) {
              const v = (bins[i] - 128) / 128;
              sum += v * v;
            }
            micRmsRef.current = Math.min(1, Math.sqrt(sum / bins.length) * 3.5);
            requestAnimationFrame(sampleRms);
          };
          requestAnimationFrame(sampleRms);
        } catch {
          micRmsRef.current = 0.45;
        }

        const mimeType = pickSupportedRecorderMime();
        const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        const chunks: Blob[] = [];

        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        rec.onerror = () => {
          cleanupRecordingHandles();
          setListening(false);
          stopLiveLoop();
          setMicNotice('Microphone error — switch to keyboard input below.');
          setKeyboardOpen(true);
        };
        rec.onstop = () => {
          const finalMime = rec.mimeType || mimeType || 'audio/webm';
          cleanupRecordingHandles();
          setListening(false);
          recorderRef.current = null;

          const blob = new Blob(chunks, { type: finalMime });
          if (blob.size < 400) {
            setMicNotice('Recording too short — tap TALK TO GIBBS and speak or type below.');
            return;
          }

          setTranscribing(true);
          void (async () => {
            try {
              const fd = new FormData();
              fd.append('audio', blob, 'gibbs-query.webm');
              const res = await fetch('/api/stt', { method: 'POST', body: fd });
              const data = (await res.json().catch(() => null)) as
                | { transcript?: string; error?: string }
                | null;
              if (!res.ok) {
                setMicNotice(data?.error ?? 'Voice transcription failed — type below instead.');
                setKeyboardOpen(true);
                return;
              }
              const transcript = (data?.transcript ?? '').trim();
              if (!transcript) {
                setMicNotice('Didn’t catch speech clearly — try again or type below.');
                return;
              }
              void sendTurn(transcript, true);
            } catch {
              setMicNotice('Network error transcribing audio — type below instead.');
              setKeyboardOpen(true);
            } finally {
              setTranscribing(false);
            }
          })();
        };

        recorderRef.current = rec;
        setListening(true);
        setMicNotice(null);
        rec.start(250);

        recordStopTimerRef.current = setTimeout(() => {
          if (recorderRef.current && recorderRef.current.state !== 'inactive') {
            recorderRef.current.stop();
          }
        }, 12_000);
      } catch {
        cleanupRecordingHandles();
        setListening(false);
        stopLiveLoop();
        setMicNotice('Microphone permission blocked or missing — type to Gibbs below instead.');
        setKeyboardOpen(true);
      }
    })();
  }, [cleanupRecordingHandles, interruptAll, micSupported, sendTurn, stopLiveLoop]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Signed in from the "free questions used" prompt: carry on with the question they asked.
  const accountName = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer)?.name;
  useEffect(() => {
    const question = awaitingSignInRef.current;
    if (!accountName || !question) return;
    awaitingSignInRef.current = null;
    void sendTurn(question, false);
  }, [accountName, sendTurn]);

  useEffect(() => {
    if (pendingPrompt && pendingPrompt.nonce !== handledNonceRef.current) {
      handledNonceRef.current = pendingPrompt.nonce;
      void sendTurn(pendingPrompt.text, false);
    }
  }, [pendingPrompt, sendTurn]);

  useEffect(() => {
    return () => {
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
      cleanupRecordingHandles();
      interruptAll();
    };
  }, [cleanupRecordingHandles, interruptAll]);

  const quickChips = useMemo(() => {
    if (quickChipsByMode) return quickChipsByMode[context.mode] ?? quickChipsByMode.lab;
    if (context.mode === 'guide') {
      return ['Raise reflux to 3.6 live', 'Switch to Temp °C', 'Quiz me on this chapter'];
    }
    if (context.mode === 'autopsy') {
      return ['Give me a clue from telemetry', 'Focus 3D on key suspect', 'Compare to baseline'];
    }
    if (context.mode === 'quiz') {
      return ['Give me a hint without spoiling', 'Ask me a bonus question'];
    }
    return ['Show me the inlet valve', 'Flood the column and explain what breaks', 'Raise reflux to 3.8'];
  }, [context.mode, quickChipsByMode]);

  const voiceCapped = quota.voiceRemaining <= 0 || quota.tutorRemaining <= 0;
  const activeLiveCue = liveCues[liveCueIdx] ?? liveCues[0] ?? null;

  return (
    <div
      className="pointer-events-none flex w-full max-w-[calc(100vw-24px)] flex-col items-center gap-1.5 sm:max-w-[600px]"
      aria-label="Gibbs voice copilot"
    >
      {/* Barge-in Resume Chip when Guided Tour was paused by voice/chat */}
      {pausedDirectorInfo && !thinking && (
        <div
          className="glass-strong pointer-events-auto flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold shadow-sm"
          style={{ borderColor: C.chipBorder, color: C.chipText }}
        >
          <button
            type="button"
            onClick={() => {
              setCaptionOpen(false);
              interruptAll();
              onResumeDirector?.();
            }}
            className="focus-ring hover-band inline-flex items-center gap-1.5 rounded-full px-1"
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            <span>
              Resume the story · {pausedDirectorInfo.beatIndex + 1}/{pausedDirectorInfo.totalBeats}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onDismissPausedDirector?.()}
            aria-label="Dismiss resume guided lab notice"
            className="focus-ring rounded-full p-0.5"
            style={{ color: C.textMuted }}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Optional Past Turns Log Popover */}
      {historyOpen && (turns.length > 0 || remembered) && (
        <div
          className="glass-strong pointer-events-auto max-h-[210px] w-full space-y-2 overflow-y-auto rounded-[18px] p-3"
          aria-label="Gibbs voice transcript history"
        >
          <div
            className="flex items-center justify-between font-mono text-[10px] font-bold tracking-wider"
            style={{ color: C.textMuted }}
          >
            <span>Conversation ({turns.length})</span>
            <span className="flex items-center gap-1.5">
              {remembered && (
                <button
                  type="button"
                  onClick={() => forgetLearner()}
                  className="focus-ring rounded-full border px-2 py-0.5 font-sans text-[11px] font-medium tracking-normal"
                  style={{ borderColor: C.glassBorder, color: C.textSecondary }}
                  title="Erase what Gibbs remembers about you on this device"
                >
                  Forget me
                </button>
              )}
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="focus-ring rounded p-0.5"
                aria-label="Close voice history"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          </div>
          {remembered && (
            <p className="text-[11px] leading-snug" style={{ color: C.textMuted }}>
              Gibbs remembers your recent questions on this device so it can pick up where you
              left off. Nothing is stored on our server.
            </p>
          )}
          {turns.map((t) => (
            <div
              key={t.id}
              className="space-y-1 border-t pt-1.5 first:border-t-0 first:pt-0"
              style={{ borderColor: C.glassBorder }}
            >
              <div className="text-[11px] font-semibold" style={{ color: C.accentPrimary }}>
                You: {t.userText}
              </div>
              {t.assistantText && <HistoryProse text={t.assistantText} />}
              {t.grounding && t.grounding.checkedNumbers > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]">
                  <span
                    className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-medium"
                    style={{
                      borderColor: t.grounding.verified ? 'rgba(34,197,94,0.35)' : 'rgba(245,158,11,0.4)',
                      color: t.grounding.verified ? C.statusSuccess : C.statusWarning,
                    }}
                  >
                    {t.grounding.verified
                      ? `✓ Verified (${t.grounding.checkedNumbers} checked)`
                      : `${t.grounding.unmatched.length} unverified`}
                  </span>
                  {t.grounding.caughtAndRewritten && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-medium"
                      style={{
                        borderColor: 'rgba(245,158,11,0.45)',
                        color: C.statusWarning,
                      }}
                    >
                      Caught &amp; corrected ({t.grounding.caughtAndRewritten.caughtNumbers.join(', ')})
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Live Netflix-Style Streaming Caption Overlay */}
      {captionOpen && activeTurn && (
        <CinematicCaptionOverlay
          variant="live"
          userText={activeTurn.userText}
          assistantText={activeTurn.assistantText}
          thinking={thinking}
          speaking={speaking}
          statusLabel={statusLabel}
          activeCue={activeLiveCue}
          captionsEnabled={captionsEnabled}
          expandedFullText={expandedFullText}
          hasAudio={hasLiveAudio && !muted}
          actions={activeTurn.actions}
          quizCard={activeTurn.quizCard}
          selectedOptionId={activeTurn.selectedOptionId}
          citations={activeTurn.citations}
          grounding={activeTurn.grounding}
          provenanceById={provenanceById}
          error={activeTurn.error}
          onSelectQuizOption={(optId) => {
            if (
              activeTurn.quizCard &&
              !activeTurn.selectedOptionId &&
              optId !== activeTurn.quizCard.correctOptionId
            ) {
              recordMissedCheck(activeTurn.quizCard.prompt);
            }
            setTurns((prev) =>
              prev.map((it) =>
                it.id === activeTurn.id ? { ...it, selectedOptionId: optId } : it,
              ),
            );
          }}
          onFocusPart={onFocusPart}
          onOpenProvenance={onOpenProvenance}
          onToggleCaptions={() => setCaptionsEnabled((v) => !v)}
          onToggleExpanded={() => setExpandedFullText((v) => !v)}
          onClose={() => setCaptionOpen(false)}
        />
      )}

      {/* Secondary Optional Keyboard Input Popover (collapsed by default — Voice First!) */}
      {keyboardOpen && (
        <div
          className="glass-strong pointer-events-auto w-full space-y-1.5 rounded-[18px] p-2.5"
          aria-label="Gibbs text input"
        >
          <div className="flex flex-wrap gap-1">
            {quickChips.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={thinking || quota.tutorRemaining <= 0}
                onClick={() => {
                  setKeyboardOpen(false);
                  void sendTurn(chip, false);
                }}
                className="focus-ring hover-band rounded-full border px-2 py-0.5 text-[10px] font-medium disabled:opacity-50"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textSecondary }}
              >
                {chip}
              </button>
            ))}
          </div>
          {micNotice && (
            <p className="px-1 text-[10.5px]" style={{ color: C.statusWarning }}>
              {micNotice}
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.trim() || thinking || quota.tutorRemaining <= 0) return;
              const q = draft;
              setDraft('');
              setKeyboardOpen(false);
              void sendTurn(q, false);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                placeholder ??
                (equipment === 'heat-exchanger'
                  ? 'Ask about E-100, e.g. "What does fouling do to the outlet?"'
                  : equipment === 'pump'
                    ? 'Ask about P-100, e.g. "Why is it cavitating?"'
                    : equipment === 'flash-drum'
                    ? 'Ask about V-102, e.g. "Why is the drum colder than its feed?"'
                    : equipment === 'cstr'
                    ? 'Ask about R-100, e.g. "Why does it run away without baffles?"'
                    : equipment === 'plant'
                      ? 'Ask about the plant, e.g. "Why is T-101 flooding?"'
                      : 'Ask about T-101, e.g. "What happens if I raise reflux?"')
              }
              className="focus-ring h-8 min-w-0 flex-1 rounded-full border px-3 text-[12px]"
              style={{
                borderColor: C.glassBorder,
                backgroundColor: C.bgElevated,
                color: C.textPrimary,
              }}
            />
            <button
              type="submit"
              disabled={!draft.trim() || thinking}
              aria-label="Send prompt to Gibbs"
              className="focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-full border disabled:opacity-45"
              style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </form>
        </div>
      )}

      {capNotice && (
        <div
          className="glass-strong pointer-events-auto flex max-w-full items-center gap-2 rounded-full px-3 py-1 text-[10.5px] font-medium shadow-sm"
          role="status"
          style={{ color: C.statusWarning }}
        >
          <span className="truncate">{capNotice}</span>
          <button
            type="button"
            onClick={() => setCapNotice(null)}
            aria-label="Dismiss voice cap notice"
            className="focus-ring rounded p-0.5"
            style={{ color: C.textMuted }}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Primary Voice-First Control Pill */}
      <div
        className="glass-strong pointer-events-auto flex items-center gap-1 rounded-full px-1.5 py-1.5 shadow-sm sm:gap-1.5 sm:px-2"
        role="region"
        aria-label="Gibbs voice control bar"
        data-tour="gibbs"
      >
        <button
          type="button"
          disabled={!listening && !speaking && !transcribing && voiceCapped}
          onClick={() => {
            if (listening) {
              stopListening(false);
            } else if (speaking) {
              interruptAll();
              if (!voiceCapped) startListening();
            } else {
              startListening();
            }
          }}
          className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors disabled:opacity-50 sm:gap-2 sm:px-4"
          style={{
            borderColor: listening || speaking ? C.accentPrimary : C.ctaBorder,
            backgroundColor: listening
              ? '#0284c7'
              : speaking
                ? C.accentPrimary
                : C.ctaBg,
            color: listening || speaking ? '#ffffff' : C.ctaText,
          }}
        >
          {listening ? (
            <MicOff className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
          ) : (
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
          )}

          {/* 5-bar 60 FPS animated waveform */}
          <span className="hidden h-3.5 items-center gap-[2px] sm:flex" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                ref={(el) => {
                  barRefs.current[i] = el;
                }}
                className="block h-3 w-[2px] origin-center rounded-full bg-current transition-transform duration-75"
                style={{ transform: 'scaleY(0.28)' }}
              />
            ))}
          </span>

          <span className="max-w-[145px] truncate sm:max-w-[190px]">
            {listening
              ? 'Stop and send'
              : transcribing
                ? 'Listening…'
                : thinking
                  ? 'Thinking…'
                  : speaking
                    ? 'Speaking · tap to stop'
                    : quota.voiceRemaining <= 0
                      ? 'Voice limit reached'
                      : 'Talk to Gibbs'}
          </span>

          {quota.voiceRemaining <= 3 && (
          <span
            className="rounded-full border px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
            style={{
              borderColor: quota.voiceRemaining <= 0 ? C.statusWarning : C.glassBorder,
              backgroundColor: listening || speaking ? 'rgba(255,255,255,0.16)' : C.chipBg,
              color:
                listening || speaking
                  ? '#ffffff'
                  : quota.voiceRemaining <= 0
                    ? C.statusWarning
                    : C.chipText,
            }}
            title="Voice replies left today"
          >
            {Math.max(0, quota.voiceRemaining)} left
          </span>
          )}
        </button>

        {/* Stop button while recording, thinking, or speaking */}
        {(listening || transcribing || thinking || speaking) && (
          <button
            type="button"
            onClick={interruptAll}
            title="Stop Gibbs"
            aria-label="Stop Gibbs"
            className="focus-ring hover-band flex h-9 w-9 items-center justify-center rounded-full border"
            style={{ borderColor: C.glassBorder, color: C.statusError, backgroundColor: C.bgBase }}
          >
            <Square className="h-3 w-3" aria-hidden="true" />
          </button>
        )}

        {/* Hands-Free Live Mode Toggle */}
        <button
          type="button"
          disabled={!liveMode && voiceCapped}
          onClick={() => {
            const next = !liveMode;
            if (next) {
              if (voiceCapped) {
                stopLiveLoop(
                  `Demo voice cap reached (${MAX_VOICE_TURNS_PER_DAY}/${MAX_VOICE_TURNS_PER_DAY} voice turns today). Use keyboard input below.`,
                );
                return;
              }
              liveTurnCountRef.current = 0;
              if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
              liveTimerRef.current = setTimeout(() => {
                stopLiveLoop('Hands-free Live paused after 90s to conserve quota.');
              }, MAX_LIVE_DURATION_MS);
              setLiveMode(true);
              setCapNotice(null);
              if (!listening && !speaking && !thinking && !transcribing) {
                startListening();
              }
            } else {
              stopLiveLoop();
            }
          }}
          aria-pressed={liveMode}
          title={
            liveMode
              ? 'Disable hands-free continuous Live Voice'
              : `Enable hands-free Live Voice loop (capped at ${MAX_LIVE_CONSECUTIVE_TURNS} turns)`
          }
          className="focus-ring hover-band inline-flex h-9 items-center gap-1 rounded-full border px-2.5 text-[12.5px] font-medium disabled:opacity-45 sm:px-3"
          style={{
            borderColor: liveMode ? C.statusSuccess : C.glassBorder,
            backgroundColor: liveMode ? 'rgba(22, 101, 52, 0.14)' : C.bgBase,
            color: liveMode ? C.statusSuccess : C.textSecondary,
          }}
        >
          <Radio className="h-3 w-3" aria-hidden="true" />
          <span className="hidden sm:inline">Live</span>
        </button>

        {/* Mute / Unmute Studio Voice */}
        <button
          type="button"
          onClick={() => {
            const next = !muted;
            if (onMutedChange) onMutedChange(next);
            else setLocalMuted(next);
            gibbsVoice.setMuted(next);
            if (next) {
              setSpeaking(false);
              setHasLiveAudio(false);
            }
          }}
          aria-pressed={muted}
          aria-label={muted ? 'Unmute studio voice' : 'Mute studio voice'}
          title={
            muted
              ? 'Studio voice muted (synced captions active) — click to unmute'
              : 'Studio neural voice active — click to mute'
          }
          className="focus-ring hover-band flex h-9 w-9 items-center justify-center rounded-full border"
          style={{
            borderColor: C.glassBorder,
            color: muted ? C.statusError : C.textPrimary,
            backgroundColor: C.bgBase,
          }}
        >
          {muted ? (
            <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>

        {/* Secondary Keyboard Fallback Toggle */}
        <button
          type="button"
          onClick={() => {
            const next = !keyboardOpen;
            if (next) {
              onBargeInRef.current?.();
              gibbsVoice.warmUp();
            }
            setKeyboardOpen(next);
            setHistoryOpen(false);
            if (next) setTimeout(() => inputRef.current?.focus(), 40);
          }}
          aria-pressed={keyboardOpen}
          aria-label="Type prompt instead of speaking"
          title="Type to Gibbs"
          className="focus-ring hover-band flex h-9 w-9 items-center justify-center rounded-full border"
          style={{
            borderColor: keyboardOpen ? C.accentPrimary : C.glassBorder,
            color: keyboardOpen ? C.accentPrimary : C.textSecondary,
            backgroundColor: C.bgBase,
          }}
        >
          <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        {/* Compact Voice Transcript History Toggle (only once turns exist) */}
        {(turns.length > 0 || remembered) && (
          <button
            type="button"
            onClick={() => {
              setHistoryOpen((v) => !v);
              setKeyboardOpen(false);
            }}
            aria-pressed={historyOpen}
            aria-label="Toggle voice transcript log"
            title="Conversation and memory"
            className="focus-ring hover-band flex h-9 items-center gap-1 rounded-full border px-2.5 text-[12.5px] font-medium tabular-nums"
            style={{
              borderColor: historyOpen ? C.accentPrimary : C.glassBorder,
              color: historyOpen ? C.accentPrimary : C.textSecondary,
              backgroundColor: C.bgBase,
            }}
          >
            <History className="h-3 w-3" aria-hidden="true" />
            {turns.length > 0 && <span>{turns.length}</span>}
          </button>
        )}
      </div>
    </div>
  );
}
