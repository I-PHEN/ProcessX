/**
 * Four short episodes about the boiler, and the quiz. Told like the story in `overview.ts`: every
 * number is read from the solved boiler at that step. `validate:boiler` proves each step and answer.
 */
import type { DirectorBeat, DirectorScript } from '@/lib/arena/directorTypes';
import type { LabGuideCatalog, LabGuideChapter } from '@/lib/arena/labGuide';
import { BASELINE_BOILER_INPUT, type BoilerInput, type BoilerResult } from '@/lib/boiler/schema';
import { solveBoiler } from '@/lib/boiler/solver';
import { READ } from './readings';

export type BoilerGuideTab = 'operate' | 'heat' | 'provenance';
type Beat = DirectorBeat<BoilerInput, BoilerResult>;
type Chapter = LabGuideChapter<BoilerInput, BoilerGuideTab>;

const B = BASELINE_BOILER_INPUT;
const well = solveBoiler(B);
/** Gas burned over and above the healthy boiler. */
const extraGas = (r: BoilerResult) => READ.gas({ ...r, fuelKgH: r.fuelKgH - well.fuelKgH });

const QUIET_NIGHT: Partial<BoilerInput> = { burnerMode: 'manual', manualFiringPct: 80, steamDemandKgH: 3000 };

/** A step on one part, with the rest of the boiler faint around it. No view: the camera goes to the part. */
const on = (part: string, view: string | undefined, more: Partial<Beat> = {}): Omit<Beat, 'id' | 'title' | 'buildNarration'> => ({
  targetPartId: part,
  cameraPreset: view,
  viewMode: 'ghost',
  shellMode: 'cutaway',
  colorMode: 'realistic',
  workbenchTab: 'operate',
  ...more,
  overlays: { flowPath: false, heatPath: false, explode: 0, ...more.overlays },
});

