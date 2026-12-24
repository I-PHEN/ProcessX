/** When "Ask Gibbs about this part" may float beside a part. */
import type { ArenaMode } from './types';

/** After this many taps the student knows; the bubble stops coming. */
export const ASK_BUBBLE_TIRES_AFTER = 3;
const KEY = 'processx.askPart.v1';

export function askBubbleAllowed(now: {
  mode: ArenaMode;
  storyOn: boolean;
  talking: boolean;
  gibbsPanelOpen: boolean;
  inspectorOpen: boolean;
  uses: number;
}): boolean {
  // In Autopsy and Quiz the part may be the answer.
  if (now.mode === 'autopsy' || now.mode === 'quiz') return false;
  if (now.storyOn || now.talking || now.gibbsPanelOpen || now.inspectorOpen) return false;
  return now.uses < ASK_BUBBLE_TIRES_AFTER;
}

export function askBubbleUses(): number {
  try {
    return Number(window.localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
}

export function countAskBubbleUse(): void {
  try {
    window.localStorage.setItem(KEY, String(askBubbleUses() + 1));
  } catch {
    // storage blocked: the bubble keeps coming, which is harmless
  }
}
