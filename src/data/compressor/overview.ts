/** "Start with Gibbs" for K-101. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { BASELINE_COMPRESSOR_INPUT, type CompressorInput, type CompressorResult } from '@/lib/compressor/schema';
import { K101, solveCompressor as solve } from '@/lib/compressor/solver';
import { COMPRESSOR_MACHINE_BLOCK } from '@/lib/machine/blocks/compressorBlock';

const tipMs = (r: CompressorResult) => (Math.PI * K101.impellerM * r.speedRpm) / 60;

const READOUTS = {
  delivered: { label: 'Gas to the pipeline', unit: 't_h', read: (r) => r.deliveredTph },
  inlet: { label: 'Gas comes in at', unit: 'bar', read: (r) => r.suctionBar },
  pressure: { label: 'Pressure gauge', unit: 'bar', read: (r) => r.dischargeBar },
  edge: { label: 'The most it can make', unit: 'bar', read: (r) => r.edgeBar },
  speed: { label: 'Shaft', unit: 'rpm', read: (r) => r.speedRpm },
  tip: { label: 'Rim of a wheel', unit: 'm_s', read: tipMs },
  hot: { label: 'Gas leaves at', unit: 'degC', read: (r) => r.dischargeTempC },
  recycle: { label: 'Recycle valve open', unit: 'pct', read: (r) => r.recycleOpenPct },
  blows: { label: 'Gas turns back', unit: 'per_min', read: (r) => (r.surge ? 60 * r.surge.hz : 0) },
  backwards: { label: 'Gas running backwards', unit: 't_h', read: (r) => (r.surge ? Math.max(0, -r.surge.minTph) : 0) },
} satisfies Record<string, ReadoutDef<CompressorResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<CompressorInput, CompressorResult, K>;

const B = BASELINE_COMPRESSOR_INPUT;
/** The outlet nearly shut, and the one valve that could save it held shut by hand. */
const PATCH: Partial<CompressorInput> = { valvePct: 12, recycleMode: 'manual' };
const say = (k: K, r: CompressorResult) => formatReadout<CompressorResult, K>(READOUTS, k, r).text;
const base = solve(B);

const STORY = 'compressor_overview';
const story: Script = {
  id: STORY,
  title: 'The compressor in two minutes',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job',
      title: 'Gas gets tired',
      audioKey: `${STORY}/stop_01_job`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'check_valve', readout: 'delivered' },
        { at: 'pressure_gauge', readout: 'pressure' },
      ],
      inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `Somewhere tonight a stove lights, far from any gas field. But gas doesn't travel by itself. It gets tired, and machines like this one push it on: in at ${say('inlet', result)}, out at ${say('pressure', result)}. It's strong, it's fast, and it's afraid of one thing. Not having enough gas to push.`,
    },
    {
      id: 'stop_02_inside',
      title: 'Three wheels and a ring',
      audioKey: `${STORY}/stop_02_inside`,
      cameraPreset: 'teardown',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, explode: 0.85 },
      viewMode: 'ghost',
      spotlights: [
        { phrase: 'The wheels', part: 'impellers', name: 'Wheels' },
        { phrase: 'The diffusers', part: 'diffusers', name: 'Diffusers' },
        { phrase: 'The volute', part: 'volute', name: 'Volute' },
        { phrase: 'the thrust bearing', part: 'bearings', name: 'Thrust bearing' },
      ],
      buildNarration: ({ result }) =>
        `Open it up. The wheels throw the gas, at ${say('speed', result)}. The diffusers catch it. The volute gathers it up. And on the end, the thrust bearing. All that pressure shoves the shaft one way, day and night, and this little ring holds it. Remember the ring.`,
    },
    {
      id: 'stop_03_wheels',
      title: 'Thrown, then caught',
      audioKey: `${STORY}/stop_03_wheels`,
      cameraPreset: 'wheels',
      targetPartId: 'impellers',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'impellers', readout: 'tip' },
        { at: 'volute', readout: 'hot' },
      ],
      buildNarration: ({ result }) =>
        `How do you squeeze something you can't hold? You throw it. Gas slips in at the middle, and the blades fling it out at ${say('tip', result)}. Then it runs into a quiet passage, has to slow down, and its speed turns into pressure. Three wheels, three throws. It leaves at ${say('hot', result)}, and nobody lit a fire.`,
    },
    {
      id: 'stop_04_loop',
      title: 'The pipe that goes nowhere',
      audioKey: `${STORY}/stop_04_loop`,
      cameraPreset: 'recycle',
      targetPartId: 'recycle_valve',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [{ at: 'recycle_valve', readout: 'recycle' }],
      buildNarration: () =>
        "Now look up. This pipe takes gas we've paid to squeeze and sends it straight back to the start. Sounds mad. Today its valve is shut. But if the wheels ever run short of gas, it opens by itself and feeds them. Unless somebody has told it not to.",
    },
    {
      id: 'stop_05_risk',
      title: 'The best number it will ever show',
      audioKey: `${STORY}/stop_05_risk`,
      cameraPreset: 'gauge',
      targetPartId: 'pressure_gauge',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'pressure_gauge', readout: 'pressure' },
        { at: 'pressure_gauge', readout: 'edge' },
      ],
      buildNarration: ({ result }) =>
        `Read the gauge. ${say('pressure', result)}. Close the outlet slowly, and it climbs. It looks better and better, right up to ${say('edge', result)}, the most this machine can make. So what happens one step past its best number ever? Shut the outlet, and hold that recycle closed. You call it.`,
    },
  ],
};

