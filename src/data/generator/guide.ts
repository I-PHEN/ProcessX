/** Four short episodes about the generator. Every number is read from the solved machine at that step. */
import { type Episode, episodeCatalog, onPart } from '@/lib/arena/episodes';
import { READ } from '@/lib/generator/parts';
import { BASELINE_GENERATOR_INPUT as B, type GeneratorInput, type GeneratorResult } from '@/lib/generator/schema';
import { solveGenerator } from '@/lib/generator/solver';

type Tab = 'operate' | 'chart' | 'provenance';
const on = onPart<GeneratorInput, GeneratorResult>;
const well = solveGenerator(B);

const EPISODES: Array<Episode<GeneratorInput, GeneratorResult, Tab>> = [
  {
    id: 'ep1_heavy', title: 'Why does a kettle make it heavier?',
    card: {
      tagline: 'Somebody makes tea, and a hundred-tonne shaft feels it.', narrative: 'The electricity you use pushes back on the magnet that made it. Watch it lean.',
      targetPartId: 'magnet', cameraPreset: 'magnet', keyTakeaways: ['The current in the coils pulls back on the magnet that makes it.', 'More load does not slow the shaft on a grid. It makes the magnet lean.', 'Electricity is made at the very moment it is used.'], provenanceIds: ['round_rotor'],
    },
    beats: [
      on('beat_01_night', 'The middle of the night', 'magnet', 'magnet', ({ result: r }) =>
        `Three in the morning. Hardly anyone's awake, and the turbine is only giving this ${READ.shaft(r)}. The magnet goes round easily. It leans just ${READ.lean(r)} ahead of the grid. You could say it's strolling.`, { ...B, shaftMW: 8 }),
      on('beat_02_kettles', 'Then the kettles', 'coils', 'coils', ({ result: r }) =>
        `Then it's morning, and everybody wants tea. ${READ.shaft(r)} now. More current runs through these coils, ${READ.current(r)}. And a wire with current in it is a magnet too. So the copper that stands still starts to pull on the steel that spins, and it always pulls backwards.`, { shaftMW: 40 }),
      on('beat_03_lean', 'It leans into it', 'lean_gauge', 'lean', ({ result: r }) =>
        `So does it slow down? Look at the speed: ${READ.rpm(r)}, same as at night. It just leans harder, ${READ.lean(r)}. Like you, walking against the wind. You don't go slower, you put your shoulder into it. And the turbine behind has to push harder, to pay for the tea.`),
      on('beat_04_now', 'Made this second', 'grid_switch', 'switch', ({ result: r }) =>
        `And there's no shelf in here. Nobody keeps any electricity in the back. The ${READ.power(r)} going out through this switch was steam a moment ago. When you turn your light on, a magnet somewhere leans a hair further. That's what you're really switching.`),
    ],
  },
  {
    id: 'ep2_invisible', title: 'What is it doing when it does nothing?',
    card: {
      tagline: 'The power stays the same. The field goes up. So where does it go?', narrative: 'Turn the magnet up, and not one extra watt comes out. Yet the whole neighbourhood notices.',
      targetPartId: 'field_supply', cameraPreset: 'field', keyTakeaways: ['Field above what the load needs holds up the voltage of the grid around it.', 'That help fills the coils with current without carrying any energy away.', 'Every generator has to share between carrying power and giving help.'], provenanceIds: ['round_rotor', 'heating'],
    },
    beats: [
      on('beat_01_up', 'Turn it up', 'field_supply', 'field', ({ result: r }) =>
        `Turn the magnet up, to ${READ.field(r)}. A stronger magnet must make more power, right? Read the meter: ${READ.power(r)}. Before it was ${READ.power(well)}. It's even gone down a touch. So what did we just pay for?`, { ...B, fieldPct: 118 }),
      on('beat_02_full', 'The coils are fuller', 'coils', 'coils', ({ result: r }) =>
        `But look in here. The current has gone up, to ${READ.current(r)}, and the copper is at ${READ.coil(r)}. So something is running through these bars, and it isn't power. It sloshes out to the grid and back again, a hundred times a second, and it leaves nothing behind.`),
      on('beat_03_help', 'Holding up the neighbours', 'grid_switch', 'switch', ({ result: r }) =>
        `It isn't useless, though. Long lines and big motors drag the voltage down, and lights go yellow. This sloshing holds it up. Right now we give ${READ.support(r)} of the help we were built to give. Nobody will ever thank you for it. They'd only notice if it stopped.`),
      on('beat_04_low', 'Now turn it down', 'field_supply', 'field', ({ result: r }) =>
        `Now go the other way, down to ${READ.field(r)}. Same power: ${READ.power(r)}. But now it's ${READ.support(r)}. It borrows magnetism from the neighbours, and leans ${READ.lean(r)}. So the same machine can hold others up, or hang on to them. The needle for power will never tell you which.`, { fieldPct: 66 }),
    ],
  },
  {
    id: 'ep3_heat', title: 'Two per cent of a lot',
    card: {
      tagline: 'It wastes almost nothing. The almost is the problem.', narrative: 'Two per cent sounds like a rounding error. In here it is enough to cook the machine.',
      targetPartId: 'air_coolers', cameraPreset: 'cooling', keyTakeaways: ['A small share of a big number is still a big number.', 'What dies first in a generator is the insulation, not the copper.', 'Heat goes from copper to air to water. A block anywhere stops it everywhere.'], provenanceIds: ['heating', 'losses'],
    },
    beats: [
      on('beat_01_small', 'A rounding error?', 'casing', 'overview', ({ result: r }) =>
        `${READ.kept(r)} of the push comes out as electricity. You could hardly do better. So who cares about the rest? Well, the rest is ${READ.loss(r)}. That's a few hundred kettles, boiling all at once, inside this box, for as long as it runs.`, { ...B }),
      on('beat_02_way', 'The way out', 'air_coolers', 'cooling', ({ result: r }) =>
        `So the fan on the shaft pushes air past the copper, down through these coolers, and round again. The water takes the heat away for good. Now someone half-closes a valve, and only ${READ.water(r)} of the water gets through. Quietly. Nothing beeps.`, { coolingPct: 30 }),
      on('beat_03_varnish', 'It cooks the varnish', 'coils', 'coils', ({ result: r }) =>
        `Copper doesn't mind being at ${READ.coil(r)}. It would shrug at twice that. It's the thin coat round it that minds, the stuff that stops one bar from touching the next. Every ten degrees more, and it grows old about twice as fast. You can lose ten years in one summer.`),
      on('beat_04_valve', 'One valve', 'coil_thermometer', 'overview', ({ result: r }) =>
        `Open the valve. ${READ.coil(r)}. All that worry, and it was a quarter turn of a wrist. But there's only this one little needle to tell you. So find it, learn what it says on a good day, and look at it even when nobody asks.`, { coolingPct: 100 }),
    ],
  },
  {
    id: 'ep4_hidden', title: 'The magnet that needed more',
    card: {
      tagline: 'Every month it takes a bit more field to do the same job.', narrative: 'Somewhere inside the spinning magnet, two pieces of copper have started to touch.',
      targetPartId: 'magnet_coil', cameraPreset: 'magnet', keyTakeaways: ['The same field giving less grip means part of the coil has stopped working.', 'Turning up the field hides it, and heats what is left.'], provenanceIds: ['round_rotor', 'heating'],
    },
    beats: [
      on('beat_01_weak', 'Something is missing', 'field_supply', 'field', ({ result: r }) =>
        `The field stands at ${READ.field(r)}, where it's always been. The turbine pushes as it always does. But the magnet could hold ${READ.grip(well)} once, and today it's ${READ.grip(r)}. Nobody touched a thing. So where did a piece of the magnet go?`, { ...B, shortedPct: 18 }),
      on('beat_02_touch', 'Two turns that touch', 'magnet_coil', 'magnet', ({ result: r }) =>
        `Into here. The magnet is made by copper wound round and round. Somewhere the insulation has worn through, and a few turns touch. The current takes the short cut and skips them. They're still there. They just don't do anything. And the ones that do are at ${READ.magnetC(r)}.`),
      on('beat_03_hide', 'The easy fix', 'field_supply', 'field', ({ result: r }) =>
        `The easy fix is to turn the box up until the needles look right. ${READ.field(r)}, and the grip is back at ${READ.grip(r)}. Everybody relaxes. But what's left of the coil now carries more than it was built for, and it's at ${READ.magnetC(r)}. You didn't fix it. You taught it to hide.`, { fieldPct: 119 }),
      on('beat_04_stop', 'Say it out loud', 'bearings', 'overview', () =>
        "One side of the magnet is hotter than the other, so the shaft bends, a hair. The bearings feel it first. If you're the one who notices, say it out loud, even if it means a stop in the middle of winter. A planned stop costs money. The other kind costs the machine."),
    ],
  },
];

export const GENERATOR_GUIDE = episodeCatalog<GeneratorInput, GeneratorResult, Tab>('Generator', 'operate', EPISODES);
