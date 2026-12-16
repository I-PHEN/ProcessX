# Phase 3 · Piece 2: The front door and capture — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Signed-in students (and the installed app) land on a simple Home instead of the hero, with Plants and Me one tap away; newcomers are asked to sign in right after their first win, and asked to install right after they sign in.

**Architecture:** One small set of pure rules (`src/lib/frontDoor/rules.ts`) decides redirects, when to ask for sign-in and when and how to offer install; a bun check proves them. A non-secret cookie `px_home=1`, written wherever the device's sign-in hint changes (`setAccountHint`), lets a Next.js proxy (`src/proxy.ts`) send `/` to `/home` before the hero ever paints. Home, Plants and Me are light client pages with a shared bottom tab bar and no 3D. A global `InstallHost` captures the browser's install prompt and shows one install sheet per platform.

**Tech Stack:** Next.js 16.1 App Router (proxy file convention: `src/proxy.ts` exporting `proxy` and `config`), React 19, TypeScript, Tailwind classes plus the design tokens in `src/lib/design/tokens.ts`, bun for checks.

**Design document:** `docs/superpowers/specs/2026-12-16-phase-3-comeback-loop-design.md` § 5 (and § 2 decisions).

## Global Constraints

- Who lands where (§ 5.1): first-time visitor → hero `/`; returning guest → hero `/` (with the "Your plant" card, which also invites sign-in); signed in (browser) → `/` redirects to `/home`; installed app → opens `/home` (`start_url` `/home?source=app`).
- The cookie `px_home=1` is not a secret and grants nothing; `/home` still checks the real session and sends an expired one to `/`.
- `/?intro=1` always shows the hero ("Watch the intro").
- Home shows only two things plus the tab bar: the Today card and the Your plant picture card, under one "Hi <first name>" line. No 3D on Home. Bottom bar: Home · Plants · Me.
- Daily Predict (piece 3) is not built yet: until it lands, the Today card shows today's shift of the day. Week dots, weekly goal and notifications are piece 4: leave them out.
- Sign-in ask after a win: title "Save your plant and your streak", line "10 seconds, no password."; at most 3 asks in total; "Not now" is remembered and the ask comes back after the next win.
- Install: right after sign-in; once more on the third signed-in visit; then only on the Me page. Android/desktop Chromium: one "Install ProcessX" button (`beforeinstallprompt`); iPhone/iPad: two picture steps (Share → Add to Home Screen); in-app browsers: "Open in Chrome or Safari to install" with a copy-link button; hidden when installed (`display-mode: standalone`).
- Count with the existing `track()` (`src/lib/analytics/track.ts`): `signin_prompt_shown`, `signed_in`, `install_prompt_shown`, `installed`.
- Tone: calm and serious; no confetti, coins or badges.
- Phones first: every new screen works at 375 px wide; the tab bar respects `env(safe-area-inset-bottom)`.
- Keep every existing check green and `npm run perf:budget` unchanged (home ≤ 290 draw calls; the hero is untouched).
- Do not edit `.github/workflows/*` (the push token lacks the `workflow` scope).
- On Windows, link `node_modules` into a worktree with `cmd /c mklink /J node_modules C:\Users\Michael\flowsheet\node_modules`; before removing a worktree, delete its `.next` and run `cmd /c rmdir node_modules` first.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File map

| File | Status | Responsibility |
|---|---|---|
| `src/lib/frontDoor/rules.ts` | new | Pure rules: cookie string, redirects, sign-in ask policy, install platform and ask policy |
| `src/lib/frontDoor/memory.ts` | new | Device memory for the ask counters (localStorage, never throws) |
| `scripts/validate-front-door.ts` | new | `npm run validate:front-door` |
| `src/lib/account/state.ts` | modify | Sets/clears `px_home` with the sign-in hint; `signed_in` event; `SIGNED_IN_EVENT`; `'win'` panel reason |
| `src/components/account/AccountHost.tsx` | modify | Syncs the cookie on load; opens the sign-in sheet after a win |
| `src/components/account/AccountPanel.tsx` | modify | Title and line for the `'win'` reason |
| `src/proxy.ts` | new | `/` → `/home` with the cookie; `/home` → `/` without it |
| `src/app/manifest.ts` | modify | `start_url: '/home?source=app'` |
| `src/lib/plant/useLivingPeek.ts` | new | "Your plant kept running" status, shared by the hero card, Home and Plants |
| `src/components/cover/YourPlantCard.tsx` | modify | Uses `useLivingPeek`; guests get "Sign in to get your own Home" |
| `src/components/app/AppTabBar.tsx` | new | Home · Plants · Me bottom bar |
| `src/components/home/TodayCard.tsx` | new | Today card (shift of the day until piece 3) |
| `src/components/home/HomePlantCard.tsx` | new | Your plant picture card |
| `src/components/home/HomeScreen.tsx` | new | The Home screen and its session guard |
| `src/app/home/page.tsx` | new | `/home` |
| `src/components/plant/PlantArena.tsx` | modify | `/plant?open=shift` opens the Tanks tab |
| `src/components/home/PlantsScreen.tsx` | new | Whole plants and single units |
| `src/app/plants/page.tsx` | new | `/plants` |
| `src/lib/frontDoor/install.ts` | new | Browser install store: captured prompt, open-sheet signal, platform now |
| `src/components/app/InstallSheet.tsx` | new | The install sheet, one layout per platform |
| `src/components/app/InstallHost.tsx` | new | Captures the prompt, decides when to ask, renders the sheet |
| `src/app/providers.tsx` | modify | Mounts `InstallHost` |
| `src/components/home/MeScreen.tsx` | new | Account, install, intro, feedback |
| `src/app/me/page.tsx` | new | `/me` |
| `package.json` | modify | `validate:front-door` |

---

### Task 1: The front-door rules and their check

**Files:**
- Create: `src/lib/frontDoor/rules.ts`, `src/lib/frontDoor/memory.ts`, `scripts/validate-front-door.ts`
- Modify: `package.json` (add `"validate:front-door": "bun scripts/validate-front-door.ts",` after `validate:events`)

**Interfaces:**
- Produces (all from `src/lib/frontDoor/rules.ts`):
  - `HOME_COOKIE = 'px_home'`, `HOME_COOKIE_MAX_AGE_S = 7_776_000`, `INTRO_PARAM = 'intro'`
  - `homeCookie(signedIn: boolean, secure: boolean): string`
  - `frontDoorRedirect(pathname: string, search: URLSearchParams, hasHomeCookie: boolean): string | null`
  - `MAX_WIN_SIGNIN_ASKS = 3`; `interface WinAskState { asks: number }`; `shouldAskSignInAfterWin(state: WinAskState, signedIn: boolean, accountsEnabled: boolean): boolean`
  - `type InstallPlatform = 'installed' | 'native' | 'ios' | 'in-app' | 'unsupported'`; `installPlatform(o: { ua: string; standalone: boolean; hasPrompt: boolean }): InstallPlatform`
  - `MAX_INSTALL_ASKS = 2`; `interface InstallAskState { asks: number; signedInVisits: number; lastVisitDay: string | null }`; `EMPTY_INSTALL_ASK: InstallAskState`; `recordSignedInVisit(state: InstallAskState, dayKey: string): InstallAskState`; `type InstallTrigger = 'signed-in' | 'visit'`; `shouldOfferInstall(state: InstallAskState, trigger: InstallTrigger, platform: InstallPlatform): boolean`
- Produces (from `src/lib/frontDoor/memory.ts`): `readWinAsk(): WinAskState`, `writeWinAsk(s: WinAskState): void`, `readInstallAsk(): InstallAskState`, `writeInstallAsk(s: InstallAskState): void`, `todayKey(ms?: number): string` (UTC `YYYY-MM-DD`)

- [ ] **Step 1: Write the failing check**

Create `scripts/validate-front-door.ts`:

```ts
/**
 * The front door: who lands where, when ProcessX asks someone to sign in, and when and how it
 * offers to install. Pure rules, so every case is checked here without a browser.
 *
 *   bun scripts/validate-front-door.ts
 */
import assert from 'node:assert/strict';
import {
  EMPTY_INSTALL_ASK,
  frontDoorRedirect,
  homeCookie,
  installPlatform,
  MAX_WIN_SIGNIN_ASKS,
  recordSignedInVisit,
  shouldAskSignInAfterWin,
  shouldOfferInstall,
} from '../src/lib/frontDoor/rules';

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

const q = (s = '') => new URLSearchParams(s);

console.log('Who lands where');
await check('signed in: the cover sends you Home, keeping the query', () => {
  assert.equal(frontDoorRedirect('/', q(), true), '/home');
  assert.equal(frontDoorRedirect('/', q('source=app'), true), '/home?source=app');
});
await check('guests always see the cover; Home without the cookie goes back to the cover', () => {
  assert.equal(frontDoorRedirect('/', q(), false), null);
  assert.equal(frontDoorRedirect('/home', q('source=app'), false), '/?source=app');
  assert.equal(frontDoorRedirect('/home', q(), true), null);
});
await check('"Watch the intro" shows the cover even when signed in', () => {
  assert.equal(frontDoorRedirect('/', q('intro=1'), true), null);
});
await check('other pages are never redirected', () => {
  for (const p of ['/plant', '/plants', '/me', '/labs', '/lab/cstr']) {
    assert.equal(frontDoorRedirect(p, q(), true), null);
    assert.equal(frontDoorRedirect(p, q(), false), null);
  }
});
await check('the cookie is site-wide, lax, secure on https, and cleared on sign-out', () => {
  assert.equal(homeCookie(true, true), 'px_home=1; Path=/; SameSite=Lax; Secure; Max-Age=7776000');
  assert.equal(homeCookie(true, false), 'px_home=1; Path=/; SameSite=Lax; Max-Age=7776000');
  assert.equal(homeCookie(false, true), 'px_home=; Path=/; SameSite=Lax; Secure; Max-Age=0');
});

console.log('\nAsking to sign in after a win');
await check('asks a signed-out visitor after each win, three times at most', () => {
  for (let asks = 0; asks < MAX_WIN_SIGNIN_ASKS; asks += 1) {
    assert.equal(shouldAskSignInAfterWin({ asks }, false, true), true);
  }
  assert.equal(shouldAskSignInAfterWin({ asks: MAX_WIN_SIGNIN_ASKS }, false, true), false);
});
await check('never asks someone signed in, or when accounts are off', () => {
  assert.equal(shouldAskSignInAfterWin({ asks: 0 }, true, true), false);
  assert.equal(shouldAskSignInAfterWin({ asks: 0 }, false, false), false);
});

console.log('\nInstall');
const UA = {
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  androidWebView: 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
  iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0',
  desktopFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
};
await check('platform: installed, native prompt, iPhone steps, in-app browser, unsupported', () => {
  assert.equal(installPlatform({ ua: UA.android, standalone: true, hasPrompt: true }), 'installed');
  assert.equal(installPlatform({ ua: UA.android, standalone: false, hasPrompt: true }), 'native');
  assert.equal(installPlatform({ ua: UA.iphoneSafari, standalone: false, hasPrompt: false }), 'ios');
  assert.equal(installPlatform({ ua: UA.iphoneChrome, standalone: false, hasPrompt: false }), 'ios');
  assert.equal(installPlatform({ ua: UA.iphoneInstagram, standalone: false, hasPrompt: false }), 'in-app');
  assert.equal(installPlatform({ ua: UA.androidWebView, standalone: false, hasPrompt: false }), 'in-app');
  assert.equal(installPlatform({ ua: UA.desktopFirefox, standalone: false, hasPrompt: false }), 'unsupported');
});
await check('signed-in visits count once per day', () => {
  let s = recordSignedInVisit(EMPTY_INSTALL_ASK, '2026-12-16');
  s = recordSignedInVisit(s, '2026-12-16');
  assert.equal(s.signedInVisits, 1);
  s = recordSignedInVisit(s, '2026-12-17');
  assert.equal(s.signedInVisits, 2);
});
await check('offers right after sign-in, once more on the third signed-in visit, then never', () => {
  assert.equal(shouldOfferInstall(EMPTY_INSTALL_ASK, 'signed-in', 'native'), true);
  const afterFirst = { asks: 1, signedInVisits: 1, lastVisitDay: '2026-12-16' };
  assert.equal(shouldOfferInstall(afterFirst, 'signed-in', 'native'), false);
  assert.equal(shouldOfferInstall({ ...afterFirst, signedInVisits: 2 }, 'visit', 'native'), false);
  assert.equal(shouldOfferInstall({ ...afterFirst, signedInVisits: 3 }, 'visit', 'ios'), true);
  assert.equal(shouldOfferInstall({ ...afterFirst, signedInVisits: 4 }, 'visit', 'ios'), false);
  assert.equal(shouldOfferInstall({ asks: 2, signedInVisits: 3, lastVisitDay: null }, 'visit', 'native'), false);
});
await check('never offers when installed or when the browser cannot install', () => {
  assert.equal(shouldOfferInstall(EMPTY_INSTALL_ASK, 'signed-in', 'installed'), false);
  assert.equal(shouldOfferInstall(EMPTY_INSTALL_ASK, 'signed-in', 'unsupported'), false);
  assert.equal(shouldOfferInstall(EMPTY_INSTALL_ASK, 'signed-in', 'in-app'), true);
});

console.log(`\n${passed} front door checks passed.`);
```

Add to `package.json` scripts after `validate:events`: `"validate:front-door": "bun scripts/validate-front-door.ts",`

- [ ] **Step 2: Run it to see it fail**

Run: `npm run validate:front-door`
Expected: FAIL, `Cannot find module '../src/lib/frontDoor/rules'`.

- [ ] **Step 3: Write the rules**

Create `src/lib/frontDoor/rules.ts`:

```ts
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

/** Where a request for the cover or Home should go instead, or null to serve it. */
export function frontDoorRedirect(pathname: string, search: URLSearchParams, hasHomeCookie: boolean): string | null {
  if (pathname === '/' && hasHomeCookie && !search.has(INTRO_PARAM)) return withQuery('/home', search);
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

const IN_APP = /FBAN|FBAV|Instagram|WhatsApp|Line\/|Snapchat|TikTok|; wv\)/i;
const IOS = /iPhone|iPad|iPod/i;

export function installPlatform(o: { ua: string; standalone: boolean; hasPrompt: boolean }): InstallPlatform {
  if (o.standalone) return 'installed';
  if (IN_APP.test(o.ua)) return 'in-app';
  if (o.hasPrompt) return 'native';
  if (IOS.test(o.ua)) return 'ios';
  return 'unsupported';
}

export const MAX_INSTALL_ASKS = 2;

export interface InstallAskState {
  asks: number;
  signedInVisits: number;
  lastVisitDay: string | null;
}

export const EMPTY_INSTALL_ASK: InstallAskState = { asks: 0, signedInVisits: 0, lastVisitDay: null };

/** One visit per UTC day while signed in. */
export function recordSignedInVisit(state: InstallAskState, dayKey: string): InstallAskState {
  if (state.lastVisitDay === dayKey) return state;
  return { ...state, signedInVisits: state.signedInVisits + 1, lastVisitDay: dayKey };
}

export type InstallTrigger = 'signed-in' | 'visit';

/** Right after sign-in; once more on the third signed-in visit; after that only the Me page offers it. */
export function shouldOfferInstall(state: InstallAskState, trigger: InstallTrigger, platform: InstallPlatform): boolean {
  if (platform === 'installed' || platform === 'unsupported') return false;
  if (state.asks >= MAX_INSTALL_ASKS) return false;
  if (trigger === 'signed-in') return state.asks === 0;
  return state.signedInVisits === 3;
}
```