const EPISODES: Array<{ card: Omit<Chapter, 'id' | 'number' | 'title' | 'suggestedInput' | 'shellMode' | 'colorMode' | 'flowPath' | 'explode' | 'workbenchTab'>; id: string; title: string; beats: Beat[] }> = [
  {
    id: 'ep1_drain',
    title: 'Why pour good hot water away?',
    card: {
      tagline: 'A valve that wastes money all day. So a manager shuts it.',
      narrative: 'Shut the drain and the gas bill falls. Then watch what the boiler starts to keep.',
      durationHint: '~90 sec · 5 steps',
      targetPartId: 'blowdown_valve',
      cameraPreset: 'overview',
      keyTakeaways: ['Only pure steam leaves a boiler. The salt stays behind.', 'The drain is how the salt gets out.', 'A saving you can see may be hiding a cost you cannot.'],
      provenanceIds: ['abma_water', 'mass_balance'],
    },
    beats: [
      {
        id: 'beat_01_money',
        title: 'Money down the drain',
        ...on('blowdown_valve', 'overview', { inputPatch: { ...B } }),
        buildNarration: ({ result: r }) =>
          `Look down here, by the floor. This valve never quite closes. It pours away ${READ.drain(r)} of water, and that water is at ${READ.boilsAt(r)}. Somebody paid to clean it. Somebody paid to heat it. One morning a new manager stops, stares at it, and says: shut that.`,
      },
      {
        id: 'beat_02_shut_it',
        title: 'The manager was right',
        ...on('burner', 'burner', { inputPatch: { blowdownPct: 0 } }),
        buildNarration: ({ result: r }) =>
          `So we shut it. And look: the burner drops from ${READ.gas(well)} of gas to ${READ.gas(r)}. Same steam. Same pressure. It costs nothing, and it saves money every hour. If you stopped the story here, you'd give that manager a prize.`,
      },
      {
        id: 'beat_03_left_behind',
        title: 'What stayed behind',
        ...on('steam_drum', 'drum'),
        buildNarration: ({ result: r }) =>
          `But only steam leaves this drum. The salt that came in with the water can't fly. It stays, and the drain was its only way out. It climbs from ${READ.salt(well)} parts in a million to ${READ.salt(r)}. Nobody added any salt. We just stopped letting it go.`,
      },
      {
        id: 'beat_04_foam',
        title: 'The pot boils over',
        ...on('separators', 'drum'),
        buildNarration: ({ result: r }) =>
          `You've seen a pot of pasta boil over. That's this drum now. The foam climbs past the separators and rides out with the steam: ${READ.waterInSteam(r)} of water, flying down a pipe built for steam. It hits the first bend like a hammer. Then the next one.`,
      },
      {
        id: 'beat_05_worth_it',
        title: 'Worth every drop',
        ...on('blowdown_valve', 'overview', { inputPatch: { ...B } }),
        buildNarration: ({ result: r }) =>
          `Open the drain again, and the salt settles back to ${READ.salt(r)}. The limit is ${READ.saltLimit(r)}. So that water was never wasted. It was the boiler taking out its rubbish. Before you shut something that looks useless, find out what it was quietly carrying away.`,
      },
    ],
  },
  {
    id: 'ep2_air',
    title: 'Why not give the fire more air?',
    card: {
      tagline: 'Fire needs air. So more must be better. Is it?',
      narrative: 'Open the fan too far, then choke it. One mistake costs money. The other one can kill.',
      durationHint: '~90 sec · 5 steps',
      targetPartId: 'fan',
      cameraPreset: 'burner',
      keyTakeaways: ['Too much air carries your heat up the chimney.', 'Too little leaves gas unburned.', 'Never add air to a starved fire. Cut the gas first.'],
      provenanceIds: ['combustion', 'doe_tip4', 'gas_radiation'],
    },
    beats: [
      {
        id: 'beat_01_generous',
        title: 'Be generous',
        ...on('fan', 'burner', { inputPatch: { ...B } }),
        buildNarration: ({ result: r }) =>
          `Every fire needs air. You learned that blowing on a campfire. This fan already gives a bit more than the gas can use: ${READ.oxygen(r)} of what goes up the chimney is oxygen nothing touched. So let's be generous. Let's open the fan right up and give this fire all it wants.`,
      },
      {
        id: 'beat_02_colder',
        title: 'The fire gets colder',
        ...on('furnace_tubes', 'furnace', { inputPatch: { excessAirPct: 60 }, overlays: { heatPath: true } }),
        buildNarration: ({ result: r }) =>
          `Well, that's not what you wanted. The furnace gas went from ${READ.furnace(well)} down to ${READ.furnace(r)}. The gas had already burned. There was nothing left for the extra air to do. So it came in cold, stood by the fire, got warm, and left.`,
      },
      {
        id: 'beat_03_sky',
        title: 'Heating the sky',
        ...on('stack', 'overview', { overlays: { heatPath: true } }),
        buildNarration: ({ result: r }) =>
          `And it left up here, at ${READ.stack(r)}, with your heat in its pockets. The plant still wants the same steam, so the burner makes up the difference: ${extraGas(r)} more gas, day and night, to heat the sky. No alarm rings for that. Only the bill knows.`,
      },
      {
        id: 'beat_04_choke',
        title: 'Then choke it',
        ...on('burner', 'burner', { inputPatch: { excessAirPct: -8 } }),
        buildNarration: ({ result: r }) =>
          `So go the other way. Starve it. Now some of the gas can't find any air, and it only half burns. It turns into carbon monoxide: ${READ.carbonMonoxide(r)} parts in a million. You can't see it. You can't smell it. A switch did, and it has already put the fire out.`,
      },
      {
        id: 'beat_05_never',
        title: 'The one thing you never do',
        ...on('furnace_tubes', 'furnace'),
        buildNarration: () =>
          "Now, careful. Suppose that switch had failed. The furnace fills with gas that never burned, and it's missing just one thing to go off. Air. The very thing you want to give it. So never add air to a starved fire. Cut the gas. Blow the furnace clean. Then light it again.",
      },
    ],
  },
  {
    id: 'ep3_burst',
    title: 'What stops it blowing up?',
    card: {
      tagline: 'A sealed steel drum with a fire under it. Three guards stand in the way.',
      narrative: 'A quiet night, a burner left in manual, and the guards taken away one at a time.',
      durationHint: '~90 sec · 5 steps',
      targetPartId: 'relief_valve',
      cameraPreset: 'relief',
      keyTakeaways: ['The controller, the switch and the relief valve each protect the drum alone.', 'They fail quietly, one at a time.', 'The relief valve needs no power and no person. It only needs to be clear.'],
      provenanceIds: ['asme_i', 'api520'],
    },
    beats: [
      {
        id: 'beat_01_can',
        title: 'A can on a fire',
        ...on('steam_drum', 'drum', { inputPatch: { ...B } }),
        buildNarration: ({ result: r }) =>
          `Never heat a sealed can. Everybody knows that. Well, here's a steel can as long as a car, with a fire under it. It holds ${READ.pressure(r)}, and it was built for ${READ.builtFor(r)}. Now it's midnight. The factory goes home. And somebody has left the burner in manual.`,
      },
      {
        id: 'beat_02_switch',
        title: 'The first guard saves you',
        ...on('pressure_gauge', 'relief', { inputPatch: { ...QUIET_NIGHT } }),
        buildNarration: ({ result: r }) =>
          `Hardly anyone wants steam now, but the fire doesn't know that. It keeps boiling. The steam has nowhere to go, so the pressure climbs, and at ${READ.pressure(r)} a switch cuts the gas. The plant wakes up cold and angry. Nobody is hurt. That is what a good night looks like.`,
      },
      {
        id: 'beat_03_spring',
        title: 'So they wired round it',
        ...on('relief_valve', 'relief', { inputPatch: { tripsBypassed: true } }),
        buildNarration: ({ result: r }) =>
          `But angry people wire round switches. So we did. Same night again, and the pressure sails past to ${READ.pressure(r)}. That roar is the last guard. No wires, no computer. Just a spring that has had enough, throwing ${READ.relief(r)} of steam at the sky.`,
      },
      {
        id: 'beat_04_bomb',
        title: 'And nobody tested the spring',
        ...on('steam_drum', 'relief', { inputPatch: { reliefBlockedPct: 100 } }),
        buildNarration: ({ result: r }) =>
          `Now block that valve. Rust will do it, given a few quiet years. Same night. ${READ.pressure(r)}, in a drum built for ${READ.builtFor(r)}. Nothing roars this time. It's quiet, and the fire is still on. This isn't a boiler any more. It's a bomb, and people work next to it.`,
      },
      {
        id: 'beat_05_guards',
        title: 'Three guards',
        ...on('relief_valve', 'relief', { inputPatch: { ...B, steamDemandKgH: 3000 } }),
        buildNarration: ({ result: r }) =>
          `Same quiet night, burner on automatic: ${READ.pressure(r)}, and nothing happens. The controller, the switch, the spring. Any one of them would have saved that night. It took all three to fail, and they don't fail together. They go one at a time, on days when everything looks fine.`,
      },
    ],
  },
  {
    id: 'ep4_water',
    title: 'Why can’t you just add water?',
    card: {
      tagline: 'The boiler has run dry. The pump comes back. Your hand is on the valve.',
      narrative: 'The most natural move in the world, at the worst possible moment.',
      durationHint: '~90 sec · 5 steps',
      targetPartId: 'gauge_glass',
      cameraPreset: 'drum',
      keyTakeaways: ['Water behind the steel is what keeps it alive.', 'Cold water on glowing tubes turns to steam all at once.', 'Dry boiler: gas off, water off, people away.'],
      provenanceIds: ['mass_balance', 'tube_limit', 'asme_i'],
    },
    beats: [
      {
        id: 'beat_01_window',
        title: 'The most important window',
        ...on('gauge_glass', undefined, { inputPatch: { ...B } }),
        buildNarration: ({ result: r }) =>
          `See that little glass on the end of the drum? It's the most important window in the building. The water in it stands at ${READ.level(r)}, and the same water fills the tubes around the fire. As long as it's there, they live. Now, down the hall, the feed pumps start to die.`,
      },
      {
        id: 'beat_02_good_day',
        title: 'A good day',
        ...on('gauge_glass', undefined, { inputPatch: { feedwaterAvailPct: 50 } }),
        buildNarration: ({ result: r }) =>
          `The glass starts to empty. ${READ.toSwitch(r)}, and it's down to ${READ.level(r)}. Then a switch kills the fire. Every tube is still under water. You curse, you fix the pumps, you go home for dinner. Remember this one. This is the good version.`,
      },
      {
        id: 'beat_03_bad_day',
        title: 'The bad version',
        ...on('furnace_tubes', 'furnace', { inputPatch: { tripsBypassed: true }, colorMode: 'temperature' }),
        buildNarration: ({ result: r }) =>
          `In the bad version, somebody wired round that switch last week. The glass runs empty, and the fire keeps going. Now ${READ.dryTubes(r)} of the tubes have no water behind them. The steel hits ${READ.metal(r)}. It isn't black any more. It's glowing, and it's starting to sag.`,
      },
      {
        id: 'beat_04_dont',
        title: 'Your hand on the valve',
        ...on('feed_valve', 'overview', { colorMode: 'temperature' }),
        buildNarration: ({ result: r }) =>
          `And right then, the pump comes back. Your hand is on this valve. Everything in you says: add water. Don't. Water on that steel becomes steam at once, up to ${READ.flashSteam(r)} of it, inside a closed drum. The tubes are already lost. This is the part that takes people.`,
      },
      {
        id: 'beat_05_walk_away',
        title: 'What you do instead',
        ...on('furnace_tubes', 'furnace', { colorMode: 'temperature' }),
        buildNarration: () =>
          "So shut the gas. Leave the water off. Get everyone out, and let it cool on its own, for hours. It will feel like doing nothing. You'll lose the tubes, but you'd lost them already. What you get to keep is everybody who was standing next to them.",
      },
    ],
  },
];

