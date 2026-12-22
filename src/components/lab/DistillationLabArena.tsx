'use client';

import { MissionPanel } from '@/components/arena/MissionPanel';
import { DISTILLATION_MISSIONS } from '@/lib/missions/catalog';
import { useMissions } from '@/lib/missions/useMissions';
import { DISTILLATION_PROBE_VOLUME, sampleDistillationProbe } from '@/lib/distillation/probe';
import { useSpatialProbe } from '@/lib/three/useSpatialProbe';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Smartphone } from 'lucide-react';
import { T101ArDomOverlay, T101ArFallbackModal } from '@/components/ar/T101ArOverlay';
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
import type { ArSurfaceStatus } from '@/components/ar/T101ArCanvas';
import type { T101ArSessionMode } from '@/lib/ar/t101ArConfig';
import {
  requestTabletopArSession,
  useCanLaunchMobileAr,
  useWebXrArSupport,
} from '@/lib/ar/useWebXrArSupport';
import { buildProbePins, type StageProbeHit } from '@/lib/three/probe';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import autopsyCatalogJson from '@/data/distillation/autopsy-cases.json';
import {
  buildLiveDemoScript,
  getDirectorScriptForChapter,
  type DistillationDirectorBeat,
} from '@/data/distillation/director-scripts';
import guideAudioManifestJson from '@/data/distillation/guide-audio-manifest.json';
import guideCatalogJson from '@/data/distillation/guide-chapters.json';
import quizCatalogJson from '@/data/distillation/quiz-items.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { useDirectorEngine } from '@/lib/arena/useDirectorEngine';
import type { GibbsClientAction, GibbsUiContext } from '@/lib/distillation/gibbs';
import {
  formatCalloutTelemetry,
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
  type AutopsyCase,
  type AutopsyCasesCatalog,
  type DistillationInput,
  type DistillationResult,
  type GuideChapter,
  type GuideChaptersCatalog,
  type QuizItem,
  type QuizItemsCatalog,
} from '@/lib/distillation/schema';

