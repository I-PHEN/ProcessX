/**
 * Six compressors that somebody else upset. The student reads the clues, names the culprit among three
 * suspects, and puts it right. Text that quotes a number is a function of the machine as it was found
 * (`seen`) and the healthy one (`well`), so it cannot drift from the solver. `validate:compressor` and
 * `validate:fix` check every reading, every ruling out and every repair.
 */
import type { CompressorInput, CompressorResult } from '@/lib/compressor/schema';
import type { RecoveryRow } from '@/lib/fix/types';
import { READ } from './readings';

type Say = (seen: CompressorResult, well: CompressorResult) => string;

export type CompressorSuspect = { id: string; label: string } & (
  | { correct: true }
  | { correct: false; says: Say; holds: (seen: CompressorResult, well: CompressorResult) => boolean; ifGuilty: Partial<CompressorInput>; /** Where to look, when the whole machine is in uproar and only one part can say. */ at?: string }
);

export interface CompressorFaultCase {
  id: string;
  title: string;
  headline: string;
  summary: Say;
  faultyInput: Partial<CompressorInput>;
  /** One repair that works. */
  fixInput: Partial<CompressorInput>;
  suspects: CompressorSuspect[];
  diagnosis: Say;
  fix: Say;
  /** Something worth noticing at a part, besides its reading. */
  finds: Record<string, Say>;
  recovery: Array<RecoveryRow<CompressorResult>>;
  provenanceIds: string[];
}

const gasBack = (tph: number): RecoveryRow<CompressorResult> => ({ label: 'The pipeline gets its gas', value: READ.delivered, ok: (r) => r.deliveredTph >= tph });
const steady: RecoveryRow<CompressorResult> = { label: 'The gas runs one way', value: (r) => (r.surge ? 'surging' : r.trip ? 'stopped' : 'yes'), ok: (r) => r.surge === null && r.trip === null };
const onWatch: RecoveryRow<CompressorResult> = { label: 'Recycle valve on automatic', value: (r) => (r.inputs.recycleMode === 'auto' ? 'yes' : 'held by hand'), ok: (r) => r.inputs.recycleMode === 'auto' };
const same = (a: number, b: number, share = 0.05) => Math.abs(a / b - 1) < share;