const FOLLOW = 'compressor_your_turn';
const followUp: Script = {
  id: FOLLOW,
  title: 'Your turn: past the edge',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_turn',
      title: 'It turns round',
      audioKey: `${FOLLOW}/beat_01_turn`,
      cameraPreset: 'wheels',
      targetPartId: 'impellers',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'impellers', readout: 'backwards' },
        { at: 'casing', readout: 'blows' },
      ],
      inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `${say('edge', base)}. The best number it ever showed. Then the wheels ran out of gas to throw, and the gas in the pipe turned round and came back. ${say('backwards', result)}, the wrong way, through wheels still spinning forwards. Then forwards. Then back again. Watch it.`,
    },
    {
      id: 'beat_02_slam',
      title: 'Remember the ring?',
      audioKey: `${FOLLOW}/beat_02_slam`,
      cameraPreset: 'thrust',
      targetPartId: 'bearings',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'bearings', readout: 'blows' },
        { at: 'volute', readout: 'hot' },
      ],
      buildNarration: ({ result }) =>
        `This is surge. ${say('blows', result)}, the push on that shaft lets go and slams back. Remember the ring? It was built to lean, not to be hammered. And the same gas gets squeezed twice: it left at ${say('hot', base)}, and now it's ${say('hot', result)}. The motor never slowed down.`,
    },
    {
      id: 'beat_03_starving',
      title: 'Not weak. Starving.',
      audioKey: `${FOLLOW}/beat_03_starving`,
      cameraPreset: 'recycle',
      targetPartId: 'recycle_valve',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [{ at: 'recycle_valve', readout: 'recycle' }],
      buildNarration: () =>
        "Your gut says push harder. That won't save it. This machine isn't weak, it's starving. And here's the pipe that could have fed it, held shut by hand, because somebody thought it was wasting gas. The gauge never warned them. It just kept looking better. Now give that valve back.",
    },
  ],
};

