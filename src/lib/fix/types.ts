/**
 * Fix: the machine is already in trouble. The student checks parts, names one of three suspects, and
 * puts it right. Every action takes plant time, and plant time costs money; thinking is free.
 */
import type { FailureEnvelopeReport } from '@/lib/machine/blockSpec';
import type { Num } from '@/lib/prove/types';

/** The machine as it was found, and a healthy one. Every digit goes through `n`. */
export type Say<R> = (c: { seen: R; well: R; n: Num }) => string;

export interface FixSuspect<I, R> {
  id: string;
  label: string;
  /**
   * The machine had this suspect done it, over the design point. A part that would then read differently
   * is what clears it, and its repair bill is what a wrong fix costs. The culprit needs none.
   */
  wouldBe?: Partial<I>;
  /** For a suspect the solver cannot act out: the parts whose reading clears it, and why that is so. */
  clearedBy?: { partIds: readonly string[]; holds: (seen: R, well: R) => boolean };
  /** What the crew found when this good part was changed. The culprit needs none. */
  why?: Say<R>;
}

export interface RecoveryRow<R> {
  label: string;
  value: (r: R) => string;
  ok: (r: R) => boolean;
}

export interface FixCase<I, R> {
  id: string;
  title: string;
  /** One line for the list. */
  headline: string;
  /** What the shift reports. It must not name the culprit. */
  story: Say<R>;
  fault: Partial<I>;
  /** One repair that works. */
  repair: Partial<I>;
  suspects: ReadonlyArray<FixSuspect<I, R>>;
  /** Id of the guilty one. */
  culprit: string;
  diagnosis: Say<R>;
  /** What to do with the controls. */
  todo: Say<R>;
  /** Something worth noticing at a part, besides its reading. */
  finds?: Readonly<Record<string, Say<R>>>;
  recovery: ReadonlyArray<RecoveryRow<R>>;
}

export interface FixSet<I, R> {
  cases: ReadonlyArray<FixCase<I, R>>;
  /** What an hour of lost production is worth: how much, of what, and at what price. An estimate. */
  hour: { tonnes: (well: R) => number; of: string; usdPerTonne: number };
  /** Parts that can only be read by stopping and opening the machine. */
  inside: readonly string[];
  /** The machine block's own repair bill and downtime. */
  failures: (r: R) => FailureEnvelopeReport;
}
