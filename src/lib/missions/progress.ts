/** Which missions a student has finished, kept in their browser. */

const KEY = 'processx.missions.v1';
const listeners = new Set<() => void>();
let cache: { done: string[]; seenLabs: string[] } | null = null;

function read(): { done: string[]; seenLabs: string[] } {
  if (cache) return cache;
  if (typeof window === 'undefined') return { done: [], seenLabs: [] };
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as {
      done?: unknown;
      seenLabs?: unknown;
    };
    cache = {
      done: Array.isArray(raw.done) ? raw.done.filter((x): x is string => typeof x === 'string') : [],
      seenLabs: Array.isArray(raw.seenLabs)
        ? raw.seenLabs.filter((x): x is string => typeof x === 'string')
        : [],
    };
  } catch {
    cache = { done: [], seenLabs: [] };
  }
  return cache;
}

function write(next: { done: string[]; seenLabs: string[] }): void {
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage blocked: progress lasts for this page only
  }
  listeners.forEach((fn) => fn());
}

export function missionsDone(): string[] {
  return read().done;
}

export function markMissionDone(id: string): void {
  const cur = read();
  if (cur.done.includes(id)) return;
  write({ ...cur, done: [...cur.done, id] });
}

/** True the first time a student opens this lab, so the mission list can greet them once. */
export function firstVisitToLab(lab: string): boolean {
  const cur = read();
  if (cur.seenLabs.includes(lab)) return false;
  write({ ...cur, seenLabs: [...cur.seenLabs, lab] });
  return true;
}

export function subscribeMissions(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const EMPTY: string[] = [];
export const missionsDoneServer = () => EMPTY;

/** A copy of everything kept here, for cloud sync. */
export function missionsSnapshot(): { done: string[]; seenLabs: string[] } {
  const cur = read();
  return { done: [...cur.done], seenLabs: [...cur.seenLabs] };
}

/** Replaces the local copy with the merged one from the cloud. No-op when nothing changed. */
export function replaceMissions(next: { done: string[]; seenLabs: string[] }): void {
  const cur = read();
  if (JSON.stringify(cur) === JSON.stringify(next)) return;
  write({ done: [...next.done], seenLabs: [...next.seenLabs] });
}
