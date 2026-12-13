/**
 * Keeps this device's progress and the account's in step while someone is signed in. Loaded only
 * for signed-in visitors, after the page is idle. Sends a merge a few seconds after any change,
 * adopts the merged result, and stops quietly if the session has ended.
 */
import { learnerSnapshot, replaceLearner, subscribeLearner } from '@/lib/gibbs/learnerMemory';
import { missionsSnapshot, replaceMissions, subscribeMissions } from '@/lib/missions/progress';
import { replaceTours, subscribeTours, toursSnapshot } from '@/lib/tour/progress';
import { type CloudProgress, CloudProgressSchema } from './progress';
import { setAccountHint } from './state';

const DEBOUNCE_MS = 3_000;

let running = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;
let lastSent = '';
let unsubs: Array<() => void> = [];

export function localProgress(): CloudProgress {
  const learner = learnerSnapshot();
  return {
    missions: missionsSnapshot(),
    tours: toursSnapshot(),
    learner: learner.profile || learner.at > 0 ? learner : null,
  };
}

export function applyProgress(p: CloudProgress): void {
  replaceMissions(p.missions);
  replaceTours(p.tours);
  if (p.learner) replaceLearner(p.learner.profile, p.learner.at);
}

async function pushNow(): Promise<void> {
  const local = localProgress();
  const body = JSON.stringify({ progress: local });
  if (body === lastSent) return;
  const res = await fetch('/api/account/progress', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body,
    credentials: 'same-origin',
    keepalive: body.length < 60_000,
  });
  if (res.status === 401) {
    // Signed out elsewhere, or the 90 days ran out without a visit.
    setAccountHint(null);
    stopCloudSync();
    return;
  }
  if (!res.ok) return;
  const parsed = CloudProgressSchema.safeParse(((await res.json()) as { progress?: unknown }).progress);
  if (!parsed.success) return;
  applyProgress(parsed.data);
  lastSent = JSON.stringify({ progress: localProgress() });
}

/** Sync now (or right after the one already running). Resolves when done; never throws. */
export function syncNow(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const run = (inFlight ?? Promise.resolve())
    .then(pushNow)
    .catch(() => undefined)
    .finally(() => {
      if (inFlight === run) inFlight = null;
    });
  inFlight = run;
  return run;
}

function schedule() {
  if (!running) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), DEBOUNCE_MS);
}

function flushOnHide() {
  if (document.visibilityState === 'hidden' && timer) void syncNow();
}

export function startCloudSync(): Promise<void> {
  if (!running) {
    running = true;
    lastSent = '';
    unsubs = [subscribeMissions(schedule), subscribeTours(schedule), subscribeLearner(schedule)];
    document.addEventListener('visibilitychange', flushOnHide);
  }
  return syncNow();
}

export function stopCloudSync(): void {
  running = false;
  if (timer) clearTimeout(timer);
  timer = null;
  unsubs.forEach((u) => u());
  unsubs = [];
  document.removeEventListener('visibilitychange', flushOnHide);
}
