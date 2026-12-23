/** "Start with Gibbs" for B-101. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { BURNER, FURNACE } from '@/lib/boiler/layout';
import { BASELINE_BOILER_INPUT, type BoilerInput, type BoilerResult } from '@/lib/boiler/schema';
import { B101, solveBoiler as solve } from '@/lib/boiler/solver';
import { BOILER_MACHINE_BLOCK } from '@/lib/machine/blocks/boilerBlock';

const READOUTS = {
  steam: { label: 'Steam', unit: 'kg_h', read: (r) => r.steamKgH },
  pressure: { label: 'Pressure', unit: 'bar', read: (r) => r.pressureBarG },
  boilsAt: { label: 'Water boils at', unit: 'degC', read: (r) => r.steamTempC },
  fireGas: { label: 'Furnace gas', unit: 'degC', read: (r) => r.furnaceExitC },
  metal: { label: 'Hottest steel', unit: 'degC', read: (r) => r.tubeMetalC },
  limit: { label: 'Steel limit', unit: 'degC', read: () => B101.metalLimitC },
  scaleDrop: { label: 'Lost in the scale', unit: 'degC', read: (r) => r.scaleDropC },
  stack: { label: 'Stack', unit: 'degC', read: (r) => r.stackTempC },
} satisfies Record<string, ReadoutDef<BoilerResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<BoilerInput, BoilerResult, K>;

const B = BASELINE_BOILER_INPUT;
/** Thinner than a coin (a US quarter is 1.75 mm). */
const COIN_MM = 1.75;
const PATCH: Partial<BoilerInput> = { scaleMm: 1.6 };
const say = (k: K, r: BoilerResult) => formatReadout<BoilerResult, K>(READOUTS, k, r).text;
const base = solve(B);

const STORY = 'boiler_overview';
const story: Script = {
  id: STORY,
  title: 'The boiler in two minutes',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job',
      title: 'Fire in a steel box',
      audioKey: `${STORY}/stop_01_job`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, explode: 0 },
      labels: [
        { at: 'steam_line', readout: 'steam' },
        { at: 'furnace_tubes', readout: 'fireGas' },
      ],
      inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `A factory without steam goes quiet. This boiler makes ${say('steam', result)} of it, day and night. To do that, it keeps a fire in a steel box, with gas at ${say('fireGas', result)}, an arm's length from the walls. Steel can't live at that heat. So why is this box still standing?`,
    },
    {
      id: 'stop_02_inside',
      title: 'A wall made of tubes',
      audioKey: `${STORY}/stop_02_inside`,
      cameraPreset: 'teardown',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, explode: 0.85 },
      viewMode: 'ghost',
      spotlights: [
        { phrase: 'The burner', part: 'burner', name: 'Burner' },
        { phrase: 'The lower drum', part: 'mud_drum', name: 'Lower drum' },
        { phrase: 'The upper drum', part: 'steam_drum', name: 'Upper drum' },
        { phrase: 'these tubes', part: 'furnace_tubes', name: 'Tube wall' },
      ],
      buildNarration: () =>
        'Pull it apart, and it is mostly plumbing. The burner makes the flame. The lower drum feeds water in. The upper drum lets steam out. And wrapped right round the fire, these tubes. They are not beside the wall. They are the wall.',
    },
    {
      id: 'stop_03_tubes',
      title: 'Saved by water',
      audioKey: `${STORY}/stop_03_tubes`,
      cameraPreset: 'furnace',
      targetPartId: 'furnace_tubes',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'furnace_tubes', readout: 'metal' },
        { at: 'generating_bank', readout: 'boilsAt' },
      ],
      buildNarration: ({ result }) =>
        `Every tube is full of boiling water, and that is the secret. Fire outside, water inside. At this pressure the water boils at ${say('boilsAt', result)}, and it won't get hotter. It carries the heat away as fast as it lands. So the steel facing that fire stays at just ${say('metal', result)}.`,
    },
    {
      id: 'stop_04_limit',
      title: 'What the panel leaves out',
      audioKey: `${STORY}/stop_04_limit`,
      cameraPreset: 'relief',
      targetPartId: 'pressure_gauge',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, explode: 0 },
      labels: [
        { at: 'pressure_gauge', readout: 'pressure' },
        { at: 'steam_line', readout: 'steam' },
      ],
      buildNarration: ({ result }) =>
        `Remember one number: ${say('limit', result)}. Run this steel hotter than that, and it starts to weaken. Now read the panel. Pressure, ${say('pressure', result)}. Steam, ${say('steam', result)}. All good. Did you spot what's missing? Nothing here tells you how hot the steel is.`,
    },
    {
      id: 'stop_05_risk',
      title: 'What the water leaves behind',
      audioKey: `${STORY}/stop_05_risk`,
      cameraPreset: 'furnace',
      targetPartId: 'furnace_tubes',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'furnace_tubes', readout: 'metal' },
        { at: 'furnace_tubes', readout: 'limit' },
      ],
      buildNarration: () =>
        "The fire isn't what kills it. The water is. Water carries minerals, and when it boils away, they stay. Slowly they bake into a crust of stone inside the tubes. We'll grow one thinner than a coin. Would anyone in the control room notice? You call it.",
    },
  ],
};

