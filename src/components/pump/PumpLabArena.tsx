'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Waves } from 'lucide-react';
import { LabOverviewLayer } from '@/components/arena/LabOverviewLayer';
import { EquipmentArenaShell } from '@/components/arena/EquipmentArenaShell';
import { MissionPanel } from '@/components/arena/MissionPanel';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import { GibbsVoiceBar, type PendingGibbsPrompt } from '@/components/lab/GibbsVoiceBar';
import { LabGuideCard, LabQuizCard } from '@/components/lab/LabGuideQuizCards';
import { PersistentStageViewport, usePersistentStageReady } from '@/components/three/PersistentStageProvider';
import { StageLoader } from '@/components/three/StageLoader';
import autopsyCatalogJson from '@/data/pump/autopsy-cases.json';
import { PUMP_GUIDE } from '@/data/pump/guide';
import provenanceCatalogJson from '@/data/pump/provenance.json';
import { PUMP_OVERVIEW } from '@/data/pump/overview';
import overviewAudioManifestJson from '@/data/pump/overview-audio-manifest.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { useLabOverview, walkthroughStepOf } from '@/lib/arena/useLabOverview';
import type { ArenaColorOption, ArenaMode, ArenaTeardownConfig } from '@/lib/arena/types';
import { useLabGuideQuiz } from '@/lib/arena/useLabGuideQuiz';
import { C } from '@/lib/design/tokens';
import { pumpResultToAudioParams } from '@/lib/audio/physicsAudioParams';
import { usePhysicsAudio } from '@/lib/audio/usePhysicsAudio';
import { PUMP_MISSIONS } from '@/lib/missions/catalog';
import { useMissions } from '@/lib/missions/useMissions';
import { pumpInSpec, PUMP_SPEC_MIN_FLOW, PUMP_SPEC_MIN_NPSH_RATIO } from '@/lib/pump/compare';
import type { PumpGibbsClientAction, PumpGibbsUiContext } from '@/lib/pump/gibbs';
import { formatPumpCalloutTelemetry, getPumpComponentRecord, resultToPump3dState } from '@/lib/pump/knowledge';
import { getPumpPresets } from '@/lib/pump/presets';
import { samplePumpProbe } from '@/lib/pump/probe';
import {
  BASELINE_PUMP_INPUT,
  type PumpAutopsyCase,
  type PumpAutopsyCatalog,
  type PumpInput,
  type PumpProvenanceCatalog,
  type PumpResult,
} from '@/lib/pump/schema';
import { solvePump } from '@/lib/pump/solver';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import { buildPumpSpatialTargets } from '@/lib/three/pumpSpatial';
import {
  DEFAULT_OVERLAYS_3D,
  PUMP_MODEL_ENTRY,
  type ColorMode3D,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import { useSpatialProbe } from '@/lib/three/useSpatialProbe';
import { PumpInspector } from './PumpInspector';
import { PUMP_REGION_LABEL, PumpWorkbench, type PumpWorkbenchTab } from './PumpWorkbench';

const autopsyCatalog = autopsyCatalogJson as PumpAutopsyCatalog;
const provenanceCatalog = provenanceCatalogJson as PumpProvenanceCatalog;

const PUMP_COLOR_OPTIONS: ArenaColorOption[] = [
  { id: 'realistic', label: 'Real' },
  { id: 'pressure', label: 'Pressure' },
  { id: 'npsh', label: 'NPSH' },
];

const PUMP_TEARDOWN_CONFIG: ArenaTeardownConfig = {
  title: 'Take apart',
  stages: [
    { maxProgress: 0.05, label: 'Assembled' },
    { maxProgress: 0.35, label: 'Stage 1: Coupling guard off' },
    { maxProgress: 0.7, label: 'Stage 2: Motor and rotor pulled back' },
    { maxProgress: 1.0, label: 'Stage 3: Impeller lifted out' },
  ],
  presets: [
    { label: 'Closed', value: 0 },
    { label: 'Rotor out', value: 0.7 },
    { label: 'All apart', value: 1.0 },
  ],
};

const PUMP_QUICK_CHIPS: Record<ArenaMode, string[]> = {
  guide: ['Why does the volute make pressure?', 'Show me where it could cavitate', 'Pause and explain this step'],
  lab: ['Why does throttling waste energy?', 'Show me where it could cavitate', 'What are the affinity laws?'],
  autopsy: ['Give me a hint without spoiling it', 'Which gauge should I read first?', 'Compare with the healthy pump'],
  quiz: ['Give me a hint without the answer', 'Show me this on the curves'],
};

const PUMP_TABS: readonly PumpWorkbenchTab[] = ['operate', 'curves', 'energy', 'provenance'];
const isPumpTab = (t: string): t is PumpWorkbenchTab => (PUMP_TABS as readonly string[]).includes(t);

const NUM_KEYS = [
  'speedRpm',
  'impellerDiaMm',
  'valveOpeningPct',
  'suctionValveOpeningPct',
  'tankLevelM',
  'tankPressureKPa',
  'liquidTempC',
  'destPressureBarG',
  'staticLiftM',
  'strainerBlockagePct',
  'wearRingClearanceMm',
  'gasVolPct',
] as const;

function parseInitialMode(raw: string | null): ArenaMode {
  return raw === 'guide' || raw === 'autopsy' || raw === 'quiz' ? raw : 'lab';
}

function PumpTelemetryStrip({ result, viewingBaseline }: { result: PumpResult; viewingBaseline: boolean }) {
  const inSpec = pumpInSpec(result);
  const cavitating = result.cavitation === 'cavitating' || result.cavitation === 'breakdown';
  let badge = 'In spec';
  let color: string = C.statusSuccess;
  if (result.region === 'deadhead' || result.region === 'no_flow') {
    badge = PUMP_REGION_LABEL[result.region];
    color = C.statusError;
  } else if (cavitating) {
    badge = 'Cavitating';
    color = C.statusError;
  } else if (result.inputs.reverseRotation) {
    badge = 'Running backwards';
    color = C.statusError;
  } else if (!inSpec) {
    badge = result.flowM3h < PUMP_SPEC_MIN_FLOW ? 'Feed short' : 'Off spec';
    color = C.statusWarning;
  }
  return (
    <div
      className="glass pointer-events-auto hidden h-[40px] shrink-0 items-center gap-2 rounded-full px-2.5 font-mono text-[10.5px] lg:flex"
      style={{ color: C.textPrimary }}
    >
      {viewingBaseline && (
        <span className="rounded-full px-2 py-0.5 text-[9.5px] font-extrabold tracking-wider" style={{ backgroundColor: C.chipBg, color: C.chipText }}>
          BASELINE
        </span>
      )}
      <span>
        <i className="italic">Q</i>{' '}
        <strong style={{ color: result.flowM3h >= PUMP_SPEC_MIN_FLOW ? C.textPrimary : C.statusWarning }}>
          {result.flowM3h.toFixed(1)} m³/h
        </strong>
      </span>
      <span>
        <i className="italic">H</i> <strong>{result.headM.toFixed(1)} m</strong>
      </span>
      <span className="hidden 2xl:inline">
        NPSH <strong style={{ color: result.npshMarginRatio >= PUMP_SPEC_MIN_NPSH_RATIO ? C.textPrimary : C.statusError }}>{result.npshMarginRatio.toFixed(2)}×</strong>
      </span>
      <span className="hidden 2xl:inline">
        <strong>{result.electricalPowerKW.toFixed(2)} kW</strong>
      </span>
      <span className="flex items-center gap-1 font-bold" style={{ color }}>
        {inSpec ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
        {badge}
      </span>
    </div>
  );
}

export function PumpLabArena() {
  const searchParams = useSearchParams();
  const { isMobile, isConstrained } = useDeviceGraphicsProfile();

  const [mode, setMode] = useState<ArenaMode>(() => parseInitialMode(searchParams.get('mode')));
  const [drawerOverride, setDrawerOverride] = useState<boolean | null>(null);
  const [workbenchTab, setWorkbenchTab] = useState<PumpWorkbenchTab>('operate');
  const [lowPowerOverride, setLowPowerOverride] = useState<boolean | null>(null);
  const drawerOpen = drawerOverride ?? !isMobile;
  const lowPower = lowPowerOverride ?? isConstrained;

  const [input, setInput] = useState<PumpInput>(BASELINE_PUMP_INPUT);
  const [baselineInput, setBaselineInput] = useState<PumpInput | null>(null);
  const [viewingBaseline, setViewingBaseline] = useState(false);

  const [shellMode, setShellMode] = useState<ShellMode>('cutaway');
  const [colorMode, setColorMode] = useState<ColorMode3D>('realistic');
  // The pump lab opens with the water showing: moving liquid is the point of a pump.
  const [overlays, setOverlays] = useState<StageOverlays3D>(() => ({ ...DEFAULT_OVERLAYS_3D, flowPath: true }));
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [activePresetId, setActivePresetId] = useState('overview');
  const [useTargetCamera, setUseTargetCamera] = useState(false);
  const [focusNonce, setFocusNonce] = useState(0);

  const [focusedProvenanceId, setFocusedProvenanceId] = useState<string | null>(null);
  const [activeAutopsyId, setActiveAutopsyId] = useState<string | null>(null);
  const [revealedCluesByCase, setRevealedCluesByCase] = useState<Record<string, number>>({});
  const [suspectPicks, setSuspectPicks] = useState<Record<string, string>>({});
  const [autopsySolvedIds, setAutopsySolvedIds] = useState<string[]>([]);

  const [pendingGibbsPrompt, setPendingGibbsPrompt] = useState<PendingGibbsPrompt | null>(null);
  const [aiHighlightedFields, setAiHighlightedFields] = useState<Set<keyof PumpInput>>(() => new Set());
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);

  const inputRef = useRef(input);
  const isMobileRef = useRef(isMobile);
  const animRafRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    inputRef.current = input;
    isMobileRef.current = isMobile;
  });

  useEffect(
    () => () => {
      if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
      if (highlightTimerRef.current !== null) clearTimeout(highlightTimerRef.current);
    },
    [],
  );

  const persistentReady = usePersistentStageReady();
  const [stageReadyLocal, setStageReadyLocal] = useState(() => persistentReady);
  const stageReady = stageReadyLocal || persistentReady;

  const activeInput = viewingBaseline && baselineInput ? baselineInput : input;
  // The 3D view follows every slider tick; the curves can lag a frame behind.
  const liveResult = useMemo(() => solvePump(activeInput), [activeInput]);
  const physicsAudioParams = useMemo(() => pumpResultToAudioParams(liveResult), [liveResult]);
  const physicsAudio = usePhysicsAudio(physicsAudioParams);
  const deferredInput = useDeferredValue(activeInput);
  const chartResult = useMemo(
    () => (deferredInput === activeInput ? liveResult : solvePump(deferredInput)),
    [activeInput, deferredInput, liveResult],
  );
  const baselineResult = useMemo(() => (baselineInput ? solvePump(baselineInput) : null), [baselineInput]);
  const probe = useSpatialProbe(liveResult, samplePumpProbe);

  const cameraPresets = useMemo(() => getPumpPresets(), []);
  const pumpState = useMemo(() => resultToPump3dState(liveResult), [liveResult]);
  const selectedRecord = useMemo(() => getPumpComponentRecord(selectedPartId, liveResult), [selectedPartId, liveResult]);
  const spatialTargets = useMemo(() => buildPumpSpatialTargets({ explode: overlays.explode }), [overlays.explode]);
  const focusTarget = useMemo(
    () => (selectedPartId ? spatialTargets.find((t) => t.id === selectedPartId) ?? null : null),
    [selectedPartId, spatialTargets],
  );
  const calloutTelemetry = useMemo(() => {
    if (!selectedPartId) return null;
    return formatPumpCalloutTelemetry(selectedPartId, liveResult)
      .map((r) => `${r.label} ${r.value}`)
      .join(' · ');
  }, [selectedPartId, liveResult]);

  const animateInputsTo = useCallback((target: PumpInput) => {
    if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
    const start = { ...inputRef.current };
    const t0 = performance.now();
    const dur = 640;
    const changed = new Set<keyof PumpInput>();
    NUM_KEYS.forEach((k) => {
      if (Math.abs(target[k] - start[k]) > 1e-7) changed.add(k);
    });
    if (target.reverseRotation !== start.reverseRotation) changed.add('reverseRotation');
    if (target.pumpsRunning !== start.pumpsRunning) changed.add('pumpsRunning');
    setAiHighlightedFields(changed);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setAiHighlightedFields(new Set()), 2200);

    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - u, 3);
      const next = { ...target } as PumpInput;
      for (const k of NUM_KEYS) next[k] = start[k] + (target[k] - start[k]) * ease;
      next.reverseRotation = u >= 0.5 ? target.reverseRotation : start.reverseRotation;
      next.pumpsRunning = u >= 0.5 ? target.pumpsRunning : start.pumpsRunning;
      setInput(u < 1 ? next : target);
      animRafRef.current = u < 1 ? requestAnimationFrame(step) : null;
    };
    animRafRef.current = requestAnimationFrame(step);
  }, []);

  const overview = useLabOverview(PUMP_OVERVIEW, {
    inputRef,
    mayOffer: mode === 'lab' && !activeAutopsyId && !searchParams.get('mode'),
    stageReady,
    applyInput: (next) => {
      setViewingBaseline(false);
      animateInputsTo(next);
    },
    setShellMode,
    setColorMode,
    setOverlays,
    showView: (presetId) => {
      setUseTargetCamera(false);
      setActivePresetId(presetId);
      setFocusNonce((n) => n + 1);
      setSelectedPartId(null);
      setInspectorOpen(false);
    },
    closeWorkbench: () => setDrawerOverride(false),
  });
  // The callbacks are stable; the object is not, so memos depend on these and never on `overview`.
  const {
    clearShown: clearOverviewShown,
    end: endOverview,
    handleGibbsAction: handleOverviewAction,
    labelsFor: overviewLabelsFor,
  } = overview;
  const stageLabels = useMemo(
    () => overviewLabelsFor(liveResult, spatialTargets),
    [liveResult, overviewLabelsFor, spatialTargets],
  );

  const handleSelectPart = useCallback((partId: string | null) => {
    clearOverviewShown();
    setSelectedPartId(partId);
    if (partId) {
      setCinemaMode(false);
      setUseTargetCamera(true);
      setFocusNonce((n) => n + 1);
      setInspectorOpen(true);
    } else {
      setInspectorOpen(false);
      setOverlays((prev) => (prev.ghost || prev.isolate ? { ...prev, ghost: false, isolate: false } : prev));
    }
  }, [clearOverviewShown]);

  const handleSelectCameraPreset = useCallback((presetId: string) => {
    clearOverviewShown();
    setUseTargetCamera(false);
    setActivePresetId(presetId);
    setFocusNonce((n) => n + 1);
    if (presetId === 'impeller') setShellMode((prev) => (prev === 'assembled' ? 'cutaway' : prev));
    setSelectedPartId(null);
    setInspectorOpen(false);
    setOverlays((prev) => ({ ...prev, ghost: false, isolate: false, pidTags: false }));
  }, [clearOverviewShown]);

  const bumpFocus = useCallback(() => setFocusNonce((n) => n + 1), []);
  const guide = useLabGuideQuiz(PUMP_GUIDE, solvePump, {
    baseline: BASELINE_PUMP_INPUT,
    inputRef,
    isMobileRef,
    muted: voiceMuted,
    animateInputsTo,
    isWorkbenchTab: isPumpTab,
    setWorkbenchTab,
    setShellMode,
    setColorMode,
    setOverlays,
    setMode,
    setDrawerOverride,
    setInspectorOpen,
    setViewingBaseline,
    selectPart: handleSelectPart,
    setSelectedPartId,
    setUseTargetCamera,
    setActivePresetId,
    bumpFocus,
  }, { ...overview, manifest: overviewAudioManifestJson as GuideAudioManifest });
  const { director, onEnterMode: guideOnEnterMode } = guide;

  const handleModeChange = useCallback(
    (nextMode: ArenaMode) => {
      setCinemaMode(false);
      setMode(nextMode);
      setDrawerOverride(true);
      setViewingBaseline(false);
      setWorkbenchTab('operate');
      guideOnEnterMode(nextMode);
    },
    [guideOnEnterMode],
  );

  const handleToggleCinemaMode = useCallback(() => {
    setCinemaMode((prev) => {
      const next = !prev;
      if (next) {
        setDrawerOverride(false);
        setInspectorOpen(false);
      } else {
        setDrawerOverride(!isMobileRef.current);
      }
      return next;
    });
  }, []);

  const handleAskGibbs = useCallback((prompt: string) => {
    setPendingGibbsPrompt({ nonce: Date.now(), text: prompt });
  }, []);

  const handleMissionStart = useCallback(() => setViewingBaseline(false), []);
  const missions = useMissions({
    lab: 'pump',
    missions: PUMP_MISSIONS,
    baseline: BASELINE_PUMP_INPUT,
    input,
    solve: solvePump,
    applyInput: animateInputsTo,
    enabled: mode === 'lab' && !cinemaMode && !overview.holdsScreen,
    onStart: handleMissionStart,
  });

  const handleLoadAutopsyCase = useCallback(
    (ac: PumpAutopsyCase) => {
      setActiveAutopsyId(ac.id);
      setViewingBaseline(false);
      setBaselineInput(BASELINE_PUMP_INPUT);
      animateInputsTo({ ...BASELINE_PUMP_INPUT, ...ac.faultyInput });
      handleSelectPart(ac.focusPartId);
    },
    [animateInputsTo, handleSelectPart],
  );

  const handleExecuteGibbsAction = useCallback(
    (act: PumpGibbsClientAction) => {
      if (handleOverviewAction(act, director)) return;
      if (act.kind === 'update_pump_controls') {
        if (act.pinBaselineFirst && !baselineInput) setBaselineInput(act.prevInput);
        setViewingBaseline(false);
        animateInputsTo(act.nextInput);
        return;
      }
      if (act.kind === 'pump_view') {
        if (act.mode) handleModeChange(act.mode);
        if (act.shellMode) setShellMode(act.shellMode);
        if (act.colorMode) setColorMode(act.colorMode);
        if (act.workbenchTab) {
          setWorkbenchTab(act.workbenchTab);
          setDrawerOverride(true);
        }
        if (act.drawerOpen !== undefined) {
          setDrawerOverride(act.drawerOpen);
          if (act.drawerOpen) setCinemaMode(false);
        }
        if (act.cinemaMode !== undefined) {
          setCinemaMode(act.cinemaMode);
          if (act.cinemaMode) {
            setDrawerOverride(false);
            setInspectorOpen(false);
          }
        }
        if (act.viewingBaseline !== undefined && baselineInput) {
          setViewingBaseline(act.viewingBaseline);
        }
        if (act.physicsAudioEnabled !== undefined) {
          physicsAudio.setEnabled(act.physicsAudioEnabled);
        }
        if (
          act.explode !== undefined ||
          act.flowPath !== undefined ||
          act.heatPath !== undefined ||
          act.isolate !== undefined ||
          act.ghost !== undefined ||
          act.pidTags !== undefined
        ) {
          setOverlays((prev) => {
            const nextIsolate = act.isolate ?? (act.ghost ? false : prev.isolate);
            const nextGhost = act.ghost ?? (act.isolate ? false : prev.ghost);
            return {
              ...prev,
              explode: act.explode ?? prev.explode,
              flowPath: act.flowPath ?? prev.flowPath,
              heatPath: act.heatPath ?? prev.heatPath,
              isolate: nextIsolate,
              ghost: nextGhost,
              pidTags: act.pidTags ?? prev.pidTags,
            };
          });
        }
        if (act.selectPartId !== undefined) {
          setSelectedPartId(act.selectPartId);
          if (act.selectPartId) {
            setInspectorOpen(act.inspectorOpen ?? !isMobileRef.current);
            setUseTargetCamera(!act.cameraPreset);
            setFocusNonce((n) => n + 1);
          } else {
            setInspectorOpen(false);
            setOverlays((prev) =>
              prev.isolate || prev.ghost ? { ...prev, isolate: false, ghost: false } : prev,
            );
          }
        } else if (act.inspectorOpen !== undefined) {
          setInspectorOpen(act.inspectorOpen);
        }
        if (act.cameraPreset) {
          setUseTargetCamera(false);
          setActivePresetId(act.cameraPreset);
          setFocusNonce((n) => n + 1);
        }
      }
    },
    [animateInputsTo, baselineInput, director, handleOverviewAction, handleModeChange, physicsAudio],
  );

  const activeAutopsy = activeAutopsyId ? autopsyCatalog.cases.find((c) => c.id === activeAutopsyId) ?? null : null;
  const autopsyDiagnosed = Boolean(
    activeAutopsy && activeAutopsy.suspects.find((s) => s.id === suspectPicks[activeAutopsy.id])?.correct,
  );

  const walkthroughStep = walkthroughStepOf(director);

  const gibbsContext: PumpGibbsUiContext = useMemo(
    () => ({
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
      activeAutopsyId,
      revealedClueCount: activeAutopsyId ? revealedCluesByCase[activeAutopsyId] ?? 0 : 0,
      autopsyDiagnosed,
      autopsySolved: activeAutopsyId ? autopsySolvedIds.includes(activeAutopsyId) : false,
      walkthroughStep,
      cinemaMode,
      physicsAudio: {
        enabled: physicsAudio.enabled,
        signature: physicsAudio.activeSignature,
        alertLevel: physicsAudio.alertLevel,
      },
    }),
    [
      activeAutopsyId,
      activePresetId,
      autopsyDiagnosed,
      autopsySolvedIds,
      baselineInput,
      walkthroughStep,
      cinemaMode,
      colorMode,
      drawerOpen,
      input,
      inspectorOpen,
      mode,
      overlays,
      physicsAudio.activeSignature,
      physicsAudio.alertLevel,
      physicsAudio.enabled,
      probe.gibbsProbes,
      revealedCluesByCase,
      selectedPartId,
      shellMode,
      viewingBaseline,
      workbenchTab,
    ],
  );

  const legendSlot = overlays.flowPath ? (
    <div
      className="glass pointer-events-auto flex flex-wrap items-center justify-center gap-3 rounded-full px-3 py-1 text-[11px] font-medium"
      style={{ color: C.textPrimary }}
    >
      <span className="inline-flex items-center gap-1.5">
        <Waves className="h-3 w-3" style={{ color: '#38bdf8' }} aria-hidden="true" />
        Liquid flow
      </span>
      {pumpState.cavitationIntensity > 0.05 && (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-white ring-1 ring-slate-400" aria-hidden="true" />
          Vapour bubbles
        </span>
      )}
      {pumpState.gasVolPct > 0.5 && (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-slate-300" aria-hidden="true" />
          Entrained gas
        </span>
      )}
    </div>
  ) : undefined;

  return (
    <>
      <EquipmentArenaShell
        holdTour={overview.holdsScreen}
        storyPlaying={overview.playing}
        storyMode={overview.watching ? (guide.director.pausedByBargeIn ? 'asking' : 'watching') : null}
        overviewSlot={
          <LabOverviewLayer
            overview={PUMP_OVERVIEW}
            ctl={overview}
            director={guide.director}
            drawerOpen={drawerOpen}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            canReplay={stageReady && mode === 'lab' && !activeAutopsyId && guide.director.status === 'idle' && !cinemaMode}
          />
        }
        missions={
          mode === 'lab'
            ? {
                done: missions.doneCount,
                total: missions.total,
                open: missions.open,
                onToggle: missions.toggle,
                afterTour: missions.afterTour,
                panel: <MissionPanel ctl={missions} result={liveResult} onAskGibbs={handleAskGibbs} />,
              }
            : undefined
        }
        probe={{
          active: probe.active,
          count: probe.count,
          onToggle: probe.toggle,
          onClear: probe.clear,
          pins: probe.pins,
          onRemove: (id) => probe.onProbeEvent({ kind: 'remove', id }),
          onAsk: () =>
            handleAskGibbs(
              probe.count >= 2 ? 'Why are my two probe readings different?' : 'What does my probe reading tell me about this spot?',
            ),
          hint: 'Click anywhere on P-100 to drop a probe: the tank, the suction line, the impeller, the valves.',
        }}
        stageSlot={
          <div className="absolute inset-0">
            <PersistentStageViewport
              probeMode={probe.active}
              probePins={probe.pins}
              onProbeEvent={probe.onProbeEvent}
              model={PUMP_MODEL_ENTRY}
              shellMode={shellMode}
              colorMode={colorMode}
              pumpState={pumpState}
              overlays={overlays}
              lowPower={lowPower}
              onReady={() => setStageReadyLocal(true)}
              cameraPresets={cameraPresets}
              activePresetId={activePresetId}
              focusNonce={focusNonce}
              selectedPartId={selectedPartId}
              storyFrame={overview.watching}
              highlightedPartId={overview.highlightedPartId}
              stageLabels={stageLabels}
              focusTarget={focusTarget}
              useTargetCamera={useTargetCamera}
              spatialTargets={spatialTargets}
              calloutTelemetry={calloutTelemetry}
              onPartSelect={handleSelectPart}
              onToggleGhost={() => setOverlays((p) => ({ ...p, ghost: !p.ghost, isolate: p.ghost ? p.isolate : false }))}
              onToggleIsolate={() => setOverlays((p) => ({ ...p, isolate: !p.isolate, ghost: p.isolate ? p.ghost : false }))}
              onAskGibbs={handleAskGibbs}
              drawerOffsetPx={drawerOpen ? 372 : 0}
              inspectorOpen={inspectorOpen}
              frameContentAspect={1.9}
              cinemaMode={cinemaMode}
            />
            {!stageReady && <StageLoader visible label="Warming up the P-100 pump skid..." />}
          </div>
        }
        headerProps={{
          mode,
          onModeChange: handleModeChange,
          equipmentTag: 'P-100 · Centrifugal Pump',
          telemetrySlot: <PumpTelemetryStrip result={liveResult} viewingBaseline={viewingBaseline} />,
          drawerOpen,
          onToggleDrawer: () => {
            const next = !drawerOpen;
            if (next) setCinemaMode(false);
            setDrawerOverride(next);
          },
          cinemaMode,
          onToggleCinemaMode: handleToggleCinemaMode,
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
          colorModeOptions: PUMP_COLOR_OPTIONS,
          teardownConfig: PUMP_TEARDOWN_CONFIG,
          overlays,
          onOverlaysChange: setOverlays,
          hasSelectedPart: Boolean(selectedPartId),
          hasBaseline: Boolean(baselineInput),
          viewingBaseline,
          onToggleViewingBaseline: () => setViewingBaseline((v) => !v),
          spatialTargets,
          selectedPartId,
          onSelectPart: handleSelectPart,
        }}
        workbenchSlot={
          <PumpWorkbench
            open={drawerOpen}
            onClose={() => setDrawerOverride(false)}
            mode={mode}
            tab={workbenchTab}
            onTabChange={setWorkbenchTab}
            input={input}
            onInputChange={(next) => {
              setViewingBaseline(false);
              setInput(next);
            }}
            aiHighlightedFields={aiHighlightedFields}
            onResetToBaseline={() => {
              setViewingBaseline(false);
              animateInputsTo(BASELINE_PUMP_INPUT);
            }}
            result={chartResult}
            baselineInput={baselineInput}
            baselineResult={baselineResult}
            onPinBaseline={() => setBaselineInput(input)}
            onClearBaseline={() => {
              setBaselineInput(null);
              setViewingBaseline(false);
            }}
            focusedProvenanceId={focusedProvenanceId}
            onOpenProvenance={(pid) => {
              setFocusedProvenanceId(pid);
              setWorkbenchTab('provenance');
              setDrawerOverride(true);
            }}
            onAskGibbs={handleAskGibbs}
            activeAutopsyId={activeAutopsyId}
            onLoadAutopsyCase={handleLoadAutopsyCase}
            onClearAutopsyCase={() => setActiveAutopsyId(null)}
            revealedClueCount={activeAutopsyId ? revealedCluesByCase[activeAutopsyId] ?? 0 : 0}
            onRevealAutopsyClue={(cid, n) => setRevealedCluesByCase((p) => ({ ...p, [cid]: n }))}
            onFocusAutopsyClue={(cl) => handleSelectPart(cl.targetPartId)}
            suspectPicks={suspectPicks}
            onPickSuspect={(cid, sid) => setSuspectPicks((p) => ({ ...p, [cid]: sid }))}
            autopsySolvedIds={autopsySolvedIds}
            onMarkAutopsySolved={(cid) => setAutopsySolvedIds((p) => (p.includes(cid) ? p : [...p, cid]))}
            modeSlot={
              mode === 'guide' ? (
                <LabGuideCard
                  tag={PUMP_GUIDE.tag}
                  chapters={PUMP_GUIDE.chapters}
                  chapterIndex={guide.chapterIndex}
                  onSelectChapter={guide.selectChapter}
                  directorStatus={guide.director.status}
                  directorScriptId={guide.director.script?.id ?? null}
                  directorBeatIndex={guide.director.beatIndex}
                  onPlay={guide.playChapter}
                  onPause={() => guide.director.pause(false)}
                  onResume={guide.director.resume}
                />
              ) : mode === 'quiz' ? (
                <LabQuizCard
                  tag={PUMP_GUIDE.tag}
                  items={PUMP_GUIDE.quiz}
                  activeQuizId={guide.activeQuizId}
                  onLoadQuizItem={guide.loadQuiz}
                  completedIds={guide.quizCompletedIds}
                  onMarkCompleted={guide.markQuizCompleted}
                  onAskGibbs={handleAskGibbs}
                />
              ) : null
            }
          />
        }
        inspectorSlot={
          <PumpInspector
            record={selectedRecord}
            open={inspectorOpen}
            onClose={() => setInspectorOpen(false)}
            onFocusCamera={handleSelectCameraPreset}
            onOpenProvenance={(pid) => {
              setCinemaMode(false);
              setFocusedProvenanceId(pid);
              setWorkbenchTab('provenance');
              setDrawerOverride(true);
            }}
            ghostActive={Boolean(overlays.ghost)}
            isolateActive={Boolean(overlays.isolate)}
            onToggleGhost={() =>
              setOverlays((p) => ({ ...p, ghost: !p.ghost, isolate: p.ghost ? p.isolate : false }))
            }
            onToggleIsolate={() =>
              setOverlays((p) => ({ ...p, isolate: !p.isolate, ghost: p.isolate ? p.ghost : false }))
            }
            onAskGibbs={handleAskGibbs}
          />
        }
        inspectorOpen={inspectorOpen}
        onOpenInspector={() => {
          setCinemaMode(false);
          setInspectorOpen(true);
        }}
        captionSlot={overview.playing ? undefined : guide.captionSlot}
        phaseLegendSlot={legendSlot}
        copilotSlot={
          <GibbsVoiceBar<PumpGibbsUiContext, PumpGibbsClientAction>
            equipment="pump"
            context={gibbsContext}
            pendingPrompt={pendingGibbsPrompt}
            onExecuteAction={handleExecuteGibbsAction}
            onFocusPart={handleSelectPart}
            onOpenProvenance={(pid) => {
              setFocusedProvenanceId(pid);
              setWorkbenchTab('provenance');
              setDrawerOverride(true);
            }}
            provenanceEntries={provenanceCatalog.entries}
            quickChipsByMode={PUMP_QUICK_CHIPS}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            {...guide.gibbsDirectorProps}
          />
        }
        cameraPresets={cameraPresets}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectCameraPreset}
      />

      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} equipmentTag="P-100" />
    </>
  );
}
