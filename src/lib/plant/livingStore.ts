/**
 * Where the living plant is kept in the browser, and how it reaches the account.
 *
 * The device copy is written every half minute and whenever the page is hidden, so closing the
 * tab never loses more than a few seconds of plant. When signed in, the copy also goes to the
 * account (at most every few minutes, and on the way out), and on opening the page the newer of
 * the two is used, so the same plant carries on from a phone to a laptop.
 */
import { accountHint, setAccountHint } from '@/lib/account/state';
import { parseLivingSave, type LivingPlantSave } from './living';

export const LIVING_KEY = 'processx.livingPlant.v1';

export function readLocalLiving(): LivingPlantSave | null {
  try {
    const raw = window.localStorage.getItem(LIVING_KEY);
    return raw ? parseLivingSave(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeLocalLiving(save: LivingPlantSave): void {
  try {
    window.localStorage.setItem(LIVING_KEY, JSON.stringify(save));
  } catch {
    // storage full or blocked: the plant still runs, it just will not be there next time
  }
}

export function clearLocalLiving(): void {
  try {
    window.localStorage.removeItem(LIVING_KEY);
  } catch {
    // nothing to do
  }
}

/** The account's copy, or null when signed out, offline or none is stored. */
export async function fetchCloudLiving(): Promise<LivingPlantSave | null> {
  if (!accountHint()) return null;
  try {
    const res = await fetch('/api/account/living', { credentials: 'same-origin' });
    if (res.status === 401) {
      setAccountHint(null);
      return null;
    }
    if (!res.ok) return null;
    return parseLivingSave(((await res.json()) as { plant?: unknown }).plant);
  } catch {
    return null;
  }
}

/** Offers this copy to the account; returns the one the account keeps (newest wins). */
export async function pushCloudLiving(save: LivingPlantSave, leaving = false): Promise<LivingPlantSave | null> {
  if (!accountHint()) return null;
  const body = JSON.stringify({ plant: save });
  try {
    const res = await fetch('/api/account/living', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body,
      keepalive: leaving && body.length < 60_000,
    });
    if (res.status === 401) {
      setAccountHint(null);
      return null;
    }
    if (!res.ok) return null;
    return parseLivingSave(((await res.json()) as { plant?: unknown }).plant);
  } catch {
    return null;
  }
}

/** Pick the copy written last. */
export function newerSave(a: LivingPlantSave | null, b: LivingPlantSave | null): LivingPlantSave | null {
  if (!a) return b;
  if (!b) return a;
  return b.savedAtMs > a.savedAtMs ? b : a;
}
