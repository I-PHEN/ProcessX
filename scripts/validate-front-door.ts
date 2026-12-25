/**
 * The front door: who lands where, when ProcessX asks someone to sign in, and when and how it
 * offers to install. Pure rules, so every case is checked here without a browser.
 *
 *   bun scripts/validate-front-door.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  afterSignIn,
  EMPTY_INSTALL_ASK,
  frontDoorRedirect,
  homeCookie,
  homeCookieCounts,
  installPlatform,
  MAX_WIN_SIGNIN_ASKS,
  recordSignedInVisit,
  shouldAskSignInAfterWin,
  shouldOfferInstall,
} from '../src/lib/frontDoor/rules';
import { getEquipmentBySlug, labsByJob, liveLabs, namesOf } from '../src/lib/arena/equipmentRegistry';
import { carryLine, type MachineProgress, progressSum, carryOn } from '../src/lib/home/carryOn';
import { nextStep } from '../src/lib/home/nextStep';
import { isLabFilter, LAB_FILTERS, labTiles, PLANT_GROUPS } from '../src/lib/home/labsView';
import { PLANT_MACHINES, plantMachineCard } from '../src/lib/plant/machineCards';
import { BASELINE_PLANT_INPUT } from '../src/lib/plant/schema';
import { solvePlant } from '../src/lib/plant/solver';
import { powerCard } from '../src/lib/power/cards';
import { POWER_MACHINES } from '../src/lib/power/layout';
import { solveStation, STATION_BASELINE } from '../src/lib/power/station';
import { machineTotals } from '../src/lib/home/totals';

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

const machine = (slug: string, solved: number, answered: number, openedAt: number | null) => ({ slug, cases: 6, questions: 6, solved, answered, openedAt });
await check('Home offers what was started first, then what was opened, then something new, and finished ones last', () => {
  const all = [machine('done', 6, 6, 9), machine('new', 0, 0, null), machine('opened', 0, 0, 5), machine('older', 1, 0, 1), machine('newer', 6, 2, 8)];
  assert.deepEqual(carryOn(all, 5).map((m) => m.slug), ['newer', 'older', 'opened', 'new', 'done']);
  assert.deepEqual(carryOn(all, 4).map(carryLine), ['2 of 6 questions answered', '1 of 6 cases solved', 'Opened. Solve its first case', 'New to you']);
});
await check('Home knows every lab that is live, and its real number of cases and questions', () => {
  const totals = machineTotals();
  assert.deepEqual(totals.map((t) => t.slug).sort(), liveLabs().map((l) => l.slug).sort());
  for (const t of totals) assert.ok(t.cases >= 4 && t.questions >= 5, t.slug);
});

await check('the totals add up', () => {
  const s = progressSum([machine('pump', 6, 4, 1), machine('boiler', 0, 0, null)]);
  assert.deepEqual([s.solved, s.cases, s.answered, s.questions, s.opened, s.machines], [6, 12, 4, 12, 1, 2]);
});
await check('the menu inside a lab: every machine in exactly one group, and twenty-four take no more room than eight', () => {
  const live = liveLabs();
  const groups = labsByJob(live);
  assert.deepEqual(groups.flatMap((g) => g.labs.map((l) => l.slug)).sort(), live.map((l) => l.slug).sort());
  const many = Array.from({ length: 24 }, (_, i) => ({ ...live[i % live.length], id: `m${i}`, slug: `m${i}` }));
  assert.equal(labsByJob(many).length, groups.length);
  for (const g of labsByJob(many)) {
    assert.ok(namesOf(g.labs).length <= 70, namesOf(g.labs));
    if (g.labs.length > 3) assert.match(namesOf(g.labs), new RegExp(`and ${g.labs.length - 3} more$`));
  }
});
await check('machines go by name, never by code', () => {
  for (const l of liveLabs()) assert.doesNotMatch(l.shortTitle, /[A-Z]-\d|CSTR/);
});

console.log('\nHome and Labs');
await check('each plant on Labs holds exactly the machines you can open from inside it', () => {
  const station = solveStation(STATION_BASELINE);
  const plant = solvePlant(BASELINE_PLANT_INPUT);
  const linked = {
    power: POWER_MACHINES.map((id) => powerCard(id, station).lab),
    glycol: PLANT_MACHINES.map((id) => plantMachineCard(id, plant, '').lab),
  };
  for (const g of PLANT_GROUPS) {
    const want = [...new Set(linked[g.id].filter((h): h is string => h !== null))].sort();
    assert.deepEqual(g.machines.map((m) => `/lab/${m.slug}`).sort(), want, g.name);
  }
});
await check('no lab is lost: All shows every one, and each is in a plant or under Others', () => {
  const labs = liveLabs();
  const slugs = (f: Parameters<typeof labTiles>[0]) => labTiles(f, labs, null).map((t) => t.lab.slug);
  assert.deepEqual(slugs('all').sort(), labs.map((l) => l.slug).sort());
  assert.deepEqual([...new Set([...slugs('power'), ...slugs('glycol'), ...slugs('others')])].sort(), labs.map((l) => l.slug).sort());
  assert.equal(slugs('others').some((s) => slugs('power').includes(s) || slugs('glycol').includes(s)), false);
  assert.ok(LAB_FILTERS.every((f) => isLabFilter(f.id) && slugs(f.id).length > 0));
  assert.equal(isLabFilter('heat'), false);
});
await check('All puts what was started first; a plant keeps its own order and its own names', () => {
  const labs = liveLabs();
  const progress = labs.map((l) => machine(l.slug, l.slug === 'decanter' ? 3 : 0, 0, l.slug === 'decanter' ? 1 : null));
  const all = labTiles('all', labs, progress);
  assert.equal(all[0].lab.slug, 'decanter');
  assert.equal(all[0].note, '3 of 6 cases solved');
  assert.equal(all[0].done, 0.25);
  assert.equal(all[1].note, 'New');
  const power = labTiles('power', labs, progress);
  assert.equal(power[0].lab.slug, 'boiler');
  assert.equal(power.find((t) => t.lab.slug === 'heat-exchanger')!.note, 'Its condenser');
});
await check('Home names one next step for every kind of visitor', () => {
  const at = (progress: MachineProgress[], metPlant = true) => nextStep({ progress, metPlant, machine: (s) => ({ name: getEquipmentBySlug(s)!.shortTitle, href: `/lab/${s}` }) });
  assert.equal(at([machine('pump', 0, 0, null)], false).href, '/plant');
  assert.equal(at([]).href, '/plant');
  assert.equal(at([machine('pump', 0, 0, null)]).href, '/lab/pump');
  const nextCase = { id: 'x', title: 'Gravel in the casing', headline: 'It sounds as if it is pumping stones.' };
  const going = at([{ ...machine('pump', 5, 0, 1), nextCase }, machine('boiler', 0, 0, null)]);
  assert.deepEqual([going.over, going.title, going.href], ['Centrifugal Pump · 1 case left', 'Gravel in the casing', '/lab/pump?mode=autopsy']);
  assert.equal(at([{ ...machine('pump', 0, 0, 5), nextCase }]).title, 'Gravel in the casing');
  const proving = at([machine('pump', 6, 4, 1)]);
  assert.deepEqual([proving.href, proving.line.slice(0, 16)], ['/lab/pump?mode=quiz', '2 questions left']);
  assert.equal(at([machine('pump', 6, 6, 1)]).action, 'Try for less');
});

await check('every lab hands Home its cases by name', () => {
  for (const t of machineTotals()) {
    assert.equal(t.caseList?.length, t.cases, t.slug);
    for (const c of t.caseList!) assert.ok(c.id && c.title && c.headline, `${t.slug}/${c.id}`);
  }
});
await check('Home never loads a solver to say what today holds', () => {
  for (const f of ['src/lib/power/best.ts', 'src/lib/plant/dayKey.ts']) assert.doesNotMatch(readFileSync(f, 'utf8'), /^import/m, f);
});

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
await check('signing in from the cover lands on Home; from a lab or the plant you stay where you were', () => {
  assert.equal(afterSignIn('/'), '/home');
  for (const p of ['/plant', '/labs', '/lab/pump', '/predict']) assert.equal(afterSignIn(p), p);
  // Home is served before the cookie exists, or Google's return would bounce back to the cover.
  assert.equal(frontDoorRedirect('/home', q('px_auth=1'), false), null);
});
await check('"Watch the intro" shows the cover even when signed in', () => {
  assert.equal(frontDoorRedirect('/', q('intro=1'), true), null);
});
await check('other pages are never redirected', () => {
  for (const p of ['/plant', '/me', '/labs', '/lab/cstr']) {
    assert.equal(frontDoorRedirect(p, q(), true), null);
    assert.equal(frontDoorRedirect(p, q(), false), null);
  }
});
await check('the old Plants address still works, and leads to Labs', async () => {
  const { default: config } = await import('../next.config');
  assert.deepEqual(await config.redirects!(), [{ source: '/plants', destination: '/labs', permanent: true }]);
});
await check('with accounts off, a leftover cookie is ignored: the cover is served, Home goes back to it', () => {
  assert.equal(homeCookieCounts('1', false), false);
  assert.equal(homeCookieCounts('1', true), true);
  assert.equal(homeCookieCounts('', true), false);
  assert.equal(homeCookieCounts(undefined, true), false);
  assert.equal(frontDoorRedirect('/', q(), homeCookieCounts('1', false)), null);
  assert.equal(frontDoorRedirect('/home', q(), homeCookieCounts('1', false)), '/');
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
await check('offers right after sign-in, then from the third signed-in visit on, at most two in all', () => {
  assert.equal(shouldOfferInstall(EMPTY_INSTALL_ASK, 'signed-in', 'native'), true);
  const afterFirst = { asks: 1, signedInVisits: 1, lastVisitDay: '2026-12-16', lastAskDay: '2026-12-16' };
  assert.equal(shouldOfferInstall(afterFirst, 'signed-in', 'native'), false);
  assert.equal(shouldOfferInstall({ ...afterFirst, signedInVisits: 2 }, 'visit', 'native'), false);
  assert.equal(shouldOfferInstall({ ...afterFirst, signedInVisits: 3 }, 'visit', 'ios'), true);
  assert.equal(shouldOfferInstall({ ...afterFirst, signedInVisits: 4 }, 'visit', 'ios'), true);
  assert.equal(shouldOfferInstall({ asks: 0, signedInVisits: 3, lastVisitDay: null, lastAskDay: null }, 'visit', 'native'), true);
  assert.equal(shouldOfferInstall({ asks: 2, signedInVisits: 3, lastVisitDay: null, lastAskDay: null }, 'visit', 'native'), false);
  assert.equal(shouldOfferInstall({ asks: 2, signedInVisits: 4, lastVisitDay: null, lastAskDay: null }, 'visit', 'ios'), false);
});
await check('the visit offer never shows twice on the same day', () => {
  const shownToday = { asks: 1, signedInVisits: 3, lastVisitDay: '2026-12-16', lastAskDay: '2026-12-16' };
  assert.equal(shouldOfferInstall(shownToday, 'visit', 'native', '2026-12-16'), false);
  assert.equal(shouldOfferInstall({ ...shownToday, signedInVisits: 4 }, 'visit', 'native', '2026-12-17'), true);
  // Someone who skipped the sign-in offer: the third day shows it once, the next load that day does not.
  const third = { asks: 1, signedInVisits: 3, lastVisitDay: '2026-12-18', lastAskDay: '2026-12-18' };
  assert.equal(shouldOfferInstall(third, 'visit', 'ios', '2026-12-18'), false);
  assert.equal(shouldOfferInstall({ ...third, signedInVisits: 4, lastVisitDay: '2026-12-19' }, 'visit', 'ios', '2026-12-19'), true);
  assert.equal(shouldOfferInstall({ ...third, asks: 2 }, 'visit', 'ios', '2026-12-19'), false);
  // A stored state from before the field existed has none: no same-day block.
  assert.equal(shouldOfferInstall({ ...EMPTY_INSTALL_ASK, signedInVisits: 3 }, 'visit', 'native', '2026-12-18'), true);
});
await check('iPadOS (Macintosh UA with touch points) is iOS; a real Mac is unsupported', () => {
  const UA_IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
  assert.equal(installPlatform({ ua: UA_IPAD, standalone: false, hasPrompt: false, touchPoints: 5 }), 'ios');
  assert.equal(installPlatform({ ua: UA_IPAD, standalone: false, hasPrompt: false, touchPoints: 0 }), 'unsupported');
});
await check('in-app browsers: LinkedIn, the Google app, Facebook iOS, Android WebView token anywhere', () => {
  const UA_LINKEDIN = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.30';
  const UA_GOOGLE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/350.0.1 Mobile/15E148 Safari/604.1';
  const UA_FB_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 FBIOS';
  const UA_WV_MIDDLE = 'Mozilla/5.0 (Linux; Android 14; wv; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  assert.equal(installPlatform({ ua: UA_LINKEDIN, standalone: false, hasPrompt: false }), 'in-app');
  assert.equal(installPlatform({ ua: UA_GOOGLE, standalone: false, hasPrompt: false }), 'in-app');
  assert.equal(installPlatform({ ua: UA_FB_IOS, standalone: false, hasPrompt: false }), 'in-app');
  assert.equal(installPlatform({ ua: UA_WV_MIDDLE, standalone: false, hasPrompt: false }), 'in-app');
});
await check('never offers when installed or when the browser cannot install', () => {
  assert.equal(shouldOfferInstall(EMPTY_INSTALL_ASK, 'signed-in', 'installed'), false);
  assert.equal(shouldOfferInstall(EMPTY_INSTALL_ASK, 'signed-in', 'unsupported'), false);
  assert.equal(shouldOfferInstall(EMPTY_INSTALL_ASK, 'signed-in', 'in-app'), true);
});

const { NextRequest } = await import('next/server');
const { proxy, config } = await import('../src/proxy');

console.log('\nThe proxy');
await check('redirects the cover to Home with the cookie, and Home to the cover without it', () => {
  process.env.NEXT_PUBLIC_ACCOUNTS = '1';
  const home = proxy(new NextRequest('http://localhost:3000/?source=app', { headers: { cookie: 'px_home=1' } }));
  assert.equal(home.status, 307);
  assert.equal(home.headers.get('location'), 'http://localhost:3000/home?source=app');
  const back = proxy(new NextRequest('http://localhost:3000/home'));
  assert.equal(back.headers.get('location'), 'http://localhost:3000/');
  const pass = proxy(new NextRequest('http://localhost:3000/'));
  assert.equal(pass.headers.get('location'), null);
});
await check('with accounts off, the proxy ignores a leftover cookie', () => {
  process.env.NEXT_PUBLIC_ACCOUNTS = '';
  const cover = proxy(new NextRequest('http://localhost:3000/', { headers: { cookie: 'px_home=1' } }));
  assert.equal(cover.headers.get('location'), null);
  const home = proxy(new NextRequest('http://localhost:3000/home?source=app', { headers: { cookie: 'px_home=1' } }));
  assert.equal(home.status, 307);
  assert.equal(home.headers.get('location'), 'http://localhost:3000/?source=app');
});
await check('runs only on the cover and Home', () => {
  assert.deepEqual(config.matcher, ['/', '/home']);
});

console.log(`\n${passed} front door checks passed.`);
