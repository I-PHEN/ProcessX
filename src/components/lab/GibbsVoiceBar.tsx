'use client';

/**
 * GibbsVoiceBar — how a student reaches Gibbs: one button to talk, a pencil to write instead.
 *
 * - A talk (TalkView) runs until the student ends it: he hears when they stop speaking, answers,
 *   then listens again. Every other bar steps aside meanwhile (talkSession).
 * - A spoken question goes up as a recording to /api/talk, sent on the first short pause and dropped
 *   if they carry on; a written one goes to /api/tutor. Both stream back his words with his voice
 *   attached. The browser's own speech APIs are never used.
 * - Written questions are answered in CinematicCaptionOverlay.
 * - Asking during a story pauses it and leaves a Resume chip.
 */

import { MathText } from '@/components/ui/MathText';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  History,
  Pencil,
  Play,
  Send,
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
  findActiveCueIndex,
  splitIntoNetflixCues,
} from '@/lib/audio/subtitleCues';
import {
  exhaustTutorQuota,
  getQuotaSnapshot,
  getServerQuotaSnapshot,
  MAX_TUTOR_TURNS_PER_DAY,
  MAX_VOICE_TURNS_PER_DAY,
  recordTutorTurn,
  subscribeQuota,
} from '@/lib/audio/voiceQuota';
import { HEAD_START_MS, SPEECH_END, SpeechEnd } from '@/lib/audio/speechEnd';
import { TalkView } from '@/components/lab/TalkView';
import type { TalkPhase } from '@/components/lab/AmberLine';
import { C } from '@/lib/design/tokens';
import { isTalking, registerTalkStarter, setTalking, useTalking } from '@/lib/gibbs/talkSession';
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
  | { type: 'voice'; text: string; startsAt: number; audio: string | null; durationSec: number }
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
  equipment?: 'distillation' | 'heat-exchanger' | 'cstr' | 'plant' | 'pump' | 'flash-drum' | 'decanter' | 'boiler';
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

const UNIT_NAME = {
  distillation: 'the column',
  'heat-exchanger': 'the heat exchanger',
  cstr: 'the reactor',
  plant: 'the plant',
  pump: 'the pump',
  'flash-drum': 'the flash drum',
  decanter: 'the decanter',
  boiler: 'the boiler',
} as const;

const NO_QUESTIONS_LEFT = `You have used today's ${MAX_TUTOR_TURNS_PER_DAY} questions. The lab, missions and stories are still open.`;
const NO_VOICE_LEFT = `You have used today's ${MAX_VOICE_TURNS_PER_DAY} spoken questions. You can still write to me.`;

/** How long the subtitles for this text run. */
const cueSeconds = (text: string) => splitIntoNetflixCues(text).at(-1)?.endSec ?? 0;

/** A question on its way to Gibbs. */
interface Asked {
  res: Promise<Response>;
  ctrl: AbortController;
}

