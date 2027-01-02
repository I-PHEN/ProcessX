'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, CheckCircle2, Flame, Layers, Wind } from 'lucide-react';
import { ArenaBottomDock } from '@/components/arena/ArenaBottomDock';
import { ArenaHeader } from '@/components/arena/ArenaHeader';
import { StoryPlayer } from '@/components/arena/StoryPlayer';
import { GuidedTour, type TourStep } from '@/components/arena/GuidedTour';
import { WalkthroughInvite } from '@/components/arena/WalkthroughInvite';
import { YourTurnSheet, type YourTurnPhase } from '@/components/arena/YourTurnSheet';
import { PLANT_COOLING_CHALLENGE, PLANT_WALKTHROUGH, baselineResult, scoreYourTurn, type PlantStageVocabulary } from '@/data/plant/director-scripts';
import { ARENA_MODES } from '@/lib/arena/modes';
import { track, trackOnce } from '@/lib/analytics/track';
import { recordWin } from '@/lib/capture/firstWin';
import plantGuideManifestJson from '@/data/plant/guide-audio-manifest.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { emptyStage, resolveBeatStage, type BeatStage } from '@/lib/arena/stageActions';
import { chemicalParticleBudget } from '@/lib/three/chemicalParticles';
import { plantHighlightFor } from '@/lib/plant/stageAnchors';
import { buildPlantChemicalTracks } from '@/lib/plant/stageChemicals';
import { buildPlantStageLabels, formatPlantReadout } from '@/lib/plant/stageReadouts';
import { useDirectorEngine } from '@/lib/arena/useDirectorEngine';
import { FeedbackAsk } from '@/components/feedback/FeedbackAsk';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import { justFinished } from '@/lib/feedback/moment';
import { GibbsVoiceBar, type PendingGibbsPrompt } from '@/components/lab/GibbsVoiceBar';
import { askToTalk, useGibbsPanelOpen, useTalking } from '@/lib/gibbs/talkSession';
import {
  PersistentStageViewport,
  usePersistentStageReady,
} from '@/components/three/PersistentStageProvider';
import { StageLoader } from '@/components/three/StageLoader';
import { FOCUS_MACHINE_EVENT, type FocusMachineDetail } from '@/lib/arena/events';
import type { ArenaMode } from '@/lib/arena/types';
import { accountHint, openAccountPanel, subscribeAccountHint } from '@/lib/account/state';
import { C } from '@/lib/design/tokens';
import { plantResultToAudioParams } from '@/lib/audio/physicsAudioParams';
import { usePhysicsAudio } from '@/lib/audio/usePhysicsAudio';
import type { PlantGibbsClientAction, PlantGibbsUiContext } from '@/lib/plant/gibbs';
import { plantTanksForGibbs } from '@/lib/plant/tanksForGibbs';
import { isPlantMachine } from '@/lib/plant/machineCards';
import { PLANT_KNOWLEDGE_TOPICS } from '@/lib/plant/rag';
import { markTourSeen, PLANT_TOUR_ID } from '@/lib/tour/progress';
import { getPlantPresets } from '@/lib/plant/presets';
import { markWalkthroughOffered, walkthroughOffered } from '@/lib/arena/walkthroughSeen';
import {
  BASELINE_PLANT_INPUT,
  normalizePlantInput,
  type PlantAutopsyCase,
  type PlantFocusId,
  type PlantInput,
  PlantInputSchema,
  type PlantResult,
} from '@/lib/plant/schema';
import { resultToPlant3dStates, solvePlant } from '@/lib/plant/solver';
import { AWAY_REPORT_MIN_MS, buildLivingSave, type AwayReport, type LivingPlantSave } from '@/lib/plant/living';
import { fetchCloudLiving, pushCloudLiving, readLocalLiving, writeLocalLiving } from '@/lib/plant/livingStore';
import { MAX_SHIFT_ACTIONS, shiftForDay, utcDayKey } from '@/lib/plant/shift';
import { ShiftRunner } from '@/lib/plant/shiftRunner';
import {
  recordLocalShift,
  savePendingShift,
  submitShift,
  takePendingShift,
  type ShiftStanding,
} from '@/lib/plant/shiftStore';
import { TankSimRunner } from '@/lib/plant/tankRunner';
import { DEFAULT_DRIVERS, type TankId } from '@/lib/plant/tanks';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import {
  type ColorMode3D,
  DEFAULT_OVERLAYS_3D,
  PLANT_BAY_MODEL_ENTRY,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import { AwayReportCard, ShiftHud, ShiftOfTheDayCard } from './LivingPlantCards';
import { PlantMachineCard } from './PlantMachineCard';
import { PlantPfdBar } from './PlantPfdBar';
import { PlantWorkbench, type PlantWorkbenchTab } from './PlantWorkbench';

const plantGuideManifest = plantGuideManifestJson as GuideAudioManifest;

const NO_PRESETS: never[] = [];
const PLANT_HEADER_MODES = ARENA_MODES.filter((m) => m.id === 'lab' || m.id === 'autopsy');

const PLANT_QUICK_CHIPS: Record<ArenaMode, string[]> = {
  guide: ['Show me the cooler', 'What flashes off after the cooler?', 'Compare against baseline'],
  lab: [
    'Show me the cooler and how well it cools',
    'Foul the cooler and see what the column does',
    'Quench the reactor and see what gets through',
  ],
  autopsy: ['Give me a diagnostic clue', 'Focus on the suspect unit', 'Compare against baseline'],
  quiz: ['Explain the coupling cascade'],
};

function PlantTelemetryBadge({ result }: { result: PlantResult }) {
  let label = 'Train in spec';
  let color: string = C.statusSuccess;
  let icon = <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;

  if (result.overallStatus === 'alarm') {
    label = result.warnings.includes('T101_JET_FLOODING')
      ? 'Cascade flooding'
      : result.warnings.includes('R100_RUNAWAY_RELIEF')
        ? 'Runaway, relief open'
        : 'Train alarm';
    color = C.statusError;
    icon = <Flame className="h-3 w-3 shrink-0" aria-hidden="true" />;
  } else if (result.overallStatus === 'warning') {
    label = 'Off spec';
    color = C.statusWarning;
    icon = <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }

  return (
    <div
      className="glass hidden items-center gap-2 rounded-full px-3 py-1.5 font-mono text-[10px] font-bold lg:inline-flex"
      style={{ color: C.textPrimary }}
    >
      <span>PG {result.pgProdKgH.toFixed(0)} kg/h</span>
      <span style={{ color: C.textMuted }}>·</span>
      <span>S-3 {result.streams.s3.tempC.toFixed(1)}°C</span>
      <span style={{ color: C.textMuted }}>·</span>
      <span>Fld {(result.t101.maxFloodFrac * 100).toFixed(0)}%</span>
      <span className="inline-flex items-center gap-1" style={{ color }}>
        {icon}
        {label}
      </span>
    </div>
  );
}

const PLANT_TOUR_STEPS: TourStep[] = [
  {
    target: 'pfd',
    title: 'Follow the process',
    body: 'This strip is the flow sheet: feed, reactor, cooler, column and the product. Tap a unit to fly to it.',
  },
  {
    target: 'plant-views',
    title: 'Look inside the units',
    body: 'Cutaway and Glass open the steel up. Temperature colours each unit by how hot it runs, and Flow and Heat trace the streams.',
    optional: true,
  },
  {
    target: 'workbench',
    title: 'Run the whole plant',
    body: 'Change the feed or the cooling in the Workbench and every unit re-solves, from the reactor to the column. Fix hands you a plant with something already wrong, for you to find.',
  },
  {
    target: 'gibbs',
    title: 'Ask Gibbs, your AI tutor',
    body: 'Type or talk to Gibbs about anything you see. Each unit also has its own lab with missions: open it from the ProcessX menu at the top left.',
  },
];

function subscribeResize(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}



export function PlantArena() {
  const persistentReady = usePersistentStageReady();
  const { isMobile, isConstrained } = useDeviceGraphicsProfile();

  const [stageReadyLocal, setStageReadyLocal] = useState(() => persistentReady);
  const stageReady = stageReadyLocal || persistentReady;

  const [mode, setMode] = useState<ArenaMode>('lab');
  // The tour opens only from the "?" button; a first visit gets the "Start with Gibbs" invite instead.
  const [tourOpen, setTourOpen] = useState(false);
  /** The small question is on the screen. */
  const [asking, setAsking] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  /** Opened from Home's Today card to run the shift: no walkthrough invite on this load. */
  const skipInviteRef = useRef(false);
  const [walkthroughActive, setWalkthroughActive] = useState(false);
  const [bargeInDismissed, setBargeInDismissed] = useState(false);
  const talking = useTalking();
  const gibbsPanelOpen = useGibbsPanelOpen();
  /** Your turn after the story: predict, watch the cut play out, then the reveal. Null when closed. */
  const [yourTurnPhase, setYourTurnPhase] = useState<YourTurnPhase | null>(null);
  /** The plant before and after the cut, frozen when the follow-up ends. */
  const [yourTurnOutcome, setYourTurnOutcome] = useState<{ before: PlantResult; after: PlantResult } | null>(null);
  const [workbenchTab, setWorkbenchTab] = useState<PlantWorkbenchTab>('operate');
  // Phones open on the 3D; the workbench sheet is one tap away.
  const [drawerOverride, setDrawerOverride] = useState<boolean | null>(null);
  const drawerOpen = drawerOverride ?? !isMobile;
  const [cinemaMode, setCinemaMode] = useState(false);
  const [lowPowerOverride, setLowPowerOverride] = useState<boolean | null>(null);
  const lowPower = lowPowerOverride ?? isConstrained;

  const [focusedUnit, setFocusedUnit] = useState<PlantFocusId>('overview');
  const [activePresetId, setActivePresetId] = useState<string>('overview');
  const [focusNonce, setFocusNonce] = useState(0);
  const [shellMode, setShellMode] = useState<ShellMode>('cutaway');
  const [colorMode, setColorMode] = useState<ColorMode3D>('temperature');
  const [overlays, setOverlays] = useState<StageOverlays3D>(DEFAULT_OVERLAYS_3D);
  /** What the current walkthrough step shows: its labels, chemicals and highlighted part. */
  const [beatStage, setBeatStage] = useState<BeatStage<PlantStageVocabulary>>(() => emptyStage());
  const viewportWidth = useSyncExternalStore(subscribeResize, () => window.innerWidth, () => 1440);

  const [input, setInput] = useState<PlantInput>(() => structuredClone(BASELINE_PLANT_INPUT));
  /** The student's own settings, put back when the walkthrough ends. */
  const inputBeforeWalkthroughRef = useRef<PlantInput | null>(null);
  /** Read by late loaders (cloud plant, saved plant): while the story plays, they set aside the plant to put back. */
  const walkthroughActiveRef = useRef(false);
  useEffect(() => {
    walkthroughActiveRef.current = walkthroughActive;
  }, [walkthroughActive]);
  const inputRef = useRef(input);
  useEffect(() => {
    inputRef.current = input;
  }, [input]);
  const [baselineInput, setBaselineInput] = useState<PlantInput | null>(null);
  const [activeAutopsyId, setActiveAutopsyId] = useState<string | null>(null);
  const [revealedCluesByCase, setRevealedCluesByCase] = useState<Record<string, number>>({});
  const [autopsySolvedIds, setAutopsySolvedIds] = useState<string[]>([]);

  const [voiceMuted, setVoiceMuted] = useState(false);
  const [pendingGibbsPrompt, setPendingGibbsPrompt] = useState<PendingGibbsPrompt | null>(null);
  const [gibbsPromptNonce, setGibbsPromptNonce] = useState(0);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const plantPresets = useMemo(() => getPlantPresets(), []);
  const result = useMemo(() => solvePlant(input), [input]);
  const physicsAudioParams = useMemo(
    () => plantResultToAudioParams(result, focusedUnit),
    [result, focusedUnit],
  );
  const physicsAudio = usePhysicsAudio(physicsAudioParams);

  // Opened from "Saved plants" in the account panel: /plant?saved=<id> loads that setup.
  useEffect(() => {
    const url = new URL(window.location.href);
    // From Home's Today card: open the Tanks tab, where today's shift starts.
    if (url.searchParams.get('open') === 'shift') {
      skipInviteRef.current = true;
      url.searchParams.delete('open');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      window.setTimeout(() => {
        setWorkbenchTab('tanks');
        setDrawerOverride(true);
      }, 0);
    }
    const savedId = url.searchParams.get('saved');
    if (!savedId || !/^[0-9a-f-]{36}$/i.test(savedId)) return;
    let cancelled = false;
    void (async () => {
      const res = await fetch(`/api/account/plants/${savedId}`, { credentials: 'same-origin' }).catch(() => null);
      if (cancelled) return;
      if (res?.status === 401) {
        openAccountPanel('save-plant');
        return;
      }
      if (!res?.ok) return;
      const body = (await res.json()) as { plant?: { input?: unknown } };
      const parsed = PlantInputSchema.safeParse(body.plant?.input);
      if (!parsed.success || cancelled) return;
      const loaded = normalizePlantInput(parsed.data);
      // Mid-walkthrough: keep it for when the story ends instead of breaking the story.
      if (walkthroughActiveRef.current) inputBeforeWalkthroughRef.current = loaded;
      else setInput(loaded);
      url.searchParams.delete('saved');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Tank farm: runs in plant time beside the steady solve, which sets its two boundary flows.
  const [tankRunner] = useState(() => new TankSimRunner(DEFAULT_DRIVERS, solvePlant(BASELINE_PLANT_INPUT)));
  useEffect(() => {
    tankRunner.setPlant(result);
  }, [tankRunner, result]);

  // Shift of the day: its own tank farm, drawn in place of the living one while it runs.
  const [shiftRunner, setShiftRunner] = useState<ShiftRunner | null>(null);
  const [shiftRank, setShiftRank] = useState<(ShiftStanding & { score: number }) | null>(null);
  const [shiftRankState, setShiftRankState] = useState<'idle' | 'sending' | 'failed' | 'signed-out' | 'unrankable'>('idle');
  const runner: TankSimRunner = shiftRunner ?? tankRunner;

  useEffect(() => {
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      tankRunner.advance(dt);
      shiftRunner?.advance(dt);
      last = now;
    }, 100);
    return () => window.clearInterval(id);
  }, [tankRunner, shiftRunner]);

  // The living plant: put back the plant left running, run it through the time away, and keep
  // saving it (device every 30 s and on the way out; account every few minutes when signed in).
  const livingInputRef = useRef<PlantInput>(input);
  useEffect(() => {
    if (mode === 'lab' && !activeAutopsyId && !walkthroughActive) livingInputRef.current = input;
  }, [input, mode, activeAutopsyId, walkthroughActive]);
  const [awayReport, setAwayReport] = useState<AwayReport | null>(null);
  const livingReadyRef = useRef(false);

  const showAway = useCallback((report: AwayReport | null) => {
    if (report && report.toMs - report.fromMs >= AWAY_REPORT_MIN_MS) setAwayReport(report);
  }, []);

  useEffect(() => {
    const adopt = (save: LivingPlantSave) => {
      tankRunner.restore(save);
      const restored = normalizePlantInput(save.input);
      livingInputRef.current = restored;
      // Mid-walkthrough: the story keeps the screen; the restored plant comes back when it ends.
      if (walkthroughActiveRef.current) inputBeforeWalkthroughRef.current = restored;
      else setInput(restored);
      showAway(tankRunner.catchUp(Date.now()));
    };
    const local = readLocalLiving();
    if (local) adopt(local);
    else {
      tankRunner.startLiving({
        clockEpochMs: Date.now() - tankRunner.state.timeS * 1000,
        tzOffsetMin: new Date().getTimezoneOffset(),
        held: {},
      });
    }
    livingReadyRef.current = true;
    let cancelled = false;
    // Signed in: the account may hold a newer copy, left running on another device.
    void fetchCloudLiving().then((cloud) => {
      if (!cancelled && cloud && (!local || cloud.savedAtMs > local.savedAtMs + 1000)) adopt(cloud);
    });
    return () => {
      cancelled = true;
    };
  }, [tankRunner, showAway]);

  useEffect(() => {
    let lastCloud = Date.now();
    const save = (leaving: boolean) => {
      if (!livingReadyRef.current || !tankRunner.living) return;
      const now = Date.now();
      tankRunner.rebaseToWall(now);
      const snapshot = buildLivingSave({
        nowMs: now,
        clock: tankRunner.living,
        input: livingInputRef.current,
        cooler: tankRunner.coolerInputs,
        sim: tankRunner.state,
      });
      writeLocalLiving(snapshot);
      if (leaving || now - lastCloud > 5 * 60_000) {
        lastCloud = now;
        void pushCloudLiving(snapshot, leaving);
      }
    };
    const id = window.setInterval(() => save(false), 30_000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') save(true);
      // Back from a hidden tab: background timers barely ran, so run the plant through the gap.
      else if (livingReadyRef.current) showAway(tankRunner.catchUp(Date.now()));
    };
    const onPageHide = () => save(true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      save(true);
    };
  }, [tankRunner, showAway]);

  const rankShift = useCallback(async (run: { day: string; shiftId: string; actions: ShiftRunner['actions'] }) => {
    const ranked = await submitShift(run);
    if (ranked) {
      setShiftRank(ranked);
      setShiftRankState('idle');
    } else setShiftRankState('failed');
  }, []);

  // A shift ends on its own clock (or when handed over early): keep the score, then rank it.
  const handleShiftDone = useCallback(
    (done: ShiftRunner) => {
      track('shift_finished', { lab: 'plant', score: done.score });
      const run = { day: done.day, shiftId: done.shift.scenario.id, actions: [...done.actions] };
      recordLocalShift(run.day, run.shiftId, done.score);
      if (run.actions.length > MAX_SHIFT_ACTIONS) setShiftRankState('unrankable');
      else if (accountHint()) {
        setShiftRankState('sending');
        void rankShift(run);
      } else {
        savePendingShift(run);
        setShiftRankState('signed-out');
      }
    },
    [rankShift],
  );

  const startShift = useCallback(() => {
    const day = utcDayKey(Date.now());
    setAwayReport(null);
    setShiftRank(null);
    setShiftRankState('idle');
    const next = new ShiftRunner(day, shiftForDay(day));
    next.onDone = handleShiftDone;
    setShiftRunner(next);
  }, [handleShiftDone]);

  // Signed in after a shift played signed out: rank that run now.
  useEffect(
    () =>
      subscribeAccountHint(() => {
        if (!accountHint()) return;
        const pending = takePendingShift();
        if (pending && pending.day >= utcDayKey(Date.now() - 86_400_000)) void rankShift(pending);
      }),
    [rankShift],
  );

  const openTank: TankId | null = activePresetId === 't100' || activePresetId === 't102' ? activePresetId : null;
  const openV102 = activePresetId === 'v102';
  const openP100 = activePresetId === 'p100';

  const plant3dState = useMemo(
    () => ({ ...resultToPlant3dStates(result, focusedUnit), tankSim: runner.state, productCooler: runner, openTank, openV102, openP100 }),
    [result, focusedUnit, runner, openTank, openV102, openP100],
  );

  const particleBudget = chemicalParticleBudget({ isMobile, isConstrained: lowPower, viewportWidth });
  const chemicalTracks = useMemo(
    () => (beatStage.chemicals ? buildPlantChemicalTracks(result, beatStage.chemicals, particleBudget) : null),
    [beatStage.chemicals, result, particleBudget],
  );
  const stageLabels = useMemo(() => buildPlantStageLabels(beatStage.labels, result), [beatStage.labels, result]);
  const highlightedPartId = plantHighlightFor(beatStage.highlightedPartId, focusedUnit);

  // Gibbs reads the tank farm when a question is sent (see resolveGibbsContext below). Subscribing
  // here re-rendered the whole page, 3D stage included, every few seconds as the tanks ticked:
  // 80-90 ms on a laptop GPU, a visible stutter while panning.

  const handleFocusUnit = useCallback((unit: PlantFocusId) => {
    setFocusedUnit(unit);
    setActivePresetId(unit);
    setFocusNonce((n) => n + 1);
    if (unit !== 'overview') {
      setShellMode((prev) => (prev === 'assembled' ? 'cutaway' : prev));
    }
  }, []);

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      setActivePresetId(presetId);
      setFocusNonce((n) => n + 1);
      if (
        presetId === 'overview' ||
        presetId === 'r100' ||
        presetId === 'e100' ||
        presetId === 't101'
      ) {
        setFocusedUnit(presetId);
        if (presetId !== 'overview') {
          setShellMode((prev) => (prev === 'assembled' ? 'cutaway' : prev));
        }
      } else if (isPlantMachine(presetId)) {
        // The tanks, the pump and the drum open up on their own; the process units rest in silhouette.
        setFocusedUnit('overview');
        setShellMode((prev) => (prev === 'assembled' ? 'cutaway' : prev));
      }
    },
    [],
  );

  // Start with Gibbs: the recorded cooling-water walkthrough, driven beat by beat on this plant.
  const director = useDirectorEngine<PlantInput, PlantResult, PlantStageVocabulary>({
    manifest: plantGuideManifest,
    solve: solvePlant,
    getCurrentInput: () => inputRef.current,
    onApplyBeat: ({ beat, resolvedInput }) => {
      const told = PLANT_WALKTHROUGH.beats.findIndex((b) => b.id === beat.id);
      if (told >= 0) trackOnce('story_step', { lab: 'plant', step: told + 1, of: PLANT_WALKTHROUGH.beats.length });
      setInput(resolvedInput);
      if (beat.colorMode) setColorMode(beat.colorMode);
      if (beat.cameraPreset) handleSelectPreset(beat.cameraPreset);
      // After the camera: a view change opens a closed shell, the step's own shell wins.
      if (beat.shellMode) setShellMode(beat.shellMode);
      // Spec 2.2: only a step that changes a control shows the workbench, on that control's tab.
      // Phones keep the 3D in view and only switch the tab; the sheet is one tap away.
      if (beat.workbenchTab && beat.inputPatch) {
        setWorkbenchTab(beat.workbenchTab as PlantWorkbenchTab);
        if (!isMobile) setDrawerOverride(true);
      }
      setBeatStage(resolveBeatStage(beat));
    },
    muted: voiceMuted,
    onComplete: (script) => {
      setBeatStage(emptyStage());
      if (script.id === PLANT_WALKTHROUGH.id) {
        track('walkthrough_complete', { plant: 'pg' });
        setYourTurnPhase('predict');
      } else if (script.id === PLANT_COOLING_CHALLENGE.followUp.id) {
        setYourTurnOutcome({ before: baselineResult(), after: solvePlant(inputRef.current) });
        setYourTurnPhase('reveal');
      }
    },
  });

  const endWalkthrough = useCallback(() => {
    // The question sheet only opens once the whole story has been heard.
    if (yourTurnPhase) justFinished({ lab: 'plant', after: 'story' });
    director.stop();
    setBeatStage(emptyStage());
    walkthroughActiveRef.current = false;
    setWalkthroughActive(false);
    setYourTurnPhase(null);
    setYourTurnOutcome(null);
    if (inputBeforeWalkthroughRef.current) setInput(inputBeforeWalkthroughRef.current);
    inputBeforeWalkthroughRef.current = null;
    handleSelectPreset('overview');
  }, [director, handleSelectPreset, yourTurnPhase]);

  const startWalkthrough = useCallback(() => {
    track('walkthrough_start', { plant: 'pg' });
    markWalkthroughOffered('pg');
    setInviteOpen(false);
    setBargeInDismissed(false);
    inputBeforeWalkthroughRef.current ??= structuredClone(inputRef.current);
    walkthroughActiveRef.current = true;
    setWalkthroughActive(true);
    if (isMobile) setDrawerOverride(false);
    director.playScript(PLANT_WALKTHROUGH, 0);
  }, [director, isMobile]);

  // Your turn: the student has called the effects and cuts the water; the follow-up walks them back.
  const handleYourTurnCut = useCallback(() => {
    if (!walkthroughActiveRef.current) return;
    setYourTurnPhase('watching');
    director.playScript(PLANT_COOLING_CHALLENGE.followUp, 0);
  }, [director]);

  // First visit: offer the walkthrough when nothing else holds the screen. Its button waits for the stage.
  useEffect(() => {
    if (awayReport || shiftRunner || walkthroughActive) return;
    if (skipInviteRef.current || walkthroughOffered('pg')) return;
    const t = window.setTimeout(() => setInviteOpen(true), 300);
    return () => window.clearTimeout(t);
  }, [awayReport, shiftRunner, walkthroughActive]);

  const handleViewTank = useCallback(
    (tank: TankId) => {
      handleSelectPreset(tank);
      setWorkbenchTab('tanks');
    },
    [handleSelectPreset],
  );

  /** A machine they chose themselves, on the bar or in the 3D; a story's and Gibbs' views are not counted. */
  const openByHand = useCallback(
    (view: string) => {
      if (isPlantMachine(view)) trackOnce('part_opened', { lab: 'plant', part: view });
      handleSelectPreset(view);
    },
    [handleSelectPreset],
  );
  const focusByHand = useCallback(
    (unit: PlantFocusId) => {
      if (isPlantMachine(unit)) trackOnce('part_opened', { lab: 'plant', part: unit });
      handleFocusUnit(unit);
    },
    [handleFocusUnit],
  );
  const changeByHand = useCallback((next: PlantInput) => {
    trackOnce('control_moved', { lab: 'plant' });
    setInput(next);
  }, []);

  // Tapping the pump, the drum or a tank in the 3D: closer, and its card, like every other machine.
  useEffect(() => {
    const onFocusMachine = (e: Event) => {
      const machine = (e as CustomEvent<FocusMachineDetail>).detail?.machine;
      if (machine) openByHand(machine);
    };
    window.addEventListener(FOCUS_MACHINE_EVENT, onFocusMachine);
    return () => window.removeEventListener(FOCUS_MACHINE_EVENT, onFocusMachine);
  }, [openByHand]);

  const handleTriggerScenario = useCallback(
    (id: 'baseline' | 'foul_flood' | 'quench_po' | 'runaway') => {
      const next = structuredClone(BASELINE_PLANT_INPUT);
      if (id === 'foul_flood') {
        next.e100.foulingFactor = 0.0026;
        next.e100.mColdKgS = 2.2;
        next.e100.tColdInC = 26.0;
        next.e100.pluggedTubePct = 30;
      } else if (id === 'quench_po') {
        next.r100.branchPreference = 'extinguished';
        next.r100.feedTempC = 16.0;
      } else if (id === 'runaway') {
        next.r100.feedConcMolM3 = 4600;
        next.r100.feedTempC = 28.0;
        next.r100.coolantFlowKgS = 0.25;
      }
      setInput(next);
    },
    [],
  );

  const handleModeChange = useCallback(
    (nextMode: ArenaMode) => {
      // Leaving the lab ends the walkthrough and puts the student's own settings back.
      if (walkthroughActive) endWalkthrough();
      const normalized: ArenaMode = nextMode === 'autopsy' ? 'autopsy' : 'lab';
      setMode(normalized);
      if (normalized === 'autopsy') {
        setWorkbenchTab('autopsy');
        setDrawerOverride(true);
      } else if (workbenchTab === 'autopsy') {
        setWorkbenchTab('operate');
      }
    },
    [workbenchTab, walkthroughActive, endWalkthrough],
  );

  const handleLoadAutopsyCase = useCallback(
    (ac: PlantAutopsyCase) => {
      // End the walkthrough first, so the case's faulty plant and focus below win over the restore.
      if (walkthroughActive) endWalkthrough();
      setMode('autopsy');
      setActiveAutopsyId(ac.id);
      setBaselineInput(structuredClone(BASELINE_PLANT_INPUT));
      setInput(structuredClone(ac.faultyInput));
      handleFocusUnit(ac.faultUnit);
    },
    [handleFocusUnit, walkthroughActive, endWalkthrough],
  );

  const handleToggleCinemaMode = useCallback(() => {
    setCinemaMode((prev) => {
      const next = !prev;
      if (next) setDrawerOverride(false);
      else setDrawerOverride(true);
      return next;
    });
  }, []);

  const handleAskGibbs = useCallback(
    (text: string) => {
      const nextNonce = gibbsPromptNonce + 1;
      setGibbsPromptNonce(nextNonce);
      setPendingGibbsPrompt({ nonce: nextNonce, text });
    },
    [gibbsPromptNonce],
  );

  const preGibbsInputRef = useRef<PlantInput | null>(null);

  const handleExecuteGibbsAction = useCallback(
    (action: PlantGibbsClientAction) => {
      if (action.kind === 'focus_plant_unit') {
        if (action.cameraPreset && action.cameraPreset !== action.focusedUnit) {
          handleSelectPreset(action.cameraPreset);
        } else {
          handleFocusUnit(action.focusedUnit);
        }
        if (action.shellMode) setShellMode(action.shellMode);
        if (action.colorMode) setColorMode(action.colorMode);
        if (action.mode) handleModeChange(action.mode);
        if (action.cinemaMode !== undefined) {
          setCinemaMode(action.cinemaMode);
          if (action.cinemaMode) setDrawerOverride(false);
        }
        if (action.physicsAudioEnabled !== undefined) {
          physicsAudio.setEnabled(action.physicsAudioEnabled);
        }
        if (
          action.flowPath !== undefined ||
          action.heatPath !== undefined ||
          action.pidTags !== undefined ||
          action.explode !== undefined
        ) {
          setOverlays((prev) => ({
            ...prev,
            flowPath: action.flowPath ?? prev.flowPath,
            heatPath: action.heatPath ?? prev.heatPath,
            pidTags: action.pidTags ?? prev.pidTags,
            explode: action.explode ?? prev.explode,
          }));
        }
        if (action.stage) {
          setBeatStage({
            labels: action.stage.labels ?? [],
            chemicals: action.stage.chemicals ?? null,
            highlightedPartId: action.stage.highlightedPartId ?? null,
          });
        }
      } else if (action.kind === 'update_plant_controls') {
        if (action.restorePrevious && preGibbsInputRef.current) {
          setInput(preGibbsInputRef.current);
          preGibbsInputRef.current = null;
          return;
        }
        preGibbsInputRef.current = structuredClone(input);
        if (action.pinBaselineFirst) {
          setBaselineInput(input);
        }
        setInput(action.nextInput);
      } else if (action.kind === 'play_walkthrough_stop') {
        const idx = PLANT_WALKTHROUGH.beats.findIndex((b) => b.id === action.stopId);
        if (idx >= 0) {
          inputBeforeWalkthroughRef.current ??= structuredClone(inputRef.current);
          walkthroughActiveRef.current = true;
          setWalkthroughActive(true);
          director.playScript(PLANT_WALKTHROUGH, idx);
        }
      }
    },
    [director, handleFocusUnit, handleModeChange, handleSelectPreset, input, physicsAudio],
  );

  const gibbsContext: PlantGibbsUiContext = useMemo(
    () => ({
      mode,
      workbenchTab,
      focusedUnit,
      drawerOpen,
      input,
      baselineInput,
      viewingBaseline: false,
      shellMode,
      colorMode,
      overlays: {
        flowPath: overlays.flowPath,
        heatPath: overlays.heatPath,
        isolate: overlays.isolate,
        ghost: overlays.ghost,
        pidTags: overlays.pidTags,
        explode: overlays.explode,
      },
      activePresetId,
      activeAutopsyId,
      revealedClueCount: activeAutopsyId ? revealedCluesByCase[activeAutopsyId] ?? 0 : 0,
      autopsySolved: activeAutopsyId ? autopsySolvedIds.includes(activeAutopsyId) : false,
      walkthroughStep:
        (director.status === 'playing' || director.status === 'paused') && director.script && director.activeBeat
          ? {
              title: director.activeBeat.title,
              index: director.beatIndex + 1,
              total: director.totalBeats,
              narration: director.cues.map((c) => c.lines.join(' ')).join(' ').slice(0, 400),
            }
          : undefined,
      cinemaMode,
      physicsAudio: {
        enabled: physicsAudio.enabled,
        signature: physicsAudio.activeSignature,
        alertLevel: physicsAudio.alertLevel,
      },
    }),
    [
      mode,
      workbenchTab,
      focusedUnit,
      drawerOpen,
      cinemaMode,
      input,
      baselineInput,
      shellMode,
      colorMode,
      overlays,
      activePresetId,
      activeAutopsyId,
      revealedCluesByCase,
      autopsySolvedIds,
      director.status,
      director.script,
      director.activeBeat,
      director.beatIndex,
      director.totalBeats,
      director.cues,
      physicsAudio.activeSignature,
      physicsAudio.alertLevel,
      physicsAudio.enabled,
    ],
  );

  const resolveGibbsContext = useCallback(
    (ctx: PlantGibbsUiContext): PlantGibbsUiContext => ({ ...ctx, tanks: plantTanksForGibbs(runner) }),
    [runner],
  );

  // Watched like the labs' stories: everything steps aside, and comes back when they stop to ask.
  const storyOn = (director.status === 'playing' || director.status === 'paused') && Boolean(director.script && director.activeBeat);
  /** The story shows the plant running: the flow is on for it, whatever the Flow button says. */
  const stageOverlays = useMemo(() => (storyOn ? { ...overlays, flowPath: true } : overlays), [storyOn, overlays]);
  /** The machine they are looking at, named on a card. */
  const machineShown = !storyOn && !yourTurnPhase && !inviteOpen && isPlantMachine(activePresetId) ? activePresetId : null;
  const storyMode = storyOn ? (director.pausedByBargeIn ? 'asking' : 'watching') : null;

  const pausedDirectorSummary =
    director.pausedByBargeIn && !bargeInDismissed && director.script && director.status === 'paused'
      ? { title: director.script.title, beatIndex: director.beatIndex, totalBeats: director.totalBeats }
      : null;

  return (
    <div
      className="px-plant-arena relative flex h-dvh flex-col overflow-hidden"
      style={{ backgroundColor: C.bgBase }}
    >
      <main className="relative min-h-0 flex-1">
        <div className="relative h-full w-full">
          <PersistentStageViewport
            model={PLANT_BAY_MODEL_ENTRY}
            shellMode={shellMode}
            colorMode={colorMode}
            plantState={plant3dState}
            overlays={stageOverlays}
            lowPower={lowPower}
            highlightedPartId={highlightedPartId}
            stageLabels={stageLabels}
            chemicalTracks={chemicalTracks}
            onReady={() => setStageReadyLocal(true)}
            cameraPresets={plantPresets}
            activePresetId={activePresetId}
            focusNonce={focusNonce}
            storyFrame={storyMode === 'watching'}
            drawerOffsetPx={drawerOpen && !storyMode ? 372 : 0}
            frameContentAspect={2.2}
            frameLongAxis="x"
            frameAxisMaxDeg={38}
            cinemaMode={cinemaMode}
            onPlantFocusUnit={handleFocusUnit}
          />
          {!stageReady && <StageLoader visible label="Warming up the plant..." />}
        </div>

        {!storyMode && (
        <ArenaHeader
          mode={mode}
          onModeChange={handleModeChange}
          modes={PLANT_HEADER_MODES}
          equipmentTag="PLANT · PG Train"
          telemetrySlot={<PlantTelemetryBadge result={result} />}
          drawerOpen={drawerOpen}
          onToggleDrawer={() => {
            const next = !drawerOpen;
            if (next) setCinemaMode(false);
            setDrawerOverride(next);
          }}
          cinemaMode={cinemaMode}
          onToggleCinemaMode={handleToggleCinemaMode}
          lowPower={lowPower}
          onToggleLowPower={() => setLowPowerOverride(!lowPower)}
          drawerBadgeText={result.warnings.length > 0 ? String(result.warnings.length) : null}
          drawerBadgeTone={result.warnings.length > 0 ? 'warning' : 'chip'}
          onOpenFeedback={() => setFeedbackOpen(true)}
          onOpenTour={() => setTourOpen(true)}
          physicsAudio={physicsAudio}
        />
        )}

        <div className={talking || storyMode ? 'hidden' : 'contents'}>
        <PlantPfdBar
          result={result}
          focusedUnit={focusedUnit}
          drawerOpen={drawerOpen}
          onFocusUnit={focusByHand}
          onFocusRack={() => handleSelectPreset('rack')}
          tankRunner={tankRunner}
          onViewTank={handleViewTank}
          onViewV102={() => openByHand('v102')}
          belowPfdSlot={
            <div className="pointer-events-none hidden flex-wrap items-center gap-1.5 md:flex" data-tour="plant-views">
              <div
                className="glass pointer-events-auto inline-flex overflow-hidden rounded-full text-[12.5px] font-medium"
                role="group"
                aria-label="Focused unit shell view"
              >
                {(
                  [
                    ['assembled', 'Assembled'],
                    ['cutaway', 'Cutaway'],
                    ['glass', 'Glass'],
                  ] as const
                ).map(([val, label], idx) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setShellMode(val)}
                    aria-pressed={shellMode === val}
                    className={`focus-ring px-3 py-1.5 transition-colors ${idx > 0 ? 'border-l' : ''}`}
                    style={{
                      borderColor: C.glassBorder,
                      backgroundColor: shellMode === val ? C.bgElevated : 'transparent',
                      color: shellMode === val ? C.textPrimary : C.textSecondary,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div
                className="glass pointer-events-auto inline-flex overflow-hidden rounded-full text-[12.5px] font-medium"
                role="group"
                aria-label="Focused unit color overlay"
              >
                {(
                  [
                    ['realistic', 'Real'],
                    ['temperature', 'Temperature'],
                    ['fouling', 'Fouling'],
                  ] as const
                ).map(([val, label], idx) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setColorMode(val)}
                    aria-pressed={colorMode === val}
                    className={`focus-ring px-3 py-1.5 transition-colors ${idx > 0 ? 'border-l' : ''}`}
                    style={{
                      borderColor: C.glassBorder,
                      backgroundColor: colorMode === val ? C.bgElevated : 'transparent',
                      color: colorMode === val ? C.textPrimary : C.textSecondary,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setOverlays((p) => ({ ...p, flowPath: !p.flowPath }))}
                aria-pressed={overlays.flowPath}
                className="glass focus-ring hover-band pointer-events-auto inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12.5px] font-medium"
                style={{
                  color: overlays.flowPath ? C.accentPrimary : C.textSecondary,
                  borderColor: overlays.flowPath ? C.accentPrimary : undefined,
                }}
              >
                <Wind className="h-3 w-3" aria-hidden="true" />
                Flow
              </button>

              <button
                type="button"
                onClick={() => setOverlays((p) => ({ ...p, heatPath: !p.heatPath }))}
                aria-pressed={overlays.heatPath}
                className="glass focus-ring hover-band pointer-events-auto inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12.5px] font-medium"
                style={{
                  color: overlays.heatPath ? C.accentPrimary : C.textSecondary,
                  borderColor: overlays.heatPath ? C.accentPrimary : undefined,
                }}
              >
                <Flame className="h-3 w-3" aria-hidden="true" />
                Heat
              </button>

              {focusedUnit !== 'overview' && (
                <button
                  type="button"
                  onClick={() => handleFocusUnit('overview')}
                  className="glass focus-ring hover-band pointer-events-auto inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12.5px] font-medium"
                  style={{ color: C.accentPrimary, borderColor: C.chipBorder }}
                >
                  <Layers className="h-3 w-3" aria-hidden="true" />
                  Full plant
                </button>
              )}
            </div>
          }
        />

        </div>

        <div className={storyMode ? 'hidden' : talking ? 'hidden md:contents' : 'contents'}>
        <PlantWorkbench
          open={drawerOpen}
          onClose={() => setDrawerOverride(false)}
          mode={mode}
          tab={workbenchTab}
          onTabChange={setWorkbenchTab}
          focusedUnit={focusedUnit}
          onFocusUnit={focusByHand}
          input={input}
          onInputChange={changeByHand}
          result={result}
          baselineInput={baselineInput}
          onPinBaseline={() => setBaselineInput(structuredClone(input))}
          onClearBaseline={() => setBaselineInput(null)}
          onTriggerScenario={(id) => {
            trackOnce('control_moved', { lab: 'plant' });
            handleTriggerScenario(id);
          }}
          onResetToBaseline={() => setInput(structuredClone(BASELINE_PLANT_INPUT))}
          activeAutopsyId={activeAutopsyId}
          onLoadAutopsyCase={handleLoadAutopsyCase}
          onClearAutopsyCase={() => setActiveAutopsyId(null)}
          revealedClueCount={activeAutopsyId ? revealedCluesByCase[activeAutopsyId] ?? 0 : 0}
          onRevealAutopsyClue={(cid, n) =>
            setRevealedCluesByCase((prev) => ({ ...prev, [cid]: n }))
          }
          autopsySolvedIds={autopsySolvedIds}
          onMarkAutopsySolved={(cid) => {
            setAutopsySolvedIds((prev) => (prev.includes(cid) ? prev : [...prev, cid]));
            track('fix_solved', { lab: 'plant', case: cid.slice(0, 60) });
            justFinished({ lab: 'plant', after: 'fix', item: cid.slice(0, 60) });
          }}
          onAskGibbs={handleAskGibbs}
          tankRunner={runner}
          onViewTank={handleViewTank}
          onViewV102={() => openByHand('v102')}
          tanksTopSlot={shiftRunner ? null : <ShiftOfTheDayCard onStart={startShift} />}
        />
        </div>

        {(awayReport || shiftRunner) && (
          <div className="pointer-events-none absolute left-3 top-[8.5rem] z-30 sm:left-5 md:top-[10.5rem]">
            {shiftRunner ? (
              <ShiftHud
                runner={shiftRunner}
                ranked={shiftRank}
                rankState={shiftRankState}
                onEnd={() => shiftRunner.finishNow()}
                onClose={() => setShiftRunner(null)}
              />
            ) : awayReport && tankRunner.living ? (
              <AwayReportCard
                report={awayReport}
                tzOffsetMin={tankRunner.living.tzOffsetMin}
                onAckAll={() => tankRunner.ack()}
                onOpenTanks={() => {
                  setWorkbenchTab('tanks');
                  setDrawerOverride(true);
                  setAwayReport(null);
                }}
                onClose={() => setAwayReport(null)}
              />
            ) : null}
          </div>
        )}

        {inviteOpen && !talking && (
          <WalkthroughInvite
            kicker="PG plant · live"
            heading="Follow one molecule through the plant."
            blurb="Gibbs walks you through it live. Ask him anything on the way."
            minutes={3}
            ready={stageReady}
            drawerOpen={drawerOpen}
            onStart={startWalkthrough}
            onSkip={() => {
              markWalkthroughOffered('pg');
              setInviteOpen(false);
            }}
          />
        )}

        {yourTurnPhase && walkthroughActive && (
          <YourTurnSheet
            phase={yourTurnPhase}
            prompt={PLANT_COOLING_CHALLENGE.prompt}
            detail={PLANT_COOLING_CHALLENGE.detail}
            predictions={PLANT_COOLING_CHALLENGE.claims}
            runLabel={PLANT_COOLING_CHALLENGE.cutLabel}
            score={(guesses) =>
              yourTurnOutcome ? scoreYourTurn(PLANT_COOLING_CHALLENGE, guesses, yourTurnOutcome.before, yourTurnOutcome.after) : []
            }
            restoreLabel={PLANT_COOLING_CHALLENGE.restoreLabel}
            restoredHeading="The plant is back"
            restoredText={`The reactor is back at ${formatPlantReadout('r100.tempC', result).text} and the column’s top product at ${formatPlantReadout('t101.topPurity', result).text}.`}
            doneLabel="Explore the plant"
            drawerOpen={drawerOpen}
            onSkip={endWalkthrough}
            onRun={handleYourTurnCut}
            onRestore={() => {
              if (!walkthroughActiveRef.current) return;
              setInput(PLANT_COOLING_CHALLENGE.restore(inputRef.current));
              handleSelectPreset('overview');
            }}
            onDone={() => {
              if (recordWin('walkthrough').first) track('first_win', { source: 'walkthrough' });
              endWalkthrough();
            }}
          />
        )}

        {!talking && !gibbsPanelOpen && !walkthroughActive && !inviteOpen && !machineShown && stageReady && mode === 'lab' && !activeAutopsyId && (
          <button
            type="button"
            onClick={startWalkthrough}
            className={`glass pointer-events-auto absolute bottom-24 left-3 z-30 rounded-full px-3 py-1.5 text-[12px] font-bold sm:left-5 ${asking ? 'max-md:hidden' : ''}`}
            style={{ color: C.textPrimary }}
          >
            ▶ Start with Gibbs
          </button>
        )}

        {storyOn && !talking && (
          <StoryPlayer
            director={director}
            muted={voiceMuted}
            onMutedChange={setVoiceMuted}
            onAsk={() => {
              director.pause(true);
              askToTalk();
            }}
            onLeave={endWalkthrough}
          />
        )}

        <ArenaBottomDock
          hidden={storyMode === 'watching'}
          askSlot={
            <FeedbackAsk
              lab="plant"
              sheetOpen={drawerOpen}
              onShown={setAsking}
              busy={
                walkthroughActive || inviteOpen || tourOpen || Boolean(awayReport || shiftRunner) || director.status !== 'idle' ||
                Boolean(activeAutopsyId && !autopsySolvedIds.includes(activeAutopsyId))
              }
            />
          }
          drawerOpen={drawerOpen && !storyMode}
          cameraPresets={storyMode ? NO_PRESETS : plantPresets}
          activePresetId={activePresetId}
          onSelectPreset={openByHand}
          partCard={
            machineShown && (
              <PlantMachineCard
                machine={machineShown}
                result={result}
                runner={runner}
                onClose={() => handleSelectPreset('overview')}
                onOpenControls={() => {
                  setWorkbenchTab('tanks');
                  setDrawerOverride(true);
                }}
              />
            )
          }
          copilotSlot={
            <GibbsVoiceBar<PlantGibbsUiContext, PlantGibbsClientAction>
              equipment="plant"
              context={gibbsContext}
              resolveContext={resolveGibbsContext}
              pendingPrompt={pendingGibbsPrompt}
              onExecuteAction={handleExecuteGibbsAction}
              onFocusPart={(partId) => {
                if (partId === 'r100' || partId === 'e100' || partId === 't101' || partId === 'overview') {
                  handleFocusUnit(partId);
                }
              }}
              onOpenProvenance={() => {
                setWorkbenchTab('sources');
                setDrawerOverride(true);
              }}
              provenanceEntries={PLANT_KNOWLEDGE_TOPICS}
              quickChipsByMode={PLANT_QUICK_CHIPS}
              muted={voiceMuted}
              onMutedChange={setVoiceMuted}
              onBargeIn={() => {
                if (director.status === 'playing') director.pause(true);
              }}
              pausedDirectorInfo={pausedDirectorSummary}
              onResumeDirector={() => {
                setBargeInDismissed(false);
                director.resume();
              }}
              onDismissPausedDirector={() => setBargeInDismissed(true)}
            />
          }
        />
        <GuidedTour
          open={tourOpen}
          steps={PLANT_TOUR_STEPS}
          onClose={() => {
            setTourOpen(false);
            markTourSeen(PLANT_TOUR_ID);
          }}
        />
      </main>

      <FeedbackModal
        isOpen={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        equipmentTag="PLANT PG TRAIN"
      />
    </div>
  );
}
