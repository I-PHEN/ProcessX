/**
 * "Carry on" on Home: which machines to offer next and the one line under each. Pure rules, checked in
 * `validate:front-door`; the screen hands in what this device remembers.
 */
export interface MachineTotals {
  slug: string;
  cases: number;
  questions: number;
  /** Its cases in order, so Home can name the next one. */
  caseList?: ReadonlyArray<CaseName>;
}

export interface CaseName {
  id: string;
  title: string;
  headline: string;
}

export interface MachineProgress extends MachineTotals {
  /** The first case not solved yet. */
  nextCase?: CaseName;
  solved: number;
  answered: number;
  /** When the lab was first opened on this device, or null. */
  openedAt: number | null;
}

export type CarryState = 'going' | 'opened' | 'new' | 'finished';

export function carryState(p: MachineProgress): CarryState {
  if (p.solved >= p.cases && p.answered >= p.questions) return 'finished';
  if (p.solved > 0 || p.answered > 0) return 'going';
  return p.openedAt === null ? 'new' : 'opened';
}

export function carryLine(p: MachineProgress): string {
  switch (carryState(p)) {
    case 'finished':
      return 'Finished. Try a case for less';
    case 'going':
      return p.solved < p.cases ? `${p.solved} of ${p.cases} cases solved` : `${p.answered} of ${p.questions} questions answered`;
    case 'opened':
      return 'Opened. Solve its first case';
    case 'new':
      return 'New to you';
  }
}

/** What was started comes first, then what was only opened, then something new; finished ones last. */
const ORDER: Record<CarryState, number> = { going: 0, opened: 1, new: 2, finished: 3 };

export function carryOn(all: readonly MachineProgress[], count: number): MachineProgress[] {
  return [...all]
    .sort((a, b) => ORDER[carryState(a)] - ORDER[carryState(b)] || (b.openedAt ?? 0) - (a.openedAt ?? 0))
    .slice(0, count);
}

export interface ProgressSum {
  solved: number;
  cases: number;
  answered: number;
  questions: number;
  opened: number;
  machines: number;
}

export function progressSum(all: readonly MachineProgress[]): ProgressSum {
  const add = (f: (p: MachineProgress) => number) => all.reduce((t, p) => t + f(p), 0);
  return {
    solved: add((p) => Math.min(p.solved, p.cases)),
    cases: add((p) => p.cases),
    answered: add((p) => Math.min(p.answered, p.questions)),
    questions: add((p) => p.questions),
    opened: add((p) => (carryState(p) === 'new' ? 0 : 1)),
    machines: all.length,
  };
}

export const anyStarted = (all: readonly MachineProgress[]) => all.some((p) => carryState(p) !== 'new');
