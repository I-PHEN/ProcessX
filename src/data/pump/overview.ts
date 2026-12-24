/** "Start with Gibbs" for P-100. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { PUMP_MACHINE_BLOCK } from '@/lib/machine/blocks/pumpBlock';
import { BASELINE_PUMP_INPUT, type PumpInput, type PumpResult } from '@/lib/pump/schema';
import { solvePump as solve } from '@/lib/pump/solver';

const READOUTS = {
  flow: { label: 'Flow', unit: 'm3_h', read: (r) => r.flowM3h },
  head: { label: 'Head', unit: 'm', read: (r) => r.headM },
  suctionBar: { label: 'Suction gauge', unit: 'bar', read: (r) => r.suctionPressureBarG },
  dischargeBar: { label: 'Discharge gauge', unit: 'bar', read: (r) => r.dischargePressureBarG },
  inletHas: { label: 'Inlet head it has', unit: 'm', read: (r) => r.npshaM },
  inletNeeds: { label: 'Inlet head it needs', unit: 'm', read: (r) => r.npshrM },
  vibration: { label: 'Vibration', unit: 'mm_s', read: (r) => r.vibrationMmS },
} satisfies Record<string, ReadoutDef<PumpResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<PumpInput, PumpResult, K>;

const B = BASELINE_PUMP_INPUT;
/** A low tank alone does not cavitate P-100; hot liquid and a low tank together do. */
const PATCH: Partial<PumpInput> = { liquidTempC: 90, tankLevelM: -2 };
const say = (k: K, r: PumpResult) => formatReadout<PumpResult, K>(READOUTS, k, r).text;
const base = solve(B);

const STORY = 'pump_overview';
const story: Script = {
  id: STORY,
  title: 'The pump in two minutes',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job',
      title: 'Somebody has to push',
      audioKey: `${STORY}/stop_01_job`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'pi101', readout: 'suctionBar' },
        { at: 'pi102', readout: 'dischargeBar' },
      ],
      inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `The reactor sits higher than this tank, and it's under pressure. The liquid won't get there by itself. Somebody has to push. Before the pump, the gauge reads ${say('suctionBar', result)}. After it, ${say('dischargeBar', result)}. What on earth happens in between?`,
    },
    {
      id: 'stop_02_inside',
      title: 'The star of the show',
      audioKey: `${STORY}/stop_02_inside`,
      cameraPreset: 'teardown',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, explode: 0.85 },
      viewMode: 'ghost',
      spotlights: [
        { phrase: 'The motor', part: 'motor', name: 'Motor' },
        { phrase: 'The seal', part: 'mech_seal', name: 'Seal' },
        { phrase: 'The casing', part: 'casing', name: 'Casing' },
        { phrase: 'The star', part: 'impeller', name: 'Impeller' },
      ],
      buildNarration: () =>
        'Strip it down, and most of it is a supporting act. The motor turns the shaft. The seal stops the leaks. The casing catches the liquid. The star is one spinning wheel in the middle: the impeller.',
    },
    {
      id: 'stop_03_impeller',
      title: 'Speed into pressure',
      audioKey: `${STORY}/stop_03_impeller`,
      cameraPreset: 'impeller',
      targetPartId: 'impeller',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [{ at: 'impeller', readout: 'head' }],
      buildNarration: ({ result }) =>
        `Liquid slips in at the centre, and the vanes throw it outward. Fast. Then the casing slows it down, and all that speed turns into pressure. Enough to hold up a column of this liquid ${say('head', result)} tall.`,
    },
    {
      id: 'stop_04_flow',
      title: 'Who is really in charge?',
      audioKey: `${STORY}/stop_04_flow`,
      cameraPreset: 'discharge',
      targetPartId: 'fv100',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'fv100', readout: 'flow' },
        { at: 'pi102', readout: 'head' },
      ],
      buildNarration: ({ result }) =>
        `You'd think the pump decides how much flows. It doesn't. The pipe pushes back. This valve pushes back. The flow settles where both sides agree: ${say('flow', result)}. Open the valve and more gets through, but with less push behind it.`,
    },
    {
      id: 'stop_05_risk',
      title: 'The weak spot',
      audioKey: `${STORY}/stop_05_risk`,
      cameraPreset: 'suction',
      targetPartId: 'suction_line',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'suction_line', readout: 'inletHas' },
        { at: 'suction_line', readout: 'inletNeeds' },
      ],
      buildNarration: ({ result }) =>
        `Now its weak spot, and it isn't where you'd look. It's here, on the way in. Starve the inlet, and liquid boils inside the pump. It needs ${say('inletNeeds', result)} of head here. It has ${say('inletHas', result)}. Safe. So drain the tank low, and heat the liquid. You call it.`,
    },
  ],
};