const FOLLOW = 'boiler_your_turn';
const followUp: Script = {
  id: FOLLOW,
  title: 'Your turn: a crust in the tubes',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_blanket',
      title: 'A blanket of stone',
      audioKey: `${FOLLOW}/beat_01_blanket`,
      cameraPreset: 'furnace',
      targetPartId: 'furnace_tubes',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'furnace_tubes', readout: 'metal' },
        { at: 'furnace_tubes', readout: 'scaleDrop' },
      ],
      inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `There's the crust. It's thin, but stone is a blanket. The water is as cool as ever, and the steel can no longer reach it. The heat has to push through, and that takes ${say('scaleDrop', result)}. The steel was at ${say('metal', base)}. Now it's at ${say('metal', result)}, past its limit.`,
    },
    {
      id: 'beat_02_panel',
      title: 'Every needle says fine',
      audioKey: `${FOLLOW}/beat_02_panel`,
      cameraPreset: 'relief',
      targetPartId: 'pressure_gauge',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, explode: 0 },
      labels: [
        { at: 'pressure_gauge', readout: 'pressure' },
        { at: 'steam_line', readout: 'steam' },
      ],
      buildNarration: ({ result }) =>
        `Now walk back to the panel. Pressure, ${say('pressure', result)}. It hasn't moved. Steam, ${say('steam', result)}. Not a drop missing. No trip. No alarm bell. The burner just burns a touch more gas and covers it up. The boiler is being ruined, and every needle says it's fine.`,
    },
    {
      id: 'beat_03_clue',
      title: 'The clue in the chimney',
      audioKey: `${FOLLOW}/beat_03_clue`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, heatPath: true, explode: 0 },
      labels: [
        { at: 'stack', readout: 'stack' },
        { at: 'furnace_tubes', readout: 'metal' },
      ],
      buildNarration: ({ result }) =>
        `But it did leave a clue, up the chimney. Heat the water never got has to go somewhere. The stack crept from ${say('stack', base)} to ${say('stack', result)}. Small. Easy to shrug off. Good operators don't. They treat the water, and they watch the stack. Now clean those tubes.`,
    },
  ],
};

const scaled = solve({ ...B, ...PATCH });

