/**
 * What the four modes are called on screen, in the order a student meets them:
 * learn it, play with it, fix it, prove it. The ids stay as they were, because
 * links, saved progress and Gibbs' tools use them.
 */
import type { ArenaMode } from './types';

export const MODE_NAME: Readonly<Record<ArenaMode, string>> = {
  guide: 'Learn',
  lab: 'Explore',
  autopsy: 'Fix',
  quiz: 'Prove',
};

export interface ArenaModeTab {
  id: ArenaMode;
  label: string;
}

export const ARENA_MODES: readonly ArenaModeTab[] = (Object.keys(MODE_NAME) as ArenaMode[]).map((id) => ({
  id,
  label: MODE_NAME[id],
}));

/** For Gibbs' tools: he is handed the id, the student sees and says the name. */
export const MODE_IDS_FOR_GIBBS = `${ARENA_MODES.map((m) => `${m.id} (on screen: "${m.label}")`).join(', ')}. Say the on-screen name to the student, never the id.`;

/** What the caption player calls what is playing. */
export function captionLabel(script: { source: 'guide' | 'live_demo'; chapterIndex?: number }): string {
  if (script.source === 'live_demo') return 'Gibbs shows you';
  return script.chapterIndex === undefined ? 'Story' : `Episode ${script.chapterIndex + 1}`;
}