const guideAudioManifest = guideAudioManifestJson as GuideAudioManifest;
import { solveDistillation } from '@/lib/distillation/solver';
import {
  DEFAULT_OVERLAYS_3D,
  DISTILLATION_MODEL_ENTRY,
  type ColorMode3D,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';

const autopsyCatalog = autopsyCatalogJson as AutopsyCasesCatalog;
const guideCatalog = guideCatalogJson as GuideChaptersCatalog;
const quizCatalog = quizCatalogJson as QuizItemsCatalog;

const T101ArCanvas = dynamic(() => import('@/components/ar/T101ArCanvas'), {
  ssr: false,
  loading: () => null,
});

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
  const [activeAutopsyId, setActiveAutopsyId] = useState<string | null>(null);
  const [revealedCluesByCase, setRevealedCluesByCase] = useState<Record<string, number>>({});
  const [autopsySolvedIds, setAutopsySolvedIds] = useState<string[]>([]);
  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [quizCompletedIds, setQuizCompletedIds] = useState<string[]>([]);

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

  // Auto-prompt for feedback after exploring the 3D lab for 45s (if not dismissed in this session)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let dismissed = false;
    try {
      dismissed = Boolean(window.sessionStorage.getItem('processx_feedback_dismissed'));
    } catch {
      // ignore restricted storage
    }
    if (dismissed) return;

    const timer = setTimeout(() => {
      setFeedbackOpen(true);
    }, 45000);

    return () => clearTimeout(timer);
  }, []);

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

  // Dual-tier Tabletop AR state (WebXR ARCore hit-test + rear-camera passthrough fallback)
  const arStatus = useWebXrArSupport();
  const canLaunchMobileAr = useCanLaunchMobileAr();
  const arCanLaunch = arStatus === 'supported' || canLaunchMobileAr;
  const arOverlayHostRef = useRef<HTMLDivElement | null>(null);
  const [xrSession, setXrSession] = useState<XRSession | null>(null);
  const xrSessionRef = useRef<XRSession | null>(null);
  const [arCameraStream, setArCameraStream] = useState<MediaStream | null>(null);
  const arCameraStreamRef = useRef<MediaStream | null>(null);
  const [arMode, setArMode] = useState<T101ArSessionMode>('webxr');
  const [arSurfaceFound, setArSurfaceFound] = useState(false);
  const [arSurfaceStatus, setArSurfaceStatus] = useState<ArSurfaceStatus>({
    found: false,
    confidence: 0,
    hint: 'move_steady',
  });
  const [arPlaced, setArPlaced] = useState(false);
  const [arScale, setArScale] = useState(1.0);
  const [arExtraYaw, setArExtraYaw] = useState(0);
  const [arPlaceNonce, setArPlaceNonce] = useState(0);
  const [arRepositionNonce, setArRepositionNonce] = useState(0);
  const [arAutoXray, setArAutoXray] = useState(true);
  const [arProxXrayActive, setArProxXrayActive] = useState(false);
  const [arAimHit, setArAimHit] = useState<StageProbeHit | null>(null);
  const [arProbeHits, setArProbeHits] = useState<Array<StageProbeHit & { id: string }>>([]);
  const [arError, setArError] = useState<string | null>(null);
  const [arFallbackOpen, setArFallbackOpen] = useState(false);
  const arActive = Boolean(xrSession || arCameraStream);
  const arProbePins = useMemo(
    () => buildProbePins(arProbeHits, displayedResult, sampleDistillationProbe),
    [arProbeHits, displayedResult],
  );
  const arEffectiveShellMode: ShellMode =
    arAutoXray && arProxXrayActive && shellMode === 'assembled' ? 'cutaway' : shellMode;

  useEffect(() => {
    xrSessionRef.current = xrSession;
  }, [xrSession]);

  useEffect(() => {
    arCameraStreamRef.current = arCameraStream;
  }, [arCameraStream]);

  useEffect(() => {
    return () => {
      const s = xrSessionRef.current;
      if (s) {
        void s.end().catch(() => undefined);
      }
      const stream = arCameraStreamRef.current;
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleExitAr = useCallback(() => {
    const s = xrSessionRef.current;
    if (s) {
      void s.end().catch(() => undefined);
    }
    const stream = arCameraStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
    setXrSession(null);
    setArCameraStream(null);
    setArSurfaceFound(false);
    setArPlaced(false);
    setArAimHit(null);
    setArProxXrayActive(false);
  }, []);

  const handlePinArAim = useCallback(() => {
    if (!arAimHit) return;
    const id = `ar-pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setArProbeHits((prev) => [...prev.slice(-1), { ...arAimHit, id }]);
  }, [arAimHit]);

  const handleOpenAr = useCallback(() => {
    setArError(null);
    if (!arCanLaunch) {
      setArFallbackOpen(true);
      return;
    }
    // Request WebXR (or fallback rear camera) directly inside the click gesture so activation stays valid.
    void requestTabletopArSession(arOverlayHostRef.current).then((res) => {
      if (!res.ok) {
        setArError(res.error);
        setArFallbackOpen(true);
        return;
      }
      setShellMode((prev) => (prev === 'assembled' ? 'cutaway' : prev));
      setArExtraYaw(0);
      setArMode(res.mode);
      if (res.mode === 'camera-passthrough') {
        setArCameraStream(res.stream);
        setXrSession(null);
        // Start in honest surface-scan mode so T-101 drops onto the desk instead of floating immediately
        setArSurfaceFound(false);
        setArPlaced(false);
        setArAimHit(null);
        return;
      }
      setArCameraStream(null);
      setArSurfaceFound(false);
      setArPlaced(false);
      setXrSession(res.session);
      res.session.addEventListener(
        'end',
        () => {
          setXrSession(null);
          setArSurfaceFound(false);
          setArPlaced(false);
        },
        { once: true },
      );
    });
  }, [arCanLaunch]);

  const handleOpenInteractiveCutaway = useCallback(() => {
    setShellMode('cutaway');
    setColorMode('composition');
    setDrawerOverride(false);
    setInspectorOpen(false);
    setCinemaMode(true);
    setUseTargetCamera(false);
    setActivePresetId('overview');
    setFocusNonce((n) => n + 1);
  }, []);
  const probe = useSpatialProbe(displayedResult, sampleDistillationProbe);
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

  const focusedTarget = useMemo(
    () => (selectedPartId ? spatialTargets.find((t) => t.id === selectedPartId) ?? null : null),
    [selectedPartId, spatialTargets],
  );

  const calloutTelemetry = useMemo(
    () => formatCalloutTelemetry(selectedRecord),
    [selectedRecord],
  );

  const applyGuideChapter = useCallback((idx: number, chapter: GuideChapter) => {
    directorStopRef.current();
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
  }, []);

  const handleModeChange = useCallback(
    (nextMode: LabMode) => {
      if (nextMode !== 'guide') {
        directorStopRef.current();
      }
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
    [applyGuideChapter, chapterIndex],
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

  const handleSelectPart = useCallback((id: string | null) => {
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

  const handleLoadAutopsyCase = useCallback((ac: AutopsyCase) => {
    setActiveAutopsyId(ac.id);
    setBaselineInput(BASELINE_INPUT);
    setInput(ac.faultyInput);
    setViewingBaseline(false);
    setOverlays(DEFAULT_OVERLAYS_3D);
    setShellMode('cutaway');
    setColorMode('composition');
    setSelectedPartId(ac.clues[0]?.focusPart ?? null);
    setUseTargetCamera(false);
    setActivePresetId(ac.clues[0]?.presetId ?? 'overview');
    setFocusNonce((n) => n + 1);
  }, []);

  const handleLoadQuizItem = useCallback((q: QuizItem) => {
    setActiveQuizId(q.id);
    setBaselineInput(null);
    setViewingBaseline(false);
    setInput(q.setupInput);
    setOverlays(DEFAULT_OVERLAYS_3D);
    setShellMode(q.shellMode ?? 'cutaway');
    setUseTargetCamera(false);
    setActivePresetId(q.cameraPreset ?? 'overview');
    setFocusNonce((n) => n + 1);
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
        const u = Math.min(1, (now - startMs) / durationMs);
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

  const applyDirectorBeat = useCallback(
    ({
      beat,
      resolvedInput,
    }: {
      beat: DistillationDirectorBeat;
      resolvedInput: DistillationInput;
    }) => {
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
    [animateInputTransition],
  );

  const getCurrentInput = useCallback(() => inputRef.current, []);

  const director = useDirectorEngine<DistillationInput, DistillationResult>({
    manifest: guideAudioManifest,
    solve: solveDistillation,
    getCurrentInput,
    onApplyBeat: applyDirectorBeat,
    muted: voiceMuted,
  });

  useEffect(() => {
    directorStopRef.current = () => {
      if (director.script?.source === 'guide') {
        director.stop();
      }
    };
    directorPausedInfoRef.current = Boolean(
      director.script && director.status === 'playing',
    );
  });

  const handlePlayGuidedLab = useCallback(
    (chapter: GuideChapter, startBeatIdx = 0) => {
      const script = getDirectorScriptForChapter(chapter.id);
      if (!script) return;
      setBargeInDismissed(false);
      if (isMobileRef.current) {
        setDrawerOverride(false);
        setInspectorOpen(false);
      }
      director.playScript(script, startBeatIdx);
    },
    [director],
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
    lab: 'distillation',
    missions: DISTILLATION_MISSIONS,
    baseline: BASELINE_INPUT,
    input,
    solve: solveDistillation,
    applyInput: applyMissionInput,
    enabled: mode === 'lab' && !cinemaMode,
    onStart: handleMissionStart,
  });

  const handleGibbsAction = useCallback(
    (action: GibbsClientAction) => {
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
        if (action.openAr) {
          handleOpenAr();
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
        if (action.mode === 'guide') {
          setMode('guide');
          setDrawerOverride(true);
          if (isMobileRef.current) setInspectorOpen(false);
          setWorkbenchTab('operate');
          const ch =
            guideCatalog.chapters[action.chapterIndex ?? chapterIndex] ?? guideCatalog.chapters[0];
          applyGuideChapter(ch.index - 1, ch);
        } else if (action.mode === 'autopsy') {
          setMode('autopsy');
          setDrawerOverride(true);
          if (isMobileRef.current) setInspectorOpen(false);
          setWorkbenchTab('operate');
          if (action.autopsyCaseId) {
            const ac = autopsyCatalog.cases.find((c) => c.id === action.autopsyCaseId);
            if (ac) handleLoadAutopsyCase(ac);
          }
        } else if (action.mode === 'quiz') {
          setMode('quiz');
          setDrawerOverride(true);
          if (isMobileRef.current) setInspectorOpen(false);
          setWorkbenchTab('operate');
          if (action.quizItemId) {
            const qi = quizCatalog.items.find((q) => q.id === action.quizItemId);
            if (qi) handleLoadQuizItem(qi);
          }
        } else {
          handleModeChange('lab');
          if (action.nextInput) {
            setInput(action.nextInput);
          }
        }
      }
    },
    [
      animateInputTransition,
      applyGuideChapter,
      baselineInput,
      chapterIndex,
      director,
      handleLoadAutopsyCase,
      handleLoadQuizItem,
      handleModeChange,
      handleOpenAr,
      physicsAudio,
    ],
  );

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
      chapterIndex,
      activeAutopsyId,
      revealedClueCount: activeAutopsyId ? revealedCluesByCase[activeAutopsyId] ?? 0 : 0,
      autopsySolved: activeAutopsyId ? autopsySolvedIds.includes(activeAutopsyId) : false,
      activeQuizId,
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
      cinemaMode,
      physicsAudio: {
        enabled: physicsAudio.enabled,
        signature: physicsAudio.activeSignature,
        alertLevel: physicsAudio.alertLevel,
      },
      arSupported: arCanLaunch,
      arActive,
    }),
    [
      arActive,
      arCanLaunch,
      probe.gibbsProbes,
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
      activeAutopsyId,
      revealedCluesByCase,
      autopsySolvedIds,
      activeQuizId,
      director.script,
      director.status,
      director.activeBeat,
      director.beatIndex,
      director.totalBeats,
      physicsAudio.activeSignature,
      physicsAudio.alertLevel,
      physicsAudio.enabled,
      xrSession,
      arCameraStream,
    ],
  );

  const stageReady = usePersistentStageReady();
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
        missions={
          mode === 'lab'
            ? {
                done: missions.doneCount,
                total: missions.total,
                open: missions.open,
                onToggle: missions.toggle,
                afterTour: missions.afterTour,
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
              paused={arActive}
              probeMode={probe.active}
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
            frameContentAspect={0.75}
            cinemaMode={cinemaMode}
            cameraPresets={cameraPresets}
            activePresetId={activePresetId}
            focusTarget={focusedTarget}
            useTargetCamera={useTargetCamera}
            spatialTargets={spatialTargets}
            calloutTelemetry={calloutTelemetry}
            focusNonce={focusNonce}
            selectedPartId={selectedPartId}
            onPartSelect={handleSelectPart}
            onToggleGhost={handleToggleGhostFromCallout}
            onToggleIsolate={handleToggleIsolateFromCallout}
            onAskGibbs={handleAskGibbs}
          />
          <StageLoader visible={!stageReady} label="Initializing 3D Column..." />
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
        onSelectPart: (pid) => handleSelectPart(pid),
        extraActionSlot: (
          <button
            type="button"
            data-testid="t101-ar-trigger"
            onClick={handleOpenAr}
            title={
              arCanLaunch
                ? 'Place live T-101 cutaway on your desk (AR)'
                : 'Live Tabletop AR on mobile (or open interactive 3D cutaway)'
            }
            className="glass focus-ring hover-band pointer-events-auto inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-semibold"
            style={{
              color: arCanLaunch ? C.accentPrimary : C.textPrimary,
              borderColor: arCanLaunch ? C.accentPrimary : undefined,
            }}
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{arCanLaunch ? 'Place in AR' : 'Tabletop AR'}</span>
          </button>
        ),
      }}
      workbenchSlot={
        <WorkbenchDrawer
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
          onAnimateInput={(next) => animateInputTransition(next)}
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
          activeAutopsyId={activeAutopsyId}
          onLoadAutopsyCase={handleLoadAutopsyCase}
          onClearAutopsyCase={() => setActiveAutopsyId(null)}
          revealedClueCount={activeAutopsyId ? revealedCluesByCase[activeAutopsyId] ?? 0 : 0}
          onRevealAutopsyClue={(cid, nextCount) =>
            setRevealedCluesByCase((prev) => ({ ...prev, [cid]: nextCount }))
          }
          autopsySolvedIds={autopsySolvedIds}
          onMarkAutopsySolved={(cid) =>
            setAutopsySolvedIds((prev) => (prev.includes(cid) ? prev : [...prev, cid]))
          }
          activeQuizId={activeQuizId}
          onLoadQuizItem={handleLoadQuizItem}
          onClearQuizItem={() => setActiveQuizId(null)}
          quizCompletedIds={quizCompletedIds}
          onMarkQuizCompleted={(qid) =>
            setQuizCompletedIds((prev) => (prev.includes(qid) ? prev : [...prev, qid]))
          }
        />
      }
      inspectorSlot={
        <ComponentInspector
          record={selectedRecord}
          open={inspectorOpen}
          onClose={() => {
            if (selectedPartId) handleSelectPart(null);
            else setInspectorOpen(false);
          }}
          onFocusCamera={(presetId) => {
            setUseTargetCamera(true);
            setActivePresetId(presetId);
            setFocusNonce((n) => n + 1);
          }}
          onOpenProvenance={handleOpenProvenance}
          trayExtractEnabled={trayExtractEnabled}
          onToggleTrayExtract={() => setTrayExtractEnabled((v) => !v)}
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
        director.script && director.status !== 'idle' && !liveCaptionVisible ? (
          <CinematicCaptionOverlay
            variant="director"
            scriptTitle={director.script.title}
            chapterLabel={
              director.script.chapterIndex !== undefined
                ? `CH. ${String(director.script.chapterIndex + 1).padStart(2, '0')}`
                : 'LIVE DEMO'
            }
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
      activePresetId={activePresetId}
      onSelectPreset={(presetId) => {
        setUseTargetCamera(false);
        setActivePresetId(presetId);
        setFocusNonce((n) => n + 1);
      }}
    />
    <FeedbackModal
      isOpen={feedbackOpen}
      onClose={() => setFeedbackOpen(false)}
      equipmentTag="T-101"
    />
    <T101ArDomOverlay
      hostRef={arOverlayHostRef}
      active={arActive}
      mode={arMode}
      surfaceFound={arSurfaceFound}
      surfaceConfidence={arSurfaceStatus.confidence}
      surfaceHint={arSurfaceStatus.hint}
      placed={arPlaced}
      scaleMultiplier={arScale}
      onScaleChange={setArScale}
      onRotateStep={() => setArExtraYaw((y) => y + Math.PI / 4)}
      onPlaceNow={() => setArPlaceNonce((n) => n + 1)}
      onReposition={() => {
        setArAimHit(null);
        setArRepositionNonce((n) => n + 1);
      }}
      onExit={handleExitAr}
      input={input}
      result={displayedResult}
      onInputChange={(next) => {
        setViewingBaseline(false);
        setInput(next);
      }}
      shellMode={arEffectiveShellMode}
      onShellModeChange={setShellMode}
      overlays={overlays}
      onToggleTeardown={() =>
        setOverlays((prev) => ({ ...prev, explode: prev.explode > 0.1 ? 0 : 0.65 }))
      }
      autoXray={arAutoXray}
      onToggleAutoXray={() => setArAutoXray((v) => !v)}
      aimHit={arAimHit}
      probePins={arProbePins}
      onPinAim={handlePinArAim}
      onClearPins={() => setArProbeHits([])}
      physicsAudio={physicsAudio}
      errorMessage={arError}
    />
    {arActive && (
      <T101ArCanvas
        session={xrSession}
        cameraStream={arCameraStream}
        shellMode={arEffectiveShellMode}
        colorMode={colorMode}
        distillState={distillState}
        overlays={overlays}
        scaleMultiplier={arScale}
        extraYawRad={arExtraYaw}
        placeNonce={arPlaceNonce}
        repositionNonce={arRepositionNonce}
        autoXray={arAutoXray}
        probePins={arProbePins}
        onScaleChange={setArScale}
        onExtraYawChange={setArExtraYaw}
        onSurfaceFoundChange={setArSurfaceFound}
        onSurfaceStatusChange={setArSurfaceStatus}
        onPlacedChange={setArPlaced}
        onImpact={(intensity) => physicsAudio.playImpactThud?.(intensity)}
        onAimHitChange={setArAimHit}
        onProximityXrayChange={setArProxXrayActive}
        onSessionError={(msg) => setArError(msg)}
      />
    )}
    <T101ArFallbackModal
      open={arFallbackOpen}
      status={arStatus}
      errorMessage={arError}
      onClose={() => setArFallbackOpen(false)}
      onOpenInteractiveCutaway={handleOpenInteractiveCutaway}
    />
  </>
  );
}
