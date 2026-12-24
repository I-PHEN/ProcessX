import type { ArenaMode } from '@/lib/arena/types';

/**
 * A lesson or a fault case sets the machine up its own way. When the student leaves it, the machine goes
 * back to normal, unless the same step has already set it: Gibbs or a story. Prove puts back its own
 * (`src/lib/prove/restore.ts`).
 */
export function restoresMachine(from: ArenaMode, to: ArenaMode, alreadySet: boolean): boolean {
  return from !== 'lab' && from !== 'quiz' && from !== to && !alreadySet;
}
