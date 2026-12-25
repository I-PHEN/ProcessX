/**
 * G-101, a two-pole, 50 Hz generator of 47 MVA: the one in the power station, on its own. Round-rotor theory: the magnet's
 * voltage behind one reactance, tied to a grid that never moves. Heating follows the current squared and what the air can
 * carry away. Pure TypeScript.
 */
import type { GeneratorInput, GeneratorResult, GeneratorTrip, GeneratorWarning } from './schema';

export const G101 = {
  ratedMVA: 47,
  ratedMW: 40,
  kV: 11,
  hz: 50,
  rpm: 3000,
  /** Synchronous reactance, per unit: 1.0 to 2.3 for round rotors (Kundur, table 4.2). */
  xd: 1.7,
  /** Reactance in the first moments of a slip, per unit (subtransient, with the line). */
  xSlip: 0.32,
  /** Losses at the design point, kW: friction and fans, iron, stator copper, magnet copper. */
  fixedKW: 330, ironKW: 150, coilKW: 190, magnetKW: 130,
  /** Warming above the cooling water at the design point, °C. */
  airRiseC: 14, coilRiseC: 48, magnetRiseC: 52,
  /** Class F insulation run to class B limits (IEC 60034-1). */
  coilAlarmC: 115, coilTripC: 130, magnetAlarmC: 120, magnetTripC: 140,
  leanAlarmDeg: 62,
} as const;

const RATED_P = G101.ratedMW / G101.ratedMVA;
const RATED_Q = Math.sqrt(1 - RATED_P ** 2);
/** The magnet's voltage at the design point, per unit. */
const E0 = Math.hypot(1 + RATED_Q * G101.xd, RATED_P * G101.xd);
export const ratedKA = G101.ratedMVA / (Math.sqrt(3) * G101.kV);

/** The magnet's own voltage: it rises with the field, and ever less as the iron fills up. */
export function magnetPu(fieldPct: number, shortedPct: number): number {
  const f = (fieldPct / 100) * (1 - shortedPct / 100);
  const sat = (x: number) => x / (1 + 0.06 * x ** 3);
  return (E0 * sat(f)) / sat(1);
}