export const COMPRESSOR_FAULT_CASES: CompressorFaultCase[] = [
  {
    id: 'k101-banging',
    title: 'The night it started banging',
    headline: 'The floor shakes about once a second. Nobody touched anything.',
    summary: (r, b) =>
      `At two in the morning a customer shut their valve, and the pipeline filled up from ${READ.line(b)} to ${READ.line(r)}. That happens. But this time the whole machine began to bang, ${READ.blows(r)}. The night shift swears nobody touched the compressor.`,
    faultyInput: { linePressureBar: 74, recycleMode: 'manual' },
    fixInput: { recycleMode: 'auto' },
    suspects: [
      { id: 'strainer', label: 'The strainer is blocked and starving it', correct: false, at: 'strainer', ifGuilty: { linePressureBar: 74, recycleMode: 'manual', strainerPct: 75 },
        says: (r) => `It would starve the wheels, and that is a good thought. But the strainer costs ${READ.strainer(r)}, the same as on any good day.`,
        holds: (r, b) => Math.abs(r.strainerDropBar - b.strainerDropBar) < 0.15 },
      { id: 'speed', label: 'The shaft has slowed down', correct: false, at: 'shaft', ifGuilty: { linePressureBar: 74, recycleMode: 'manual', speedRpm: 10800 },
        says: (r) => `A slow shaft cannot hold the gas. But this one is still doing ${READ.speed(r)}.`,
        holds: (r, b) => same(r.speedRpm, b.speedRpm) },
      { id: 'held', label: 'The recycle valve was left on hand, shut', correct: true },
    ],
    diagnosis: (r) => `A full pipeline takes less gas, so the wheels ran short. On any other night the recycle would have opened and fed them. But someone had put it on hand, at ${READ.recycleOpen(r)}, and forgotten. The night shift is right: nobody touched anything. That was the trouble.`,
    fix: () => 'Put Recycle valve back on Automatic. Then find out who took it off, and why.',
    finds: {
      recycle_valve: () => 'A paper tag hangs on it: "Closed by hand for a test. Will put back." There is no date.',
      bearings: () => 'The ring at the end of the shaft is taking the blows. It was built to lean, not to be hammered.',
      check_valve: () => 'Its yellow arm lifts and drops with every bang.',
    },
    recovery: [steady, onWatch, gasBack(95)],
    provenanceIds: ['greitzer', 'asc_line'],
  },
  {
    id: 'k101-soft',
    title: 'Soft since Tuesday',
    headline: 'It opened on Monday, looked perfect, and has been weak since Tuesday.',
    summary: (r, b) =>
      `The machine was inspected on Monday: spotless. On Tuesday the gas to the pipeline fell from ${READ.delivered(b)} to ${READ.delivered(r)}, and it has stayed there. No alarm, no noise. The manager wants it opened up again.`,
    faultyInput: { hydrogenPct: 12 },
    fixInput: { hydrogenPct: 0 },
    suspects: [
      { id: 'light', label: 'The gas itself has got lighter', correct: true },
      { id: 'dirt', label: 'The wheels have caked up with dirt', correct: false, ifGuilty: { foulingPct: 90 },
        says: (r) => `In one night, after an inspection? They were opened and looked at: ${READ.dirt(r)} dirt. Three clean wheels, and a day of gas lost to see them.`,
        holds: (r) => r.inputs.foulingPct === 0 },
      { id: 'speed', label: 'The motor is turning too slowly', correct: false, ifGuilty: { speedRpm: 11000 },
        says: (r) => `The shaft does ${READ.speed(r)}, exactly what it was told to do.`,
        holds: (r, b) => same(r.speedRpm, b.speedRpm) },
    ],
    diagnosis: (r, b) => `On Tuesday a plant upstream began to blend in hydrogen. The gas went from ${READ.weight(b)} of the weight of air to ${READ.weight(r)}. The wheels throw it just as hard, but a light gas makes less pressure from the same throw. The machine never had a fault at all.`,
    fix: () => 'Call the plant upstream and bring Hydrogen blended in back to nothing, or agree on a limit both of you can live with.',
    finds: {
      gas_analyser: () => 'Its screen has been showing the answer since Tuesday. Nobody walks past here.',
      motor: () => 'It is loafing. Light gas is less work.',
    },
    recovery: [gasBack(150), { label: 'Gas as heavy as it should be', value: (r) => `${READ.weight(r)} of air`, ok: (r) => r.gasMw > 17.9 }, steady, onWatch],
    provenanceIds: ['srk', 'mg_map'],
  },
  {
    id: 'k101-thief',
    title: 'Who is stealing the gas?',
    headline: 'The motor is working as hard as ever. Far too much of the gas never arrives.',
    summary: (r, b) =>
      `The pipeline is getting ${READ.delivered(r)} instead of ${READ.delivered(b)}. The motor has not eased off: it is at ${READ.load(r)}. People are walking the pipe with leak detectors and finding nothing. So where is it going?`,
    faultyInput: { recycleMode: 'manual', recycleManualPct: 45 },
    fixInput: { recycleMode: 'auto' },
    suspects: [
      { id: 'outlet', label: 'The outlet valve has drifted shut', correct: false, ifGuilty: { valvePct: 20 },
        says: (r) => `It stands at ${READ.outlet(r)}, right where it was left.`,
        holds: (r, b) => r.inputs.valvePct === b.inputs.valvePct },
      { id: 'stuck_open', label: 'The recycle valve is standing open', correct: true },
      { id: 'strainer', label: 'The strainer is blocked', correct: false, ifGuilty: { strainerPct: 78 },
        says: (r) => `Then less gas would go in. But the strainer takes only ${READ.strainer(r)}, and the wheels are getting all the gas they want.`,
        holds: (r, b) => Math.abs(r.strainerDropBar - b.strainerDropBar) < 0.15 },
    ],
    diagnosis: (r) => `Nobody stole anything. ${READ.goesRound(r)} goes out, over the top and straight back in. The recycle valve is held open by hand at ${READ.recycleOpen(r)}. It is not dangerous. It is just a motor working day and night to blow its own gas in a circle.`,
    fix: () => 'Put Recycle valve back on Automatic. With this much flow it will close by itself.',
    finds: {
      flow_meter: (r, b) => `More gas than usual goes in here: ${READ.through(r)}, against ${READ.through(b)}. So it is not lost on the way in.`,
      recycle_valve: () => 'You can hear it from the ladder. Gas is hissing through.',
    },
    recovery: [gasBack(150), { label: 'Nothing goes round in circles', value: READ.goesRound, ok: (r) => r.recycleTph < 1 }, onWatch, steady],
    provenanceIds: ['mass_balance', 'asc_line'],
  },
  {
    id: 'k101-breath',
    title: 'Short of breath',
    headline: 'A little less gas every day for two weeks.',
    summary: (r, b) =>
      `New pipe was welded in upstream two weeks ago. Since then the compressor has lost a little every day. It is down to ${READ.delivered(r)} from ${READ.delivered(b)}. The supplier says the gas leaves them at ${READ.supply(r)}, the same as always, and is getting tired of the phone calls.`,
    faultyInput: { strainerPct: 75 },
    fixInput: { strainerPct: 0 },
    suspects: [
      { id: 'supply', label: 'The supplier is sending it at low pressure', correct: false, ifGuilty: { suctionPressureBar: 32.3 },
        says: (r) => `Low pressure at the wheels, yes. But the strainer in between is eating ${READ.strainer(r)}. The supplier was telling the truth.`,
        holds: (r, b) => r.strainerDropBar > b.strainerDropBar + 1 },
      { id: 'hot', label: 'The gas is arriving hot', correct: false, ifGuilty: { suctionTempC: 58 },
        says: (r) => `Hot gas would do this. But then it would leave hotter too, and it leaves at ${READ.hot(r)}, as it should.`,
        holds: (r, b) => Math.abs(r.dischargeTempC - b.dischargeTempC) < 6 },
      { id: 'strainer', label: 'The strainer is filling with dirt', correct: true },
    ],
    diagnosis: (r) => `Welding leaves scale and rust inside a new pipe, and the gas brings it here. The basket is doing its job. It is also choking the machine: ${READ.strainer(r)} gone before the wheels see any gas. At ${READ.strainerLimit(r)} the basket folds, and the wheels get the lot.`,
    fix: () => 'Stop, vent and clean it: take Strainer blocked back to nothing. Do it before the basket decides for you.',
    finds: {
      strainer: () => 'The cone is brown with rust and little beads of weld.',
      seals: () => 'The pressure at the inlet is low. So is it leaving the supplier low, or losing it on the way?',
    },
    recovery: [gasBack(150), { label: 'Strainer clear', value: READ.strainer, ok: (r) => r.strainerDropBar < 0.6 }, steady, onWatch],
    provenanceIds: ['strainer', 'polytropic'],
  },
  {
    id: 'k101-lazy',
    title: 'Good gas, clean strainer, weak machine',
    headline: 'Everyone has checked the gas. Nobody has checked the machine.',
    summary: (r, b) =>
      `It has been fading for a year, too slowly for anyone to notice. Today it sends ${READ.delivered(r)}. A year ago it was ${READ.delivered(b)}, at the same speed, with the same outlet. The filters upstream were skipped twice last winter to save money.`,
    faultyInput: { foulingPct: 90 },
    fixInput: { foulingPct: 0 },
    suspects: [
      { id: 'light', label: 'The gas has got lighter', correct: false, ifGuilty: { hydrogenPct: 11 },
        says: (r) => `It still weighs ${READ.weight(r)} of what air does. The gas is what it always was.`,
        holds: (r, b) => same(r.gasMw, b.gasMw, 0.01) },
      { id: 'dirt', label: 'The wheels are caked with dirt', correct: true },
      { id: 'strainer', label: 'The strainer is blocked', correct: false, ifGuilty: { strainerPct: 74 },
        says: (r) => `It costs ${READ.strainer(r)}. That is a clean strainer.`,
        holds: (r, b) => Math.abs(r.strainerDropBar - b.strainerDropBar) < 0.15 },
    ],
    diagnosis: (r, b) => `Fine, oily dust slipped past the filters and baked on to the blades. The passages are rough and narrow now. Of all the power that goes in, ${READ.efficiency(r)} comes out as pressure. It used to be ${READ.efficiency(b)}. Nobody saw it go, because it went one gram at a time.`,
    fix: () => 'Open it and clean the wheels: take Dirt on the wheels down to nothing. Then put the filters back on the calendar.',
    finds: {
      impellers: () => 'The brass has gone brown. You can write your name on it.',
      gas_analyser: () => 'Same gas as last year, to the last figure.',
    },
    recovery: [gasBack(150), { label: 'Power well spent', value: READ.efficiency, ok: (r) => r.efficiencyPct > 78 }, steady, onWatch],
    provenanceIds: ['fouling', 'energy_balance'],
  },
  {
    id: 'k101-record',
    title: 'The best day it ever had',
    headline: 'Record gas. Champagne in the office. A smell of hot varnish in the hall.',
    summary: (r, b) =>
      `The compressor sent ${READ.delivered(r)} today, a record. It normally sends ${READ.delivered(b)}. The office is celebrating. The electrician isn't: the motor is at ${READ.load(r)} of what it was built for, and at ${READ.tripsAt(r)} it will throw itself off the line.`,
    faultyInput: { heaviesPct: 25 },
    fixInput: { heaviesPct: 10 },
    suspects: [
      { id: 'heavy', label: 'The gas has got heavier', correct: true },
      { id: 'pressure', label: 'The gas is arriving at higher pressure', correct: false, ifGuilty: { suctionPressureBar: 40 },
        says: (r) => `That would do it: more gas in every turn. But at the inlet it reads ${READ.inlet(r)}, the same as ever.`,
        holds: (r, b) => same(r.suctionBar, b.suctionBar, 0.02) },
      { id: 'cold', label: 'The gas is arriving ice cold', correct: false, ifGuilty: { suctionTempC: 0 },
        says: (r) => `Cold gas is dense, and that would load the motor. But then it would leave cooler, and it leaves at ${READ.hot(r)}.`,
        holds: (r, b) => Math.abs(r.dischargeTempC - b.dischargeTempC) < 6 },
    ],
    diagnosis: (r, b) => `The gas plant upstream stopped taking the ethane and propane out. Heavier gas, ${READ.weight(r)} of the weight of air instead of ${READ.weight(b)}, so every turn of the wheels moves more of it. That is the record. It is also the smell.`,
    fix: (_, b) => `Ask the gas plant to do its job, and bring Ethane and propane back to ${READ.heavies(b)}. If they cannot do it today, slow the shaft down first.`,
    finds: {
      motor: () => 'Hot varnish. That smell is the insulation getting old in a hurry.',
      gas_analyser: () => 'The needle has not been this high since the machine was built.',
    },
    recovery: [{ label: 'Motor within its rating', value: READ.load, ok: (r) => r.motorLoadPct > 0 && r.motorLoadPct <= 95 }, { label: 'Gas as heavy as it should be', value: (r) => `${READ.weight(r)} of air`, ok: (r) => r.gasMw < 18.8 }, gasBack(150), steady],
    provenanceIds: ['srk', 'energy_balance'],
  },
];
