/** "Start with Gibbs" for V-102. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { BASELINE_FLASH_INPUT, type FlashInput, type FlashResult } from '@/lib/flash/schema';
import { solveFlash as solve } from '@/lib/flash/solver';
import { FLASH_MACHINE_BLOCK } from '@/lib/machine/blocks/flashBlock';

const READOUTS = {
  feedC: { label: 'Feed', unit: 'degC', read: (r) => r.inputs.feedTempC },
  drumC: { label: 'Drum', unit: 'degC', read: (r) => r.core.tempC },
  pressureBar: { label: 'Drum pressure', unit: 'bar', read: (r) => r.actualPressureBar },
  vapour: { label: 'Leaves as vapour', unit: 'pct', read: (r) => r.vapourMolPct },
  poToVapour: { label: 'Propylene oxide removed', unit: 'pct', read: (r) => r.poRecoveryPct },
  poToColumn: { label: 'Propylene oxide to column', unit: 'kg_h', read: (r) => r.poToColumnKgH },
  vapourSpeed: { label: 'Vapour speed', unit: 'm_s', read: (r) => r.vapourVelocityMs },
  meshCatch: { label: 'Mesh catches', unit: 'fraction_pct', read: (r) => r.demisterEfficiency },
} satisfies Record<string, ReadoutDef<FlashResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<FlashInput, FlashResult, K>;

const B = BASELINE_FLASH_INPUT;
/** Deeper vacuum is safe on V-102 (and the slider stops at 0.10 bar), so the fault is losing it. */
const PATCH: Partial<FlashInput> = { vacuumOn: false };
const say = (k: K, r: FlashResult) => formatReadout<FlashResult, K>(READOUTS, k, r).text;
const base = solve(B);

const STORY = 'flash_overview';
const story: Script = {
  id: STORY,
  title: 'The flash drum in two minutes',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job',
      title: 'Boiling without a flame',
      audioKey: `${STORY}/stop_01_job`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'shell', readout: 'pressureBar' },
        { at: 'mesh_pad', readout: 'vapour' },
      ],
      inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `Liquid comes in at ${say('feedC', result)}. That is far too cool to boil. And yet, the moment it enters this drum, it does. No flame. No heater. So what is the trick? The drum is almost empty of air. The pressure in here is just ${say('pressureBar', result)}.`,
    },
    {
      id: 'stop_02_inside',
      title: 'Almost nothing inside',
      audioKey: `${STORY}/stop_02_inside`,
      cameraPreset: 'teardown',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, explode: 0.85 },
      viewMode: 'ghost',
      spotlights: [
        { phrase: 'A vane', part: 'inlet_device', name: 'Inlet vane' },
        { phrase: 'A pool', part: 'vortex_breaker', name: 'Pool' },
        { phrase: 'a pad of wire mesh', part: 'mesh_pad', name: 'Wire mesh' },
      ],
      buildNarration: () =>
        "Open it up, and there's hardly anything in it. A vane at the inlet calms the rush of liquid. A pool gathers at the bottom. And up near the top sits a pad of wire mesh. It looks like nothing. Watch what it does.",
    },
    {
      id: 'stop_03_mesh',
      title: 'Catching the mist',
      audioKey: `${STORY}/stop_03_mesh`,
      cameraPreset: 'mesh',
      targetPartId: 'mesh_pad',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'mesh_pad', readout: 'meshCatch' },
        { at: 'shell', readout: 'vapourSpeed' },
      ],
      buildNarration: ({ result }) =>
        `Vapour rises at ${say('vapourSpeed', result)}, and it carries a fine mist of liquid with it. Let that mist escape, and you're throwing product away. So it has to squeeze through this mesh first. The mesh catches ${say('meshCatch', result)} of it.`,
    },
    {
      id: 'stop_04_split',
      title: 'Who is cooling it?',
      audioKey: `${STORY}/stop_04_split`,
      cameraPreset: 'vacuum',
      targetPartId: 'pv105',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'pv105', readout: 'pressureBar' },
        { at: 'shell', readout: 'drumC' },
        { at: 'mesh_pad', readout: 'poToVapour' },
      ],
      buildNarration: ({ result }) =>
        `Now the strange part. The liquid came in at ${say('feedC', result)}. The drum sits at ${say('drumC', result)}. Nobody is cooling it. Boiling takes the heat out of the liquid itself. And ${say('poToVapour', result)} of the leftover propylene oxide leaves with the vapour. One quick, cheap split.`,
    },
    {
      id: 'stop_05_risk',
      title: 'The invisible part',
      audioKey: `${STORY}/stop_05_risk`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'shell', readout: 'pressureBar' },
        { at: 'lv105', readout: 'poToColumn' },
      ],
      buildNarration: ({ result }) =>
        `One thing holds all of this together, and you can't see it. The vacuum. Right now, ${say('poToColumn', result)} of propylene oxide goes on to the column. Then the vacuum trips. The feed keeps coming. The drum keeps draining. So what changes? You call it.`,
    },
  ],
};

