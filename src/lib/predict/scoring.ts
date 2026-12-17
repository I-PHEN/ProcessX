/** How close a guess was, and the result a student can share without giving the answers away. */
import type { Band } from './types';

export function scoreGuess(bands: { green: number; yellow: number }, guess: number, truth: number): Band {
  const off = Math.abs(guess - truth);
  // A tiny tolerance so a guess exactly on a band edge is never lost to floating point.
  if (off <= bands.green + 1e-9) return 'green';
  if (off <= bands.yellow + 1e-9) return 'yellow';
  return 'red';
}

const POINTS: Record<Band, number> = { green: 1, yellow: 0.5, red: 0 };

export function accuracyPct(bands: Band[]): number {
  if (bands.length === 0) return 0;
  return Math.round((bands.reduce((s, b) => s + POINTS[b], 0) / bands.length) * 100);
}

const WORD: Record<Band, string> = { green: 'Close', yellow: 'Near', red: 'Off' };

/** The words for a band, for the reveal and for screen readers. */
export function bandWord(b: Band): string {
  return WORD[b];
}

const SQUARE: Record<Band, string> = { green: '🟩', yellow: '🟨', red: '🟥' };

export function squares(bands: Band[]): string {
  return bands.map((b) => SQUARE[b]).join('');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shareText(dayKey: string, bands: Band[], url: string): string {
  const [, m, d] = dayKey.split('-').map(Number);
  return `ProcessX Daily Predict · ${d} ${MONTHS[m - 1]}\n${squares(bands)}\n${url}`;
}
