/**
 * Six boilers that somebody else broke. The student reads the clues, names the culprit among three
 * suspects, and repairs it. A wrong pick is answered with the reading that rules it out.
 *
 * Text that quotes a number is a function of the boiler as it was found (`seen`) and the healthy one
 * (`well`), so it cannot drift from the solver. `validate:boiler` checks every reading, every ruling
 * out and every repair, and that no short cut passes as one.
 */
import type { BoilerInput, BoilerResult } from '@/lib/boiler/schema';
import { B101 } from '@/lib/boiler/solver';
import { READ } from './readings';

type Say = (seen: BoilerResult, well: BoilerResult) => string;

export type BoilerSuspect = { id: string; label: string } & (
  | { correct: true }
  | {
      correct: false;
      ruledOut: {
        /** Shown when the student picks it. */
        says: Say;
        holds: (seen: BoilerResult, well: BoilerResult) => boolean;
        /** The boiler had this suspect done it: the same reading must then fail. */
        ifGuilty?: Partial<BoilerInput>;
      };
    }
);

export interface RecoveryRow {
  label: string;
  value: (r: BoilerResult) => string;
  ok: (r: BoilerResult) => boolean;
}

export interface BoilerFaultCase {
  id: string;
  caseNumber: string;
  title: string;
  headline: string;
  summary: Say;
  /** Lit when the case opens. Never the culprit's own part. */
  focusPartId: string;
  faultyInput: Partial<BoilerInput>;
  /** One repair that works. */
  fixInput: Partial<BoilerInput>;
  clues: Array<{ id: string; title: string; detail: Say; targetPartId: string }>;
  suspects: BoilerSuspect[];
  culprit: string;
  diagnosis: Say;
  fix: Say;
  recovery: RecoveryRow[];
  provenanceIds: string[];
}

const fullSteam = (kgH: number): RecoveryRow => ({
  label: 'The plant gets its steam',
  value: READ.steam,
  ok: (r) => r.steamKgH >= kgH - 1 && r.trip === null,
});
const switchesWorking: RecoveryRow = {
  label: 'Safety switches working',
  value: (r) => (r.inputs.tripsBypassed ? 'wired round' : 'yes'),
  ok: (r) => !r.inputs.tripsBypassed,
};

