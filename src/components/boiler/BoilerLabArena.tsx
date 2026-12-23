'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { EquipmentArenaShell } from '@/components/arena/EquipmentArenaShell';
import { LabOverviewLayer } from '@/components/arena/LabOverviewLayer';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import { GibbsVoiceBar, type PendingGibbsPrompt } from '@/components/lab/GibbsVoiceBar';
import { PersistentStageViewport, usePersistentStageReady } from '@/components/three/PersistentStageProvider';
import { StageLoader } from '@/components/three/StageLoader';
import overviewAudioManifestJson from '@/data/boiler/overview-audio-manifest.json';
import { BOILER_OVERVIEW } from '@/data/boiler/overview';
import provenanceJson from '@/data/boiler/provenance.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import type { LabGuideCatalog } from '@/lib/arena/labGuide';
import type { ArenaColorOption, ArenaMode, ArenaTeardownConfig } from '@/lib/arena/types';
import { useLabGuideQuiz } from '@/lib/arena/useLabGuideQuiz';
import { useLabOverview, walkthroughStepOf } from '@/lib/arena/useLabOverview';
import { usePhysicsAudio } from '@/lib/audio/usePhysicsAudio';
import { boilerCalloutTelemetry, getBoilerComponent } from '@/lib/boiler/knowledge';
import { getBoilerPresets } from '@/lib/boiler/presets';
import { BASELINE_BOILER_INPUT, BOILER_INPUT_LIMITS, type BoilerInput, type BoilerNumericKey, type BoilerResult } from '@/lib/boiler/schema';
import { solveBoiler } from '@/lib/boiler/solver';
import { resultToBoiler3dState } from '@/lib/boiler/state3d';
import { C } from '@/lib/design/tokens';
import type { LabStageAction } from '@/lib/gibbs/labStage';
import { universalChannelsToPhysicsAudio } from '@/lib/machine/acousticChannels';
import { BOILER_MACHINE_BLOCK } from '@/lib/machine/blocks/boilerBlock';
import { buildBoilerSpatialTargets } from '@/lib/three/boilerSpatial';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import { BOILER_MODEL_ENTRY, DEFAULT_OVERLAYS_3D, type ColorMode3D, type ShellMode, type StageOverlays3D } from '@/lib/three/types';
import { BoilerInspector } from './BoilerInspector';
import { BoilerWorkbench, type BoilerWorkbenchTab } from './BoilerWorkbench';

/** What the universal Gibbs adapter sends back (src/lib/machine/gibbsAdapter.ts). */
type BoilerGibbsAction =
  | LabStageAction
  | { kind: 'update_machine_controls'; narration: string; nextInput: BoilerInput; prevInput: BoilerInput }
  | {
      kind: 'machine_view';
      narration: string;
      cameraPreset?: string;
      selectPartId?: string;
      shellMode?: ShellMode;
      colorMode?: ColorMode3D;
      explode?: number;
      ghost?: boolean;
      isolate?: boolean;
      pidTags?: boolean;
      flowPath?: boolean;
      heatPath?: boolean;
      physicsAudioEnabled?: boolean;
      cinemaMode?: boolean;
    };

