/** The decanter's quiz. `DECANTER_QUIZ_ANSWERS` proves each correct option against the solver (scripts/validate-decanter.ts). */
import type { LabQuizItem } from '@/lib/arena/labGuide';
import type { DecanterInput, DecanterResult } from '@/lib/decanter/schema';
import { DECANTER_SPEC } from '@/lib/decanter/solver';
import { SAY, decanterAt } from './say';

const base = decanterAt();
const SETUPS = {
  halfDrops: { dropletMicron: 90 },
  blocked: { plateFoulingPct: 100 },
  cold: { tempC: 25 },
  open: { levelValve: 'stuck_open' },
  soapy: { soapPpm: 5000 },
  lowLine: { soapPpm: 5000, interfaceSetPct: 15 },
} satisfies Record<string, Partial<DecanterInput>>;
const half = decanterAt(SETUPS.halfDrops);
const blocked = decanterAt(SETUPS.blocked);
const cold = decanterAt(SETUPS.cold);
const open = decanterAt(SETUPS.open);
const soapy = decanterAt(SETUPS.soapy);
const lowLine = decanterAt(SETUPS.lowLine);

export const DECANTER_QUIZ: Array<LabQuizItem<DecanterInput>> = [
  {
    id: 'half_the_drop',
    topic: 'Falling drops',
    question: 'Rough pumping upstream halves the width of the glycerol drops. How fast do they fall now?',
    setupLabel: `Drops cut from ${SAY.dropWidth(base)} to ${SAY.dropWidth(half)}`,
    setupInput: SETUPS.halfDrops,
    options: [
      { id: 'a', label: 'Half as fast' },
      { id: 'b', label: 'A quarter as fast' },
      { id: 'c', label: 'The same: size does not matter' },
      { id: 'd', label: 'Faster: small drops slip through more easily' },
    ],
    correctOptionId: 'b',
    explanation: `Half the width means a quarter of the speed: ${SAY.fall(base)} becomes ${SAY.fall(half)}. Doubling the time in the tank would not make up for it. A gentle pump upstream is worth more than a tank twice the size.`,
    provenanceIds: ['stokes'],
    focusPartId: 'inlet_diverter',
  },
  {
    id: 'blocked_plates',
    topic: 'Plate pack',
    question: 'The plate pack is completely blocked, and the flow is unchanged. What happens to the fuel?',
    setupLabel: `Plate pack ${SAY.blocked(blocked)} blocked`,
    setupInput: SETUPS.blocked,
    options: [
      { id: 'a', label: 'It stops flowing' },
      { id: 'b', label: 'Nothing: the plates only guide the flow' },
      { id: 'c', label: 'It fails, carrying fine glycerol drops' },
      { id: 'd', label: 'It fails, because the cloudy band rises to the weir' },
    ],
    correctOptionId: 'c',
    explanation: `The cloudy band has not moved. But without the plates a drop must fall ${SAY.room(blocked)} instead of ${SAY.plateGap()}. The finest ones run out of time and go over the weir, and the fuel ends at ${SAY.fuel(blocked)}.`,
    provenanceIds: ['plates'],
    focusPartId: 'plate_pack',
  },
  {
    id: 'cold_morning',
    topic: 'Temperature',
    question: `The feed arrives at ${SAY.temp(cold)} instead of ${SAY.temp(base)}. Why does the split get worse?`,
    setupLabel: `Feed at ${SAY.temp(cold)}`,
    setupInput: SETUPS.cold,
    options: [
      { id: 'a', label: 'Cold fuel is thicker, so drops fall more slowly' },
      { id: 'b', label: 'Cold glycerol becomes lighter than fuel' },
      { id: 'c', label: 'The tank holds less liquid' },
      { id: 'd', label: 'The glycerol valve closes in the cold' },
    ],
    correctOptionId: 'a',
    explanation: `Glycerol is still the heavier liquid, by almost the same amount. But the fuel is about twice as thick, so a typical drop sinks at ${SAY.fall(cold)} instead of ${SAY.fall(base)}.`,
    provenanceIds: ['properties', 'stokes'],
    focusPartId: 'ti101',
  },
  {
    id: 'valve_open',
    topic: 'Holding the line',
    question: 'The glycerol valve sticks wide open. Which product is ruined?',
    setupLabel: 'Glycerol valve stuck open',
    setupInput: SETUPS.open,
    options: [
      { id: 'a', label: 'The fuel, with glycerol in it' },
      { id: 'b', label: 'The glycerol, with fuel in it' },
      { id: 'c', label: 'Neither: the weir protects both' },
      { id: 'd', label: 'Both of them' },
    ],
    correctOptionId: 'b',
    explanation: `The glycerol layer drains away and the bottom outlet starts drinking fuel, ${SAY.fuelLost(open)} of it. What goes over the weir is cleaner than before. That is how this fault hides: everyone is checking the fuel.`,
    provenanceIds: ['interface_control'],
    focusPartId: 'lv101',
  },
  {
    id: 'honest_reading',
    topic: 'Reading the tank',
    question: `Soap has got into the feed, and the fuel is failing at ${SAY.fuel(soapy)}. Nothing has tripped. Which reading would have warned you?`,
    setupLabel: `Soap at ${SAY.soap(soapy)}`,
    setupInput: SETUPS.soapy,
    options: [
      { id: 'a', label: 'The level gauge' },
      { id: 'b', label: 'The feed flow' },
      { id: 'c', label: 'The temperature' },
      { id: 'd', label: 'The room between the cloudy band and the weir' },
    ],
    correctOptionId: 'd',
    explanation: `The gauge still says ${SAY.line(soapy)}. Flow and temperature have not moved. But the cloudy band has grown from ${SAY.cloud(base)} to ${SAY.cloud(soapy)}, and the room above it has shrunk from ${SAY.room(base)} to ${SAY.room(soapy)}. Less room is less time, and the fine drops ride out.`,
    provenanceIds: ['dispersion_band', 'soap'],
    focusPartId: 'emulsion_band',
  },
  {
    id: 'price_of_low',
    topic: 'Choosing the line',
    question: `Same soap. Someone lowers the line from ${SAY.lineSet(base)} to ${SAY.lineSet(lowLine)}, and the fuel passes again. What did it cost?`,
    setupLabel: `Soap at ${SAY.soap(lowLine)}, line at ${SAY.lineSet(lowLine)}`,
    setupInput: SETUPS.lowLine,
    options: [
      { id: 'a', label: 'Nothing. It is a free fix' },
      { id: 'b', label: 'Time: the fuel now has less of it to settle' },
      { id: 'c', label: 'Fuel: some of it now leaves with the glycerol' },
      { id: 'd', label: 'Glycerol: more of it now leaves with the fuel' },
    ],
    correctOptionId: 'c',
    explanation: `The fuel above got more room and more time, so it passes at ${SAY.fuel(lowLine)}. But the cloudy band also hangs below the line, and now it reaches the outlet in the floor. ${SAY.fuelLost(lowLine)} of good fuel leaves with the glycerol.`,
    provenanceIds: ['dispersion_band', 'interface_control'],
    focusPartId: 'glycerol_outlet',
  },
];

