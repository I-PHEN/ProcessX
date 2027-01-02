'use client';

import { askableParts } from '@/lib/gibbs/showParts';
import { MissionPanel } from '@/components/arena/MissionPanel';
import { FixBar, FixPanel, FixPartCard, FixRepair } from '@/components/arena/FixPanel';
import { PartCard } from '@/components/arena/PartCard';
import { DISTILLATION_FIX } from '@/data/distillation/fix';
import { trackOnce } from '@/lib/analytics/track';
import { useModeMachine } from '@/lib/arena/modeMachine';
import { useFix } from '@/lib/fix/useFix';
import { ProveCard } from '@/components/arena/ProveCard';
import { DISTILLATION_PROVE } from '@/data/distillation/prove';
import { useProve } from '@/lib/prove/useProve';
import { captionLabel } from '@/lib/arena/modes';
import { usePartSpotlight } from '@/lib/arena/usePartSpotlight';
import { DISTILLATION_MISSIONS } from '@/lib/missions/catalog';
import { useMissions } from '@/lib/missions/useMissions';
import { DISTILLATION_PROBE_VOLUME, sampleDistillationProbe } from '@/lib/distillation/probe';
import { useSpatialProbe } from '@/lib/three/useSpatialProbe';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CinematicCaptionOverlay } from '@/components/arena/CinematicCaptionOverlay';
import { EquipmentArenaShell } from '@/components/arena/EquipmentArenaShell';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import { ComponentInspector } from '@/components/lab/ComponentInspector';
import { GibbsVoiceBar, type PendingGibbsPrompt } from '@/components/lab/GibbsVoiceBar';
import { DistillationTelemetryStrip } from '@/components/lab/LabHeader';
import type { LabMode, WorkbenchTab } from '@/components/lab/LabTypes';
import {
  DISTILLATION_COLOR_OPTIONS,
  DISTILLATION_TEARDOWN_CONFIG,
} from '@/components/lab/PrincipleAidsBar';
import { WorkbenchDrawer } from '@/components/lab/WorkbenchDrawer';
import {
  PersistentStageViewport,
  usePersistentStageReady,
} from '@/components/three/PersistentStageProvider';
import { StageLoader } from '@/components/three/StageLoader';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import { glideShare } from '@/lib/three/framePace';
import {
  buildLiveDemoScript,
  getDirectorScriptForChapter,
  type DistillationDirectorBeat,
} from '@/data/distillation/director-scripts';
import guideAudioManifestJson from '@/data/distillation/guide-audio-manifest.json';
import { DISTILLATION_OVERVIEW } from '@/data/distillation/overview';
import overviewAudioManifestJson from '@/data/distillation/overview-audio-manifest.json';
import { DISTILLATION_PARTS } from '@/data/distillation/partNotes';
import guideCatalogJson from '@/data/distillation/guide-chapters.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { useDirectorEngine } from '@/lib/arena/useDirectorEngine';
import { useLabOverview, walkthroughStepOf } from '@/lib/arena/useLabOverview';
import { LabOverviewLayer } from '@/components/arena/LabOverviewLayer';
import type { GibbsClientAction, GibbsUiContext } from '@/lib/distillation/gibbs';
import {
  getComponentRecord,
  resultTo3dState,
} from '@/lib/distillation/knowledge';
import { getDistillationPresets } from '@/lib/distillation/presets';
import { C } from '@/lib/design/tokens';
import { distillationResultToAudioParams } from '@/lib/audio/physicsAudioParams';
import { usePhysicsAudio } from '@/lib/audio/usePhysicsAudio';
import { computeFeedSplitVisuals } from '@/lib/three/flowShaders';
import { buildDistillationSpatialTargets } from '@/lib/three/spatialRegistry';
import {
  BASELINE_INPUT,
  DEFAULT_TRAY_DESIGN,
  type DistillationInput,
  type DistillationResult,
  type GuideChapter,
  type GuideChaptersCatalog,
} from '@/lib/distillation/schema';

