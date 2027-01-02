/**
 * Sends one visit event to our own /api/events. Fire and forget: counting must never slow or break
 * a page. The visitor id is random and stays on this device.
 */
import { deviceOf } from '@/lib/feedback/device';
import type { EventName } from './events';

const VID_KEY = 'processx.vid.v1';
const LAST_DAY_KEY = 'processx.lastVisitDay.v1';

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
        (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16),
      );
}

/** Returns the device's visitor id, and whether it was just created (a first open). */
export function visitorId(): { vid: string; isNew: boolean } {
  try {
    const existing = window.localStorage.getItem(VID_KEY);
    if (existing) return { vid: existing, isNew: false };
    const vid = newId();
    window.localStorage.setItem(VID_KEY, vid);
    return { vid, isNew: true };
  } catch {
    return { vid: newId(), isNew: false };
  }
}

export function track(name: EventName, props?: Record<string, string | number | boolean>): void {
  if (typeof window === 'undefined') return;
  const body = JSON.stringify({ vid: visitorId().vid, name, ...(props ? { props } : {}) });
  try {
    const sent = navigator.sendBeacon?.('/api/events', new Blob([body], { type: 'application/json' }));
    if (sent) return;
  } catch {
    // fall through to fetch
  }
  void fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(
    () => undefined,
  );
}

const sentToday = new Set<string>();

/** For what a hand repeats: a slider's every tick, a part tapped twice. The same thing goes once a day from one page. */
export function trackOnce(name: EventName, props: Record<string, string | number | boolean>): void {
  const key = `${Math.floor(Date.now() / 86_400_000)} ${name} ${JSON.stringify(props)}`;
  if (sentToday.has(key)) return;
  sentToday.add(key);
  track(name, props);
}

/** Once per page load: first_open for a new device, return_visit on a new UTC day. */
export function trackVisit(): void {
  const { isNew } = visitorId();
  const today = new Date().toISOString().slice(0, 10);
  let lastDay: string | null = null;
  try {
    lastDay = window.localStorage.getItem(LAST_DAY_KEY);
    window.localStorage.setItem(LAST_DAY_KEY, today);
  } catch {
    // storage blocked: count nothing rather than guess
    return;
  }
  const visit = { path: window.location.pathname.slice(0, 60), device: deviceOf(navigator.userAgent, navigator.maxTouchPoints) };
  if (isNew) track('first_open', visit);
  else if (lastDay !== today) track('return_visit', visit);
}
