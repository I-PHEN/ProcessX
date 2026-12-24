/**
 * Four short episodes about the compressor. Told like the story in `overview.ts`: every number is read
 * from the solved machine at that step. `validate:compressor` proves each step.
 */
import type { DirectorBeat, DirectorScript } from '@/lib/arena/directorTypes';
import type { LabGuideCatalog, LabGuideChapter } from '@/lib/arena/labGuide';
import { BASELINE_COMPRESSOR_INPUT, type CompressorInput, type CompressorResult } from '@/lib/compressor/schema';
import { solveCompressor } from '@/lib/compressor/solver';
import { READ } from './readings';

export type CompressorGuideTab = 'operate' | 'map' | 'provenance';
type Beat = DirectorBeat<CompressorInput, CompressorResult>;
type Chapter = LabGuideChapter<CompressorInput, CompressorGuideTab>;

const B = BASELINE_COMPRESSOR_INPUT;
const well = solveCompressor(B);

/** A step on one part, with the rest of the machine faint around it. No view: the camera goes to the part. */
const on = (part: string, view: string | undefined, more: Partial<Beat> = {}): Omit<Beat, 'id' | 'title' | 'buildNarration'> => ({
  targetPartId: part,
  cameraPreset: view,
  viewMode: 'ghost',
  shellMode: 'cutaway',
  colorMode: 'realistic',
  workbenchTab: 'operate',
  ...more,
  overlays: { flowPath: true, heatPath: false, explode: 0, ...more.overlays },
});

