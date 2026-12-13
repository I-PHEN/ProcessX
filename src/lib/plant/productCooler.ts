/**
 * E-104 product cooler: S-5 leaves T-101's reboiler near its bubble point (about 99 °C at the
 * base case) and must be cooled before it reaches atmospheric tank T-102. E-104 is a small
 * shell-and-tube cooler, product on the shell side and cooling water in the tubes.
 *
 * Control is the way product coolers are usually run: cooling water flows at its design rate
 * (throttling it would send hot, scaling water back at low loads), and TIC-104 holds the product
 * temperature by opening TV-104 on a bypass round the exchanger. The cooled and bypassed streams
 * mix downstream. When TV-104 is shut and the product is still above set point, the cooler is at
 * its limit and the product runs hot.
 *
 * Steady state, because the exchanger settles in seconds against tank hold-ups of tens of
 * minutes: rating by ε–NTU for counter-current flow (Incropera, eq. 11.29a), with the overall
 * coefficient from the clean coefficient plus a fouling resistance.
 */

import type { PlantStream } from './schema';

export const E104 = {
  tag: 'E-104',
  /** Outside tube area: 250 tubes of 19.05 mm × 2.0 m. */
  areaM2: 30,
  /** Clean overall coefficient for water/aqueous-glycol service (W/m²K). */
  uCleanWm2K: 900,
  /** Design fouling resistance, cooling water side plus product (m²K/W). */
  foulingM2KW: 0.0002,
  /** Design cooling water flow (kg/s): 3" line at about 2.6 m/s. */
  cwDesignKgS: 17,
  cpWaterKJkgK: 4.18,
} as const;

/** Liquid heat capacities near 60 °C (kJ/kg·K), mixed by mass. */
const CP = { po: 2.05, meoh: 2.6, h2o: 4.18, pg: 2.6 } as const;
const MW = { po: 58.08, meoh: 32.042, h2o: 18.015, pg: 76.095 } as const;

export function liquidCpKJkgK(stream: Pick<PlantStream, 'moleFrac'>): number {
  let mass = 0;
  let heat = 0;
  for (const k of ['po', 'meoh', 'h2o', 'pg'] as const) {
    const m = stream.moleFrac[k] * MW[k];
    mass += m;
    heat += m * CP[k];
  }
  return mass > 0 ? heat / mass : 4.18;
}

export interface CoolerInputs {
  hotKgH: number;
  hotInC: number;
  cpHotKJkgK: number;
  cwInC: number;
  setPointC: number;
  /** Cooling water supply in service (false: lost, nothing flows). */
  cwAvailable: boolean;
}

/** E-104 on the baseline plant: S-5 at 99 °C, cooling water at 18 °C, product held at 40 °C. */
export const DEFAULT_COOLER_INPUTS: CoolerInputs = {
  hotKgH: 9233,
  hotInC: 99,
  cpHotKJkgK: 3.64,
  cwInC: 18,
  setPointC: 40,
  cwAvailable: true,
};

export interface CoolerResult {
  /** Mixed product temperature to T-102. */
  hotOutC: number;
  /** Product temperature leaving the exchanger itself. */
  exchangerOutC: number;
  cwOutC: number;
  cwKgS: number;
  dutyKW: number;
  /** Share of the product through the exchanger (0-1). */
  throughFrac: number;
  /** TV-104 bypass opening (%), linear installed. */
  valvePct: number;
  /** TIC-104 cannot reach its set point with the bypass shut. */
  saturated: boolean;
  uaKWK: number;
  effectiveness: number;
  ntu: number;
}

export function e104UaKWK(): number {
  const u = 1 / (1 / E104.uCleanWm2K + E104.foulingM2KW);
  return (u * E104.areaM2) / 1000;
}

/** Counter-current rating with this share of the product through the exchanger. */
export function rateE104(inp: Omit<CoolerInputs, 'setPointC'>, throughFrac: number): CoolerResult {
  const ua = e104UaKWK();
  const f = Math.max(0, Math.min(1, throughFrac));
  const cwKgS = inp.cwAvailable ? E104.cwDesignKgS : 0;
  const cHot = ((inp.hotKgH * f) / 3600) * inp.cpHotKJkgK;
  const cCold = cwKgS * E104.cpWaterKJkgK;
  const base = { cwKgS, throughFrac: f, valvePct: (1 - f) * 100, saturated: false, uaKWK: ua };
  if (cHot <= 1e-9 || cCold <= 1e-9 || inp.hotInC <= inp.cwInC) {
    return { ...base, hotOutC: inp.hotInC, exchangerOutC: inp.hotInC, cwOutC: inp.cwInC, dutyKW: 0, effectiveness: 0, ntu: 0 };
  }
  const cMin = Math.min(cHot, cCold);
  const cr = cMin / Math.max(cHot, cCold);
  const ntu = ua / cMin;
  const eff =
    Math.abs(1 - cr) < 1e-6 ? ntu / (1 + ntu) : (1 - Math.exp(-ntu * (1 - cr))) / (1 - cr * Math.exp(-ntu * (1 - cr)));
  const q = eff * cMin * (inp.hotInC - inp.cwInC);
  const cAll = (inp.hotKgH / 3600) * inp.cpHotKJkgK;
  return {
    ...base,
    hotOutC: inp.hotInC - q / cAll,
    exchangerOutC: inp.hotInC - q / cHot,
    cwOutC: inp.cwInC + q / cCold,
    dutyKW: q,
    effectiveness: eff,
    ntu,
  };
}

/** TIC-104 at steady state: the bypass opening that holds the mixed product at its set point. */
export function solveProductCooler(inp: CoolerInputs): CoolerResult {
  const all = rateE104(inp, 1);
  if (all.hotOutC > inp.setPointC) return { ...all, saturated: inp.hotInC > inp.setPointC };
  // The mixed temperature falls monotonically as more product goes through: bisect.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (rateE104(inp, mid).hotOutC > inp.setPointC) lo = mid;
    else hi = mid;
  }
  return rateE104(inp, hi);
}
