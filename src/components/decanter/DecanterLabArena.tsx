'use client';

/** The D-101 lab page. Gibbs, the failure costs, the sound and the controls all come from its machine block. */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { EquipmentArenaShell } from '@/components/arena/EquipmentArenaShell';
import { LabOverviewLayer } from '@/components/arena/LabOverviewLayer';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import { GibbsVoiceBar, type PendingGibbsPrompt } from '@/components/lab/GibbsVoiceBar';
import { LabQuizCard } from '@/components/lab/LabGuideQuizCards';
import { PersistentStageViewport, usePersistentStageReady } from '@/components/three/PersistentStageProvider';
import { StageLoader } from '@/components/three/StageLoader';
import overviewAudioManifestJson from '@/data/decanter/overview-audio-manifest.json';
import { DECANTER_OVERVIEW } from '@/data/decanter/overview';
import { DECANTER_QUIZ } from '@/data/decanter/quiz';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import type { ArenaColorOption, ArenaMode, ArenaTeardownConfig } from '@/lib/arena/types';
import { useLabGuideQuiz } from '@/lib/arena/useLabGuideQuiz';
import { useLabOverview, walkthroughStepOf } from '@/lib/arena/useLabOverview';
import { usePhysicsAudio } from '@/lib/audio/usePhysicsAudio';
import { DECANTER_PROVENANCE, decanterCalloutTelemetry, getDecanterComponentRecord, resultToDecanter3dState } from '@/lib/decanter/knowledge';
import { getDecanterPresets } from '@/lib/decanter/presets';
import { sampleDecanterProbe } from '@/lib/decanter/probe';
import { BASELINE_DECANTER_INPUT, type DecanterInput, type DecanterResult } from '@/lib/decanter/schema';
import { solveDecanter } from '@/lib/decanter/solver';
import { C } from '@/lib/design/tokens';
import { universalChannelsToPhysicsAudio } from '@/lib/machine/acousticChannels';
import { DECANTER_MACHINE_BLOCK as BLOCK } from '@/lib/machine/blocks/decanterBlock';
import { buildDecanterSpatialTargets } from '@/lib/three/decanterSpatial';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import { DECANTER_MODEL_ENTRY, DEFAULT_OVERLAYS_3D, type ColorMode3D, type ShellMode, type StageOverlays3D } from '@/lib/three/types';
import { useSpatialProbe } from '@/lib/three/useSpatialProbe';
import { DecanterInspector } from './DecanterInspector';
import { DecanterWorkbench, type DecanterWorkbenchTab } from './DecanterWorkbench';

const MODES: Array<{ id: ArenaMode; label: string }> = [
  { id: 'lab', label: 'Lab' },
  { id: 'quiz', label: 'Quiz' },
];
const COLOR_OPTIONS: ArenaColorOption[] = [
  { id: 'realistic', label: 'Real' },
  { id: 'composition', label: 'Layers' },
];
const TEARDOWN: ArenaTeardownConfig = {
  title: 'Take apart',
  stages: [
    { maxProgress: 0.05, label: 'Assembled' },
    { maxProgress: 0.35, label: 'Stage 1: Top shell and diverter up' },
    { maxProgress: 0.7, label: 'Stage 2: Plate pack out' },
    { maxProgress: 1.0, label: 'Stage 3: Weir out' },
  ],
  presets: [
    { label: 'Closed', value: 0 },
    { label: 'Plates out', value: 0.7 },
    { label: 'All apart', value: 1.0 },
  ],
};
const LAB_CHIPS = ['Why does soap ruin the split?', 'Show me the emulsion band', 'What if the glycerol valve sticks shut?'];
const QUICK_CHIPS: Record<ArenaMode, string[]> = {
  guide: LAB_CHIPS,
  lab: LAB_CHIPS,
  autopsy: LAB_CHIPS,
  quiz: ['Give me a hint without the answer', 'Show me the part this is about'],
};
const NUM_KEYS = ['feedFlowM3h', 'glycerolVolPct', 'tempC', 'dropletMicron', 'soapPpm', 'interfaceSetPct', 'plateFoulingPct'] as const;
const isTab = (t: string): t is DecanterWorkbenchTab => t === 'operate' || t === 'separation' || t === 'provenance';

const STATUS: Record<DecanterResult['regime'], { label: string; color: string }> = {
  separating: { label: 'In spec', color: C.statusSuccess },
  off_spec: { label: 'Off spec', color: C.statusWarning },
  emulsion_carryover: { label: 'Emulsion over the weir', color: C.statusError },
  glycerol_over_weir: { label: 'Glycerol over the weir', color: C.statusError },
  interface_lost: { label: 'Interface lost', color: C.statusError },
};