/** Early sends per turn: someone who pauses a lot should not cost a request each time. */
const MAX_HEAD_STARTS = 3;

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
  const talking = useTalking();
  const [openingMic, setOpeningMic] = useState(false);
  const [listening, setListening] = useState(false);
  /** The student has begun to speak in this turn. */
  const [heard, setHeard] = useState(false);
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
  const listenAgainTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Opened by the tap that starts a talk and kept until it ends: later turns have no tap. */
  const talkCtxRef = useRef<AudioContext | null>(null);
  const micLevelRef = useRef(0);
  /** Goes up whenever a recording is dropped, so a late microphone or transcript is ignored. */
  const micTurnRef = useRef(0);
  /** The recording sent for this turn, perhaps before the student has quite finished. */
  const askedRef = useRef<Asked | null>(null);
  /** Voice failed for this answer: subtitles run on their own clock. */
  const voiceLostRef = useRef(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const handledNonceRef = useRef<number>(0);
  const startListeningRef = useRef<() => void>(() => {});
  /** Where each spoken clip sits on the subtitles' own clock, so his words and theirs stay together. */
  const clipSpanRef = useRef<Record<string, { startSec: number; lengthSec: number }>>({});
  const silentStartMsRef = useRef<number>(0);

  useEffect(() => {
    contextRef.current = context;
    resolveContextRef.current = resolveContext;
    turnsRef.current = turns;
    mutedRef.current = muted;
    onExecuteActionRef.current = onExecuteAction;
    onBargeInRef.current = onBargeIn;
  });

  const provenanceById = useMemo(() => {
    const map = new Map<string, string>();
    const list = provenanceEntries ?? getProvenanceCatalog().entries;
    list.forEach((e) => map.set(e.id, e.label));
    return map;
  }, [provenanceEntries]);

  const activeTurn = turns[turns.length - 1] ?? null;
  const liveCaptionVisible = talking || Boolean(captionOpen && activeTurn);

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

    // In a talk the words appear as he says them, never before.
    if (thinking && !speaking && voiceLostRef.current && !isTalking()) {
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
      const voiced = clock.playing && Boolean(clock.segmentId?.startsWith(turnPrefix));
      if (!voiced && !mutedRef.current && !voiceLostRef.current) {
        raf = requestAnimationFrame(tick);
        return;
      }
      if (hasLiveAudio && voiced && clock.segmentId) {
        const span = clipSpanRef.current[clock.segmentId] ?? { startSec: 0, lengthSec: totalEstDur };
        elapsed = span.startSec + (clock.duration > 0 ? clock.currentTime / clock.duration : 0) * span.lengthSec;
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

  const cleanupRecordingHandles = useCallback(() => {
    if (recordStopTimerRef.current) {
      clearTimeout(recordStopTimerRef.current);
      recordStopTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    micLevelRef.current = 0;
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
      if (rec && !discard) setTranscribing(true);
      if (discard) {
        micTurnRef.current += 1;
        askedRef.current?.ctrl.abort();
        askedRef.current = null;
        cleanupRecordingHandles();
      }
      setListening(false);
      setOpeningMic(false);
    },
    [cleanupRecordingHandles],
  );

  useEffect(() => {
    return gibbsVoice.subscribeHdCapReached(() => {
      setHasLiveAudio(false);
      setCapNotice('That is all of my voice for today. I will carry on in writing.');
    });
  }, []);

  const interruptAll = useCallback(() => {
    if (listenAgainTimerRef.current) clearTimeout(listenAgainTimerRef.current);
    listenAgainTimerRef.current = null;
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

  const endTalk = useCallback(
    (notice?: string) => {
      interruptAll();
      void talkCtxRef.current?.close().catch(() => {});
      talkCtxRef.current = null;
      setTalking(false);
      setCaptionOpen(false);
      if (notice) setCapNotice(notice);
    },
    [interruptAll],
  );

  const awaitingSignInRef = useRef<string | null>(null);

  /** Everything Gibbs is given except the new question. */
  const buildAsk = useCallback(
    () => ({
      equipment,
      messages: turnsRef.current
        .filter((t) => t.assistantText.trim() && !t.error)
        .slice(-6)
        .flatMap((t) => [
          { role: 'user' as const, content: t.userText },
          { role: 'assistant' as const, content: t.assistantText },
        ]),
      context: resolveContextRef.current ? resolveContextRef.current(contextRef.current) : contextRef.current,
      learner: loadLearner() ?? undefined,
      talking: isTalking(),
      speak: !mutedRef.current && getQuotaSnapshot().hdRemaining > 0,
    }),
    [equipment],
  );

  const sendRecording = useCallback(
    (recording: Blob): Asked => {
      const ctrl = new AbortController();
      const form = new FormData();
      form.append('audio', recording, 'question');
      form.append('ask', JSON.stringify(buildAsk()));
      const res = fetch('/api/talk', { method: 'POST', body: form, signal: ctrl.signal });
      // Dropped when they carry on speaking; nobody is waiting for it then.
      res.catch(() => {});
      return { res, ctrl };
    },
    [buildAsk],
  );

  /** `asked`: the question was spoken and is already on its way. */
  const sendTurn = useCallback(
    async (rawText: string, asked?: Asked) => {
      const userText = rawText.trim();
      if (!userText) return;
      const isVoice = Boolean(asked);

      const snap = getQuotaSnapshot();
      gibbsVoice.warmUp();
      if (snap.tutorRemaining <= 0) {
        endTalk(NO_QUESTIONS_LEFT);
        return;
      }
      if (isVoice && snap.voiceRemaining <= 0) {
        endTalk(NO_VOICE_LEFT);
        setKeyboardOpen(true);
        return;
      }

      onBargeInRef.current?.();
      interruptAll();
      recordTutorTurn(isVoice);

      const turnId = `t_${Date.now()}`;
      clipSpanRef.current = {};
      silentStartMsRef.current = performance.now();

      setCaptionOpen(true);
      setExpandedFullText(false);
      setLiveCueIdx(isTalking() ? -1 : 0);
      const ask = buildAsk();
      voiceLostRef.current = !ask.speak;
      setHistoryOpen(false);
      setMicNotice(null);
      setCapNotice(null);

      const ctrl = asked?.ctrl ?? new AbortController();
      abortRef.current = ctrl;

      setTurns((prev) => [...prev, { id: turnId, userText, assistantText: '', actions: [] }]);
      setThinking(true);
      setStatusLabel(statusText ?? null);

      let replyBuffer = '';
      let clipCounter = 0;
      let clipsLeft = 0;
      let streamDone = false;

      /** He has said everything: in a talk, listen again. */
      const finishIfSaid = () => {
        if (!streamDone || clipsLeft > 0 || ctrl.signal.aborted) return;
        // Without a voice, give them time to read what is left.
        const silent = mutedRef.current || voiceLostRef.current;
        const readSec = silent ? cueSeconds(replyBuffer) : 0;
        const leftMs = Math.max(0, readSec * 1000 - (performance.now() - silentStartMsRef.current));
        if (!isTalking()) {
          setSpeaking(false);
          return;
        }
        listenAgainTimerRef.current = setTimeout(() => {
          setSpeaking(false);
          const left = getQuotaSnapshot();
          if (left.tutorRemaining <= 0) endTalk(NO_QUESTIONS_LEFT);
          else if (left.voiceRemaining <= 0) endTalk(NO_VOICE_LEFT);
          else startListeningRef.current();
        }, leftMs + 350);
      };

      const playClip = ({ text, startsAt, audio, durationSec }: { text: string; startsAt: number; audio: string | null; durationSec: number }) => {
        if (mutedRef.current || ctrl.signal.aborted) return;
        clipCounter += 1;
        const segId = `${turnId}:c${clipCounter}`;
        const startSec = cueSeconds(replyBuffer.slice(0, startsAt));
        const endSec = cueSeconds(`${replyBuffer.slice(0, startsAt)} ${text}`);
        clipSpanRef.current[segId] = { startSec, lengthSec: endSec - startSec };

        setHasLiveAudio(true);
        setSpeaking(true);
        clipsLeft += 1;
        let said = false;
        const clipDone = () => {
          if (said) return;
          said = true;
          clipsLeft -= 1;
          finishIfSaid();
        };

        gibbsVoice.enqueueClip(audio, durationSec, segId, {
          onAudioUnavailable: () => {
            voiceLostRef.current = true;
            silentStartMsRef.current = performance.now() - startSec * 1000;
            setHasLiveAudio(false);
            clipDone();
          },
          onEnd: clipDone,
        });
      };

      try {
        const res = await (asked?.res ??
          fetch('/api/tutor', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...ask, messages: [...ask.messages, { role: 'user', content: userText }] }),
            signal: ctrl.signal,
          }));

        if (!res.ok || !res.body) {
          const errJson = (await res.json().catch(() => null)) as
            | { error?: string; code?: string }
            | null;
          const msg = errJson?.error ?? `Tutor error (HTTP ${res.status})`;
          if (res.status === 429 && errJson?.code === 'TUTOR_CAP') {
            exhaustTutorQuota();
            endTalk(msg);
          }
          if (res.status === 401 && errJson?.code === 'SIGN_IN_REQUIRED') {
            // Free questions used up: ask them to sign in, then ask this same question for them.
            endTalk(msg);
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
            } else if (ev.type === 'voice') {
              playClip(ev);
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
          if (ask.speak && clipCounter === 0 && replyBuffer) {
            // The words came without a voice: let the subtitles run on their own.
            voiceLostRef.current = true;
            silentStartMsRef.current = performance.now();
          }
          streamDone = true;
          if (!turnFailed) finishIfSaid();
          else if (clipsLeft === 0) setSpeaking(false);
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
    [buildAsk, endTalk, interruptAll, statusText],
  );

  /** One turn of the student's: opens the microphone, and sends when they stop speaking. */
  const startListening = useCallback(() => {
    gibbsVoice.warmUp('/api/talk');
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      endTalk('You are offline. The lab still works; reconnect to talk to Gibbs.');
      return;
    }
    const snap = getQuotaSnapshot();
    if (snap.tutorRemaining <= 0) {
      endTalk(NO_QUESTIONS_LEFT);
      return;
    }
    const writeInstead = (notice: string) => {
      endTalk();
      setMicNotice(notice);
      setKeyboardOpen(true);
      setTimeout(() => inputRef.current?.focus(), 40);
    };
    if (snap.voiceRemaining <= 0) {
      writeInstead(NO_VOICE_LEFT);
      return;
    }
    if (!micSupported) {
      writeInstead('This browser has no microphone I can use. Write to me instead.');
      return;
    }

    onBargeInRef.current?.();
    interruptAll();
    setMicNotice(null);
    setHeard(false);
    setOpeningMic(true);
    const turn = micTurnRef.current;
    const mine = () => micTurnRef.current === turn;

    /** They have finished. `whole` is the full recording, for when an early send heard too little. */
    const answerSpoken = async (asked: Asked, whole: Blob | null): Promise<void> => {
      setTranscribing(true);
      askedRef.current = asked;
      let notice = 'The connection dropped. Try once more.';
      try {
        const res = await asked.res;
        if (!mine()) return;
        const words = decodeURIComponent(res.headers.get('X-Gibbs-Heard') ?? '');
        if (words) {
          askedRef.current = null;
          void sendTurn(words, asked);
          return;
        }
        if (res.status === 429) whole = null;
        notice = ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'I could not hear that. Try once more.';
      } catch {
        // Fall through: try the whole recording, or say so.
      }
      if (!mine()) return;
      if (whole) return answerSpoken(sendRecording(whole), null);
      setTranscribing(false);
      setMicNotice(notice);
    };

    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        // They left, or tapped again, while the browser was asking for permission.
        if (!mine()) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        mediaStreamRef.current = stream;

        const mimeType = pickSupportedRecorderMime();
        // Plenty for speech, and a quarter of the size: the upload is what a slow connection waits for.
        const rec = new MediaRecorder(stream, { audioBitsPerSecond: 32_000, ...(mimeType ? { mimeType } : {}) });
        const chunks: Blob[] = [];
        const recording = () => new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/webm' });
        let headStart = false;
        let headStarts = 0;
        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
          if (!headStart || !mine()) return;
          headStart = false;
          if (rec.state === 'recording') askedRef.current = sendRecording(recording());
        };
        rec.onerror = () => writeInstead('The microphone stopped working. Write to me instead.');
        rec.onstop = () => {
          if (!mine()) return;
          cleanupRecordingHandles();
          recorderRef.current = null;
          setListening(false);
          const early = askedRef.current;
          void answerSpoken(early ?? sendRecording(recording()), early ? recording() : null);
        };
        recorderRef.current = rec;
        rec.start(250);
        setOpeningMic(false);
        setListening(true);
        // Also ends a turn whose loudness could not be read (or a tab put in the background).
        recordStopTimerRef.current = setTimeout(() => stopListening(false), SPEECH_END.maxMs + 500);

        const ctx = talkCtxRef.current;
        if (!ctx) return;
        await ctx.resume().catch(() => {});
        if (!mine() || ctx.state !== 'running') return;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        const source = ctx.createMediaStreamSource(stream);
        source.connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        const ear = new SpeechEnd();
        let begun = false;
        const listen = (now: number) => {
          if (!mine() || recorderRef.current !== rec) {
            source.disconnect();
            return;
          }
          analyser.getFloatTimeDomainData(samples);
          let sum = 0;
          for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
          const rms = Math.sqrt(sum / samples.length);
          micLevelRef.current = Math.max(0, Math.min(1, (Math.sqrt(rms) - 0.06) * 3));
          const state = ear.push(rms, now);
          const quiet = ear.quietFor(now);
          if (quiet >= HEAD_START_MS && !headStart && !askedRef.current && headStarts < MAX_HEAD_STARTS && state === 'speaking') {
            headStart = true;
            headStarts += 1;
            rec.requestData();
          } else if (quiet < HEAD_START_MS / 2 && (headStart || askedRef.current)) {
            headStart = false;
            askedRef.current?.ctrl.abort();
            askedRef.current = null;
          }
          if (state === 'speaking' && !begun) {
            begun = true;
            setHeard(true);
          } else if (state === 'finished') {
            stopListening(false);
          } else if (state === 'nothing') {
            stopListening(true);
            setMicNotice('I did not hear anything, so I closed the microphone.');
          }
          requestAnimationFrame(listen);
        };
        requestAnimationFrame(listen);
      } catch {
        if (mine()) writeInstead('I cannot use the microphone. Allow it in the browser, or write to me instead.');
      }
    })();
  }, [cleanupRecordingHandles, endTalk, interruptAll, micSupported, sendRecording, sendTurn, stopListening]);

  /** Runs inside the tap, which is what lets the browser open sound and the microphone. */
  const beginTalk = useCallback(() => {
    if (isTalking()) return;
    if (typeof AudioContext !== 'undefined') {
      talkCtxRef.current = new AudioContext();
      void talkCtxRef.current.resume().catch(() => {});
    }
    setKeyboardOpen(false);
    setHistoryOpen(false);
    setCaptionOpen(false);
    setCapNotice(null);
    setTalking(true);
    startListening();
  }, [startListening]);

  useEffect(() => registerTalkStarter(beginTalk), [beginTalk]);

  const getLevel = useCallback(() => (recorderRef.current ? micLevelRef.current : gibbsVoice.amplitude()), []);

  const toggleMuted = () => {
    const next = !muted;
    if (onMutedChange) onMutedChange(next);
    else setLocalMuted(next);
    gibbsVoice.setMuted(next);
    if (next) {
      setSpeaking(false);
      setHasLiveAudio(false);
    }
  };

  const chooseQuizOption = (turnId: string, optId: 'a' | 'b' | 'c') => {
    const card = turnsRef.current.find((t) => t.id === turnId && !t.selectedOptionId)?.quizCard;
    if (card && optId !== card.correctOptionId) recordMissedCheck(card.prompt);
    setTurns((prev) => prev.map((t) => (t.id === turnId ? { ...t, selectedOptionId: optId } : t)));
  };

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Signed in from the "free questions used" prompt: carry on with the question they asked.
  const accountName = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer)?.name;
  useEffect(() => {
    const question = awaitingSignInRef.current;
    if (!accountName || !question) return;
    awaitingSignInRef.current = null;
    void sendTurn(question);
  }, [accountName, sendTurn]);

  useEffect(() => {
    if (pendingPrompt && pendingPrompt.nonce !== handledNonceRef.current) {
      handledNonceRef.current = pendingPrompt.nonce;
      void sendTurn(pendingPrompt.text);
    }
  }, [pendingPrompt, sendTurn]);

  useEffect(() => {
    return () => {
      endTalk();
    };
  }, [endTalk]);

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
  const activeLiveCue = liveCueIdx < 0 ? null : (liveCues[liveCueIdx] ?? liveCues[0] ?? null);

  if (talking) {
    const turn = captionOpen ? activeTurn : null;
    const phase: TalkPhase = openingMic
      ? 'opening'
      : listening
        ? 'listening'
        : transcribing
          ? 'sending'
          : (thinking || speaking) && !activeLiveCue
            ? 'thinking'
            : thinking || speaking
              ? 'speaking'
              : 'idle';
    return (
      <TalkView
        phase={phase}
        heard={heard}
        userText={turn?.userText}
        cue={turn ? activeLiveCue : null}
        statusLabel={statusLabel}
        note={micNotice ?? (phase === 'idle' ? turn?.error : null) ?? capNotice}
        actions={turn?.actions}
        quizCard={turn?.quizCard}
        selectedOptionId={turn?.selectedOptionId}
        onSelectQuizOption={(id) => turn && chooseQuizOption(turn.id, id)}
        getLevel={getLevel}
        onTap={() => (listening ? stopListening(false) : startListening())}
        onLeave={() => endTalk()}
      />
    );
  }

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
          onSelectQuizOption={(optId) => chooseQuizOption(activeTurn.id, optId)}
          onFocusPart={onFocusPart}
          onOpenProvenance={onOpenProvenance}
          onToggleCaptions={() => setCaptionsEnabled((v) => !v)}
          onToggleExpanded={() => setExpandedFullText((v) => !v)}
          onClose={() => {
            interruptAll();
            setCaptionOpen(false);
          }}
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
                  void sendTurn(chip);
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
              void sendTurn(q);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                placeholder ?? `Ask about ${UNIT_NAME[equipment]}`
              }
              className="focus-ring h-8 min-w-0 flex-1 rounded-full border px-3 text-[12px]"
              style={{
                borderColor: C.glassBorder,
                backgroundColor: C.bgElevated,
                color: C.textPrimary,
              }}
            />
            <button
              type="button"
              onClick={toggleMuted}
              aria-pressed={muted}
              aria-label={muted ? 'Turn his voice on' : 'Turn his voice off'}
              title={muted ? 'His voice is off' : 'His voice is on'}
              className="focus-ring hover-band flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
              style={{ color: C.textSecondary }}
            >
              {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
            </button>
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

      <div
        className="glass-strong pointer-events-auto flex items-center gap-0.5 rounded-full p-1 shadow-sm"
        role="region"
        aria-label="Gibbs"
        data-tour="gibbs"
      >
        <button
          type="button"
          disabled={voiceCapped}
          onClick={beginTalk}
          className="focus-ring inline-flex h-10 items-center gap-2.5 rounded-full px-4 text-[14px] font-semibold transition-colors disabled:opacity-50"
          style={{ backgroundColor: C.ctaBg, color: C.ctaText }}
        >
          <svg width="22" height="10" viewBox="0 0 22 10" fill="none" aria-hidden="true">
            <path d="M1 5c2.5 0 2.5-3 5-3s2.5 6 5 6 2.5-6 5-6 2.5 3 5 3" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" />
          </svg>
          {quota.voiceRemaining <= 0 ? 'Voice is used up for today' : 'Talk to Gibbs'}
          {quota.voiceRemaining > 0 && quota.voiceRemaining <= 3 && (
            <span className="text-[12px] font-medium tabular-nums opacity-75">{quota.voiceRemaining} left</span>
          )}
        </button>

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
          aria-label="Write to Gibbs"
          title="Write instead"
          className="focus-ring hover-band flex h-10 w-10 items-center justify-center rounded-full"
          style={{ color: keyboardOpen ? C.accentPrimary : C.textSecondary }}
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </button>

        {(turns.length > 0 || remembered) && (
          <button
            type="button"
            onClick={() => {
              setHistoryOpen((v) => !v);
              setKeyboardOpen(false);
            }}
            aria-pressed={historyOpen}
            aria-label="Our conversation"
            title="Our conversation"
            className="focus-ring hover-band flex h-10 w-10 items-center justify-center rounded-full"
            style={{ color: historyOpen ? C.accentPrimary : C.textSecondary }}
          >
            <History className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
