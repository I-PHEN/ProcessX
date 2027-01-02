/**
 * The small question, played as a student: after a story and after a Fix case, at phone and laptop size.
 *
 *   BASE=http://localhost:3000 node scripts/playtest/feedback.mjs      ONLY=pump SIZE=phone for one
 *
 * Nothing is saved: what would be sent is caught here and checked. It also makes sure a guest gets a
 * 404 from /owner and its API.
 */
import { BASE, launch, open, shot } from './lib.mjs';

const lab = process.env.ONLY ?? 'pump';
const sizes = { phone: { width: 390, height: 844 }, laptop: { width: 1366, height: 768 } };
const T = Date.now();
const say = (...a) => console.log(`${Math.round((Date.now() - T) / 1000)}s`, ...a);
let bad = 0;
const must = (ok, what) => {
  if (!ok) bad += 1;
  say(ok ? '  ok ' : '  BAD', what);
};

const b = await launch();
const ctx = await b.newContext();
for (const path of ['/owner', '/api/owner']) must((await ctx.request.get(BASE + path)).status() === 404, `a guest gets a 404 from ${path}`);
await ctx.close();

for (const [size, viewport] of Object.entries(sizes)) {
  if (process.env.SIZE && process.env.SIZE !== size) continue;
  say(`== ${lab}, ${size}`);
  const { ctx: c, page, errs } = await open(b, `/lab/${lab}?mode=autopsy`, { seen: true, viewport });
  page.setDefaultTimeout(10_000);
  const sent = [];
  await c.route('**/api/feedback', (r) => {
    sent.push(r.request().postDataJSON());
    return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  const ask = page.getByTestId('feedback-ask');
  const panel = page.getByTestId('fix-panel');
  const btn = (n, root = page) => root.getByRole('button', { name: n }).filter({ visible: true });
  const openPanel = async () => {
    if (!(await panel.count())) await btn(/See the cases|Open the case/).click();
  };
  const solve = async (i) => {
    await openPanel();
    if (!(await panel.locator('ol li button').count())) await btn('All cases', panel).first().click();
    await panel.locator('ol li button').nth(i).click();
    await page.waitForTimeout(300);
    const suspects = panel.locator('section[aria-label=Suspects] button[aria-expanded]');
    for (let j = 0, n = await suspects.count(); j < n; j += 1) {
      await suspects.nth(j).click();
      await btn('Yes, fix it', panel).click();
      await page.waitForTimeout(350);
      if (await page.getByTestId('fix-repair').count()) break;
    }
    must((await ask.count()) === 0, 'nothing is asked while the case is open');
    const mend = page.getByTestId('fix-repair');
    await btn('Do it for me', mend).click();
    await btn(/It runs again/, mend).click({ timeout: 6000 });
  };
  await page.waitForTimeout(2500);

  await solve(0);
  await ask.waitFor({ timeout: 8000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: shot(`ask-fix-${size}`) });
  must(/Did that make sense\?/.test(await ask.innerText()), 'it asks after the case is closed');
  must((await ask.locator('[aria-pressed=true], :checked').count()) === 0, 'nothing is chosen in advance');
  if (size === 'phone') {
    const last = btn(/Next case|All cases/, panel).last();
    await last.scrollIntoViewIfNeeded();
    const [x, y] = [await last.boundingBox(), await ask.boundingBox()];
    must(x.y + x.height <= y.y, 'the last button of the case can still be reached');
    await page.screenshot({ path: shot(`ask-fix-${size}-end`) });
  }
  await btn('Not really', ask).click();
  await ask.getByRole('textbox').fill('Why is it louder when warm?');
  await page.screenshot({ path: shot(`ask-more-${size}`) });
  await btn('Send', ask).click();
  must(/Thank you/.test(await ask.innerText()), 'it says thank you');
  await ask.waitFor({ state: 'detached', timeout: 5000 });
  must(sent.length === 2 && sent[0].answer === 'no' && !sent[0].message && sent[1].id === sent[0].id && sent[1].message.startsWith('Why'), `sent twice with one id: ${JSON.stringify(sent[1])}`);

  await solve(1);
  await page.waitForTimeout(5000);
  must((await ask.count()) === 0, 'the same lab never asks again');

  // As if this lab had not asked: the story, left at the prediction.
  await page.evaluate(() => {
    localStorage.removeItem('processx.tour.v1');
    localStorage.removeItem('processx.firstWin.v1');
  });
  await page.goto(`${BASE}/lab/${lab}`, { waitUntil: 'load' });
  await btn(/Start with Gibbs/).first().click({ timeout: 40_000 });
  await page.waitForTimeout(1500);
  must((await ask.count()) === 0, 'nothing is asked during the story');
  const sheet = page.getByRole('dialog').filter({ hasText: /your turn/i });
  for (let i = 0; i < 40 && !(await sheet.count()); i += 1) {
    const next = btn(/^Next/);
    if (await next.count()) await next.first().click().catch(() => undefined);
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(3500);
  must((await ask.count()) === 0, 'nothing is asked over the prediction');
  await btn(/Skip, let me explore/).click();
  await ask.waitFor({ timeout: 8000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: shot(`ask-story-${size}`) });
  await btn(/^Prove$/).first().click();
  await ask.waitFor({ state: 'detached', timeout: 3000 });
  must(true, 'it steps aside for Prove');
  say('errors:', [...new Set(errs)].join(' ; ') || 'none');
  await c.close();
}
await b.close();
say(bad === 0 ? 'all good' : `${bad} BAD`);
process.exit(bad === 0 ? 0 : 1);
