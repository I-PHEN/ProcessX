/**
 * "Carry on" on Home: which machines to offer next and the one line under each. Pure rules, checked in
 * `validate:front-door`; the screen hands in what this device remembers.
 */
export interface MachineTotals {
  slug: string;
  cases: number;
  questions: number;
}

export interface MachineProgress extends MachineTotals {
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

/** One plain sentence under the greeting: the most useful thing left to do. */
export function nextLine(all: readonly MachineProgress[], nameOf: (slug: string) => string): string {
  const next = carryOn(all, 1)[0];
  if (!next) return 'Pick a machine and open it up.';
  const name = nameOf(next.slug).toLowerCase();
  const cases = next.cases - next.solved;
  const questions = next.questions - next.answered;
  switch (carryState(next)) {
    case 'going':
      if (cases > 0) return `Your ${name} has ${cases} ${cases === 1 ? 'case' : 'cases'} left to solve.`;
      return `Your ${name} is fixed. ${questions} ${questions === 1 ? 'question' : 'questions'} to prove it.`;
    case 'opened':
      return `You opened the ${name}. Its first case is waiting.`;
    case 'finished':
      return 'Every machine is solved. Can you do one for less money?';
    case 'new':
      return 'Pick a machine and open it up.';
  }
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
