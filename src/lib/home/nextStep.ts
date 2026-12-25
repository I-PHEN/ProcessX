/** Home's one big card: the most useful thing to do now. Pure rules, checked in `validate:front-door`. */
import { carryOn, carryState, type MachineProgress } from './carryOn';

export interface NextStep {
  /** Small line above: which machine, and how far. */
  over: string;
  title: string;
  line: string;
  action: string;
  href: string;
  /** The picture's class in globals.css. */
  art: string;
}

export interface NextStepFacts {
  progress: readonly MachineProgress[];
  /** Has this device been offered the plant's story? */
  metPlant: boolean;
  machine: (slug: string) => { name: string; href: string };
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function nextStep({ progress, metPlant, machine }: NextStepFacts): NextStep {
  const next = carryOn(progress, 1)[0];
  const state = next ? carryState(next) : 'new';
  if (!next || (state === 'new' && !metPlant)) {
    return { over: 'Start here', title: 'Meet your plant with Gibbs', line: 'He walks you through every machine in it.', action: 'Start', href: '/plant', art: 'px-poster-overview' };
  }
  const { name, href } = machine(next.slug);
  const art = `px-lab-art px-lab-art-${next.slug}`;
  if (state === 'new') {
    return { over: 'New to you', title: `Open the ${name.toLowerCase()}`, line: 'Take it apart, run it, then break it on purpose.', action: 'Open it', href, art };
  }
  if (state === 'finished') {
    return { over: 'Every machine is solved', title: `Mend the ${name.toLowerCase()} for less`, line: 'Solve one of its cases again, with fewer checks.', action: 'Try for less', href: `${href}?mode=autopsy`, art };
  }
  const cases = next.cases - next.solved;
  if (cases > 0) {
    return {
      over: `${name} · ${count(cases, 'case')} left`,
      title: next.nextCase?.title ?? 'A case is waiting',
      line: next.nextCase?.headline ?? 'Find what is wrong, and mend it.',
      action: 'Open the case', href: `${href}?mode=autopsy`, art,
    };
  }
  return { over: `${name} · every case solved`, title: `Prove you know the ${name.toLowerCase()}`, line: `${count(next.questions - next.answered, 'question')} left. Say what it will do before it does it.`, action: 'Answer', href: `${href}?mode=quiz`, art };
}
