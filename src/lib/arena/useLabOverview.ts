'use client';

/**
 * Runs a lab's "Start with Gibbs": offer, story, prediction, fault, reveal, restore. The lab lends
 * its own setters and director; this hook owns the order of events and what the stage shows. The
 * story never selects a part, so no inspector or callout opens over the 3D.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { track, trackOnce } from '@/lib/analytics/track';
import { gibbsVoice } from '@/lib/audio/gibbsVoice';
import { recordWin } from '@/lib/capture/firstWin';
import { justFinished } from '@/lib/feedback/moment';
import { isLabId } from '@/lib/feedback/rules';
import type { LabStageAction, WalkthroughStep } from '@/lib/gibbs/labStage';
import type { ColorMode3D, ShellMode, StageLabel3D, StageOverlays3D } from '@/lib/three/types';
import type { DirectorBeat } from './directorTypes';
import { faultInput, type LabOverview } from './labOverview';
import { buildStageLabels } from './stageLabels';
import type { DirectorEngineState } from './useDirectorEngine';
import { markWalkthroughOffered, walkthroughOffered } from './walkthroughSeen';

export type OverviewPhase = 'idle' | 'invite' | 'story' | 'predict' | 'watching' | 'reveal';

export interface LabOverviewHost<TInput> {
  inputRef: MutableRefObject<TInput>;
  /** False while a fault case is open: the offer would cover it. */
  mayOffer: boolean;
  stageReady: boolean;
  applyInput: (next: TInput) => void;
  setShellMode: (m: ShellMode) => void;
  setColorMode: (m: ColorMode3D) => void;
  setOverlays: Dispatch<SetStateAction<StageOverlays3D>>;
  /** Moves to a camera view and drops any selected part and its inspector. */
  showView: (presetId: string) => void;
  /** The story is watched on the machine itself, so the workbench stays shut. */
  closeWorkbench: () => void;
  /** Asks the camera to look again: Gibbs has just pointed at a part. */
  bumpFocus: () => void;
  /** The story is told in Lab mode, wherever the student was when they asked for it. */
  enterLab: () => void;
}

interface Shown {
  partId: string | null;
  labels: ReadonlyArray<{ at: string; readout: string }>;
  /** What a person calls the lit part, shown beside it while it is being named. */
  name?: string;
  /** Parts they asked to see together, each named in the picture. */
  named?: ReadonlyArray<{ partId: string; name: string }>;
  /** Gibbs pointed at it in answer to a question, so the camera goes to it. A story has its own views. */
  goTo?: boolean;
}
const NOTHING: Shown = { partId: null, labels: [] };

