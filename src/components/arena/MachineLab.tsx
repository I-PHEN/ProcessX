'use client';

/**
 * One lab screen for every machine. A machine brings a `MachineLabSpec` (its physics, 3D model, story
 * and words) and gets the whole lab: controls, camera, story, Gibbs, probe, sound, missions, fault
 * cases, quiz and inspector. Fix something here and it is fixed in every lab that uses it.
 *
 * Still on their own screens: the reactor and column (they run in real time) and the heat exchanger.
 */
import { askableParts } from '@/lib/gibbs/showParts';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { EquipmentArenaShell } from '@/components/arena/EquipmentArenaShell';
import { LabOverviewLayer } from '@/components/arena/LabOverviewLayer';
import { MissionPanel } from '@/components/arena/MissionPanel';
import { FixBar, FixPanel, FixPartCard, FixRepair } from '@/components/arena/FixPanel';
import { PartCard } from '@/components/arena/PartCard';
import { ProveCard } from '@/components/arena/ProveCard';
import { PartInspector, type InspectedPart } from '@/components/arena/PartInspector';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import { GibbsVoiceBar, type GibbsVoiceBarProps, type PendingGibbsPrompt } from '@/components/lab/GibbsVoiceBar';
import { LabGuideCard } from '@/components/lab/LabGuideQuizCards';
import type { ModelStageProps } from '@/components/three/ModelStage';
import { PersistentStageViewport, usePersistentStageReady } from '@/components/three/PersistentStageProvider';
import { StageLoader } from '@/components/three/StageLoader';
import { ARENA_MODES } from '@/lib/arena/modes';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import type { LabGuideCatalog } from '@/lib/arena/labGuide';
import type { LabOverview } from '@/lib/arena/labOverview';
import type { PartNotes } from '@/lib/arena/partNotes';
import type { ArenaColorOption, ArenaMode, ArenaTeardownConfig } from '@/lib/arena/types';
import { useLabGuideQuiz } from '@/lib/arena/useLabGuideQuiz';
import { useLabOverview, walkthroughStepOf } from '@/lib/arena/useLabOverview';
import { usePartSpotlight } from '@/lib/arena/usePartSpotlight';
import { usePhysicsAudio } from '@/lib/audio/usePhysicsAudio';
import { C } from '@/lib/design/tokens';
import { trackOnce } from '@/lib/analytics/track';
import { useModeMachine } from '@/lib/arena/modeMachine';
import type { FixSet } from '@/lib/fix/types';
import { useFix } from '@/lib/fix/useFix';
import type { MissionDef } from '@/lib/missions/types';
import type { ProveSet } from '@/lib/prove/types';
import { useProve } from '@/lib/prove/useProve';
import { useMissions } from '@/lib/missions/useMissions';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import { glideShare } from '@/lib/three/framePace';
import type { SpatialTarget } from '@/lib/three/spatialRegistry';
import {
  DEFAULT_OVERLAYS_3D,
  type CameraPreset,
  type ColorMode3D,
  type ModelEntry,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import type { ProbeSample, ProbeSampler } from '@/lib/three/probe';
import { useSpatialProbe } from '@/lib/three/useSpatialProbe';

/** A fault case: the machine is already broken and the student finds out why. */
/** Everything a machine's own workbench (its sliders and charts) may need. */
export interface WorkbenchControls<I, R, T extends string> {
  open: boolean;
  onClose: () => void;
  mode: ArenaMode;
  tab: T;
  onTabChange: (tab: T) => void;
  input: I;
  onInputChange: (next: I) => void;
  /** Controls Gibbs or a story has just moved. */
  highlighted: Set<keyof I>;
  onResetToBaseline: () => void;
  result: R;
  baselineInput: I | null;
  baselineResult: R | null;
  onPinBaseline: () => void;
  onClearBaseline: () => void;
  focusedProvenanceId: string | null;
  onOpenProvenance: (id: string) => void;
  onAskGibbs: (prompt: string) => void;
  modeSlot: ReactNode;
}

export interface MachineLabSpec<I extends object, R extends { warnings: readonly unknown[] }, T extends string, K extends string> {
  /** Route name; also what Gibbs is told he is looking at. */
  equipment: NonNullable<GibbsVoiceBarProps['equipment']>;
  tag: string;
  title: string;
  loading: string;
  baseline: I;
  solve: (input: I) => R;

  overview: LabOverview<I, R, K>;
  narration: GuideAudioManifest;
  /** Chapters and quiz; leave either empty and its mode does not appear. */
  catalog: LabGuideCatalog<I, R, T>;
  /** Fault cases, and what an hour of lost production is worth. */
  fix: FixSet<I, R>;
  missions?: Array<MissionDef<I, R>>;

  model: ModelEntry;
  stage: (result: R) => Partial<ModelStageProps>;
  frameAspect: number;
  views: CameraPreset[];
  /** A view that takes the machine apart, and how far. */
  takesApart?: { view: string; explode: number };
  targets: (explode: number, result: R) => SpatialTarget[];
  colors: ArenaColorOption[];
  teardown: ArenaTeardownConfig;
  startOverlays?: Partial<StageOverlays3D>;

  part: (partId: string | null, result: R) => InspectedPart | null;
  noPart: { title: string; hint: ReactNode };
  /** What tapping a part lets them do to it, in Explore. */
  partActions?: (partId: string, input: I) => PartAction<I>[];
  /** Each part in plain words with one live reading, for the card over the parts bar and for Gibbs. */
  notes: PartNotes<R>;
  /** Five calls and a job, for Prove. */
  prove: ProveSet<I, R>;
  probe?: { sample: ProbeSampler<R>; hint: string };
  sound: (result: R) => Parameters<typeof usePhysicsAudio>[0];
  /** The header's live readings, and whether all is well. */
  strip: (result: R) => { readings: ReactNode; label: string; tone: 'ok' | 'warning' | 'critical' };
  legend?: (result: R, overlays: StageOverlays3D, colorMode: ColorMode3D) => ReactNode;
  tabs: readonly T[];
  Workbench: ComponentType<WorkbenchControls<I, R, T>>;

  sources: Array<{ id: string; label: string }>;
  chips: Record<ArenaMode, string[]>;
}

/** One thing to do to a part: a valve to shut, a pump to start. */
export interface PartAction<I> {
  label: string;
  patch: Partial<I>;
  /** It is like that already. */
  on: boolean;
}

/** Lets TypeScript work out a machine's types from its own physics. */
export function defineMachineLab<I extends object, R extends { warnings: readonly unknown[] }, T extends string, K extends string>(
  spec: MachineLabSpec<I, R, T, K>,
) {
  return spec;
}

/** What Gibbs may ask this page to do. The pump and flash drum use their own names for the same two. */
interface GibbsAction<I> {
  kind: string;
  narration: string;
  nextInput?: I;
  prevInput?: I;
  pinBaselineFirst?: boolean;
  mode?: ArenaMode;
  workbenchTab?: string;
  drawerOpen?: boolean;
  inspectorOpen?: boolean;
  viewingBaseline?: boolean;
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  cameraPreset?: string;
  selectPartId?: string | null;
  explode?: number;
  ghost?: boolean;
  isolate?: boolean;
  pidTags?: boolean;
  flowPath?: boolean;
  heatPath?: boolean;
  physicsAudioEnabled?: boolean;
  cinemaMode?: boolean;
}

const TONE = { ok: C.statusSuccess, warning: C.statusWarning, critical: C.statusError } as const;
const NO_MISSIONS: never[] = [];
const noProbe = (): ProbeSample => ({ title: '', readings: [] });

export function MachineLab<I extends object, R extends { warnings: readonly unknown[] }, T extends string, K extends string>({
  spec,
}: {
  spec: MachineLabSpec<I, R, T, K>;
}) {
  const { solve, baseline, catalog, Workbench } = spec;
  const searchParams = useSearchParams();
  const { isMobile, isConstrained } = useDeviceGraphicsProfile();

  const modes = useMemo(() => {
    const has: Record<ArenaMode, boolean> = {
      guide: catalog.chapters.length > 0,
      lab: true,
      autopsy: spec.fix.cases.length > 0,
      quiz: spec.prove.length > 0,
    };
    return ARENA_MODES.filter((m) => has[m.id]);
  }, [catalog, spec.fix, spec.prove]);
  const askedMode = searchParams.get('mode');
  const [mode, setMode] = useState<ArenaMode>(() => modes.find((m) => m.id === askedMode)?.id ?? 'lab');
  const [drawerOverride, setDrawerOverride] = useState<boolean | null>(null);
  const [workbenchTab, setWorkbenchTab] = useState<T>(spec.tabs[0]);
  const [lowPowerOverride, setLowPowerOverride] = useState<boolean | null>(null);
  const drawerOpen = drawerOverride ?? !isMobile;
  const lowPower = lowPowerOverride ?? isConstrained;

  const [input, setInput] = useState<I>(baseline);
  const [baselineInput, setBaselineInput] = useState<I | null>(null);
  const [viewingBaseline, setViewingBaseline] = useState(false);

  const [shellMode, setShellMode] = useState<ShellMode>('cutaway');
  const [colorMode, setColorMode] = useState<ColorMode3D>('realistic');
  const [overlays, setOverlays] = useState<StageOverlays3D>(() => ({ ...DEFAULT_OVERLAYS_3D, ...spec.startOverlays }));
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [activePresetId, setActivePresetId] = useState('overview');
  const [useTargetCamera, setUseTargetCamera] = useState(false);
  const [focusNonce, setFocusNonce] = useState(0);


  const [focusedProvenanceId, setFocusedProvenanceId] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<PendingGibbsPrompt | null>(null);
  const [highlighted, setHighlighted] = useState<Set<keyof I>>(() => new Set());
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);

  const inputRef = useRef(input);
  const isMobileRef = useRef(isMobile);
  const activePresetRef = useRef(activePresetId);
  const animRafRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    inputRef.current = input;
    isMobileRef.current = isMobile;
    activePresetRef.current = activePresetId;
  });
  const stopAnimating = useCallback(() => {
    if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
    animRafRef.current = null;
  }, []);
  useEffect(
    () => () => {
      stopAnimating();
      if (highlightTimerRef.current !== null) clearTimeout(highlightTimerRef.current);
    },
    [stopAnimating],
  );

  const persistentReady = usePersistentStageReady();
  const [stageReadyLocal, setStageReadyLocal] = useState(() => persistentReady);
  const stageReady = stageReadyLocal || persistentReady;

  // The 3D follows every slider tick; the workbench charts may lag a frame behind.
  const activeInput = viewingBaseline && baselineInput ? baselineInput : input;
  const liveResult = useMemo(() => solve(activeInput), [activeInput, solve]);
  const panelResult = useDeferredValue(liveResult);
  const baselineResult = useMemo(() => (baselineInput ? solve(baselineInput) : null), [baselineInput, solve]);
  const soundParams = useMemo(() => spec.sound(liveResult), [liveResult, spec]);
  const physicsAudio = usePhysicsAudio(soundParams);
  const { setEnabled: setAudioEnabled } = physicsAudio;
  const probe = useSpatialProbe<R>(liveResult, spec.probe?.sample ?? noProbe);
  const { clear: clearProbe } = probe;

  const stageState = useMemo(() => spec.stage(liveResult), [liveResult, spec]);
  const part = useMemo(() => spec.part(selectedPartId, liveResult), [liveResult, selectedPartId, spec]);
  const spatialTargets = useMemo(() => spec.targets(overlays.explode, liveResult), [liveResult, overlays.explode, spec]);

  /** Numbers glide to their new value; switches go over half way, all together. */
  const animateInputsTo = useCallback(
    (target: I) => {
      stopAnimating();
      const start = inputRef.current;
      const keys = Object.keys(target) as Array<keyof I>;
      const changed = keys.filter((k) =>
        typeof target[k] === 'number' ? Math.abs((target[k] as number) - (start[k] as number)) > 1e-7 : target[k] !== start[k],
      );
      setHighlighted(new Set(changed));
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => setHighlighted(new Set()), 2200);
      const t0 = performance.now();
      const step = (now: number) => {
        const u = glideShare(now, t0, 640);
        if (u >= 1) {
          animRafRef.current = null;
          setInput(target);
          return;
        }
        const ease = 1 - (1 - u) ** 3;
        const next = { ...(u >= 0.5 ? target : start) };
        for (const k of changed) {
          if (typeof target[k] !== 'number') continue;
          const from = start[k] as number;
          next[k] = (from + ((target[k] as number) - from) * ease) as I[keyof I];
        }
        setInput(next);
        animRafRef.current = requestAnimationFrame(step);
      };
      animRafRef.current = requestAnimationFrame(step);
    },
    [stopAnimating],
  );

  const bumpFocus = useCallback(() => setFocusNonce((n) => n + 1), []);
  const showView = useCallback((presetId: string) => {
    setUseTargetCamera(false);
    setActivePresetId(presetId);
    setFocusNonce((n) => n + 1);
    setSelectedPartId(null);
    setInspectorOpen(false);
  }, []);

  const overview = useLabOverview(spec.overview, {
    inputRef,
    mayOffer: mode !== 'autopsy',
    stageReady,
    applyInput: (next) => {
      setViewingBaseline(false);
      animateInputsTo(next);
    },
    setShellMode,
    setColorMode,
    setOverlays,
    showView,
    closeWorkbench: () => setDrawerOverride(false),
    bumpFocus,
    enterLab: () => setMode('lab'),
  });
  // The callbacks are stable; the object is not, so memos depend on these and never on `overview`.
  const { clearShown, handleGibbsAction: handleOverviewAction, labelsFor, lookAtPartId } = overview;
  const cameraPartId = lookAtPartId ?? selectedPartId;
  const focusTarget = useMemo(() => spatialTargets.find((t) => t.id === cameraPartId) ?? null, [cameraPartId, spatialTargets]);
  const stageLabels = useMemo(() => labelsFor(liveResult, spatialTargets), [labelsFor, liveResult, spatialTargets]);

  const selectPart = useCallback(
    (partId: string | null) => {
      clearShown();
      setSelectedPartId(partId);
      setInspectorOpen(Boolean(partId));
      if (partId) {
        setCinemaMode(false);
        setUseTargetCamera(true);
        setFocusNonce((n) => n + 1);
      } else {
        setOverlays((p) => (p.ghost || p.isolate ? { ...p, ghost: false, isolate: false } : p));
      }
    },
    [clearShown],
  );
  const { takesApart } = spec;
  const selectView = useCallback(
    (presetId: string) => {
      clearShown();
      const wasApart = takesApart && activePresetRef.current === takesApart.view;
      showView(presetId);
      const explode = presetId === takesApart?.view ? takesApart.explode : wasApart ? 0 : null;
      setOverlays((p) => ({ ...p, ghost: false, isolate: false, pidTags: false, explode: explode ?? p.explode }));
    },
    [clearShown, showView, takesApart],
  );

  const { tabs } = spec;
  const isTab = useCallback((t: string): t is T => (tabs as readonly string[]).includes(t), [tabs]);
  const guide = useLabGuideQuiz(
    catalog,
    solve,
    {
      baseline,
      inputRef,
      isMobileRef,
      muted: voiceMuted,
      animateInputsTo,
      isWorkbenchTab: isTab,
      setWorkbenchTab,
      setShellMode,
      setColorMode,
      setOverlays,
      setMode,
      setDrawerOverride,
      setInspectorOpen,
      setViewingBaseline,
      selectPart,
      setSelectedPartId,
      setUseTargetCamera,
      setActivePresetId,
      bumpFocus,
    },
    { ...overview, manifest: spec.narration },
  );
  const { director, onEnterMode } = guide;
  const storyPaused = director.pausedByBargeIn;

  const setCinema = useCallback((on: boolean) => {
    setCinemaMode(on);
    setDrawerOverride(on ? false : !isMobileRef.current);
    if (on) setInspectorOpen(false);
  }, []);
  const askGibbs = useCallback((prompt: string) => setPendingPrompt({ nonce: Date.now(), text: prompt }), []);
  /** Gibbs says words that are already checked: no AI, none of the day's allowance. */
  const sayByHeart = useCallback((question: string, words: string) => setPendingPrompt({ nonce: Date.now(), text: question, answer: words }), []);
  const spot = usePartSpotlight({
    lab: spec.overview.slug,
    parts: spec.notes,
    result: liveResult,
    views: spec.views,
    targets: spatialTargets,
    mode,
    quiet: overview.phase !== 'idle' || director.status !== 'idle' || cinemaMode,
    closeWelcome: overview.phase === 'invite' ? overview.skipInvite : null,
    activeViewId: activePresetId,
    selectedPartId,
    pointedPartId: lookAtPartId,
    inspectorOpen,
    shellMode,
    selectPart,
    selectView,
    setSelectedPartId,
    setInspectorOpen,
    setShellMode,
    setOverlays,
    say: sayByHeart,
  });
  const { bringBack } = spot;
  /** The student moved a control, in the workbench or on a part's card. */
  const changeByHand = (next: I) => {
    trackOnce('control_moved', { lab: spec.overview.slug });
    stopAnimating();
    setViewingBaseline(false);
    setInput(next);
  };
  const changeMode = useCallback(
    (next: ArenaMode) => {
      const target = modes.some((m) => m.id === next) ? next : 'lab';
      setCinemaMode(false);
      setMode(target);
      setDrawerOverride(true);
      setViewingBaseline(false);
      setWorkbenchTab(tabs[0]);
      onEnterMode();
      bringBack();
    },
    [bringBack, modes, onEnterMode, tabs],
  );
  const prove = useProve({
    lab: spec.overview.slug,
    items: spec.prove,
    mode,
    stageReady,
    storyOn: overview.holdsScreen,
    baseline,
    input,
    result: liveResult,
    solve,
    applyInput: (next) => {
      setViewingBaseline(false);
      animateInputsTo(next);
    },
    showView: (viewId) => {
      spot.bringBack();
      showView(viewId);
    },
    setWorkbenchOpen: setDrawerOverride,
  });
  const showWhole = useCallback(() => {
    bringBack();
    setColorMode('realistic');
    setBaselineInput(null);
    setViewingBaseline(false);
    clearProbe();
  }, [bringBack, clearProbe]);
  const partIds = useMemo(() => spec.targets(0, solve(baseline)).map((t) => t.id), [baseline, solve, spec]);
  // The case needs somewhere to leave its machine, and the rule needs to know a case is open.
  const keepRef = useRef<(mode: 'lab' | 'autopsy', input: I) => void>(() => {});
  const fix = useFix({
    lab: spec.overview.slug,
    set: spec.fix,
    notes: spec.notes,
    partIds,
    baseline,
    solve,
    mode,
    result: liveResult,
    applyInput: animateInputsTo,
    keepMachine: (next) => keepRef.current('autopsy', next),
    showWhole,
    setWorkbenchOpen: setDrawerOverride,
    say: sayByHeart,
  });
  const keepMachine = useModeMachine({ mode, busy: overview.holdsScreen || director.status !== 'idle', caseOpen: Boolean(fix.open), input, baseline, applyInput: animateInputsTo });
  useEffect(() => {
    keepRef.current = keepMachine;
  }, [keepMachine]);
  const openSource = useCallback((id: string) => {
    setCinemaMode(false);
    setFocusedProvenanceId(id);
    setWorkbenchTab('provenance' as T);
    setDrawerOverride(true);
  }, []);

  const onMissionStart = useCallback(() => setViewingBaseline(false), []);
  const missions = useMissions({
    missions: spec.missions ?? NO_MISSIONS,
    baseline,
    input,
    solve,
    applyInput: animateInputsTo,
    enabled: Boolean(spec.missions) && mode === 'lab' && !cinemaMode && !overview.holdsScreen,
    onStart: onMissionStart,
  });

  const { colors } = spec;
  const handleGibbsAction = useCallback(
    (act: GibbsAction<I>) => {
      // Point at a part, or play one stop of the story: the same in every lab.
      if (handleOverviewAction(act, director)) return;
      if (act.nextInput) {
        if (act.pinBaselineFirst && !baselineInput && act.prevInput) setBaselineInput(act.prevInput);
        setViewingBaseline(false);
        animateInputsTo(act.nextInput);
        return;
      }
      if (!act.kind.endsWith('_view')) return;
      if (act.mode) changeMode(act.mode);
      if (act.shellMode) setShellMode(act.shellMode);
      if (colors.some((o) => o.id === act.colorMode)) setColorMode(act.colorMode!);
      if (act.workbenchTab && isTab(act.workbenchTab) && !storyPaused) {
        setWorkbenchTab(act.workbenchTab);
        setDrawerOverride(true);
      }
      if (act.drawerOpen !== undefined && !storyPaused) {
        setDrawerOverride(act.drawerOpen);
        if (act.drawerOpen) setCinemaMode(false);
      }
      if (act.cinemaMode !== undefined && !storyPaused) setCinema(act.cinemaMode);
      if (act.viewingBaseline !== undefined && baselineInput) setViewingBaseline(act.viewingBaseline);
      if (act.physicsAudioEnabled !== undefined) setAudioEnabled(act.physicsAudioEnabled);
      setOverlays((p) => ({
        ...p,
        explode: act.explode === undefined ? p.explode : Math.max(0, Math.min(1, act.explode)),
        flowPath: act.flowPath ?? p.flowPath,
        heatPath: act.heatPath ?? p.heatPath,
        pidTags: act.pidTags ?? p.pidTags,
        isolate: act.isolate ?? (act.ghost ? false : p.isolate),
        ghost: act.ghost ?? (act.isolate ? false : p.ghost),
      }));
      // Over a paused story the part glows, but no inspector covers it.
      if (act.selectPartId) {
        clearShown();
        setSelectedPartId(act.selectPartId);
        setInspectorOpen((act.inspectorOpen ?? !isMobileRef.current) && !storyPaused);
        setUseTargetCamera(!act.cameraPreset);
        bumpFocus();
      } else if (act.selectPartId === null) {
        selectPart(null);
      } else if (act.inspectorOpen !== undefined) {
        setInspectorOpen(act.inspectorOpen && !storyPaused);
      }
      if (act.cameraPreset) {
        setUseTargetCamera(false);
        setActivePresetId(act.cameraPreset);
        bumpFocus();
      }
    },
    [animateInputsTo, baselineInput, bumpFocus, changeMode, clearShown, colors, director, handleOverviewAction, isTab, selectPart, setAudioEnabled, setCinema, storyPaused],
  );

  const gibbsContext = {
    mode,
    workbenchTab,
    drawerOpen,
    inspectorOpen,
    input,
    baselineInput,
    viewingBaseline,
    shellMode,
    colorMode,
    overlays: {
      flowPath: overlays.flowPath,
      heatPath: overlays.heatPath,
      isolate: overlays.isolate,
      ghost: Boolean(overlays.ghost),
      pidTags: Boolean(overlays.pidTags),
      explode: overlays.explode,
    },
    activePresetId,
    selectedPartId,
    probes: probe.gibbsProbes,
    prove: prove.forGibbs ?? fix.forGibbs,
    activeAutopsyId: fix.phase === 'looking' ? null : (fix.open?.id ?? null),
    revealedClueCount: 0,
    autopsyDiagnosed: !fix.mystery,
    autopsySolved: fix.phase === 'done',
    cinemaMode,
    physicsAudio: { enabled: physicsAudio.enabled, signature: physicsAudio.activeSignature, alertLevel: physicsAudio.alertLevel },
    walkthroughStep: walkthroughStepOf(director),
  };

  const toggleGhost = () => setOverlays((p) => ({ ...p, ghost: !p.ghost, isolate: p.ghost ? p.isolate : false }));
  const toggleIsolate = () => setOverlays((p) => ({ ...p, isolate: !p.isolate, ghost: p.isolate ? p.ghost : false }));
  const strip = spec.strip(liveResult);
  const StripIcon = strip.tone === 'ok' ? CheckCircle2 : AlertTriangle;

  return (
    <>
      <EquipmentArenaShell
        holdTour={overview.holdsScreen}
        ask={{ lab: spec.equipment, busy: director.status !== 'idle' || (Boolean(fix.open) && fix.phase !== 'done') }}
        storyPlaying={overview.playing}
        storyMode={overview.watching ? (storyPaused ? 'asking' : 'watching') : null}
        overviewSlot={
          <LabOverviewLayer
            overview={spec.overview}
            ctl={overview}
            director={director}
            drawerOpen={drawerOpen}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            canReplay={stageReady && mode === 'lab' && director.status === 'idle' && !cinemaMode && !spot.card}
          />
        }
        missions={
          spec.missions && mode === 'lab'
            ? {
                done: missions.doneCount,
                total: missions.total,
                open: missions.open,
                onToggle: missions.toggle,
                onStart: missions.show,
                panel: <MissionPanel ctl={missions} result={liveResult} onAskGibbs={askGibbs} />,
              }
            : undefined
        }
        probe={
          spec.probe && {
            active: probe.active,
            count: probe.count,
            onToggle: probe.toggle,
            onClear: probe.clear,
            pins: probe.pins,
            onRemove: (id) => probe.onProbeEvent({ kind: 'remove', id }),
            onAsk: () => askGibbs(probe.count >= 2 ? 'Why are my two probe readings different?' : 'What does my probe reading tell me about this spot?'),
            hint: spec.probe.hint,
          }
        }
        stageSlot={
          <div className="absolute inset-0">
            <PersistentStageViewport
              {...stageState}
              probeMode={probe.active && !fix.mystery}
              probePins={probe.pins}
              onProbeEvent={probe.onProbeEvent}
              model={spec.model}
              shellMode={shellMode}
              colorMode={colorMode}
              overlays={overlays}
              lowPower={lowPower}
              onReady={() => setStageReadyLocal(true)}
              cameraPresets={spec.views}
              activePresetId={activePresetId}
              focusNonce={focusNonce}
              selectedPartId={selectedPartId}
              storyFrame={overview.watching}
              highlightedPartId={overview.highlightedPartId}
              litPartIds={overview.litPartIds ?? (overview.highlightedPartId ? null : spot.litPartIds)}
              askPart={spot.askPart}
              dockCard={spot.card ? 'part' : prove.active ? 'prove' : null}
              stageLabels={stageLabels}
              focusTarget={focusTarget}
              useTargetCamera={useTargetCamera || Boolean(lookAtPartId)}
              spatialTargets={spatialTargets}
              onPartSelect={spot.pickPart}
              drawerOffsetPx={drawerOpen ? 372 : 0}
              inspectorOpen={inspectorOpen}
              frameContentAspect={spec.frameAspect}
              cinemaMode={cinemaMode}
            />
            {!stageReady && <StageLoader visible label={spec.loading} />}
          </div>
        }
        headerProps={{
          mode,
          modes,
          onModeChange: changeMode,
          equipmentTag: `${spec.tag} · ${spec.title}`,
          telemetrySlot: (
            <div className="glass pointer-events-auto hidden h-[40px] shrink-0 items-center gap-2 rounded-full px-2.5 font-mono text-[10.5px] lg:flex" style={{ color: C.textPrimary }}>
              {viewingBaseline && (
                <span className="rounded-full px-2 py-0.5 text-[9.5px] font-extrabold tracking-wider" style={{ backgroundColor: C.chipBg, color: C.chipText }}>
                  BASELINE
                </span>
              )}
              {strip.readings}
              <span className="flex items-center gap-1 font-bold" style={{ color: TONE[strip.tone] }}>
                <StripIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {strip.label}
              </span>
            </div>
          ),
          drawerOpen,
          onToggleDrawer: () => {
            if (!drawerOpen) setCinemaMode(false);
            setDrawerOverride(!drawerOpen);
          },
          cinemaMode,
          onToggleCinemaMode: () => setCinema(!cinemaMode),
          lowPower,
          onToggleLowPower: () => setLowPowerOverride(!lowPower),
          drawerBadgeText: liveResult.warnings.length > 0 ? String(liveResult.warnings.length) : null,
          drawerBadgeTone: liveResult.warnings.length > 0 ? 'warning' : 'chip',
          onOpenFeedback: () => setFeedbackOpen(true),
          physicsAudio,
        }}
        principleAidsProps={{
          shellMode,
          onShellModeChange: setShellMode,
          colorMode,
          onColorModeChange: setColorMode,
          colorModeOptions: spec.colors,
          teardownConfig: spec.teardown,
          overlays,
          onOverlaysChange: setOverlays,
          hasSelectedPart: Boolean(selectedPartId),
          hasBaseline: Boolean(baselineInput),
          viewingBaseline,
          onToggleViewingBaseline: () => setViewingBaseline((v) => !v),
          spatialTargets,
          selectedPartId,
          onSelectPart: spot.pickPart,
        }}
        mystery={fix.mystery}
        workbenchSlot={
          fix.active && fix.phase !== 'mending' ? (
            drawerOpen && <FixPanel fix={fix} onClose={() => setDrawerOverride(false)} />
          ) : (
          <Workbench
            open={drawerOpen}
            onClose={() => setDrawerOverride(false)}
            mode={mode}
            tab={workbenchTab}
            onTabChange={setWorkbenchTab}
            input={input}
            onInputChange={changeByHand}
            highlighted={highlighted}
            onResetToBaseline={() => {
              setViewingBaseline(false);
              animateInputsTo(baseline);
            }}
            result={panelResult}
            baselineInput={baselineInput}
            baselineResult={baselineResult}
            onPinBaseline={() => setBaselineInput(input)}
            onClearBaseline={() => {
              setBaselineInput(null);
              setViewingBaseline(false);
            }}
            focusedProvenanceId={focusedProvenanceId}
            onOpenProvenance={openSource}
            onAskGibbs={askGibbs}
            modeSlot={
              mode === 'guide' ? (
                <LabGuideCard
                  chapters={catalog.chapters}
                  chapterIndex={guide.chapterIndex}
                  onSelectChapter={guide.selectChapter}
                  directorStatus={director.status}
                  directorScriptId={director.script?.id ?? null}
                  directorBeatIndex={director.beatIndex}
                  onPlay={guide.playChapter}
                  onPause={() => director.pause(false)}
                  onResume={director.resume}
                />
              ) : fix.active ? (
                <FixRepair fix={fix} result={liveResult} />
              ) : null
            }
          />
          )
        }
        inspectorSlot={
          <PartInspector
            part={part}
            empty={spec.noPart}
            machine={spec.overview.name}
            open={inspectorOpen}
            onClose={spot.closeInspector}
            onFocusCamera={selectView}
            onOpenProvenance={openSource}
            ghostActive={Boolean(overlays.ghost)}
            isolateActive={overlays.isolate}
            onToggleGhost={toggleGhost}
            onToggleIsolate={toggleIsolate}
            onAskGibbs={askGibbs}
          />
        }
        inspectorOpen={inspectorOpen}
        onOpenInspector={() => {
          setCinemaMode(false);
          setInspectorOpen(true);
        }}
        captionSlot={overview.playing ? undefined : guide.captionSlot}
        phaseLegendSlot={spec.legend?.(liveResult, overlays, colorMode)}
        copilotSlot={
          <GibbsVoiceBar<typeof gibbsContext, GibbsAction<I>>
            equipment={spec.equipment}
            context={gibbsContext}
            pendingPrompt={pendingPrompt}
            askable={() => askableParts(spatialTargets, spec.notes, liveResult)}
            onExecuteAction={handleGibbsAction}
            onFocusPart={selectPart}
            onOpenProvenance={openSource}
            provenanceEntries={spec.sources}
            quickChipsByMode={spec.chips}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            {...guide.gibbsDirectorProps}
          />
        }
        handsOn={prove.onJob && drawerOpen}
        partCard={
          fix.mystery && spot.card ? (
            <FixPartCard fix={fix} part={spot.card} onClose={spot.bringBack} />
          ) : spot.card ? (
            <PartCard
              spot={spot}
              alone={overlays.isolate}
              actions={
                mode === 'lab' && selectedPartId && !lookAtPartId
                  ? spec.partActions?.(selectedPartId, input).map((a) => ({ label: a.label, on: a.on, act: () => changeByHand({ ...input, ...a.patch }) }))
                  : undefined
              }
            />
          ) : prove.active ? (
            <ProveCard prove={prove} result={liveResult} controlsOpen={drawerOpen} onHearWhy={sayByHeart} />
          ) : fix.active && !drawerOpen && !overview.holdsScreen ? (
            <FixBar fix={fix} />
          ) : null
        }
        cameraPresets={spec.views}
        activePresetId={spot.pressedViewId}
        onSelectPreset={spot.pickView}
      />
      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} equipmentTag={spec.tag} />
    </>
  );
}

/** The pill under a machine that says what its moving colours are. */
export function StageLegend({ items }: { items: ReadonlyArray<{ color: string; label: string } | false> }) {
  const shown = items.filter((i) => i !== false);
  if (shown.length === 0) return null;
  return (
    <div className="glass pointer-events-auto flex flex-wrap items-center justify-center gap-3 rounded-full px-3 py-1 text-[11px] font-medium" style={{ color: C.textPrimary }}>
      {shown.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full ring-1 ring-black/20" style={{ backgroundColor: i.color }} aria-hidden="true" />
          {i.label}
        </span>
      ))}
    </div>
  );
}
