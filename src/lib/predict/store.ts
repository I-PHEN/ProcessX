/** Today's Daily Predict on this device (and the last 30 days). Never throws. */
import type { PredictRecord } from './types';

const KEY = 'processx.predict.v1';

function readAll(): Record<string, PredictRecord> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, PredictRecord>) : {};
  } catch {
    return {};
  }
}

export function readRecord(day: string): PredictRecord | null {
  return readAll()[day] ?? null;
}

export function writeRecord(r: PredictRecord): void {
  const all = { ...readAll(), [r.day]: r };
  const keep = Object.keys(all).sort().slice(-30);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep.map((k) => [k, all[k]]))));
  } catch {
    // storage full or blocked: today still plays, it just is not remembered
  }
}
