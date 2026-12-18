/** The browser side of the week: load it, save settings, and remember per device what was shown. */
import type { WeekSettings, WeekSummary } from './types';

export async function fetchWeek(): Promise<WeekSummary | null> {
  try {
    const res = await fetch('/api/account/week', { credentials: 'same-origin' });
    return res.ok ? ((await res.json()) as WeekSummary) : null;
  } catch {
    return null;
  }
}

export async function saveWeek(patch: Partial<WeekSettings>): Promise<WeekSettings | null> {
  try {
    const res = await fetch('/api/account/week', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    });
    return res.ok ? ((await res.json()) as { settings: WeekSettings }).settings : null;
  } catch {
    return null;
  }
}

const FLAGS_KEY = 'processx.week.v1';
type Flag = 'card' | 'goalMet';

function readFlags(): Partial<Record<Flag, string>> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(FLAGS_KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Partial<Record<Flag, string>>) : {};
  } catch {
    return {};
  }
}

/** True when this device already did `flag` for `week` (showed the card, counted the goal met). */
export function weekFlag(flag: Flag, week: string): boolean {
  return readFlags()[flag] === week;
}

export function setWeekFlag(flag: Flag, week: string): void {
  try {
    window.localStorage.setItem(FLAGS_KEY, JSON.stringify({ ...readFlags(), [flag]: week }));
  } catch {
    // storage blocked: the card may show again, which is harmless
  }
}
