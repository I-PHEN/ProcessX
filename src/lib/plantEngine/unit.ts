/**
 * What a machine must provide to stand in a plant: streams in, streams out, and every kilowatt through a
 * named port. The slug and port names are those of its lab block, if it has one. Pure TypeScript.
 */
import type { PortSpec } from '@/lib/machine/blockSpec';
import type { Stream } from './stream';

export interface UnitWarning {
  code: string;
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

export interface UnitInput<C> {
  in: Readonly<Record<string, Stream>>;
  /** Heat, shaft or electrical power arriving through a connected port. Absent when nothing is connected. */
  energyInKW: Readonly<Record<string, number>>;
  controls: C;
}

export interface UnitOutput<R = unknown> {
  out: Readonly<Record<string, Stream>>;
  /** What enters through each heat, shaft or electrical port. Negative leaves. */
  energyKW: Readonly<Record<string, number>>;
  /** Heat released by reaction, for fluids that carry no heats of formation. */
  reactionKW?: number;
  warnings: readonly UnitWarning[];
  /** The machine's own full answer. */
  result: R;
}

export interface UnitModel<C extends object = Record<string, unknown>, R = unknown> {
  slug: string;
  name: string;
  ports: readonly PortSpec[];
  baseline: C;
  /** Fluids it was built for. Absent: any fluid. */
  fluids?: readonly string[];
  /** Species may change inside, so only total mass is checked. */
  reacts?: boolean;
  solve(input: UnitInput<C>): UnitOutput<R>;
}

export type AnyUnitModel = UnitModel<any, any>;

/** A machine saying it cannot run like this. The solver turns it into a plain sentence. */
export class UnitRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnitRefusal';
  }
}