export function solveGenerator(input: GeneratorInput): GeneratorResult {
  const e = magnetPu(input.fieldPct, input.shortedPct);
  const { xd } = G101;
  const closed = input.breaker === 'closed';
  const mech = Math.max(0, input.shaftMW - G101.fixedKW / 1000);
  const p = mech / G101.ratedMVA;
  const grip = e / xd;
  const slips = closed && p >= grip;
  const lean = closed ? (slips ? 180 : (Math.asin(Math.min(1, p / grip)) * 180) / Math.PI) : 0;
  const q = closed && !slips ? (e * Math.cos((lean * Math.PI) / 180) - 1) / xd : 0;
  const i = closed && !slips ? Math.hypot(p, q) : 0;

  const warnings: GeneratorWarning[] = [];
  const warn = (code: GeneratorWarning['code'], severity: GeneratorWarning['severity'], message: string) => warnings.push({ code, severity, message });
  let trip: GeneratorTrip | null = null;

  // Heat: what the air picks up on its way round, then what the copper needs above the air.
  const coilKW = G101.coilKW * i ** 2;
  const field = input.fieldPct / 100;
  const magnetKW = G101.magnetKW * field ** 2 * (1 - input.shortedPct / 100);
  const inside = G101.fixedKW + G101.ironKW + coilKW + magnetKW;
  const design = G101.fixedKW + G101.ironKW + G101.coilKW + G101.magnetKW;
  const air = input.coolantC + (G101.airRiseC * (inside / design)) / (input.coolingPct / 100) ** 0.8;
  const breath = Math.max(0.12, 1 - input.dustPct / 100) ** 0.7;
  const coilC = air + (G101.coilRiseC * i ** 2) / breath;
  // Shorted turns heat one side of the magnet: the good turns carry the same current in less room to cool.
  const magnetC = air + (G101.magnetRiseC * field ** 2 * (1 + input.shortedPct / 60)) / breath;

  const slipKA = slips ? ((e + 1) / G101.xSlip) * ratedKA * 0.62 : 0;
  if (slips) {
    trip = 'slip';
    warn('POLE_SLIP', 'critical', `The magnet could hold ${(grip * G101.ratedMVA).toFixed(0)} MW and was asked for ${mech.toFixed(0)}. It has lost its grip on the grid and slipped.`);
  } else if (!closed && input.shaftMW > 6) {
    trip = 'unloaded';
    warn('SWITCH_OPEN', 'critical', 'The switch to the grid is open while the turbine is pushing. With nothing to hold it, the shaft was stopped by its own overspeed trip.');
  } else if (!closed) warn('SWITCH_OPEN', 'info', 'The switch is open: voltage at the terminals, and no current.');
  if (!trip && coilC >= G101.coilTripC) {
    trip = 'coils';
    warn('COILS_TRIP', 'critical', `The copper coils reached ${coilC.toFixed(0)} °C. Their insulation cooks above ${G101.coilTripC}, so the generator has shut itself down.`);
  } else if (!trip && coilC >= G101.coilAlarmC) warn('COILS_HOT', 'warning', `The copper coils are at ${coilC.toFixed(0)} °C. Their insulation ages twice as fast for every ten degrees.`);
  if (!trip && magnetC >= G101.magnetTripC) {
    trip = 'magnet';
    warn('MAGNET_TRIP', 'critical', `The magnet's own coil reached ${magnetC.toFixed(0)} °C and the generator has shut itself down.`);
  } else if (!trip && magnetC >= G101.magnetAlarmC) warn('MAGNET_HOT', 'warning', `The magnet's own coil is at ${magnetC.toFixed(0)} °C.`);
  if (!trip && closed && lean >= G101.leanAlarmDeg) warn('LEANING', 'warning', `The magnet leans ${lean.toFixed(0)} degrees ahead of the grid. At ninety it lets go.`);
  if (!trip && closed && i > 1.03) warn('OVERLOAD', 'warning', `The coils carry ${(100 * i).toFixed(0)} % of the current they were built for.`);
  if (input.shortedPct >= 6) warn('SHORTED', 'warning', 'Some turns of the magnet’s coil touch each other. It needs more current for the same pull, and it warms up on one side.');
  if (input.dustPct >= 35) warn('DUST', 'warning', 'Dust is blocking the air passages. The copper cannot get rid of its heat.');
  if (!trip && closed && q < -0.12) warn('UNDER_FIELD', 'info', 'The field is low, so the generator leans on the grid to keep itself magnetised.');

  const stopped = trip !== null;
  const out = stopped ? 0 : closed ? Math.max(0, mech - (G101.ironKW + coilKW + magnetKW) / 1000) : 0;
  const lossKW = stopped ? 0 : inside;
  return {
    inputs: input,
    regime: stopped ? 'tripped' : !closed ? 'open' : lean >= G101.leanAlarmDeg ? 'leaning' : 'running',
    trip,
    powerMW: out,
    supportMVAr: stopped ? 0 : q * G101.ratedMVA,
    leanDeg: lean,
    gripMW: grip * G101.ratedMVA,
    sparePct: mech > 0 ? Math.max(0, 100 * (grip / p - 1)) : 999,
    currentKA: stopped ? 0 : i * ratedKA,
    slipKA,
    terminalKV: stopped ? 0 : closed ? G101.kV : G101.kV * Math.min(1.35, e / 1.55),
    coilC, magnetC, lossKW,
    efficiencyPct: stopped || !closed ? 0 : (100 * out) / input.shaftMW,
    rpm: stopped ? 0 : G101.rpm,
    warnings,
  };
}

/** Power it sends against how far the magnet leans, for the chart: the curve everybody who runs one carries in their head. */
export const leanCurve = (input: GeneratorInput, n = 45): Array<{ deg: number; mw: number }> => {
  const grip = (magnetPu(input.fieldPct, input.shortedPct) / G101.xd) * G101.ratedMVA;
  return Array.from({ length: n + 1 }, (_, i) => ({ deg: (180 * i) / n, mw: grip * Math.sin((Math.PI * i) / n) }));
};