const scripts: Array<DirectorScript<BoilerInput, BoilerResult>> = EPISODES.map(({ id, title, beats }, chapterIndex) => ({
  id, chapterIndex, title, source: 'guide', beats,
}));

export const BOILER_GUIDE: LabGuideCatalog<BoilerInput, BoilerResult, BoilerGuideTab> = {
  // Shown on the cards: a name, not a drawing tag.
  tag: 'Boiler',
  scripts,
  chapters: EPISODES.map(({ id, title, card }, i) => ({
    id,
    number: i + 1,
    title,
    ...card,
    shellMode: 'cutaway',
    colorMode: 'realistic',
    flowPath: false,
    explode: 0,
    workbenchTab: 'operate',
    suggestedInput: {},
  })),
  quiz: [
    {
      id: 'b101_q1_hotter',
      topic: 'Pressure',
      question: 'You raise the pressure from 10 bar to 12 bar. What does the water in the drum do?',
      setupLabel: 'Pressure at 12 bar',
      setupInput: { pressureSetBarG: 12 },
      options: [
        { id: 'a', label: 'Boils at the same heat: water is water' },
        { id: 'b', label: 'Boils hotter, and takes the tubes up with it' },
        { id: 'c', label: 'Stops boiling' },
        { id: 'd', label: 'Boils cooler, because it is squeezed' },
      ],
      correctOptionId: 'b',
      explanation: 'Squeeze water and it has to get hotter before it can boil: 192 °C now, 184 °C before. The steel sits just above the water, so it goes up too, from 208 °C to 216 °C.',
      provenanceIds: ['iapws_sat', 'tube_wall'],
      focusPartId: 'pressure_gauge',
    },
    {
      id: 'b101_q2_less_air',
      topic: 'Air',
      question: 'The chimney is hot, so somebody cuts the air to 8 % less than the gas needs, and wires round the switch that objects. Same steam. The gas bill…',
      setupLabel: 'Fire short of air, switches wired round',
      setupInput: { excessAirPct: -8, tripsBypassed: true },
      options: [
        { id: 'a', label: 'Falls: less heat goes up the chimney' },
        { id: 'b', label: 'Stays the same: same steam, same gas' },
        { id: 'c', label: 'Falls a little, then rises' },
        { id: 'd', label: 'Rises: part of the gas leaves without burning' },
      ],
      correctOptionId: 'd',
      explanation: 'The chimney did get a touch cooler, which is the trap. But gas is now leaving half burned, so the burner needs 12 % more of it. And a furnace with unburned gas in it can explode.',
      provenanceIds: ['combustion'],
      focusPartId: 'burner',
    },
    {
      id: 'b101_q3_no_needle',
      topic: 'Relief valve',
      question: 'Rust has blocked the relief valve completely. The boiler is running as normal. Which needle on the panel moves?',
      setupLabel: 'Relief valve blocked, everything else normal',
      setupInput: { reliefBlockedPct: 100 },
      options: [
        { id: 'a', label: 'None of them' },
        { id: 'b', label: 'Pressure creeps up' },
        { id: 'c', label: 'Steam to the plant falls' },
        { id: 'd', label: 'The chimney gets hotter' },
      ],
      correctOptionId: 'a',
      explanation: 'The valve does nothing on a normal day, so losing it changes nothing on a normal day. You find out by testing it, or on the night you need it.',
      provenanceIds: ['api520', 'asme_i'],
      focusPartId: 'steam_drum',
    },
    {
      id: 'b101_q4_after_trip',
      topic: 'Low water',
      question: 'The feed pumps fade and the low-water switch puts the fire out. You walk up to the boiler. What do you find?',
      setupLabel: 'Feed pumps failing, switches working',
      setupInput: { feedwaterAvailPct: 35 },
      options: [
        { id: 'a', label: 'An empty drum and glowing tubes' },
        { id: 'b', label: 'Pressure far above normal' },
        { id: 'c', label: 'Low water, but every tube still covered' },
        { id: 'd', label: 'A drum too full of water' },
      ],
      correctOptionId: 'c',
      explanation: 'The switch acts at 20 % in the glass, long before a tube runs dry. The plant loses its steam. The boiler loses nothing. Never wire round that switch.',
      provenanceIds: ['asme_i', 'mass_balance'],
      focusPartId: 'gauge_glass',
    },
    {
      id: 'b101_q5_first_move',
      topic: 'Dry boiler',
      question: 'The glass is empty, the tubes are glowing, the fire is on. The feed pumps come back to life. Your first move?',
      setupLabel: 'Run dry, switches wired round',
      setupInput: { feedwaterAvailPct: 35, tripsBypassed: true },
      options: [
        { id: 'a', label: 'Open the feedwater valve all the way' },
        { id: 'b', label: 'Let a little water in, slowly' },
        { id: 'c', label: 'Shut the gas and keep the water off' },
        { id: 'd', label: 'Open the drain valve to cool it' },
      ],
      correctOptionId: 'c',
      explanation: 'That steel is hot enough to turn 2,139 kg of water into steam almost at once, in a closed drum. A little water is still too much. Gas off, water off, people away.',
      provenanceIds: ['tube_limit', 'asme_i'],
      focusPartId: 'furnace_tubes',
    },
    {
      id: 'b101_q6_drain',
      topic: 'The drain',
      question: 'You open the drain to twice its normal flow. The salt in the drum falls by about half. What does it cost you?',
      setupLabel: 'Drain opened to double',
      setupInput: { blowdownPct: 8 },
      options: [
        { id: 'a', label: 'Twice the gas' },
        { id: 'b', label: 'About 1 % more gas' },
        { id: 'c', label: 'Nothing: it is only water' },
        { id: 'd', label: 'Half the steam' },
      ],
      correctOptionId: 'b',
      explanation: 'You are pouring away 870 kg/h of hot water instead of 417 kg/h, and the burner has to heat what replaces it. It is cheap insurance, but it is not free. Under the salt limit, more draining buys nothing.',
      provenanceIds: ['abma_water', 'mass_balance'],
      focusPartId: 'blowdown_valve',
    },
  ],
};
