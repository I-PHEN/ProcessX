/**
 * Water and steam for power plants: IAPWS-IF97 regions 1 (water), 2 (steam) and 4 (boiling), and the
 * IAPWS 2008 viscosity without its critical-point term. The dense region 3 is left out and refused.
 *
 * The B-101 lab keeps its own saturation equations (src/lib/boiler/steam.ts); validate:fluids compares them.
 */
import { type Amounts, type Fluid, type FluidState, OutOfRangeError, requireInRange } from './types';
import { BOUNDARY23, REGION1, REGION2, REGION2_IDEAL, REGION4, VISCOSITY0, VISCOSITY1 } from './waterCoefficients';

/** kJ/kg·K */
const R = 0.461526;
const K0 = 273.15;
/** Water stops being region 1 here, and boiling here needs region 3. */
const T13 = 350;

/** m³/kg, kJ/kg, kJ/kg·K, kJ/kg·K */
interface Props {
  v: number;
  h: number;
  s: number;
  cp: number;
}

/** From the reduced Gibbs energy and its slopes (IF97 tables 3 and 12). */
function props(tK: number, pMPa: number, pi: number, tau: number, g: number, gp: number, gt: number, gtt: number): Props {
  return {
    v: (pi * gp * R * tK) / (pMPa * 1000),
    h: tau * gt * R * tK,
    s: (tau * gt - g) * R,
    cp: -tau * tau * gtt * R,
  };
}

export function region1(tK: number, pMPa: number): Props {
  const pi = pMPa / 16.53;
  const tau = 1386 / tK;
  const a = 7.1 - pi;
  const b = tau - 1.222;
  let g = 0; let gp = 0; let gt = 0; let gtt = 0;
  for (const [i, j, n] of REGION1) {
    const t = n * a ** i * b ** j;
    g += t;
    gp -= (i * t) / a;
    gt += (j * t) / b;
    gtt += (j * (j - 1) * t) / (b * b);
  }
  return props(tK, pMPa, pi, tau, g, gp, gt, gtt);
}

export function region2(tK: number, pMPa: number): Props {
  const pi = pMPa;
  const tau = 540 / tK;
  let g = Math.log(pi); let gp = 1 / pi; let gt = 0; let gtt = 0;
  for (const [j, n] of REGION2_IDEAL) {
    const t = n * tau ** j;
    g += t;
    gt += (j * t) / tau;
    gtt += (j * (j - 1) * t) / (tau * tau);
  }
  const b = tau - 0.5;
  for (const [i, j, n] of REGION2) {
    const t = n * pi ** i * b ** j;
    g += t;
    gp += (i * t) / pi;
    gt += (j * t) / b;
    gtt += (j * (j - 1) * t) / (b * b);
  }
  return props(tK, pMPa, pi, tau, g, gp, gt, gtt);
}

const N4 = REGION4;

/** Boiling pressure, bar. IF97 eq. 30. */
export function saturationBar(tempC: number): number {
  const t = tempC + K0;
  const th = t + N4[8] / (t - N4[9]);
  const a = th * th + N4[0] * th + N4[1];
  const b = N4[2] * th * th + N4[3] * th + N4[4];
  const c = N4[5] * th * th + N4[6] * th + N4[7];
  return 10 * ((2 * c) / (-b + Math.sqrt(b * b - 4 * a * c))) ** 4;
}

/** Boiling point, °C. IF97 eq. 31. */
export function saturationC(pBar: number): number {
  const be = (pBar / 10) ** 0.25;
  const e = be * be + N4[2] * be + N4[5];
  const f = N4[0] * be * be + N4[3] * be + N4[6];
  const g = N4[1] * be * be + N4[4] * be + N4[7];
  const d = (2 * g) / (-f - Math.sqrt(f * f - 4 * e * g));
  return (N4[9] + d - Math.sqrt((N4[9] + d) ** 2 - 4 * (N4[8] + N4[9] * d))) / 2 - K0;
}

const P13 = saturationBar(T13);
const B = BOUNDARY23;

/** Lowest temperature at which IF97 region 2 holds at this pressure (above the 350 °C boiling pressure), °C. */
function steamFloorC(pBar: number): number {
  return (-B[1] + Math.sqrt(B[1] * B[1] - 4 * B[2] * (B[0] - pBar / 10))) / (2 * B[2]) - K0;
}

export function waterViscosityPaS(tempC: number, rhoKgM3: number): number {
  const t = (tempC + K0) / 647.096;
  const d = rhoKgM3 / 322;
  let bottom = 0;
  VISCOSITY0.forEach((h, i) => { bottom += h / t ** i; });
  let sum = 0;
  for (const [i, j, h] of VISCOSITY1) sum += h * (1 / t - 1) ** i * (d - 1) ** j;
  return (1e-4 * Math.sqrt(t) * Math.exp(d * sum)) / bottom;
}

const REFUSE_DENSE = (pBar: number) =>
  new OutOfRangeError(`Water at ${pBar.toFixed(0)} bar is too close to its critical point here: this model has no numbers for that dense region.`);

type Region = typeof region1;

function single(region: Region, tempC: number, pBar: number): FluidState {
  const p = region(tempC + K0, pBar / 10);
  const liquid = region === region1;
  return {
    tempC, pressureBar: pBar,
    phase: liquid ? 'liquid' : 'vapour',
    vapourFrac: liquid ? 0 : 1,
    hKJkg: p.h, sKJkgK: p.s, rhoKgM3: 1 / p.v, cpKJkgK: p.cp,
    muPaS: waterViscosityPaS(tempC, 1 / p.v),
  };
}

