/**
 * showChemicals, without three.js: the shared chemical colours, how many particles a device gets,
 * how they are shared between tracks, which chemical each one shows and how they fade between
 * steps. ChemicalParticles draws them; each lab builds its own tracks.
 */
import { approach } from './motion';

export const CHEMICAL_SPECIES = ['po', 'h2o', 'pg', 'meoh', 'light_key', 'heavy_key'] as const;
export type ChemicalSpecies = (typeof CHEMICAL_SPECIES)[number];

/** One colour language across labs. */
export const CHEMICAL_COLORS: Record<ChemicalSpecies, string> = {
  po: '#f97316',
  h2o: '#38bdf8',
  pg: '#22c55e',
  meoh: '#c084fc',
  light_key: '#facc15',
  heavy_key: '#ec4899',
};

export const CHEMICAL_NAMES: Record<ChemicalSpecies, string> = {
  po: 'Propylene oxide',
  h2o: 'Water',
  pg: 'Propylene glycol',
  meoh: 'Methanol',
  light_key: 'Light key',
  heavy_key: 'Heavy key',
};

export type ChemicalMix = Partial<Record<ChemicalSpecies, number>>;

export interface ChemicalTrack {
  id: string;
  /** Path in scene coordinates, from where particles enter to where they leave. */
  points: ReadonlyArray<readonly [number, number, number]>;
  /** Normalised mix where particles enter and where they leave; equal on a plain pipe. */
  from: ChemicalMix;
  to: ChemicalMix;
  /** How far particles stray from the path (m). */
  spread: number;
  /** Fraction of the path travelled per second. */
  speed: number;
  count: number;
}

export const MAX_CHEMICAL_PARTICLES = 480;

/** Fewer particles on small screens and weak devices; never more than the cap. */
export function chemicalParticleBudget(p: { isMobile: boolean; isConstrained: boolean; viewportWidth: number }): number {
  if (p.viewportWidth < 420) return 120;
  if (p.isMobile || p.viewportWidth < 768) return 140;
  if (p.isConstrained) return 240;
  return MAX_CHEMICAL_PARTICLES;
}

export function polylineLength(points: ReadonlyArray<readonly [number, number, number]>): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay, az] = points[i - 1];
    const [bx, by, bz] = points[i];
    len += Math.hypot(bx - ax, by - ay, bz - az);
  }
  return len;
}

/** Shares the budget by path length, with a few on every track; the sum never exceeds the budget. */
export function allocateParticles(lengths: number[], budget: number, minEach = 6): number[] {
  if (lengths.length === 0) return [];
  const total = lengths.reduce((a, b) => a + b, 0) || 1;
  const floor = Math.min(minEach, Math.floor(budget / lengths.length));
  const spare = Math.max(0, budget - floor * lengths.length);
  return lengths.map((l) => floor + Math.floor((spare * l) / total));
}

export function normaliseMix(m: ChemicalMix): ChemicalMix {
  let total = 0;
  for (const s of CHEMICAL_SPECIES) total += Math.max(0, m[s] ?? 0);
  if (total <= 0) return {};
  const out: ChemicalMix = {};
  for (const s of CHEMICAL_SPECIES) {
    const v = Math.max(0, m[s] ?? 0);
    if (v > 0) out[s] = v / total;
  }
  return out;
}

/** Evenly spread numbers in [0, 1): a few particles already show the mix in the right shares. */
export function particleSeed(i: number): number {
  return (i * 0.6180339887498949) % 1;
}

function smooth(u: number): number {
  const t = Math.max(0, Math.min(1, (u - 0.15) / 0.7));
  return t * t * (3 - 2 * t);
}

/** Which chemical the particle with seed r shows at fraction u along its track (no allocation). */
export function pickSpeciesAt(from: ChemicalMix, to: ChemicalMix, u: number, r: number): ChemicalSpecies {
  const k = smooth(u);
  let acc = 0;
  let last: ChemicalSpecies = 'h2o';
  for (const s of CHEMICAL_SPECIES) {
    const share = (1 - k) * (from[s] ?? 0) + k * (to[s] ?? 0);
    if (share <= 0) continue;
    last = s;
    acc += share;
    if (r < acc) return s;
  }
  return last;
}

export interface ParticleFade {
  /** Tracks being drawn (ids joined), or null. */
  shownKey: string | null;
  /** 0 hidden .. 1 fully shown. */
  level: number;
}

/** Old streams fade out before new ones fade in; a step with none fades them away. */
export function stepParticleFade(state: ParticleFade, wantedKey: string | null, dt: number, tau = 0.18): ParticleFade {
  if (state.shownKey !== wantedKey) {
    if (state.shownKey === null || state.level <= 0.02) return { shownKey: wantedKey, level: 0 };
    return { shownKey: state.shownKey, level: approach(state.level, 0, tau, dt) };
  }
  const level = approach(state.level, state.shownKey === null ? 0 : 1, tau, dt);
  return { shownKey: state.shownKey, level: state.shownKey === null ? 0 : level };
}
