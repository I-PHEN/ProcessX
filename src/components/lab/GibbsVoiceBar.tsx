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
 * - Asking during a story pauses it. After each answer he offers to go back, and "yes", "I'm fine", silence
 *   or the button all return to it (backToStory).
 */

import { type AskablePart, partsAskedFor, shownName } from '@/lib/gibbs/showParts';
import { STORY_MORE, STORY_OFFER, storyWish } from '@/lib/gibbs/backToStory';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  NotebookText,
  Pencil,
  Play,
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
import { track } from '@/lib/analytics/track';
import { gibbsVoice } from '@/lib/audio/gibbsVoice';
import {
  findActiveCueIndex,
  splitIntoNetflixCues,
} from '@/lib/audio/subtitleCues';
import {
  exhaustTutorQuota,
  getQuotaSnapshot,
  getServerQuotaSnapshot,
  MAX_VOICE_TURNS_PER_DAY,
  recordTutorTurn,
  returnTutorTurn,
  subscribeQuota,
} from '@/lib/audio/voiceQuota';
import { HEAD_START_MS, SPEECH_END, SpeechEnd } from '@/lib/audio/speechEnd';
import { GibbsNotebook } from '@/components/lab/GibbsNotebook';
import { GibbsRestCard } from '@/components/lab/GibbsRestCard';
import { WriteLine } from '@/components/lab/WriteLine';
import { backWords, getAiRest, getServerAiRest, restAi, subscribeAiRest } from '@/lib/gibbs/aiRest';
import { clearNotebook, type NotebookNote, onlyLooks, readNotebook, readServerNotebook, subscribeNotebook, writeNote } from '@/lib/gibbs/notebook';
import { TalkView } from '@/components/lab/TalkView';
import type { TalkPhase } from '@/components/lab/AmberLine';
import { C } from '@/lib/design/tokens';
import { isTalking, registerPanelCloser, registerTalkStarter, setGibbsPanelOpen, setTalking, useTalking } from '@/lib/gibbs/talkSession';
import type { CaughtAndRewritten, GroundedMatch } from '@/lib/gibbs/engine';
import { LIMIT_WORDS, type LimitCode } from '@/lib/gibbs/limits';
import type {
  GibbsClientAction,
  GibbsUiContext,
} from '@/lib/distillation/gibbs';
import { getProvenanceCatalog } from '@/lib/distillation/knowledge';
import {
  forgetLearner,
  loadLearner,
  recordLabVisit,
  recordMissedCheck,
  recordQuestion,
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
  | { type: 'error'; message: string; code?: LimitCode; backAt?: number };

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
  /** What he knows by heart: the note about a part. */
  byHeart?: boolean;
}

export interface PendingGibbsPrompt {
  nonce: number;
  text: string;
  /** Checked words he says as they are: no AI, no question used up. */
  answer?: string;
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
  equipment?: 'distillation' | 'heat-exchanger' | 'cstr' | 'plant' | 'power' | 'pump' | 'flash-drum' | 'decanter' | 'boiler' | 'compressor' | 'turbine' | 'generator' | 'cooling-tower';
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
  /** The parts they can ask to be shown, read when a question is asked. */
  askable?: () => readonly AskablePart[];
  quickChipsByMode?: Record<ArenaMode, string[]>;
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
  power: 'the power station',
  pump: 'the pump',
  'flash-drum': 'the flash drum',
  decanter: 'the decanter',
  boiler: 'the boiler',
  compressor: 'the compressor',
  turbine: 'the turbine',
  generator: 'the generator',
  'cooling-tower': 'the cooling tower',
} as const;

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

/** Hearing them takes a second or two, and at worst about fifteen on a cold server. */
const HEARD_BY_MS = 20_000;

function pointAt(asked: ReturnType<typeof partsAskedFor>, parts: readonly AskablePart[]) {
  const named = asked.map((a) => ({ partId: a.id, name: shownName(a.said, parts.find((p) => p.id === a.id)?.name ?? a.said) }));
  return { kind: 'lab_stage' as const, narration: '', partId: named[0].partId, labels: [], ...(named.length > 1 ? { named } : {}) };
}

const isPointing = (a: unknown) => {
  const { kind, selectPartId, cameraPreset } = a as { kind?: string; selectPartId?: string | null; cameraPreset?: string };
  return kind === 'lab_stage' || (Boolean(kind?.endsWith('_view')) && Boolean(selectPartId ?? cameraPreset));
};

