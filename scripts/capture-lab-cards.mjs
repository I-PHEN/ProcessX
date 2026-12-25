#!/usr/bin/env node
/**
 * Re-renders the lab card pictures in public/hero/lab-<slug>-<theme>.webp: each unit on its own,
 * straight from its lab's 3D stage (workbench closed, every overlay hidden).
 *
 *   npm run build && npm run start          # in one terminal (port 3001)
 *   npm run cards:labs                      # in another
 *
 * Set BASE_URL to capture from another server, LABS=pump,cstr for only some labs, THEMES=dark for one
 * theme and GPU=1 to draw on the graphics chip.
 */
import path from 'node:path';
import sharp from 'sharp';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3001';
const OUT_DIR = path.resolve('public/hero');
const LABS = (process.env.LABS ?? 'distillation,heat-exchanger,pump,cstr,flash-drum,decanter,boiler,compressor,turbine,generator,cooling-tower').split(',');
const THEMES = (process.env.THEMES ?? 'dark,light').split(',');

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

// GPU=1 draws on the real graphics chip: quicker and lighter, for a computer that has one. The larger
// models take the software renderer more than half a minute a picture.
const browser = await chromium.launch(
  process.env.GPU
    ? { channel: 'chromium', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] }
    : { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
);
for (const theme of THEMES) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1.5 });
  await context.addInitScript((t) => {
    localStorage.setItem('theme', t);
    // Skip the first-visit tour and mission greeting so the stage is clear.
    localStorage.setItem('processx.tour.v1', JSON.stringify({ seen: ['plant', 'lab'] }));
    localStorage.setItem(
      'processx.missions.v1',
      JSON.stringify({ done: [], seenLabs: ['distillation', 'heat-exchanger', 'pump', 'cstr', 'flash-drum', 'decanter', 'boiler', 'compressor', 'plant'] }),
    );
    // Locked labs open for the capture.
    localStorage.setItem('processx.account.v1', JSON.stringify({ name: 'Capture' }));
  }, theme);
  // The pretend sign-in has no real session; keep cloud sync from signing it out mid-capture.
  await context.route('**/api/account/**', (r) => r.fulfill({ status: 503, body: '{}' }));
  const page = await context.newPage();
  for (const lab of LABS) {
    await page.goto(`${BASE_URL}/lab/${lab}`, { waitUntil: 'load' });
    await page.waitForSelector('canvas', { timeout: 60_000 });
    await page.waitForTimeout(6_000);
    // Closing the workbench re-centres the camera on the unit.
    const close = page.locator('button[aria-label^="Close workbench"]').first();
    if (await close.isVisible().catch(() => false)) await close.click();
    await page.waitForTimeout(4_000);
    await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
    await page.waitForTimeout(800);
    const out = path.join(OUT_DIR, `lab-${lab}-${theme}.webp`);
    await sharp(await page.screenshot({ timeout: 90_000 })).resize(1080, 810).webp({ quality: 74 }).toFile(out);
    console.log('wrote', path.relative(process.cwd(), out));
  }
  await context.close();
}
await browser.close();
