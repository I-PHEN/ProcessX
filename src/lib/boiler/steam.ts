/**
 * Saturated water and steam: IAPWS SR1-86(1992), Wagner & Pruss, J. Phys. Chem. Ref. Data 22 (1993) 783.
 * Range: triple point to critical point (0.01 to 373.946 °C). This lab uses 20 to 280 °C.
 * Pure TypeScript.
 */
const TC = 647.096;
const PC_BAR = 220.64;
const RHOC = 322;
const A = [-7.85951783, 1.84408259, -11.7866497, 22.6807411, -15.9618719, 1.80122502] as const;
const AE = [1, 1.5, 3, 3.5, 4, 7.5] as const;
const B = [1.99274064, 1.09965342, -0.510839303, -1.75493479, -45.5170352, -6.7469445e5] as const;
const BE = [1 / 3, 2 / 3, 5 / 3, 16 / 3, 43 / 3, 110 / 3] as const;
const D = [-2.0315024, -2.6830294, -5.38626492, -17.2991605, -44.7586581, -63.9201063] as const;
const DE = [2 / 6, 4 / 6, 8 / 6, 18 / 6, 37 / 6, 71 / 6] as const;

const series = (c: readonly number[], e: readonly number[], tau: number) => c.reduce((s, ci, i) => s + ci * tau ** e[i], 0);

export interface SatProps {
  tempC: number;
  /** Saturation pressure, bar absolute. */
  pBar: number;
  /** Enthalpy of water and of steam, kJ/kg. */
  hf: number;
  hg: number;
  hfg: number;
  /** Density of water and of steam, kg/m³. */
  rhoF: number;
  rhoG: number;
}

export function pSatBar(tempC: number): number {
  const T = tempC + 273.15;
  return PC_BAR * Math.exp((TC / T) * series(A, AE, 1 - T / TC));
}

/** Boiling point at a pressure (bar absolute), by Newton on ln p. */
export function tSatC(pBar: number): number {
  const target = Math.log(pBar);
  let t = 100 * pBar ** 0.25;
  for (let i = 0; i < 12; i++) {
    const f = Math.log(pSatBar(t)) - target;
    const slope = (Math.log(pSatBar(t + 0.01)) - Math.log(pSatBar(t - 0.01))) / 0.02;
    const step = f / slope;
    t -= step;
    if (Math.abs(step) < 1e-9) break;
  }
  return t;
}

export function satProps(tempC: number): SatProps {
  const T = tempC + 273.15;
  const tau = 1 - T / TC;
  const th = T / TC;
  const pBar = pSatBar(tempC);
  // dp/dT from the same equation, in kPa/K.
  const dSeries = A.reduce((s, a, i) => s + AE[i] * a * tau ** (AE[i] - 1), 0);
  const dpdT = (-(pBar * 100) / T) * (Math.log(pBar / PC_BAR) + dSeries);
  const rhoF = RHOC * (1 + series(B, BE, tau));
  const rhoG = RHOC * Math.exp(series(D, DE, tau));
  const alpha =
    -1135.905627715 - 5.65134998e-8 * th ** -19 + 2690.66631 * th + 127.287297 * th ** 4.5 - 135.003439 * th ** 5 + 0.981825814 * th ** 54.5;
  const hf = alpha + (T * dpdT) / rhoF;
  const hg = alpha + (T * dpdT) / rhoG;
  return { tempC, pBar, hf, hg, hfg: hg - hf, rhoF, rhoG };
}

/** Feedwater enthalpy: saturated liquid at its temperature plus the push up to drum pressure. */
export function feedEnthalpy(tempC: number, pBar: number): number {
  const s = satProps(tempC);
  return s.hf + (Math.max(0, pBar - s.pBar) * 100) / s.rhoF;
}