/** No Guide, Autopsy or Quiz catalogue yet: the hook only runs the story's director. */
const NO_GUIDE: LabGuideCatalog<BoilerInput, BoilerResult, BoilerWorkbenchTab> = { tag: 'B-101', chapters: [], scripts: [], quiz: [] };
const MODES: Array<{ id: ArenaMode; label: string }> = [{ id: 'lab', label: 'Lab' }];
const COLOR_OPTIONS: ArenaColorOption[] = [
  { id: 'realistic', label: 'Real' },
  { id: 'temperature', label: 'Metal temperature' },
];
const TEARDOWN_CONFIG: ArenaTeardownConfig = {
  title: 'Take apart',
  stages: [
    { maxProgress: 0.05, label: 'Assembled' },
    { maxProgress: 0.35, label: 'Stage 1: Casing off' },
    { maxProgress: 0.7, label: 'Stage 2: Tube wall forward' },
    { maxProgress: 1.0, label: 'Stage 3: Steam drum lifted' },
  ],
  presets: [
    { label: 'Closed', value: 0 },
    { label: 'Casing off', value: 0.35 },
    { label: 'All apart', value: 1.0 },
  ],
};
const LAB_CHIPS = ['Why does scale overheat the tubes?', 'What happens if the water runs low?', 'Where does the heat go?'];
const QUICK_CHIPS: Record<ArenaMode, string[]> = { lab: LAB_CHIPS, guide: LAB_CHIPS, autopsy: LAB_CHIPS, quiz: LAB_CHIPS };
const NUM_KEYS = Object.keys(BOILER_INPUT_LIMITS) as BoilerNumericKey[];
const isTab = (t: string): t is BoilerWorkbenchTab => t === 'operate' || t === 'heat' || t === 'provenance';

