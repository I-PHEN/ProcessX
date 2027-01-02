'use client';

/** "Keep the lights on": look round a steam power station, then run it for one evening. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft, BookOpen, Play, Volume2, VolumeX, Wind } from 'lucide-react';
import { ArenaBottomDock } from '@/components/arena/ArenaBottomDock';
import { StoryPlayer } from '@/components/arena/StoryPlayer';
import { GibbsVoiceBar } from '@/components/lab/GibbsVoiceBar';
import { FeedbackAsk } from '@/components/feedback/FeedbackAsk';
import { ProcessXMark } from '@/components/brand/ProcessXMark';
import { PersistentStageViewport, usePersistentStageReady } from '@/components/three/PersistentStageProvider';
import { StageLoader } from '@/components/three/StageLoader';
import storyAudioJson from '@/data/power/story-audio-manifest.json';
import { POWER_STOPS, POWER_STORY, SAY } from '@/data/power/story';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { formatReadout } from '@/lib/arena/stageReadouts';
import type { ArenaMode } from '@/lib/arena/types';
import { track, trackOnce } from '@/lib/analytics/track';
import { useDirectorEngine } from '@/lib/arena/useDirectorEngine';
import { walkthroughStepOf } from '@/lib/arena/useLabOverview';
import { C } from '@/lib/design/tokens';
import { justFinished } from '@/lib/feedback/moment';
import type { LabStageAction } from '@/lib/gibbs/labStage';
import { askToTalk, useGibbsPanelOpen, useTalking } from '@/lib/gibbs/talkSession';
import { EVENING_S } from '@/lib/power/evening';
import { GAME_VIEW, INSIDE_VIEWS, isPowerMachine, POWER_VIEWS, TALL_VIEWS } from '@/lib/power/layout';
import { createPowerLive, liveFromEvening, liveFromStation, type PowerLive } from '@/lib/power/live';
import { isPowerReadout, POWER_ASKABLE, POWER_PLACES, POWER_READOUTS } from '@/lib/power/readouts';
import { EveningRunner, readBest, saveBest } from '@/lib/power/runner';
import { eveningForDay, lightText, parseEvening } from '@/lib/power/share';
import { PowerSound, readMuted } from '@/lib/power/sound';
import { solveStation, STATION_BASELINE, type StationInput, type StationResult } from '@/lib/power/station';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import { DEFAULT_OVERLAYS_3D, POWER_STATION_MODEL_ENTRY, type StageLabel3D } from '@/lib/three/types';
import { EveningEnd } from './EveningEnd';
import { EveningHud } from './EveningHud';
import { PowerMachineCard } from './PowerMachineCard';

const WIDE = [...POWER_VIEWS, GAME_VIEW, ...INSIDE_VIEWS];
const TALL = WIDE.map((v) => TALL_VIEWS.find((t) => t.id === v.id) ?? v);
const onResize = (f: () => void) => {
  window.addEventListener('resize', f);
  return () => window.removeEventListener('resize', f);
};
type Phase = 'explore' | 'story' | 'playing' | 'over';
const storyAudio = storyAudioJson as GuideAudioManifest;

/** What Gibbs may do here: move the view, change the fire or the air, point at machines, play a stop of the story. */
type StationAction =
  | LabStageAction
  | { kind: 'machine_view'; narration: string; cameraPreset?: string; selectPartId?: string; flowPath?: boolean }
  | { kind: 'update_machine_controls'; narration: string; nextInput: StationInput };

const CHIPS: Record<ArenaMode, string[]> = {
  guide: ['Why is there a cloud over the tower?', 'Where does the heat go?'],
  lab: ['Make it a very hot day', 'How do I keep the city lit?', 'Why throw so much heat away?'],
  autopsy: [],
  quiz: [],
};
const NO_PRESETS: never[] = [];
/** Machines Gibbs pointed at, with the numbers he pinned on the first. */
interface Shown {
  machines: string[];
  readouts: string[];
}

