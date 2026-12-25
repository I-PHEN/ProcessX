/** "Start with Gibbs" for the generator. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { BASELINE_GENERATOR_INPUT as B, type GeneratorInput, type GeneratorResult } from '@/lib/generator/schema';
import { solveGenerator as solve } from '@/lib/generator/solver';
import { GENERATOR_MACHINE_BLOCK } from '@/lib/machine/blocks/generatorBlock';

const READOUTS = {
  power: { label: 'It sends', unit: 'MW', read: (r) => r.powerMW },
  push: { label: 'The turbine pushes', unit: 'MW', read: (r) => r.inputs.shaftMW },
  kept: { label: 'Push turned into electricity', unit: 'pct', read: (r) => r.efficiencyPct },
  speed: { label: 'Magnet', unit: 'rpm', read: (r) => r.rpm },
  lean: { label: 'It leans', unit: 'deg', read: (r) => r.leanDeg },
  grip: { label: 'The most it can hold', unit: 'MW', read: (r) => r.gripMW },
  current: { label: 'Current in the coils', unit: 'kA', read: (r) => r.currentKA },
  rush: { label: 'The rush', unit: 'kA', read: (r) => r.slipKA },
  field: { label: 'Field', unit: 'pct', read: (r) => r.inputs.fieldPct },
  magnetC: { label: 'Magnet coil', unit: 'degC', read: (r) => r.magnetC },
} satisfies Record<string, ReadoutDef<GeneratorResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<GeneratorInput, GeneratorResult, K>;
const PATCH: Partial<GeneratorInput> = { fieldPct: 50 };
const say = (k: K, r: GeneratorResult) => formatReadout<GeneratorResult, K>(READOUTS, k, r).text;
const base = solve(B);
const LOOK = { shellMode: 'cutaway', colorMode: 'realistic', overlays: { flowPath: true, explode: 0 } } as const;

const STORY = 'generator_overview';
const story: Script = {
  id: STORY, title: 'The generator in two minutes', source: 'guide',
  beats: [
    {
      id: 'stop_01_job', title: 'Nothing burns in here', audioKey: `${STORY}/stop_01_job`, cameraPreset: 'overview', ...LOOK,
      labels: [{ at: 'casing', readout: 'power' }], inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `Nothing burns in here. There's no battery, no fuel, not one drop of anything. Somebody turns the shaft on the left, and ${say('power', result)} walks out on the right. It hardly wastes a thing: ${say('kept', result)} of the push comes out as electricity. And what joins the two sides is something you can't see. It can snap.`,
    },
    {
      id: 'stop_02_inside', title: 'Open it up', audioKey: `${STORY}/stop_02_inside`, cameraPreset: 'teardown', shellMode: 'cutaway', colorMode: 'realistic', overlays: { flowPath: false, explode: 0.9 }, viewMode: 'ghost',
      spotlights: [
        { phrase: 'The magnet', part: 'magnet', name: 'Magnet' }, { phrase: 'the copper coils', part: 'coils', name: 'Copper coils' },
        { phrase: 'The iron core', part: 'iron', name: 'Iron core' }, { phrase: 'the field supply', part: 'field_supply', name: 'Field supply' },
      ],
      buildNarration: () =>
        "Open it up. The magnet is the part that spins. All round it sit the copper coils, and they never move at all. The iron core holds them, and leads the magnetism through. And out on the end, the field supply. That small box decides how strong the magnet is. Keep an eye on it.",
    },
    {
      id: 'stop_03_push', title: 'It pushes back', audioKey: `${STORY}/stop_03_push`, cameraPreset: 'magnet', targetPartId: 'magnet', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'magnet', readout: 'speed' }, { at: 'magnet_coil', readout: 'current' }],
      buildNarration: ({ result }) =>
        `${say('speed', result)}, this magnet sweeps past the copper, and every sweep shoves the electricity along the wire. But the electricity shoves back. It grabs the magnet and tries to stop it. Every kettle that goes on out there makes this shaft a little heavier to turn. Nobody gets it for free.`,
    },
    {
      id: 'stop_04_band', title: 'A band you can’t see', audioKey: `${STORY}/stop_04_band`, cameraPreset: 'lean', targetPartId: 'lean_gauge', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'lean_gauge', readout: 'lean' }],
      buildNarration: ({ result }) =>
        `So here's the invisible part. The grid holds on to that magnet like a rubber band. It can't fall behind, and it can't run ahead. It can only lean. Right now it leans ${say('lean', result)}. Push harder, and it leans further. At ninety, the band has nothing left to give.`,
    },
    {
      id: 'stop_05_risk', title: 'Who sets the band?', audioKey: `${STORY}/stop_05_risk`, cameraPreset: 'field', targetPartId: 'field_supply', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'field_supply', readout: 'field' }, { at: 'field_supply', readout: 'grip' }],
      buildNarration: ({ result }) =>
        `How strong is the band? This box decides. Right now the magnet could hold ${say('grip', result)}, far more than it needs. That much magnetism makes heat, and tonight somebody wants to save some. The turbine keeps pushing just as hard, and they turn the field down to half. You call it.`,
    },
  ],
};

const FOLLOW = 'generator_your_turn';
const followUp: Script = {
  id: FOLLOW, title: 'Your turn: turn the magnet down', source: 'guide',
  beats: [
    {
      id: 'beat_01_snap', title: 'It let go', audioKey: `${FOLLOW}/beat_01_snap`, cameraPreset: 'magnet', targetPartId: 'magnet', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'magnet', readout: 'grip' }, { at: 'magnet_coil', readout: 'push' }], inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `It snapped. The magnet could only hold ${say('grip', result)} now, and the turbine was giving it ${say('push', result)}. So it tore loose and ran ahead. And then the grid caught it again, the wrong way round, north where south should be. For a moment, two giants pulled in opposite directions.`,
    },
    {
      id: 'beat_02_kick', title: 'The copper kicked', audioKey: `${FOLLOW}/beat_02_kick`, cameraPreset: 'coils', targetPartId: 'coils', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'coils', readout: 'rush' }],
      buildNarration: ({ result }) =>
        `${say('rush', result)} through these bars. On a good day they carry ${say('current', base)}. Copper with that much current in it jumps, like a hose when you open the tap too fast. The bolts on the shaft felt it as well. It was over before anyone could shout. It didn't need any longer.`,
    },
    {
      id: 'beat_03_grip', title: 'Not a cost. A grip.', audioKey: `${FOLLOW}/beat_03_grip`, cameraPreset: 'field', targetPartId: 'field_supply', viewMode: 'ghost', ...LOOK,
      labels: [{ at: 'field_supply', readout: 'field' }],
      buildNarration: () =>
        "And all that to keep one coil a little cooler. That's the trap with this box. What it does looks like waste, because you can feel the heat and you can't see the band. But the field was never a cost. It's the grip. Turn it back up, and next time somebody wants to save it, show them this.",
    },
  ],
};

export const GENERATOR_OVERVIEW: LabOverview<GeneratorInput, GeneratorResult, K> = {
  slug: 'generator', tag: 'G-101', name: 'generator',
  invite: { heading: 'A whole city hangs on something you cannot see.', blurb: 'Gibbs opens a machine where a magnet and a grid hold on to each other. Then you loosen the grip, and call what happens.' },
  baseline: B, solve, evaluateFailures: GENERATOR_MACHINE_BLOCK.evaluateFailures, readouts: READOUTS, story, followUp,
  claims: {
    stop_01_job: [{ says: 'It hardly wastes anything', holds: ({ result: r }) => r.efficiencyPct > 97.5, shows: ({ result: r }) => r.efficiencyPct.toFixed(2) }, { says: 'It can snap', holds: () => solve({ ...B, ...PATCH }).trip === 'slip', shows: () => String(solve({ ...B, ...PATCH }).trip) }],
    stop_02_inside: [{ says: 'The field supply decides how strong the magnet is', holds: ({ result: r }) => solve({ ...B, fieldPct: 80 }).gripMW < r.gripMW * 0.9, shows: () => solve({ ...B, fieldPct: 80 }).gripMW.toFixed(0) }],
    stop_03_push: [{ says: 'More power out makes the shaft heavier: what comes out is what goes in, less a little heat', holds: ({ result: r }) => Math.abs(r.inputs.shaftMW - r.powerMW - r.lossKW / 1000) < 0.02, shows: ({ result: r }) => `${r.inputs.shaftMW} = ${r.powerMW} + ${r.lossKW} kW` }],
    stop_04_band: [
      { says: 'More push means more lean, at the same speed', holds: ({ result: r }) => { const x = solve({ ...B, shaftMW: 47 }); return x.leanDeg > r.leanDeg + 5 && x.rpm === r.rpm; }, shows: () => solve({ ...B, shaftMW: 47 }).leanDeg.toFixed(0) },
      { says: 'At ninety degrees it is at its limit', holds: ({ result: r }) => Math.abs(r.gripMW * Math.sin((r.leanDeg * Math.PI) / 180) - (r.inputs.shaftMW - 0.33)) < 0.01, shows: ({ result: r }) => r.gripMW.toFixed(1) },
    ],
    stop_05_risk: [{ says: 'It has far more grip than it needs', holds: ({ result: r }) => r.gripMW > 1.5 * r.inputs.shaftMW, shows: ({ result: r }) => r.gripMW.toFixed(0) }, { says: 'The magnetism makes heat', holds: ({ result: r }) => solve({ ...B, fieldPct: 80 }).magnetC < r.magnetC - 10, shows: () => solve({ ...B, fieldPct: 80 }).magnetC.toFixed(0) }],
    beat_01_snap: [{ says: 'It was asked for more than it could hold', holds: ({ result: r }) => r.trip === 'slip' && r.gripMW < r.inputs.shaftMW, shows: ({ result: r }) => r.gripMW.toFixed(1) }],
    beat_02_kick: [{ says: 'The rush is several times the normal current', holds: ({ result: r, base: b }) => r.slipKA > 3.5 * b.currentKA, shows: ({ result: r }) => r.slipKA.toFixed(1) }],
    beat_03_grip: [{ says: 'It would have been a little cooler', holds: ({ result: r, base: b }) => r.magnetC < b.magnetC, shows: ({ result: r }) => r.magnetC.toFixed(0) }, { says: 'It cost dearly', holds: ({ result: r }) => GENERATOR_MACHINE_BLOCK.evaluateFailures(r).severity === 'damage', shows: ({ result: r }) => GENERATOR_MACHINE_BLOCK.evaluateFailures(r).summary }],
  },
  challenge: {
    prompt: 'The turbine pushes as hard as ever, and you turn the magnet down to half. What happens?',
    detail: 'Call all three, then turn the field down and watch.', runLabel: 'Lock in and turn it down', patch: PATCH,
    predictions: [
      { id: 'slips', prompt: 'The magnet loses its grip', readout: 'lean', happened: (_, a) => a.leanDeg > 90 },
      { id: 'rush', prompt: 'A rush of current hits the coils', readout: 'rush', happened: (b, a) => a.slipKA > 2 * b.currentKA },
      { id: 'power', prompt: 'It goes on sending power', readout: 'power', happened: (_, a) => a.powerMW > 1 },
    ],
    restoreLabel: 'Give the magnet its field back',
    restoredText: 'The magnet has its grip again. Now lower the field one step at a time in the Workbench, and watch the lean grow.',
  },
};
