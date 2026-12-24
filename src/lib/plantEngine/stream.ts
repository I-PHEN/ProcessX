/** What flows in one pipe. A machine may read nothing else about its neighbours. Pure TypeScript. */
import { getFluid } from '@/lib/fluids/registry';
import { type Amounts, type FluidState, massOf, type Phase } from '@/lib/fluids/types';
import type { PlantStreamSpec } from '@/lib/machine/blockSpec';

export interface Stream {
  fluid: string;
  kmolH: Amounts;
  tempC: number;
  pressureBar: number;
  phase: Phase;
  /** Share of the moles that are vapour. */
  vapourFrac: number;
  /** Heat carried, from the fluid's own zero. Differences count, not the number itself. */
  enthalpyKW: number;
}

export function massKgH(s: Pick<Stream, 'fluid' | 'kmolH'>): number {
  return massOf(getFluid(s.fluid), s.kmolH);
}

/** kJ/kg; zero for an empty pipe. */
export function specificH(s: Stream): number {
  const m = massKgH(s);
  return m > 0 ? (3600 * s.enthalpyKW) / m : 0;
}

/** This much of a fluid, in a state the fluid library worked out. */
export function streamOf(fluid: string, kmolH: Amounts, state: FluidState): Stream {
  return {
    fluid, kmolH,
    tempC: state.tempC, pressureBar: state.pressureBar, phase: state.phase, vapourFrac: state.vapourFrac,
    enthalpyKW: (massKgH({ fluid, kmolH }) * state.hKJkg) / 3600,
  };
}

/** The same pipe with nothing in it. */
export function emptied(s: Stream): Stream {
  return { ...s, kmolH: scaled(s.kmolH, 0), enthalpyKW: 0 };
}

export function scaled(n: Amounts, by: number): Record<string, number> {
  return Object.fromEntries(Object.keys(n).map((id) => [id, n[id] * by]));
}

export function fromSpec(spec: PlantStreamSpec): Stream {
  const s = streamOf(spec.fluid, spec.kmolH, getFluid(spec.fluid).at(spec.kmolH, spec.tempC, spec.pressureBar));
  return spec.enthalpyKW === undefined ? s : { ...s, enthalpyKW: spec.enthalpyKW };
}
