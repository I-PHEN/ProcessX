/**
 * Knows nothing about compressors: composition, temperature (K) and pressure (bar absolute) in; density,
 * compressibility, enthalpy (kJ/kg), entropy (kJ/kg K), heat capacity and speed of sound out.
 *
 * Natural gas as a real gas: Soave-Redlich-Kwong (1972) with van der Waals mixing, ideal-gas heat
 * capacities from Smith, Van Ness & Abbott table C.1. Chosen over Peng-Robinson because it stays within
 * 1.5 % of NIST for the density of methane up to 90 bar, where Peng-Robinson drifts to 2.6 %. The attraction term is a polynomial in the square root of
 * temperature, so its derivatives are exact.
 */
const R = 8.314462;

/**
 * What was checked against NIST (validate:compressor): density within 2.5 %, heat capacity 4.5 % (6.5 % for
 * pure ethane about to condense), speed of sound 6 %. Gas only: it never looks for liquid.
 */
export const GAS_RANGE = { tempC: [0, 127], pBar: [1, 91] } as const;

interface Species {
  mw: number;
  tc: number;
  /** Critical pressure, bar. */
  pc: number;
  omega: number;
  /** Cp/R = a + b T + c T^2 + d / T^2 */
  cp: readonly [number, number, number, number];
}

const SPECIES: Record<string, Species> = {
  CH4: { mw: 16.043, tc: 190.6, pc: 45.99, omega: 0.012, cp: [1.702, 9.081e-3, -2.164e-6, 0] },
  C2H6: { mw: 30.07, tc: 305.3, pc: 48.72, omega: 0.1, cp: [1.131, 19.225e-3, -5.561e-6, 0] },
  C3H8: { mw: 44.097, tc: 369.8, pc: 42.48, omega: 0.152, cp: [1.213, 28.785e-3, -8.824e-6, 0] },
  CO2: { mw: 44.01, tc: 304.2, pc: 73.83, omega: 0.224, cp: [5.457, 1.045e-3, 0, -1.157e5] },
  N2: { mw: 28.014, tc: 126.2, pc: 34, omega: 0.038, cp: [3.28, 0.593e-3, 0, 0.04e5] },
  H2: { mw: 2.016, tc: 33.19, pc: 13.13, omega: -0.216, cp: [3.249, 0.422e-3, 0, 0.083e5] },
};

/** Binary interaction, Knapp et al. (1982); pairs not listed are taken as zero. */
const KIJ: Record<string, number> = {
  'CH4|CO2': 0.092, 'C2H6|CO2': 0.132, 'C3H8|CO2': 0.124,
  'CH4|N2': 0.031, 'C2H6|N2': 0.052, 'C3H8|N2': 0.085,
};
const kij = (a: string, b: string) => KIJ[`${a}|${b}`] ?? KIJ[`${b}|${a}`] ?? 0;

export interface Gas {
  /** Mole fractions. */
  y: Readonly<Record<string, number>>;
  /** g/mol */
  mw: number;
  /** a(T) = a0 - 2 a1 sqrt(T) + a2 T  (J m3/mol2) */
  a: readonly [number, number, number];
  b: number;
  cp: readonly [number, number, number, number];
  pseudoTc: number;
  pseudoPc: number;
}

export function mixture(y: Record<string, number>): Gas {
  const ids = Object.keys(y).filter((id) => y[id] > 0);
  const p = ids.map((id) => {
    const s = SPECIES[id];
    const root = Math.sqrt((0.42748 * R * R * s.tc * s.tc) / (s.pc * 1e5));
    const k = 0.48 + 1.574 * s.omega - 0.176 * s.omega ** 2;
    return { u: root * (1 + k), v: (root * k) / Math.sqrt(s.tc), b: (0.08664 * R * s.tc) / (s.pc * 1e5) };
  });
  const a = [0, 0, 0];
  ids.forEach((i, m) => ids.forEach((j, n) => {
    const w = y[i] * y[j] * (1 - kij(i, j));
    a[0] += w * p[m].u * p[n].u;
    a[1] += (w * (p[m].u * p[n].v + p[m].v * p[n].u)) / 2;
    a[2] += w * p[m].v * p[n].v;
  }));
  const sum = (f: (s: Species, k: number) => number) => ids.reduce((t, id, k) => t + y[id] * f(SPECIES[id], k), 0);
  return {
    y: Object.fromEntries(ids.map((id) => [id, y[id]])),
    mw: sum((s) => s.mw),
    a: [a[0], a[1], a[2]],
    b: sum((_, k) => p[k].b),
    cp: [0, 1, 2, 3].map((k) => sum((s) => s.cp[k])) as unknown as Gas['cp'],
    pseudoTc: sum((s) => s.tc),
    pseudoPc: sum((s) => s.pc),
  };
}

