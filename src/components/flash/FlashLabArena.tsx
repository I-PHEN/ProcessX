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
import autopsyCatalogJson from '@/data/flash/autopsy-cases.json';
import { FLASH_GUIDE } from '@/data/flash/guide';
import provenanceCatalogJson from '@/data/flash/provenance.json';
import { FLASH_OVERVIEW } from '@/data/flash/overview';
import overviewAudioManifestJson from '@/data/flash/overview-audio-manifest.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { useLabOverview, walkthroughStepOf } from '@/lib/arena/useLabOverview';
import type { ArenaColorOption, ArenaMode, ArenaTeardownConfig } from '@/lib/arena/types';
import { useLabGuideQuiz } from '@/lib/arena/useLabGuideQuiz';
import { C } from '@/lib/design/tokens';
import { flashStatusBadge, FLASH_SPEC } from '@/lib/flash/compare';
import type { FlashGibbsClientAction, FlashGibbsUiContext } from '@/lib/flash/gibbs';
import { formatFlashCalloutTelemetry, getFlashComponentRecord, resultToFlash3dState } from '@/lib/flash/knowledge';
import { getFlashPresets } from '@/lib/flash/presets';
import { sampleFlashProbe } from '@/lib/flash/probe';
import {
  BASELINE_FLASH_INPUT,
  type FlashAutopsyCase,
  type FlashAutopsyCatalog,
  type FlashInput,
  type FlashProvenanceCatalog,
  type FlashResult,
} from '@/lib/flash/schema';
import { solveFlash } from '@/lib/flash/solver';
import { FLASH_MISSIONS } from '@/lib/missions/catalog';
import { useMissions } from '@/lib/missions/useMissions';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import { buildFlashSpatialTargets } from '@/lib/three/flashSpatial';
import {
  DEFAULT_OVERLAYS_3D,
  FLASH_MODEL_ENTRY,
  type ColorMode3D,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import { useSpatialProbe } from '@/lib/three/useSpatialProbe';
import { FlashInspector } from './FlashInspector';
import { FlashWorkbench, type FlashWorkbenchTab } from './FlashWorkbench';

const autopsyCatalog = autopsyCatalogJson as FlashAutopsyCatalog;
const provenanceCatalog = provenanceCatalogJson as FlashProvenanceCatalog;

const FLASH_COLOR_OPTIONS: ArenaColorOption[] = [
  { id: 'realistic', label: 'Real' },
  { id: 'load', label: 'Vapour load' },
];

const FLASH_TEARDOWN_CONFIG: ArenaTeardownConfig = {
  title: 'Open up',
  stages: [
    { maxProgress: 0.05, label: 'Closed' },
    { maxProgress: 0.35, label: 'Stage 1: Top head off' },
    { maxProgress: 0.7, label: 'Stage 2: Mesh pad lifted out' },
    { maxProgress: 1.0, label: 'Stage 3: Vane inlet pulled from N1' },
  ],
  presets: [
    { label: 'Closed', value: 0 },
    { label: 'Pad out', value: 0.7 },
    { label: 'All out', value: 1.0 },
  ],
};

const FLASH_QUICK_CHIPS: Record<ArenaMode, string[]> = {
  guide: ['Why does the drum cool as it flashes?', 'What does the mesh pad catch?', 'Pause and explain this step'],
  lab: ['Why is the drum colder than its feed?', 'Why not just heat the feed more?', 'What does the mesh pad do?'],
  autopsy: ['Give me a hint without spoiling it', 'Which instrument should I read first?', 'Compare with the healthy drum'],
  quiz: ['Give me a hint without the answer', 'Show me this on the flash curve'],
};

const FLASH_TABS: readonly FlashWorkbenchTab[] = ['operate', 'flash', 'separation', 'provenance'];
const isFlashTab = (t: string): t is FlashWorkbenchTab => (FLASH_TABS as readonly string[]).includes(t);

const NUM_KEYS = ['feedFlowKgH', 'feedTempC', 'feedPoMolPct', 'drumPressureBar', 'levelSetPct', 'drumDiameterM', 'foamingPct'] as const;
const SWITCH_KEYS = ['vacuumOn', 'demister', 'inletDevice'] as const;

function parseInitialMode(raw: string | null): ArenaMode {
  return raw === 'guide' || raw === 'autopsy' || raw === 'quiz' ? raw : 'lab';
}

function FlashTelemetryStrip({ result, viewingBaseline }: { result: FlashResult; viewingBaseline: boolean }) {
  const badge = flashStatusBadge(result);
  const color = badge.tone === 'ok' ? C.statusSuccess : badge.tone === 'warning' ? C.statusWarning : C.statusError;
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
        <i className="italic">P</i>{' '}
        <strong style={{ color: result.inputs.vacuumOn ? C.textPrimary : C.statusError }}>{result.actualPressureBar.toFixed(3)} bar</strong>
      </span>
      <span>
        <i className="italic">T</i> <strong>{result.core.tempC.toFixed(1)} °C</strong>
      </span>
      <span className="hidden 2xl:inline">
        PO→T-101{' '}
        <strong style={{ color: result.poToColumnKgH <= FLASH_SPEC.maxPoToColumnKgH ? C.textPrimary : C.statusWarning }}>
          {Math.round(result.poToColumnKgH)} kg/h
        </strong>
      </span>
      <span className="hidden 2xl:inline">
        Load <strong style={{ color: result.loadFrac <= FLASH_SPEC.maxLoadFrac ? C.textPrimary : C.statusError }}>{(result.loadFrac * 100).toFixed(0)}%</strong>
      </span>
      <span className="flex items-center gap-1 font-bold" style={{ color }}>
        {badge.tone === 'ok' ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
        {badge.label}
      </span>
    </div>
  );
}

export function FlashLabArena() {
  const searchParams = useSearchParams();
  const { isMobile, isConstrained } = useDeviceGraphicsProfile();

  const [mode, setMode] = useState<ArenaMode>(() => parseInitialMode(searchParams.get('mode')));
  const [drawerOverride, setDrawerOverride] = useState<boolean | null>(null);
  const [workbenchTab, setWorkbenchTab] = useState<FlashWorkbenchTab>('operate');
  const [lowPowerOverride, setLowPowerOverride] = useState<boolean | null>(null);
  const drawerOpen = drawerOverride ?? !isMobile;
  const lowPower = lowPowerOverride ?? isConstrained;

  const [input, setInput] = useState<FlashInput>(BASELINE_FLASH_INPUT);
  const [baselineInput, setBaselineInput] = useState<FlashInput | null>(null);
  const [viewingBaseline, setViewingBaseline] = useState(false);

  const [shellMode, setShellMode] = useState<ShellMode>('cutaway');
  const [colorMode, setColorMode] = useState<ColorMode3D>('realistic');
  const [overlays, setOverlays] = useState<StageOverlays3D>(DEFAULT_OVERLAYS_3D);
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
  const [aiHighlightedFields, setAiHighlightedFields] = useState<Set<keyof FlashInput>>(() => new Set());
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
  const liveResult = useMemo(() => solveFlash(activeInput), [activeInput]);
  const deferredInput = useDeferredValue(activeInput);
  const chartResult = useMemo(
    () => (deferredInput === activeInput ? liveResult : solveFlash(deferredInput)),
    [activeInput, deferredInput, liveResult],
  );
  const baselineResult = useMemo(() => (baselineInput ? solveFlash(baselineInput) : null), [baselineInput]);
  const probe = useSpatialProbe(liveResult, sampleFlashProbe);

  const cameraPresets = useMemo(() => getFlashPresets(), []);
  const flashState = useMemo(() => resultToFlash3dState(liveResult), [liveResult]);
  const selectedRecord = useMemo(() => getFlashComponentRecord(selectedPartId, liveResult), [selectedPartId, liveResult]);
  const spatialTargets = useMemo(() => buildFlashSpatialTargets({ explode: overlays.explode }), [overlays.explode]);
  const focusTarget = useMemo(
    () => (selectedPartId ? spatialTargets.find((t) => t.id === selectedPartId) ?? null : null),
    [selectedPartId, spatialTargets],
  );
  const calloutTelemetry = useMemo(() => {
    if (!selectedPartId) return null;
    return formatFlashCalloutTelemetry(selectedPartId, liveResult)
      .map((r) => `${r.label} ${r.value}`)
      .join(' · ');
  }, [selectedPartId, liveResult]);

  const animateInputsTo = useCallback((target: FlashInput) => {
    if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
    const start = { ...inputRef.current };
    const t0 = performance.now();
    const dur = 640;
    const changed = new Set<keyof FlashInput>();
    NUM_KEYS.forEach((k) => {
      if (Math.abs(target[k] - start[k]) > 1e-7) changed.add(k);
    });
    SWITCH_KEYS.forEach((k) => {
      if (target[k] !== start[k]) changed.add(k);
    });
    setAiHighlightedFields(changed);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setAiHighlightedFields(new Set()), 2200);

    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - u, 3);
      const next = { ...(u >= 0.5 ? target : start) } as FlashInput;
      for (const k of NUM_KEYS) next[k] = start[k] + (target[k] - start[k]) * ease;
      setInput(u < 1 ? next : target);
      animRafRef.current = u < 1 ? requestAnimationFrame(step) : null;
    };
    animRafRef.current = requestAnimationFrame(step);
  }, []);

  const overview = useLabOverview(FLASH_OVERVIEW, {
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
    if (presetId === 'mesh' || presetId === 'inlet') setShellMode((prev) => (prev === 'assembled' ? 'cutaway' : prev));
    setSelectedPartId(null);
    setInspectorOpen(false);
    setOverlays((prev) => ({ ...prev, ghost: false, isolate: false, pidTags: false }));
  }, [clearOverviewShown]);

  const bumpFocus = useCallback(() => setFocusNonce((n) => n + 1), []);
  const guide = useLabGuideQuiz(FLASH_GUIDE, solveFlash, {
    baseline: BASELINE_FLASH_INPUT,
    inputRef,
    isMobileRef,
    muted: voiceMuted,
    animateInputsTo,
    isWorkbenchTab: isFlashTab,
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
    lab: 'flash-drum',
    missions: FLASH_MISSIONS,
    baseline: BASELINE_FLASH_INPUT,
    input,
    solve: solveFlash,
    applyInput: animateInputsTo,
    enabled: mode === 'lab' && !cinemaMode && !overview.holdsScreen,
    onStart: handleMissionStart,
  });

  const handleLoadAutopsyCase = useCallback(
    (ac: FlashAutopsyCase) => {
      setActiveAutopsyId(ac.id);
      setViewingBaseline(false);
      setBaselineInput(BASELINE_FLASH_INPUT);
      animateInputsTo({ ...BASELINE_FLASH_INPUT, ...ac.faultyInput });
      handleSelectPart(ac.focusPartId);
    },
    [animateInputsTo, handleSelectPart],
  );

  const handleExecuteGibbsAction = useCallback(
    (act: FlashGibbsClientAction) => {
      if (handleOverviewAction(act, director)) return;
      if (act.kind === 'update_flash_controls') {
        if (act.pinBaselineFirst && !baselineInput) setBaselineInput(act.prevInput);
        setViewingBaseline(false);
        animateInputsTo(act.nextInput);
        return;
      }
      if (act.kind === 'flash_view') {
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
    [animateInputsTo, baselineInput, director, handleOverviewAction, handleModeChange],
  );

  const activeAutopsy = activeAutopsyId ? autopsyCatalog.cases.find((c) => c.id === activeAutopsyId) ?? null : null;
  const autopsyDiagnosed = Boolean(
    activeAutopsy && activeAutopsy.suspects.find((s) => s.id === suspectPicks[activeAutopsy.id])?.correct,
  );

  const walkthroughStep = walkthroughStepOf(director);

  const gibbsContext: FlashGibbsUiContext = useMemo(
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
        Flashing feed
      </span>
      {flashState.flashing && (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-slate-200 ring-1 ring-slate-400" aria-hidden="true" />
          Vapour
        </span>
      )}
      {flashState.entrainedKgH > 0.5 && (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-sky-400" aria-hidden="true" />
          Droplets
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
            overview={FLASH_OVERVIEW}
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
          hint: 'Click anywhere on V-102 to drop a probe: the liquid, the vapour space, the mesh pad, the skirt, the valves.',
        }}
        stageSlot={
          <div className="absolute inset-0">
            <PersistentStageViewport
              probeMode={probe.active}
              probePins={probe.pins}
              onProbeEvent={probe.onProbeEvent}
              model={FLASH_MODEL_ENTRY}
              shellMode={shellMode}
              colorMode={colorMode}
              flashState={flashState}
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
              frameContentAspect={1.05}
              cinemaMode={cinemaMode}
            />
            {!stageReady && <StageLoader visible label="Warming up the V-102 flash drum..." />}
          </div>
        }
        headerProps={{
          mode,
          onModeChange: handleModeChange,
          equipmentTag: 'V-102 · Vacuum Flash Drum',
          telemetrySlot: <FlashTelemetryStrip result={liveResult} viewingBaseline={viewingBaseline} />,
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
        }}
        principleAidsProps={{
          shellMode,
          onShellModeChange: setShellMode,
          colorMode,
          onColorModeChange: setColorMode,
          colorModeOptions: FLASH_COLOR_OPTIONS,
          teardownConfig: FLASH_TEARDOWN_CONFIG,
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
          <FlashWorkbench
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
              animateInputsTo(BASELINE_FLASH_INPUT);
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
                  tag={FLASH_GUIDE.tag}
                  chapters={FLASH_GUIDE.chapters}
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
                  tag={FLASH_GUIDE.tag}
                  items={FLASH_GUIDE.quiz}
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
          <FlashInspector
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
          <GibbsVoiceBar<FlashGibbsUiContext, FlashGibbsClientAction>
            equipment="flash-drum"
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
            quickChipsByMode={FLASH_QUICK_CHIPS}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            {...guide.gibbsDirectorProps}
          />
        }
        cameraPresets={cameraPresets}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectCameraPreset}
      />

      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} equipmentTag="V-102" />
    </>
  );
}