const FOLLOW = 'pump_your_turn';
const followUp: Script = {
  id: FOLLOW,
  title: 'Your turn: a starved inlet',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_suction',
      title: 'Running on empty',
      audioKey: `${FOLLOW}/beat_01_suction`,
      cameraPreset: 'suction',
      targetPartId: 'suction_line',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'suction_line', readout: 'inletHas' },
        { at: 'suction_line', readout: 'inletNeeds' },
      ],
      inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `The tank is low. The liquid is hot, and hot liquid is itching to boil. This inlet had ${say('inletHas', base)} of head. Now it has ${say('inletHas', result)}. The pump needs ${say('inletNeeds', result)}. It isn't enough, and the impeller is still spinning.`,
    },
    {
      id: 'beat_02_collapse',
      title: 'Throwing nothing',
      audioKey: `${FOLLOW}/beat_02_collapse`,
      cameraPreset: 'impeller',
      targetPartId: 'impeller',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'impeller', readout: 'head' },
        { at: 'casing', readout: 'vibration' },
      ],
      buildNarration: ({ result }) =>
        `Inside, the liquid flashes into vapour, and the impeller is suddenly spinning in almost nothing. You can't throw what isn't there. Head collapses from ${say('head', base)} to ${say('head', result)}. The whole pump shakes. And the flow? Gone.`,
    },
    {
      id: 'beat_03_back',
      title: 'Look behind it',
      audioKey: `${FOLLOW}/beat_03_back`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'pi102', readout: 'dischargeBar' },
        { at: 'fv100', readout: 'flow' },
      ],
      buildNarration: () =>
        'Here is the twist. A low tank alone? This pump survives. Hot liquid alone? It survives that too. It took both. And the motor is still turning, as if nothing happened. So when the flow dies, look behind the pump first. Now put it back.',
    },
  ],
};

