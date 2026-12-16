/**
 * A "win" is the moment a student sees the truth after predicting it: the walkthrough's your-turn
 * result, or a Daily Predict result. The first one is when ProcessX asks them to sign in (piece 2
 * listens for FIRST_WIN_EVENT). Stored on the device so it is first only once.
 */
export const FIRST_WIN_EVENT = 'processx:first-win';
const KEY = 'processx.firstWin.v1';

export type WinSource = 'walkthrough' | 'predict';

export function recordWin(source: WinSource): { first: boolean } {
  let first = false;
  try {
    if (!window.localStorage.getItem(KEY)) {
      window.localStorage.setItem(KEY, JSON.stringify({ source, at: Date.now() }));
      first = true;
    }
  } catch {
    first = false;
  }
  window.dispatchEvent(new CustomEvent(FIRST_WIN_EVENT, { detail: { source, first } }));
  return { first };
}
