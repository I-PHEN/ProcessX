/**
 * Prove: something is about to change on the machine. The student marks where one gauge will settle,
 * once, and then the real solver moves it. The last item in each lab is a job done with the controls.
 */

/** Formats a number for the student. The validator accepts no digit that did not come through it. */
export type Num = (value: number, decimals: number) => string;

interface ProveBase<I> {
  id: string;
  /** Two or three words, for the summary. */
  title: string;
  /** Camera view the machine is seen from; one of the lab's own. */
  view: string;
  /** How the machine is set when the item opens, over the design point. */
  start?: Partial<I>;
}

export interface ProveGauge<R> {
  label: string;
  unit: string;
  decimals: number;
  range: readonly [number, number];
  /** Within this of the truth is "called it"; within 2.5 times this is close. */
  close: number;
  read: (r: R) => number;
}

export interface ProveCall<I, R> extends ProveBase<I> {
  kind: 'call';
  change: Partial<I>;
  /** What happens, then what is asked. */
  scene: (c: { from: I; to: I; n: Num }) => string;
  ask: string;
  gauge: ProveGauge<R>;
  /** The surprise is that the gauge hardly moves. */
  hardlyMoves?: true;
  why: (c: { was: R; now: R; before: string; after: string; n: Num }) => string;
  /** The reason given in `why`, checked against the solver. */
  holds: (was: R, now: R) => boolean;
}

export interface ProveGoal<R> {
  label: string;
  unit: string;
  decimals: number;
  read: (r: R) => number;
  min?: number;
  max?: number;
}

export interface ProveJob<I, R> extends ProveBase<I> {
  kind: 'job';
  scene: string;
  /** What to do, naming the controls that may move. */
  ask: string;
  goals: ReadonlyArray<ProveGoal<R>>;
  mayMove: ReadonlyArray<keyof I>;
  /** One way of doing it, for "Show me" and for the validator. */
  solution: Partial<I>;
  why: (c: { was: R; now: R; n: Num }) => string;
}

export type ProveItem<I, R> = ProveCall<I, R> | ProveJob<I, R>;
export type ProveSet<I, R> = ReadonlyArray<ProveItem<I, R>>;

/** `hit` and `near` count as called; a job is `hit` when done unaided and `off` when shown. */
export type ProveMark = 'hit' | 'near' | 'off';

export interface ProveAnswer {
  mark: ProveMark;
  /** Where the student put the mark; absent for a job. */
  guess?: number;
}