const FOLLOW = 'flash_your_turn';
const followUp: Script = {
  id: FOLLOW,
  title: 'Your turn: vacuum lost',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_vacuum',
      title: 'The boiling just stops',
      audioKey: `${FOLLOW}/beat_01_vacuum`,
      cameraPreset: 'vacuum',
      targetPartId: 'pv105',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'pv105', readout: 'pressureBar' },
        { at: 'mesh_pad', readout: 'vapour' },
      ],
      inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `The vacuum is gone. Pressure creeps up, from ${say('pressureBar', base)} to ${say('pressureBar', result)}. It doesn't sound like much. But watch the boiling. A moment ago, ${say('vapour', base)} was leaving as vapour. Now? Nothing. It just stopped.`,
    },
    {
      id: 'beat_02_liquid',
      title: "Somebody else's problem",
      audioKey: `${FOLLOW}/beat_02_liquid`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'shell', readout: 'drumC' },
        { at: 'lv105', readout: 'poToColumn' },
      ],
      buildNarration: ({ result }) =>
        `With nothing boiling, nothing cools the drum. ${say('drumC', base)} becomes ${say('drumC', result)}. And the propylene oxide that used to escape? It can only go down. The column was getting ${say('poToColumn', base)}. Now it gets ${say('poToColumn', result)}. Somebody else's problem just got bigger.`,
    },
    {
      id: 'beat_03_back',
      title: 'The quiet culprit',
      audioKey: `${FOLLOW}/beat_03_back`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [{ at: 'shell', readout: 'pressureBar' }],
      buildNarration: () =>
        "That's the sneaky part. The feed is the same. The drum still drains. It simply stopped doing its job, and the trouble shows up next door. In a plant, the machine that complains isn't always the one at fault. Bring the vacuum back.",
    },
  ],
};

