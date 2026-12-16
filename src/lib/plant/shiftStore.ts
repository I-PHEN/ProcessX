/**
 * Shift of the day results on this device, and sending a run to the account to be ranked.
 * A run played signed out is kept (with its actions) so it can still be ranked after signing in.
 */
import { accountHint } from '@/lib/account/state';
import type { ShiftAction, ShiftPenalties } from './shift';

const KEY = 'processx.shifts.v1';
const PENDING_KEY = 'processx.shiftPending.v1';

export interface LocalShiftBest {
  shiftId: string;
  score: number;
}

export interface ShiftStanding {
  day: string;
  best: number | null;
  operators: number;
  beatPct: number | null;
}

export interface PendingShiftRun {
  day: string;
  shiftId: string;
  actions: ShiftAction[];
}

function readBests(): Record<string, LocalShiftBest> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, LocalShiftBest>) : {};
  } catch {
    return {};
  }
}

export function localShiftBest(day: string): LocalShiftBest | null {
  const b = readBests()[day];
  return b && typeof b.score === 'number' && typeof b.shiftId === 'string' ? b : null;
}

/** Keeps the best score per day, and only the last 60 days. */
export function recordLocalShift(day: string, shiftId: string, score: number): void {
  const all = readBests();
  const prev = all[day];
  if (!prev || score > prev.score) all[day] = { shiftId, score };
  const keep = Object.keys(all).sort().slice(-60);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep.map((k) => [k, all[k]]))));
  } catch {
    // storage blocked
  }
}

export function savePendingShift(run: PendingShiftRun): void {
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify(run));
  } catch {
    // storage blocked
  }
}

export function takePendingShift(): PendingShiftRun | null {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    window.localStorage.removeItem(PENDING_KEY);
    const run = raw ? (JSON.parse(raw) as PendingShiftRun) : null;
    return run && typeof run.day === 'string' && Array.isArray(run.actions) ? run : null;
  } catch {
    return null;
  }
}

export interface RankedShift extends ShiftStanding {
  score: number;
  penalties: ShiftPenalties;
}

/** Sends a finished run to be replayed, scored and ranked. Null when signed out or it failed. */
export async function submitShift(run: PendingShiftRun): Promise<RankedShift | null> {
  if (!accountHint()) return null;
  try {
    const res = await fetch('/api/account/shift', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(run),
    });
    if (!res.ok) return null;
    return (await res.json()) as RankedShift;
  } catch {
    return null;
  }
}