const EPISODES: Array<{ card: Omit<Chapter, 'id' | 'number' | 'title' | 'suggestedInput' | 'shellMode' | 'colorMode' | 'flowPath' | 'explode' | 'workbenchTab'>; id: string; title: string; beats: Beat[] }> = [
  {
    id: 'ep1_slower',
    title: 'Why can’t you just slow it down?',
    card: {
      tagline: 'A tenth less speed. How much gas does that cost you?',
      narrative: 'Someone wants to save power, and turns the speed down a little. The pipeline has its own opinion.',
      durationHint: '~100 sec · 5 steps',
      targetPartId: 'motor',
      cameraPreset: 'overview',
      keyTakeaways: ['Push goes with the square of speed.', 'A compressor that cannot beat the pipeline delivers nothing, not a bit less.', 'Before you touch the speed, read the pressure you have to beat.'],
      provenanceIds: ['affinity', 'energy_balance'],
    },
    beats: [
      {
        id: 'beat_01_idea',
        title: 'A bright idea',
        ...on('motor', undefined, { inputPatch: { ...B } }),
        buildNarration: ({ result: r }) =>
          `This motor eats ${READ.motor(r)}, day and night. You could run a small town on it. So one evening somebody has a bright idea. Slow it down. Not much, just a tenth. A car that goes a tenth slower still gets you home. So how much gas do we lose? A tenth? Maybe a fifth?`,
      },
      {
        id: 'beat_02_nothing',
        title: 'Nothing',
        ...on('check_valve', 'overview', { inputPatch: { speedRpm: 10800 } }),
        buildNarration: ({ result: r }) =>
          `All of it. Not one breath of gas gets through. Push goes with the square of speed, so a tenth less speed is almost a fifth less push. Now the most it can make is ${READ.edge(r)}, and by the time that gas is through the cooler, it can't beat the ${READ.line(r)} waiting in the pipeline. The flap stays shut.`,
      },
      {
        id: 'beat_03_circle',
        title: 'Busy going nowhere',
        ...on('recycle_valve', 'recycle'),
        buildNarration: ({ result: r }) =>
          `So where did the gas go? Up here. The wheels were starving, so this valve opened, and now ${READ.goesRound(r)} runs in a circle. Out, over the top, back in. And the motor still burns ${READ.motor(r)} to keep it going round. We saved a little power, and we bought nothing with the rest.`,
      },
      {
        id: 'beat_04_half',
        title: 'Give half of it back',
        ...on('check_valve', 'overview', { inputPatch: { speedRpm: 11400 } }),
        buildNarration: ({ result: r }) =>
          `Give back half the speed you took. Suddenly ${READ.delivered(r)} is on its way again, for ${READ.motor(r)}. So slowing down does save money. It just has a cliff in it. And the cliff isn't marked on the speed dial, because it isn't in this machine. It's out there, in the pipeline.`,
      },
      {
        id: 'beat_05_beat_it',
        title: 'What you have to beat',
        ...on('pressure_gauge', 'gauge', { inputPatch: { ...B } }),
        buildNarration: ({ result: r }) =>
          `Full speed again: ${READ.pressure(r)}, against ${READ.line(r)} in the pipeline. That small difference is what carries all the gas. Arrive with a bit more push than what's waiting, and it flows. Arrive with a bit less, and you're a very expensive fan. So read the other side first.`,
      },
    ],
  },
  {
    id: 'ep2_circle',
    title: 'Why pay to send gas in circles?',
    card: {
      tagline: 'Nearly the whole bill, and more than half the gas goes nowhere.',
      narrative: 'Three in the morning, and hardly anyone wants gas. A valve opens by itself, and it looks like waste.',
      durationHint: '~100 sec · 5 steps',
      targetPartId: 'recycle_valve',
      cameraPreset: 'recycle',
      keyTakeaways: ['Below a certain flow, the wheels cannot hold the gas.', 'The recycle keeps them fed when the pipeline takes too little.', 'To pay less, slow the motor. Never close the valve that protects you.'],
      provenanceIds: ['asc_line', 'energy_balance', 'mass_balance'],
    },
    beats: [
      {
        id: 'beat_01_night',
        title: 'Three in the morning',
        ...on('discharge_valve', 'overview', { inputPatch: { ...B, valvePct: 12 } }),
        buildNarration: ({ result: r }) =>
          `Three in the morning. The city is asleep, and all it wants is ${READ.delivered(r)}. So the outlet closes down. But these wheels can't live on that. Give them too little gas, and they lose their grip on it, and it comes back at them. So right now, something has to give.`,
      },
      {
        id: 'beat_02_opens',
        title: 'A valve opens by itself',
        ...on('recycle_valve', 'recycle'),
        buildNarration: ({ result: r }) =>
          `Something did. Nobody touched this valve. It opened to ${READ.recycleOpen(r)} on its own, and it's sending ${READ.goesRound(r)} back to the start. Down there the wheels see ${READ.through(r)} going by, just enough to hold on to. As far as they know, the whole city is awake.`,
      },
      {
        id: 'beat_03_cool',
        title: 'First, a cold shower',
        ...on('cooler', 'overview'),
        buildNarration: ({ result: r }) =>
          `But look where that gas goes first. It leaves the wheels at ${READ.hot(r)}. Send it straight back and squeeze it again, and it comes out hotter. Then hotter still. You'd be cooking your own machine. So it goes through this cooler, down to ${READ.coolsTo(r)}, and only then round again. Now it can circle all night.`,
      },
      {
        id: 'beat_04_bill',
        title: 'The bill',
        ...on('motor', undefined),
        buildNarration: ({ result: r }) =>
          `It isn't free. The motor pulls ${READ.motor(r)}. With the whole city awake it was ${READ.motor(well)}. So we deliver far less, and we pay almost the same. And that's when somebody clever walks in, points at the ceiling, and says: why are we paying to send gas in circles? Close that valve.`,
      },
      {
        id: 'beat_05_distance',
        title: 'What you are really buying',
        ...on('casing', 'overview'),
        buildNarration: ({ result: r }) =>
          `Don't. What you're buying up there isn't gas. It's distance. ${READ.room(r)} of it, between this machine and the edge of a cliff. If the bill hurts, slow the motor a little. That's the honest way to pay less. But the valve stays on automatic, and nobody gets to be clever about it.`,
      },
    ],
  },
  {
    id: 'ep3_feather',
    title: 'Why does a feather beat a strong machine?',
    card: {
      tagline: 'Same speed, same wheels, no fault. And the gas stops.',
      narrative: 'Someone upstream blends hydrogen into the gas. Every part of the machine is healthy, and it goes weak.',
      durationHint: '~100 sec · 5 steps',
      targetPartId: 'gas_analyser',
      cameraPreset: 'suction',
      keyTakeaways: ['The wheels throw light and heavy gas equally hard.', 'Light gas turns that throw into much less pressure.', 'When a healthy machine goes soft, ask what is in the gas.'],
      provenanceIds: ['srk', 'polytropic', 'mg_map'],
    },
    beats: [
      {
        id: 'beat_01_throw',
        title: 'Throw a feather',
        ...on('gas_analyser', undefined, { inputPatch: { ...B } }),
        buildNarration: ({ result: r }) =>
          `Throw a tennis ball across a field. Easy. Now throw a feather, as hard as you like. Same arm, same swing, and it drops at your feet. Hold on to that thought, because this little white box weighs the gas. Today it weighs ${READ.weight(r)} of what air does. That's our tennis ball.`,
      },
      {
        id: 'beat_02_blend',
        title: 'A pinch of hydrogen',
        ...on('flow_meter', 'suction', { inputPatch: { hydrogenPct: 10 } }),
        buildNarration: ({ result: r }) =>
          `Somebody upstream starts blending in hydrogen. ${READ.hydrogen(r)} of it. It burns clean, and everyone is pleased. But hydrogen is the feather. The wheels turn exactly as fast as before, no valve has moved, nothing is broken, and ${READ.delivered(well)} has become ${READ.delivered(r)}.`,
      },
      {
        id: 'beat_03_gone',
        title: 'Then a handful',
        ...on('pressure_gauge', 'gauge', { inputPatch: { hydrogenPct: 20 } }),
        buildNarration: ({ result: r }) =>
          `Make it ${READ.hydrogen(r)}, and the pipeline gets nothing at all. The wheels throw this gas just as hard as ever. But throw something light, and it doesn't push back much when you stop it. The gauge says ${READ.pressure(r)}. The pipeline is holding ${READ.line(r)}. That's the end of that.`,
      },
      {
        id: 'beat_04_flat_out',
        title: 'Flat out',
        ...on('impellers', 'wheels', { inputPatch: { speedRpm: 12600 } }),
        buildNarration: ({ result: r }) =>
          `So wind it up, as far as it's allowed to go: ${READ.speed(r)}. Now it just clears the bar, and ${READ.delivered(r)} gets through. But that was all the speed we had. One more helping of hydrogen, and we're out of answers. This is why you can't simply pour hydrogen into a gas network.`,
      },
      {
        id: 'beat_05_ask',
        title: 'Before you reach for a spanner',
        ...on('gas_analyser', undefined, { inputPatch: { ...B } }),
        buildNarration: () =>
          "Here's the nasty part. If nobody told you about the hydrogen, all you'd see is a machine that went soft overnight. You'd open it up. You'd find three perfect wheels. So when a good compressor turns weak and nothing looks wrong, don't reach for a spanner. Ask what's in the gas.",
      },
    ],
  },
  {
    id: 'ep4_wall',
    title: 'How can too much gas be a problem?',
    card: {
      tagline: 'Starve it and it shakes itself apart. So feed it all you can?',
      narrative: 'The pipeline loses its pressure, and gas pours through. Then it hits a wall that isn’t there.',
      durationHint: '~100 sec · 5 steps',
      targetPartId: 'impellers',
      cameraPreset: 'wheels',
      keyTakeaways: ['Gas cannot be pushed through a gap faster than sound.', 'Past that point you pay full power and get little pressure.', 'The safe place is between the cliff and the wall.'],
      provenanceIds: ['choke', 'mg_map'],
    },
    beats: [
      {
        id: 'beat_01_open',
        title: 'The other way, then',
        ...on('casing', 'overview', { inputPatch: { ...B } }),
        buildNarration: ({ result: r }) =>
          `Too little gas, and this machine beats itself to pieces. So more must be safer. Right? Let's find out. Right now it's passing a comfortable ${READ.through(r)}. Then, far down the line, a big pipe opens, and the pressure in the pipeline falls away. Suddenly nothing is holding us back.`,
      },
      {
        id: 'beat_02_wall',
        title: 'It stops rising',
        ...on('flow_meter', 'suction', { inputPatch: { linePressureBar: 48, valvePct: 100 } }),
        buildNarration: ({ result: r }) =>
          `In it pours: ${READ.through(r)}. And there it sticks. The outlet is wide open. The pipeline is begging for more. The motor has power to spare. And no more is coming, whatever you do out there. The gas has hit a wall, and when you look for the wall, there's nothing there.`,
      },
      {
        id: 'beat_03_sound',
        title: 'A wall made of sound',
        ...on('impellers', 'wheels'),
        buildNarration: () =>
          "It's in here, at the mouth of the first wheel. In that gap the gas is close to the speed of sound. And here's the thing: a pull from downstream travels through the gas at the speed of sound too. So the gas in the gap can't feel it any more. You can shout for more. It can't hear you. It's called the stonewall.",
      },
      {
        id: 'beat_04_price',
        title: 'What we got for it',
        ...on('pressure_gauge', 'gauge'),
        buildNarration: ({ result: r }) =>
          `Now see what it cost. The gauge fell from ${READ.pressure(well)} to ${READ.pressure(r)}. The motor still pulls ${READ.motor(r)}, and only ${READ.efficiency(r)} of that power ends up as pressure. The rest is heat, and noise, and shock waves drumming on the blades. Blades that are drummed on long enough will crack.`,
      },
      {
        id: 'beat_05_between',
        title: 'Between a cliff and a wall',
        ...on('discharge_valve', 'overview', { inputPatch: { valvePct: 35 } }),
        buildNarration: ({ result: r }) =>
          `The cure feels backwards. Close the outlet a little. Now it has something to push against, and the gauge climbs back to ${READ.pressure(r)}. So there's a cliff on one side, where it starves, and a wall on the other, where it chokes. Running one of these isn't about more. It's about staying in between.`,
      },
    ],
  },
];

const scripts: Array<DirectorScript<CompressorInput, CompressorResult>> = EPISODES.map(({ id, title, beats }, chapterIndex) => ({ id, chapterIndex, title, source: 'guide', beats }));

export const COMPRESSOR_GUIDE: LabGuideCatalog<CompressorInput, CompressorResult, CompressorGuideTab> = {
  // Shown on the cards: a name, not a drawing tag.
  tag: 'Compressor',
  scripts,
  chapters: EPISODES.map(({ id, title, card }, i) => ({
    id,
    number: i + 1,
    title,
    ...card,
    shellMode: 'cutaway',
    colorMode: 'realistic',
    flowPath: true,
    explode: 0,
    workbenchTab: 'operate',
    suggestedInput: {},
  })),
};
