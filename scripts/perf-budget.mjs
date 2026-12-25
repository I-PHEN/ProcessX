/**
 * Speed budget for the 3D stage.
 *
 * Opens each 3D route with ?perf=1, lets it settle, and reads the renderer's own counters from the
 * perf HUD: draw calls and triangles per frame (peak, shadow passes included), shader programs,
 * geometries and textures in GPU memory. Those numbers are what make a frame slow on a phone, and
 * unlike frames per second they do not depend on the machine running the check, so they can gate
 * the build. Frame times are printed for information only.
 *
 *   npm run dev                          # or next start, on port 3001
 *   npm run perf:budget                  # check against scripts/perf-budget.json
 *   npm run perf:budget -- --write       # record the current numbers as the new budget
 *
 * BASE_URL overrides http://localhost:3001. ONLY=pump,power measures some routes, and writes only theirs.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const BUDGET_FILE = join(here, 'perf-budget.json');
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3001';
const WRITE = process.argv.includes('--write');
/** Room left above the recorded numbers when writing a budget. */
const HEADROOM = 1.1;
const GATED = ['peakCalls', 'peakTriangles', 'programs', 'geometries', 'textures'];

const ROUTES = [
  { id: 'home', path: '/', viewport: { width: 1440, height: 900 } },
  { id: 'plant', path: '/plant', viewport: { width: 1440, height: 900 } },
  { id: 'distillation', path: '/lab/distillation', viewport: { width: 1440, height: 900 } },
  { id: 'heat-exchanger', path: '/lab/heat-exchanger', viewport: { width: 1440, height: 900 } },
  { id: 'cstr', path: '/lab/cstr', viewport: { width: 1440, height: 900 } },
  { id: 'pump', path: '/lab/pump', viewport: { width: 1440, height: 900 } },
  { id: 'flash-drum', path: '/lab/flash-drum', viewport: { width: 1440, height: 900 } },
  { id: 'power', path: '/power', viewport: { width: 1440, height: 900 } },
  { id: 'turbine', path: '/lab/turbine', viewport: { width: 1440, height: 900 } },
  { id: 'generator', path: '/lab/generator', viewport: { width: 1440, height: 900 } },
  { id: 'cooling-tower', path: '/lab/cooling-tower', viewport: { width: 1440, height: 900 } },
  { id: 'plant-phone', path: '/plant', viewport: { width: 390, height: 844 }, mobile: true },
].filter((r) => !process.env.ONLY || process.env.ONLY.split(',').includes(r.id));

async function measure(browser, route) {
  const context = await browser.newContext({
    viewport: route.viewport,
    ...(route.mobile ? { isMobile: true, hasTouch: true } : {}),
  });
  // Skip first-visit tours and prompts so they do not cover the stage.
  await context.addInitScript(() => {
    try {
      window.sessionStorage.setItem('processx_feedback_dismissed', '1');
      window.localStorage.setItem('processx.tour.v1', JSON.stringify({ seen: ['lab', 'plant'] }));
      window.localStorage.setItem(
        'processx.missions.v1',
        JSON.stringify({ done: [], seenLabs: ['cstr', 'distillation', 'heat-exchanger', 'plant', 'pump', 'flash-drum'] }),
      );
      // Labs that open after sign-in are measured as a signed-in visitor sees them.
      window.localStorage.setItem('processx.account.v1', JSON.stringify({ name: 'Perf' }));
    } catch {
      /* storage blocked */
    }
  });
  // The pretend sign-in above has no real session; keep cloud sync from signing it out mid-run.
  await context.route('**/api/account/**', (r) => r.fulfill({ status: 503, body: '{}' }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE_URL}${route.path}${route.path.includes('?') ? '&' : '?'}perf=1`, {
    waitUntil: 'load',
    timeout: 120_000,
  });
  const hud = page.locator('[data-testid="perf-hud"][data-perf]').first();
  await hud.waitFor({ state: 'attached', timeout: 90_000 });
  await page.waitForTimeout(4000); // let shaders compile and the first glides finish

  const samples = [];
  for (let i = 0; i < 8; i += 1) {
    await page.waitForTimeout(450);
    const raw = await hud.getAttribute('data-perf');
    if (raw) samples.push(JSON.parse(raw));
  }
  await context.close();
  if (samples.length === 0) throw new Error(`${route.id}: the perf HUD never reported`);

  const max = (k) => Math.max(...samples.map((s) => s[k]));
  const fps = samples.map((s) => s.fps).sort((a, b) => a - b);
  return {
    peakCalls: max('peakCalls'),
    peakTriangles: max('peakTriangles'),
    programs: max('programs'),
    geometries: max('geometries'),
    textures: max('textures'),
    medianFps: fps[Math.floor(fps.length / 2)],
    p95Ms: max('p95Ms'),
    errors,
  };
}

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const results = {};
try {
  for (const route of ROUTES) {
    results[route.id] = await measure(browser, route);
    const r = results[route.id];
    console.log(
      `${route.id.padEnd(15)} calls ${String(r.peakCalls).padStart(4)}  tris ${String(r.peakTriangles).padStart(8)}  ` +
        `programs ${String(r.programs).padStart(3)}  geos ${String(r.geometries).padStart(4)}  tex ${String(r.textures).padStart(3)}  ` +
        `(${r.medianFps} fps, p95 ${r.p95Ms} ms, software rendering)`,
    );
  }
} finally {
  await browser.close();
}

if (WRITE) {
  const budget = process.env.ONLY ? JSON.parse(readFileSync(BUDGET_FILE, 'utf8')) : {};
  for (const [id, r] of Object.entries(results)) {
    budget[id] = Object.fromEntries(GATED.map((k) => [k, Math.ceil(r[k] * HEADROOM)]));
  }
  writeFileSync(BUDGET_FILE, `${JSON.stringify(budget, null, 2)}\n`);
  console.log(`\nWrote ${BUDGET_FILE}`);
  process.exit(0);
}

const budget = JSON.parse(readFileSync(BUDGET_FILE, 'utf8'));
const failures = [];
for (const [id, r] of Object.entries(results)) {
  for (const e of r.errors) failures.push(`${id}: page error: ${e}`);
  const b = budget[id];
  if (!b) continue;
  for (const k of GATED) {
    if (r[k] > b[k]) failures.push(`${id}: ${k} ${r[k]} is over the budget of ${b[k]}`);
  }
}
if (failures.length > 0) {
  console.error(`\nSpeed budget failed:\n  ${failures.join('\n  ')}`);
  console.error('If the extra cost is intended, rerun with --write and commit scripts/perf-budget.json.');
  process.exit(1);
}
console.log('\nSpeed budget passed.');