function TelemetryStrip({ result, viewingBaseline }: { result: BoilerResult; viewingBaseline: boolean }) {
  const report = BOILER_MACHINE_BLOCK.evaluateFailures(result);
  const ok = report.severity === 'normal';
  const color = ok ? C.statusSuccess : report.severity === 'caution' ? C.statusWarning : C.statusError;
  const badge = ok ? 'In spec' : report.severity === 'caution' ? 'Caution' : result.trip ? 'Tripped' : 'Damage';
  return (
    <div className="glass pointer-events-auto hidden h-[40px] shrink-0 items-center gap-2 rounded-full px-2.5 font-mono text-[10.5px] lg:flex" style={{ color: C.textPrimary }}>
      {viewingBaseline && (
        <span className="rounded-full px-2 py-0.5 text-[9.5px] font-extrabold" style={{ backgroundColor: C.chipBg, color: C.chipText }}>BASELINE</span>
      )}
      <strong>{result.pressureBarG.toFixed(1)} bar</strong>
      <strong>{Math.round(result.steamKgH).toLocaleString('en-US')} kg/h</strong>
      <strong className="hidden 2xl:inline">steel {result.tubeMetalC.toFixed(0)} °C</strong>
      <span className="flex items-center gap-1 font-bold" style={{ color }}>
        {ok ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
        {badge}
      </span>
    </div>
  );
}

export function BoilerLabArena() {
  const searchParams = useSearchParams();
  const { isMobile, isConstrained } = useDeviceGraphicsProfile();

  const [drawerOverride, setDrawerOverride] = useState<boolean | null>(null);
  const [workbenchTab, setWorkbenchTab] = useState<BoilerWorkbenchTab>('operate');
  const [lowPowerOverride, setLowPowerOverride] = useState<boolean | null>(null);
  const drawerOpen = drawerOverride ?? !isMobile;
  const lowPower = lowPowerOverride ?? isConstrained;

  const [input, setInput] = useState<BoilerInput>(BASELINE_BOILER_INPUT);
  const [baselineInput, setBaselineInput] = useState<BoilerInput | null>(null);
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
  const [pendingGibbsPrompt, setPendingGibbsPrompt] = useState<PendingGibbsPrompt | null>(null);
  const [highlighted, setHighlighted] = useState<ReadonlySet<keyof BoilerInput>>(() => new Set());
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
  const liveResult = useMemo(() => solveBoiler(activeInput), [activeInput]);
  // The 3D and the readouts follow every tick; the workbench may lag a frame behind.
  const workbenchResult = useDeferredValue(liveResult);
  const baselineResult = useMemo(() => (baselineInput ? solveBoiler(baselineInput) : null), [baselineInput]);
  const audioParams = useMemo(() => universalChannelsToPhysicsAudio(BOILER_MACHINE_BLOCK.toAcousticChannels(liveResult)), [liveResult]);
  const physicsAudio = usePhysicsAudio(audioParams);

  const cameraPresets = useMemo(() => getBoilerPresets(), []);
  const boilerState = useMemo(() => resultToBoiler3dState(liveResult), [liveResult]);
  const selectedRecord = useMemo(() => getBoilerComponent(selectedPartId, liveResult), [selectedPartId, liveResult]);
  const spatialTargets = useMemo(() => buildBoilerSpatialTargets({ explode: overlays.explode }), [overlays.explode]);
  const focusTarget = useMemo(() => spatialTargets.find((t) => t.id === selectedPartId) ?? null, [selectedPartId, spatialTargets]);
  const calloutTelemetry = useMemo(() => (selectedPartId ? boilerCalloutTelemetry(selectedPartId, liveResult) : null), [selectedPartId, liveResult]);

  const animateInputsTo = useCallback((target: BoilerInput) => {
    if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
    const start = { ...inputRef.current };
    const changed = new Set<keyof BoilerInput>(NUM_KEYS.filter((k) => Math.abs(target[k] - start[k]) > 1e-7));
    if (target.burnerMode !== start.burnerMode) changed.add('burnerMode');
    if (target.tripsBypassed !== start.tripsBypassed) changed.add('tripsBypassed');
    setHighlighted(changed);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setHighlighted(new Set()), 2200);

    const t0 = performance.now();
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / 640);
      const ease = 1 - (1 - u) ** 3;
      // Switches go over at once, so a trip never flickers half way.
      const next = { ...target };
      for (const k of NUM_KEYS) next[k] = start[k] + (target[k] - start[k]) * ease;
      setInput(u < 1 ? next : target);
      animRafRef.current = u < 1 ? requestAnimationFrame(step) : null;
    };
    animRafRef.current = requestAnimationFrame(step);
  }, []);

  const showView = useCallback((presetId: string) => {
    setUseTargetCamera(false);
    setActivePresetId(presetId);
    setFocusNonce((n) => n + 1);
    setSelectedPartId(null);
    setInspectorOpen(false);
  }, []);

  const overview = useLabOverview(BOILER_OVERVIEW, {
    inputRef,
    mayOffer: !searchParams.get('mode'),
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
  });
  const { clearShown, handleGibbsAction: handleOverviewAction, labelsFor } = overview;
  const stageLabels = useMemo(() => labelsFor(liveResult, spatialTargets), [labelsFor, liveResult, spatialTargets]);

  const handleSelectPart = useCallback(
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

  const handleSelectCameraPreset = useCallback(
    (presetId: string) => {
      clearShown();
      showView(presetId);
      // Opening "Taken apart" pulls the boiler apart; leaving it puts it back together.
      const explode = presetId === 'teardown' ? 0.85 : activePresetId === 'teardown' ? 0 : null;
      setOverlays((p) => ({ ...p, ghost: false, isolate: false, pidTags: false, explode: explode ?? p.explode }));
    },
    [activePresetId, clearShown, showView],
  );

  const guide = useLabGuideQuiz(
    NO_GUIDE,
    solveBoiler,
    {
      baseline: BASELINE_BOILER_INPUT,
      inputRef,
      isMobileRef,
      muted: voiceMuted,
      animateInputsTo,
      isWorkbenchTab: isTab,
      setWorkbenchTab,
      setShellMode,
      setColorMode,
      setOverlays,
      setMode: () => {},
      setDrawerOverride,
      setInspectorOpen,
      setViewingBaseline,
      selectPart: handleSelectPart,
      setSelectedPartId,
      setUseTargetCamera,
      setActivePresetId,
      bumpFocus: () => setFocusNonce((n) => n + 1),
    },
    { ...overview, manifest: overviewAudioManifestJson as GuideAudioManifest },
  );

  const handleToggleCinemaMode = useCallback(() => {
    setCinemaMode((prev) => {
      setDrawerOverride(prev ? !isMobileRef.current : false);
      if (!prev) setInspectorOpen(false);
      return !prev;
    });
  }, []);

  const handleAskGibbs = useCallback((prompt: string) => setPendingGibbsPrompt({ nonce: Date.now(), text: prompt }), []);
  const openProvenance = useCallback((pid: string) => {
    setCinemaMode(false);
    setFocusedProvenanceId(pid);
    setWorkbenchTab('provenance');
    setDrawerOverride(true);
  }, []);
  const toggleGhost = useCallback(() => setOverlays((p) => ({ ...p, ghost: !p.ghost, isolate: p.ghost ? p.isolate : false })), []);
  const toggleIsolate = useCallback(() => setOverlays((p) => ({ ...p, isolate: !p.isolate, ghost: p.isolate ? p.ghost : false })), []);

  const { director } = guide;
  const storyPaused = director.pausedByBargeIn;
  const walkthroughStep = walkthroughStepOf(director);
  const setAudioEnabled = physicsAudio.setEnabled;
  const handleGibbsAction = useCallback(
    (act: BoilerGibbsAction) => {
      // Point at a part, or play one stop of the story: the same in every lab.
      if (handleOverviewAction(act, director)) return;
      if (act.kind === 'update_machine_controls') {
        setViewingBaseline(false);
        animateInputsTo(act.nextInput);
        return;
      }
      if (act.kind !== 'machine_view') return;
      if (act.shellMode) setShellMode(act.shellMode);
      // The adapter offers every lab's colour views; the boiler has two.
      if (COLOR_OPTIONS.some((o) => o.id === act.colorMode)) setColorMode(act.colorMode!);
      if (act.physicsAudioEnabled !== undefined) setAudioEnabled(act.physicsAudioEnabled);
      if (act.cinemaMode !== undefined && !storyPaused) {
        setCinemaMode(act.cinemaMode);
        if (act.cinemaMode) setDrawerOverride(false);
      }
      if (act.cameraPreset) showView(act.cameraPreset);
      if (act.selectPartId) {
        setSelectedPartId(act.selectPartId);
        // Over a paused story the part glows, but no inspector covers it.
        setInspectorOpen(!isMobileRef.current && !storyPaused);
        setUseTargetCamera(!act.cameraPreset);
        setFocusNonce((n) => n + 1);
      }
      setOverlays((p) => ({
        ...p,
        explode: act.explode === undefined ? p.explode : Math.min(1, Math.max(0, act.explode)),
        flowPath: act.flowPath ?? p.flowPath,
        heatPath: act.heatPath ?? p.heatPath,
        pidTags: act.pidTags ?? p.pidTags,
        isolate: act.isolate ?? (act.ghost ? false : p.isolate),
        ghost: act.ghost ?? (act.isolate ? false : p.ghost),
      }));
    },
    [animateInputsTo, director, handleOverviewAction, setAudioEnabled, showView, storyPaused],
  );

  const gibbsContext = useMemo(
    () => ({
      mode: 'lab' as ArenaMode,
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
      cinemaMode,
      walkthroughStep,
      physicsAudio: { enabled: physicsAudio.enabled, signature: physicsAudio.activeSignature, alertLevel: physicsAudio.alertLevel },
    }),
    [
      activePresetId, baselineInput, cinemaMode, colorMode, drawerOpen, input, inspectorOpen, overlays, physicsAudio.activeSignature,
      physicsAudio.alertLevel, physicsAudio.enabled, selectedPartId, shellMode, viewingBaseline, walkthroughStep, workbenchTab,
    ],
  );

  const legendSlot =
    overlays.flowPath || overlays.heatPath ? (
      <div className="glass pointer-events-auto flex items-center gap-3 rounded-full px-3 py-1 text-[11px] font-medium" style={{ color: C.textPrimary }}>
        {overlays.flowPath && (
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-sky-400" aria-hidden="true" />Water going round</span>
        )}
        {overlays.heatPath && (
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-orange-400" aria-hidden="true" />Hot gas</span>
        )}
      </div>
    ) : undefined;

  return (
    <>
      <EquipmentArenaShell
        holdTour={overview.holdsScreen}
        storyPlaying={overview.playing}
        storyMode={overview.watching ? (storyPaused ? 'asking' : 'watching') : null}
        overviewSlot={
          <LabOverviewLayer
            overview={BOILER_OVERVIEW}
            ctl={overview}
            director={guide.director}
            drawerOpen={drawerOpen}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            canReplay={stageReady && guide.director.status === 'idle' && !cinemaMode}
          />
        }
        stageSlot={
          <div className="absolute inset-0">
            <PersistentStageViewport
              model={BOILER_MODEL_ENTRY}
              shellMode={shellMode}
              colorMode={colorMode}
              boilerState={boilerState}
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
              onToggleGhost={toggleGhost}
              onToggleIsolate={toggleIsolate}
              onAskGibbs={handleAskGibbs}
              drawerOffsetPx={drawerOpen ? 372 : 0}
              inspectorOpen={inspectorOpen}
              frameContentAspect={1.35}
              cinemaMode={cinemaMode}
            />
            {!stageReady && <StageLoader visible label="Lighting the B-101 boiler..." />}
          </div>
        }
        headerProps={{
          mode: 'lab',
          onModeChange: () => {},
          modes: MODES,
          equipmentTag: 'B-101 · Steam Boiler',
          telemetrySlot: <TelemetryStrip result={liveResult} viewingBaseline={viewingBaseline} />,
          drawerOpen,
          onToggleDrawer: () => {
            if (!drawerOpen) setCinemaMode(false);
            setDrawerOverride(!drawerOpen);
          },
          cinemaMode,
          onToggleCinemaMode: handleToggleCinemaMode,
          lowPower,
          onToggleLowPower: () => setLowPowerOverride(!lowPower),
          drawerBadgeText: liveResult.warnings.length > 0 ? String(liveResult.warnings.length) : null,
          drawerBadgeTone: 'warning',
          onOpenFeedback: () => setFeedbackOpen(true),
          physicsAudio,
        }}
        principleAidsProps={{
          shellMode,
          onShellModeChange: setShellMode,
          colorMode,
          onColorModeChange: setColorMode,
          colorModeOptions: COLOR_OPTIONS,
          teardownConfig: TEARDOWN_CONFIG,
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
          <BoilerWorkbench
            open={drawerOpen}
            onClose={() => setDrawerOverride(false)}
            tab={workbenchTab}
            onTabChange={setWorkbenchTab}
            input={input}
            onInputChange={(next) => {
              if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
              setViewingBaseline(false);
              setInput(next);
            }}
            highlighted={highlighted}
            onResetToBaseline={() => {
              setViewingBaseline(false);
              animateInputsTo(BASELINE_BOILER_INPUT);
            }}
            result={workbenchResult}
            baselineResult={baselineResult}
            onPinBaseline={() => setBaselineInput(input)}
            onClearBaseline={() => {
              setBaselineInput(null);
              setViewingBaseline(false);
            }}
            focusedProvenanceId={focusedProvenanceId}
            onOpenProvenance={openProvenance}
            onAskGibbs={handleAskGibbs}
          />
        }
        inspectorSlot={
          <BoilerInspector
            record={selectedRecord}
            open={inspectorOpen}
            onClose={() => setInspectorOpen(false)}
            onFocusCamera={handleSelectCameraPreset}
            onOpenProvenance={openProvenance}
            ghostActive={Boolean(overlays.ghost)}
            isolateActive={overlays.isolate}
            onToggleGhost={toggleGhost}
            onToggleIsolate={toggleIsolate}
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
          <GibbsVoiceBar<typeof gibbsContext, BoilerGibbsAction>
            equipment="boiler"
            context={gibbsContext}
            pendingPrompt={pendingGibbsPrompt}
            onExecuteAction={handleGibbsAction}
            onFocusPart={handleSelectPart}
            onOpenProvenance={openProvenance}
            provenanceEntries={provenanceJson.entries}
            quickChipsByMode={QUICK_CHIPS}
            placeholder={'Ask about the boiler, e.g. "Why does scale burn a tube?"'}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            {...guide.gibbsDirectorProps}
          />
        }
        cameraPresets={cameraPresets}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectCameraPreset}
      />
      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} equipmentTag="B-101" />
    </>
  );
}