export const FLASH_OVERVIEW: LabOverview<FlashInput, FlashResult, K> = {
  slug: 'flash-drum',
  tag: 'V-102',
  name: 'flash drum',
  invite: {
    heading: 'It boils with no flame. How?',
    blurb: 'Gibbs opens a drum with almost nothing in it. Then the invisible part fails, and you call what changes.',
  },
  baseline: B,
  solve,
  evaluateFailures: FLASH_MACHINE_BLOCK.evaluateFailures,
  readouts: READOUTS,
  story,
  followUp,
  claims: {
    stop_01_job: [
      { says: 'The feed is far too cool to boil at normal pressure', holds: ({ result: r }) => r.feedBubblePressureBar < 0.5, shows: ({ result: r }) => `it only boils below ${r.feedBubblePressureBar.toFixed(2)} bar` },
      { says: 'Some of the feed boils at drum pressure', holds: ({ result: r }) => r.core.regime === 'two_phase' && r.actualPressureBar < 0.5, shows: ({ result: r }) => `${r.core.regime} at ${r.actualPressureBar.toFixed(2)} bar` },
    ],
    stop_02_inside: [
      { says: 'The mesh stops droplets leaving', holds: ({ base: b }) => solve({ ...B, demister: 'none' }).carryOverKgH > b.carryOverKgH, shows: ({ base: b }) => `${solve({ ...B, demister: 'none' }).carryOverKgH.toFixed(3)} vs ${b.carryOverKgH.toFixed(3)} kg/h` },
      { says: 'The pool keeps the pump supplied', holds: ({ result: r }) => r.npshMarginRatio > 1 && r.levelM > 0, shows: ({ result: r }) => `NPSH ratio ${r.npshMarginRatio.toFixed(2)}` },
    ],
    stop_03_mesh: [
      { says: 'The vapour is slow enough for droplets to settle', holds: ({ result: r }) => r.loadFrac < 0.5, shows: ({ result: r }) => `load ${r.loadFrac.toFixed(2)}` },
      { says: 'A narrower drum means faster vapour and more liquid carried up', holds: ({ base: b }) => { const n = solve({ ...B, drumDiameterM: 0.8 }); return n.vapourVelocityMs > b.vapourVelocityMs && n.entrainedKgH > b.entrainedKgH; }, shows: () => { const n = solve({ ...B, drumDiameterM: 0.8 }); return `${n.vapourVelocityMs.toFixed(2)} m/s, ${n.entrainedKgH.toFixed(2)} kg/h`; } },
    ],
    stop_04_split: [
      { says: 'A deeper vacuum removes more', holds: ({ base: b }) => solve({ ...B, drumPressureBar: 0.11 }).poRecoveryPct > b.poRecoveryPct, shows: ({ base: b }) => `${solve({ ...B, drumPressureBar: 0.11 }).poRecoveryPct.toFixed(1)} vs ${b.poRecoveryPct.toFixed(1)} %` },
      { says: 'Boiling cools the liquid', holds: ({ result: r }) => r.core.tempC < r.inputs.feedTempC - 5, shows: ({ result: r }) => `${r.inputs.feedTempC} to ${r.core.tempC.toFixed(1)} °C` },
    ],
    stop_05_risk: [
      { says: 'What does not boil off goes to the column', holds: ({ result: r }) => r.poToColumnKgH > 0, shows: ({ result: r }) => `${r.poToColumnKgH.toFixed(0)} kg/h` },
    ],
    beat_01_vacuum: [
      { says: 'The liquid no longer boils', holds: ({ result: r }) => r.core.regime === 'subcooled' && r.vapourMolPct === 0, shows: ({ result: r }) => `${r.core.regime}, ${r.vapourMolPct} %` },
    ],
    beat_02_liquid: [
      { says: 'The drum warms to the feed temperature', holds: ({ result: r }) => Math.abs(r.core.tempC - r.inputs.feedTempC) < 0.5, shows: ({ result: r }) => `${r.core.tempC.toFixed(1)} °C` },
      { says: 'All the leftover propylene oxide stays in the liquid', holds: ({ result: r }) => r.poRecoveryPct === 0, shows: ({ result: r }) => `${r.poRecoveryPct} % removed` },
    ],
    beat_03_back: [
      { says: 'Same feed, and the drum still drains', holds: ({ result: r, base: b }) => r.inputs.feedFlowKgH === b.inputs.feedFlowKgH && r.liquidM3h > 0 && r.levelPct === b.levelPct, shows: ({ result: r }) => `${r.liquidM3h.toFixed(1)} m³/h, level ${r.levelPct} %` },
    ],
  },
  challenge: {
    prompt: 'The vacuum system trips. What happens in the flash drum?',
    detail: 'Call all three, then trip it and watch.',
    runLabel: 'Lock in and trip the vacuum',
    patch: PATCH,
    predictions: [
      { id: 'no_vapour', prompt: 'The liquid stops boiling', readout: 'vapour', happened: (_, a) => a.vapourMolPct === 0 },
      { id: 'colder', prompt: 'The drum gets colder', readout: 'drumC', happened: (b, a) => a.core.tempC < b.core.tempC },
      { id: 'more_po', prompt: 'More propylene oxide goes on to the column', readout: 'poToColumn', happened: (b, a) => a.poToColumnKgH > b.poToColumnKgH },
    ],
    restoreLabel: 'Bring the vacuum back',
    restoredText: 'The drum is under vacuum and splitting again. The chapters in Guide go deeper on every part.',
  },
};