/** What the universal Gibbs adapter can ask this page to do. */
interface GibbsAction {
  kind: string;
  narration: string;
  nextInput?: DecanterInput;
  mode?: ArenaMode;
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  cameraPreset?: string;
  selectPartId?: string;
  explode?: number;
  ghost?: boolean;
  isolate?: boolean;
  pidTags?: boolean;
  flowPath?: boolean;
  heatPath?: boolean;
  physicsAudioEnabled?: boolean;
  cinemaMode?: boolean;
}

function TelemetryStrip({ result, viewingBaseline }: { result: DecanterResult; viewingBaseline: boolean }) {
  const status = STATUS[result.regime];
  const Icon = result.regime === 'separating' ? CheckCircle2 : AlertTriangle;
  return (
    <div className="glass pointer-events-auto hidden h-[40px] shrink-0 items-center gap-2 rounded-full px-2.5 font-mono text-[10.5px] lg:flex" style={{ color: C.textPrimary }}>
      {viewingBaseline && (
        <span className="rounded-full px-2 py-0.5 text-[9.5px] font-extrabold tracking-wider" style={{ backgroundColor: C.chipBg, color: C.chipText }}>
          BASELINE
        </span>
      )}
      <span>
        Glycerol in fuel <strong>{result.glycerolInBiodieselPct.toFixed(2)} %</strong>
      </span>
      <span className="hidden 2xl:inline">
        Interface <strong>{result.interfacePct.toFixed(0)} %</strong>
      </span>
      <span className="flex items-center gap-1 font-bold" style={{ color: status.color }}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {status.label}
      </span>
    </div>
  );
}

function LegendDot({ color, children }: { color: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-full ring-1 ring-black/20" style={{ backgroundColor: color }} aria-hidden="true" />
      {children}
    </span>
  );
}

