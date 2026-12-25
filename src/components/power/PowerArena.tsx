'use client';

/** "Keep the lights on": look round a steam power station, then run it for one evening. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft, BookOpen, Play, Volume2, VolumeX, Wind } from 'lucide-react';
import { ArenaBottomDock } from '@/components/arena/ArenaBottomDock';
import { StoryPlayer } from '@/components/arena/StoryPlayer';
import { ProcessXMark } from '@/components/brand/ProcessXMark';
import { PersistentStageViewport, usePersistentStageReady } from '@/components/three/PersistentStageProvider';
import { StageLoader } from '@/components/three/StageLoader';
import storyAudioJson from '@/data/power/story-audio-manifest.json';
import { POWER_STOPS, POWER_STORY, SAY } from '@/data/power/story';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { useDirectorEngine } from '@/lib/arena/useDirectorEngine';
import { C } from '@/lib/design/tokens';
import { EVENING_S } from '@/lib/power/evening';
import { GAME_VIEW, INSIDE_VIEWS, isPowerMachine, POWER_VIEWS, TALL_VIEWS } from '@/lib/power/layout';
import { createPowerLive, liveFromEvening, liveFromStation, type PowerLive } from '@/lib/power/live';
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

  const goTo = useCallback((id: string) => {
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
      setInput(resolvedInput);
      setStop(beat.id);
      if (beat.cameraPreset) goTo(beat.cameraPreset);
    },
    onComplete: () => endStory(),
  });
  const endStory = () => {
    director.stop();
    setStop(null);
    setPhase('explore');
    goTo('overview');
  };
  const startStory = () => {
    setPhase('story');
    director.playScript(POWER_STORY, 0);
  };
  useEffect(() => {
    showDrop(live, stop);
    return () => showDrop(live, null);
  }, [live, stop]);
  const stageLabels = useMemo<StageLabel3D[]>(() => {
    const label = stop ? POWER_STOPS[stop]?.label : undefined;
    return label ? [{ id: stop!, position: [...label.at] as [number, number, number], title: label.title, value: SAY[label.read](station), side: label.side }] : [];
  }, [stop, station]);

  const play = useCallback((seed: number) => {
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

  const pick = useCallback((id: string | null) => {
    if (phase === 'over' || phase === 'story' || id === null) return;
    const district = /^district:(\d)$/.exec(id);
    if (phase === 'playing') {
      // A tap on a dark district lights it again. Cutting one is only on the panel, where it asks first.
      if (district && runner && !runner.state.districts[Number(district[1])].on) runner.toggle(Number(district[1]));
      return;
    }
    goTo(district ? 'city' : id);
  }, [phase, runner, goTo]);

  const inside = INSIDE_VIEWS.some((v) => v.id === view);
  const machineId = inside ? view.replace('-inside', '') : view;
  const machine = phase === 'explore' && isPowerMachine(machineId) ? machineId : null;
  const telling = phase === 'story' && director.script !== null;
  // Overview stops show the loop at work; close up, the drop alone.
  const overlays = useMemo(() => ({ ...DEFAULT_OVERLAYS_3D, flowPath: flow || (telling && view === 'overview') }), [flow, telling, view]);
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
            <Link href="/plants" aria-label="Back to the plants" className={`${pill} pl-2`}>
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

        {phase === 'explore' && (
          <ArenaBottomDock
            drawerOpen={false}
            cameraPresets={POWER_VIEWS}
            activePresetId={machine ?? view}
            onSelectPreset={goTo}
            partCard={machine && (
              <PowerMachineCard
                machine={machine}
                result={station}
                atDesign={atDesign}
                inside={inside}
                onInput={setInput}
                onInside={(v) => goTo(v ?? machine)}
                onPlay={() => play(evening)}
                onClose={() => goTo('overview')}
              />
            )}
            copilotSlot={ready && !machine ? (
              <div className="pointer-events-auto mb-1 flex flex-col items-center gap-2 text-center">
                <h1 className="font-display text-[34px] font-medium leading-none tracking-tight sm:text-[44px]" style={{ color: '#fff', textShadow: '0 2px 18px rgba(0,0,0,0.85), 0 0 2px rgba(0,0,0,0.6)' }}>Keep the lights on</h1>
                <button type="button" onClick={() => play(evening)} data-testid="run-evening" className="px-power-go focus-ring inline-flex h-[58px] items-center gap-3 rounded-full pl-6 pr-7 text-[18px] font-bold" style={{ backgroundColor: C.accentPrimary, color: C.onAccentPrimary }}>
                  <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                  Run the evening
                </button>
                <button type="button" onClick={startStory} data-testid="start-story" className="glass focus-ring hover-band inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-semibold" style={{ color: '#fff' }}>
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  See how it works first
                </button>
                <p className="rounded-full px-3 py-1 text-[13px] font-medium" style={{ backgroundColor: 'rgba(8,11,22,0.78)', color: '#e6eaf5' }}>
                  {best !== null ? `Your best tonight: ${lightText(best)} of light` : `${EVENING_S} seconds. Keep the city lit.`}
                </p>
              </div>
            ) : null}
          />
        )}
        {telling && director.activeBeat && (
          // Gibbs cannot take questions about this plant yet, so the player's ask button is left out.
          <div className="contents [&_button[title='Ask_Gibbs']]:hidden">
          <StoryPlayer
            director={director}
            muted={muted}
            onMutedChange={(m) => {
              sound.current?.setMuted(m);
              setMuted(m);
            }}
            onAsk={() => director.pause(false)}
            onLeave={endStory}
          />
          </div>
        )}
        {phase === 'playing' && runner && <EveningHud key={runner.seed + String(runner.demo)} runner={runner} />}
        {phase === 'over' && runner?.score && (
          <EveningEnd runner={runner} best={best} isRecord={isRecord} onAgain={() => play(runner.seed)} onNext={() => { setBest(readBest(runner.seed + 1)); play(runner.seed + 1); }} onClose={explore} />
        )}
      </main>
    </div>
  );
}
