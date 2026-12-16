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