export function useLabOverview<TInput extends object, TResult, K extends string>(
  ov: LabOverview<TInput, TResult, K>,
  host: LabOverviewHost<TInput>,
) {
  type Engine = DirectorEngineState<TInput, TResult>;
  type Beat = DirectorBeat<TInput, TResult>;
  const [phase, setPhase] = useState<OverviewPhase>('idle');
  const [shown, setShown] = useState<Shown>(NOTHING);
  const phaseRef = useRef<OverviewPhase>('idle');
  const inputBeforeRef = useRef<TInput | null>(null);
  const hostRef = useRef(host);
  useEffect(() => {
    hostRef.current = host;
  });

  const go = useCallback((next: OverviewPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const beatIds = useMemo(() => new Set([...ov.story.beats, ...ov.followUp.beats].map((b) => b.audioKey)), [ov]);
  const ownsBeat = useCallback((beat: Pick<Beat, 'audioKey'>) => Boolean(beat.audioKey) && beatIds.has(beat.audioKey), [beatIds]);

  const applyBeat = useCallback(({ beat, resolvedInput }: { beat: Beat; resolvedInput: TInput }) => {
    const h = hostRef.current;
    const told = phaseRef.current === 'story' ? ov.story.beats.findIndex((b) => b.id === beat.id) : -1;
    if (told >= 0) trackOnce('story_step', { lab: ov.slug, step: told + 1, of: ov.story.beats.length });
    h.applyInput(resolvedInput);
    // The camera first: a view change resets overlays, and the step's own picture must win.
    h.showView(beat.cameraPreset ?? 'overview');
    if (beat.shellMode) h.setShellMode(beat.shellMode);
    if (beat.colorMode) h.setColorMode(beat.colorMode);
    h.setOverlays((prev) => ({
      ...prev,
      flowPath: beat.overlays?.flowPath ?? false,
      heatPath: beat.overlays?.heatPath ?? false,
      explode: beat.overlays?.explode ?? 0,
      ghost: beat.viewMode === 'ghost',
      isolate: beat.viewMode === 'isolate',
      pidTags: false,
    }));
    h.closeWorkbench();
    setShown({ partId: beat.targetPartId ?? null, labels: beat.labels ?? [] });
  }, []);

  const handleSpotlight = useCallback((beat: Beat, index: number) => {
    const s = beat.spotlights?.[index];
    if (s) setShown({ partId: s.part, labels: [], name: s.name });
  }, []);

  /** Ends the story and gives the student's own settings back. Safe to call at any time. */
  const end = useCallback(() => {
    const was = phaseRef.current;
    if (was === 'idle') return;
    // Past the prediction sheet's door the whole story has been heard, whether or not they play on.
    if ((was === 'predict' || was === 'watching' || was === 'reveal') && isLabId(ov.slug)) justFinished({ lab: ov.slug, after: 'story' });
    go('idle');
    setShown(NOTHING);
    const h = hostRef.current;
    if (inputBeforeRef.current) h.applyInput(inputBeforeRef.current);
    inputBeforeRef.current = null;
    h.showView('overview');
    h.setOverlays((prev) => ({ ...prev, explode: 0, ghost: false, isolate: false }));
  }, [go, ov.slug]);

  const start = useCallback(
    (director: Engine, stopId?: string) => {
      const idx = stopId ? ov.story.beats.findIndex((b) => b.id === stopId) : 0;
      markWalkthroughOffered(ov.slug);
      track('walkthrough_start', { plant: ov.slug });
      inputBeforeRef.current ??= { ...hostRef.current.inputRef.current };
      gibbsVoice.warmUp();
      hostRef.current.enterLab();
      go('story');
      director.playScript(ov.story, Math.max(0, idx));
    },
    [go, ov],
  );

  const run = useCallback(
    (director: Engine) => {
      go('watching');
      director.playScript(ov.followUp, 0);
    },
    [go, ov],
  );

  const skipInvite = useCallback(() => {
    markWalkthroughOffered(ov.slug);
    go('idle');
  }, [go, ov.slug]);

  const restore = useCallback(() => {
    hostRef.current.applyInput({ ...ov.baseline });
    hostRef.current.showView('overview');
    setShown(NOTHING);
  }, [ov.baseline]);

  const finish = useCallback(() => {
    if (recordWin('walkthrough').first) track('first_win', { source: 'walkthrough' });
    end();
  }, [end]);

  const handleComplete = useCallback(
    (script: { id: string }) => {
      if (script.id === ov.story.id && phaseRef.current === 'story') {
        track('walkthrough_complete', { plant: ov.slug });
        go('predict');
      } else if (script.id === ov.followUp.id && phaseRef.current === 'watching') {
        go('reveal');
      }
    },
    [go, ov],
  );

  /** The student closed the caption: the director is idle but the story still holds the lab. */
  const handleDirectorStatus = useCallback(
    (status: Engine['status']) => {
      if (status === 'idle' && (phaseRef.current === 'story' || phaseRef.current === 'watching')) end();
    },
    [end],
  );

  /** Gibbs's two shared stage actions. True when it was one of them. */
  const handleGibbsAction = useCallback(
    (action: { kind: string }, director: Engine): boolean => {
      const act = action as LabStageAction;
      if (act.kind === 'lab_stage') {
        const inStory = phaseRef.current !== 'idle';
        const several = (act.named?.length ?? 0) > 1;
        // Two parts are seen from where the whole machine is in view; one, from close by.
        if (several && !inStory) hostRef.current.showView('overview');
        setShown({ partId: act.partId, labels: act.labels, named: act.named, goTo: !inStory && !several });
        if (!inStory) hostRef.current.bumpFocus();
        hostRef.current.setOverlays((prev) => ({ ...prev, ghost: true, isolate: false }));
        return true;
      }
      if (act.kind === 'play_overview_stop') {
        start(director, act.stopId);
        return true;
      }
      return false;
    },
    [start],
  );

  // First visit: one offer, as soon as the page is awake. Its button waits for the stage.
  const { mayOffer, stageReady } = host;
  useEffect(() => {
    if (!mayOffer || phase !== 'idle' || walkthroughOffered(ov.slug)) return;
    const t = window.setTimeout(() => {
      if (phaseRef.current === 'idle') go('invite');
    }, 300);
    return () => window.clearTimeout(t);
  }, [go, mayOffer, ov.slug, phase]);

  const labelsFor = useCallback(
    (result: TResult, targets: ReadonlyArray<{ id: string; anchor: readonly [number, number, number] }>): StageLabel3D[] => {
      if (shown.named) {
        return shown.named.flatMap((n, i): StageLabel3D[] => {
          const t = targets.find((x) => x.id === n.partId);
          return t ? [{ id: `name|${n.partId}`, position: [...t.anchor], title: n.name, value: '', side: i % 2 === 0 ? 'left' : 'right' }] : [];
        });
      }
      const lit = shown.name ? targets.find((t) => t.id === shown.partId) : undefined;
      if (lit) return [{ id: `name|${lit.id}`, position: [...lit.anchor], title: shown.name!, value: '', side: 'right' }];
      return buildStageLabels(
        shown.labels as ReadonlyArray<{ at: string; readout: K }>,
        ov.readouts,
        result,
        (id) => targets.find((t) => t.id === id)?.anchor ?? null,
      ).map((label, i) => ({ ...label, side: i % 2 === 0 ? ('right' as const) : ('left' as const) }));
    },
    [ov.readouts, shown],
  );

  const outcome = useMemo(() => {
    if (phase !== 'reveal') return null;
    return ov.evaluateFailures(ov.solve(faultInput(ov)));
  }, [ov, phase]);

  return {
    phase,
    /** Being watched: everything but the 3D and the story player steps aside. */
    watching: phase === 'story' || phase === 'watching',
    /** The 3D is up: the story may start. */
    stageReady,
    /** From the first stop to the reveal. */
    playing: phase !== 'idle' && phase !== 'invite',
    /** The story is on, or its offer is coming once the 3D is up: the tour and mission list wait. */
    holdsScreen: phase !== 'idle' || (mayOffer && !walkthroughOffered(ov.slug)),
    outcome,
    highlightedPartId: shown.partId,
    /** Every part lit with it, when they asked to see several. */
    litPartIds: useMemo(() => shown.named?.map((n) => n.partId) ?? null, [shown.named]),
    /** The part the camera should be at, or null when the student's own view stands. */
    lookAtPartId: shown.goTo ? shown.partId : null,
    /** Clears a part Gibbs pointed at; call it when the student picks a part or a view. */
    clearShown: useCallback(() => setShown(NOTHING), []),
    labelsFor,
    ownsBeat,
    applyBeat,
    start,
    run,
    skipInvite,
    restore,
    finish,
    end,
    handleComplete,
    handleSpotlight,
    handleDirectorStatus,
    handleGibbsAction,
  };
}

/** What Gibbs is told when the student interrupts any guided story. */
export function walkthroughStepOf<TInput, TResult>(
  director: Pick<DirectorEngineState<TInput, TResult>, 'status' | 'script' | 'activeBeat' | 'beatIndex' | 'totalBeats' | 'cues'>,
): WalkthroughStep | undefined {
  if (director.status !== 'playing' && director.status !== 'paused') return undefined;
  if (!director.script || !director.activeBeat) return undefined;
  return {
    title: director.activeBeat.title.slice(0, 80),
    index: director.beatIndex + 1,
    total: director.totalBeats,
    narration: director.cues.map((c) => c.lines.join(' ')).join(' ').slice(0, 400),
  };
}
