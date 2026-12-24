/** "Start with Gibbs" for E-100. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { BASELINE_HX_INPUT, type HeatExchangerInput, type HeatExchangerResult } from '@/lib/heatExchanger/schema';
import { solveHeatExchanger as solve } from '@/lib/heatExchanger/solver';
import { HEAT_EXCHANGER_MACHINE_BLOCK } from '@/lib/machine/blocks/heatExchangerBlock';

const READOUTS = {
  hotInC: { label: 'Hot in', unit: 'degC', read: (r) => r.inputs.tHotInC },
  hotOutC: { label: 'Hot out', unit: 'degC', read: (r) => r.tHotOutC },
  waterOutC: { label: 'Water out', unit: 'degC', read: (r) => r.tColdOutC },
  dutyMW: { label: 'Heat moved', unit: 'MW', read: (r) => r.dutyMW },
  shellDropKPa: { label: 'Shell pressure drop', unit: 'kPa', read: (r) => r.bellDelaware.deltaPShellKPa },
  dirtShare: { label: 'Dirt share of resistance', unit: 'pct', read: (r) => r.resistances.foulingPct },
} satisfies Record<string, ReadoutDef<HeatExchangerResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<HeatExchangerInput, HeatExchangerResult, K>;

const B = BASELINE_HX_INPUT;
const PATCH: Partial<HeatExchangerInput> = { foulingFactor: 0.0018 };
const say = (k: K, r: HeatExchangerResult) => formatReadout<HeatExchangerResult, K>(READOUTS, k, r).text;
const base = solve(B);

const STORY = 'heat_exchanger_overview';
const story: Script = {
  id: STORY,
  title: 'The heat exchanger in two minutes',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job',
      title: 'They never touch',
      audioKey: `${STORY}/stop_01_job`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [
        { at: 'shell_inlet', readout: 'hotInC' },
        { at: 'shell_outlet', readout: 'hotOutC' },
      ],
      inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `Two liquids pass through this machine. One comes in at ${say('hotInC', result)}, hotter than boiling water. The other is cooling water. They never touch. Not once. And yet the hot one leaves at ${say('hotOutC', result)}. So how does the heat get across? Let's open it.`,
    },
    {
      id: 'stop_02_inside',
      title: 'A wall of metal',
      audioKey: `${STORY}/stop_02_inside`,
      cameraPreset: 'teardown',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, heatPath: false, explode: 0.85 },
      viewMode: 'ghost',
      spotlights: [
        { phrase: 'the shell', part: 'shell', name: 'Shell' },
        { phrase: 'a bundle', part: 'bundle', name: 'Tubes' },
      ],
      buildNarration: () =>
        'Slide it apart. Inside the shell sits a bundle of thin metal tubes. Cooling water runs through the inside of them. Hot liquid flows around the outside. All that separates the two is a thin wall of metal, and the heat goes straight through it.',
    },
    {
      id: 'stop_03_baffles',
      title: 'Making life hard',
      audioKey: `${STORY}/stop_03_baffles`,
      cameraPreset: 'baffles',
      targetPartId: 'baffles',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [{ at: 'baffles', readout: 'shellDropKPa' }],
      buildNarration: ({ result }) =>
        `See these plates? They're baffles, and they are here to make life hard. Without them, the hot liquid would take the lazy way, straight past. Instead it zigzags across the tubes, again and again. The price is pressure: ${say('shellDropKPa', result)} lost.`,
    },
    {
      id: 'stop_04_duty',
      title: 'The score',
      audioKey: `${STORY}/stop_04_duty`,
      cameraPreset: 'bundle',
      targetPartId: 'bundle',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: false, heatPath: true, explode: 0 },
      labels: [{ at: 'bundle', readout: 'dutyMW' }],
      buildNarration: ({ result }) =>
        `Here is the score. ${say('dutyMW', result)} of heat, crossing that metal right now. That is hundreds of electric heaters, all running flat out. No flame. No mixing. Just a hot side, a cold side, and a wall in between.`,
    },
    {
      id: 'stop_05_risk',
      title: 'The silent enemy',
      audioKey: `${STORY}/stop_05_risk`,
      cameraPreset: 'bundle',
      targetPartId: 'bundle',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'fouling',
      overlays: { flowPath: false, heatPath: false, explode: 0 },
      labels: [
        { at: 'bundle', readout: 'dirtShare' },
      ],
      buildNarration: ({ result }) =>
        `But this machine has an enemy, and it makes no sound. Dirt. A film builds up on the tubes, and heat struggles through it. It's already ${say('dirtShare', result)} of the resistance. Now let it build, and build. What gives it away? You call it.`,
    },
  ],
};

const FOLLOW = 'heat_exchanger_your_turn';
const followUp: Script = {
  id: FOLLOW,
  title: 'Your turn: dirty tubes',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_dirt',
      title: 'Fast forward',
      audioKey: `${FOLLOW}/beat_01_dirt`,
      cameraPreset: 'bundle',
      targetPartId: 'bundle',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'fouling',
      overlays: { flowPath: false, heatPath: false, explode: 0 },
      labels: [
        { at: 'bundle', readout: 'dirtShare' },
        { at: 'shell', readout: 'dutyMW' },
      ],
      inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `Fast forward. The dirt never stopped building. It was ${say('dirtShare', base)} of the resistance. Now it is ${say('dirtShare', result)}. The dirt fights the heat harder than everything else combined. The heat getting through falls from ${say('dutyMW', base)} to ${say('dutyMW', result)}.`,
    },
    {
      id: 'beat_02_outlets',
      title: 'Two clues',
      audioKey: `${FOLLOW}/beat_02_outlets`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [
        { at: 'shell_outlet', readout: 'hotOutC' },
        { at: 'tube_outlet', readout: 'waterOutC' },
      ],
      buildNarration: ({ result }) =>
        `Now play detective. The hot side leaves at ${say('hotOutC', result)}, not ${say('hotOutC', base)}. That's the easy clue. Here is the one people miss: the water comes out cooler, ${say('waterOutC', result)} instead of ${say('waterOutC', base)}. Of course it does. The heat never reached it.`,
    },
    {
      id: 'beat_03_back',
      title: 'Not with a bang',
      audioKey: `${FOLLOW}/beat_03_back`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [{ at: 'shell_outlet', readout: 'hotOutC' }],
      buildNarration: () =>
        'Nothing broke. Nothing leaked. Same flows, same metal, same inlet temperatures. It just quietly got worse. Not with a bang, with a slow drift. Catch the drift early, and you clean it on your terms. Go on. Clean it.',
    },
  ],
};

export const HEAT_EXCHANGER_OVERVIEW: LabOverview<HeatExchangerInput, HeatExchangerResult, K> = {
  slug: 'heat-exchanger',
  tag: 'E-100',
  name: 'heat exchanger',
  invite: {
    heading: 'Two liquids. They never touch. Heat still crosses.',
    blurb: 'Gibbs opens it up and shows you how. Then a silent enemy moves in, and you spot the clues.',
  },
  baseline: B,
  solve,
  evaluateFailures: HEAT_EXCHANGER_MACHINE_BLOCK.evaluateFailures,
  readouts: READOUTS,
  story,
  followUp,
  claims: {
    stop_01_job: [
      { says: 'The hot liquid comes in hotter than boiling water', holds: ({ result: r }) => r.inputs.tHotInC > 100, shows: ({ result: r }) => `${r.inputs.tHotInC} °C` },
      { says: 'All the heat the hot side loses, the water gains', holds: ({ result: r }) => Math.abs(r.dutyHotW - r.dutyColdW) < 0.01 * r.dutyHotW, shows: ({ result: r }) => `${r.dutyHotW.toFixed(0)} vs ${r.dutyColdW.toFixed(0)} W` },
    ],
    stop_02_inside: [
      { says: 'Water is in the tubes, the hot liquid in the shell', holds: ({ base: b }) => solve({ ...B, mColdKgS: B.mColdKgS * 1.2 }).tubeSide.vTubeMs > b.tubeSide.vTubeMs && solve({ ...B, mHotKgS: B.mHotKgS * 1.2 }).bellDelaware.vShellMs > b.bellDelaware.vShellMs, shows: ({ base: b }) => `tube ${b.tubeSide.vTubeMs.toFixed(2)}, shell ${b.bellDelaware.vShellMs.toFixed(2)} m/s` },
    ],
    stop_03_baffles: [
      { says: 'More baffles: better transfer, more pressure lost', holds: ({ base: b }) => { const m = solve({ ...B, baffleCount: B.baffleCount + 3 }); return m.bellDelaware.vShellMs > b.bellDelaware.vShellMs && m.uOverallWm2K > b.uOverallWm2K && m.bellDelaware.deltaPShellKPa > b.bellDelaware.deltaPShellKPa; }, shows: ({ base: b }) => { const m = solve({ ...B, baffleCount: B.baffleCount + 3 }); return `U ${m.uOverallWm2K.toFixed(0)} vs ${b.uOverallWm2K.toFixed(0)}, dP ${m.bellDelaware.deltaPShellKPa.toFixed(1)} vs ${b.bellDelaware.deltaPShellKPa.toFixed(1)}`; } },
    ],
    stop_04_duty: [
      { says: 'As much heat as hundreds of 2 kW heaters', holds: ({ result: r }) => r.dutyW / 2000 > 200, shows: ({ result: r }) => `${(r.dutyW / 2000).toFixed(0)} heaters` },
      { says: 'Area times gap times ease of transfer is the heat moved (within 1 %)', holds: ({ result: r }) => Math.abs(r.uOverallWm2K * r.areaActiveM2 * r.effectiveDeltaTC - r.dutyW) < 0.01 * r.dutyW, shows: ({ result: r }) => `${(r.uOverallWm2K * r.areaActiveM2 * r.effectiveDeltaTC).toFixed(0)} vs ${r.dutyW.toFixed(0)} W` },
    ],
    stop_05_risk: [
      { says: 'Dirt is already part of the resistance', holds: ({ result: r }) => r.resistances.foulingPct > 0 && r.resistances.foulingPct < 20, shows: ({ result: r }) => `${r.resistances.foulingPct.toFixed(1)} %` },
    ],
    beat_01_dirt: [
      { says: 'Dirt is more than everything else put together', holds: ({ result: r }) => r.resistances.foulingPct > 50, shows: ({ result: r }) => `${r.resistances.foulingPct.toFixed(1)} %` },
      { says: 'Less heat moves', holds: ({ result: r, base: b }) => r.dutyW < b.dutyW, shows: ({ result: r }) => `${r.dutyMW.toFixed(3)} MW` },
    ],
    beat_02_outlets: [
      { says: 'Hot side leaves hotter and water leaves cooler', holds: ({ result: r, base: b }) => r.tHotOutC > b.tHotOutC && r.tColdOutC < b.tColdOutC, shows: ({ result: r }) => `${r.tHotOutC.toFixed(1)} / ${r.tColdOutC.toFixed(1)} °C` },
    ],
    beat_03_back: [
      { says: 'Only the dirt changed', holds: ({ result: r, base: b }) => JSON.stringify({ ...r.inputs, foulingFactor: 0 }) === JSON.stringify({ ...b.inputs, foulingFactor: 0 }), shows: ({ result: r }) => `fouling ${r.inputs.foulingFactor}` },
    ],
  },
  challenge: {
    prompt: 'Thick dirt coats the tubes. What happens in the heat exchanger?',
    detail: 'Call all three, then foul the tubes and watch.',
    runLabel: 'Lock in and foul the tubes',
    patch: PATCH,
    predictions: [
      { id: 'hot_hotter', prompt: 'The hot liquid leaves hotter', readout: 'hotOutC', happened: (b, a) => a.tHotOutC > b.tHotOutC },
      { id: 'water_hotter', prompt: 'The cooling water leaves hotter', readout: 'waterOutC', happened: (b, a) => a.tColdOutC > b.tColdOutC },
      { id: 'less_heat', prompt: 'Less heat moves', readout: 'dutyMW', happened: (b, a) => a.dutyMW < b.dutyMW },
    ],
    restoreLabel: 'Clean the tubes',
    restoredText: 'The tubes are clean and the outlet is back on target. The chapters in Learn go deeper on every part.',
  },
};
