/** "They have just finished something": raised by the story and by Fix, heard by the small question. */
import type { After, LabId } from './rules';

export interface Moment {
  lab: LabId;
  after: After;
  /** Which case, when it was one. */
  item?: string;
}

const listeners = new Set<(m: Moment) => void>();

export function justFinished(m: Moment): void {
  listeners.forEach((fn) => fn(m));
}

export function onJustFinished(fn: (m: Moment) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