/** Puts the story's drop into the scene; the 3D reads it on its next frame. */
function showDrop(live: PowerLive, stop: string | null): void {
  live.drop = stop ? (POWER_STOPS[stop]?.drop ?? null) : null;
}

export function PowerArena() {
  const persistentReady = usePersistentStageReady();
  const [readyHere, setReadyHere] = useState(() => persistentReady);
  const ready = readyHere || persistentReady;
  const { isConstrained } = useDeviceGraphicsProfile();
  const tall = useSyncExternalStore(onResize, () => window.innerWidth < window.innerHeight * 0.8, () => false);

  const [input, setInput] = useState<StationInput>(STATION_BASELINE);
  const station = useMemo(() => solveStation(input), [input]);
  const atDesign = useMemo(() => solveStation({ ...input, airC: STATION_BASELINE.airC }), [input]);
  const [live] = useState(createPowerLive);

  const [view, setView] = useState('overview');
  const [focusNonce, setFocusNonce] = useState(0);
  const [flow, setFlow] = useState(false);
  const [phase, setPhase] = useState<Phase>('explore');
  const [runner, setRunner] = useState<EveningRunner | null>(null);
  const [evening, setEvening] = useState(1);
  const [best, setBest] = useState<number | null>(null);
  const [isRecord, setIsRecord] = useState(false);
  const [muted, setMuted] = useState(false);
  const sound = useRef<PowerSound | null>(null);

  // The link names the evening; without one, everybody gets today's.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const n = parseEvening(q.get('evening')) ?? eveningForDay(Date.now());
    const id = window.setTimeout(() => {
      setEvening(n);
      setBest(readBest(n));
      setMuted(readMuted());
    }, 0);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => () => sound.current?.dispose(), []);

  const talking = useTalking();
  const gibbsOpen = useGibbsPanelOpen();
  const [shown, setShown] = useState<Shown | null>(null);

  const goTo = useCallback((id: string) => {
    setShown(null);
    setView(id);
    setFocusNonce((n) => n + 1);
  }, []);

  // While exploring, and in the story, the 3D shows the steady station.
  useEffect(() => {
    if (phase === 'explore' || phase === 'story') liveFromStation(live, station);
  }, [phase, live, station]);

  // The story: one drop round the loop. The scene follows each stop; the numbers come from the solved station.
  const [stop, setStop] = useState<string | null>(null);
  const director = useDirectorEngine<StationInput, StationResult>({
    manifest: storyAudio,
    solve: solveStation,
    getCurrentInput: () => STATION_BASELINE,
    muted,
    onApplyBeat: ({ beat, resolvedInput }) => {
      const told = POWER_STORY.beats.findIndex((b) => b.id === beat.id);
      if (told >= 0) trackOnce('story_step', { lab: 'power', step: told + 1, of: POWER_STORY.beats.length });
      setInput(resolvedInput);
      setStop(beat.id);
      if (beat.cameraPreset) goTo(beat.cameraPreset);
    },
    onComplete: () => {
      track('walkthrough_complete', { lab: 'power' });
      justFinished({ lab: 'power', after: 'story' });
      endStory();
    },
  });
  const endStory = () => {
    director.stop();
    setStop(null);
    setPhase('explore');
    goTo('overview');
  };
  const startStory = (from = 0) => {
    if (from === 0) track('walkthrough_start', { lab: 'power' });
    setPhase('story');
    director.playScript(POWER_STORY, from);
  };
  const askInStory = () => {
    director.pause(true);
    askToTalk();
  };

  const onGibbs = (act: StationAction) => {
    if (act.kind === 'lab_stage') {
      const machines = (act.named ?? [{ partId: act.partId }]).map((n) => n.partId).filter(isPowerMachine);
      if (machines.length === 0) return;
      goTo(machines.length > 1 ? 'overview' : machines[0]);
      setShown({ machines, readouts: act.labels.map((l) => l.readout) });
    } else if (act.kind === 'play_overview_stop') {
      startStory(Math.max(0, POWER_STORY.beats.findIndex((b) => b.id === act.stopId)));
    } else if (act.kind === 'update_machine_controls') {
      setInput(act.nextInput);
      // What the change did, where they are looking.
      setShown((s) => s ?? { machines: [isPowerMachine(view) ? view : 'generator'], readouts: ['city'] });
    } else {
      if (act.flowPath !== undefined) setFlow(act.flowPath);
      const to = act.cameraPreset ?? act.selectPartId;
      if (to && WIDE.some((v) => v.id === to)) goTo(to);
    }
  };
  useEffect(() => {
    showDrop(live, stop);
    return () => showDrop(live, null);
  }, [live, stop]);
  const stageLabels = useMemo<StageLabel3D[]>(() => {
    if (shown) {
      return shown.machines.filter(isPowerMachine).flatMap((id, i): StageLabel3D[] => {
        const { name, at } = POWER_PLACES[id];
        const keys = i === 0 ? shown.readouts.filter(isPowerReadout) : [];
        const position = [...at] as [number, number, number];
        if (keys.length === 0) return [{ id, position, title: name.charAt(0).toUpperCase() + name.slice(1), value: '' }];
        // A second number hangs below the first, by as much as it needs from where the camera stands.
        const from = POWER_VIEWS.find((v) => v.id === id)?.position ?? POWER_VIEWS[0].position;
        const gap = 0.065 * Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
        return keys.map((k, n) => {
          const { label, text } = formatReadout(POWER_READOUTS, k, station);
          return { id: `${id}-${k}`, position: [at[0], at[1] - n * gap, at[2]] as [number, number, number], title: label, value: text, side: 'right' as const };
        });
      });
    }
    const label = stop ? POWER_STOPS[stop]?.label : undefined;
    return label ? [{ id: stop!, position: [...label.at] as [number, number, number], title: label.title, value: SAY[label.read](station), side: label.side }] : [];
  }, [shown, stop, station]);

  const play = useCallback((seed: number) => {
    setShown(null);
    sound.current ??= new PowerSound(readMuted());
    sound.current.start();
    const demo = new URLSearchParams(window.location.search).get('demo') === '1';
    const next = new EveningRunner(seed, demo);
    next.onCue = (c) => sound.current?.cue(c);
    setEvening(seed);
    setIsRecord(false);
    setFlow(false);
    setRunner(next);
    setPhase('playing');
    goTo('game');
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __evening?: EveningRunner }).__evening = next;
  }, [goTo]);

  // One loop runs the evening and writes what the 3D reads. Nothing here renders React until the evening is over.
  useEffect(() => {
    if (!runner) return;
    let raf = 0;
    let last = performance.now();
    let tick = 0;
    let ended = 0;
    let shown = false;
    const loop = (now: number) => {
      raf = window.requestAnimationFrame(loop);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      runner.frame(dt);
      liveFromEvening(live, runner.state, dt);
      if ((tick = (tick + 1) % 5) === 0) sound.current?.update(live.hz, live.spin, live.heat, live.relief);
      if (!runner.state.done) return;
      if (!ended) {
        ended = now;
        if (!runner.demo) {
          const record = saveBest(runner.seed, runner.score!.litMin);
          setIsRecord(record);
          track('evening_finished', { lab: 'power', litMin: Math.round(runner.score!.litMin) });
        }
        setBest(readBest(runner.seed));
      }
      // Let the city go dark, or glow, before the card covers it.
      if (!shown && now - ended > (runner.state.trip ? 2600 : 1400)) {
        shown = true;
        setPhase('over');
        sound.current?.quiet();
      }
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [runner, live]);

  const explore = useCallback(() => {
    sound.current?.quiet();
    setRunner(null);
    setPhase('explore');
    goTo('overview');
  }, [goTo]);

  /** A machine they chose themselves, on the bar or in the 3D. */
  const openByHand = useCallback((id: string) => {
    if (isPowerMachine(id)) trackOnce('part_opened', { lab: 'power', part: id });
    goTo(id);
  }, [goTo]);
  const pick = useCallback((id: string | null) => {
    if (phase === 'over' || phase === 'story' || id === null) return;
    const district = /^district:(\d)$/.exec(id);
    if (phase === 'playing') {
      // A tap on a dark district lights it again. Cutting one is only on the panel, where it asks first.
      if (district && runner && !runner.state.districts[Number(district[1])].on) runner.toggle(Number(district[1]));
      return;
    }
    openByHand(district ? 'city' : id);
  }, [phase, runner, openByHand]);

  const inside = INSIDE_VIEWS.some((v) => v.id === view);
  const machineId = inside ? view.replace('-inside', '') : view;
  const machine = phase === 'explore' && isPowerMachine(machineId) ? machineId : null;
  const telling = phase === 'story' && director.script !== null;
  // Overview stops show the loop at work; close up, the drop alone.
  const overlays = useMemo(() => ({ ...DEFAULT_OVERLAYS_3D, flowPath: flow || (telling && view === 'overview') }), [flow, telling, view]);
  const asking = telling && director.pausedByBargeIn;
  const gibbsContext = {
    mode: 'lab' as ArenaMode,
    input,
    activePresetId: view,
    selectedPartId: machineId !== 'overview' && isPowerMachine(machineId) ? machineId : null,
    overlays: { flowPath: overlays.flowPath, heatPath: false, isolate: false, explode: 0 },
    walkthroughStep: walkthroughStepOf(director),
  };
  const pill = 'glass focus-ring hover-band pointer-events-auto inline-flex h-[40px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold';

  return (
    <div className="px-plant-arena dark relative flex h-dvh flex-col overflow-hidden" style={{ backgroundColor: '#080b16', color: C.textPrimary }}>
      <main className="relative min-h-0 flex-1">
        <PersistentStageViewport
          model={POWER_STATION_MODEL_ENTRY}
          powerLive={live}
          overlays={overlays}
          lowPower={isConstrained}
          onReady={() => setReadyHere(true)}
          cameraPresets={tall ? TALL : WIDE}
          activePresetId={view}
          focusNonce={focusNonce}
          frameContentAspect={phase === 'explore' ? 1.9 : 1.5}
          frameLongAxis="x"
          frameAxisMaxDeg={60}
          stageLabels={stageLabels}
          storyFrame={telling}
          onPartSelect={pick}
        />
        {!ready && <StageLoader visible label="Lighting the boiler..." />}

        {!telling && <header className="pointer-events-none absolute inset-x-2.5 top-2.5 z-30 flex items-center justify-between gap-2 sm:inset-x-3 sm:top-3">
          {phase === 'explore' || phase === 'story' ? (
            <Link href="/labs" aria-label="Back to the labs" className={`${pill} pl-2`}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <ProcessXMark size={20} className="shrink-0" />
              <span>Power station</span>
            </Link>
          ) : (
            <button type="button" onClick={explore} className={`${pill} pl-2.5`} aria-label="Leave the evening and look round the station">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Station
            </button>
          )}
          <div className="flex items-center gap-1.5">
            {phase === 'explore' ? (
              <button type="button" onClick={() => setFlow((f) => !f)} aria-pressed={flow} className={pill} style={{ color: flow ? C.accentPrimary : C.textPrimary, borderColor: flow ? C.accentPrimary : undefined }}>
                <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                Flow
              </button>
            ) : (
              <button
                type="button"
                className={pill}
                aria-pressed={!muted}
                aria-label={muted ? 'Turn the sound on' : 'Turn the sound off'}
                onClick={() => {
                  sound.current?.setMuted(!muted);
                  setMuted(!muted);
                }}
              >
                {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
              </button>
            )}
          </div>
        </header>}

        {(phase === 'explore' || phase === 'story') && (
          <ArenaBottomDock
            // Out of sight while the story plays, but still there: his microphone button uses it.
            hidden={telling && !asking}
            drawerOpen={false}
            cameraPresets={telling ? NO_PRESETS : POWER_VIEWS}
            activePresetId={machine ?? view}
            onSelectPreset={openByHand}
            askSlot={<FeedbackAsk lab="power" busy={phase !== 'explore' || Boolean(machine)} />}
            partCard={machine && (
              // On a phone his answer takes this room, and what he points at stays in sight.
              <div className={gibbsOpen ? 'hidden md:contents' : 'contents'}>
              <PowerMachineCard
                machine={machine}
                result={station}
                atDesign={atDesign}
                inside={inside}
                onInput={(next) => {
                  trackOnce('control_moved', { lab: 'power' });
                  setInput(next);
                }}
                onInside={(v) => goTo(v ?? machine)}
                onPlay={() => play(evening)}
                onClose={() => goTo('overview')}
              />
              </div>
            )}
            copilotSlot={ready ? (
              <>
              {phase === 'explore' && !machine && !talking && !gibbsOpen && (
              <div className="pointer-events-auto mb-1 flex flex-col items-center gap-2 text-center">
                <h1 className="font-display text-[34px] font-medium leading-none tracking-tight sm:text-[40px]" style={{ color: '#fff', textShadow: '0 2px 18px rgba(0,0,0,0.85), 0 0 2px rgba(0,0,0,0.6)' }}>Keep the lights on</h1>
                <p className="-mt-0.5 text-[14px] font-medium" style={{ color: '#fff', textShadow: '0 1px 8px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.8)' }}>
                  {best !== null ? `Your best tonight: ${lightText(best)} of light` : `${EVENING_S} seconds. Keep the city lit.`}
                </p>
                <div className="flex flex-col items-center gap-2 sm:flex-row">
                  <button type="button" onClick={() => play(evening)} data-testid="run-evening" className="px-power-go focus-ring inline-flex h-[54px] items-center gap-3 rounded-full pl-6 pr-7 text-[17px] font-bold" style={{ backgroundColor: C.accentPrimary, color: C.onAccentPrimary }}>
                    <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                    Run the evening
                  </button>
                  <button type="button" onClick={() => startStory()} data-testid="start-story" className="glass focus-ring hover-band inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-semibold sm:h-[54px] sm:px-6 sm:text-[15px]" style={{ color: '#fff' }}>
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                    See how it works first
                  </button>
                </div>
              </div>
              )}
              <GibbsVoiceBar<typeof gibbsContext, StationAction>
                equipment="power"
                context={gibbsContext}
                pendingPrompt={null}
                askable={() => POWER_ASKABLE}
                onExecuteAction={onGibbs}
                onFocusPart={goTo}
                onOpenProvenance={() => {}}
                quickChipsByMode={CHIPS}
                muted={muted}
                onMutedChange={(m) => {
                  sound.current?.setMuted(m);
                  setMuted(m);
                }}
                onBargeIn={() => {
                  if (telling) director.pause(true);
                }}
                pausedDirectorInfo={asking && director.script ? { title: director.script.title, beatIndex: director.beatIndex, totalBeats: director.totalBeats } : null}
                onResumeDirector={director.resume}
                onDismissPausedDirector={() => endStory()}
              />
              </>
            ) : null}
          />
        )}
        {telling && !talking && director.activeBeat && (
          <StoryPlayer
            director={director}
            muted={muted}
            onMutedChange={(m) => {
              sound.current?.setMuted(m);
              setMuted(m);
            }}
            onAsk={askInStory}
            onLeave={endStory}
          />
        )}
        {phase === 'playing' && runner && <EveningHud key={runner.seed + String(runner.demo)} runner={runner} />}
        {phase === 'over' && runner?.score && (
          <EveningEnd runner={runner} best={best} isRecord={isRecord} onAgain={() => play(runner.seed)} onNext={() => { setBest(readBest(runner.seed + 1)); play(runner.seed + 1); }} onClose={explore} />
        )}
      </main>
    </div>
  );
}
