/**
 * Plays ProcessX the way a student does, in Playwright's Chromium at phone size on the graphics chip.
 *
 *   node scripts/playtest/stories.mjs      every story to its last screen
 *   node scripts/playtest/fixprove.mjs     every Fix case and Prove question
 *   node scripts/playtest/speed.mjs        loading time and smoothness, slowed down like a phone
 *   node scripts/playtest/talk.mjs a.wav   one spoken question; spends the day's AI allowance
 *
 * BASE picks the site (default http://localhost:3000), ONLY=pump,plant some of it. Pictures go to
 * <temp>/processx-playtest. Visits are not counted, and only talk.mjs reaches the AI.
 */
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const SHOTS = path.join(tmpdir(), 'processx-playtest');
mkdirSync(SHOTS, { recursive: true });
export const shot = (name) => path.join(SHOTS, `${name}.png`);
export const BASE = process.env.BASE ?? 'http://localhost:3000';
export const LABS = ['pump','cstr','heat-exchanger','flash-drum','distillation','decanter','boiler','compressor','turbine','generator','cooling-tower'];
export const launch = (extra=[]) => chromium.launch({ channel:'chromium', args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu','--autoplay-policy=no-user-gesture-required','--mute-audio',...extra] });
export async function open(browser, path, { ai=false, seen=false, viewport={width:390,height:844}, permissions=[], dpr=1 }={}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor:dpr, isMobile:viewport.width<700, hasTouch:viewport.width<700, permissions });
  if (seen) await ctx.addInitScript(() => { const t=Date.now(); localStorage.setItem('processx.walkthrough.v1', JSON.stringify(Object.fromEntries(['pg','pump','cstr','heat-exchanger','flash-drum','distillation','decanter','boiler','compressor','turbine','generator','cooling-tower'].map(k=>[k,t])))); });
  await ctx.route('**/api/events**', r => r.fulfill({ status:204, body:'' }));
  if (!ai) for (const p of ['talk','tts','tutor']) await ctx.route(`**/api/${p}**`, r => r.fulfill({ status:204, body:'' }));
  const page = await ctx.newPage(); const errs=[]; const audio=[];
  page.on('pageerror', e => errs.push('CRASH '+e.message.slice(0,200)));
  page.on('console', m => { if (m.type()==='error') errs.push('console '+m.text().slice(0,200)); });
  page.on('response', r => { const u=new URL(r.url()); if (r.status()>=400) errs.push(r.status()+' '+u.pathname); if (/\.(mp3|wav|ogg|m4a|opus)$/.test(u.pathname)) audio.push(r.status()+' '+u.pathname.split('/').pop()); });
  await page.goto(BASE+path, { waitUntil:'load', timeout:60000 });
  await page.waitForSelector('canvas', { timeout:60000 });
  return { ctx, page, errs, audio };
}
export async function pool(items, n, fn) { const q=[...items]; await Promise.all(Array.from({length:n}, async()=>{ while(q.length) await fn(q.shift()); })); }