/**
 * Pipeline gas. `heaviesPct` is ethane and propane together, 7 to 3; with 1 % each of carbon dioxide and
 * nitrogen, the rest methane. `hydrogenPct` of hydrogen is then blended into that.
 */
export function naturalGas(heaviesPct: number, hydrogenPct: number): Gas {
  const h = heaviesPct / 100;
  const x = hydrogenPct / 100;
  const base: Record<string, number> = { CH4: 0.98 - h, C2H6: 0.7 * h, C3H8: 0.3 * h, CO2: 0.01, N2: 0.01 };
  return mixture({ ...Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v * (1 - x)])), H2: x });
}

export interface GasState {
  tK: number;
  pBar: number;
  z: number;
  /** kg/m3 */
  rho: number;
  /** kJ/kg from the ideal gas at 298.15 K */
  h: number;
  /** kJ/kg K */
  s: number;
  cp: number;
  /** m/s */
  sound: number;
}

const T0 = 298.15;

/** Vapour root of the cubic. */
function rootZ(A: number, B: number): number {
  const c2 = -1;
  const c1 = A - B - B * B;
  const c0 = -A * B;
  // Newton from above lands on the largest root.
  let z = 1.1 + B;
  for (let i = 0; i < 30; i++) {
    const step = (((z + c2) * z + c1) * z + c0) / ((3 * z + 2 * c2) * z + c1);
    z -= step;
    if (Math.abs(step) < 1e-12) break;
  }
  return z;
}

/** Molar volume, enthalpy (J/mol) and entropy (J/mol K) with the volume derivatives of pressure. */
function core(g: Gas, t: number, pBar: number) {
  const p = pBar * 1e5;
  const st = Math.sqrt(t);
  const a = g.a[0] - 2 * g.a[1] * st + g.a[2] * t;
  const da = -g.a[1] / st + g.a[2];
  const { b } = g;
  const z = rootZ((a * p) / (R * t) ** 2, (b * p) / (R * t));
  const v = (z * R * t) / p;
  const ln = Math.log(1 + b / v) / b;
  const [c0, c1, c2, c3] = g.cp;
  const h = R * (c0 * (t - T0) + (c1 / 2) * (t * t - T0 * T0) + (c2 / 3) * (t ** 3 - T0 ** 3) - c3 * (1 / t - 1 / T0)) + p * v - R * t + (t * da - a) * ln;
  const s = R * (c0 * Math.log(t / T0) + c1 * (t - T0) + (c2 / 2) * (t * t - T0 * T0) - (c3 / 2) * (1 / t ** 2 - 1 / T0 ** 2) - Math.log(pBar) + Math.log((p * (v - b)) / (R * t))) + da * ln;
  const q = v * (v + b);
  const dPdT = R / (v - b) - da / q;
  const dPdV = (-R * t) / (v - b) ** 2 + (a * (2 * v + b)) / q ** 2;
  // d2a/dT2 = a1 / (2 T^1.5)
  const cv = R * (c0 + c1 * t + c2 * t * t + c3 / (t * t) - 1) + t * (g.a[1] / (2 * t * st)) * ln;
  const cp = cv - (t * dPdT * dPdT) / dPdV;
  return { z, v, h, s, cp, cv, dPdV };
}

export function stateAt(g: Gas, tK: number, pBar: number): GasState {
  const c = core(g, tK, pBar);
  const kg = g.mw / 1000;
  return {
    tK, pBar, z: c.z,
    rho: kg / c.v,
    h: c.h / g.mw,
    s: c.s / g.mw,
    cp: c.cp / g.mw,
    sound: Math.sqrt((-c.v * c.v * (c.cp / c.cv) * c.dPdV) / kg),
  };
}

/** Temperature of the gas at a pressure and enthalpy (kJ/kg). */
export function stateFromH(g: Gas, h: number, pBar: number, guessK: number): GasState {
  let t = guessK;
  for (let i = 0; i < 8; i++) {
    const c = core(g, t, pBar);
    const step = (h - c.h / g.mw) / (c.cp / g.mw);
    t += step;
    if (Math.abs(step) < 1e-7) break;
  }
  return stateAt(g, t, pBar);
}