Create `src/lib/frontDoor/memory.ts`:

```ts
/** What this device remembers about the front-door asks. Never throws: blocked storage just asks again. */
import { EMPTY_INSTALL_ASK, type InstallAskState, type WinAskState } from './rules';

const WIN_KEY = 'processx.winAsk.v1';
const INSTALL_KEY = 'processx.installAsk.v1';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? { ...fallback, ...(JSON.parse(raw) as Partial<T>) } : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage blocked: nothing to remember
  }
}

export const readWinAsk = (): WinAskState => read(WIN_KEY, { asks: 0 });
export const writeWinAsk = (s: WinAskState): void => write(WIN_KEY, s);
export const readInstallAsk = (): InstallAskState => read(INSTALL_KEY, EMPTY_INSTALL_ASK);
export const writeInstallAsk = (s: InstallAskState): void => write(INSTALL_KEY, s);

/** UTC calendar day, e.g. "2026-12-16". */
export function todayKey(ms: number = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}
```

- [ ] **Step 4: Run it to see it pass**

Run: `npm run validate:front-door`
Expected: `11 front door checks passed.`

- [ ] **Step 5: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/frontDoor scripts/validate-front-door.ts
git add src/lib/frontDoor scripts/validate-front-door.ts package.json
git commit -m "Front-door rules: who lands where, when to ask for sign-in and install"
```

---

### Task 2: The Home cookie, the proxy and the app's start page

**Files:**
- Modify: `src/lib/account/state.ts`
- Modify: `src/components/account/AccountHost.tsx`
- Create: `src/proxy.ts`
- Modify: `src/app/manifest.ts:10`
- Modify: `scripts/validate-front-door.ts`

**Interfaces:**
- Consumes: `homeCookie`, `frontDoorRedirect`, `HOME_COOKIE` (Task 1); `track` from `src/lib/analytics/track.ts`.
- Produces: `syncHomeCookie(signedIn: boolean): void` and `SIGNED_IN_EVENT = 'processx:signed-in'` (a `window` event dispatched when this device goes from signed out to signed in), both exported from `src/lib/account/state.ts`. `PanelReason` gains `'win'` (used in Task 5).

- [ ] **Step 1: Write the failing check**

Append to `scripts/validate-front-door.ts`, before the final `console.log`:

```ts
const { NextRequest } = await import('next/server');
const { proxy, config } = await import('../src/proxy');

