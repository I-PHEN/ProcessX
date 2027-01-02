/**
 * The owner's dot plot, end to end: three students play, the real server saves what they do, and the
 * owner's page tells it back. Needs its own server on a throwaway database filled by owner-seed.ts,
 * with OWNER_EMAILS=owner@example.com.
 *
 *   BASE=http://localhost:3061 COOKIE='px.session_token=...' node scripts/playtest/owner.mjs
 *
 * About two minutes: the evening at the power station is played to its end. ONLY=page or ONLY=students
 * for half of it, STUDENT=pump, shift or evening for one of them.
 */
import { BASE, launch, shot } from './lib.mjs';

const T = Date.now();
const say = (...a) => console.log(`${Math.round((Date.now() - T) / 1000)}s`, ...a);
let bad = 0;
const must = (ok, what) => {
  if (!ok) bad += 1;
  say(ok ? '  ok ' : '  BAD', what);
};
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1366, height: 768 };
const b = await launch();

async function visit(viewport, { owner = false, colorScheme = 'light' } = {}) {
  const phone = viewport.width < 700;
  const ctx = await b.newContext({ viewport, isMobile: phone, hasTouch: phone, colorScheme, ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-A037F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' } : {}) });
  if (owner) await ctx.addCookies(process.env.COOKIE.split('; ').map((c) => ({ name: c.slice(0, c.indexOf('=')), value: c.slice(c.indexOf('=') + 1), url: BASE })));
  for (const p of ['talk', 'tts', 'tutor']) await ctx.route(`**/api/${p}**`, (r) => r.fulfill({ status: 204, body: '' }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  const btn = (name, root = page) => root.getByRole('button', { name }).filter({ visible: true });
  return { ctx, page, errs, btn };
}

async function ownerPage(name, viewport, colorScheme) {
  const v = await visit(viewport, { owner: true, colorScheme });
  const res = await v.page.goto(`${BASE}/owner`, { waitUntil: 'load' });
  must(res.status() === 200, `${name}: the owner gets in`);
  const use = v.page.getByTestId('feature-use');
  await use.scrollIntoViewIfNeeded();
  const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  must(wide <= 0, `${name}: nothing sticks out sideways (${wide})`);
  return { ...v, use };
}

if (process.env.ONLY !== 'students') {
  for (const [name, size, scheme] of [['laptop', LAPTOP, 'light'], ['phone', PHONE, 'dark']]) {
    say(`== the page, ${name}, ${scheme}`);
    const { ctx, page, use, btn, errs } = await ownerPage(name, size, scheme);
    const text = async (re) => (await btn(re, use).first().innerText()).replace(/\s+/g, ' ');
    must(/13 of 16 used it, 5 again/.test(await text(/^Stories/)), `stories: ${await text(/^Stories/)}`);
    must(/3 of 16 used it, 3 again/.test(await text(/^Daily Predict/)), `Daily Predict: ${await text(/^Daily Predict/)}`);
    must(/Nobody yet/.test(await text(/^Opening a part/)), 'a feature nobody used says so');
    must((await btn(/^Learn/, use).count()) === 0, 'Learn is not in the list');
    must((await btn(/^Person \d+, /, use).count()) === 16, 'sixteen people, a row each');
    await page.screenshot({ path: shot(`owner-${name}`), fullPage: true });
    await btn(/^Daily Predict/, use).click();
    must(/Used Daily Predict/.test(await use.innerText()), 'the key says what the large dots are now');
    await btn(/^Person 6, phone/, use).click();
    const story = page.getByTestId('person-story');
    must(/Left the story of the \w+ at step 3 of 6\.[\s\S]*Has not come back\./.test(await story.innerText()), `person 6: ${(await story.innerText()).replace(/\s+/g, ' ')}`);
    await btn(/^Person 1, laptop/, use).click();
    must((await story.count()) === 1 && (await story.locator('li').count()) === 17, 'one story at a time, every day of it');
    await btn('All time').click();
    await page.getByText(/stopped at step 3 of 6/).first().waitFor({ timeout: 8000 });
    must((await story.count()) === 1, 'the labs say where people stop, and the open story stays open');
    await page.screenshot({ path: shot(`owner-${name}-open`), fullPage: true });
    must(errs.length === 0, `no errors ${errs.join(' ; ')}`);
    await ctx.close();
  }
}

if (process.env.ONLY !== 'page') {
  say('== three students play');
  const slide = async (page) => {
    const s = page.locator('input[type=range]').filter({ visible: true }).first();
    await s.focus();
    for (let i = 0; i < 12; i += 1) await page.keyboard.press('ArrowRight');
  };
  const students = {
    pump: async () => {
      const { ctx, page, btn, errs } = await visit(LAPTOP);
      await page.goto(`${BASE}/lab/pump`, { waitUntil: 'load' });
      await btn(/Walk me through/).first().click();
      const card = page.getByTestId('tap-card');
      await card.or(page.getByTestId('story-player')).first().waitFor();
      const taps = (await card.count()) > 0;
      for (let i = 0; i < 2; i += 1) {
        await page.waitForTimeout(600);
        await (taps ? card.getByRole('button').last() : btn('Next step').first()).click();
      }
      await page.waitForTimeout(600);
      await btn('Leave the story').click();
      await btn(/^Impeller/).first().click();
      await page.waitForTimeout(500);
      await btn('Show the whole machine').first().click();
      if (!(await page.locator('input[type=range]').filter({ visible: true }).count())) await btn('Toggle engineering workbench').click();
      await slide(page);
      await page.waitForTimeout(800);
      must(errs.length === 0, `pump: no errors ${errs.join(' ; ')}`);
      await ctx.close();
    },
    shift: async () => {
      const { ctx, page, btn, errs } = await visit(PHONE);
      await page.goto(`${BASE}/plant?open=shift`, { waitUntil: 'load' });
      await btn(/shift/i).first().click();
      await btn(/Hand over now/).first().click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: shot('owner-shift') });
      must(errs.length === 0, `shift: no errors ${errs.join(' ; ')}`);
      await ctx.close();
    },
    evening: async () => {
      const { ctx, page, btn, errs } = await visit(LAPTOP);
      await page.goto(`${BASE}/power`, { waitUntil: 'load' });
      await page.getByTestId('run-evening').waitFor();
      await btn(/^Boiler/).first().click();
      await slide(page);
      await page.goto(`${BASE}/power`, { waitUntil: 'load' });
      await page.getByTestId('run-evening').click();
      const over = btn(/again|another|Play/i);
      await page.waitForResponse((r) => r.url().includes('/api/events') && (r.request().postData() ?? '').includes('evening_finished'), { timeout: 170_000 }).catch(async () => over.first().waitFor({ timeout: 5000 }));
      await page.waitForTimeout(800);
      must(errs.length === 0, `evening: no errors ${errs.join(' ; ')}`);
      await ctx.close();
    },
  };
  const playing = Object.entries(students).filter(([name]) => !process.env.STUDENT || process.env.STUDENT === name);
  await Promise.all(playing.map(([name, play]) => play().then(() => say(`  ${name} done`)).catch((e) => must(false, `${name}: ${e.message.slice(0, 300)}`))));

  say('== and the page tells it back');
  const { ctx, page, use, btn } = await ownerPage('after', LAPTOP, 'light');
  const told = [];
  for (const row of await btn(/^Person (1[7-9]|[2-9]\d)/, use).all()) {
    await row.click();
    told.push(`${await row.innerText()}: ${(await page.getByTestId('person-story').innerText()).replace(/\s+/g, ' ')}`);
  }
  told.forEach((t) => say('   ', t));
  const all = told.join('\n');
  const played = (name) => playing.some(([n]) => n === name);
  if (played('pump')) must(/laptop: .*Left the story of the pump at step 3 of \d+, moved a control on the pump, opened a part of the pump\./.test(all), 'the pump: story left, control, part');
  if (played('shift')) must(/phone: .*finished the Shift of the Day/i.test(all), 'the shift, on a phone');
  if (played('evening')) must(/laptop: .*Moved a control on the power station, opened a part of the power station, ran the evening at the power station\./.test(all), 'the power station: control, machine, evening');
  await page.screenshot({ path: shot('owner-after'), fullPage: true });
  await ctx.close();
}
await b.close();
say(bad === 0 ? 'all good' : `${bad} BAD`);
process.exit(bad === 0 ? 0 : 1);