function boiling(pBar: number): { tempC: number; f: Props; g: Props } {
  const tempC = saturationC(pBar);
  return { tempC, f: region1(tempC + K0, pBar / 10), g: region2(tempC + K0, pBar / 10) };
}

function wet(pBar: number, b: ReturnType<typeof boiling>, x: number): FluidState {
  const mix = (f: number, g: number) => f + x * (g - f);
  return {
    tempC: b.tempC, pressureBar: pBar,
    phase: x <= 0 ? 'liquid' : x >= 1 ? 'vapour' : 'two-phase',
    vapourFrac: x,
    hKJkg: mix(b.f.h, b.g.h), sKJkgK: mix(b.f.s, b.g.s), rhoKgM3: 1 / mix(b.f.v, b.g.v),
    cpKJkgK: x <= 0 ? b.f.cp : x >= 1 ? b.g.cp : null,
    muPaS: x <= 0 ? waterViscosityPaS(b.tempC, 1 / b.f.v) : x >= 1 ? waterViscosityPaS(b.tempC, 1 / b.g.v) : null,
  };
}

/** Water boiling at a pressure, with this share of it steam. */
export function boilingAt(pBar: number, vapourFrac: number): FluidState {
  requireInRange(WATER, ONE, null, pBar);
  if (pBar > P13) throw REFUSE_DENSE(pBar);
  if (!(vapourFrac >= 0 && vapourFrac <= 1)) throw new OutOfRangeError(`${vapourFrac} is not a share of steam.`);
  return wet(pBar, boiling(pBar), vapourFrac);
}

/** Temperature where h or s reaches a target: Newton on its exact slope, held between bounds. */
function solveT(region: Region, key: 'h' | 's', target: number, pBar: number, lo: number, hi: number, guess: number): number {
  let t = Math.min(hi, Math.max(lo, guess));
  for (let i = 0; i < 60; i++) {
    const p = region(t + K0, pBar / 10);
    const gap = target - p[key];
    if (gap > 0) lo = t;
    else hi = t;
    let next = t + (gap * (key === 'h' ? 1 : t + K0)) / p.cp;
    if (!(next >= lo && next <= hi)) next = 0.5 * (lo + hi);
    if (Math.abs(next - t) < 1e-10) return next;
    t = next;
  }
  return t;
}

function from(key: 'h' | 's', target: number, pBar: number): FluidState {
  requireInRange(WATER, ONE, null, pBar);
  const [cold, hot] = WATER.range.tempC;
  const unit = key === 'h' ? 'kJ/kg' : 'kJ/kg·K';
  const outside = () => new OutOfRangeError(`No water between ${cold} and ${hot} °C has ${target.toFixed(3)} ${unit} at ${pBar.toPrecision(4)} bar.`);
  if (!Number.isFinite(target) || target < region1(cold + K0, pBar / 10)[key]) throw outside();
  if (target > region2(hot + K0, pBar / 10)[key]) throw outside();

  let waterTop = T13;
  let steamFloor: number;
  if (pBar <= P13) {
    const b = boiling(pBar);
    if (target >= b.f[key] && target <= b.g[key]) return wet(pBar, b, (target - b.f[key]) / (b.g[key] - b.f[key]));
    waterTop = b.tempC;
    steamFloor = b.tempC;
    if (target < b.f[key]) return single(region1, solveT(region1, key, target, pBar, cold, waterTop, waterTop - (b.f[key] - target) / (key === 'h' ? 4.3 : 4.3 / (waterTop + K0))), pBar);
  } else {
    steamFloor = steamFloorC(pBar);
    if (target <= region1(T13 + K0, pBar / 10)[key]) return single(region1, solveT(region1, key, target, pBar, cold, waterTop, 200), pBar);
    if (target < region2(steamFloor + K0, pBar / 10)[key]) throw REFUSE_DENSE(pBar);
  }
  return single(region2, solveT(region2, key, target, pBar, steamFloor, hot, steamFloor + 100), pBar);
}

const ONE: Amounts = { H2O: 1 };

export const WATER: Fluid = {
  id: 'water',
  name: 'Water and steam',
  species: { H2O: { name: 'Water', mw: 18.015 } },
  zero: 'liquid water at its triple point, 0.01 °C',
  range: {
    tempC: [0, 800],
    pressureBar: [0.00612, 1000],
    note: 'Water to 350 °C and steam to 800 °C. The dense region round the critical point (221 bar, 374 °C) is refused.',
  },
  sources: [
    'IAPWS R7-97(2012), Industrial Formulation 1997 (IF97), regions 1, 2 and 4',
    'IAPWS R12-08, viscosity of ordinary water, without the critical enhancement',
  ],
  at(n, tempC, pressureBar) {
    requireInRange(WATER, n, tempC, pressureBar);
    if (tempC <= T13) return single(pressureBar >= saturationBar(tempC) ? region1 : region2, tempC, pressureBar);
    if (pressureBar > P13 && tempC < steamFloorC(pressureBar)) throw REFUSE_DENSE(pressureBar);
    return single(region2, tempC, pressureBar);
  },
  atEnthalpy(n, hKJkg, pressureBar) {
    requireInRange(WATER, n, null, pressureBar);
    return from('h', hKJkg, pressureBar);
  },
  atEntropy(n, sKJkgK, pressureBar) {
    requireInRange(WATER, n, null, pressureBar);
    return from('s', sKJkgK, pressureBar);
  },
  atBoiling(n, pressureBar, vapourFrac) {
    requireInRange(WATER, n, null, pressureBar);
    return boilingAt(pressureBar, vapourFrac);
  },
  bubbleTempC: (_n, pressureBar) => boilingAt(pressureBar, 0).tempC,
  dewTempC: (_n, pressureBar) => boilingAt(pressureBar, 1).tempC,
};
