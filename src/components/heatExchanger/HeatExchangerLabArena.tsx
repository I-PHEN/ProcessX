'use client';

import { askableParts } from '@/lib/gibbs/showParts';
import { MissionPanel } from '@/components/arena/MissionPanel';
import { FixBar, FixPanel, FixPartCard, FixRepair } from '@/components/arena/FixPanel';
import { PartCard } from '@/components/arena/PartCard';
import { HX_FIX } from '@/data/heat-exchanger/fix';
import { trackOnce } from '@/lib/analytics/track';
import { useModeMachine } from '@/lib/arena/modeMachine';
import { useFix } from '@/lib/fix/useFix';
import { ProveCard } from '@/components/arena/ProveCard';
import { HX_PROVE } from '@/data/heat-exchanger/prove';
import { useProve } from '@/lib/prove/useProve';
import { usePartSpotlight } from '@/lib/arena/usePartSpotlight';
import { HX_MISSIONS } from '@/lib/missions/catalog';
import { useMissions } from '@/lib/missions/useMissions';
import { sampleHeatExchangerProbe } from '@/lib/heatExchanger/probe';
import { useSpatialProbe } from '@/lib/three/useSpatialProbe';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { CinematicCaptionOverlay } from '@/components/arena/CinematicCaptionOverlay';
import { EquipmentArenaShell } from '@/components/arena/EquipmentArenaShell';
import { LabOverviewLayer } from '@/components/arena/LabOverviewLayer';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import { GibbsVoiceBar, type PendingGibbsPrompt } from '@/components/lab/GibbsVoiceBar';
import {
  PersistentStageViewport,
  usePersistentStageReady,
} from '@/components/three/PersistentStageProvider';
import { StageLoader } from '@/components/three/StageLoader';
import {
  buildHxLiveDemoScript,
  getHxDirectorScriptForChapter,
  type HxDirectorBeat,
} from '@/data/heat-exchanger/director-scripts';
import guideAudioManifestJson from '@/data/heat-exchanger/guide-audio-manifest.json';
import { HEAT_EXCHANGER_OVERVIEW } from '@/data/heat-exchanger/overview';
import overviewAudioManifestJson from '@/data/heat-exchanger/overview-audio-manifest.json';
import { HX_PARTS } from '@/data/heat-exchanger/partNotes';
import provenanceCatalogJson from '@/data/heat-exchanger/provenance.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { captionLabel } from '@/lib/arena/modes';
import type { ArenaColorOption, ArenaMode, ArenaTeardownConfig } from '@/lib/arena/types';
import { useDirectorEngine } from '@/lib/arena/useDirectorEngine';
import { useLabOverview, walkthroughStepOf } from '@/lib/arena/useLabOverview';
import { C } from '@/lib/design/tokens';
import { HX_SPEC_MAX_SHELL_DP, HX_SPEC_MAX_TH_OUT, HX_SPEC_MAX_TUBE_DP } from '@/lib/heatExchanger/compare';
import type { HxGibbsClientAction, HxGibbsUiContext } from '@/lib/heatExchanger/gibbs';
import {
  getHxComponentRecord,
  resultToHx3dState,
} from '@/lib/heatExchanger/knowledge';
import { getHeatExchangerPresets } from '@/lib/heatExchanger/presets';
import {
  BASELINE_HX_INPUT,
  type HeatExchangerInput,
  type HeatExchangerResult,
  type HxGuideChapter,
  type HxProvenanceCatalog,
} from '@/lib/heatExchanger/schema';
import { solveHeatExchanger } from '@/lib/heatExchanger/solver';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import { glideShare } from '@/lib/three/framePace';
import { buildHeatExchangerSpatialTargets } from '@/lib/three/spatialRegistry';
import {
  DEFAULT_OVERLAYS_3D,
  SHELL_AND_TUBE_MODEL_ENTRY,
  type ColorMode3D,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import { HeatExchangerInspector } from './HeatExchangerInspector';
import { HeatExchangerWorkbench, type HxWorkbenchTab } from './HeatExchangerWorkbench';

const guideAudioManifest: GuideAudioManifest = {
  ...(guideAudioManifestJson as GuideAudioManifest),
  beats: { ...(guideAudioManifestJson as GuideAudioManifest).beats, ...(overviewAudioManifestJson as GuideAudioManifest).beats },
};
const provenanceCatalog = provenanceCatalogJson as HxProvenanceCatalog;

const HX_COLOR_OPTIONS: ArenaColorOption[] = [
  { id: 'realistic', label: 'Real' },
  { id: 'temperature', label: 'Temperature' },
  { id: 'fouling', label: 'Fouling' },
];

const HX_TEARDOWN_CONFIG: ArenaTeardownConfig = {
  title: 'Take apart (TEMA AES)',
  stages: [
    { maxProgress: 0.05, label: 'Assembled' },
    { maxProgress: 0.38, label: 'Stage 1: Front Head & Bolts' },
    { maxProgress: 0.72, label: 'Stage 2: Shell Barrel Lift' },
    { maxProgress: 1.0, label: 'Stage 3: Bundle Pull' },
  ],
  presets: [
    { label: 'Closed', value: 0 },
    { label: 'Shell off', value: 0.55 },
    { label: 'Bundle out', value: 1.0 },
  ],
};

const HX_QUICK_CHIPS: Record<ArenaMode, string[]> = {
  guide: ['Pull bundle teardown 100%', 'Switch to Fouling mode', 'Quiz me on Bell–Delaware'],
  lab: ['Show me the segmental baffles', 'Simulate heavy fouling Rf 0.0016', 'Switch to co-current flow'],
  autopsy: ['Give me a telemetry clue', 'Focus 3D on key suspect', 'Compare to baseline'],
  quiz: ['Give me a hint without spoiling', 'Ask me a bonus question'],
};

/** Parts that can be checked in Fix, on the machine as designed. */
const FIX_PART_IDS = buildHeatExchangerSpatialTargets({ explode: 0, baffleCount: BASELINE_HX_INPUT.baffleCount, tubePasses: BASELINE_HX_INPUT.tubePasses }).map((t) => t.id);

function parseInitialMode(raw: string | null): ArenaMode {
  if (raw === 'guide' || raw === 'lab' || raw === 'autopsy' || raw === 'quiz') {
    return raw;
  }
  return 'lab';
}

function HeatExchangerTelemetryStrip({
  result,
  viewingBaseline,
}: {
  result: HeatExchangerResult;
  viewingBaseline: boolean;
}) {
  const thOk = result.tHotOutC <= HX_SPEC_MAX_TH_OUT;
  const dpOk =
    result.bellDelaware.deltaPShellKPa <= HX_SPEC_MAX_SHELL_DP &&
    result.tubeSide.deltaPTubeKPa <= HX_SPEC_MAX_TUBE_DP;
  const inSpec = thOk && dpOk;

  return (
    <div
      className="glass pointer-events-auto hidden h-[40px] shrink-0 items-center gap-2 rounded-full px-2.5 font-mono text-[10.5px] lg:flex"
      style={{ color: C.textPrimary }}
    >
      {viewingBaseline && (
        <span
          className="rounded-full px-2 py-0.5 text-[9.5px] font-extrabold tracking-wider"
          style={{ backgroundColor: C.chipBg, color: C.chipText }}
        >
          BASELINE
        </span>
      )}
      <span>
        <i className="italic">T</i>
        <sub className="text-[0.74em]">h,out</sub>{' '}
        <strong style={{ color: thOk ? C.textPrimary : C.statusError }}>{result.tHotOutC.toFixed(1)}°C</strong>
      </span>
      <span>
        <i className="italic">Q</i> <strong>{result.dutyMW.toFixed(2)} MW</strong>
      </span>
      <span className="hidden 2xl:inline">
        <i className="italic">U</i>
        <sub className="text-[0.74em]">o</sub> <strong>{result.uOverallWm2K.toFixed(0)}</strong>
      </span>
      <span className="hidden 2xl:inline">
        Δ<i className="italic">P</i>
        <sub className="text-[0.74em]">s</sub>/Δ<i className="italic">P</i>
        <sub className="text-[0.74em]">t</sub>{' '}
        <strong>
          {result.bellDelaware.deltaPShellKPa.toFixed(1)}/{result.tubeSide.deltaPTubeKPa.toFixed(1)} kPa
        </strong>
      </span>
      {inSpec ? (
        <span className="flex items-center gap-1 font-bold" style={{ color: C.statusSuccess }}>
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          In spec
        </span>
      ) : (
        <span className="flex items-center gap-1 font-bold" style={{ color: C.statusWarning }}>
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          {thOk ? 'High ΔP' : 'Off spec'}
        </span>
      )}
    </div>
  );
}

export function HeatExchangerLabArena() {
  const searchParams = useSearchParams();
  const initialMode = parseInitialMode(searchParams.get('mode'));
  const { isMobile, isConstrained } = useDeviceGraphicsProfile();

  const [mode, setMode] = useState<ArenaMode>(initialMode);
  const [drawerOverride, setDrawerOverride] = useState<boolean | null>(null);
  const [workbenchTab, setWorkbenchTab] = useState<HxWorkbenchTab>('operate');
  const [lowPowerOverride, setLowPowerOverride] = useState<boolean | null>(null);
  const drawerOpen = drawerOverride ?? !isMobile;
  const lowPower = lowPowerOverride ?? isConstrained;

  const [input, setInput] = useState<HeatExchangerInput>(BASELINE_HX_INPUT);
  const [baselineInput, setBaselineInput] = useState<HeatExchangerInput | null>(null);
  const [viewingBaseline, setViewingBaseline] = useState(false);

  const [shellMode, setShellMode] = useState<ShellMode>('assembled');
  const [colorMode, setColorMode] = useState<ColorMode3D>('temperature');
  const [overlays, setOverlays] = useState<StageOverlays3D>(DEFAULT_OVERLAYS_3D);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [activePresetId, setActivePresetId] = useState('overview');
  const [useTargetCamera, setUseTargetCamera] = useState(false);
  const [focusNonce, setFocusNonce] = useState(0);

  const [focusedProvenanceId, setFocusedProvenanceId] = useState<string | null>(null);
  const [chapterIndex, setChapterIndex] = useState(0);

  const [pendingGibbsPrompt, setPendingGibbsPrompt] = useState<PendingGibbsPrompt | null>(null);
  const [aiHighlightedFields, setAiHighlightedFields] = useState<Set<keyof HeatExchangerInput>>(
    () => new Set(),
  );
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [liveCaptionVisible, setLiveCaptionVisible] = useState(false);
  const [bargeInDismissed, setBargeInDismissed] = useState(false);

  const inputRef = useRef(input);
  const isMobileRef = useRef(isMobile);
  const animRafRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    inputRef.current = input;
    isMobileRef.current = isMobile;
  });

  useEffect(() => {
    return () => {
      if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
      if (highlightTimerRef.current !== null) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const persistentReady = usePersistentStageReady();
  const [stageReadyLocal, setStageReadyLocal] = useState(() => persistentReady);
  const stageReady = stageReadyLocal || persistentReady;

  const activeInput = viewingBaseline && baselineInput ? baselineInput : input;
  const deferredInput = useDeferredValue(activeInput);
  const liveResult = useMemo(() => solveHeatExchanger(activeInput), [activeInput]);
  const probe = useSpatialProbe(liveResult, sampleHeatExchangerProbe);
  const { clear: clearProbe } = probe;
  const chartResult = useMemo(() => solveHeatExchanger(deferredInput), [deferredInput]);
  const baselineResult = useMemo(
    () => (baselineInput ? solveHeatExchanger(baselineInput) : null),
    [baselineInput],
  );

  const cameraPresets = useMemo(() => getHeatExchangerPresets(), []);
  const hxState = useMemo(() => resultToHx3dState(liveResult), [liveResult]);
  const selectedRecord = useMemo(
    () => getHxComponentRecord(selectedPartId, liveResult),
    [selectedPartId, liveResult],
  );
  const spatialTargets = useMemo(
    () =>
      buildHeatExchangerSpatialTargets({
        baffleCount: activeInput.baffleCount,
        tubePasses: liveResult.tubeSide.effectivePasses,
        explode: overlays.explode,
      }),
    [activeInput.baffleCount, liveResult.tubeSide.effectivePasses, overlays.explode],
  );

  const animateInputsTo = useCallback((target: HeatExchangerInput) => {
    if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
    const start = { ...inputRef.current };
    const t0 = performance.now();
    const dur = 680;
    const numericFields = [
      'mHotKgS',
      'tHotInC',
      'mColdKgS',
      'tColdInC',
      'foulingFactor',
      'baffleCount',
      'baffleCutPct',
      'pluggedTubePct',
    ] as const;

    const changed = new Set<keyof HeatExchangerInput>();
    numericFields.forEach((f) => {
      if (Math.abs(target[f] - start[f]) > 1e-7) changed.add(f);
    });
    if (target.flowArrangement !== start.flowArrangement) changed.add('flowArrangement');
    if (target.tubePasses !== start.tubePasses) changed.add('tubePasses');
    setAiHighlightedFields(changed);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setAiHighlightedFields(new Set()), 2200);

    const step = (now: number) => {
      const u = glideShare(now, t0, dur);
      const ease = 1 - Math.pow(1 - u, 3);
      setInput({
        mHotKgS: start.mHotKgS + (target.mHotKgS - start.mHotKgS) * ease,
        tHotInC: start.tHotInC + (target.tHotInC - start.tHotInC) * ease,
        mColdKgS: start.mColdKgS + (target.mColdKgS - start.mColdKgS) * ease,
        tColdInC: start.tColdInC + (target.tColdInC - start.tColdInC) * ease,
        foulingFactor: start.foulingFactor + (target.foulingFactor - start.foulingFactor) * ease,
        baffleCount: Math.round(start.baffleCount + (target.baffleCount - start.baffleCount) * ease),
        baffleCutPct: start.baffleCutPct + (target.baffleCutPct - start.baffleCutPct) * ease,
        pluggedTubePct: start.pluggedTubePct + (target.pluggedTubePct - start.pluggedTubePct) * ease,
        flowArrangement: u >= 0.5 ? target.flowArrangement : start.flowArrangement,
        tubePasses: u >= 0.5 ? target.tubePasses : start.tubePasses,
      });
      if (u < 1) {
        animRafRef.current = requestAnimationFrame(step);
      } else {
        setInput(target);
        animRafRef.current = null;
      }
    };
    animRafRef.current = requestAnimationFrame(step);
  }, []);

  const overview = useLabOverview(HEAT_EXCHANGER_OVERVIEW, {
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
    showView: (presetId) => {
      setUseTargetCamera(false);
      setActivePresetId(presetId);
      setFocusNonce((n) => n + 1);
      setSelectedPartId(null);
      setInspectorOpen(false);
    },
    closeWorkbench: () => setDrawerOverride(false),
    bumpFocus: () => setFocusNonce((n) => n + 1),
    enterLab: () => setMode('lab'),
  });
  // The callbacks are stable; the object is not, so memos depend on these and never on `overview`.
  const {
    ownsBeat: overviewOwnsBeat,
    applyBeat: applyOverviewBeat,
    clearShown: clearOverviewShown,
    end: endOverview,
    handleGibbsAction: handleOverviewAction,
    labelsFor: overviewLabelsFor,
  } = overview;
  const cameraPartId = overview.lookAtPartId ?? selectedPartId;
  const focusTarget = useMemo(() => spatialTargets.find((t) => t.id === cameraPartId) ?? null, [cameraPartId, spatialTargets]);
  const stageLabels = useMemo(() => overviewLabelsFor(liveResult, spatialTargets), [liveResult, overviewLabelsFor, spatialTargets]);

  const applyDirectorBeat = useCallback(
    ({ beat, resolvedInput }: { beat: HxDirectorBeat; resolvedInput: HeatExchangerInput }) => {
      if (overviewOwnsBeat(beat)) {
        applyOverviewBeat({ beat, resolvedInput });
        return;
      }
      setViewingBaseline(false);
      animateInputsTo(resolvedInput);
      if (beat.shellMode) setShellMode(beat.shellMode);
      if (beat.colorMode) setColorMode(beat.colorMode);
      if (
        beat.workbenchTab === 'operate' ||
        beat.workbenchTab === 'profile' ||
        beat.workbenchTab === 'hydraulics' ||
        beat.workbenchTab === 'provenance'
      ) {
        setWorkbenchTab(beat.workbenchTab);
      }
      if (beat.overlays) {
        setOverlays((prev) => ({
          ...prev,
          flowPath: beat.overlays?.flowPath ?? prev.flowPath,
          heatPath: beat.overlays?.heatPath ?? prev.heatPath,
          explode: beat.overlays?.explode ?? prev.explode,
          ghost: beat.viewMode === 'ghost',
          isolate: beat.viewMode === 'isolate',
        }));
      } else {
        setOverlays((prev) => ({
          ...prev,
          ghost: beat.viewMode === 'ghost',
          isolate: beat.viewMode === 'isolate',
        }));
      }

      if (beat.targetPartId !== undefined) {
        setSelectedPartId(beat.targetPartId);
        // Never open inspector sheet on mobile during Guided Lab beats so Netflix captions remain clear
        setInspectorOpen(Boolean(beat.targetPartId) && !isMobileRef.current);
        setUseTargetCamera(!beat.cameraPreset && Boolean(beat.targetPartId));
        if (beat.cameraPreset) setActivePresetId(beat.cameraPreset);
        setFocusNonce((n) => n + 1);
      } else if (beat.cameraPreset) {
        setUseTargetCamera(false);
        setActivePresetId(beat.cameraPreset);
        setFocusNonce((n) => n + 1);
      }
    },
    [animateInputsTo, applyOverviewBeat, overviewOwnsBeat],
  );

  const director = useDirectorEngine<HeatExchangerInput, HeatExchangerResult>({
    manifest: guideAudioManifest,
    solve: solveHeatExchanger,
    getCurrentInput: () => inputRef.current,
    onApplyBeat: applyDirectorBeat,
    muted: voiceMuted,
    onComplete: overview.handleComplete,
    onSpotlight: overview.handleSpotlight,
  });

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

    setSelectedPartId(null);
    setInspectorOpen(false);
    setOverlays((prev) => ({
      ...prev,
      explode: presetId === 'teardown' ? 0.85 : 0,
      ghost: false,
      isolate: false,
      pidTags: false,
    }));
  }, [clearOverviewShown]);

  /** Gibbs says words that are already checked: no AI, none of the day's allowance. */
  const sayByHeart = useCallback((question: string, words: string) => setPendingGibbsPrompt({ nonce: Date.now(), text: question, answer: words }), []);
  const spot = usePartSpotlight({
    lab: 'heat-exchanger',
    parts: HX_PARTS,
    result: liveResult,
    views: cameraPresets,
    targets: spatialTargets,
    mode,
    quiet: overview.phase !== 'idle' || director.status !== 'idle' || cinemaMode,
    closeWelcome: overview.phase === 'invite' ? overview.skipInvite : null,
    activeViewId: activePresetId,
    selectedPartId,
    pointedPartId: overview.lookAtPartId,
    inspectorOpen,
    shellMode,
    selectPart: handleSelectPart,
    selectView: handleSelectCameraPreset,
    setSelectedPartId,
    setInspectorOpen,
    setShellMode,
    setOverlays,
    say: sayByHeart,
  });
  const { bringBack: showMachine } = spot;
  const showWhole = useCallback(() => {
    showMachine();
    setColorMode('realistic');
    setBaselineInput(null);
    setViewingBaseline(false);
    clearProbe();
  }, [clearProbe, showMachine]);
  const keepRef = useRef<(mode: 'lab' | 'autopsy', input: typeof BASELINE_HX_INPUT) => void>(() => {});
  const fix = useFix({
    lab: 'heat-exchanger',
    set: HX_FIX,
    notes: HX_PARTS,
    partIds: FIX_PART_IDS,
    baseline: BASELINE_HX_INPUT,
    solve: solveHeatExchanger,
    mode,
    result: liveResult,
    applyInput: animateInputsTo,
    keepMachine: (next) => keepRef.current('autopsy', next),
    showWhole,
    setWorkbenchOpen: setDrawerOverride,
    say: sayByHeart,
  });
  const { openCase: openFixCase } = fix;
  const keepMachine = useModeMachine({
    mode,
    busy: overview.holdsScreen || director.status !== 'idle',
    caseOpen: Boolean(fix.open),
    input,
    baseline: BASELINE_HX_INPUT,
    applyInput: animateInputsTo,
  });
  useEffect(() => {
    keepRef.current = keepMachine;
  }, [keepMachine]);
  const prove = useProve({
    lab: 'heat-exchanger',
    items: HX_PROVE,
    mode,
    stageReady,
    storyOn: overview.holdsScreen,
    baseline: BASELINE_HX_INPUT,
    input,
    result: liveResult,
    solve: solveHeatExchanger,
    applyInput: (next) => {
      setViewingBaseline(false);
      animateInputsTo(next);
    },
    showView: (viewId) => {
      spot.bringBack();
      setUseTargetCamera(false);
      setActivePresetId(viewId);
      setFocusNonce((n) => n + 1);
    },
    setWorkbenchOpen: setDrawerOverride,
  });

  const { bringBack } = spot;
  const handleModeChange = useCallback(
    (nextMode: ArenaMode) => {
      endOverview();
      director.stop();
      bringBack();
      setCinemaMode(false);
      setMode(nextMode);
      setDrawerOverride(true);
      setViewingBaseline(false);
      if (nextMode === 'autopsy' || nextMode === 'guide' || nextMode === 'quiz') {
        setWorkbenchTab('operate');
      }
    },
    [bringBack, director],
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

  const handlePlayGuidedLab = useCallback(
    (chapter: HxGuideChapter, startBeatIdx = 0) => {
      endOverview();
      const idx = Math.max(0, chapter.number - 1);
      setChapterIndex(idx);
      setMode('guide');
      setBargeInDismissed(false);
      if (isMobileRef.current) {
        setDrawerOverride(false);
        setInspectorOpen(false);
      }
      const script = getHxDirectorScriptForChapter(chapter.id);
      if (script) {
        director.playScript(script, startBeatIdx);
      }
    },
    [director],
  );

  const handleAskGibbs = useCallback((prompt: string) => {
    setPendingGibbsPrompt({ nonce: Date.now(), text: prompt });
  }, []);

  const handleMissionStart = useCallback(() => setViewingBaseline(false), []);
  const missions = useMissions({
    missions: HX_MISSIONS,
    baseline: BASELINE_HX_INPUT,
    input,
    solve: solveHeatExchanger,
    applyInput: animateInputsTo,
    enabled: mode === 'lab' && !cinemaMode && !overview.holdsScreen,
    onStart: handleMissionStart,
  });

  const handleExecuteGibbsAction = useCallback(
    (act: HxGibbsClientAction) => {
      if (handleOverviewAction(act, director)) return;
      if (act.kind === 'update_sliders') {
        if (act.pinBaselineFirst && !baselineInput) {
          setBaselineInput(act.prevInput);
        }
        setViewingBaseline(false);
        animateInputsTo(act.nextInput);
        return;
      }
      if (act.kind === 'viewport') {
        if (act.shellMode) setShellMode(act.shellMode);
        if (act.colorMode) setColorMode(act.colorMode);
        if (act.workbenchTab) setWorkbenchTab(act.workbenchTab);
        if (act.focusedProvenanceId) setFocusedProvenanceId(act.focusedProvenanceId);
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
        setOverlays((prev) => ({
          ...prev,
          flowPath: act.flowPath ?? prev.flowPath,
          heatPath: act.heatPath ?? prev.heatPath,
          isolate: act.isolate ?? prev.isolate,
          ghost: act.ghost ?? prev.ghost,
          pidTags: act.pidTags ?? prev.pidTags,
          explode: act.explode ?? prev.explode,
        }));
        if (act.selectPartId !== undefined) {
          setSelectedPartId(act.selectPartId);
          setInspectorOpen(act.inspectorOpen ?? (Boolean(act.selectPartId) && !isMobileRef.current));
          setUseTargetCamera(!act.cameraPreset && Boolean(act.selectPartId));
          setFocusNonce((n) => n + 1);
        } else if (act.inspectorOpen !== undefined) {
          setInspectorOpen(act.inspectorOpen);
        }
        if (act.cameraPreset) {
          setUseTargetCamera(false);
          setActivePresetId(act.cameraPreset);
          setFocusNonce((n) => n + 1);
        }
        return;
      }
      if (act.kind === 'navigate_mode') {
        director.stop();
        bringBack();
        setMode(act.mode);
        setDrawerOverride(true);
        if (act.resetToBaseline) animateInputsTo(BASELINE_HX_INPUT);
        if (act.autopsyCaseId) {
          openFixCase(act.autopsyCaseId);
        }
        return;
      }
      if (act.kind === 'run_demo') {
        const script = buildHxLiveDemoScript(act.demoTitle, act.beats, inputRef.current);
        if (isMobileRef.current) {
          setDrawerOverride(false);
          setInspectorOpen(false);
        }
        director.playScript(script, 0);
      }
    },
    [animateInputsTo, baselineInput, bringBack, director, handleOverviewAction],
  );

  const walkthroughStep = walkthroughStepOf(director);
  const gibbsContext: HxGibbsUiContext = useMemo(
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
      prove: prove.forGibbs ?? fix.forGibbs,
      chapterIndex,
      activeAutopsyId: fix.phase === 'looking' ? null : (fix.open?.id ?? null),
      revealedClueCount: 0,
      autopsySolved: fix.phase === 'done' || fix.phase === 'mending',
      activeDirectorBeat:
        director.script && director.activeBeat && director.status !== 'idle'
          ? {
              scriptId: director.script.id,
              chapterTitle: director.script.title,
              beatIndex: director.beatIndex,
              totalBeats: director.totalBeats,
              beatTitle: director.activeBeat.title,
            }
          : null,
      cinemaMode,
      walkthroughStep,
    }),
    [
      probe.gibbsProbes,
      prove.forGibbs,
      fix.open,
      fix.phase,
      fix.forGibbs,
      activePresetId,
      baselineInput,
      chapterIndex,
      cinemaMode,
      colorMode,
      director.activeBeat,
      director.beatIndex,
      director.script,
      director.status,
      director.totalBeats,
      drawerOpen,
      input,
      inspectorOpen,
      mode,
      overlays,
      selectedPartId,
      shellMode,
      viewingBaseline,
      walkthroughStep,
      workbenchTab,
    ],
  );

  const directorOverlayVisible =
    director.status !== 'idle' && Boolean(director.script && director.activeBeat) && !liveCaptionVisible;

  const pausedDirectorSummary =
    director.pausedByBargeIn && !bargeInDismissed && director.script && director.status === 'paused'
      ? {
          title: director.script.title,
          beatIndex: director.beatIndex,
          totalBeats: director.totalBeats,
        }
      : null;

  const captionSlot = directorOverlayVisible ? (
    <CinematicCaptionOverlay
      variant="director"
      scriptTitle={director.script!.title}
      chapterLabel={captionLabel(director.script!)}
      beatTitle={director.activeBeat!.title}
      beatIndex={director.beatIndex}
      totalBeats={director.totalBeats}
      status={director.status}
      hasAudio={director.hasAudio}
      muted={voiceMuted}
      captionsEnabled={director.captionsEnabled}
      activeCue={director.activeCue}
      registerProgressBar={director.registerProgressBar}
      onTogglePlayPause={() => (director.status === 'playing' ? director.pause(false) : director.resume())}
      onPrevBeat={director.prevBeat}
      onNextBeat={director.nextBeat}
      onReplay={director.replay}
      onToggleCaptions={director.toggleCaptions}
      onStop={director.stop}
    />
  ) : undefined;

  const phaseLegendSlot = overlays.flowPath ? (
    <div
      className="glass pointer-events-auto flex flex-wrap items-center justify-center gap-3 rounded-full px-3 py-1 font-mono text-[9.5px] font-bold"
      style={{ color: C.textPrimary }}
    >
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full bg-orange-500" />
        Hot toluene, round the tubes
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full bg-sky-400" />
        Cooling water, inside the tubes
      </span>
      {hxState.bypassFraction > 0.22 && (
        <span className="inline-flex items-center gap-1.5" style={{ color: C.statusWarning }}>
          <span className="h-2 w-2 rounded-full bg-yellow-400" />
          Baffle Bypass Leak
        </span>
      )}
    </div>
  ) : undefined;

  return (
    <>
      <EquipmentArenaShell
        holdTour={overview.holdsScreen}
        ask={{ lab: 'heat-exchanger', busy: director.status !== 'idle' || (Boolean(fix.open) && fix.phase !== 'done') }}
        storyPlaying={overview.playing}
        storyMode={overview.watching ? (director.pausedByBargeIn ? 'asking' : 'watching') : null}
        overviewSlot={
          <LabOverviewLayer
            overview={HEAT_EXCHANGER_OVERVIEW}
            ctl={overview}
            director={director}
            drawerOpen={drawerOpen}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            canReplay={stageReady && mode === 'lab' && director.status === 'idle' && !cinemaMode && !spot.card}
          />
        }
        missions={
          mode === 'lab'
            ? {
                done: missions.doneCount,
                total: missions.total,
                open: missions.open,
                onToggle: missions.toggle,
                onStart: missions.show,
                panel: (
                  <MissionPanel ctl={missions} result={liveResult} onAskGibbs={handleAskGibbs} />
                ),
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
              probe.count >= 2
                ? 'Why are my two probe readings different?'
                : 'What does my probe reading tell me about this spot?',
            ),
          hint: 'Click along E-100 to read the hot and cold sides at that spot.',
        }}
        stageSlot={
          <div className="absolute inset-0">
            <PersistentStageViewport
              probeMode={probe.active && !fix.mystery}
              probePins={probe.pins}
              onProbeEvent={probe.onProbeEvent}
              model={SHELL_AND_TUBE_MODEL_ENTRY}
              shellMode={shellMode}
              colorMode={colorMode}
              hxState={hxState}
              overlays={overlays}
              lowPower={lowPower}
              onReady={() => setStageReadyLocal(true)}
              cameraPresets={cameraPresets}
              activePresetId={activePresetId}
              focusNonce={focusNonce}
              selectedPartId={selectedPartId}
              focusTarget={focusTarget}
              storyFrame={overview.watching}
              highlightedPartId={overview.highlightedPartId}
              stageLabels={stageLabels}
              litPartIds={overview.litPartIds ?? (overview.highlightedPartId ? null : spot.litPartIds)}
              askPart={spot.askPart}
              dockCard={spot.card ? 'part' : prove.active ? 'prove' : null}
              useTargetCamera={useTargetCamera || Boolean(overview.lookAtPartId)}
              spatialTargets={spatialTargets}
              onPartSelect={spot.pickPart}
              drawerOffsetPx={drawerOpen ? 360 : 0}
              inspectorOpen={inspectorOpen}
              frameContentAspect={2.0}
              frameLongAxis="z"
              cinemaMode={cinemaMode}
            />
            {!stageReady && <StageLoader visible label="Warming up the heat exchanger..." />}
          </div>
        }
        headerProps={{
          mode,
          onModeChange: handleModeChange,
          equipmentTag: 'E-100 · Shell & Tube',
          telemetrySlot: <HeatExchangerTelemetryStrip result={liveResult} viewingBaseline={viewingBaseline} />,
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
          drawerBadgeText:
            liveResult.warnings.length > 0 ? String(liveResult.warnings.length) : null,
          drawerBadgeTone: liveResult.warnings.length > 0 ? 'warning' : 'chip',
          onOpenFeedback: () => setFeedbackOpen(true),
        }}
        principleAidsProps={{
          shellMode,
          onShellModeChange: setShellMode,
          colorMode,
          onColorModeChange: setColorMode,
          colorModeOptions: HX_COLOR_OPTIONS,
          teardownConfig: HX_TEARDOWN_CONFIG,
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
          <HeatExchangerWorkbench
            open={drawerOpen}
            onClose={() => setDrawerOverride(false)}
            mode={mode}
            tab={workbenchTab}
            onTabChange={setWorkbenchTab}
            input={input}
            onInputChange={(next) => {
              trackOnce('control_moved', { lab: 'heat-exchanger' });
              setViewingBaseline(false);
              setInput(next);
            }}
            aiHighlightedFields={aiHighlightedFields}
            onResetToBaseline={() => {
              setViewingBaseline(false);
              animateInputsTo(BASELINE_HX_INPUT);
            }}
            result={chartResult}
            baselineInput={baselineInput}
            baselineResult={baselineResult}
            onPinBaseline={() => setBaselineInput(input)}
            onClearBaseline={() => {
              setBaselineInput(null);
              setViewingBaseline(false);
            }}
            onSelectStagePart={handleSelectPart}
            focusedProvenanceId={focusedProvenanceId}
            onOpenProvenance={(pid) => {
              setFocusedProvenanceId(pid);
              setWorkbenchTab('provenance');
              setDrawerOverride(true);
            }}
            onAskGibbs={handleAskGibbs}
            chapterIndex={chapterIndex}
            onSelectChapter={(idx, ch) => {
              setChapterIndex(idx);
              setViewingBaseline(false);
              setShellMode(ch.shellMode);
              setColorMode(ch.colorMode);
              setWorkbenchTab(ch.workbenchTab);
              setOverlays((p) => ({
                ...p,
                flowPath: ch.flowPath,
                heatPath: ch.heatPath,
                explode: ch.explode,
              }));
              animateInputsTo({ ...BASELINE_HX_INPUT, ...ch.suggestedInput });
              handleSelectPart(ch.targetPartId);
            }}
            directorStatus={director.status}
            directorScriptId={director.script?.id ?? null}
            directorBeatIndex={director.beatIndex}
            directorHasAudio={director.hasAudio}
            onPlayGuidedLab={handlePlayGuidedLab}
            onPauseGuidedLab={() => director.pause(false)}
            onResumeGuidedLab={director.resume}
            modeSlot={fix.active ? <FixRepair fix={fix} result={liveResult} /> : undefined}
          />
          )
        }
        inspectorSlot={
          <HeatExchangerInspector
            record={selectedRecord}
            open={inspectorOpen}
            onClose={spot.closeInspector}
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
        captionSlot={overview.playing ? undefined : captionSlot}
        phaseLegendSlot={phaseLegendSlot}
        copilotSlot={
          <GibbsVoiceBar<HxGibbsUiContext, HxGibbsClientAction>
            equipment="heat-exchanger"
            context={gibbsContext}
            pendingPrompt={pendingGibbsPrompt}
            askable={() => askableParts(spatialTargets, HX_PARTS, liveResult)}
            onExecuteAction={handleExecuteGibbsAction}
            onFocusPart={handleSelectPart}
            onOpenProvenance={(pid) => {
              setFocusedProvenanceId(pid);
              setWorkbenchTab('provenance');
              setDrawerOverride(true);
            }}
            provenanceEntries={provenanceCatalog.entries}
            quickChipsByMode={HX_QUICK_CHIPS}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            onBargeIn={() => director.pause(true)}
            pausedDirectorInfo={pausedDirectorSummary}
            onResumeDirector={() => {
              setBargeInDismissed(false);
              director.resume();
            }}
            onDismissPausedDirector={() => setBargeInDismissed(true)}
            onLiveCaptionVisibilityChange={setLiveCaptionVisible}
          />
        }
        handsOn={prove.onJob && drawerOpen}
        partCard={
          fix.mystery && spot.card ? (
            <FixPartCard fix={fix} part={spot.card} onClose={spot.bringBack} />
          ) : spot.card ? (
            <PartCard spot={spot} alone={overlays.isolate} />
          ) : prove.active ? (
            <ProveCard prove={prove} result={liveResult} controlsOpen={drawerOpen} onHearWhy={sayByHeart} />
          ) : fix.active && !drawerOpen && !overview.holdsScreen ? (
            <FixBar fix={fix} />
          ) : null
        }
        cameraPresets={cameraPresets}
        activePresetId={spot.pressedViewId}
        onSelectPreset={spot.pickView}
      />

      <FeedbackModal
        isOpen={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        equipmentTag="E-100"
      />
    </>
  );
}
