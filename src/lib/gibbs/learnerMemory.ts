/**
 * Memory of one student for Gibbs. Lives in localStorage on this device, is sent with each question,
 * and is erased by "Forget me". When the student is signed in it also syncs to their account, so
 * Gibbs remembers them on every device; when they are not, nothing here leaves the browser.
 */
import { type LearnerProfile, LearnerProfileSchema } from './learner';

const STORAGE_KEY = 'processx.gibbs.learner.v1';
/** When this device last changed the memory, so cloud sync can tell the newest copy. */
const AT_KEY = 'processx.gibbs.learner.at';
const listeners = new Set<() => void>();
let cache: LearnerProfile | null | undefined;

function empty(): LearnerProfile {
  return { labsVisited: [], recentQuestions: [], missedChecks: [], missionsDone: [], turns: 0 };
}

export function loadLearner(): LearnerProfile | null {
  if (typeof window === 'undefined') return null;
  if (cache !== undefined) return cache;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? LearnerProfileSchema.safeParse(JSON.parse(raw)) : null;
    cache = parsed?.success ? parsed.data : null;
  } catch {
    cache = null;
  }
  return cache;
}

function save(next: LearnerProfile | null, at = Date.now()): void {
  cache = next;
  try {
    if (next) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.setItem(AT_KEY, String(at));
  } catch {
    // storage full or blocked: memory just lasts for this page
  }
  listeners.forEach((fn) => fn());
}

function update(fn: (p: LearnerProfile) => LearnerProfile): void {
  if (typeof window === 'undefined') return;
  save(fn(loadLearner() ?? empty()));
}

function pushFront(list: string[], item: string, max: number): string[] {
  const clean = item.replace(/\s+/g, ' ').trim();
  if (!clean) return list;
  return [clean, ...list.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, max);
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

const NAME_PATTERN = /\b(?:my name is|call me|i am called|i'm called)\s+([A-Z][\p{L}'-]{1,30})/iu;

/** Picks up "my name is Ama" or "call me Kofi" from what the student says. */
export function detectName(text: string): string | null {
  const m = text.match(NAME_PATTERN);
  if (!m) return null;
  const name = m[1];
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function recordLabVisit(equipment: string): void {
  if (loadLearner()?.labsVisited[0] === equipment) return;
  update((p) => ({ ...p, labsVisited: pushFront(p.labsVisited, equipment, 5) }));
}

export function recordQuestion(text: string): void {
  const name = detectName(text);
  update((p) => ({
    ...p,
    ...(name ? { name } : {}),
    turns: Math.min(100_000, p.turns + 1),
    recentQuestions: pushFront(p.recentQuestions, clip(text, 120), 5),
  }));
}

export function recordMissedCheck(prompt: string): void {
  update((p) => ({ ...p, missedChecks: pushFront(p.missedChecks, clip(prompt, 140), 4) }));
}

export function recordMissionDone(title: string): void {
  update((p) => ({ ...p, missionsDone: pushFront(p.missionsDone, clip(title, 60), 9) }));
}

export function forgetLearner(): void {
  if (typeof window === 'undefined') return;
  save(null);
}

export function subscribeLearner(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** True when there is something remembered worth offering to forget. */
export function hasLearnerMemory(): boolean {
  const p = loadLearner();
  return Boolean(
    p && (p.name || p.turns > 0 || p.missedChecks.length > 0 || p.missionsDone.length > 0),
  );
}

export const hasLearnerMemoryServer = () => false;

/** The memory and when it last changed here, for cloud sync. `at` is 0 when it never changed. */
export function learnerSnapshot(): { profile: LearnerProfile | null; at: number } {
  if (typeof window === 'undefined') return { profile: null, at: 0 };
  let at = 0;
  try {
    at = Number.parseInt(window.localStorage.getItem(AT_KEY) ?? '0', 10) || 0;
  } catch {
    at = 0;
  }
  return { profile: loadLearner(), at };
}

/** Takes the newer copy from the cloud, keeping its timestamp. No-op when nothing changed. */
export function replaceLearner(profile: LearnerProfile | null, at: number): void {
  if (typeof window === 'undefined') return;
  const cur = learnerSnapshot();
  if (cur.at === at && JSON.stringify(cur.profile) === JSON.stringify(profile)) return;
  save(profile, at);
}
