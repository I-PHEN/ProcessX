/**
 * What every fluid in the registry can do. Pure TypeScript.
 *
 * Amounts are molar and only their ratios matter; properties come back per kg. Pressures are bar absolute.
 */

export type Phase = 'liquid' | 'two-phase' | 'vapour';

/** Amount of each species, in any one molar unit. */
export type Amounts = Readonly<Record<string, number>>;

export interface FluidState {
  tempC: number;
  pressureBar: number;
  phase: Phase;
  /** Share of the moles that are vapour. */
  vapourFrac: number;
  /** From the fluid's own zero. */
  hKJkg: number;
  /** Null when the fluid's model has no entropy. */
  sKJkgK: number | null;
  rhoKgM3: number;
  /** Null while boiling, where it has no meaning. */
  cpKJkgK: number | null;
  /** Null when the model has none for this phase. */
  muPaS: number | null;
}

export interface FluidSpecies {
  name: string;
  /** kg/kmol */
  mw: number;
}

export interface Fluid {
  id: string;
  name: string;
  species: Readonly<Record<string, FluidSpecies>>;
  /** Where enthalpy is counted from. Only differences within one fluid mean anything. */
  zero: string;
  /** Outside this the fluid throws `OutOfRangeError`. */
  range: { tempC: readonly [number, number]; pressureBar: readonly [number, number]; note: string };
  sources: readonly string[];
  at(n: Amounts, tempC: number, pressureBar: number): FluidState;
  atEnthalpy(n: Amounts, hKJkg: number, pressureBar: number): FluidState;
  /** Needed by machines that expand or compress. */
  atEntropy?(n: Amounts, sKJkgK: number, pressureBar: number): FluidState;
  /** Boiling at this pressure: 0 is the last liquid, 1 the last vapour. */
  atBoiling?(n: Amounts, pressureBar: number, vapourFrac: number): FluidState;
  bubbleTempC?(n: Amounts, pressureBar: number): number;
  dewTempC?(n: Amounts, pressureBar: number): number;
}

/** A refusal: the model says nothing about this state, so no number is given. */
export class OutOfRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OutOfRangeError';
  }
}

export function requireInRange(fluid: Pick<Fluid, 'name' | 'range' | 'species'>, n: Amounts, tempC: number | null, pressureBar: number): void {
  const { tempC: t, pressureBar: p } = fluid.range;
  // Written so that NaN is refused too.
  if (tempC !== null && !(tempC >= t[0] && tempC <= t[1])) {
    throw new OutOfRangeError(`${fluid.name} is known from ${t[0]} to ${t[1]} °C, not at ${tempC.toFixed(1)} °C.`);
  }
  if (!(pressureBar >= p[0] && pressureBar <= p[1])) {
    throw new OutOfRangeError(`${fluid.name} is known from ${p[0]} to ${p[1]} bar, not at ${pressureBar.toPrecision(4)} bar.`);
  }
  let total = 0;
  for (const id of Object.keys(n)) {
    if (!(n[id] >= 0)) throw new OutOfRangeError(`${fluid.name} was given ${n[id]} of ${id}.`);
    if (n[id] > 0 && !(id in fluid.species)) throw new OutOfRangeError(`${fluid.name} does not contain ${id}.`);
    total += n[id];
  }
  if (!(total > 0)) throw new OutOfRangeError(`${fluid.name} was given an empty mixture.`);
}

/** kg of a mixture given in kmol. */
export function massOf(fluid: Pick<Fluid, 'species'>, n: Amounts): number {
  let m = 0;
  for (const id of Object.keys(n)) m += n[id] * fluid.species[id].mw;
  return m;
}

/** Root of a rising function between two bounds. Always lands; about 1e-12 of the interval. */
export function bisectRising(f: (x: number) => number, lo: number, hi: number): number {
  for (let i = 0; i < 48; i++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) < 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}
