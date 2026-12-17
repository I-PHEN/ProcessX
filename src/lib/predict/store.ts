/** Today's Daily Predict on this device (and the last 30 days). Never throws. */
import type { PredictRecord } from './types';

const KEY = 'processx.predict.v1';

const BANDS = ['green', 'yellow', 'red'];
const CONFIDENCE = ['guess', 'fairly', 'very'];

/** Trust nothing from storage: a record that is not exactly the shape we write is no record. */
export function parseRecord(raw: unknown, day: string): PredictRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.day !== day) return null;
  if (!Array.isArray(r.answers)) return null;
  for (const a of r.answers) {
    if (!a || typeof a !== 'object') return null;
    const x = a as Record<string, unknown>;
    if (x.index !== 0 && x.index !== 1 && x.index !== 2) return null;
    if (typeof x.guess !== 'number' || !Number.isFinite(x.guess)) return null;
    if (typeof x.confidence !== 'string' || !CONFIDENCE.includes(x.confidence)) return null;
  }
  if (!Array.isArray(r.bands) || r.bands.length > 3 || !r.bands.every((b) => typeof b === 'string' && BANDS.includes(b))) return null;
  if (r.completedAt !== null && (typeof r.completedAt !== 'number' || !Number.isFinite(r.completedAt))) return null;
  if (r.uploaded !== undefined && typeof r.uploaded !== 'boolean') return null;
  return { ...(r as unknown as PredictRecord), uploaded: r.uploaded === true };
}

function readAll(): Record<string, unknown> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function readRecord(day: string): PredictRecord | null {
  return parseRecord(readAll()[day], day);
}

export function writeRecord(r: PredictRecord): void {
  const all: Record<string, unknown> = { ...readAll(), [r.day]: r };
  const keep = Object.keys(all).sort().slice(-30);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep.map((k) => [k, all[k]]))));
  } catch {
    // storage full or blocked: today still plays, it just is not remembered
  }
}
