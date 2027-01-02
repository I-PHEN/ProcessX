'use client';

import { askableParts } from '@/lib/gibbs/showParts';
import { MissionPanel } from '@/components/arena/MissionPanel';
import { FixBar, FixPanel, FixPartCard, FixRepair } from '@/components/arena/FixPanel';
import { PartCard } from '@/components/arena/PartCard';
import { CSTR_FIX } from '@/data/cstr/fix';
import { trackOnce } from '@/lib/analytics/track';
import { useModeMachine } from '@/lib/arena/modeMachine';
import { useFix } from '@/lib/fix/useFix';
import { ProveCard } from '@/components/arena/ProveCard';
import { CSTR_PROVE } from '@/data/cstr/prove';
import { useProve } from '@/lib/prove/useProve';
import { usePartSpotlight } from '@/lib/arena/usePartSpotlight';
import { CSTR_MISSIONS } from '@/lib/missions/catalog';
import { useMissions } from '@/lib/missions/useMissions';
import { CSTR_PROBE_VOLUME, sampleCstrProbe } from '@/lib/cstr/probe';
import { useSpatialProbe } from '@/lib/three/useSpatialProbe';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Flame } from 'lucide-react';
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
  buildCstrLiveDemoScript,
  getCstrDirectorScriptForChapter,
  type CstrDirectorBeat,
} from '@/data/cstr/director-scripts';
import guideAudioManifestJson from '@/data/cstr/guide-audio-manifest.json';
import { CSTR_OVERVIEW } from '@/data/cstr/overview';
import overviewAudioManifestJson from '@/data/cstr/overview-audio-manifest.json';
import { CSTR_PARTS } from '@/data/cstr/partNotes';
import provenanceCatalogJson from '@/data/cstr/provenance.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { captionLabel } from '@/lib/arena/modes';
import type { ArenaColorOption, ArenaMode, ArenaTeardownConfig } from '@/lib/arena/types';
import { useDirectorEngine } from '@/lib/arena/useDirectorEngine';
import { useLabOverview, walkthroughStepOf } from '@/lib/arena/useLabOverview';
import { CSTR_SPEC_MAX_TEMP, CSTR_SPEC_MIN_CONV, CSTR_SPEC_MIN_TEMP } from '@/lib/cstr/compare';
import type { CstrGibbsClientAction, CstrGibbsUiContext } from '@/lib/cstr/gibbs';
import {
  getCstrComponentRecord,
  resultToCstr3dState,
} from '@/lib/cstr/knowledge';
import { getCstrPresets } from '@/lib/cstr/presets';
import {
  BASELINE_CSTR_INPUT,
  type CstrDynamicPoint,
  type CstrDynamicState,
  type CstrGuideChapter,
  type CstrInput,
  type CstrProvenanceCatalog,
  type CstrResult,
} from '@/lib/cstr/schema';
import {
  buildResultFromDynamicState,
  coolantFlowToValveOpening,
  createDynamicStateFromResult,
  simulateTransientPreview,
  solveCstrSteadyState,
  stepCstrDynamic,
} from '@/lib/cstr/solver';
import { C } from '@/lib/design/tokens';
import { cstrResultToAudioParams } from '@/lib/audio/physicsAudioParams';
import { usePhysicsAudio } from '@/lib/audio/usePhysicsAudio';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import { glideShare } from '@/lib/three/framePace';
import { buildCstrSpatialTargets } from '@/lib/three/spatialRegistry';
import {
  CSTR_MODEL_ENTRY,
  DEFAULT_OVERLAYS_3D,
  type ColorMode3D,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import { CstrInspector } from './CstrInspector';
import { CstrWorkbench, type CstrWorkbenchTab } from './CstrWorkbench';

const guideAudioManifest: GuideAudioManifest = {
  ...(guideAudioManifestJson as GuideAudioManifest),
  beats: { ...(guideAudioManifestJson as GuideAudioManifest).beats, ...(overviewAudioManifestJson as GuideAudioManifest).beats },
};
const provenanceCatalog = provenanceCatalogJson as CstrProvenanceCatalog;

const CSTR_COLOR_OPTIONS: ArenaColorOption[] = [
  { id: 'realistic', label: 'Real' },
  { id: 'temperature', label: 'Temperature' },
  { id: 'conversion', label: 'Conversion' },
  { id: 'fouling', label: 'Fouling' },
];

const CSTR_TEARDOWN_CONFIG: ArenaTeardownConfig = {
  title: 'Take apart',
  stages: [
    { maxProgress: 0.05, label: 'Assembled' },
    { maxProgress: 0.38, label: 'Stage 1: Platform & Skids' },
    { maxProgress: 0.72, label: 'Stage 2: Top Head & Jacket' },
    { maxProgress: 1.0, label: 'Stage 3: Internals & Baffles' },
  ],
  presets: [
    { label: 'Closed', value: 0 },
    { label: 'Jacket off', value: 0.55 },
    { label: 'All apart', value: 1.0 },
  ],
};

const CSTR_QUICK_CHIPS: Record<ArenaMode, string[]> = {
  guide: ['Start 3-stage CAD teardown', 'Show me the Rankine vortex', 'Explain PSV-100 relief'],
  lab: ['Remove wall baffles at 200 RPM', 'Simulate coolant loss runaway', 'Switch to Auto PID 75 °C'],
  autopsy: ['Give me a diagnostic clue', 'Focus 3D on prime suspect', 'Compare against baseline'],
  quiz: ['Give me a hint without spoiling', 'Ask me a bonus question'],
};

/** Parts that can be checked in Fix, on the machine as designed. */
const FIX_PART_IDS = buildCstrSpatialTargets({ explode: 0 }).map((t) => t.id);

function parseInitialMode(raw: string | null): ArenaMode {
  if (raw === 'guide' || raw === 'lab' || raw === 'autopsy' || raw === 'quiz') {
    return raw;
  }
  return 'lab';
}

function CstrTelemetryStrip({
  result,
  viewingBaseline,
  dynamicMode,
}: {
  result: CstrResult;
  viewingBaseline: boolean;
  dynamicMode: boolean;
}) {
  const tempOk = result.tempC >= CSTR_SPEC_MIN_TEMP && result.tempC <= CSTR_SPEC_MAX_TEMP;
  const convOk = result.conversion >= CSTR_SPEC_MIN_CONV;

  let badgeLabel = 'In spec';
  let badgeColor: string = C.statusSuccess;
  if (result.safety.regime === 'relief_venting') {
    badgeLabel = 'Relief venting';
    badgeColor = C.statusError;
  } else if (result.safety.regime === 'boiling') {
    badgeLabel = 'Boiling';
    badgeColor = C.statusError;
  } else if (result.safety.regime === 'runaway') {
    badgeLabel = 'Runaway';
    badgeColor = C.statusError;
  } else if (result.safety.regime === 'extinguished') {
    badgeLabel = 'Extinguished';
    badgeColor = '#38bdf8';
  } else if (!result.inSpec) {
    badgeLabel = result.safety.regime === 'elevated' ? 'Elevated' : 'Off spec';
    badgeColor = C.statusWarning;
  }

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
      {dynamicMode && (
        <span
          className="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider"
          style={{ backgroundColor: 'rgba(245,158,11,0.18)', color: C.accentPrimary }}
        >
          ODE
        </span>
      )}
      <span>
        <i className="italic">T</i>{' '}
        <strong style={{ color: tempOk ? C.textPrimary : C.statusError }}>{result.tempC.toFixed(1)}°C</strong>
      </span>
      <span>
        <i className="italic">X</i>
        <sub className="text-[0.74em]">A</sub>{' '}
        <strong style={{ color: convOk ? C.textPrimary : C.statusWarning }}>{(result.conversion * 100).toFixed(1)}%</strong>
      </span>
      <span className="hidden 2xl:inline">
        <i className="italic">P</i> <strong>{result.safety.vesselPressureBar.toFixed(2)} bar</strong>
      </span>
      <span className="hidden 2xl:inline">
        {result.actualRpm.toFixed(0)} RPM · <i className="italic">Q</i>
        <sub className="text-[0.74em]">j</sub> <strong>{result.qJacketKW.toFixed(0)} kW</strong>
      </span>
      <span className="flex items-center gap-1 font-bold" style={{ color: badgeColor }}>
        {result.inSpec ? (
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        ) : result.safety.regime === 'relief_venting' || result.safety.regime === 'runaway' ? (
          <Flame className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {badgeLabel}
      </span>
    </div>
  );
}

export function CstrLabArena() {
  const searchParams = useSearchParams();
  const initialMode = parseInitialMode(searchParams.get('mode'));
  const { isMobile, isConstrained } = useDeviceGraphicsProfile();

  const [mode, setMode] = useState<ArenaMode>(initialMode);
  const [drawerOverride, setDrawerOverride] = useState<boolean | null>(null);
  const [workbenchTab, setWorkbenchTab] = useState<CstrWorkbenchTab>('operate');
  const [lowPowerOverride, setLowPowerOverride] = useState<boolean | null>(null);
  const drawerOpen = drawerOverride ?? !isMobile;
  const lowPower = lowPowerOverride ?? isConstrained;

  const [input, setInput] = useState<CstrInput>(BASELINE_CSTR_INPUT);
  const [baselineInput, setBaselineInput] = useState<CstrInput | null>(null);
  const [viewingBaseline, setViewingBaseline] = useState(false);

  // Dual Steady-State / Real-Time Dynamic RK4 ODE State
  const [dynamicMode, setDynamicMode] = useState(false);
  const [dynamicPlaying, setDynamicPlaying] = useState(true);
  const [simSpeed, setSimSpeed] = useState(30);
  const [dynSnapshot, setDynSnapshot] = useState<CstrDynamicState | null>(null);
  const [trendHistory, setTrendHistory] = useState<CstrDynamicPoint[]>([]);
  const dynStateRef = useRef<CstrDynamicState | null>(null);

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
  const [chapterIndex, setChapterIndex] = useState(0);

  const [pendingGibbsPrompt, setPendingGibbsPrompt] = useState<PendingGibbsPrompt | null>(null);
  const [aiHighlightedFields, setAiHighlightedFields] = useState<Set<keyof CstrInput>>(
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

  const steadyResult = useMemo(() => solveCstrSteadyState(activeInput), [activeInput]);
  const liveResult = useMemo(() => {
    if (dynamicMode && dynSnapshot && !viewingBaseline) {
      return buildResultFromDynamicState(dynSnapshot, activeInput);
    }
    return steadyResult;
  }, [dynamicMode, dynSnapshot, viewingBaseline, activeInput, steadyResult]);
  const physicsAudioParams = useMemo(() => cstrResultToAudioParams(liveResult), [liveResult]);
  const physicsAudio = usePhysicsAudio(physicsAudioParams);

  const chartResult = useMemo(() => {
    if (dynamicMode && dynSnapshot && !viewingBaseline) {
      return liveResult;
    }
    return solveCstrSteadyState(deferredInput);
  }, [dynamicMode, dynSnapshot, viewingBaseline, liveResult, deferredInput]);

  const baselineResult = useMemo(
    () => (baselineInput ? solveCstrSteadyState(baselineInput) : null),
    [baselineInput],
  );
  const probe = useSpatialProbe(liveResult, sampleCstrProbe);
  const { clear: clearProbe } = probe;

  const previewTrendPoints = useMemo(() => {
    if (dynamicMode) return trendHistory;
    if (workbenchTab !== 'trends') return [];
    return simulateTransientPreview(deferredInput, 1200, 20);
  }, [dynamicMode, trendHistory, workbenchTab, deferredInput]);

  // Live RK4 accumulator loop when Dynamic mode is running
  useEffect(() => {
    if (!dynamicMode || !dynamicPlaying) return;
    let rafId = 0;
    let lastMs = performance.now();
    let lastCommitMs = performance.now();
    let lastSampleSec = dynStateRef.current?.timeSec ?? 0;

    const tick = (now: number) => {
      const dtReal = Math.min(0.08, (now - lastMs) / 1000);
      lastMs = now;
      if (!dynStateRef.current) {
        dynStateRef.current = createDynamicStateFromResult(solveCstrSteadyState(inputRef.current));
      }
      const nextDyn = stepCstrDynamic(dynStateRef.current, inputRef.current, dtReal * simSpeed);
      dynStateRef.current = nextDyn;

      if (now - lastCommitMs >= 80) {
        lastCommitMs = now;
        setDynSnapshot(nextDyn);
        if (nextDyn.timeSec - lastSampleSec >= 5) {
          lastSampleSec = nextDyn.timeSec;
          const snapRes = buildResultFromDynamicState(nextDyn, inputRef.current);
          const pt: CstrDynamicPoint = {
            timeSec: nextDyn.timeSec,
            tempC: snapRes.tempC,
            jacketTempC: snapRes.jacketTempC,
            jacketOutletTempC: snapRes.jacketOutletTempC,
            conversionPct: snapRes.conversion * 100,
            pressureBar: snapRes.safety.vesselPressureBar,
            tv100Pct: snapRes.tv100OpeningPct,
          };
          setTrendHistory((prev) => [...prev.slice(-119), pt]);
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [dynamicMode, dynamicPlaying, simSpeed]);

  const startDynamicFromResult = useCallback((seedResult: CstrResult, tempPerturbC = 0) => {
    const baseDyn = createDynamicStateFromResult(seedResult);
    const seeded: CstrDynamicState =
      tempPerturbC !== 0
        ? {
            ...baseDyn,
            tempC: baseDyn.tempC + tempPerturbC,
            measuredTempC: baseDyn.tempC + tempPerturbC * 0.5,
            recentTempsC: [baseDyn.tempC + tempPerturbC],
          }
        : baseDyn;
    dynStateRef.current = seeded;
    setDynSnapshot(seeded);
    setTrendHistory([
      {
        timeSec: 0,
        tempC: seeded.tempC,
        jacketTempC: seeded.jacketTempC,
        jacketOutletTempC: seedResult.jacketOutletTempC,
        conversionPct: (1 - seeded.concMolM3 / Math.max(1, seedResult.inputs.feedConcMolM3)) * 100,
        pressureBar: seedResult.safety.vesselPressureBar,
        tv100Pct: seedResult.tv100OpeningPct,
      },
    ]);
    setDynamicMode(true);
    setDynamicPlaying(true);
  }, []);

  const handleToggleDynamicMode = useCallback(
    (next: boolean) => {
      if (next) {
        startDynamicFromResult(solveCstrSteadyState(inputRef.current), 0);
      } else {
        setDynamicMode(false);
        dynStateRef.current = null;
        setDynSnapshot(null);
      }
    },
    [startDynamicFromResult],
  );

  const handleTriggerUpset = useCallback(
    (upset: 'coolant_loss' | 'agitator_trip' | 'feed_surge' | 'reset_steady') => {
      if (upset === 'reset_steady') {
        setDynamicMode(false);
        dynStateRef.current = null;
        setDynSnapshot(null);
        setInput(BASELINE_CSTR_INPUT);
        return;
      }
      if (!dynamicMode) {
        startDynamicFromResult(solveCstrSteadyState(inputRef.current), 0);
      }
      if (upset === 'coolant_loss') {
        setInput((p) => ({
          ...p,
          controlMode: 'manual',
          feedConcMolM3: 4600,
          feedTempC: 28.0,
          coolantFlowKgS: 0.25,
        }));
      } else if (upset === 'agitator_trip') {
        setInput((p) => ({ ...p, agitatorRpm: 0 }));
      } else if (upset === 'feed_surge') {
        setInput((p) => ({ ...p, feedFlowM3s: 0.0068, feedConcMolM3: 4200 }));
      }
    },
    [dynamicMode, startDynamicFromResult],
  );

  const cameraPresets = useMemo(() => getCstrPresets(), []);
  const cstrState = useMemo(() => resultToCstr3dState(liveResult), [liveResult]);
  const selectedRecord = useMemo(
    () => getCstrComponentRecord(selectedPartId, liveResult),
    [selectedPartId, liveResult],
  );
  const spatialTargets = useMemo(
    () =>
      buildCstrSpatialTargets({
        explode: overlays.explode,
        bafflesInstalled: activeInput.bafflesInstalled,
        shellMode,
      }),
    [overlays.explode, activeInput.bafflesInstalled, shellMode],
  );

  const animateInputsTo = useCallback((target: CstrInput) => {
    if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
    const start = { ...inputRef.current };
    const t0 = performance.now();
    const dur = 640;
    const numKeys = [
      'feedFlowM3s',
      'feedConcMolM3',
      'feedTempC',
      'coolantFlowKgS',
      'coolantInletTempC',
      'agitatorRpm',
      'jacketFouling',
      'tempSetpointC',
      'pidKc',
      'pidTauISec',
    ] as const;

    const changed = new Set<keyof CstrInput>();
    numKeys.forEach((k) => {
      if (Math.abs(target[k] - start[k]) > 1e-7) changed.add(k);
    });
    if (target.bafflesInstalled !== start.bafflesInstalled) changed.add('bafflesInstalled');
    if (target.controlMode !== start.controlMode) changed.add('controlMode');
    if (target.branchPreference !== start.branchPreference) changed.add('branchPreference');
    setAiHighlightedFields(changed);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setAiHighlightedFields(new Set()), 2200);

    const step = (now: number) => {
      const u = glideShare(now, t0, dur);
      const ease = 1 - Math.pow(1 - u, 3);
      setInput({
        feedFlowM3s: start.feedFlowM3s + (target.feedFlowM3s - start.feedFlowM3s) * ease,
        feedConcMolM3: start.feedConcMolM3 + (target.feedConcMolM3 - start.feedConcMolM3) * ease,
        feedTempC: start.feedTempC + (target.feedTempC - start.feedTempC) * ease,
        coolantFlowKgS: start.coolantFlowKgS + (target.coolantFlowKgS - start.coolantFlowKgS) * ease,
        coolantInletTempC:
          start.coolantInletTempC + (target.coolantInletTempC - start.coolantInletTempC) * ease,
        agitatorRpm: Math.round(start.agitatorRpm + (target.agitatorRpm - start.agitatorRpm) * ease),
        jacketFouling: start.jacketFouling + (target.jacketFouling - start.jacketFouling) * ease,
        bafflesInstalled: u >= 0.5 ? target.bafflesInstalled : start.bafflesInstalled,
        controlMode: u >= 0.5 ? target.controlMode : start.controlMode,
        tempSetpointC: start.tempSetpointC + (target.tempSetpointC - start.tempSetpointC) * ease,
        pidKc: start.pidKc + (target.pidKc - start.pidKc) * ease,
        pidTauISec: start.pidTauISec + (target.pidTauISec - start.pidTauISec) * ease,
        branchPreference: u >= 0.5 ? target.branchPreference : start.branchPreference,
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

  const overview = useLabOverview(CSTR_OVERVIEW, {
    inputRef,
    mayOffer: mode !== 'autopsy',
    stageReady,
    applyInput: (next) => {
      setDynamicMode(false);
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
  const cameraPartId = overview.lookAtPartId ?? selectedPartId;
  const focusTarget = useMemo(() => spatialTargets.find((t) => t.id === cameraPartId) ?? null, [cameraPartId, spatialTargets]);
  // The callbacks are stable; the object is not, so memos depend on these and never on `overview`.
  const {
    ownsBeat: overviewOwnsBeat,
    applyBeat: applyOverviewBeat,
    clearShown: clearOverviewShown,
    end: endOverview,
    handleGibbsAction: handleOverviewAction,
    labelsFor: overviewLabelsFor,
  } = overview;

  const applyDirectorBeat = useCallback(
    ({ beat, resolvedInput }: { beat: CstrDirectorBeat; resolvedInput: CstrInput }) => {
      if (overviewOwnsBeat(beat)) {
        applyOverviewBeat({ beat, resolvedInput });
        return;
      }
      setDynamicMode(false);
      setViewingBaseline(false);
      animateInputsTo(resolvedInput);
      if (beat.shellMode) setShellMode(beat.shellMode);
      if (beat.colorMode) setColorMode(beat.colorMode);
      if (
        beat.workbenchTab === 'operate' ||
        beat.workbenchTab === 'van_heerden' ||
        beat.workbenchTab === 'trends' ||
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

  const director = useDirectorEngine<CstrInput, CstrResult>({
    manifest: guideAudioManifest,
    solve: solveCstrSteadyState,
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
      ghost: false,
      isolate: false,
      pidTags: false,
    }));
  }, [clearOverviewShown]);

  /** Gibbs says words that are already checked: no AI, none of the day's allowance. */
  const sayByHeart = useCallback((question: string, words: string) => setPendingGibbsPrompt({ nonce: Date.now(), text: question, answer: words }), []);
  const spot = usePartSpotlight({
    lab: 'cstr',
    parts: CSTR_PARTS,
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
  const keepRef = useRef<(mode: 'lab' | 'autopsy', input: typeof BASELINE_CSTR_INPUT) => void>(() => {});
  const fix = useFix({
    lab: 'cstr',
    set: CSTR_FIX,
    notes: CSTR_PARTS,
    partIds: FIX_PART_IDS,
    baseline: BASELINE_CSTR_INPUT,
    solve: solveCstrSteadyState,
    mode,
    result: steadyResult,
    applyInput: (next) => {
      setDynamicMode(false);
      animateInputsTo(next);
    },
    keepMachine: (next) => keepRef.current('autopsy', next),
    showWhole,
    setWorkbenchOpen: setDrawerOverride,
    say: sayByHeart,
    onOpenCase: (caseId) => {
      // This one is about a temperature that will not hold still, so it has to be seen moving.
      if (caseId !== 'case_06_pid_oscillation') return;
      const swinging = CSTR_FIX.cases.find((c) => c.id === caseId)!;
      startDynamicFromResult(solveCstrSteadyState({ ...BASELINE_CSTR_INPUT, ...swinging.fault }), 2.5);
      setSimSpeed(30);
    },
  });
  const { openCase: openFixCase } = fix;
  const keepMachine = useModeMachine({
    mode,
    busy: overview.holdsScreen || director.status !== 'idle',
    caseOpen: Boolean(fix.open),
    input,
    baseline: BASELINE_CSTR_INPUT,
    applyInput: (next) => {
      setDynamicMode(false);
      animateInputsTo(next);
    },
  });
  useEffect(() => {
    keepRef.current = keepMachine;
  }, [keepMachine]);
  const prove = useProve({
    lab: 'cstr',
    items: CSTR_PROVE,
    mode,
    stageReady,
    storyOn: overview.holdsScreen,
    baseline: BASELINE_CSTR_INPUT,
    input,
    result: liveResult,
    solve: solveCstrSteadyState,
    applyInput: (next) => {
      setDynamicMode(false);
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
    [bringBack, director, endOverview],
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
    (chapter: CstrGuideChapter, startBeatIdx = 0) => {
      endOverview();
      const idx = Math.max(0, chapter.number - 1);
      setChapterIndex(idx);
      setMode('guide');
      setBargeInDismissed(false);
      if (isMobileRef.current) {
        setDrawerOverride(false);
        setInspectorOpen(false);
      }
      const script = getCstrDirectorScriptForChapter(chapter.id);
      if (script) director.playScript(script, startBeatIdx);
    },
    [director, endOverview],
  );

  const handleAskGibbs = useCallback((prompt: string) => {
    setPendingGibbsPrompt({ nonce: Date.now(), text: prompt });
  }, []);

  const handleMissionStart = useCallback(() => {
      setDynamicMode(false);
      setViewingBaseline(false);
    }, []);
  const missions = useMissions({
    missions: CSTR_MISSIONS,
    baseline: BASELINE_CSTR_INPUT,
    input,
    solve: solveCstrSteadyState,
    applyInput: animateInputsTo,
    enabled: mode === 'lab' && !cinemaMode && !overview.holdsScreen,
    onStart: handleMissionStart,
  });

  const handleExecuteGibbsAction = useCallback(
    (act: CstrGibbsClientAction) => {
      if (handleOverviewAction(act, director)) return;
      if (act.kind === 'update_sliders') {
        if (act.pinBaselineFirst && !baselineInput) {
          setBaselineInput(act.prevInput);
        }
        setViewingBaseline(false);
        animateInputsTo(act.nextInput);
        return;
      }
      if (act.kind === 'dynamic_control') {
        if (act.upset) {
          handleTriggerUpset(act.upset);
        } else if (act.dynamicMode !== undefined) {
          handleToggleDynamicMode(act.dynamicMode);
        }
        if (act.playing !== undefined) setDynamicPlaying(act.playing);
        if (act.speed !== undefined) setSimSpeed(act.speed);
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
        if (act.physicsAudioEnabled !== undefined) {
          physicsAudio.setEnabled(act.physicsAudioEnabled);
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
        endOverview();
        director.stop();
        bringBack();
        setMode(act.mode);
        setDrawerOverride(true);
        if (act.resetToBaseline) {
          setDynamicMode(false);
          animateInputsTo(BASELINE_CSTR_INPUT);
        }
        if (act.autopsyCaseId) {
          openFixCase(act.autopsyCaseId);
        }
        return;
      }
      if (act.kind === 'run_demo') {
        const script = buildCstrLiveDemoScript(act.demoTitle, act.beats, inputRef.current);
        if (isMobileRef.current) {
          setDrawerOverride(false);
          setInspectorOpen(false);
        }
        director.playScript(script, 0);
      }
    },
    [
      animateInputsTo,
      baselineInput,
      director,
      handleToggleDynamicMode,
      endOverview,
      handleOverviewAction,
      handleTriggerUpset,
      physicsAudio,
    ],
  );

  // Sync manual coolant slider cleanly when switching to auto_pid bumplessly
  const handleInputChange = useCallback(
    (next: CstrInput) => {
      trackOnce('control_moved', { lab: 'cstr' });
      setViewingBaseline(false);
      if (
        dynamicMode &&
        inputRef.current.controlMode === 'manual' &&
        next.controlMode === 'auto_pid' &&
        dynStateRef.current
      ) {
        const tv0 = coolantFlowToValveOpening(inputRef.current.coolantFlowKgS);
        dynStateRef.current = {
          ...dynStateRef.current,
          tv100Opening: tv0,
          jacketFlowStage1: tv0,
          jacketFlowStage2: tv0,
          valveBias: tv0,
          pidIntegral: 0,
        };
      }
      setInput(next);
    },
    [dynamicMode],
  );

  const walkthroughStep = walkthroughStepOf(director);

  const gibbsContext: CstrGibbsUiContext = useMemo(
    () => ({
      mode,
      workbenchTab,
      drawerOpen,
      inspectorOpen,
      dynamicMode,
      dynamicPlaying,
      simSpeed,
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
      walkthroughStep,
      cinemaMode,
      physicsAudio: {
        enabled: physicsAudio.enabled,
        signature: physicsAudio.activeSignature,
        alertLevel: physicsAudio.alertLevel,
      },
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
      dynamicMode,
      dynamicPlaying,
      input,
      inspectorOpen,
      mode,
      overlays,
      physicsAudio.activeSignature,
      physicsAudio.alertLevel,
      physicsAudio.enabled,
      selectedPartId,
      shellMode,
      simSpeed,
      viewingBaseline,
      walkthroughStep,
      workbenchTab,
    ],
  );

  const stageLabels = useMemo(
    () => overviewLabelsFor(liveResult, spatialTargets),
    [liveResult, overviewLabelsFor, spatialTargets],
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
        <span className="h-2 w-2 rounded-full bg-amber-500" />
        Thrown outward
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full bg-sky-400" />
        Pulled down, and cooling water
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        Feed coming in
      </span>
      {cstrState.psvLiftFrac > 0.02 && (
        <span className="inline-flex items-center gap-1.5" style={{ color: C.statusError }}>
          <span className="h-2 w-2 rounded-full bg-red-500" />
          PSV-100 Relief
        </span>
      )}
    </div>
  ) : undefined;

  return (
    <>
      <EquipmentArenaShell
        holdTour={overview.holdsScreen}
        ask={{ lab: 'cstr', busy: director.status !== 'idle' || (Boolean(fix.open) && fix.phase !== 'done') }}
        storyPlaying={overview.playing}
        storyMode={overview.watching ? (director.pausedByBargeIn ? 'asking' : 'watching') : null}
        overviewSlot={
          <LabOverviewLayer
            overview={CSTR_OVERVIEW}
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
          hint: 'Click anywhere on R-100 to drop a probe: the liquid, the jacket, the agitator.',
        }}
        stageSlot={
          <div className="absolute inset-0">
            <PersistentStageViewport
              probeMode={probe.active && !fix.mystery}
              probePins={probe.pins}
              onProbeEvent={probe.onProbeEvent}
              probeVolume={CSTR_PROBE_VOLUME}
              model={CSTR_MODEL_ENTRY}
              shellMode={shellMode}
              colorMode={colorMode}
              cstrState={cstrState}
              overlays={overlays}
              lowPower={lowPower}
              onReady={() => setStageReadyLocal(true)}
              cameraPresets={cameraPresets}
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
              useTargetCamera={useTargetCamera || Boolean(overview.lookAtPartId)}
              spatialTargets={spatialTargets}
              onPartSelect={spot.pickPart}
              drawerOffsetPx={drawerOpen ? 372 : 0}
              inspectorOpen={inspectorOpen}
              frameContentAspect={1.0}
              cinemaMode={cinemaMode}
            />
            {!stageReady && <StageLoader visible label="Warming up the reactor..." />}
          </div>
        }
        headerProps={{
          mode,
          onModeChange: handleModeChange,
          equipmentTag: 'R-100 · Jacketed CSTR',
          telemetrySlot: (
            <CstrTelemetryStrip
              result={liveResult}
              viewingBaseline={viewingBaseline}
              dynamicMode={dynamicMode}
            />
          ),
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
          colorModeOptions: CSTR_COLOR_OPTIONS,
          teardownConfig: CSTR_TEARDOWN_CONFIG,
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
          <CstrWorkbench
            open={drawerOpen}
            onClose={() => setDrawerOverride(false)}
            mode={mode}
            tab={workbenchTab}
            onTabChange={setWorkbenchTab}
            input={input}
            onInputChange={handleInputChange}
            aiHighlightedFields={aiHighlightedFields}
            onResetToBaseline={() => {
              setViewingBaseline(false);
              setDynamicMode(false);
              animateInputsTo(BASELINE_CSTR_INPUT);
            }}
            result={chartResult}
            baselineInput={baselineInput}
            baselineResult={baselineResult}
            onPinBaseline={() => setBaselineInput(input)}
            onClearBaseline={() => {
              setBaselineInput(null);
              setViewingBaseline(false);
            }}
            dynamicMode={dynamicMode}
            dynamicPlaying={dynamicPlaying}
            simSpeed={simSpeed}
            dynamicTimeSec={dynSnapshot?.timeSec ?? 0}
            trendPoints={previewTrendPoints}
            onToggleDynamicMode={handleToggleDynamicMode}
            onToggleDynamicPlay={() => setDynamicPlaying((p) => !p)}
            onChangeSimSpeed={setSimSpeed}
            onTriggerUpset={handleTriggerUpset}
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
              setDynamicMode(false);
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
              animateInputsTo({ ...BASELINE_CSTR_INPUT, ...ch.suggestedInput });
              handleSelectPart(ch.targetPartId);
            }}
            directorStatus={director.status}
            directorScriptId={director.script?.id ?? null}
            directorBeatIndex={director.beatIndex}
            directorHasAudio={director.hasAudio}
            onPlayGuidedLab={handlePlayGuidedLab}
            onPauseGuidedLab={() => director.pause(false)}
            onResumeGuidedLab={director.resume}
            modeSlot={fix.active ? <FixRepair fix={fix} result={steadyResult} /> : undefined}
          />
          )
        }
        inspectorSlot={
          <CstrInspector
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
          <GibbsVoiceBar<CstrGibbsUiContext, CstrGibbsClientAction>
            equipment="cstr"
            context={gibbsContext}
            pendingPrompt={pendingGibbsPrompt}
            askable={() => askableParts(spatialTargets, CSTR_PARTS, liveResult)}
            onExecuteAction={handleExecuteGibbsAction}
            onFocusPart={handleSelectPart}
            onOpenProvenance={(pid) => {
              setFocusedProvenanceId(pid);
              setWorkbenchTab('provenance');
              setDrawerOverride(true);
            }}
            provenanceEntries={provenanceCatalog.entries}
            quickChipsByMode={CSTR_QUICK_CHIPS}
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
        equipmentTag="R-100"
      />
    </>
  );
}