console.log('\nThe proxy');
await check('redirects the cover to Home with the cookie, and Home to the cover without it', () => {
  const home = proxy(new NextRequest('http://localhost:3000/?source=app', { headers: { cookie: 'px_home=1' } }));
  assert.equal(home.status, 307);
  assert.equal(home.headers.get('location'), 'http://localhost:3000/home?source=app');
  const back = proxy(new NextRequest('http://localhost:3000/home'));
  assert.equal(back.headers.get('location'), 'http://localhost:3000/');
  const pass = proxy(new NextRequest('http://localhost:3000/'));
  assert.equal(pass.headers.get('location'), null);
});
await check('runs only on the cover and Home', () => {
  assert.deepEqual(config.matcher, ['/', '/home']);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npm run validate:front-door`
Expected: FAIL, `Cannot find module '../src/proxy'`.

- [ ] **Step 3: The proxy**

Create `src/proxy.ts`:

```ts
/**
 * The front door. Someone who has signed in on this browser goes straight to Home instead of the
 * cover; Home without that cookie goes back to the cover. The cookie is only a hint: Home still
 * checks the real session.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { frontDoorRedirect, HOME_COOKIE } from '@/lib/frontDoor/rules';

export function proxy(request: NextRequest) {
  const to = frontDoorRedirect(
    request.nextUrl.pathname,
    request.nextUrl.searchParams,
    request.cookies.get(HOME_COOKIE)?.value === '1',
  );
  return to ? NextResponse.redirect(new URL(to, request.url)) : NextResponse.next();
}

export const config = { matcher: ['/', '/home'] };
```

- [ ] **Step 4: Run to see it pass**

Run: `npm run validate:front-door`
Expected: `13 front door checks passed.`

- [ ] **Step 5: Keep the cookie in step with the sign-in hint**

In `src/lib/account/state.ts`:

1. Imports at the top (both are light: `track` only imports a type):

```ts
import { track } from '@/lib/analytics/track';
import { homeCookie } from '@/lib/frontDoor/rules';
```

2. Extend the reason type: `export type PanelReason = 'header' | 'save-plant' | 'mission' | 'gibbs' | 'lab' | 'shift' | 'living' | 'win';`

3. Add, after `EMAIL_SIGNIN_ENABLED`:

```ts
/** Fired on `window` when this device goes from signed out to signed in. */
export const SIGNED_IN_EVENT = 'processx:signed-in';

/** Lets the cover step aside for someone signed in (see src/proxy.ts). */
export function syncHomeCookie(signedIn: boolean): void {
  if (!ACCOUNTS_ENABLED || typeof document === 'undefined') return;
  try {
    document.cookie = homeCookie(signedIn, window.location.protocol === 'https:');
  } catch {
    // cookies blocked: the cover simply shows, as for a guest
  }
}
```

4. Replace `setAccountHint` with:

```ts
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
```

5. In `src/components/account/AccountPanel.tsx`, the `TITLES` record must cover the new reason: add `win: 'Save your plant and your streak',`. (Task 5 adds its line under the title.)

- [ ] **Step 6: Sync on load for people who signed in before this change**

In `src/components/account/AccountHost.tsx`, import `syncHomeCookie` from `@/lib/account/state`, and at the top of the `useEffect` body, right after `if (!ACCOUNTS_ENABLED) return;`, add:

```ts
    // People who signed in before the cookie existed get it now, so their next visit skips the cover.
    syncHomeCookie(accountHint() !== null);
```

- [ ] **Step 7: The installed app opens on Home**

In `src/app/manifest.ts` change `start_url: '/?source=app',` to `start_url: '/home?source=app',`. Leave `id: '/'` unchanged (changing it would make installed apps look like a different app).

- [ ] **Step 8: Typecheck, lint, checks, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/proxy.ts src/lib/account src/components/account src/app/manifest.ts scripts/validate-front-door.ts
npm run validate:front-door
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:accounts
git add src/proxy.ts src/lib/account/state.ts src/components/account/AccountHost.tsx src/components/account/AccountPanel.tsx src/app/manifest.ts scripts/validate-front-door.ts
git commit -m "Signed-in visitors skip the cover; the installed app opens on Home"
```

(Start the local test database first; see piece 1's plan: `cd C:/tmp/pgtest && node node_modules/@electric-sql/pglite-socket/dist/scripts/server.js -p 5433 -m 20`.)

---

### Task 3: Home

**Files:**
- Create: `src/lib/plant/useLivingPeek.ts`, `src/components/app/AppTabBar.tsx`, `src/components/home/TodayCard.tsx`, `src/components/home/HomePlantCard.tsx`, `src/components/home/HomeScreen.tsx`, `src/app/home/page.tsx`
- Modify: `src/components/cover/YourPlantCard.tsx` (use the shared hook)
- Modify: `src/components/plant/PlantArena.tsx` (`?open=shift`)

**Interfaces:**
- Consumes: `accountHint`, `accountHintServer`, `subscribeAccountHint`, `setAccountHint`, `syncHomeCookie`, `ACCOUNTS_ENABLED` (state.ts); `shiftForDay`, `utcDayKey` (`src/lib/plant/shift.ts`); `parseLivingSave`, `catchUp`, `awayHeadline` (`src/lib/plant/living.ts`).
- Produces: `useLivingPeek(): { savedAtMs: number | null; headline: string | null }`; `fmtAway(ms: number): string` (moved from YourPlantCard, exported from `useLivingPeek.ts`); `<AppTabBar active="home" | "plants" | "me" />`; `<HomePlantCard />`; `<TodayCard />`; `/plant?open=shift` opens the Tanks tab with the drawer open.

- [ ] **Step 1: Extract the living-plant peek**

Create `src/lib/plant/useLivingPeek.ts` by moving the storage peek, `fmtAway` and the idle catch-up from `src/components/cover/YourPlantCard.tsx` into a hook:

```ts
'use client';

/**
 * "Your plant kept running": how long since the student left their plant, and a one-line headline
 * of what happened since. Reads storage with no schema or simulation code; the simulation loads
 * only for a returning visitor, once the page is idle.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

const LIVING_KEY = 'processx.livingPlant.v1';

interface Peek {
  raw: string;
  savedAtMs: number;
}

let cachedRaw: string | null | undefined;
let cachedPeek: Peek | null = null;

function peek(): Peek | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(LIVING_KEY);
  } catch {
    raw = null;
  }
  if (raw === cachedRaw) return cachedPeek;
  cachedRaw = raw;
  cachedPeek = null;
  if (raw) {
    try {
      const savedAtMs = (JSON.parse(raw) as { savedAtMs?: unknown }).savedAtMs;
      if (typeof savedAtMs === 'number' && Number.isFinite(savedAtMs)) cachedPeek = { raw, savedAtMs };
    } catch {
      cachedPeek = null;
    }
  }
  return cachedPeek;
}

const noopSubscribe = () => () => undefined;

export function fmtAway(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 90) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}

export function useLivingPeek(): { savedAtMs: number | null; headline: string | null } {
  const save = useSyncExternalStore(noopSubscribe, peek, () => null);
  const [headline, setHeadline] = useState<string | null>(null);

  useEffect(() => {
    if (!save) return;
    let cancelled = false;
    const run = async () => {
      const living = await import('@/lib/plant/living');
      const parsed = living.parseLivingSave(JSON.parse(save.raw));
      if (!parsed || cancelled) return;
      const sim = structuredClone(parsed.sim);
      const clock = { clockEpochMs: parsed.clockEpochMs, tzOffsetMin: parsed.tzOffsetMin, held: { ...parsed.held } };
      const report = living.catchUp(sim, clock, Date.now());
      if (!cancelled) setHeadline(living.awayHeadline(report));
    };
    const idle = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const cancelIdle = (window as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback;
    const handle = idle ? idle.call(window, () => void run(), { timeout: 4000 }) : window.setTimeout(() => void run(), 1200);
    return () => {
      cancelled = true;
      if (idle && cancelIdle) cancelIdle.call(window, handle);
      else window.clearTimeout(handle);
    };
  }, [save]);

  return { savedAtMs: save?.savedAtMs ?? null, headline };
}
```

Then in `src/components/cover/YourPlantCard.tsx` delete the moved code (`LIVING_KEY`, `Peek`, `cachedRaw`, `cachedPeek`, `peek`, `noopSubscribe`, `fmtAway`, the `useEffect`), import `{ fmtAway, useLivingPeek }` from `@/lib/plant/useLivingPeek`, and start the component with:

```ts
  const { savedAtMs, headline } = useLivingPeek();
  if (savedAtMs === null) return null;
  const away = Date.now() - savedAtMs;
```

The JSX stays the same. Remove imports that are no longer used.

- [ ] **Step 2: The tab bar**

Create `src/components/app/AppTabBar.tsx`:

```tsx
'use client';

import Link from 'next/link';
import { CircleUser, Home, LayoutGrid } from 'lucide-react';
import { C } from '@/lib/design/tokens';

const TABS = [
  { id: 'home', href: '/home', label: 'Home', Icon: Home },
  { id: 'plants', href: '/plants', label: 'Plants', Icon: LayoutGrid },
  { id: 'me', href: '/me', label: 'Me', Icon: CircleUser },
] as const;

export type AppTab = (typeof TABS)[number]['id'];

/** Home · Plants · Me: the three places a signed-in student moves between. */
export function AppTabBar({ active }: { active: AppTab }) {
  return (
    <nav
      aria-label="ProcessX sections"
      className="fixed inset-x-0 bottom-0 z-40 border-t"
      style={{ backgroundColor: C.bgBase, borderColor: C.glassBorder, paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <ul className="mx-auto flex max-w-md justify-around">
        {TABS.map(({ id, href, label, Icon }) => {
          const on = id === active;
          return (
            <li key={id}>
              <Link
                href={href}
                aria-current={on ? 'page' : undefined}
                className="focus-ring flex min-w-[72px] flex-col items-center gap-0.5 px-3 py-2.5 text-[11px] font-semibold"
                style={{ color: on ? C.accentPrimary : C.textMuted }}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
```

- [ ] **Step 3: The two Home cards**

Create `src/components/home/TodayCard.tsx`:

```tsx
'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { C } from '@/lib/design/tokens';
import { shiftForDay, utcDayKey } from '@/lib/plant/shift';

const noopSubscribe = () => () => undefined;

/**
 * Today's one thing to do. Until Daily Predict (phase 3, piece 3) lands, that is the shift of the
 * day: the same shift for everyone, read on the device because the server does not know its day.
 */
export function TodayCard() {
  const day = useSyncExternalStore(noopSubscribe, () => utcDayKey(Date.now()), () => null);
  if (!day) return <div className="h-[188px] rounded-3xl" style={{ backgroundColor: C.bgElevated }} aria-hidden="true" />;
  const scenario = shiftForDay(day);
  return (
    <section className="rounded-3xl p-5" style={{ backgroundColor: C.bgElevated }} aria-labelledby="today-title">
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        Today · shift of the day
      </div>
      <h2 id="today-title" className="mt-1.5 text-[19px] font-bold leading-snug">
        {scenario.title}
      </h2>
      <p className="mt-1.5 line-clamp-3 text-[13.5px] leading-relaxed" style={{ color: C.textSecondary }}>
        {scenario.handover}
      </p>
      <Link
        href="/plant?open=shift"
        className="focus-ring mt-4 block rounded-full py-3 text-center text-sm font-extrabold"
        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
      >
        Run today&rsquo;s shift
      </Link>
    </section>
  );
}
```

Create `src/components/home/HomePlantCard.tsx`:

```tsx
'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { fmtAway, useLivingPeek } from '@/lib/plant/useLivingPeek';

/** The student's own plant as a picture: one status line, one tap in. */
export function HomePlantCard() {
  const { savedAtMs, headline } = useLivingPeek();
  const status =
    savedAtMs === null
      ? 'Open your plant'
      : `Running for ${fmtAway(Date.now() - savedAtMs)} · ${headline ?? 'see what it did'}`;
  return (
    <Link
      href="/plant"
      className="px-lab-card focus-ring group relative mt-4 flex aspect-[16/10] flex-col justify-end overflow-hidden rounded-3xl p-4"
    >
      <span className="px-card-art absolute inset-0 px-poster-overview" aria-hidden="true" />
      <span className="px-card-shade absolute inset-0" aria-hidden="true" />
      <span className="relative flex items-end justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[16px] font-bold">Your plant</span>
          <span className="mt-0.5 block truncate text-[12.5px]" style={{ color: C.textSecondary }}>
            {status}
          </span>
        </span>
        <span
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full"
          style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}
```

- [ ] **Step 4: The Home screen and its guard**

Create `src/components/home/HomeScreen.tsx`:

```tsx
'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { AccountButton } from '@/components/account/AccountButton';
import { AppTabBar } from '@/components/app/AppTabBar';
import { ProcessXMark, ProcessXName } from '@/components/brand/ProcessXMark';
import { HomePlantCard } from '@/components/home/HomePlantCard';
import { TodayCard } from '@/components/home/TodayCard';
import {
  ACCOUNTS_ENABLED,
  accountHint,
  accountHintServer,
  setAccountHint,
  subscribeAccountHint,
} from '@/lib/account/state';
import { C } from '@/lib/design/tokens';

/**
 * Home for someone signed in: today's one thing, and their plant. The cookie that brought them
 * here is only a hint, so the real session is checked once; an expired one goes back to the cover.
 */
export function HomeScreen() {
  const router = useRouter();
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);

  useEffect(() => {
    if (!ACCOUNTS_ENABLED || !accountHint()) {
      router.replace('/');
      return;
    }
    let cancelled = false;
    void fetch('/api/account', { credentials: 'same-origin' })
      .then((res) => {
        if (!cancelled && res.status === 401) setAccountHint(null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [router]);

  // Signed out (here, in the account panel, or the session check above): back to the cover.
  useEffect(() => {
    return subscribeAccountHint(() => {
      if (!accountHint()) router.replace('/');
    });
  }, [router]);

  const firstName = hint?.name.split(/\s+/)[0] ?? '';

  return (
    <div className="min-h-dvh pb-24" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <header className="mx-auto flex max-w-md items-center justify-between px-5 pb-2 pt-4">
        <span className="flex items-center gap-2.5">
          <ProcessXMark size={24} />
          <span className="font-display text-lg font-medium tracking-tight">
            <ProcessXName />
          </span>
        </span>
        <AccountButton />
      </header>
      <main className="mx-auto max-w-md px-5">
        <h1 className="mb-4 mt-3 text-[24px] font-bold tracking-tight">{firstName ? `Hi ${firstName}` : 'Hi'}</h1>
        <TodayCard />
        <HomePlantCard />
      </main>
      <AppTabBar active="home" />
    </div>
  );
}
```

Create `src/app/home/page.tsx`:

```tsx
import type { Metadata } from 'next';
import { HomeScreen } from '@/components/home/HomeScreen';

export const metadata: Metadata = {
  title: 'Home — ProcessX',
  robots: { index: false },
};

export default function HomePage() {
  return <HomeScreen />;
}
```

- [ ] **Step 5: `/plant?open=shift` opens the Tanks tab**

In `src/components/plant/PlantArena.tsx`, in the effect that reads `/plant?saved=<id>` (it starts with `const url = new URL(window.location.href);`), add before the `saved` handling:

```ts
    // From Home's Today card: open the Tanks tab, where today's shift starts.
    if (url.searchParams.get('open') === 'shift') {
      url.searchParams.delete('open');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      window.setTimeout(() => {
        setWorkbenchTab('tanks');
        setDrawerOverride(true);
      }, 0);
    }
```

(The timeout keeps the state change out of the effect body, which the `react-hooks/set-state-in-effect` lint rule requires.)

- [ ] **Step 6: Typecheck, lint, checks**

Run: `npx tsc --noEmit -p . && npx eslint src/components/home src/components/app src/components/cover src/lib/plant/useLivingPeek.ts src/components/plant && npm run validate:living && npm run validate:plant`
Expected: all pass.

- [ ] **Step 7: Try it in the browser**

`npm run dev`, sign in locally with the email link (`EMAIL_DEV_LOG=1` in `.env.local` prints the link to the server log) or set the hint by hand in DevTools: `localStorage.setItem('processx.account.v1', JSON.stringify({name:'Ama Mensah'})); document.cookie='px_home=1; Path=/'`.
- `http://localhost:3000/` redirects to `/home`; `/?intro=1` shows the cover.
- Home shows "Hi Ama", the Today card with today's shift, and the plant picture; at 375 px nothing overflows and the tab bar sits above the phone's home indicator.
- "Run today's shift" opens `/plant` with the Tanks tab open.
- Clearing the hint (`localStorage.removeItem('processx.account.v1')` and reload) sends `/home` back to `/`.

- [ ] **Step 8: Commit**

```bash
git add src/lib/plant/useLivingPeek.ts src/components/app/AppTabBar.tsx src/components/home src/app/home src/components/cover/YourPlantCard.tsx src/components/plant/PlantArena.tsx
git commit -m "Home: today's one thing and your plant, with Home, Plants and Me tabs"
```

---

### Task 4: Plants

**Files:**
- Create: `src/components/home/PlantsScreen.tsx`, `src/app/plants/page.tsx`

**Interfaces:**
- Consumes: `AppTabBar` (Task 3), `useLivingPeek`/`fmtAway` (Task 3), `liveLabs()` (`src/lib/arena/equipmentRegistry.ts`), `LabCard({ lab, locked })` (`src/components/labs/LabCard.tsx`), `walkthroughOffered(plantId)` (`src/lib/plant/walkthroughSeen.ts`), account hint helpers.
- Produces: `/plants`.

- [ ] **Step 1: The screen**

Create `src/components/home/PlantsScreen.tsx`:

```tsx
'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AccountButton } from '@/components/account/AccountButton';
import { AppTabBar } from '@/components/app/AppTabBar';
import { LabCard } from '@/components/labs/LabCard';
import { ACCOUNTS_ENABLED, accountHint, accountHintServer, subscribeAccountHint } from '@/lib/account/state';
import { liveLabs } from '@/lib/arena/equipmentRegistry';
import { C } from '@/lib/design/tokens';
import { walkthroughOffered } from '@/lib/plant/walkthroughSeen';
import { fmtAway, useLivingPeek } from '@/lib/plant/useLivingPeek';

const noopSubscribe = () => () => undefined;

/**
 * Whole plants first, then single units. A new plant (the hydrogen plant in phase 5) is one more
 * entry in WHOLE_PLANTS, shown with a NEW tag until it has been opened once.
 */
const WHOLE_PLANTS = [
  { id: 'pg', href: '/plant', name: 'PG plant', poster: 'px-poster-overview', tag: null as string | null },
];

export function PlantsScreen() {
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  const offered = useSyncExternalStore(noopSubscribe, () => walkthroughOffered('pg'), () => true);
  const { savedAtMs } = useLivingPeek();
  const labs = liveLabs();

  return (
    <div className="min-h-dvh pb-24" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 pb-2 pt-4">
        <h1 className="text-[22px] font-bold tracking-tight">Plants &amp; labs</h1>
        <AccountButton />
      </header>
      <main className="mx-auto max-w-3xl px-5">
        <h2 className="mt-3 font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.textMuted }}>
          Whole plants
        </h2>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {WHOLE_PLANTS.map((p) => (
            <Link
              key={p.id}
              href={p.href}
              className="px-lab-card focus-ring group relative flex aspect-[16/10] flex-col justify-end overflow-hidden rounded-3xl p-4"
            >
              <span className={`px-card-art absolute inset-0 ${p.poster}`} aria-hidden="true" />
              <span className="px-card-shade absolute inset-0" aria-hidden="true" />
              <span className="relative flex items-end justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-[16px] font-bold">
                    {p.name}
                    {p.tag && (
                      <span
                        className="ml-2 rounded px-1.5 py-0.5 align-middle text-[9px] font-extrabold tracking-[0.1em]"
                        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
                      >
                        {p.tag}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-[12.5px]" style={{ color: C.textSecondary }}>
                    {!offered
                      ? 'Start with Gibbs · 3 min'
                      : savedAtMs !== null
                        ? `Yours · running for ${fmtAway(Date.now() - savedAtMs)}`
                        : 'Open the plant'}
                  </span>
                </span>
                <span
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full"
                  style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
                >
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </span>
            </Link>
          ))}
        </div>

        <h2 className="mt-7 font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.textMuted }}>
          Single units
        </h2>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {labs.map((lab) => (
            <LabCard key={lab.id} lab={lab} locked={ACCOUNTS_ENABLED && !hint && lab.access === 'account'} />
          ))}
        </div>
      </main>
      <AppTabBar active="plants" />
    </div>
  );
}
```

Create `src/app/plants/page.tsx`:

```tsx
import type { Metadata } from 'next';
import { PlantsScreen } from '@/components/home/PlantsScreen';

export const metadata: Metadata = {
  title: 'Plants and labs — ProcessX',
  description: 'Every ProcessX plant and every unit lab in one place.',
};

export default function PlantsPage() {
  return <PlantsScreen />;
}
```

- [ ] **Step 2: Typecheck, lint, browser**

Run: `npx tsc --noEmit -p . && npx eslint src/components/home src/app/plants`
Then in the dev server open `/plants` at 375 px and desktop width: the PG plant card on top ("Start with Gibbs · 3 min" on a device that has not been offered the walkthrough, otherwise "Yours · running for …" or "Open the plant"), the unit labs below with the same lock rules as `/labs`, the Plants tab highlighted.

- [ ] **Step 3: Commit**

```bash
git add src/components/home/PlantsScreen.tsx src/app/plants
git commit -m "Plants: whole plants first, then every unit lab"
```

---

### Task 5: Ask to sign in after the first win

**Files:**
- Modify: `src/components/account/AccountHost.tsx`
- Modify: `src/components/account/AccountPanel.tsx` (the `Dialog.Description` near line 257)
- Modify: `src/components/cover/YourPlantCard.tsx`

**Interfaces:**
- Consumes: `FIRST_WIN_EVENT` (`src/lib/capture/firstWin.ts`, fired on every win with `detail: { source, first }`); `shouldAskSignInAfterWin` (Task 1); `readWinAsk`/`writeWinAsk` (Task 1); `'win'` reason and its title (Task 2); `track`.

- [ ] **Step 1: Listen for wins**

In `src/components/account/AccountHost.tsx`, import:

```ts
import { FIRST_WIN_EVENT } from '@/lib/capture/firstWin';
import { track } from '@/lib/analytics/track';
import { readWinAsk, writeWinAsk } from '@/lib/frontDoor/memory';
import { shouldAskSignInAfterWin } from '@/lib/frontDoor/rules';
```

Inside the `useEffect`, right after `const off = onOpenAccountPanel((r) => setReason(r));`, add:

```ts
    // Right after a win, while it still feels like one: offer to keep it. Three asks at most.
    const onWin = () => {
      const state = readWinAsk();
      if (!shouldAskSignInAfterWin(state, accountHint() !== null, ACCOUNTS_ENABLED)) return;
      writeWinAsk({ asks: state.asks + 1 });
      track('signin_prompt_shown', { after: 'win' });
      setReason('win');
    };
    window.addEventListener(FIRST_WIN_EVENT, onWin);
```

and remove the listener everywhere the effect returns a cleanup (there are three return paths: the auth-error path, the returning path, and the normal path). For each, call `window.removeEventListener(FIRST_WIN_EVENT, onWin);` next to `off();`. For the returning path, which currently does `return off;`, change it to `return () => { off(); window.removeEventListener(FIRST_WIN_EVENT, onWin); };`.

- [ ] **Step 2: The line under the title**

In `src/components/account/AccountPanel.tsx`, replace the `Dialog.Description` text in `SignedOut` with a reason-aware line:

```tsx
      <Dialog.Description className="mt-1.5 text-[13.5px]" style={{ color: C.textSecondary }}>
        {reason === 'win'
          ? '10 seconds, no password. Your plant, your streak and what Gibbs remembers follow you to any phone or laptop.'
          : 'Free, and no password. Your missions, saved plants and what Gibbs remembers follow you to any phone or laptop.'}
      </Dialog.Description>
```

- [ ] **Step 3: The hero invites returning guests**

In `src/components/cover/YourPlantCard.tsx`, under the existing `<Link>` (wrap both in a fragment), show a quiet sign-in line for guests when accounts are on:

```tsx
import { useSyncExternalStore } from 'react';
import { ACCOUNTS_ENABLED, accountHint, accountHintServer, openAccountPanel, subscribeAccountHint } from '@/lib/account/state';
// …
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
// … after the </Link>:
      {ACCOUNTS_ENABLED && !hint && (
        <button
          type="button"
          onClick={() => openAccountPanel('living')}
          className="focus-ring mt-2 text-[13px] underline underline-offset-4"
          style={{ color: C.textSecondary }}
        >
          Sign in to get your own Home
        </button>
      )}
```

Call the hook before the early `return null` so hook order never changes between renders.

- [ ] **Step 4: Typecheck, lint, checks**

Run: `npx tsc --noEmit -p . && npx eslint src/components/account src/components/cover && npm run validate:front-door && npm run validate:walkthrough`
Expected: all pass.

- [ ] **Step 5: Try it in the browser**

On the dev server, signed out, in a fresh profile: play the plant walkthrough to "your turn", answer, press "Explore the plant": the account panel opens titled "Save your plant and your streak" with "10 seconds, no password." Close it ("Not now"). Win again (play again): it opens again. After the third ask it no longer opens. `localStorage['processx.winAsk.v1']` reads `{"asks":3}`. The cover's "Your plant" card shows "Sign in to get your own Home" for a guest.

- [ ] **Step 6: Commit**

```bash
git add src/components/account src/components/cover/YourPlantCard.tsx
git commit -m "Ask to sign in right after a win, three times at most"
```

---

### Task 6: The install sheet

**Files:**
- Create: `src/lib/frontDoor/install.ts`, `src/components/app/InstallSheet.tsx`, `src/components/app/InstallHost.tsx`
- Modify: `src/app/providers.tsx`

**Interfaces:**
- Consumes: `installPlatform`, `shouldOfferInstall`, `recordSignedInVisit` (Task 1); `readInstallAsk`, `writeInstallAsk`, `todayKey` (Task 1); `SIGNED_IN_EVENT`, `accountHint` (Task 2); `track`.
- Produces (from `src/lib/frontDoor/install.ts`): `captureInstallPrompt(e: Event): void`, `currentInstallPlatform(): InstallPlatform`, `promptNativeInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'>`, `openInstallSheet(): void`, `onOpenInstallSheet(fn: () => void): () => void`, `subscribeInstall(fn: () => void): () => void` (fires when the prompt is captured or the app is installed).

- [ ] **Step 1: The install store**

Create `src/lib/frontDoor/install.ts`:

```ts
/**
 * The browser side of installing: keeps the install prompt the browser offers (Chromium only),
 * says which kind of install this browser can do, and lets anything open the install sheet.
 */
import { installPlatform, type InstallPlatform } from './rules';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = false;
const changeListeners = new Set<() => void>();
const openListeners = new Set<() => void>();

const emitChange = () => changeListeners.forEach((fn) => fn());

export function captureInstallPrompt(e: Event): void {
  e.preventDefault(); // keep the browser's own mini-bar away; we ask at the right moment instead
  deferred = e as InstallPromptEvent;
  emitChange();
}

export function markInstalled(): void {
  installed = true;
  deferred = null;
  emitChange();
}

export function currentInstallPlatform(): InstallPlatform {
  if (typeof window === 'undefined') return 'unsupported';
  const standalone =
    installed ||
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as { standalone?: boolean }).standalone === true;
  return installPlatform({ ua: navigator.userAgent, standalone, hasPrompt: deferred !== null });
}

export async function promptNativeInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  const e = deferred;
  deferred = null; // a prompt can be shown only once
  emitChange();
  await e.prompt();
  return (await e.userChoice).outcome;
}

export function subscribeInstall(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export function openInstallSheet(): void {
  openListeners.forEach((fn) => fn());
}

export function onOpenInstallSheet(fn: () => void): () => void {
  openListeners.add(fn);
  return () => openListeners.delete(fn);
}
```

- [ ] **Step 2: The sheet**

Create `src/components/app/InstallSheet.tsx`:

```tsx
'use client';

import { useEffect, useRef, useState } from 'react';
import { Copy, Share, SquarePlus } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import type { InstallPlatform } from '@/lib/frontDoor/rules';

/** One sheet, one layout per platform. Calm: one clear action and a quiet "Not now". */
export function InstallSheet({
  platform,
  onInstall,
  onClose,
}: {
  platform: Exclude<InstallPlatform, 'installed' | 'unsupported'>;
  onInstall: () => void;
  onClose: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    headingRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + '/home');
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/45" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl border-t p-5"
        style={{
          backgroundColor: C.bgElevated,
          borderColor: C.glassBorder,
          color: C.textPrimary,
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))',
        }}
      >
        <div className="flex items-center gap-3">
          <img src="/icons/icon-192.png" alt="" width={48} height={48} className="rounded-xl" />
          <div>
            <h2 id="install-title" ref={headingRef} tabIndex={-1} className="text-[16px] font-bold leading-snug outline-none">
              Put your plant on your home screen
            </h2>
            <p className="text-[13px]" style={{ color: C.textSecondary }}>
              One tap to today&rsquo;s puzzle, and your streak reminder reaches you.
            </p>
          </div>
        </div>

        {platform === 'native' && (
          <button
            type="button"
            onClick={onInstall}
            className="focus-ring mt-5 w-full rounded-full py-3 text-sm font-extrabold"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Install ProcessX
          </button>
        )}

        {platform === 'ios' && (
          <ol className="mt-4 grid gap-2 text-[13.5px]">
            <li className="flex items-center gap-3 rounded-xl p-3" style={{ backgroundColor: C.bgBase }}>
              <span className="grid h-6 w-6 place-items-center rounded-full text-[12px] font-extrabold" style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}>1</span>
              <span>
                Tap <Share className="inline h-4 w-4 align-[-2px]" aria-label="Share" /> at the bottom of the screen
              </span>
            </li>
            <li className="flex items-center gap-3 rounded-xl p-3" style={{ backgroundColor: C.bgBase }}>
              <span className="grid h-6 w-6 place-items-center rounded-full text-[12px] font-extrabold" style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}>2</span>
              <span>
                Tap <SquarePlus className="inline h-4 w-4 align-[-2px]" aria-hidden="true" /> <b>Add to Home Screen</b>
              </span>
            </li>
          </ol>
        )}

        {platform === 'in-app' && (
          <div className="mt-4 text-[13.5px]" style={{ color: C.textSecondary }}>
            <p>This app&rsquo;s built-in browser can&rsquo;t install ProcessX. Open it in Chrome or Safari, then install from there.</p>
            <button
              type="button"
              onClick={() => void copyLink()}
              className="focus-ring mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full border py-3 text-sm font-bold"
              style={{ borderColor: C.glassBorder, color: C.textPrimary }}
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              {copied ? 'Link copied' : 'Copy the link'}
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="focus-ring mt-3 w-full text-center text-[13px] underline underline-offset-4"
          style={{ color: C.textSecondary }}
        >
          Not now
        </button>
      </div>
    </div>
  );
}
```

(`@next/next/no-img-element` may warn on the `<img>`; if eslint reports it, use `next/image` with `src="/icons/icon-192.png" width={48} height={48}` instead.)

- [ ] **Step 3: The host that decides when to ask**

Create `src/components/app/InstallHost.tsx`:

```tsx
'use client';

import { useCallback, useEffect, useState } from 'react';
import { InstallSheet } from '@/components/app/InstallSheet';
import { accountHint, SIGNED_IN_EVENT } from '@/lib/account/state';
import { track } from '@/lib/analytics/track';
import {
  captureInstallPrompt,
  currentInstallPlatform,
  markInstalled,
  onOpenInstallSheet,
  promptNativeInstall,
} from '@/lib/frontDoor/install';
import { readInstallAsk, todayKey, writeInstallAsk } from '@/lib/frontDoor/memory';
import { recordSignedInVisit, shouldOfferInstall, type InstallPlatform, type InstallTrigger } from '@/lib/frontDoor/rules';

type SheetPlatform = Exclude<InstallPlatform, 'installed' | 'unsupported'>;

/**
 * One per page, in the providers. Keeps the browser's install prompt for later, and offers to
 * install right after sign-in and once more on the third signed-in visit. The Me page can open the
 * sheet any time.
 */
export function InstallHost() {
  const [open, setOpen] = useState<SheetPlatform | null>(null);

  const show = useCallback(() => {
    const platform = currentInstallPlatform();
    if (platform === 'installed' || platform === 'unsupported') return false;
    track('install_prompt_shown', { platform });
    setOpen(platform);
    return true;
  }, []);

  const maybeAsk = useCallback(
    (trigger: InstallTrigger) => {
      const state = readInstallAsk();
      if (!shouldOfferInstall(state, trigger, currentInstallPlatform())) return;
      if (show()) writeInstallAsk({ ...state, asks: state.asks + 1 });
    },
    [show],
  );

  useEffect(() => {
    const onPrompt = (e: Event) => captureInstallPrompt(e);
    const onInstalled = () => {
      markInstalled();
      track('installed');
      setOpen(null);
    };
    // After sign-in, give the account panel a moment to close first.
    const onSignedIn = () => window.setTimeout(() => maybeAsk('signed-in'), 1200);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener(SIGNED_IN_EVENT, onSignedIn);
    const offOpen = onOpenInstallSheet(() => void show());

    // A signed-in visit (once per day): the third one gets a second offer.
    let visitTimer: number | undefined;
    if (accountHint()) {
      writeInstallAsk(recordSignedInVisit(readInstallAsk(), todayKey()));
      visitTimer = window.setTimeout(() => maybeAsk('visit'), 4000);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener(SIGNED_IN_EVENT, onSignedIn);
      offOpen();
      if (visitTimer) window.clearTimeout(visitTimer);
    };
  }, [maybeAsk, show]);

  if (!open) return null;
  return (
    <InstallSheet
      platform={open}
      onInstall={() => {
        void promptNativeInstall().then((outcome) => {
          if (outcome !== 'dismissed') setOpen(null);
        });
      }}
      onClose={() => setOpen(null)}
    />
  );
}
```

The 4-second visit delay keeps the sheet away from first paint; a visit counted on the cover, Home or the plant all count the same.

In `src/app/providers.tsx` import `InstallHost` from `@/components/app/InstallHost` and render `<InstallHost />` after `<AccountHost />`.

- [ ] **Step 4: Typecheck, lint, checks**

Run: `npx tsc --noEmit -p . && npx eslint src/lib/frontDoor src/components/app src/app/providers.tsx && npm run validate:front-door`
Expected: all pass.

- [ ] **Step 5: Try it in the browser**

On a production build (`npx next build && npx next start -p 3001`, since browsers only offer install from a registered service worker):
- Desktop Chrome, signed out: sign in (or set the hint and fire `window.dispatchEvent(new Event('processx:signed-in'))`); about a second later the sheet opens with "Install ProcessX". `localStorage['processx.installAsk.v1']` shows `asks: 1`.
- With the viewport set to an iPhone (DevTools device "iPhone 14"), clear `processx.installAsk.v1` and repeat: the two-step Share → Add to Home Screen layout shows.
- "Not now" and Escape close it; nothing reopens on reload the same day.
- Set `processx.installAsk.v1` to `{"asks":1,"signedInVisits":2,"lastVisitDay":"2000-01-01"}` and reload while signed in: about 4 s later the sheet opens again (third visit) and `asks` becomes 2; a further reload on another day does not open it.

- [ ] **Step 6: Commit**

```bash
git add src/lib/frontDoor/install.ts src/components/app/InstallSheet.tsx src/components/app/InstallHost.tsx src/app/providers.tsx
git commit -m "Offer to install right after sign-in, and once more on the third visit"
```

---

### Task 7: Me

**Files:**
- Create: `src/components/home/MeScreen.tsx`, `src/app/me/page.tsx`

**Interfaces:**
- Consumes: `AppTabBar` (Task 3); `openInstallSheet`, `currentInstallPlatform`, `subscribeInstall` (Task 6); `openAccountPanel`, `accountHint`, `initials`, `ACCOUNTS_ENABLED` (state.ts); `FeedbackModal` (`src/components/feedback/FeedbackModal.tsx`, props `isOpen`, `onClose`, `equipmentTag`).
- Produces: `/me`.

- [ ] **Step 1: The screen**

Create `src/components/home/MeScreen.tsx`:

```tsx
'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ChevronRight, Download, MessageSquare, PlayCircle, UserRound } from 'lucide-react';
import { AppTabBar } from '@/components/app/AppTabBar';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import {
  ACCOUNTS_ENABLED,
  accountHint,
  accountHintServer,
  initials,
  openAccountPanel,
  subscribeAccountHint,
} from '@/lib/account/state';
import { C } from '@/lib/design/tokens';
import { currentInstallPlatform, openInstallSheet, subscribeInstall } from '@/lib/frontDoor/install';

const rowClass = 'focus-ring flex w-full items-center gap-3 rounded-2xl px-4 py-3.5 text-left text-[14.5px] font-semibold';

/** The student's corner: account, install, the intro again, and a way to tell us something. */
export function MeScreen() {
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  const platform = useSyncExternalStore(subscribeInstall, currentInstallPlatform, () => 'unsupported' as const);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <div className="min-h-dvh pb-24" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <main className="mx-auto max-w-md px-5 pt-6">
        <div className="flex items-center gap-3">
          <span
            className="grid h-12 w-12 place-items-center rounded-full text-[15px] font-extrabold"
            style={{ backgroundColor: C.bgElevated, color: C.accentPrimary }}
            aria-hidden="true"
          >
            {hint ? initials(hint.name) : <UserRound className="h-5 w-5" />}
          </span>
          <div>
            <h1 className="text-[20px] font-bold tracking-tight">{hint ? hint.name : 'Not signed in'}</h1>
            <p className="text-[13px]" style={{ color: C.textSecondary }}>
              {hint ? 'Your plant and progress follow you to any device.' : 'Sign in to keep your plant and progress.'}
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-2">
          {ACCOUNTS_ENABLED && (
            <button type="button" className={rowClass} style={{ backgroundColor: C.bgElevated }} onClick={() => openAccountPanel('header')}>
              <UserRound className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
              <span className="flex-1">{hint ? 'Account, saved plants and sign out' : 'Sign in'}</span>
              <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
            </button>
          )}
          {platform !== 'installed' && platform !== 'unsupported' && (
            <button type="button" className={rowClass} style={{ backgroundColor: C.bgElevated }} onClick={openInstallSheet}>
              <Download className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
              <span className="flex-1">Install ProcessX</span>
              <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
            </button>
          )}
          <Link href="/?intro=1" className={rowClass} style={{ backgroundColor: C.bgElevated }}>
            <PlayCircle className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
            <span className="flex-1">Watch the intro</span>
            <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
          </Link>
          <button type="button" className={rowClass} style={{ backgroundColor: C.bgElevated }} onClick={() => setFeedbackOpen(true)}>
            <MessageSquare className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
            <span className="flex-1">Send feedback</span>
            <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
          </button>
        </div>
      </main>
      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} equipmentTag="HOME" />
      <AppTabBar active="me" />
    </div>
  );
}
```

`FeedbackModal` takes `isOpen`, `onClose` and a free-text `equipmentTag` (the plant page passes `"PLANT PG TRAIN"`).

Create `src/app/me/page.tsx`:

```tsx
import type { Metadata } from 'next';
import { MeScreen } from '@/components/home/MeScreen';

export const metadata: Metadata = {
  title: 'Me — ProcessX',
  robots: { index: false },
};

export default function MePage() {
  return <MeScreen />;
}
```

- [ ] **Step 2: Typecheck, lint, browser**

Run: `npx tsc --noEmit -p . && npx eslint src/components/home src/app/me`
In the dev server: `/me` signed in shows the name and initials; "Account, saved plants and sign out" opens the account panel; signing out there and then opening `/home` lands on `/`. "Watch the intro" shows the cover even when signed in. "Install ProcessX" opens the install sheet (on a browser that can install). At 375 px nothing overflows.

- [ ] **Step 3: Commit**

```bash
git add src/components/home/MeScreen.tsx src/app/me
git commit -m "Me: account, install, the intro again, and feedback"
```

---

### Task 8: Full check, phone and desktop walk-through, PR

- [ ] **Step 1: Everything green**

With the test database up:

```bash
npx tsc --noEmit -p . && npx eslint .
for s in validate:column validate:exchanger validate:cstr validate:plant validate:pump validate:piping validate:tanks validate:flash validate:missions validate:guides validate:living validate:env validate:walkthrough validate:events validate:front-door test:poison; do npm run -s $s || exit 1; done
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:accounts
npx next build && npm run validate:camera && npm run validate:batcher
```

Then `npx next start -p 3001` in the background and `npm run perf:budget`.
Expected: every command passes; `perf:budget` shows home 273 and plant 232 draw calls, as on main.

- [ ] **Step 2: Walk-through on the production build**

Fresh profile, desktop and 390 × 844:
1. Guest: `/` shows the cover with "Sign in to get your own Home" under the plant card (after visiting `/plant` once).
2. Play the walkthrough to the end: the sign-in sheet ("Save your plant and your streak") opens after "Explore the plant".
3. Sign in locally (or set the hint and fire `processx:signed-in`): the install sheet follows about a second later; the cookie `px_home=1` is set.
4. Visit `/`: redirected to `/home` with no flash of the cover; `/?intro=1` shows the cover.
5. Home: "Hi <name>", Today card, plant card, tab bar; Plants and Me work; Me's sign out returns `/home` to `/`.
6. No console errors.

- [ ] **Step 3: PR**

```bash
git push -u origin HEAD
gh pr create --title "Phase 3 piece 2: the front door — Home, Plants, Me, sign-in after a win, install" --body "$(cat <<'EOF'
## What this adds
- **Signed-in visitors skip the cover.** A non-secret `px_home` cookie, set wherever this device signs in or out, lets `src/proxy.ts` send `/` to `/home`; `/home` still checks the real session. `/?intro=1` shows the cover any time. The installed app now opens on `/home`.
- **Home**: "Hi <name>", today's one thing (the shift of the day until Daily Predict lands in piece 3) and your plant as a picture. No 3D. Tabs: Home · Plants · Me.
- **Plants**: whole plants first (the hydrogen plant will slot in with a NEW tag), then every unit lab.
- **Me**: account and sign out, install, watch the intro, feedback.
- **Sign in after a win**: "Save your plant and your streak · 10 seconds, no password", three asks at most. Returning guests see "Sign in to get your own Home" on the cover.
- **Install**: right after sign-in, once more on the third signed-in visit, then only on Me. One button on Android and desktop Chrome, two picture steps on iPhone, "open in Chrome or Safari" in in-app browsers.
- Counts `signin_prompt_shown`, `signed_in`, `install_prompt_shown`, `installed`.

## Checks
- `validate:front-door` (13): redirects, the cookie, the sign-in ask limit, install platforms and the install ask schedule, and the proxy itself.
- All existing checks, `next build`, camera, batcher; `perf:budget` unchanged.
- Browser walk-through on desktop and a phone viewport.

## Not in this PR
- `validate:front-door` in `.github/workflows/ci.yml` (the push token has no `workflow` scope).
- Week dots, weekly goal and notifications (piece 4); Daily Predict on Home (piece 3).

Design: `docs/superpowers/specs/2026-12-16-phase-3-comeback-loop-design.md` § 5. Plan: `docs/superpowers/plans/2026-12-16-phase-3-piece-2-front-door.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Do not merge without the user's OK.
