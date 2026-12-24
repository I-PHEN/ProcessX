import type { ArenaMode } from '@/lib/arena/types';

/**
 * A lesson, a fault case or a question sets the machine up its own way. When the student leaves it,
 * the machine goes back to normal, unless the same step has already set it: Gibbs, a story, or the
 * quiz loading its first question.
 */
export function restoresMachine(from: ArenaMode, to: ArenaMode, alreadySet: boolean): boolean {
  return from !== 'lab' && from !== to && !alreadySet;
}