export const COMPRESSOR_OVERVIEW: LabOverview<CompressorInput, CompressorResult, K> = {
  slug: 'compressor',
  tag: 'K-101',
  name: 'compressor',
  invite: {
    heading: 'The gauge looks its best one step before the gas runs backwards.',
    blurb: 'Gibbs opens a machine that throws gas as fast as a jet flies. Then you starve it, and call what happens.',
  },
  baseline: B,
  solve,
  evaluateFailures: COMPRESSOR_MACHINE_BLOCK.evaluateFailures,
  readouts: READOUTS,
  story,
  followUp,
  claims: {
    stop_01_job: [
      { says: 'It gives the gas its push back', holds: ({ result: r }) => r.dischargeBar > 1.9 * r.suctionBar && r.deliveredTph > 100, shows: ({ result: r }) => `${r.suctionBar.toFixed(1)} to ${r.dischargeBar.toFixed(1)} bar, ${r.deliveredTph.toFixed(0)} t/h` },
      { says: 'Too little gas is what breaks it', holds: () => solve({ ...B, ...PATCH }).surge !== null, shows: () => solve({ ...B, ...PATCH }).regime },
    ],
    stop_02_inside: [
      { says: 'The pressure shoves the shaft one way: more behind the wheels than in front', holds: ({ result: r }) => r.dischargeBar - r.suctionBar > 20, shows: ({ result: r }) => `${(r.dischargeBar - r.suctionBar).toFixed(0)} bar apart` },
      { says: 'Three wheels on one shaft', holds: () => K101.wheels === 3, shows: () => String(K101.wheels) },
    ],
    stop_03_wheels: [
      { says: 'The gas is heated by squeezing alone: all the heat is shaft work', holds: ({ result: r }) => r.dischargeTempC > r.suctionTempC + 40 && Math.abs(r.books.gas / ((r.throughTph / 3.6) * (r.books.dischargeH - r.books.suctionH)) - 1) < 0.002, shows: ({ result: r }) => `${r.suctionTempC.toFixed(0)} to ${r.dischargeTempC.toFixed(0)} °C` },
      { says: 'The rim is as fast as a jet airliner', holds: ({ result: r }) => tipMs(r) > 230 && tipMs(r) < 280, shows: ({ result: r }) => `${tipMs(r).toFixed(0)} m/s` },
    ],
    stop_04_loop: [
      { says: 'Today it does nothing', holds: ({ result: r }) => r.recycleTph === 0 && r.recycleOpenPct === 0, shows: ({ result: r }) => `${r.recycleTph} t/h` },
      { says: 'Short of gas, it opens by itself', holds: () => { const r = solve({ ...B, valvePct: 12 }); return r.recycleOpenPct > 20 && r.surge === null; }, shows: () => `${solve({ ...B, valvePct: 12 }).recycleOpenPct.toFixed(0)} %` },
    ],
    stop_05_risk: [
      { says: 'Closing the outlet raises the pressure all the way to the edge', holds: ({ result: r }) => { const p = [60, 45, 35, 28, 24].map((valvePct) => solve({ ...B, valvePct, recycleMode: 'manual' })); return p.every((x, i) => x.surge === null && (i === 0 || x.dischargeBar > p[i - 1].dischargeBar)) && p[4].dischargeBar <= r.edgeBar + 0.05 && p[4].dischargeBar > r.edgeBar - 0.5; }, shows: () => [60, 45, 35, 28, 24].map((valvePct) => solve({ ...B, valvePct, recycleMode: 'manual' }).dischargeBar.toFixed(1)).join(', ') },
      { says: 'It is well below the edge now', holds: ({ result: r }) => r.dischargeBar < r.edgeBar - 3, shows: ({ result: r }) => `${r.dischargeBar.toFixed(1)} of ${r.edgeBar.toFixed(1)} bar` },
    ],
    beat_01_turn: [
      { says: 'The gas really runs backwards while the wheels spin forwards', holds: ({ result: r }) => r.surge !== null && r.surge.minTph < -30 && r.speedRpm === B.speedRpm, shows: ({ result: r }) => `${r.surge?.minTph.toFixed(0)} t/h at ${r.speedRpm} rpm` },
      { says: 'Forwards, then back again', holds: ({ result: r }) => r.surge !== null && r.surge.maxTph > 100, shows: ({ result: r }) => `${r.surge?.maxTph.toFixed(0)} t/h` },
    ],
    beat_02_slam: [
      { says: 'The pressure behind the wheels lets go and comes back every beat', holds: ({ result: r }) => r.surge !== null && r.surge.maxBar - r.surge.minBar > 5, shows: ({ result: r }) => `${r.surge?.minBar.toFixed(0)} to ${r.surge?.maxBar.toFixed(0)} bar` },
      { says: 'Gas squeezed twice is hotter', holds: ({ result: r, base: b }) => r.dischargeTempC > b.dischargeTempC + 15, shows: ({ result: r, base: b }) => `${b.dischargeTempC.toFixed(0)} to ${r.dischargeTempC.toFixed(0)} °C` },
      { says: 'It costs dearly', holds: ({ result: r }) => COMPRESSOR_MACHINE_BLOCK.evaluateFailures(r).severity === 'damage', shows: ({ result: r }) => COMPRESSOR_MACHINE_BLOCK.evaluateFailures(r).summary },
    ],
    beat_03_starving: [
      { says: 'Spinning it up does not save it', holds: () => solve({ ...B, ...PATCH, speedRpm: 12600 }).surge !== null, shows: () => solve({ ...B, ...PATCH, speedRpm: 12600 }).regime },
      { says: 'The recycle would have fed it', holds: () => solve({ ...B, ...PATCH, recycleMode: 'auto' }).surge === null, shows: () => solve({ ...B, ...PATCH, recycleMode: 'auto' }).regime },
    ],
  },
  challenge: {
    prompt: 'You shut the outlet almost all the way, with the recycle held closed. What happens?',
    detail: 'Call all three, then shut the outlet and watch.',
    runLabel: 'Lock in and shut the outlet',
    patch: PATCH,
    predictions: [
      { id: 'backwards', prompt: 'The gas runs backwards', readout: 'backwards', happened: (_, a) => a.surge !== null && a.surge.minTph < 0 },
      { id: 'slows', prompt: 'The shaft slows down', readout: 'speed', happened: (b, a) => a.speedRpm < b.speedRpm - 50 },
      { id: 'hotter', prompt: 'The gas leaves hotter', readout: 'hot', happened: (b, a) => a.dischargeTempC > b.dischargeTempC + 5 },
    ],
    restoreLabel: 'Give the valve back',
    restoredText: 'The recycle valve is on automatic again and the beating has stopped. Now try lighter gas in the Workbench, and watch the same edge come to you.',
  },
};
