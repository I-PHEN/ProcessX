/**
 * Phase data for the four species of the PO hydrolysis plant, kept identical to the plant solver
 * (src/lib/plant/solver.ts) so V-102 and T-101 agree on every bubble point.
 *
 * Vapour pressure: Antoine in mmHg and °C. Liquid non-ideality: modified Raoult's law with constant
 * activity coefficients (PO 1.45, MeOH 1.28, water and PG 1), the same values the plant column uses.
 * Latent heat: Watson's correlation from the normal boiling point, exponent 0.38.
 * Liquid heat capacity: constant molar values near 50 °C.
 */

export const FLASH_SPECIES = ['po', 'meoh', 'h2o', 'pg'] as const;
export type FlashSpecies = (typeof FLASH_SPECIES)[number];
export type SpeciesVec = Record<FlashSpecies, number>;

export interface SpeciesData {
  label: string;
  formula: string;
  mw: number;
  antoine: [number, number, number];
  gamma: number;
  /** Critical temperature (K). */
  tcK: number;
  /** Normal boiling point (K). */
  tbK: number;
  /** Latent heat at the normal boiling point (kJ/kmol). */
  lambdaTbKJkmol: number;
  /** Liquid heat capacity (kJ/kmol·K). */
  cpLKJkmolK: number;
  /** Liquid density near 45 °C (kg/m³). */
  rhoLKgM3: number;
}

export const SPECIES_DATA: Record<FlashSpecies, SpeciesData> = {
  po: {
    label: 'Propylene oxide',
    formula: 'PO',
    mw: 58.08,
    antoine: [7.0144, 1086.369, 228.59],
    gamma: 1.45,
    tcK: 482.2,
    tbK: 307.0,
    lambdaTbKJkmol: 27_350,
    cpLKJkmolK: 122,
    rhoLKgM3: 806,
  },
  meoh: {
    label: 'Methanol',
    formula: 'MeOH',
    mw: 32.042,
    antoine: [8.08097, 1582.271, 239.726],
    gamma: 1.28,
    tcK: 512.6,
    tbK: 337.7,
    lambdaTbKJkmol: 35_210,
    cpLKJkmolK: 81.1,
    rhoLKgM3: 765,
  },
  h2o: {
    label: 'Water',
    formula: 'H₂O',
    mw: 18.015,
    antoine: [8.07131, 1730.63, 233.426],
    gamma: 1.0,
    tcK: 647.1,
    tbK: 373.15,
    lambdaTbKJkmol: 40_660,
    cpLKJkmolK: 75.4,
    rhoLKgM3: 990,
  },
  pg: {
    label: 'Propylene glycol',
    formula: 'PG',
    mw: 76.095,
    antoine: [8.9545, 2692.19, 255.0],
    gamma: 1.0,
    tcK: 626.0,
    tbK: 460.5,
    lambdaTbKJkmol: 52_400,
    cpLKJkmolK: 190,
    rhoLKgM3: 1020,
  },
};

export const RG_KJ_KMOL_K = 8.314462;

/** Saturation pressure (bar). Same form as the plant solver's antoineBar. */
export function psatBar(sp: FlashSpecies, tempC: number): number {
  const [a, b, c] = SPECIES_DATA[sp].antoine;
  const denom = Math.max(40, tempC + c);
  return Math.pow(10, a - b / denom) / 750.0617;
}

/** K-value from modified Raoult's law: K = γ·Psat/P. */
export function kValue(sp: FlashSpecies, tempC: number, pressureBar: number): number {
  return (SPECIES_DATA[sp].gamma * psatBar(sp, tempC)) / Math.max(1e-6, pressureBar);
}

/** Latent heat of vaporisation (kJ/kmol) by Watson's correlation. */
export function latentKJkmol(sp: FlashSpecies, tempC: number): number {
  const d = SPECIES_DATA[sp];
  const tK = tempC + 273.15;
  const ratio = Math.max(0, d.tcK - tK) / (d.tcK - d.tbK);
  return d.lambdaTbKJkmol * Math.pow(ratio, 0.38);
}

export function sumVec(v: SpeciesVec): number {
  return v.po + v.meoh + v.h2o + v.pg;
}

export function massKgH(v: SpeciesVec): number {
  return FLASH_SPECIES.reduce((s, sp) => s + v[sp] * SPECIES_DATA[sp].mw, 0);
}

export function fractions(v: SpeciesVec): SpeciesVec {
  const t = sumVec(v);
  const inv = t > 1e-12 ? 1 / t : 0;
  return { po: v.po * inv, meoh: v.meoh * inv, h2o: v.h2o * inv, pg: v.pg * inv };
}

export function mapVec(f: (sp: FlashSpecies) => number): SpeciesVec {
  return { po: f('po'), meoh: f('meoh'), h2o: f('h2o'), pg: f('pg') };
}

/** Molar mass of a mixture (kg/kmol). */
export function mixMw(x: SpeciesVec): number {
  return FLASH_SPECIES.reduce((s, sp) => s + x[sp] * SPECIES_DATA[sp].mw, 0);
}

/** Liquid density of a mixture by volume additivity (kg/m³). */
export function liquidDensity(x: SpeciesVec): number {
  let mass = 0;
  let vol = 0;
  for (const sp of FLASH_SPECIES) {
    const m = x[sp] * SPECIES_DATA[sp].mw;
    mass += m;
    vol += m / SPECIES_DATA[sp].rhoLKgM3;
  }
  return vol > 0 ? mass / vol : 990;
}

/** Ideal-gas vapour density (kg/m³). */
export function vapourDensity(y: SpeciesVec, tempC: number, pressureBar: number): number {
  return (pressureBar * 100 * mixMw(y)) / (RG_KJ_KMOL_K * (tempC + 273.15));
}

/** Bubble pressure of a liquid at T (bar): Σ x·γ·Psat. */
export function bubblePressureBar(x: SpeciesVec, tempC: number): number {
  return FLASH_SPECIES.reduce((s, sp) => s + x[sp] * SPECIES_DATA[sp].gamma * psatBar(sp, tempC), 0);
}

/** Bubble temperature (°C) at P by bisection on Σ x·K = 1. */
export function bubbleTempC(x: SpeciesVec, pressureBar: number): number {
  let lo = -20;
  let hi = 220;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    if (bubblePressureBar(x, mid) < pressureBar) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** Dew temperature (°C) at P by bisection on Σ y/K = 1. */
export function dewTempC(y: SpeciesVec, pressureBar: number): number {
  let lo = -20;
  let hi = 260;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    const s = FLASH_SPECIES.reduce((acc, sp) => acc + y[sp] / Math.max(1e-12, kValue(sp, mid, pressureBar)), 0);
    if (s > 1) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}