const guideAudioManifest: GuideAudioManifest = {
  ...(guideAudioManifestJson as GuideAudioManifest),
  beats: { ...(guideAudioManifestJson as GuideAudioManifest).beats, ...(overviewAudioManifestJson as GuideAudioManifest).beats },
};
import { solveDistillation } from '@/lib/distillation/solver';
import {
  DEFAULT_OVERLAYS_3D,
  DISTILLATION_MODEL_ENTRY,
  type ColorMode3D,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';

const guideCatalog = guideCatalogJson as GuideChaptersCatalog;

/** Parts that can be checked in Fix, on the machine as designed. */
const FIX_PART_IDS = buildDistillationSpatialTargets({ explode: 0, stages: BASELINE_INPUT.stages, feedStage: BASELINE_INPUT.feedStage }).map((t) => t.id);

function parseInitialMode(raw: string | null): LabMode {
  if (raw === 'guide' || raw === 'lab' || raw === 'autopsy' || raw === 'quiz') {
    return raw;
  }
  return 'lab';
}

export function DistillationLabArena() {
  const searchParams = useSearchParams();
  const initialMode = parseInitialMode(searchParams.get('mode'));
  const { isMobile, isConstrained } = useDeviceGraphicsProfile();

  const [mode, setMode] = useState<LabMode>(initialMode);
  const [drawerOverride, setDrawerOverride] = useState<boolean | null>(null);
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('operate');
  const [lowPowerOverride, setLowPowerOverride] = useState<boolean | null>(null);
  const drawerOpen = drawerOverride ?? !isMobile;
  const lowPower = lowPowerOverride ?? isConstrained;

  const [input, setInput] = useState<DistillationInput>(BASELINE_INPUT);
  const [baselineInput, setBaselineInput] = useState<DistillationInput | null>(null);
  const [viewingBaseline, setViewingBaseline] = useState<boolean>(false);

  const [shellMode, setShellMode] = useState<ShellMode>('cutaway');
  const [colorMode, setColorMode] = useState<ColorMode3D>('composition');
  const [overlays, setOverlays] = useState<StageOverlays3D>(DEFAULT_OVERLAYS_3D);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [trayExtractEnabled, setTrayExtractEnabled] = useState<boolean>(true);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [cinemaMode, setCinemaMode] = useState<boolean>(false);
  const [activePresetId, setActivePresetId] = useState<string>('overview');
  const [useTargetCamera, setUseTargetCamera] = useState<boolean>(false);
  const [focusNonce, setFocusNonce] = useState<number>(0);

  const [focusedProvenanceId, setFocusedProvenanceId] = useState<string | null>(null);
  const [chapterIndex, setChapterIndex] = useState<number>(0);

  const [pendingGibbsPrompt, setPendingGibbsPrompt] = useState<PendingGibbsPrompt | null>(null);
  const [aiHighlightedFields, setAiHighlightedFields] = useState<Set<keyof DistillationInput>>(
    () => new Set(),
  );
  const [feedbackOpen, setFeedbackOpen] = useState<boolean>(false);
  const [voiceMuted, setVoiceMuted] = useState<boolean>(false);
  const [liveCaptionVisible, setLiveCaptionVisible] = useState<boolean>(false);
  const [bargeInDismissed, setBargeInDismissed] = useState<boolean>(false);
  const directorStopRef = useRef<() => void>(() => {});
  const directorPausedInfoRef = useRef<boolean>(false);

  const inputRef = useRef(input);
  const modeRef = useRef(mode);
  const isMobileRef = useRef(isMobile);
  const animRafRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    inputRef.current = input;
  }, [input]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    isMobileRef.current = isMobile;
  }, [isMobile]);

  useEffect(() => {
    return () => {
      if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const deferredInput = useDeferredValue(input);
  const currentResult = useMemo(() => solveDistillation(deferredInput), [deferredInput]);
  const baselineResult = useMemo(
    () => (baselineInput ? solveDistillation(baselineInput) : null),
    [baselineInput],
  );

  const displayedResult = viewingBaseline && baselineResult ? baselineResult : currentResult;
  const physicsAudioParams = useMemo(
    () => distillationResultToAudioParams(displayedResult),
    [displayedResult],
  );
  const physicsAudio = usePhysicsAudio(physicsAudioParams);
  const probe = useSpatialProbe(displayedResult, sampleDistillationProbe);
  const { clear: clearProbe } = probe;
  const displayedResultRef = useRef(displayedResult);
  useEffect(() => {
    displayedResultRef.current = displayedResult;
  }, [displayedResult]);
  const distillState = useMemo(() => resultTo3dState(displayedResult), [displayedResult]);
  const feedSplit = useMemo(() => computeFeedSplitVisuals(displayedResult.q), [displayedResult.q]);

  const cameraPresets = useMemo(
    () =>
      getDistillationPresets(
        displayedResult.inputs.feedStage,
        displayedResult.inputs.stages,
        selectedPartId,
      ),
    [displayedResult.inputs.feedStage, displayedResult.inputs.stages, selectedPartId],
  );

  const selectedRecord = useMemo(
    () => (selectedPartId ? getComponentRecord(selectedPartId, displayedResult) : null),
    [selectedPartId, displayedResult],
  );

  const spatialTargets = useMemo(
    () =>
      buildDistillationSpatialTargets({
        stages: displayedResult.inputs.stages,
        feedStage: displayedResult.inputs.feedStage,
        explode: overlays.explode,
        selectedPartId,
        trayExtractEnabled,
        shellMode,
      }),
    [
      displayedResult.inputs.stages,
      displayedResult.inputs.feedStage,
      overlays.explode,
      selectedPartId,
      trayExtractEnabled,
      shellMode,
    ],
  );

  /** A chapter, case or question sets its own conditions: stop any slider still gliding elsewhere. */
  const cancelInputGlide = useCallback(() => {
    if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
    animRafRef.current = null;
  }, []);

  const applyGuideChapter = useCallback((idx: number, chapter: GuideChapter) => {
    directorStopRef.current();
    cancelInputGlide();
    setChapterIndex(idx);
    setUseTargetCamera(false);
    setActivePresetId(chapter.cameraPreset);
    setFocusNonce((n) => n + 1);
    setShellMode(chapter.shellMode);
    setColorMode(chapter.colorMode);
    setOverlays({
      flowPath: chapter.overlays.flowPath,
      heatPath: chapter.overlays.heatPath,
      isolate: false,
      ghost: false,
      pidTags: false,
      explode: chapter.overlays.explode,
    });
    setSelectedPartId(chapter.highlightPart);
    setInspectorOpen(!isMobileRef.current);
    setInput(chapter.specOverride ? { ...BASELINE_INPUT, ...chapter.specOverride } : BASELINE_INPUT);
    setBaselineInput(null);
    setViewingBaseline(false);
  }, [cancelInputGlide]);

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

  const clearOverviewRef = useRef<() => void>(() => {});
  const handleSelectPart = useCallback((id: string | null) => {
    clearOverviewRef.current();
    setSelectedPartId(id);
    if (id) {
      setCinemaMode(false);
      if (isMobileRef.current) setDrawerOverride(false);
      setInspectorOpen(true);
      setTrayExtractEnabled(true);
      setUseTargetCamera(true);
      setFocusNonce((n) => n + 1);
      const rec = getComponentRecord(id, displayedResultRef.current);
      if (rec?.presetId) {
        setActivePresetId(rec.presetId);
      }
    } else {
      setOverlays((prev) =>
        prev.isolate || prev.ghost ? { ...prev, isolate: false, ghost: false } : prev,
      );
    }
  }, []);

  const handleToggleGhostFromCallout = useCallback(() => {
    setOverlays((prev) => {
      const nextGhost = !prev.ghost;
      return {
        ...prev,
        ghost: nextGhost,
        isolate: nextGhost ? false : prev.isolate,
      };
    });
  }, []);

  const handleToggleIsolateFromCallout = useCallback(() => {
    setOverlays((prev) => {
      const nextIsolate = !prev.isolate;
      return {
        ...prev,
        isolate: nextIsolate,
        ghost: nextIsolate ? false : prev.ghost,
      };
    });
  }, []);

  const handleOpenProvenance = useCallback((provId: string) => {
    setCinemaMode(false);
    setFocusedProvenanceId(provId);
    setDrawerOverride(true);
    if (isMobileRef.current) setInspectorOpen(false);
    setWorkbenchTab('provenance');
  }, []);

  const animateInputTransition = useCallback(
    (
      targetInput: DistillationInput,
      opts?: { keepMode?: boolean; preserveTab?: boolean },
    ) => {
      if (animRafRef.current !== null) {
        cancelAnimationFrame(animRafRef.current);
        animRafRef.current = null;
      }
      const startInput = inputRef.current;
      const changed = new Set<keyof DistillationInput>();
      const numericFieldValue = (obj: DistillationInput, k: keyof DistillationInput): number => {
        const raw = obj[k];
        if (raw !== undefined) return raw;
        return k in DEFAULT_TRAY_DESIGN
          ? DEFAULT_TRAY_DESIGN[k as keyof typeof DEFAULT_TRAY_DESIGN]
          : 0;
      };
      const allFields = new Set<keyof DistillationInput>([
        ...(Object.keys(targetInput) as Array<keyof DistillationInput>),
        ...(Object.keys(startInput) as Array<keyof DistillationInput>),
      ]);
      allFields.forEach((k) => {
        if (Math.abs(numericFieldValue(targetInput, k) - numericFieldValue(startInput, k)) > 1e-9) {
          changed.add(k);
        }
      });

      setViewingBaseline(false);
      if (!isMobileRef.current && !opts?.keepMode) {
        setDrawerOverride(true);
      }
      if (!opts?.preserveTab) {
        setWorkbenchTab('operate');
      }
      if (modeRef.current === 'guide' && !opts?.keepMode) {
        setMode('lab');
      }

      if (changed.size > 0) {
        setAiHighlightedFields(changed);
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
          setAiHighlightedFields(new Set());
        }, 2200);
      }

      const startD = startInput.columnDiameterM ?? DEFAULT_TRAY_DESIGN.columnDiameterM;
      const endD = targetInput.columnDiameterM ?? DEFAULT_TRAY_DESIGN.columnDiameterM;
      const startTs = startInput.traySpacingM ?? DEFAULT_TRAY_DESIGN.traySpacingM;
      const endTs = targetInput.traySpacingM ?? DEFAULT_TRAY_DESIGN.traySpacingM;
      const startHw = startInput.weirHeightM ?? DEFAULT_TRAY_DESIGN.weirHeightM;
      const endHw = targetInput.weirHeightM ?? DEFAULT_TRAY_DESIGN.weirHeightM;
      const startFha = startInput.holeAreaFrac ?? DEFAULT_TRAY_DESIGN.holeAreaFrac;
      const endFha = targetInput.holeAreaFrac ?? DEFAULT_TRAY_DESIGN.holeAreaFrac;

      const startMs = performance.now();
      const durationMs = 420;
      const tick = (now: number) => {
        const u = glideShare(now, startMs, durationMs);
        const eased = 1 - Math.pow(1 - u, 3);
        const stagesNow = Math.round(
          startInput.stages + (targetInput.stages - startInput.stages) * eased,
        );
        const rawFeedStage = Math.round(
          startInput.feedStage + (targetInput.feedStage - startInput.feedStage) * eased,
        );
        const feedStageNow = Math.max(2, Math.min(Math.max(2, stagesNow - 1), rawFeedStage));

        const nextFrame: DistillationInput = {
          feedFlow: startInput.feedFlow + (targetInput.feedFlow - startInput.feedFlow) * eased,
          zFeed: startInput.zFeed + (targetInput.zFeed - startInput.zFeed) * eased,
          feedTempC: startInput.feedTempC + (targetInput.feedTempC - startInput.feedTempC) * eased,
          feedPressureBar:
            startInput.feedPressureBar +
            (targetInput.feedPressureBar - startInput.feedPressureBar) * eased,
          distillateFrac:
            startInput.distillateFrac +
            (targetInput.distillateFrac - startInput.distillateFrac) * eased,
          refluxRatio:
            startInput.refluxRatio + (targetInput.refluxRatio - startInput.refluxRatio) * eased,
          stages: stagesNow,
          feedStage: feedStageNow,
          columnDiameterM: startD + (endD - startD) * eased,
          traySpacingM: startTs + (endTs - startTs) * eased,
          weirHeightM: startHw + (endHw - startHw) * eased,
          holeAreaFrac: startFha + (endFha - startFha) * eased,
        };

        if (u < 1) {
          setInput(nextFrame);
          animRafRef.current = requestAnimationFrame(tick);
        } else {
          setInput({
            ...targetInput,
            columnDiameterM: endD,
            traySpacingM: endTs,
            weirHeightM: endHw,
            holeAreaFrac: endFha,
          });
          animRafRef.current = null;
        }
      };

      animRafRef.current = requestAnimationFrame(tick);
    },
    [],
  );

  const stageReady = usePersistentStageReady();
  const overview = useLabOverview(DISTILLATION_OVERVIEW, {
    inputRef,
    mayOffer: mode !== 'autopsy',
    stageReady,
    applyInput: (next) => animateInputTransition(next, { keepMode: true, preserveTab: true }),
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
  const focusedTarget = useMemo(() => spatialTargets.find((t) => t.id === cameraPartId) ?? null, [cameraPartId, spatialTargets]);
  // The callbacks are stable; the object is not, so memos depend on these and never on `overview`.
  const {
    ownsBeat: overviewOwnsBeat,
    applyBeat: applyOverviewBeat,
    clearShown: clearOverviewShown,
    end: endOverview,
    handleGibbsAction: handleOverviewAction,
    labelsFor: overviewLabelsFor,
  } = overview;
  useEffect(() => {
    clearOverviewRef.current = clearOverviewShown;
  }, [clearOverviewShown]);
  const stageLabels = useMemo(
    () => overviewLabelsFor(displayedResult, spatialTargets),
    [displayedResult, overviewLabelsFor, spatialTargets],
  );

  const applyDirectorBeat = useCallback(
    ({
      beat,
      resolvedInput,
    }: {
      beat: DistillationDirectorBeat;
      resolvedInput: DistillationInput;
    }) => {
      if (overviewOwnsBeat(beat)) {
        applyOverviewBeat({ beat, resolvedInput });
        return;
      }
      if (beat.pinBaselineBeforePatch) {
        setBaselineInput((prev) => prev ?? inputRef.current);
      }
      if (beat.shellMode) setShellMode(beat.shellMode);
      if (beat.colorMode) setColorMode(beat.colorMode);
      if (beat.overlays || beat.viewMode) {
        setOverlays((prev) => ({
          flowPath: beat.overlays?.flowPath ?? prev.flowPath,
          heatPath: beat.overlays?.heatPath ?? prev.heatPath,
          isolate: beat.viewMode ? beat.viewMode === 'isolate' : prev.isolate,
          ghost: beat.viewMode ? beat.viewMode === 'ghost' : Boolean(prev.ghost),
          pidTags: beat.overlays?.pidTags ?? prev.pidTags,
          explode: beat.overlays?.explode ?? prev.explode,
        }));
      }
      if (beat.workbenchTab) {
        if (!isMobileRef.current) setDrawerOverride(true);
        setWorkbenchTab(beat.workbenchTab as WorkbenchTab);
      }
      if (beat.targetPartId !== undefined) {
        setSelectedPartId(beat.targetPartId);
        if (beat.targetPartId) {
          if (isMobileRef.current) {
            setDrawerOverride(false);
            setInspectorOpen(false);
          } else {
            setInspectorOpen(true);
          }
          setTrayExtractEnabled(true);
          const rec = getComponentRecord(beat.targetPartId, displayedResultRef.current);
          const keepPreset =
            beat.viewMode === 'overview' && beat.targetPartId === 'tower_shell';
          setUseTargetCamera(!keepPreset);
          setActivePresetId(beat.cameraPreset ?? rec?.presetId ?? 'overview');
          setFocusNonce((n) => n + 1);
        } else if (beat.cameraPreset) {
          setUseTargetCamera(false);
          setActivePresetId(beat.cameraPreset);
          setFocusNonce((n) => n + 1);
        }
      } else if (beat.cameraPreset) {
        setUseTargetCamera(false);
        setActivePresetId(beat.cameraPreset);
        setFocusNonce((n) => n + 1);
      }

      if (beat.inputPatch) {
        animateInputTransition(resolvedInput, { keepMode: true, preserveTab: true });
      }
    },
    [animateInputTransition, applyOverviewBeat, overviewOwnsBeat],
  );

  const getCurrentInput = useCallback(() => inputRef.current, []);

  const director = useDirectorEngine<DistillationInput, DistillationResult>({
    manifest: guideAudioManifest,
    solve: solveDistillation,
    getCurrentInput,
    onApplyBeat: applyDirectorBeat,
    muted: voiceMuted,
    onComplete: overview.handleComplete,
    onSpotlight: overview.handleSpotlight,
  });

  useEffect(() => {
    directorStopRef.current = () => {
      endOverview();
      if (director.script?.source === 'guide') {
        director.stop();
      }
    };
    directorPausedInfoRef.current = Boolean(
      director.script && director.status === 'playing',
    );
  });

  const handleSelectCameraPreset = useCallback((presetId: string) => {
    clearOverviewShown();
    setUseTargetCamera(false);
    setActivePresetId(presetId);
    setFocusNonce((n) => n + 1);
    setSelectedPartId(null);
    setInspectorOpen(false);
    setOverlays((prev) => ({ ...prev, ghost: false, isolate: false, pidTags: false }));
  }, [clearOverviewShown]);

  /** Gibbs says words that are already checked: no AI, none of the day's allowance. */
  const sayByHeart = useCallback((question: string, words: string) => setPendingGibbsPrompt({ nonce: Date.now(), text: question, answer: words }), []);
  const spot = usePartSpotlight({
    lab: 'distillation',
    parts: DISTILLATION_PARTS,
    result: displayedResult,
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
  const { bringBack } = spot;
  const handleModeChange = useCallback(
    (nextMode: LabMode) => {
      if (nextMode !== 'guide') {
        directorStopRef.current();
      }
      bringBack();
      setMode(nextMode);
      setCinemaMode(false);
      setDrawerOverride(true);
      if (isMobileRef.current) setInspectorOpen(false);
      setWorkbenchTab('operate');
      setViewingBaseline(false);
      if (nextMode === 'guide') {
        const ch = guideCatalog.chapters[chapterIndex] ?? guideCatalog.chapters[0];
        applyGuideChapter(chapterIndex, ch);
      } else if (nextMode === 'lab') {
        setOverlays(DEFAULT_OVERLAYS_3D);
      }
    },
    [applyGuideChapter, bringBack, chapterIndex],
  );

  const { bringBack: showMachine } = spot;
  const showWhole = useCallback(() => {
    showMachine();
    setColorMode('realistic');
    setBaselineInput(null);
    setViewingBaseline(false);
    clearProbe();
  }, [clearProbe, showMachine]);
  const keepRef = useRef<(mode: 'lab' | 'autopsy', input: typeof BASELINE_INPUT) => void>(() => {});
  const fix = useFix({
    lab: 'distillation',
    set: DISTILLATION_FIX,
    notes: DISTILLATION_PARTS,
    partIds: FIX_PART_IDS,
    baseline: BASELINE_INPUT,
    solve: solveDistillation,
    mode,
    result: displayedResult,
    applyInput: (next) => animateInputTransition(next, { keepMode: true, preserveTab: true }),
    keepMachine: (next) => keepRef.current('autopsy', next),
    showWhole,
    setWorkbenchOpen: setDrawerOverride,
    say: sayByHeart,
  });
  const { openCase: openFixCase } = fix;
  const keepMachine = useModeMachine({
    mode,
    busy: overview.holdsScreen || director.status !== 'idle' || mode === 'guide',
    caseOpen: Boolean(fix.open),
    input,
    baseline: BASELINE_INPUT,
    applyInput: (next) => animateInputTransition(next, { keepMode: true, preserveTab: true }),
  });
  useEffect(() => {
    keepRef.current = keepMachine;
  }, [keepMachine]);
  const prove = useProve({
    lab: 'distillation',
    items: DISTILLATION_PROVE,
    mode,
    stageReady,
    storyOn: overview.holdsScreen,
    baseline: BASELINE_INPUT,
    input,
    result: displayedResult,
    solve: solveDistillation,
    applyInput: (next) => {
      animateInputTransition(next, { keepMode: true, preserveTab: true });
    },
    showView: (viewId) => {
      spot.bringBack();
      setUseTargetCamera(false);
      setActivePresetId(viewId);
      setFocusNonce((n) => n + 1);
    },
    setWorkbenchOpen: setDrawerOverride,
  });

  const handlePlayGuidedLab = useCallback(
    (chapter: GuideChapter, startBeatIdx = 0) => {
      const script = getDirectorScriptForChapter(chapter.id);
      if (!script) return;
      endOverview();
      setBargeInDismissed(false);
      if (isMobileRef.current) {
        setDrawerOverride(false);
        setInspectorOpen(false);
      }
      director.playScript(script, startBeatIdx);
    },
    [director, endOverview],
  );

  const handleAskGibbs = useCallback((prompt: string) => {
    setPendingGibbsPrompt({ nonce: Date.now(), text: prompt });
  }, []);

  const applyMissionInput = useCallback(
    (next: DistillationInput) => animateInputTransition(next, { keepMode: true, preserveTab: true }),
    [animateInputTransition],
  );
  const handleMissionStart = useCallback(() => setViewingBaseline(false), []);
  const missions = useMissions({
    missions: DISTILLATION_MISSIONS,
    baseline: BASELINE_INPUT,
    input,
    solve: solveDistillation,
    applyInput: applyMissionInput,
    enabled: mode === 'lab' && !cinemaMode && !overview.holdsScreen,
    onStart: handleMissionStart,
  });

  const handleGibbsAction = useCallback(
    (action: GibbsClientAction) => {
      if (handleOverviewAction(action, director)) return;
      if (action.kind === 'run_demo') {
        setBargeInDismissed(false);
        director.playScript(
          buildLiveDemoScript(action.demoTitle, action.beats, inputRef.current),
          0,
        );
        return;
      }

      if (action.kind === 'update_sliders') {
        if (action.pinBaselineFirst) {
          setBaselineInput((prev) => prev ?? action.prevInput);
        }
        animateInputTransition(action.nextInput);
        return;
      }

      if (action.kind === 'viewport') {
        if (action.shellMode) setShellMode(action.shellMode);
        if (action.colorMode) setColorMode(action.colorMode);
        if (
          action.flowPath !== undefined ||
          action.heatPath !== undefined ||
          action.isolate !== undefined ||
          action.ghost !== undefined ||
          action.pidTags !== undefined ||
          action.explode !== undefined
        ) {
          setOverlays((prev) => {
            const nextIsolate = action.isolate ?? (action.ghost ? false : prev.isolate);
            const nextGhost = action.ghost ?? (action.isolate ? false : prev.ghost);
            return {
              flowPath: action.flowPath ?? prev.flowPath,
              heatPath: action.heatPath ?? prev.heatPath,
              isolate: nextIsolate,
              ghost: nextGhost,
              pidTags: action.pidTags ?? prev.pidTags,
              explode: action.explode ?? prev.explode,
            };
          });
        }
        if (action.trayExtractEnabled !== undefined) {
          setTrayExtractEnabled(action.trayExtractEnabled);
        }
        if (action.workbenchTab) {
          setDrawerOverride(true);
          if (isMobileRef.current) setInspectorOpen(false);
          setWorkbenchTab(action.workbenchTab);
        }
        if (action.focusedProvenanceId) {
          setFocusedProvenanceId(action.focusedProvenanceId);
          setDrawerOverride(true);
          if (isMobileRef.current) setInspectorOpen(false);
          setWorkbenchTab('provenance');
        }
        if (action.drawerOpen !== undefined) {
          setDrawerOverride(action.drawerOpen);
          if (action.drawerOpen) setCinemaMode(false);
        }
        if (action.inspectorOpen !== undefined) {
          setInspectorOpen(action.inspectorOpen);
        }
        if (action.cinemaMode !== undefined) {
          setCinemaMode(action.cinemaMode);
          if (action.cinemaMode) {
            setDrawerOverride(false);
            setInspectorOpen(false);
          }
        }
        if (action.viewingBaseline !== undefined && baselineInput) {
          setViewingBaseline(action.viewingBaseline);
        }
        if (action.physicsAudioEnabled !== undefined) {
          physicsAudio.setEnabled(action.physicsAudioEnabled);
        }
        let implicitPreset: string | undefined;
        if (action.selectPartId !== undefined) {
          setSelectedPartId(action.selectPartId);
          if (action.selectPartId) {
            if (isMobileRef.current) setDrawerOverride(false);
            setInspectorOpen(true);
            setTrayExtractEnabled(true);
            const rec = getComponentRecord(action.selectPartId, displayedResultRef.current);
            implicitPreset = rec?.presetId;
          } else {
            setOverlays((prev) =>
              prev.isolate || prev.ghost ? { ...prev, isolate: false, ghost: false } : prev,
            );
          }
        }
        if (action.selectPartId) {
          const keepOverview =
            action.cameraPreset === 'overview' && action.selectPartId === 'tower_shell';
          setUseTargetCamera(!keepOverview);
          setActivePresetId(action.cameraPreset ?? implicitPreset ?? 'overview');
          setFocusNonce((n) => n + 1);
        } else if (action.cameraPreset) {
          setUseTargetCamera(false);
          setActivePresetId(action.cameraPreset);
          setFocusNonce((n) => n + 1);
        }
        return;
      }

      if (action.kind === 'navigate_mode') {
        endOverview();
        cancelInputGlide();
        if (action.mode === 'guide') {
          setMode('guide');
          setDrawerOverride(true);
          if (isMobileRef.current) setInspectorOpen(false);
          setWorkbenchTab('operate');
          const ch =
            guideCatalog.chapters[action.chapterIndex ?? chapterIndex] ?? guideCatalog.chapters[0];
          applyGuideChapter(ch.index - 1, ch);
        } else if (action.mode === 'autopsy') {
          bringBack();
          setMode('autopsy');
          setDrawerOverride(true);
          if (isMobileRef.current) setInspectorOpen(false);
          setWorkbenchTab('operate');
          if (action.autopsyCaseId) {
            openFixCase(action.autopsyCaseId);
          }
        } else if (action.mode === 'quiz') {
          setMode('quiz');
        } else {
          handleModeChange('lab');
          if (action.nextInput) keepMachine('lab', action.nextInput);
        }
      }
    },
    [
      animateInputTransition,
      applyGuideChapter,
      baselineInput,
      chapterIndex,
      director,
      handleModeChange,
      handleOverviewAction,
      cancelInputGlide,
      director,
      endOverview,
      physicsAudio,
    ],
  );

  const walkthroughStep = walkthroughStepOf(director);

  const gibbsUiContext: GibbsUiContext = useMemo(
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
      overlays,
      trayExtractEnabled,
      activePresetId,
      selectedPartId,
      probes: probe.gibbsProbes,
      prove: prove.forGibbs ?? fix.forGibbs,
      chapterIndex,
      activeAutopsyId: fix.phase === 'looking' ? null : (fix.open?.id ?? null),
      revealedClueCount: 0,
      autopsySolved: fix.phase === 'done' || fix.phase === 'mending',
      activeDirectorBeat:
        director.script && director.status !== 'idle' && director.activeBeat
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
      mode,
      workbenchTab,
      drawerOpen,
      inspectorOpen,
      cinemaMode,
      input,
      baselineInput,
      viewingBaseline,
      shellMode,
      colorMode,
      overlays,
      trayExtractEnabled,
      activePresetId,
      selectedPartId,
      chapterIndex,
      fix.open,
      fix.phase,
      fix.forGibbs,
      director.script,
      director.status,
      director.activeBeat,
      director.beatIndex,
      director.totalBeats,
      walkthroughStep,
      physicsAudio.activeSignature,
      physicsAudio.alertLevel,
      physicsAudio.enabled,
    ],
  );

  const warningCount = displayedResult.diagnostics.warnings.length;
  const hasBaseline = baselineInput !== null;
  const drawerBadgeText = warningCount > 0 ? String(warningCount) : hasBaseline ? 'Δ' : null;
  const drawerBadgeTone = warningCount > 0 ? 'warning' : 'chip';
  const pausedDirectorInfo =
    director.script &&
    director.status === 'paused' &&
    director.pausedByBargeIn &&
    !bargeInDismissed
      ? {
          title: director.script.title,
          beatIndex: director.beatIndex,
          totalBeats: director.totalBeats,
        }
      : null;

  return (
    <>
      <EquipmentArenaShell
        holdTour={overview.holdsScreen}
        ask={{ lab: 'distillation', busy: director.status !== 'idle' || (Boolean(fix.open) && fix.phase !== 'done') }}
        storyPlaying={overview.playing}
        storyMode={overview.watching ? (director.pausedByBargeIn ? 'asking' : 'watching') : null}
        overviewSlot={
          <LabOverviewLayer
            overview={DISTILLATION_OVERVIEW}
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
                  <MissionPanel ctl={missions} result={displayedResult} onAskGibbs={handleAskGibbs} />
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
          hint: 'Click a tray or the column wall to read that tray.',
        }}
      stageSlot={
        <div className="relative h-full w-full">
          <PersistentStageViewport
              probeMode={probe.active && !fix.mystery}
              probePins={probe.pins}
              onProbeEvent={probe.onProbeEvent}
              probeVolume={DISTILLATION_PROBE_VOLUME}
            model={DISTILLATION_MODEL_ENTRY}
            shellMode={shellMode}
            colorMode={colorMode}
            distillState={distillState}
            overlays={overlays}
            trayExtractEnabled={trayExtractEnabled}
            lowPower={lowPower}
            drawerOffsetPx={drawerOpen ? 364 : 0}
            inspectorOpen={inspectorOpen}
            frameContentAspect={0.75}
            cinemaMode={cinemaMode}
            cameraPresets={cameraPresets}
            activePresetId={activePresetId}
            focusTarget={focusedTarget}
            useTargetCamera={useTargetCamera || Boolean(overview.lookAtPartId)}
            spatialTargets={spatialTargets}
            focusNonce={focusNonce}
            selectedPartId={selectedPartId}
            storyFrame={overview.watching}
            highlightedPartId={overview.highlightedPartId}
            litPartIds={overview.litPartIds ?? (overview.highlightedPartId ? null : spot.litPartIds)}
            askPart={spot.askPart}
            dockCard={spot.card ? 'part' : prove.active ? 'prove' : null}
            stageLabels={stageLabels}
            onPartSelect={spot.pickPart}
          />
          <StageLoader visible={!stageReady} label="Warming up the column..." />
        </div>
      }
      headerProps={{
        mode,
        onModeChange: handleModeChange,
        equipmentTag: 'T-101',
        telemetrySlot: (
          <DistillationTelemetryStrip
            result={displayedResult}
            viewingBaseline={viewingBaseline}
          />
        ),
        drawerOpen,
        onToggleDrawer: () => {
          const next = !drawerOpen;
          if (next) setCinemaMode(false);
          setDrawerOverride(next);
          if (isMobile && next) setInspectorOpen(false);
        },
        cinemaMode,
        onToggleCinemaMode: handleToggleCinemaMode,
        lowPower,
        onToggleLowPower: () => setLowPowerOverride(!lowPower),
        drawerBadgeText,
        drawerBadgeTone,
        onOpenFeedback: () => setFeedbackOpen(true),
        physicsAudio,
      }}
      principleAidsProps={{
        shellMode,
        onShellModeChange: setShellMode,
        colorMode,
        onColorModeChange: setColorMode,
        colorModeOptions: DISTILLATION_COLOR_OPTIONS,
        teardownConfig: DISTILLATION_TEARDOWN_CONFIG,
        overlays,
        onOverlaysChange: setOverlays,
        hasSelectedPart: Boolean(selectedPartId),
        hasBaseline,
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
        <WorkbenchDrawer
          open={drawerOpen}
          onClose={() => setDrawerOverride(false)}
          mode={mode}
          tab={workbenchTab}
          onTabChange={setWorkbenchTab}
          input={input}
          onInputChange={(next) => {
            trackOnce('control_moved', { lab: 'distillation' });
            setViewingBaseline(false);
            setInput(next);
          }}
          onAnimateInput={(next) => {
            trackOnce('control_moved', { lab: 'distillation' });
            animateInputTransition(next);
          }}
          aiHighlightedFields={aiHighlightedFields}
          onResetToBaseline={() => {
            setViewingBaseline(false);
            setInput(BASELINE_INPUT);
          }}
          result={currentResult}
          baselineInput={baselineInput}
          baselineResult={baselineResult}
          onPinBaseline={() => {
            setBaselineInput(input);
            setViewingBaseline(false);
          }}
          onClearBaseline={() => {
            setBaselineInput(null);
            setViewingBaseline(false);
          }}
          selectedPartId={selectedPartId}
          onSelectStagePart={handleSelectPart}
          focusedProvenanceId={focusedProvenanceId}
          onOpenProvenance={handleOpenProvenance}
          onAskGibbs={handleAskGibbs}
          chapterIndex={chapterIndex}
          onSelectChapter={applyGuideChapter}
          onResetChapter={(ch) => applyGuideChapter(ch.index - 1, ch)}
          directorStatus={director.status}
          directorScriptId={director.script?.id ?? null}
          directorBeatIndex={director.beatIndex}
          directorHasAudio={director.hasAudio}
          onPlayGuidedLab={handlePlayGuidedLab}
          onPauseGuidedLab={() => director.pause(false)}
          onResumeGuidedLab={director.resume}
          onReplayGuidedLab={(ch) => handlePlayGuidedLab(ch, 0)}
          modeSlot={fix.active ? <FixRepair fix={fix} result={displayedResult} /> : undefined}
        />
        )
      }
      inspectorSlot={
        <ComponentInspector
          record={selectedRecord}
          open={inspectorOpen}
          onClose={spot.closeInspector}
          onFocusCamera={(presetId) => {
            setUseTargetCamera(true);
            setActivePresetId(presetId);
            setFocusNonce((n) => n + 1);
          }}
          onOpenProvenance={handleOpenProvenance}
          trayExtractEnabled={trayExtractEnabled}
          onToggleTrayExtract={() => setTrayExtractEnabled((v) => !v)}
          ghostActive={Boolean(overlays.ghost)}
          isolateActive={Boolean(overlays.isolate)}
          onToggleGhost={handleToggleGhostFromCallout}
          onToggleIsolate={handleToggleIsolateFromCallout}
          onAskGibbs={handleAskGibbs}
        />
      }
      inspectorOpen={inspectorOpen}
      onOpenInspector={() => {
        setCinemaMode(false);
        if (isMobile) setDrawerOverride(false);
        setInspectorOpen(true);
      }}
      captionSlot={
        director.script && director.status !== 'idle' && !liveCaptionVisible && !overview.playing ? (
          <CinematicCaptionOverlay
            variant="director"
            scriptTitle={director.script.title}
            chapterLabel={captionLabel(director.script)}
            beatTitle={director.activeBeat?.title ?? ''}
            beatIndex={director.beatIndex}
            totalBeats={director.totalBeats}
            status={director.status}
            hasAudio={director.hasAudio}
            muted={voiceMuted}
            captionsEnabled={director.captionsEnabled}
            activeCue={director.activeCue}
            registerProgressBar={director.registerProgressBar}
            onTogglePlayPause={() => {
              if (director.status === 'playing') director.pause(false);
              else if (director.status === 'paused') director.resume();
              else director.replay();
            }}
            onPrevBeat={director.prevBeat}
            onNextBeat={director.nextBeat}
            onReplay={director.replay}
            onToggleCaptions={director.toggleCaptions}
            onStop={director.stop}
          />
        ) : undefined
      }
      phaseLegendSlot={
        overlays.flowPath ? (
          <div
            data-testid="flow-phase-legend"
            className="pointer-events-auto flex max-w-[94vw] flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 rounded-full border px-3 py-1 font-mono text-[10px] font-bold tracking-[0.05em]"
            style={{
              backgroundColor: C.bgElevated,
              borderColor: C.glassBorder,
              boxShadow: C.glassShadow,
              color: C.textPrimary,
            }}
            role="status"
            aria-label="Multiphase streamline legend"
          >
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: '#f59e0b' }}
                aria-hidden="true"
              />
              <span>VAPOR ↑</span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: '#0ea5e9' }}
                aria-hidden="true"
              />
              <span>LIQUID ↓</span>
            </span>
            <span
              className="inline-flex items-center gap-1 whitespace-nowrap"
              style={{ color: C.textSecondary }}
            >
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: feedSplit.mode === 'vapor' ? '#fb923c' : '#14b8a6' }}
                aria-hidden="true"
              />
              <span>
                FEED q={displayedResult.q.toFixed(2)} ({feedSplit.summary})
              </span>
            </span>
            {displayedResult.hydraulics.regime !== 'normal' && (
              <span
                className="whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px]"
                style={{
                  backgroundColor:
                    displayedResult.hydraulics.regime === 'flooding' ||
                    displayedResult.hydraulics.regime === 'dumping'
                      ? 'rgba(220, 38, 38, 0.14)'
                      : 'rgba(217, 119, 6, 0.14)',
                  color:
                    displayedResult.hydraulics.regime === 'flooding' ||
                    displayedResult.hydraulics.regime === 'dumping'
                      ? C.statusError
                      : C.statusWarning,
                }}
              >
                {displayedResult.hydraulics.regimeLabel.toUpperCase()}
              </span>
            )}
          </div>
        ) : undefined
      }
      copilotSlot={
        <GibbsVoiceBar
          context={gibbsUiContext}
          pendingPrompt={pendingGibbsPrompt}
            askable={() => askableParts(spatialTargets, DISTILLATION_PARTS, displayedResult)}
          onExecuteAction={handleGibbsAction}
          onFocusPart={(pid) => handleSelectPart(pid)}
          onOpenProvenance={handleOpenProvenance}
          muted={voiceMuted}
          onMutedChange={setVoiceMuted}
          onBargeIn={() => {
            if (directorPausedInfoRef.current) {
              setBargeInDismissed(false);
              director.pause(true);
            }
          }}
          pausedDirectorInfo={pausedDirectorInfo}
          onResumeDirector={director.resume}
          onDismissPausedDirector={() => setBargeInDismissed(true)}
          onLiveCaptionVisibilityChange={setLiveCaptionVisible}
        />
      }
      cameraPresets={cameraPresets}
      activePresetId={spot.pressedViewId}
      onSelectPreset={spot.pickView}
      handsOn={prove.onJob && drawerOpen}
      partCard={
        fix.mystery && spot.card ? (
          <FixPartCard fix={fix} part={spot.card} onClose={spot.bringBack} />
        ) : spot.card ? (
          <PartCard spot={spot} alone={overlays.isolate} />
        ) : prove.active ? (
          <ProveCard prove={prove} result={displayedResult} controlsOpen={drawerOpen} onHearWhy={sayByHeart} />
        ) : fix.active && !drawerOpen && !overview.holdsScreen ? (
          <FixBar fix={fix} />
        ) : null
      }
    />
    <FeedbackModal
      isOpen={feedbackOpen}
      onClose={() => setFeedbackOpen(false)}
      equipmentTag="T-101"
    />
  </>
  );
}