const subscribeNoop = () => () => {};
const getMicSupport = () =>
  typeof window !== 'undefined' &&
  Boolean(navigator.mediaDevices?.getUserMedia) &&
  typeof MediaRecorder !== 'undefined';
const getServerMicSupport = () => false;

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
  statusText,
  muted: controlledMuted,
  onMutedChange,
  onBargeIn,
  pausedDirectorInfo,
  onResumeDirector,
  onDismissPausedDirector,
  onLiveCaptionVisibilityChange,
  askable,
}: GibbsVoiceBarProps<TContext, TAction>) {
  const micSupported = useSyncExternalStore(subscribeNoop, getMicSupport, getServerMicSupport);
  const quota = useSyncExternalStore(subscribeQuota, getQuotaSnapshot, getServerQuotaSnapshot);
  const notes = useSyncExternalStore(subscribeNotebook, readNotebook, readServerNotebook);

  useEffect(() => {
    recordLabVisit(equipment);
    track('lab_opened', { lab: equipment });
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
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [capNotice, setCapNotice] = useState<string | null>(null);
  /** The card that says he has run out: for everyone, or for this student. */
  const [outOf, setOutOf] = useState<{ whose: 'everyone' | 'you'; backAt: number } | null>(null);
  const rest = useSyncExternalStore(subscribeAiRest, getAiRest, getServerAiRest);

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
  const askableRef = useRef(askable);
  /** The story waiting behind this talk, if one is, and how to go back to it. */
  const storyRef = useRef<(() => void) | null>(null);
  /** He has asked "Shall we go back to the story?", so a bare yes or no answers that. */
  const [offered, setOffered] = useState(false);
  const offeredRef = useRef(false);
  /** Goes up whenever he is cut off, so his own recorded line never opens the microphone late. */
  const ownLineRef = useRef(0);
  /** Voice failed for this answer: subtitles run on their own clock. */
  const voiceLostRef = useRef(false);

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
    askableRef.current = askable;
    storyRef.current = pausedDirectorInfo && onResumeDirector ? onResumeDirector : null;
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
    ownLineRef.current += 1;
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
      offeredRef.current = false;
      setOffered(false);
      if (notice) setCapNotice(notice);
    },
    [interruptAll],
  );

  /** No more answers today: say so once, clearly, instead of taking another question. */
  const sayOut = useCallback(
    (whose: 'everyone' | 'you', backAt: number) => {
      endTalk();
      setKeyboardOpen(false);
      setHistoryOpen(false);
      setOutOf({ whose, backAt });
    },
    [endTalk],
  );

  /** The talk is over and the story picks up where it stopped. False when no story is waiting. */
  const backToStory = useCallback((): boolean => {
    const resume = storyRef.current;
    if (!resume) return false;
    endTalk();
    resume();
    return true;
  }, [endTalk]);

  /** One of his own recorded lines, then the microphone again. */
  const sayThenListen = useCallback((url: string) => {
    const mine = ++ownLineRef.current;
    let done = false;
    const listen = () => {
      if (done) return;
      done = true;
      if (ownLineRef.current !== mine || !isTalking()) return;
      setSpeaking(false);
      startListeningRef.current();
    };
    setSpeaking(true);
    gibbsVoice.playStaticUrl(url, { segmentId: `own_${mine}`, onEnd: listen, onAudioUnavailable: listen });
  }, []);

  /** They want more from him before going back. */
  const askWhatElse = useCallback(() => {
    interruptAll();
    offeredRef.current = false;
    setOffered(false);
    if (isTalking()) sayThenListen(STORY_MORE.url);
  }, [interruptAll, sayThenListen]);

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
      story: storyRef.current ? (offeredRef.current ? ('offered' as const) : ('paused' as const)) : undefined,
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
      // Written or tapped: "I'm fine, carry on" is an answer, not a question.
      const wish = !asked && storyRef.current ? storyWish(userText, offeredRef.current) : null;
      if (wish === 'back') {
        backToStory();
        return;
      }
      offeredRef.current = false;
      setOffered(false);

      const snap = getQuotaSnapshot();
      gibbsVoice.warmUp();
      const nothing = getAiRest().answersAt;
      if (nothing > 0) {
        sayOut('everyone', nothing);
        return;
      }
      if (snap.tutorRemaining <= 0) {
        sayOut('you', snap.resetAt);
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
      track('ask_gibbs', { lab: equipment, spoken: isVoice });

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

      // They asked to see something they named: light it now, without waiting for his answer.
      const askableNow = askableRef.current?.() ?? [];
      const asking = partsAskedFor(userText, askableNow);
      const pointed = asking.length > 0 ? pointAt(asking, askableNow) : null;
      if (pointed) onExecuteActionRef.current(pointed as unknown as TAction);

      let replyBuffer = '';
      let clipCounter = 0;
      let clipsLeft = 0;
      let streamDone = false;
      const didThis: TAction[] = pointed ? [pointed as unknown as TAction] : [];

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
        // His words stay up while they read them.
        if (silent && leftMs > 0) setSpeaking(true);
        listenAgainTimerRef.current = setTimeout(() => {
          setSpeaking(false);
          const left = getQuotaSnapshot();
          if (left.tutorRemaining <= 0) sayOut('you', left.resetAt);
          else if (left.voiceRemaining <= 0) endTalk(NO_VOICE_LEFT);
          else if (storyRef.current) {
            offeredRef.current = true;
            setOffered(true);
            sayThenListen(STORY_OFFER.url);
          } else startListeningRef.current();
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
            const waitSec = Number(res.headers.get('Retry-After'));
            sayOut('you', exhaustTutorQuota(waitSec > 0 ? Date.now() + waitSec * 1000 : undefined).resetAt);
            return;
          }
          returnTutorTurn(isVoice);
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
              // Both parts stay lit: his own pointing at one of them would put the other out.
              if (!(asking.length > 1 && isPointing(ev.action))) onExecuteActionRef.current(ev.action);
              didThis.push(ev.action);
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
              if (!replyBuffer) returnTutorTurn(isVoice);
              if (ev.code === 'DAY_LIMIT' && !replyBuffer) {
                const backAt = ev.backAt ?? 0;
                restAi({ answersAt: backAt });
                sayOut('everyone', backAt);
                return;
              }
              setTurns((prev) => prev.map((t) => (t.id === turnId ? { ...t, error: ev.message } : t)));
            }
          }
        }

        if (!ctrl.signal.aborted && !turnFailed && replyBuffer.trim()) {
          recordQuestion(userText);
          writeNote({ id: turnId, machine: equipment, question: userText, answer: replyBuffer.trim(), shown: onlyLooks(didThis) });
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
    [backToStory, buildAsk, endTalk, equipment, interruptAll, sayOut, sayThenListen, statusText],
  );

  /** One turn of the student's: opens the microphone, and sends when they stop speaking. */
  const startListening = useCallback(() => {
    gibbsVoice.warmUp('/api/talk');
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      endTalk('You are offline. The lab still works; reconnect to talk to Gibbs.');
      return;
    }
    const snap = getQuotaSnapshot();
    const resting = getAiRest();
    if (resting.answersAt > 0) {
      sayOut('everyone', resting.answersAt);
      return;
    }
    if (snap.tutorRemaining <= 0) {
      sayOut('you', snap.resetAt);
      return;
    }
    const writeInstead = (notice: string) => {
      endTalk();
      setMicNotice(notice);
      setKeyboardOpen(true);
    };
    if (snap.voiceRemaining <= 0) {
      writeInstead(NO_VOICE_LEFT);
      return;
    }
    if (resting.hearingAt > 0) {
      writeInstead(LIMIT_WORDS.hearDay);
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
      // A stalled connection never answers: let go of it rather than wait for ever.
      const giveUp = setTimeout(() => asked.ctrl.abort(), HEARD_BY_MS);
      try {
        const res = await asked.res;
        clearTimeout(giveUp);
        if (!mine()) return;
        const words = decodeURIComponent(res.headers.get('X-Gibbs-Heard') ?? '');
        const wish = res.headers.get('X-Gibbs-Story');
        if (wish) {
          askedRef.current = null;
          setTranscribing(false);
          if (wish !== 'back' || !backToStory()) askWhatElse();
          return;
        }
        if (words) {
          askedRef.current = null;
          void sendTurn(words, asked);
          return;
        }
        if (res.status === 429) {
          whole = null;
          // He cannot hear any more for now: the story they were watching needs no hearing.
          if (backToStory()) return;
        }
        const why = (await res.json().catch(() => null)) as { error?: string; code?: string; backAt?: number } | null;
        if (why?.code === 'VOICE_DAY') {
          restAi({ hearingAt: why.backAt ?? 0 });
          writeInstead(LIMIT_WORDS.hearDay);
          return;
        }
        notice = why?.error ?? 'I could not hear that. Try once more.';
      } catch {
        // Fall through: try the whole recording, or say so. Not again after a stall: that would double the wait.
        if (asked.ctrl.signal.aborted) whole = null;
      } finally {
        clearTimeout(giveUp);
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
            // Nothing more to ask: the story they stopped carries on by itself.
            if (backToStory()) return;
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
  }, [askWhatElse, backToStory, cleanupRecordingHandles, endTalk, interruptAll, micSupported, sendRecording, sendTurn, stopListening]);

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

  const panelOpen = keyboardOpen || historyOpen || Boolean(captionOpen && activeTurn);
  useEffect(() => {
    setGibbsPanelOpen(panelOpen);
    return () => setGibbsPanelOpen(false);
  }, [panelOpen]);

  const getLevel = useCallback(() => (recorderRef.current ? micLevelRef.current : gibbsVoice.amplitude()), []);

  /** Says finished words in his own voice. No AI and no question used up. */
  const sayWords = useCallback((question: string, answer: string, byHeart = false) => {
    interruptAll();
    setHistoryOpen(false);
    setKeyboardOpen(false);
    const id = `said_${Date.now()}`;
    setTurns((prev) => [...prev, { id, userText: question, assistantText: answer, actions: [], byHeart }]);
    setExpandedFullText(false);
    setLiveCueIdx(0);
    setCaptionOpen(true);
    silentStartMsRef.current = performance.now();
    clipSpanRef.current = { [`${id}:c1`]: { startSec: 0, lengthSec: cueSeconds(answer) } };
    voiceLostRef.current = mutedRef.current;
    if (mutedRef.current) return;
    setSpeaking(true);
    setHasLiveAudio(true);
    gibbsVoice.enqueueLiveText(answer, `${id}:c1`, {
      onAudioUnavailable: () => {
        voiceLostRef.current = true;
        silentStartMsRef.current = performance.now();
        setHasLiveAudio(false);
        setSpeaking(false);
      },
      onEnd: () => setSpeaking(false),
    });
  }, [interruptAll]);

  /** Plays a note back: he points at the same things and says the same words. */
  const showAgain = (note: NotebookNote) => {
    note.shown.forEach((a) => onExecuteAction(a as unknown as TAction));
    sayWords(note.question, note.answer);
  };

  // The student moved on to another part: an answer still under way is left alone.
  const byHeart = Boolean(activeTurn?.byHeart);
  useEffect(
    () =>
      registerPanelCloser(() => {
        if (thinking || (speaking && !byHeart)) return;
        if (byHeart) interruptAll();
        setCaptionOpen(false);
        setHistoryOpen(false);
      }),
    [byHeart, interruptAll, speaking, thinking],
  );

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
      const { text, answer } = pendingPrompt;
      queueMicrotask(() => (answer ? sayWords(text, answer, true) : void sendTurn(text)));
    }
  }, [pendingPrompt, sayWords, sendTurn]);

  useEffect(() => {
    return () => {
      endTalk();
    };
  }, [endTalk]);

  const quickChips = useMemo(() => {
    if (quickChipsByMode) return quickChipsByMode[context.mode] ?? quickChipsByMode.lab;
    if (context.mode === 'guide') {
      return ['Raise reflux to 3.6 live', 'Switch to Temp °C', 'Quiz me on this episode'];
    }
    if (context.mode === 'autopsy') {
      return ['Give me a clue from telemetry', 'Focus 3D on key suspect', 'Compare to baseline'];
    }
    if (context.mode === 'quiz') {
      return ['Give me a hint without spoiling', 'Ask me a bonus question'];
    }
    return ['Show me the inlet valve', 'Flood the column and explain what breaks', 'Raise reflux to 3.8'];
  }, [context.mode, quickChipsByMode]);

  // Two at most, and not one they have already asked here.
  const asked = new Set(notes.filter((n) => n.machine === equipment).map((n) => n.question.toLowerCase()));
  const suggestions = quickChips.filter((c) => !asked.has(c.toLowerCase())).slice(0, 2);

  const allOut = rest.answersAt > 0 || quota.tutorRemaining <= 0;
  const showWhyOut = () => (rest.answersAt > 0 ? sayOut('everyone', rest.answersAt) : sayOut('you', quota.resetAt));
  const writeOnly = !allOut && (quota.voiceRemaining <= 0 || rest.hearingAt > 0);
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
        offer={offered ? STORY_OFFER.text : null}
        onBackToStory={pausedDirectorInfo && onResumeDirector ? backToStory : undefined}
        onLeave={() => {
          if (!backToStory()) endTalk();
        }}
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
            aria-label="Dismiss"
            className="focus-ring rounded-full p-0.5"
            style={{ color: C.textMuted }}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}

      {historyOpen && notes.length > 0 && (
        <GibbsNotebook
          notes={notes}
          here={equipment}
          onShowAgain={showAgain}
          onForget={() => {
            clearNotebook();
            forgetLearner();
            setTurns([]);
            setCaptionOpen(false);
            setHistoryOpen(false);
          }}
          onClose={() => setHistoryOpen(false)}
        />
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

      {outOf && <GibbsRestCard whose={outOf.whose} backAt={outOf.backAt} onClose={() => setOutOf(null)} />}

      {capNotice && (
        <div
          className="glass-strong pointer-events-auto flex max-w-full items-center gap-2 rounded-2xl px-3.5 py-1.5 text-[13px] font-medium leading-snug shadow-sm"
          role="status"
          style={{ color: C.textPrimary }}
        >
          <span>{capNotice}</span>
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

      {keyboardOpen ? (
        <WriteLine
          about={UNIT_NAME[equipment]}
          suggestions={captionOpen ? [] : suggestions}
          notice={micNotice}
          busy={thinking || quota.tutorRemaining <= 0}
          muted={muted}
          onToggleMuted={toggleMuted}
          onSend={(text) => void sendTurn(text)}
          onClose={() => {
            setKeyboardOpen(false);
            setMicNotice(null);
          }}
        />
      ) : (
      <div
        className="glass-strong pointer-events-auto flex items-center gap-0.5 rounded-full p-1 shadow-sm"
        role="region"
        aria-label="Gibbs"
        data-tour="gibbs"
      >
        <button
          type="button"
          // Never a dead button: when he is out, it says why and when he is back.
          onClick={allOut ? showWhyOut : beginTalk}
          className="focus-ring inline-flex h-10 items-center gap-2.5 rounded-full px-4 text-[14px] font-semibold transition-colors disabled:opacity-50"
          style={{ backgroundColor: C.ctaBg, color: C.ctaText }}
        >
          <svg width="22" height="10" viewBox="0 0 22 10" fill="none" aria-hidden="true">
            <path d="M1 5c2.5 0 2.5-3 5-3s2.5 6 5 6 2.5-6 5-6 2.5 3 5 3" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" />
          </svg>
          {allOut ? `Gibbs is back ${backWords(rest.answersAt || quota.resetAt)}` : writeOnly ? 'Write to Gibbs' : captionOpen && byHeart ? 'Ask him more' : 'Talk to Gibbs'}
          {!allOut && !writeOnly && quota.voiceRemaining <= 3 && (
            <span className="text-[12px] font-medium tabular-nums opacity-75">{quota.voiceRemaining} left</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (allOut) {
              showWhyOut();
              return;
            }
            onBargeInRef.current?.();
            gibbsVoice.warmUp();
            setHistoryOpen(false);
            setOutOf(null);
            setKeyboardOpen(true);
          }}
          aria-label="Write to Gibbs"
          title="Write instead"
          className="focus-ring hover-band flex h-10 w-10 items-center justify-center rounded-full"
          style={{ color: C.textSecondary }}
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </button>

        {notes.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setHistoryOpen((v) => !v);
              setCaptionOpen(false);
            }}
            aria-pressed={historyOpen}
            aria-label="You and Gibbs, what you asked before"
            title="You and Gibbs"
            className="focus-ring hover-band flex h-10 w-10 items-center justify-center rounded-full"
            style={{ color: historyOpen ? C.accentPrimary : C.textSecondary }}
          >
            <NotebookText className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      )}
    </div>
  );
}
