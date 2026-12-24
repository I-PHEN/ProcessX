/**
 * Tiny, always-loaded account state for the browser. Holds no secrets: the session itself lives in
 * an http-only cookie. This only remembers that this device signed in (and the first name to show),
 * so the header can show the right button with no request, and first-time visitors make none.
 */

import { track } from '@/lib/analytics/track';
import { AUTH_RETURN_PARAM, homeCookie } from '@/lib/frontDoor/rules';

const KEY = 'processx.account.v1';

export interface AccountHint {
  name: string;
}

export { AUTH_RETURN_PARAM };
/** This page load came straight back from signing in. Read before the flag is taken off the address. */
export const BACK_FROM_SIGN_IN = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has(AUTH_RETURN_PARAM);
/** Query flag an emailed link comes back with when it has expired or was already used. */
export const AUTH_ERROR_PARAM = 'px_auth_error';

export type PanelReason = 'header' | 'save-plant' | 'mission' | 'gibbs' | 'lab' | 'shift' | 'living' | 'win';

/** Set at build time from the deployment's settings (next.config.ts). */
export const ACCOUNTS_ENABLED = process.env.NEXT_PUBLIC_ACCOUNTS === '1';
export const GOOGLE_SIGNIN_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === '1';
export const EMAIL_SIGNIN_ENABLED = process.env.NEXT_PUBLIC_EMAIL_SIGNIN === '1';

/** Fired on `window` when this device goes from signed out to signed in. */
export const SIGNED_IN_EVENT = 'processx:signed-in';

/**
 * Lets the cover step aside for someone signed in (see src/proxy.ts). Clearing always works, even
 * with accounts off, so a leftover cookie can be removed; setting it needs accounts on.
 */
export function syncHomeCookie(signedIn: boolean): void {
  if ((signedIn && !ACCOUNTS_ENABLED) || typeof document === 'undefined') return;
  try {
    document.cookie = homeCookie(signedIn, window.location.protocol === 'https:');
  } catch {
    // cookies blocked: the cover simply shows, as for a guest
  }
}

const listeners = new Set<() => void>();
let cache: AccountHint | null | undefined;

function emit() {
  listeners.forEach((fn) => fn());
}

export function accountHint(): AccountHint | null {
  if (typeof window === 'undefined') return null;
  if (cache !== undefined) return cache;
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as { name?: unknown } | null;
    cache = raw && typeof raw.name === 'string' ? { name: raw.name.slice(0, 40) } : null;
  } catch {
    cache = null;
  }
  return cache;
}

export const accountHintServer = () => null;

export function setAccountHint(hint: AccountHint | null): void {
  const wasSignedIn = accountHint() !== null;
  cache = hint;
  try {
    if (hint) window.localStorage.setItem(KEY, JSON.stringify(hint));
    else window.localStorage.removeItem(KEY);
  } catch {
    // storage blocked: the header just shows "Sign in" next visit
  }
  syncHomeCookie(hint !== null);
  if (!wasSignedIn && hint) {
    track('signed_in');
    window.dispatchEvent(new Event(SIGNED_IN_EVENT));
  }
  emit();
}

export function subscribeAccountHint(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// The panel is one per page, owned by AccountHost; anything can ask it to open.
type PanelListener = (reason: PanelReason) => void;
const panelListeners = new Set<PanelListener>();

export function openAccountPanel(reason: PanelReason = 'header'): void {
  panelListeners.forEach((fn) => fn(reason));
}

export function onOpenAccountPanel(fn: PanelListener): () => void {
  panelListeners.add(fn);
  return () => panelListeners.delete(fn);
}

/** Two letters for the avatar: "Ama Owusu" -> "AO", "Kofi" -> "K". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
  return (first + last).toUpperCase();
}
