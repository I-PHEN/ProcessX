import type { ArenaMode } from '@/lib/arena/types';

/** How the machine stood when Prove was opened. */
export interface FoundMachine<I> {
  input: I;
  /** The mode it was set up in. */
  mode: ArenaMode;
  /** The fault case that was open, if any. */
  caseId: string | null;
}

/**
 * What to set the machine to on leaving Prove; null leaves it alone. A lesson or a fault case sets the
 * machine up its own way, so Explore gets a healthy one instead; an open case gets its machine back.
 */
export function machineAfterProve<I>(found: FoundMachine<I>, to: { mode: ArenaMode; caseId: string | null; storyOn: boolean }, baseline: I): I | null {
  // A story, a chapter or a newly opened case has just set the machine itself.
  if (to.storyOn || to.mode === 'guide' || to.mode === 'quiz') return null;
  if (to.mode === 'autopsy') {
    if (to.caseId && to.caseId !== found.caseId) return null;
    return to.caseId ? found.input : baseline;
  }
  return found.mode === 'lab' ? found.input : baseline;
}
