import type { Num, ProveAnswer, ProveCall, ProveGoal, ProveJob, ProveMark } from './types';

/** Close enough to have understood it, as a multiple of `gauge.close`. */
export const NEAR = 2.5;

export const plainNumber: Num = (v, d) => {
  const s = v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
};

export function withUnit(v: number, g: { decimals: number; unit: string }): string {
  return `${plainNumber(v, g.decimals)}${g.unit === '%' ? ' %' : ` ${g.unit}`}`;
}

export function markCall(close: number, guess: number, truth: number): ProveMark {
  const off = Math.abs(guess - truth);
  if (off <= close + 1e-9) return 'hit';
  return off <= close * NEAR + 1e-9 ? 'near' : 'off';
}

/** The first thing the student reads once the machine has settled. */
export function verdict(close: number, before: number, guess: number, truth: number): string {
  const mark = markCall(close, guess, truth);
  if (mark === 'hit') return 'You called it.';
  if (mark === 'near') return 'Close.';
  if (Math.abs(truth - before) <= close) return 'It hardly moves.';
  const moved = guess - before;
  if (moved === 0) return 'It does move.';
  return Math.sign(moved) === Math.sign(truth - before) ? 'Right way, wrong size.' : 'It goes the other way.';
}

export function solveCall<I, R>(item: ProveCall<I, R>, baseline: I, solve: (i: I) => R) {
  const from = { ...baseline, ...item.start } as I;
  const to = { ...from, ...item.change } as I;
  const was = solve(from);
  const now = solve(to);
  return { from, to, was, now, before: item.gauge.read(was), after: item.gauge.read(now) };
}

export function goalMet<R>(g: ProveGoal<R>, r: R): boolean {
  const v = g.read(r);
  return (g.min === undefined || v >= g.min - 1e-9) && (g.max === undefined || v <= g.max + 1e-9);
}

/** "14.0 to 15.5 m³/h", "at least 95 %", "at most 2.5 kW". */
export function goalWant(g: ProveGoal<never>): string {
  const n = (v: number) => plainNumber(v, g.decimals);
  if (g.min !== undefined && g.max !== undefined) return `${n(g.min)} to ${withUnit(g.max, g)}`;
  return g.min !== undefined ? `at least ${withUnit(g.min, g)}` : `at most ${withUnit(g.max!, g)}`;
}

/** Only the named controls may do the job; anything else moved must go back. */
export function onlyMoved<I extends object>(job: ProveJob<I, never>, start: I, now: I): boolean {
  return (Object.keys(start) as Array<keyof I>).every((k) => {
    if (job.mayMove.includes(k)) return true;
    const a = start[k];
    const b = now[k];
    return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a)) : a === b;
  });
}

export const counts = (a: ProveAnswer | undefined): boolean => a?.mark === 'hit' || a?.mark === 'near';
