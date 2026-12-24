/**
 * Benzene and toluene by Peng-Robinson: the same functions the T-101 lab uses (src/lib/distillation/thermo),
 * here for any temperature and pressure instead of tray by tray.
 */
import { prEnthalpyDep, prFugacityBinary, prZBinary } from '@/lib/distillation/thermo/pr';
import { I, RG, SP, SPECIES } from '@/lib/distillation/thermo/species';
import { enthalpyRate } from '@/lib/distillation/thermo/thermo';
import { type Amounts, bisectRising, type Fluid, type FluidState, OutOfRangeError, requireInRange } from './types';

const K0 = 273.15;
const B = SP.C6H6;
const T = SP.C7H8;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function split(z: number, tempC: number, pBar: number): { beta: number; x: number; y: number } {
  const tK = tempC + K0;
  const p = pBar * 1e5;
  // Wilson's estimate, then Peng-Robinson until liquid and vapour stop changing.
  const wilson = (s: typeof B) => (s.pc / p) * Math.exp(5.373 * (1 + s.omega) * (1 - s.tc / tK));
  let kb = wilson(B);
  let kt = wilson(T);
  let out = { beta: 0, x: z, y: z };
  for (let i = 0; i < 60; i++) {
    const f = (b: number) => (z * (kb - 1)) / (1 + b * (kb - 1)) + ((1 - z) * (kt - 1)) / (1 + b * (kt - 1));
    let beta: number;
    if (f(0) <= 0) beta = 0;
    else if (f(1) >= 0) beta = 1;
    else beta = clamp01(-(z * (kb - 1) + (1 - z) * (kt - 1)) / ((kb - 1) * (kt - 1)));
    const x = beta >= 1 ? z / kb / (z / kb + (1 - z) / kt) : z / (1 + beta * (kb - 1));
    const y = beta <= 0 ? (kb * z) / (kb * z + kt * (1 - z)) : beta >= 1 ? z : kb * x;
    out = { beta, x: clamp01(x), y: clamp01(y) };
    const [lb, lt] = prFugacityBinary(I.C6H6, I.C7H8, out.x, tK, p, 'liquid');
    const [vb, vt] = prFugacityBinary(I.C6H6, I.C7H8, out.y, tK, p, 'vapor');
    const nb = Math.exp(lb - vb);
    const nt = Math.exp(lt - vt);
    const moved = Math.abs(nb / kb - 1) + Math.abs(nt / kt - 1);
    kb = nb;
    kt = nt;
    if (moved < 1e-12) break;
  }
  return out;
}

/** kJ/kmol, from the elements at 25 °C. */
function molarH(x: number, tempC: number, pBar: number, phase: 'liquid' | 'vapor'): number {
  const n = SPECIES.map((s) => (s === 'C6H6' ? x : s === 'C7H8' ? 1 - x : 0));
  return enthalpyRate(n, tempC + K0) + prEnthalpyDep(n, tempC + K0, pBar * 1e5, phase);
}

function make(z: number, tempC: number, pBar: number, { beta, x, y }: ReturnType<typeof split>): FluidState {
  const mwOf = (f: number) => f * B.mw + (1 - f) * T.mw;
  const h = (t: number) => (1 - beta) * molarH(x, t, pBar, 'liquid') + beta * molarH(y, t, pBar, 'vapor');
  const vol = (f: number, phase: 'liquid' | 'vapor') => (prZBinary(I.C6H6, I.C7H8, f, tempC + K0, pBar * 1e5, phase) * RG * (tempC + K0)) / (pBar * 1e5);
  const m3 = 1000 * ((1 - beta) * vol(x, 'liquid') + beta * vol(y, 'vapor'));
  return {
    tempC, pressureBar: pBar,
    phase: beta <= 0 ? 'liquid' : beta >= 1 ? 'vapour' : 'two-phase',
    vapourFrac: beta,
    hKJkg: h(tempC) / mwOf(z),
    sKJkgK: null,
    rhoKgM3: mwOf(z) / m3,
    cpKJkgK: beta > 0 && beta < 1 ? null : (h(tempC + 0.05) - h(tempC - 0.05)) / 0.1 / mwOf(z),
    muPaS: null,
  };
}

const share = (n: Amounts) => (n.C6H6 ?? 0) / ((n.C6H6 ?? 0) + (n.C7H8 ?? 0));
const stateAt = (z: number, t: number, p: number) => make(z, t, p, split(z, t, p));

/** The temperature where boiling starts (side 0) or ends (side 1). */
function edgeC(z: number, pBar: number, side: 0 | 1): number {
  const [lo, hi] = AROMATICS.range.tempC;
  const t = bisectRising((x) => {
    const { beta } = split(z, x, pBar);
    return side === 0 ? (beta > 0 ? 1 : -1) : beta >= 1 ? 1 : -1;
  }, lo, hi);
  if (t < lo + 1e-6 || t > hi - 1e-6) throw new OutOfRangeError(`${AROMATICS.name} does not boil between ${lo} and ${hi} °C at ${pBar} bar.`);
  return t;
}

export const AROMATICS: Fluid = {
  id: 'benzene-toluene',
  name: 'Benzene and toluene',
  species: { C6H6: { name: 'Benzene', mw: B.mw }, C7H8: { name: 'Toluene', mw: T.mw } },
  zero: 'the elements at 25 °C',
  range: {
    tempC: [10, 200],
    pressureBar: [0.1, 10],
    note: 'Boiling and heats within about 3 %. Liquid density is Peng-Robinson\'s, good to about 5 %.',
  },
  sources: ['Peng and Robinson (1976), constants from Smith, Van Ness and Abbott, src/lib/distillation/thermo'],
  at(n, tempC, pressureBar) {
    requireInRange(AROMATICS, n, tempC, pressureBar);
    return stateAt(share(n), tempC, pressureBar);
  },
  atEnthalpy(n, hKJkg, pressureBar) {
    requireInRange(AROMATICS, n, null, pressureBar);
    const z = share(n);
    const [lo, hi] = AROMATICS.range.tempC;
    if (!(hKJkg >= stateAt(z, lo, pressureBar).hKJkg && hKJkg <= stateAt(z, hi, pressureBar).hKJkg)) {
      throw new OutOfRangeError(`${AROMATICS.name} has no ${hKJkg.toFixed(1)} kJ/kg between ${lo} and ${hi} °C at ${pressureBar} bar.`);
    }
    return stateAt(z, bisectRising((t) => stateAt(z, t, pressureBar).hKJkg - hKJkg, lo, hi), pressureBar);
  },
  atBoiling(n, pressureBar, vapourFrac) {
    requireInRange(AROMATICS, n, null, pressureBar);
    const z = share(n);
    if (vapourFrac !== 0 && vapourFrac !== 1) throw new OutOfRangeError('Only the start (0) and the end (1) of boiling are offered for this mixture.');
    const t = edgeC(z, pressureBar, vapourFrac);
    return make(z, t, pressureBar, { beta: vapourFrac, x: z, y: z });
  },
  bubbleTempC(n, pressureBar) {
    requireInRange(AROMATICS, n, null, pressureBar);
    return edgeC(share(n), pressureBar, 0);
  },
  dewTempC(n, pressureBar) {
    requireInRange(AROMATICS, n, null, pressureBar);
    return edgeC(share(n), pressureBar, 1);
  },
};
