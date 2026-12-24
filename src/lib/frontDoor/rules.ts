/**
 * The front door, as pure rules: who lands where, when to ask a guest to sign in, and when and how
 * to offer installing the app. No browser APIs here, so every case is checked in
 * scripts/validate-front-door.ts.
 */

/** Not a secret and grants nothing: it only says "this browser has signed in", so the cover can step aside. */
export const HOME_COOKIE = 'px_home';
/** Matches the 90-day session. */
export const HOME_COOKIE_MAX_AGE_S = 7_776_000;
/** `/?intro=1` always shows the cover ("Watch the intro"). */
export const INTRO_PARAM = 'intro';

export function homeCookie(signedIn: boolean, secure: boolean): string {
  const base = `${HOME_COOKIE}=${signedIn ? '1' : ''}; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`;
  return `${base}; Max-Age=${signedIn ? HOME_COOKIE_MAX_AGE_S : 0}`;
}

function withQuery(path: string, search: URLSearchParams): string {
  const q = search.toString();
  return q ? `${path}?${q}` : path;
}

/**
 * Whether the proxy should believe the Home cookie. With accounts off (a deployment that turned them
 * off after people signed in), a leftover cookie is ignored, so nobody is stranded on Home.
 */
export function homeCookieCounts(cookieValue: string | undefined, accountsEnabled: boolean): boolean {
  return accountsEnabled && cookieValue === '1';
}

/** Query flag a Google or emailed-link sign-in comes back with, so the page knows a session was just made. */
export const AUTH_RETURN_PARAM = 'px_auth';

/** Where someone lands after signing in: Home from the cover, or the lab or plant they were in the middle of. */
export function afterSignIn(pathname: string): string {
  return pathname === '/' ? '/home' : pathname;
}

/** Where a request for the cover or Home should go instead, or null to serve it. */
export function frontDoorRedirect(pathname: string, search: URLSearchParams, hasHomeCookie: boolean): string | null {
  if (pathname === '/' && hasHomeCookie && !search.has(INTRO_PARAM)) return withQuery('/home', search);
  // Straight back from signing in: the cookie is only written once the page has checked the session.
  if (pathname === '/home' && search.has(AUTH_RETURN_PARAM)) return null;
  if (pathname === '/home' && !hasHomeCookie) return withQuery('/', search);
  return null;
}

export const MAX_WIN_SIGNIN_ASKS = 3;

export interface WinAskState {
  asks: number;
}

/** After a win (a prediction answered, a result seen): ask a guest to sign in, three times at most. */
export function shouldAskSignInAfterWin(state: WinAskState, signedIn: boolean, accountsEnabled: boolean): boolean {
  return accountsEnabled && !signedIn && state.asks < MAX_WIN_SIGNIN_ASKS;
}

export type InstallPlatform = 'installed' | 'native' | 'ios' | 'in-app' | 'unsupported';

const IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|WhatsApp|Line\/|Snapchat|TikTok|GSA\/|LinkedInApp|Twitter|Pinterest|\bwv\b/i;
const IOS = /iPhone|iPad|iPod/i;

/** iPadOS 13+ sends a Macintosh desktop UA; only a touch screen tells it apart from a real Mac. */
export function installPlatform(o: {
  ua: string;
  standalone: boolean;
  hasPrompt: boolean;
  touchPoints?: number;
}): InstallPlatform {
  if (o.standalone) return 'installed';
  if (IN_APP.test(o.ua)) return 'in-app';
  if (o.hasPrompt) return 'native';
  if (IOS.test(o.ua) || (/Macintosh/.test(o.ua) && (o.touchPoints ?? 0) > 1)) return 'ios';
  return 'unsupported';
}

export const MAX_INSTALL_ASKS = 2;

export interface InstallAskState {
  asks: number;
  signedInVisits: number;
  lastVisitDay: string | null;
  /** The UTC day an offer was last shown, so the visit offer never shows twice in one day. */
  lastAskDay: string | null;
}

export const EMPTY_INSTALL_ASK: InstallAskState = { asks: 0, signedInVisits: 0, lastVisitDay: null, lastAskDay: null };

/** One visit per UTC day while signed in. */
export function recordSignedInVisit(state: InstallAskState, dayKey: string): InstallAskState {
  if (state.lastVisitDay === dayKey) return state;
  return { ...state, signedInVisits: state.signedInVisits + 1, lastVisitDay: dayKey };
}

export type InstallTrigger = 'signed-in' | 'visit';

/**
 * Right after sign-in; then from the third signed-in visit on, never twice on the same day; at most
 * MAX_INSTALL_ASKS offers in all.
 */
export function shouldOfferInstall(
  state: InstallAskState,
  trigger: InstallTrigger,
  platform: InstallPlatform,
  today?: string,
): boolean {
  if (platform === 'installed' || platform === 'unsupported') return false;
  if (state.asks >= MAX_INSTALL_ASKS) return false;
  if (trigger === 'signed-in') return state.asks === 0;
  if (today !== undefined && state.lastAskDay === today) return false;
  return state.signedInVisits >= 3;
}