export const BOILER_FAULT_CASES: BoilerFaultCase[] = [
  {
    id: 'b101-gas-bill',
    caseNumber: 'CASE 01',
    title: 'The gas bill',
    headline: 'Same steam as last month. More gas.',
    summary: (r, b) =>
      `The plant took ${READ.steam(r)} of steam, the same as last month. But the burner is eating ${READ.gas(r)} of gas to make it, up from ${READ.gas(b)}. No alarm rang. Somebody is paying for heat that never arrives.`,
    focusPartId: 'steam_line',
    faultyInput: { excessAirPct: 60 },
    fixInput: { excessAirPct: 15 },
    clues: [
      { id: 'c1', title: 'Feel the chimney', targetPartId: 'stack', detail: (r, b) => `The gas going up is at ${READ.stack(r)}. It used to be ${READ.stack(b)}. So that is where the heat goes. It does not yet say why.` },
      { id: 'c2', title: 'Check the water coming in', targetPartId: 'feed_valve', detail: (r) => `It still arrives at ${READ.feedArrivesAt(r)}, as warm as ever.` },
      { id: 'c3', title: 'What is in the chimney gas?', targetPartId: 'burner', detail: (r, b) => `${READ.oxygen(r)} of it is oxygen that nothing used. It used to be ${READ.oxygen(b)}.` },
    ],
    suspects: [
      { id: 'scale', label: 'Scale has grown inside the tubes', correct: false, ruledOut: {
        says: (r, b) => `Good thought: scale warms the chimney too. But scale cannot put oxygen in it, and oxygen has gone from ${READ.oxygen(b)} to ${READ.oxygen(r)}.`,
        holds: (r, b) => r.o2DryPct > b.o2DryPct + 1, ifGuilty: { scaleMm: 1.5 } } },
      { id: 'cold_feed', label: 'The water is coming in cold', correct: false, ruledOut: {
        says: (r) => `Cold water would cost gas, but this water still arrives at ${READ.feedArrivesAt(r)}.`,
        holds: (r, b) => r.inputs.feedwaterTempC >= b.inputs.feedwaterTempC, ifGuilty: { feedwaterTempC: 60 } } },
      { id: 'air', label: 'The fan is blowing in too much air', correct: true },
    ],
    culprit: 'Too much air',
    diagnosis: (r) => `A fire wants a little spare air, not ${READ.spareAir(r)} of it. The extra burns nothing. It comes in cold, gets warmed by gas you paid for, and leaves by the chimney.`,
    fix: (_, b) => `Bring Excess air down until about ${READ.oxygen(b)} oxygen is left. Do not chase it to nothing: a fire short of air is far worse than a wasteful one.`,
    recovery: [
      fullSteam(10000),
      { label: 'Gas use back to normal', value: READ.gas, ok: (r) => r.fuelKgH > 0 && r.fuelKgH <= 536 },
      { label: 'No carbon monoxide', value: (r) => `${READ.carbonMonoxide(r)} ppm`, ok: (r) => r.coPpm < 100 },
      switchesWorking,
    ],
    provenanceIds: ['combustion', 'doe_tip4'],
  },
  {
    id: 'b101-same-clue',
    caseNumber: 'CASE 02',
    title: 'The same clue, another culprit',
    headline: 'The chimney is hot again. Everyone blames the fan.',
    summary: (r, b) =>
      `Months later the chimney reads ${READ.stack(r)}. It should read ${READ.stack(b)}. Pressure is ${READ.pressure(r)} and the plant has all its steam, so the shift wants to leave it until spring.`,
    focusPartId: 'stack',
    faultyInput: { scaleMm: 1.5 },
    fixInput: { scaleMm: 0 },
    clues: [
      { id: 'c1', title: 'Start with last time', targetPartId: 'fan', detail: (r) => `Oxygen in the chimney gas is ${READ.oxygen(r)}. That is exactly what it should be.` },
      { id: 'c2', title: 'Has the gas bill jumped?', targetPartId: 'burner', detail: (r, b) => `Hardly. ${READ.gas(r)}, against ${READ.gas(b)}. The burner has quietly covered for something.` },
      { id: 'c3', title: 'Now feel the steel', targetPartId: 'furnace_tubes', detail: (r) => `The water inside boils at ${READ.boilsAt(r)}. The steel around it is at ${READ.metal(r)}. Something is standing between them.` },
    ],
    suspects: [
      { id: 'air', label: 'The fan is blowing in too much air again', correct: false, ruledOut: {
        says: (r) => `That was last time. Then there was oxygen to spare. Now it reads ${READ.oxygen(r)}, right where it belongs.`,
        holds: (r, b) => Math.abs(r.o2DryPct - b.o2DryPct) < 0.3, ifGuilty: { excessAirPct: 60 } } },
      { id: 'scale', label: 'Scale has grown inside the tubes', correct: true },
      { id: 'drain', label: 'The drain valve is stuck wide open', correct: false, ruledOut: {
        says: (r) => `It would waste heat, but down the drain, not up the chimney. And it is passing ${READ.drain(r)}, the same as always.`,
        holds: (r, b) => Math.abs(r.blowdownKgH - b.blowdownKgH) < 20, ifGuilty: { blowdownPct: 15 } } },
    ],
    culprit: 'Scale inside the tubes',
    diagnosis: (r) => `A crust of stone, ${READ.scale(r)} thick, sits between the steel and the water. Heat that cannot get in goes up the chimney, and the steel runs at ${READ.metal(r)}. Its limit is ${READ.steelLimit(r)}. Leave it until spring, and the tubes may not see spring.`,
    fix: () => 'Clean the tubes: take Scale in the tubes down to nothing. Then ask who let hard water in.',
    recovery: [
      fullSteam(10000),
      { label: 'Steel cool again', value: READ.metal, ok: (r) => r.tubeMetalC <= 300 && r.steamKgH > 0 },
      switchesWorking,
    ],
    provenanceIds: ['tube_wall', 'tube_limit', 'entu_bank'],
  },
  {
    id: 'b101-banging-pipes',
    caseNumber: 'CASE 03',
    title: 'The pipes are banging',
    headline: 'Steam pipes should hiss. These ones knock.',
    summary: (r) =>
      `Something heavy is flying down the steam pipes and hitting the bends. It is water: ${READ.waterInSteam(r)} of it, hidden in the steam. Oddly, the gas bill is a little lower than usual, and somebody has just been praised for it.`,
    focusPartId: 'steam_line',
    faultyInput: { blowdownPct: 0 },
    fixInput: { blowdownPct: 4 },
    clues: [
      { id: 'c1', title: 'Is the drum too full?', targetPartId: 'gauge_glass', detail: (r) => `The water stands at ${READ.level(r)}. Exactly half way, where it belongs.` },
      { id: 'c2', title: 'Taste the drum water', targetPartId: 'steam_drum', detail: (r) => `Please don't. It holds ${READ.salt(r)} parts of salt in a million. Above ${READ.saltLimit(r)}, boiler water foams.` },
      { id: 'c3', title: 'Where does the salt leave?', targetPartId: 'blowdown_valve', detail: (r, b) => `Steam cannot carry it. Only the drain can. The drain is passing ${READ.drain(r)}. It normally passes ${READ.drain(b)}.` },
    ],
    suspects: [
      { id: 'drain', label: 'Someone shut the drain valve to save gas', correct: true },
      { id: 'overfull', label: 'The drum is too full of water', correct: false, ruledOut: {
        says: (r) => `The glass says ${READ.level(r)}. There is plenty of room above the water. Something else is climbing into the pipe.`,
        holds: (r) => r.levelPct <= 60 } },
      { id: 'softener', label: 'The water coming in has turned salty', correct: false, ruledOut: {
        says: (r) => `Salty water would do this, but what comes in is as clean as ever: ${READ.feedSalt(r)} parts in a million. The salt is not arriving faster. It has stopped leaving.`,
        holds: (r, b) => r.inputs.feedTdsPpm <= b.inputs.feedTdsPpm, ifGuilty: { feedTdsPpm: 300 } } },
    ],
    culprit: 'The drain valve is shut',
    diagnosis: (r) => `Shutting the drain really did save gas. It also locked the salt in. Now the drum foams like a pot of pasta, and the foam goes out with the steam and hammers every bend. ${READ.salt(r)} parts of salt in a million is far too much.`,
    fix: () => 'Open the Drain valve again, until the salt is back under its limit. Open it too far and you pour hot water away for nothing.',
    recovery: [
      fullSteam(10000),
      { label: 'Salt under its limit', value: (r) => `${READ.salt(r)} ppm`, ok: (r) => r.drumTdsPpm <= B101.tdsLimitPpm },
      { label: 'Steam dry', value: (r) => `${READ.wetSteam(r)} water`, ok: (r) => r.moisturePct < 0.1 && r.steamKgH > 0 },
      { label: 'No hot water wasted', value: READ.drain, ok: (r) => r.blowdownKgH > 0 && r.blowdownKgH < 700 },
      switchesWorking,
    ],
    provenanceIds: ['abma_water', 'mass_balance'],
  },
  {
    id: 'b101-nervous-switch',
    caseNumber: 'CASE 04',
    title: 'The nervous switch',
    headline: 'The fire keeps going out. The night shift has a plan, and a piece of wire.',
    summary: (r) =>
      `They light it, it runs, and ${READ.toSwitch(r)} later the low-water switch kills the fire. The night shift says the switch is too nervous. They want to wire round it and get some peace.`,
    focusPartId: 'gauge_glass',
    faultyInput: { feedwaterAvailPct: 35 },
    fixInput: { feedwaterAvailPct: 100 },
    clues: [
      { id: 'c1', title: 'Read the glass', targetPartId: 'gauge_glass', detail: (r) => `The water stands at ${READ.level(r)}. The switch is set to act at ${READ.waterSwitch(r)}.` },
      { id: 'c2', title: 'If nobody had stopped it', targetPartId: 'furnace_tubes', detail: (r) => `${READ.toEmpty(r)} after the trouble starts, the glass is empty. After that, there is a fire on one side of the steel and no water on the other.` },
      { id: 'c3', title: 'How much water can it get?', targetPartId: 'feed_valve', detail: (r, b) => `The feed pumps can give ${READ.pumpsCanGive(r)}. At this load the boiler drinks ${READ.feed(b)}.` },
    ],
    suspects: [
      { id: 'switch', label: 'The low-water switch is faulty', correct: false, ruledOut: {
        says: (r) => `A nervous switch would act with the glass half full. This one waited until the water really was at ${READ.level(r)}. It is the only thing here doing its job.`,
        holds: (r) => r.levelPct <= B101.lowWaterTripPct } },
      { id: 'pumps', label: 'The feed pumps are worn out', correct: true },
      { id: 'demand', label: 'The plant is taking too much steam', correct: false, ruledOut: {
        says: (r) => `It is asking for ${READ.wanted(r)}, the same as every day.`,
        holds: (r, b) => r.inputs.steamDemandKgH <= b.inputs.steamDemandKgH, ifGuilty: { steamDemandKgH: 13000 } } },
    ],
    culprit: 'The feed pumps are worn out',
    diagnosis: () => 'Water leaves as steam faster than the pumps can put it back, so the level falls. The switch saw it and cut the fire with every tube still covered. Wire round that switch and the same worn pumps will melt the tubes.',
    fix: () => 'Mend the pumps: bring Feed pump capacity back up. Leave the switch alone, and maybe thank it.',
    recovery: [
      fullSteam(10000),
      { label: 'Water level holds', value: READ.level, ok: (r) => r.minutesToLowWater === null },
      switchesWorking,
    ],
    provenanceIds: ['mass_balance', 'asme_i'],
  },
  {
    id: 'b101-quiet-night',
    caseNumber: 'CASE 05',
    title: 'The night it went quiet',
    headline: 'The factory went home. Then the boiler shut itself down.',
    summary: (r) =>
      `At midnight the plant dropped to ${READ.wanted(r)} of steam. The pressure climbed to ${READ.pressure(r)} and a switch cut the fire. By morning everything was cold, and three people were blaming each other.`,
    focusPartId: 'pressure_gauge',
    faultyInput: { burnerMode: 'manual', manualFiringPct: 80, steamDemandKgH: 3000 },
    fixInput: { burnerMode: 'auto' },
    clues: [
      { id: 'c1', title: 'Where did the pressure stop?', targetPartId: 'pressure_gauge', detail: (r) => `At ${READ.pressure(r)}. The switch is set at ${READ.pressureSwitch(r)}. The drum is built for ${READ.builtFor(r)}.` },
      { id: 'c2', title: 'Did the relief valve do anything?', targetPartId: 'relief_valve', detail: (r) => `No. It opens at ${READ.reliefOpensAt(r)}. When it does, it can pass ${READ.reliefCanPass(r)}.` },
      { id: 'c3', title: 'Who was minding the fire?', targetPartId: 'burner', detail: (r) => `Nobody. It was set by hand at ${READ.manualFire(r)}, and it stayed there while the plant went to sleep.` },
    ],
    suspects: [
      { id: 'relief', label: 'The relief valve is stuck shut', correct: false, ruledOut: {
        says: (r) => `It never had to open. The pressure stopped at ${READ.pressure(r)}, short of ${READ.reliefOpensAt(r)}, and the valve can still pass ${READ.reliefCanPass(r)}.`,
        holds: (r) => r.pressureBarG < B101.reliefSetBarG && r.reliefCapacityKgH > 13000, ifGuilty: { burnerMode: 'manual', steamDemandKgH: 3000, reliefBlockedPct: 100 } } },
      { id: 'switch', label: 'The pressure switch acted too soon', correct: false, ruledOut: {
        says: (r) => `It is set at ${READ.pressureSwitch(r)}, and the pressure really got there. It did its job to the letter.`,
        holds: (r) => r.pressureBarG >= B101.highPressureTripBarG } },
      { id: 'manual', label: 'The burner was left in manual', correct: true },
    ],
    culprit: 'The burner was left in manual',
    diagnosis: () => 'On automatic, the fire shrinks when the plant wants less steam. In manual it does what it was last told. It kept boiling for a factory that had gone home, and the steam had nowhere to go but up in pressure.',
    fix: () => 'Put Burner control back on Automatic, and let it follow the plant.',
    recovery: [
      { label: 'Burner follows the plant', value: (r) => (r.inputs.burnerMode === 'auto' ? 'automatic' : 'manual'), ok: (r) => r.inputs.burnerMode === 'auto' },
      fullSteam(3000),
      { label: 'Pressure steady', value: READ.pressure, ok: (r) => r.trip === null && r.pressureBarG <= r.inputs.pressureSetBarG + 0.1 },
      switchesWorking,
    ],
    provenanceIds: ['asme_i', 'api520'],
  },
  {
    id: 'b101-perfect-needles',
    caseNumber: 'CASE 06',
    title: 'Every needle is perfect',
    headline: 'The inspector looked round for one minute and shut it down.',
    summary: (r) =>
      `Pressure, ${READ.pressure(r)}. Steam, ${READ.steam(r)}. Water at ${READ.level(r)}. The manager is furious: the best numbers all year, and an inspector will not let it run. What did the inspector see?`,
    focusPartId: 'steam_drum',
    faultyInput: { reliefBlockedPct: 100 },
    fixInput: { reliefBlockedPct: 0 },
    clues: [
      { id: 'c1', title: 'Look past the needles', targetPartId: 'pressure_gauge', detail: () => 'A needle tells you how today is going. It cannot tell you what will happen on the day the pressure runs away.' },
      { id: 'c2', title: 'Is the steel suffering?', targetPartId: 'furnace_tubes', detail: (r) => `No. It is at ${READ.metal(r)}, and it can take ${READ.steelLimit(r)}.` },
      { id: 'c3', title: 'Ask the last guard', targetPartId: 'relief_valve', detail: (r, b) => `If the pressure ran away tonight, this valve could let out ${READ.reliefCanPass(r)}. It was built to let out ${READ.reliefCanPass(b)}.` },
    ],
    suspects: [
      { id: 'steel', label: 'The tubes are secretly overheating', correct: false, ruledOut: {
        says: (r) => `That would be a good catch, because no needle shows it. But the steel is at ${READ.metal(r)}. It is perfectly happy.`,
        holds: (r, b) => r.tubeMetalC < b.tubeMetalC + 20, ifGuilty: { scaleMm: 1.5 } } },
      { id: 'relief', label: 'The relief valve is blocked', correct: true },
      { id: 'water', label: 'The water is about to run out', correct: false, ruledOut: {
        says: (r) => `The glass reads ${READ.level(r)}, and the pumps are keeping up with room to spare.`,
        holds: (r) => r.minutesToLowWater === null, ifGuilty: { feedwaterAvailPct: 35 } } },
    ],
    culprit: 'The relief valve is blocked',
    diagnosis: (r) => `A relief valve does nothing on a good day, so nobody notices when it can no longer do anything. This one can pass ${READ.reliefCanPass(r)}. One stuck burner and one failed switch, and nothing is left between this drum and an explosion.`,
    fix: () => 'Shut down and clear it: take Relief valve blocked back to nothing. Then test it on a date, not on a feeling.',
    recovery: [
      { label: 'Relief valve can empty the boiler', value: READ.reliefCanPass, ok: (r) => r.reliefCapacityKgH >= 13000 },
      fullSteam(10000),
      switchesWorking,
    ],
    provenanceIds: ['api520', 'asme_i'],
  },
];
