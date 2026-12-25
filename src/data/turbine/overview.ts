/** "Start with Gibbs" for the steam turbine. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { TURBINE_MACHINE_BLOCK } from '@/lib/machine/blocks/turbineBlock';
import { BASELINE_TURBINE_INPUT as B, type TurbineInput, type TurbineResult } from '@/lib/turbine/schema';
import { letGo, solveTurbine as solve, ST101 } from '@/lib/turbine/solver';

const READOUTS = {
  power: { label: 'It makes', unit: 'MW', read: (r) => r.powerKW / 1000 },
  speed: { label: 'Shaft', unit: 'rpm', read: (r) => r.rpm },
  peak: { label: 'Fastest it went', unit: 'rpm', read: (r) => r.peakRpm },
  runaway: { label: 'Time to get there', unit: 's', read: (r) => r.runawayS },
  tip: { label: 'Tips of the last blades', unit: 'm_s', read: (r) => r.tipMs },
  pull: { label: 'Pull on one blade', unit: 't', read: (r) => r.bladePullT },
  swell: { label: 'The steam swells', unit: 'times', read: (r) => r.swell },
  inlet: { label: 'Steam at the first row', unit: 'bar', read: (r) => r.inletBar },
  valve: { label: 'Governor valve open', unit: 'pct', read: (r) => r.inputs.valvePct },
} satisfies Record<string, ReadoutDef<TurbineResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<TurbineInput, TurbineResult, K>;
const PATCH: Partial<TurbineInput> = { load: 'lost', governor: 'stuck' };
const say = (k: K, r: TurbineResult) => formatReadout<TurbineResult, K>(READOUTS, k, r).text;
const base = solve(B);
const LOOK = { shellMode: 'cutaway', colorMode: 'realistic', overlays: { flowPath: true, explode: 0 } } as const;

const STORY = 'turbine_overview';
const story: Script = {
  id: STORY,
  title: 'The turbine in two minutes',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job', title: 'Steam wants out', audioKey: `${STORY}/stop_01_job`, cameraPreset: 'overview', ...LOOK,
      labels: [{ at: 'coupling', readout: 'power' }, { at: 'casing', readout: 'inlet' }],
      inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `Steam only wants one thing: out. This machine lets it, and makes it work on the way. ${say('power', result)}, from hot water in a hurry. Most of the light you've ever switched on came from something like this. It'll run for months without a rest. Hard work doesn't scare it. What scares it is having nothing to do.`,
    },
    {
      id: 'stop_02_inside', title: 'Lift the lid', audioKey: `${STORY}/stop_02_inside`, cameraPreset: 'teardown', shellMode: 'cutaway', colorMode: 'realistic',
      overlays: { flowPath: false, explode: 0.9 }, viewMode: 'ghost',
      spotlights: [
        { phrase: 'The moving blades', part: 'moving_blades', name: 'Moving blades' },
        { phrase: 'The still blades', part: 'still_blades', name: 'Still blades' },
        { phrase: 'The shaft', part: 'shaft', name: 'Shaft' },
        { phrase: 'the governor valve', part: 'governor_valve', name: 'Governor valve' },
      ],
      buildNarration: () =>
        "Lift the lid. The moving blades catch the steam and get shoved round. The still blades sit in between, and turn it to face the next row. The shaft carries all that push away. And up on top, the governor valve. It's the one part in here that knows how to say stop. Remember it.",
    },
    {
      id: 'stop_03_blades', title: 'Why they grow', audioKey: `${STORY}/stop_03_blades`, cameraPreset: 'last', targetPartId: 'last_blades', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'last_blades', readout: 'pull' }, { at: 'exhaust', readout: 'swell' }],
      buildNarration: ({ result }) =>
        `See how the rows get bigger? The steam does too. By the end it fills ${say('swell', result)} the room it came in with. So the last blades are giants, and their tips fly round at ${say('tip', result)}, about as fast as sound. Each one is trying to tear itself loose with ${say('pull', result)} of pull. All day.`,
    },
    {
      id: 'stop_04_grid', title: 'What holds it back', audioKey: `${STORY}/stop_04_grid`, cameraPreset: 'grid', targetPartId: 'coupling', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'coupling', readout: 'speed' }],
      buildNarration: ({ result }) =>
        `So why doesn't it just spin faster and faster? Because of who's on the other end of this shaft. Every fridge, every fan, every train, all pulling back at once. They hold it at ${say('speed', result)}, and it can't budge. Push harder and it doesn't speed up. It just carries more.`,
    },
    {
      id: 'stop_05_risk', title: 'The bad dream', audioKey: `${STORY}/stop_05_risk`, cameraPreset: 'governor', targetPartId: 'governor_valve', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'governor_valve', readout: 'valve' }],
      buildNarration: () =>
        "Now the bad dream. A storm, a broken line, and all those people are gone in one instant. The steam is still pushing, and nothing pushes back. This valve has about a third of a second to shut. But there's salt on its stem, and it hasn't moved since spring. The line breaks now. You call it.",
    },
  ],
};

const FOLLOW = 'turbine_your_turn';
const followUp: Script = {
  id: FOLLOW,
  title: 'Your turn: the grid lets go',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_run', title: 'Nothing to hold on to', audioKey: `${FOLLOW}/beat_01_run`, cameraPreset: 'overview', targetPartId: 'shaft', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'shaft', readout: 'peak' }],
      inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `It ran. All that push had nowhere to go but into the shaft. ${say('runaway', result)}, that's all it took, and it was doing ${say('peak', result)}. Nobody ran to a button. There wasn't time to turn your head. And the valve that should have shut just sat there, wide open, feeding it.`,
    },
    {
      id: 'beat_02_pull', title: 'The blades felt it', audioKey: `${FOLLOW}/beat_02_pull`, cameraPreset: 'last', targetPartId: 'last_blades', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'last_blades', readout: 'pull' }],
      buildNarration: ({ result }) =>
        `A little faster doesn't sound so bad. But pull grows with the square of speed. A moment ago each of these held on against ${say('pull', base)}. Then it was ${say('pull', result)}. If one lets go up there, it doesn't fall off. It goes through the wall. That's happened, in real stations.`,
    },
    {
      id: 'beat_03_last', title: 'The one that waits', audioKey: `${FOLLOW}/beat_03_last`, cameraPreset: 'governor', targetPartId: 'stop_valve', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'stop_valve', readout: 'peak' }],
      buildNarration: () =>
        "This is what saved it. A second valve, with a trigger of its own. It does nothing its whole life but wait for this one night. So the turbine's still here. But it's stopped, the city's dark, and every blade has to come out and be looked at. All because nobody moved a valve in months. Go and free it.",
    },
  ],
};

export const TURBINE_OVERVIEW: LabOverview<TurbineInput, TurbineResult, K> = {
  slug: 'turbine',
  tag: 'ST-101',
  name: 'steam turbine',
  invite: {
    heading: 'It can carry a whole city. It cannot survive being let go.',
    blurb: 'Gibbs opens a machine whose blades fly round as fast as sound. Then the grid disappears, and you call what happens.',
  },
  baseline: B,
  solve,
  evaluateFailures: TURBINE_MACHINE_BLOCK.evaluateFailures,
  readouts: READOUTS,
  story,
  followUp,
  claims: {
    stop_01_job: [
      { says: 'It makes tens of megawatts', holds: ({ result: r }) => r.powerKW > 35_000 && r.powerKW < 45_000, shows: ({ result: r }) => `${r.powerKW}` },
      { says: 'Losing its load is what endangers it', holds: () => solve({ ...B, ...PATCH }).trip === 'overspeed', shows: () => String(solve({ ...B, ...PATCH }).trip) },
    ],
    stop_02_inside: [{ says: 'Only the governor valve stands between a lost grid and a runaway', holds: () => solve({ ...B, load: 'lost' }).trip === null && solve({ ...B, ...PATCH }).trip !== null, shows: () => solve({ ...B, load: 'lost' }).regime }],
    stop_03_blades: [
      { says: 'The tips are about as fast as sound in air', holds: ({ result: r }) => Math.abs(r.tipMs / 340 - 1) < 0.05, shows: ({ result: r }) => `${r.tipMs.toFixed(0)} m/s` },
      { says: 'The steam swells hundreds of times', holds: ({ result: r }) => r.swell > 200, shows: ({ result: r }) => r.swell.toFixed(0) },
    ],
    stop_04_grid: [
      { says: 'More steam gives more power at the same speed', holds: ({ result: r }) => { const x = solve({ ...B, valvePct: 60 }); return x.rpm === r.rpm && x.powerKW < r.powerKW - 1000; }, shows: () => `${solve({ ...B, valvePct: 60 }).powerKW.toFixed(0)}` },
    ],
    stop_05_risk: [
      { says: 'A working valve shuts in about a third of a second and catches it', holds: () => { const x = letGo(base.shaftKW, 'working'); return Math.abs(0.1 + 0.25 - 1 / 3) < 0.03 && !x.tripped && x.peakRpm < 3200; }, shows: () => letGo(base.shaftKW, 'working').peakRpm.toFixed(0) },
    ],
    beat_01_run: [
      { says: 'It took a second or two', holds: ({ result: r }) => r.runawayS > 0.8 && r.runawayS < 3, shows: ({ result: r }) => r.runawayS.toFixed(2) },
      { says: 'It ran past the trip', holds: ({ result: r }) => r.peakRpm > ST101.tripRpm, shows: ({ result: r }) => r.peakRpm.toFixed(0) },
    ],
    beat_02_pull: [{ says: 'The pull went with the square of speed', holds: ({ result: r, base: b }) => Math.abs(r.bladePullT / b.bladePullT / (r.peakRpm / b.peakRpm) ** 2 - 1) < 1e-6 && r.bladePullT > b.bladePullT * 1.2, shows: ({ result: r }) => r.bladePullT.toFixed(1) }],
    beat_03_last: [{ says: 'It stopped, and it is expensive', holds: ({ result: r }) => r.rpm === 0 && TURBINE_MACHINE_BLOCK.evaluateFailures(r).severity === 'damage', shows: ({ result: r }) => TURBINE_MACHINE_BLOCK.evaluateFailures(r).summary }],
  },
  challenge: {
    prompt: 'The grid disappears, and the governor valve is stuck open. What happens in the next two seconds?',
    detail: 'Call all three, then break the line and watch.',
    runLabel: 'Lock in and break the line',
    patch: PATCH,
    predictions: [
      { id: 'faster', prompt: 'The shaft runs away', readout: 'peak', happened: (b, a) => a.peakRpm > b.peakRpm + 100 },
      { id: 'power', prompt: 'It goes on making power', readout: 'power', happened: (_, a) => a.powerKW > 100 },
      { id: 'pull', prompt: 'The blades pull harder on their roots', readout: 'pull', happened: (b, a) => a.bladePullT > b.bladePullT * 1.05 },
    ],
    restoreLabel: 'Free the valve and reconnect',
    restoredText: 'The valve moves again and the grid is back. Now try losing the grid with a working valve, and see how small the jump is.',
  },
};