export const PUMP_OVERVIEW: LabOverview<PumpInput, PumpResult, K> = {
  slug: 'pump',
  tag: 'P-100',
  name: 'pump',
  invite: {
    heading: "The weak spot isn't where you'd look.",
    blurb: 'Gibbs strips the pump down to the one part that matters. Then you starve it, and call what gives.',
  },
  baseline: B,
  solve,
  evaluateFailures: PUMP_MACHINE_BLOCK.evaluateFailures,
  readouts: READOUTS,
  story,
  followUp,
  claims: {
    stop_01_job: [
      { says: 'The reactor is higher up and under pressure', holds: ({ result: r }) => r.inputs.staticLiftM > r.inputs.tankLevelM && r.inputs.destPressureBarG > 0, shows: ({ result: r }) => `lift ${r.inputs.staticLiftM} m, ${r.inputs.destPressureBarG} bar gauge` },
      { says: 'Pressure is higher after the pump', holds: ({ result: r }) => r.dischargePressureBarG > r.suctionPressureBarG + 1, shows: ({ result: r }) => `${r.suctionPressureBarG.toFixed(2)} to ${r.dischargePressureBarG.toFixed(2)} bar` },
    ],
    stop_02_inside: [
      { says: 'Spinning the impeller is what makes the head', holds: ({ base: b }) => solve({ ...B, speedRpm: 2360 }).headM < b.headM, shows: ({ base: b }) => `${solve({ ...B, speedRpm: 2360 }).headM.toFixed(1)} m at 2360 rpm vs ${b.headM.toFixed(1)} m` },
    ],
    stop_03_impeller: [
      { says: 'Head is the pressure rise written as a height (within 3 %)', holds: ({ result: r }) => Math.abs(((r.dischargePressureBarG - r.suctionPressureBarG) * 1e5) / (r.rhoKgM3 * 9.81) / r.headM - 1) < 0.03, shows: ({ result: r }) => `${(((r.dischargePressureBarG - r.suctionPressureBarG) * 1e5) / (r.rhoKgM3 * 9.81)).toFixed(1)} vs ${r.headM.toFixed(1)} m` },
    ],
    stop_04_flow: [
      { says: 'Opening the valve gives more flow at less head', holds: ({ base: b }) => { const o = solve({ ...B, valveOpeningPct: 80 }); return o.flowM3h > b.flowM3h && o.headM < b.headM; }, shows: () => { const o = solve({ ...B, valveOpeningPct: 80 }); return `${o.flowM3h.toFixed(1)} m³/h at ${o.headM.toFixed(1)} m`; } },
    ],
    stop_05_risk: [
      { says: 'It is safe now', holds: ({ result: r }) => r.cavitation === 'none' && r.npshaM > 2 * r.npshrM, shows: ({ result: r }) => `${r.npshaM.toFixed(2)} vs ${r.npshrM.toFixed(2)} m` },
    ],
    beat_01_suction: [
      { says: 'The inlet has less than it needs', holds: ({ result: r }) => r.npshaM < r.npshrM, shows: ({ result: r }) => `${r.npshaM.toFixed(2)} vs ${r.npshrM.toFixed(2)} m` },
    ],
    beat_02_collapse: [
      { says: 'The pump shakes', holds: ({ result: r, base: b }) => r.vibrationMmS > 2 * b.vibrationMmS, shows: ({ result: r, base: b }) => `${r.vibrationMmS.toFixed(1)} vs ${b.vibrationMmS.toFixed(1)} mm/s` },
      { says: 'Cavitation breaks the pump down and the flow stops', holds: ({ result: r }) => r.cavitation === 'breakdown' && r.flowM3h === 0, shows: ({ result: r }) => `${r.cavitation}, ${r.flowM3h.toFixed(2)} m³/h` },
    ],
    beat_03_back: [
      { says: 'The motor still turns at the same speed', holds: ({ result: r, base: b }) => r.inputs.speedRpm === b.inputs.speedRpm, shows: ({ result: r }) => `${r.inputs.speedRpm} rpm` },
      { says: 'Either fault alone is survivable', holds: () => solve({ ...B, tankLevelM: PATCH.tankLevelM! }).cavitation === 'none' && solve({ ...B, liquidTempC: PATCH.liquidTempC! }).cavitation === 'none', shows: () => `low tank ${solve({ ...B, tankLevelM: PATCH.tankLevelM! }).cavitation}, hot ${solve({ ...B, liquidTempC: PATCH.liquidTempC! }).cavitation}` },
    ],
  },
  challenge: {
    prompt: 'The tank runs low and the liquid gets hot. What happens to the pump?',
    detail: 'Call all three, then starve the inlet and watch.',
    runLabel: 'Lock in and starve the inlet',
    patch: PATCH,
    predictions: [
      { id: 'flow_stops', prompt: 'The flow stops', readout: 'flow', happened: (_, a) => a.flowM3h < 0.1 },
      { id: 'discharge_up', prompt: 'Pressure after the pump rises', readout: 'dischargeBar', happened: (b, a) => a.dischargePressureBarG > b.dischargePressureBarG },
      { id: 'vibrates', prompt: 'The pump vibrates more', readout: 'vibration', happened: (b, a) => a.vibrationMmS > b.vibrationMmS },
    ],
    restoreLabel: 'Refill and cool the feed',
    restoredText: 'The inlet has its margin back and the flow has returned. The chapters in Learn go deeper on every part.',
  },
};