export const BOILER_OVERVIEW: LabOverview<BoilerInput, BoilerResult, K> = {
  slug: 'boiler',
  tag: 'B-101',
  name: 'boiler',
  invite: {
    heading: 'The fire is not what kills it.',
    blurb: 'Gibbs opens the boiler down to the one thing keeping it alive. Then you spoil it, and call who notices.',
  },
  baseline: B,
  solve,
  evaluateFailures: BOILER_MACHINE_BLOCK.evaluateFailures,
  readouts: READOUTS,
  story,
  followUp,
  claims: {
    stop_01_job: [
      { says: "Steel can't live at the furnace gas temperature", holds: ({ result: r }) => r.furnaceExitC > 2 * B101.metalLimitC, shows: ({ result: r }) => `${r.furnaceExitC.toFixed(0)} vs ${B101.metalLimitC} °C` },
      { says: "The flame is an arm's length from the walls", holds: () => FURNACE.z1 - BURNER[2] < 0.8, shows: () => `${(FURNACE.z1 - BURNER[2]).toFixed(2)} m` },
    ],
    stop_02_inside: [
      { says: 'The burner makes the steam: more fire, more of it', holds: () => solve({ ...B, burnerMode: 'manual', manualFiringPct: 70 }).steamKgH < solve({ ...B, burnerMode: 'manual', manualFiringPct: 80 }).steamKgH, shows: () => 'manual fire 70 % against 80 %' },
    ],
    stop_03_tubes: [
      { says: 'The steel stays close to the boiling water', holds: ({ result: r }) => r.tubeMetalC - r.steamTempC < 40 && r.furnaceExitC - r.tubeMetalC > 800, shows: ({ result: r }) => `steel ${r.tubeMetalC.toFixed(0)}, water ${r.steamTempC.toFixed(0)}, gas ${r.furnaceExitC.toFixed(0)} °C` },
      { says: 'The boiling point is set by pressure, not by the fire', holds: ({ base: b }) => Math.abs(solve({ ...B, steamDemandKgH: 6000 }).steamTempC - b.steamTempC) < 0.01, shows: () => `${solve({ ...B, steamDemandKgH: 6000 }).steamTempC.toFixed(1)} °C at a smaller fire` },
    ],
    stop_04_limit: [
      { says: 'All good now', holds: ({ result: r }) => r.warnings.length === 0 && r.tubeMetalC < B101.metalLimitC - 150, shows: ({ result: r }) => `${r.tubeMetalC.toFixed(0)} °C, ${r.warnings.length} warnings` },
      { says: 'Pressure and steam say nothing about the steel', holds: ({ base: b }) => Math.abs(scaled.pressureBarG - b.pressureBarG) < 0.001 && scaled.tubeMetalC > b.tubeMetalC + 100, shows: () => `scaled: ${scaled.pressureBarG.toFixed(2)} bar, steel ${scaled.tubeMetalC.toFixed(0)} °C` },
    ],
    stop_05_risk: [
      { says: 'Minerals stay behind when the water boils away', holds: ({ result: r }) => r.drumTdsPpm > 10 * r.inputs.feedTdsPpm, shows: ({ result: r }) => `${r.inputs.feedTdsPpm} ppm in, ${r.drumTdsPpm.toFixed(0)} ppm in the drum` },
      { says: 'The crust is thinner than a coin', holds: () => PATCH.scaleMm! < COIN_MM, shows: () => `${PATCH.scaleMm} vs ${COIN_MM} mm` },
    ],
    beat_01_blanket: [
      { says: 'The water is as cool as ever', holds: ({ result: r, base: b }) => Math.abs(r.steamTempC - b.steamTempC) < 0.01, shows: ({ result: r }) => `${r.steamTempC.toFixed(1)} °C` },
      { says: 'The steel is past its limit', holds: ({ result: r }) => r.tubeMetalC > B101.metalLimitC, shows: ({ result: r }) => `${r.tubeMetalC.toFixed(0)} vs ${B101.metalLimitC} °C` },
    ],
    beat_02_panel: [
      { says: 'Pressure and steam have not moved, and nothing tripped', holds: ({ result: r, base: b }) => Math.abs(r.pressureBarG - b.pressureBarG) < 0.001 && Math.abs(r.steamKgH - b.steamKgH) < 1 && r.trip === null, shows: ({ result: r }) => `${r.pressureBarG.toFixed(2)} bar, ${r.steamKgH.toFixed(0)} kg/h, trip ${r.trip}` },
      { says: 'The burner burns a touch more gas', holds: ({ result: r, base: b }) => r.fuelKgH > b.fuelKgH && r.fuelKgH < 1.03 * b.fuelKgH, shows: ({ result: r, base: b }) => `${b.fuelKgH.toFixed(0)} to ${r.fuelKgH.toFixed(0)} kg/h` },
      { says: 'The boiler is being ruined', holds: ({ result: r }) => BOILER_MACHINE_BLOCK.evaluateFailures(r).severity === 'damage', shows: ({ result: r }) => BOILER_MACHINE_BLOCK.evaluateFailures(r).summary },
    ],
    beat_03_clue: [
      { says: 'The stack crept up, by a little', holds: ({ result: r, base: b }) => r.stackTempC > b.stackTempC + 5 && r.stackTempC < b.stackTempC + 40, shows: ({ result: r, base: b }) => `${b.stackTempC.toFixed(0)} to ${r.stackTempC.toFixed(0)} °C` },
    ],
  },
  challenge: {
    prompt: 'A thin crust of scale grows inside the furnace tubes. What changes?',
    detail: 'Call all three, then grow the scale and watch.',
    runLabel: 'Lock in and grow the scale',
    patch: PATCH,
    predictions: [
      { id: 'pressure_drops', prompt: 'Steam pressure drops', readout: 'pressure', happened: (b, a) => a.pressureBarG < b.pressureBarG - 0.05 },
      { id: 'steel_hotter', prompt: 'The tube steel passes its limit', readout: 'metal', happened: (_, a) => a.tubeMetalC > B101.metalLimitC },
      { id: 'steam_falls', prompt: 'The plant gets less steam', readout: 'steam', happened: (b, a) => a.steamKgH < b.steamKgH - 10 },
    ],
    restoreLabel: 'Clean the tubes',
    restoredText: 'The scale is gone and the steel is cool again. Now try running it dry in the Workbench, and see why the low-water trip matters.',
  },
};
