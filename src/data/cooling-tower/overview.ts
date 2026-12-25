/** "Start with Gibbs" for the cooling tower. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { BASELINE_COOLING_TOWER_INPUT as B, type CoolingTowerInput, type CoolingTowerResult } from '@/lib/coolingTower/schema';
import { solveCoolingTower as solve } from '@/lib/coolingTower/solver';
import { COOLING_TOWER_MACHINE_BLOCK } from '@/lib/machine/blocks/coolingTowerBlock';

const READOUTS = {
  cloud: { label: 'Rising as cloud', unit: 'kg_s', read: (r) => r.cloudKgS },
  hot: { label: 'Water comes in at', unit: 'degC', read: (r) => r.hotC },
  cold: { label: 'Water goes back at', unit: 'degC', read: (r) => r.coldC },
  floor: { label: 'Coldest possible tonight', unit: 'degC', read: (r) => r.wetBulbC },
  air: { label: 'Air drawn up', unit: 'kg_s', read: (r) => r.airKgS },
  drain: { label: 'Running off', unit: 'kg_s', read: (r) => r.inputs.drainKgS },
  topUp: { label: 'River water used', unit: 'kg_s', read: (r) => r.topUpKgS },
  sea: { label: 'As salty as the sea', unit: 'times', read: (r) => r.seaShare },
  crust: { label: 'Packing closed', unit: 'pct', read: (r) => r.crustPct },
} satisfies Record<string, ReadoutDef<CoolingTowerResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<CoolingTowerInput, CoolingTowerResult, K>;
const PATCH: Partial<CoolingTowerInput> = { drainKgS: 0 };
const say = (k: K, r: CoolingTowerResult) => formatReadout<CoolingTowerResult, K>(READOUTS, k, r).text;
const base = solve(B);
const LOOK = { shellMode: 'cutaway', colorMode: 'realistic', overlays: { flowPath: true, explode: 0 } } as const;

const STORY = 'cooling_tower_overview';
const story: Script = {
  id: STORY, title: 'The cooling tower in two minutes', source: 'guide',
  beats: [
    {
      id: 'stop_01_cloud', title: 'It isn’t smoke', audioKey: `${STORY}/stop_01_cloud`, cameraPreset: 'overview', ...LOOK,
      labels: [{ at: 'shell', readout: 'cloud' }], inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `You've seen one of these on the news, with sad music under it. The big chimney with the big smoke. Only it isn't a chimney, and that isn't smoke. It's water, ${say('cloud', result)}, going up as cloud. All this concrete has one gentle job. Warm water comes in, and it goes home cool.`,
    },
    {
      id: 'stop_02_inside', title: 'Hardly anything in it', audioKey: `${STORY}/stop_02_inside`, cameraPreset: 'teardown', shellMode: 'cutaway', colorMode: 'realistic', overlays: { flowPath: false, explode: 0.9 }, viewMode: 'ghost',
      spotlights: [
        { phrase: 'The sprays', part: 'sprays', name: 'Sprays' }, { phrase: 'The packing', part: 'packing', name: 'Packing' },
        { phrase: 'The pool', part: 'pool', name: 'Pool' }, { phrase: 'the shell', part: 'shell', name: 'Shell' },
      ],
      buildNarration: () =>
        "Lift it off, and there's hardly anything inside. The sprays let the warm water rain down. The packing breaks the rain into thin films, so the air can touch it. The pool catches what lands. And the shell? It's empty. It's the biggest thing here, and it's only there to make a wind.",
    },
    {
      id: 'stop_03_wind', title: 'A wind nobody makes', audioKey: `${STORY}/stop_03_wind`, cameraPreset: 'pool', targetPartId: 'legs', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'legs', readout: 'air' }],
      buildNarration: ({ result }) =>
        `Look for the fan. There isn't one. Nothing in here turns. Warm, damp air is lighter than the air outside, so it floats up, and fresh air rushes in between these legs to fill the gap. ${say('air', result)}, and nobody's pushing. Give it more heat, and it blows harder. It looks after itself.`,
    },
    {
      id: 'stop_04_floor', title: 'The rule nobody beats', audioKey: `${STORY}/stop_04_floor`, cameraPreset: 'air', targetPartId: 'weather_station', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'weather_station', readout: 'floor' }],
      buildNarration: ({ result }) =>
        `The water comes in at ${say('hot', result)} and leaves at ${say('cold', result)}. Could we get it colder? A bit. But never below ${say('floor', result)}, however big we build. That's a thermometer in a wet sock. It's the chill you feel stepping out of the sea into the wind. Tonight, that's all the cold there is.`,
    },
    {
      id: 'stop_05_risk', title: 'The smallest pipe', audioKey: `${STORY}/stop_05_risk`, cameraPreset: 'drain', targetPartId: 'drain_valve', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'drain_valve', readout: 'drain' }],
      buildNarration: ({ result }) =>
        `Now the smallest pipe on the site. It lets good water run away, ${say('drain', result)}, day and night. What leaves as cloud is pure. The salt stays behind, and this is its only way out. But all somebody sees is waste. So they shut it, to save water. Come back in a few weeks. You call it.`,
    },
  ],
};

const FOLLOW = 'cooling_tower_your_turn';
const followUp: Script = {
  id: FOLLOW, title: 'Your turn: save the water', source: 'guide',
  beats: [
    {
      id: 'beat_01_brine', title: 'The cloud left, the salt stayed', audioKey: `${FOLLOW}/beat_01_brine`, cameraPreset: 'pool', targetPartId: 'pool', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'pool', readout: 'sea' }], inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `From outside it looks wonderful. Same cloud, same quiet rain. But taste the pool. No, don't. It's ${say('sea', result)} as salty as the sea, and it started as river water. Every drop that flew off left its bit of salt behind. There was one door out of here, and somebody locked it.`,
    },
    {
      id: 'beat_02_stone', title: 'Rain turned to stone', audioKey: `${FOLLOW}/beat_02_stone`, cameraPreset: 'packing', targetPartId: 'packing', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'packing', readout: 'crust' }, { at: 'packing', readout: 'cold' }],
      buildNarration: ({ result }) =>
        `And water that salty can't hold on to it. It lets go right here. The films dried into crust, and ${say('crust', result)} of the packing is stone now. The air can't get through, so the water goes home at ${say('cold', result)}, not ${say('cold', base)}. And that stone gets heavier every day. It'll come down in slabs.`,
    },
    {
      id: 'beat_03_saved', title: 'What they saved', audioKey: `${FOLLOW}/beat_03_saved`, cameraPreset: 'drain', targetPartId: 'drain_valve', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'drain_valve', readout: 'topUp' }],
      buildNarration: ({ result }) =>
        `So how much water did it save? The tower took ${say('topUp', base)} before. Now it takes ${say('topUp', result)}. Because nearly all of it was always going up in the cloud. That little trickle was never the waste. It was the tower breathing out. Open it again, before you need a new inside.`,
    },
  ],
};

export const COOLING_TOWER_OVERVIEW: LabOverview<CoolingTowerInput, CoolingTowerResult, K> = {
  slug: 'cooling-tower', tag: 'CT-101', name: 'cooling tower',
  invite: { heading: 'The cloud is not smoke, and the leak is not a leak.', blurb: 'Gibbs opens a giant that cools a power station with no fan at all. Then somebody saves a little water, and you call what happens.' },
  baseline: B, solve, evaluateFailures: COOLING_TOWER_MACHINE_BLOCK.evaluateFailures, readouts: READOUTS, story, followUp,
  claims: {
    stop_01_cloud: [{ says: 'It cools the water by letting some of it evaporate', holds: ({ result: r }) => r.hotC - r.coldC > 5 && (r.cloudKgS * 2430) / (r.inputs.heatMW * 1000) > 0.6, shows: ({ result: r }) => `${r.hotC.toFixed(1)} to ${r.coldC.toFixed(1)}` }],
    stop_02_inside: [{ says: 'The packing does the work', holds: () => solve({ ...B, spraysBlockedPct: 75 }).coldC > base.coldC + 5, shows: () => solve({ ...B, spraysBlockedPct: 75 }).coldC.toFixed(1) }],
    stop_03_wind: [
      { says: 'More heat makes it blow harder', holds: ({ result: r }) => solve({ ...B, heatMW: 105 }).airKgS > r.airKgS + 100, shows: () => solve({ ...B, heatMW: 105 }).airKgS.toFixed(0) },
      { says: 'It looks after itself: the cold water hardly moves', holds: ({ result: r }) => Math.abs(solve({ ...B, heatMW: 105 }).coldC - r.coldC) < 0.5, shows: () => solve({ ...B, heatMW: 105 }).coldC.toFixed(1) },
    ],
    stop_04_floor: [{ says: 'Even ten times less heat cannot get below the wet thermometer', holds: ({ result: r }) => { const x = solve({ ...B, heatMW: 20, waterKgS: 800 }); return x.coldC > r.wetBulbC && x.coldC < r.coldC; }, shows: () => solve({ ...B, heatMW: 20, waterKgS: 800 }).coldC.toFixed(1) }],
    stop_05_risk: [{ says: 'The drain is the way out for the salt', holds: () => solve({ ...B, drainKgS: 14 }).saltPpm < base.saltPpm * 0.7, shows: () => solve({ ...B, drainKgS: 14 }).saltPpm.toFixed(0) }],
    beat_01_brine: [{ says: 'The cloud is the same', holds: ({ result: r, base: b }) => Math.abs(r.cloudKgS / b.cloudKgS - 1) < 0.03, shows: ({ result: r }) => r.cloudKgS.toFixed(1) }, { says: 'Saltier than the sea', holds: ({ result: r }) => r.seaShare > 1.2, shows: ({ result: r }) => r.seaShare.toFixed(2) }],
    beat_02_stone: [{ says: 'The water comes back much warmer', holds: ({ result: r, base: b }) => r.coldC > b.coldC + 5 && r.airKgS < b.airKgS, shows: ({ result: r }) => r.coldC.toFixed(1) }, { says: 'The packing is lost', holds: ({ result: r }) => COOLING_TOWER_MACHINE_BLOCK.evaluateFailures(r).severity === 'damage', shows: ({ result: r }) => COOLING_TOWER_MACHINE_BLOCK.evaluateFailures(r).summary }],
    beat_03_saved: [{ says: 'Nearly all the water was always going up as cloud', holds: ({ base: b }) => b.cloudKgS / b.topUpKgS > 0.75, shows: ({ base: b }) => (b.cloudKgS / b.topUpKgS).toFixed(2) }],
  },
  challenge: {
    prompt: 'The drain is shut to save water, and the tower runs on for a few weeks. What happens?',
    detail: 'Call all three, then shut the drain and let the weeks go by.', runLabel: 'Lock in and shut the drain', patch: PATCH,
    predictions: [
      { id: 'warmer', prompt: 'The water goes back warmer', readout: 'cold', happened: (b, a) => a.coldC > b.coldC + 1 },
      { id: 'sea', prompt: 'The pool gets saltier than the sea', readout: 'sea', happened: (_, a) => a.seaShare > 1 },
      { id: 'half', prompt: 'It uses less than half the water', readout: 'topUp', happened: (b, a) => a.topUpKgS < 0.5 * b.topUpKgS },
    ],
    restoreLabel: 'Open the drain again',
    restoredText: 'The drain is running and the pool is clean. Now make the air sticky in the Workbench, and see what the tower can do about it. Not much.',
  },
};