const LIMIT = DECANTER_SPEC.maxGlycerolInBiodieselPct;
const gap = (r: DecanterResult) => r.props.rhoHeavyKgM3 - r.props.rhoLightKgM3;
export const DECANTER_QUIZ_ANSWERS: Record<string, (base: DecanterResult, now: DecanterResult) => boolean> = {
  // Half the flow is the same as twice the tank: every drop gets twice the time.
  half_the_drop: (b, n) =>
    Math.abs(n.medianSettleMmS / b.medianSettleMmS - 0.25) < 1e-9 && decanterAt({ dropletMicron: 90, feedFlowM3h: b.inputs.feedFlowM3h / 2 }).glycerolInBiodieselPct > LIMIT,
  blocked_plates: (b, n) =>
    n.regime === 'off_spec' && Math.abs(n.streams.light.volM3h / b.streams.light.volM3h - 1) < 0.05 && n.bandTopM === b.bandTopM && n.clearLightM > 0.45,
  cold_morning: (b, n) => {
    const thicker = n.props.muLightPaS / b.props.muLightPaS;
    return n.glycerolInBiodieselPct > LIMIT && Math.abs(gap(n) / gap(b) - 1) < 0.03 && thicker > 1.7 && thicker < 2.3 && Math.abs(n.valveOpeningPct - b.valveOpeningPct) < 1;
  },
  valve_open: (b, n) => n.biodieselInGlycerolPct > 50 && n.glycerolInBiodieselPct < b.glycerolInBiodieselPct,
  honest_reading: (b, n) =>
    n.glycerolInBiodieselPct > LIMIT && n.interfacePct === b.interfacePct && n.clearLightM < b.clearLightM / 2 && n.residenceLightMin < b.residenceLightMin / 2 && !n.warnings.some((w) => w.severity === 'critical'),
  price_of_low: (_, n) =>
    n.glycerolInBiodieselPct <= LIMIT && n.biodieselInGlycerolPct > DECANTER_SPEC.maxBiodieselInGlycerolPct && n.residenceLightMin > decanterAt(SETUPS.soapy).residenceLightMin && n.emulsionToHeavy > 0,
};
