/** Sending feedback from the browser, and remembering where the small question has been asked. */
import { track, visitorId } from '@/lib/analytics/track';
import { markTourSeen, tourSeen } from '@/lib/tour/progress';
import { afterAsking, askedKey, deviceOf, mayAsk, parseAskLog, type FormFeedback, type LabId, type MomentAnswer } from './rules';

const KEY = 'processx.asks.v1';

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readLog() {
  try {
    return parseAskLog(window.localStorage.getItem(KEY));
  } catch {
    // Storage blocked: nothing can be remembered, so never ask rather than ask every time.
    return { day: today(), count: Number.MAX_SAFE_INTEGER };
  }
}

export const mayAskNow = (lab: LabId): boolean => mayAsk({ today: today(), log: readLog(), labAsked: tourSeen(askedKey(lab)) });

export function markAsked(lab: LabId): void {
  markTourSeen(askedKey(lab));
  try {
    window.localStorage.setItem(KEY, JSON.stringify(afterAsking(readLog(), today())));
  } catch {
    // storage blocked: mayAskNow already says no
  }
}

export const thisDevice = () => deviceOf(navigator.userAgent, navigator.maxTouchPoints);

async function post(body: object): Promise<void> {
  const res = await fetch('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  });
  if (res.ok) return;
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(data.error ?? 'Could not send it right now.');
}

export async function sendAnswer(a: Omit<MomentAnswer, 'kind' | 'vid' | 'device'>): Promise<void> {
  // Counted once, with the answer; the line that may follow has the same id.
  if (!a.message) track('feedback_answered', { lab: a.lab, after: a.after, answer: a.answer });
  await post({ kind: 'moment', vid: visitorId().vid, device: thisDevice(), ...a });
}

export async function sendForm(f: Omit<FormFeedback, 'kind' | 'vid' | 'device' | 'page'>): Promise<void> {
  await post({ kind: 'form', vid: visitorId().vid, device: thisDevice(), page: window.location.pathname.slice(0, 200), ...f });
}