export function DecanterLabArena() {
  const searchParams = useSearchParams();
  const { isMobile, isConstrained } = useDeviceGraphicsProfile();

  const [mode, setMode] = useState<ArenaMode>(() => (searchParams.get('mode') === 'quiz' ? 'quiz' : 'lab'));
  const [drawerOverride, setDrawerOverride] = useState<boolean | null>(null);
  const [workbenchTab, setWorkbenchTab] = useState<DecanterWorkbenchTab>('operate');
  const [lowPowerOverride, setLowPowerOverride] = useState<boolean | null>(null);
  const drawerOpen = drawerOverride ?? !isMobile;
  const lowPower = lowPowerOverride ?? isConstrained;

  const [input, setInput] = useState<DecanterInput>(BASELINE_DECANTER_INPUT);
  const [baselineInput, setBaselineInput] = useState<DecanterInput | null>(null);
  const [viewingBaseline, setViewingBaseline] = useState(false);

  const [shellMode, setShellMode] = useState<ShellMode>('cutaway');
  const [colorMode, setColorMode] = useState<ColorMode3D>('realistic');
  // Falling drops are the point of a decanter, so they show from the start.
  const [overlays, setOverlays] = useState<StageOverlays3D>(() => ({ ...DEFAULT_OVERLAYS_3D, flowPath: true }));
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [activePresetId, setActivePresetId] = useState('overview');
  const [useTargetCamera, setUseTargetCamera] = useState(false);
  const [focusNonce, setFocusNonce] = useState(0);

  const [focusedProvenanceId, setFocusedProvenanceId] = useState<string | null>(null);
  const [pendingGibbsPrompt, setPendingGibbsPrompt] = useState<PendingGibbsPrompt | null>(null);
  const [highlighted, setHighlighted] = useState<ReadonlySet<string>>(() => new Set());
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
  const liveResult = useMemo(() => solveDecanter(activeInput), [activeInput]);
  const deferredInput = useDeferredValue(activeInput);
  const panelResult = useMemo(() => (deferredInput === activeInput ? liveResult : solveDecanter(deferredInput)), [activeInput, deferredInput, liveResult]);
  const baselineResult = useMemo(() => (baselineInput ? solveDecanter(baselineInput) : null), [baselineInput]);
  const audioParams = useMemo(() => universalChannelsToPhysicsAudio(BLOCK.toAcousticChannels(liveResult)), [liveResult]);
  const physicsAudio = usePhysicsAudio(audioParams);
  const { setEnabled: setAudioEnabled } = physicsAudio;
  const probe = useSpatialProbe(liveResult, sampleDecanterProbe);

  const cameraPresets = useMemo(() => getDecanterPresets(), []);
  const decanterState = useMemo(() => resultToDecanter3dState(liveResult), [liveResult]);
  const record = useMemo(() => getDecanterComponentRecord(selectedPartId, liveResult), [selectedPartId, liveResult]);
  const spatialTargets = useMemo(
    () => buildDecanterSpatialTargets({ explode: overlays.explode, interfaceM: liveResult.interfaceM }),
    [liveResult.interfaceM, overlays.explode],
  );
  const focusTarget = useMemo(() => spatialTargets.find((t) => t.id === selectedPartId) ?? null, [selectedPartId, spatialTargets]);
  const calloutTelemetry = selectedPartId ? decanterCalloutTelemetry(selectedPartId, liveResult) : null;

  const animateInputsTo = useCallback((target: DecanterInput) => {
    if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
    const start = { ...inputRef.current };
    const changed = new Set<string>(NUM_KEYS.filter((k) => Math.abs(target[k] - start[k]) > 1e-7));
    if (target.levelValve !== start.levelValve) changed.add('levelValve');
    setHighlighted(changed);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setHighlighted(new Set()), 2200);
    const t0 = performance.now();
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / 640);
      const ease = 1 - (1 - u) ** 3;
      const next = { ...target };
      for (const k of NUM_KEYS) next[k] = start[k] + (target[k] - start[k]) * ease;
      next.levelValve = u >= 0.5 ? target.levelValve : start.levelValve;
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

  const overview = useLabOverview(DECANTER_OVERVIEW, {
    inputRef,
    mayOffer: mode === 'lab' && !searchParams.get('mode'),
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
  // The callbacks are stable; the object is not, so memos depend on these and never on `overview`.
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
      setOverlays((p) => ({ ...p, ghost: false, isolate: false, pidTags: false }));
    },
    [clearShown, showView],
  );

  const bumpFocus = useCallback(() => setFocusNonce((n) => n + 1), []);
  const guide = useLabGuideQuiz(
    DECANTER_QUIZ,
    solveDecanter,
    {
      baseline: BASELINE_DECANTER_INPUT,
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
      selectPart: handleSelectPart,
      setSelectedPartId,
      setUseTargetCamera,
      setActivePresetId,
      bumpFocus,
    },
    { ...overview, manifest: overviewAudioManifestJson as GuideAudioManifest },
  );
  const { director, onEnterMode } = guide;

  const handleModeChange = useCallback(
    (next: ArenaMode) => {
      const target = next === 'quiz' ? 'quiz' : 'lab';
      setCinemaMode(false);
      setMode(target);
      setDrawerOverride(true);
      setViewingBaseline(false);
      setWorkbenchTab('operate');
      onEnterMode(target);
    },
    [onEnterMode],
  );

  const setCinema = useCallback((on: boolean) => {
    setCinemaMode(on);
    setDrawerOverride(on ? false : !isMobileRef.current);
    if (on) setInspectorOpen(false);
  }, []);

  const handleAskGibbs = useCallback((prompt: string) => setPendingGibbsPrompt({ nonce: Date.now(), text: prompt }), []);
  const openSource = useCallback((id: string) => {
    setCinemaMode(false);
    setFocusedProvenanceId(id);
    setWorkbenchTab('provenance');
    setDrawerOverride(true);
  }, []);

  const handleGibbsAction = useCallback(
    (act: GibbsAction) => {
      if (handleOverviewAction(act, director)) return;
      if (act.kind === 'update_machine_controls' && act.nextInput) {
        setViewingBaseline(false);
        animateInputsTo(act.nextInput);
        return;
      }
      if (act.kind !== 'machine_view') return;
      if (act.mode) handleModeChange(act.mode);
      if (act.shellMode) setShellMode(act.shellMode);
      if (act.colorMode) setColorMode(act.colorMode);
      if (act.cinemaMode !== undefined) setCinema(act.cinemaMode);
      if (act.physicsAudioEnabled !== undefined) setAudioEnabled(act.physicsAudioEnabled);
      if (act.selectPartId) {
        clearShown();
        setSelectedPartId(act.selectPartId);
        setInspectorOpen(!isMobileRef.current);
        setUseTargetCamera(!act.cameraPreset);
        bumpFocus();
      }
      if (act.cameraPreset) {
        setUseTargetCamera(false);
        setActivePresetId(act.cameraPreset);
        bumpFocus();
      }
      setOverlays((p) => ({
        ...p,
        explode: act.explode === undefined ? p.explode : Math.max(0, Math.min(1, act.explode)),
        flowPath: act.flowPath ?? p.flowPath,
        heatPath: act.heatPath ?? p.heatPath,
        pidTags: act.pidTags ?? p.pidTags,
        isolate: act.isolate ?? (act.ghost ? false : p.isolate),
        ghost: act.ghost ?? (act.isolate ? false : p.ghost),
      }));
    },
    [animateInputsTo, bumpFocus, clearShown, director, handleModeChange, handleOverviewAction, setAudioEnabled, setCinema],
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
    cinemaMode,
    physicsAudio: { enabled: physicsAudio.enabled, signature: physicsAudio.activeSignature, alertLevel: physicsAudio.alertLevel },
    walkthroughStep: walkthroughStepOf(director),
  };

  const toggleGhost = () => setOverlays((p) => ({ ...p, ghost: !p.ghost, isolate: p.ghost ? p.isolate : false }));
  const toggleIsolate = () => setOverlays((p) => ({ ...p, isolate: !p.isolate, ghost: p.isolate ? p.ghost : false }));
  const bold = colorMode === 'composition';

  return (
    <>
      <EquipmentArenaShell
        holdTour={overview.holdsScreen}
        storyPlaying={overview.playing}
        storyMode={overview.watching ? (director.pausedByBargeIn ? 'asking' : 'watching') : null}
        overviewSlot={
          <LabOverviewLayer
            overview={DECANTER_OVERVIEW}
            ctl={overview}
            director={director}
            drawerOpen={drawerOpen}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            canReplay={stageReady && mode === 'lab' && director.status === 'idle' && !cinemaMode}
          />
        }
        probe={{
          active: probe.active,
          count: probe.count,
          onToggle: probe.toggle,
          onClear: probe.clear,
          pins: probe.pins,
          onRemove: (id) => probe.onProbeEvent({ kind: 'remove', id }),
          onAsk: () => handleAskGibbs(probe.count >= 2 ? 'Why are my two probe readings different?' : 'What does my probe reading tell me about this spot?'),
          hint: 'Click anywhere on the decanter to drop a probe: either liquid, the plates, the weir or the outlets.',
        }}
        stageSlot={
          <div className="absolute inset-0">
            <PersistentStageViewport
              probeMode={probe.active}
              probePins={probe.pins}
              onProbeEvent={probe.onProbeEvent}
              model={DECANTER_MODEL_ENTRY}
              shellMode={shellMode}
              colorMode={colorMode}
              decanterState={decanterState}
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
              frameContentAspect={2}
              cinemaMode={cinemaMode}
            />
            {!stageReady && <StageLoader visible label="Filling the decanter..." />}
          </div>
        }
        headerProps={{
          mode,
          modes: MODES,
          onModeChange: handleModeChange,
          equipmentTag: 'D-101 · Gravity Decanter',
          telemetrySlot: <TelemetryStrip result={liveResult} viewingBaseline={viewingBaseline} />,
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
          colorModeOptions: COLOR_OPTIONS,
          teardownConfig: TEARDOWN,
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
          <DecanterWorkbench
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
            highlighted={highlighted}
            onResetToBaseline={() => {
              setViewingBaseline(false);
              animateInputsTo(BASELINE_DECANTER_INPUT);
            }}
            result={panelResult}
            baselineResult={baselineResult}
            onPinBaseline={() => setBaselineInput(input)}
            onClearBaseline={() => {
              setBaselineInput(null);
              setViewingBaseline(false);
            }}
            focusedProvenanceId={focusedProvenanceId}
            onOpenProvenance={openSource}
            onAskGibbs={handleAskGibbs}
            modeSlot={
              mode === 'quiz' ? (
                <LabQuizCard
                  tag={DECANTER_QUIZ.tag}
                  items={DECANTER_QUIZ.quiz}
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
          <DecanterInspector
            record={record}
            open={inspectorOpen}
            onClose={() => setInspectorOpen(false)}
            onFocusCamera={handleSelectCameraPreset}
            onOpenProvenance={openSource}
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
        phaseLegendSlot={
          <div className="glass pointer-events-auto hidden flex-wrap items-center justify-center gap-3 rounded-full px-3 py-1 text-[11px] font-medium sm:flex" style={{ color: C.textPrimary }}>
            <LegendDot color={bold ? '#fbbf24' : '#e3ab35'}>Biodiesel</LegendDot>
            <LegendDot color="#f5efe0">Emulsion</LegendDot>
            <LegendDot color={bold ? '#2563eb' : '#7a3414'}>Glycerol</LegendDot>
          </div>
        }
        copilotSlot={
          <GibbsVoiceBar<typeof gibbsContext, GibbsAction>
            equipment="decanter"
            context={gibbsContext}
            pendingPrompt={pendingGibbsPrompt}
            onExecuteAction={handleGibbsAction}
            onFocusPart={handleSelectPart}
            onOpenProvenance={openSource}
            provenanceEntries={DECANTER_PROVENANCE.entries}
            quickChipsByMode={QUICK_CHIPS}
            placeholder={'Ask about the decanter, e.g. "Why does soap ruin the split?"'}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            {...guide.gibbsDirectorProps}
          />
        }
        cameraPresets={cameraPresets}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectCameraPreset}
      />
      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} equipmentTag="D-101" />
    </>
  );
}
