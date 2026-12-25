/** Which evening is tonight's, and the best minutes of light on this device. Apart from the game, so Home can ask without loading it. */
/** Everyone gets the same evening on the same day (UTC), so scores compare. */
export const EPOCH_DAY = 20_811; // 24 December 2026
export const eveningForDay = (ms: number): number => Math.max(1, Math.floor(ms / 86_400_000) - EPOCH_DAY);

const BEST_KEY = 'processx.power.best.v1';
/** Best minutes of light per evening, on this device. */
export function readBest(seed: number): number | null {
  try {
    const all = JSON.parse(window.localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>;
    return typeof all[seed] === 'number' ? all[seed] : null;
  } catch {
    return null;
  }
}
/** Returns true when this beats the best so far. */
export function saveBest(seed: number, litMin: number): boolean {
  const before = readBest(seed);
  if (before !== null && before >= litMin) return false;
  try {
    const all = JSON.parse(window.localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>;
    all[seed] = Math.round(litMin * 10) / 10;
    window.localStorage.setItem(BEST_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the score still shows.
  }
  return before !== null;
}
