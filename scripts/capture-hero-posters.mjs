#!/usr/bin/env node
/**
 * Re-renders the cover posters in public/hero/ from the live 3D stage.
 *
 * The cover shows these frames until the WebGL stage is ready (and on phones
 * until the visitor taps "Load live 3D"), so regenerate them whenever the plant
 * model, materials or HERO_CAMERA_PRESETS* in src/lib/cover/story.ts change.
 *
 *   npm run build && npm run start          # in one terminal (port 3001)
 *   npm run posters:hero                    # in another
 *
 * Needs Playwright with Chromium (npm i -D playwright && npx playwright install chromium).
 * Set BASE_URL to capture from another server, OUT_DIR to write elsewhere and
 * SHAPES=wide,narrow,portrait,cards to render only some of the sets.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3001';
const OUT_DIR = path.resolve(process.env.OUT_DIR ?? 'public/hero');
const STEPS = ['overview', 'r100', 'e100', 'v102', 't101'];
const THEMES = ['dark', 'light'];

// Screen shapes match HERO_FRAME_QUERIES in src/lib/cover/story.ts.
const SHAPES = {
  wide: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, suffix: '', quality: 72 },
  narrow: { viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 1.5, suffix: '-narrow', quality: 72 },
  portrait: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    suffix: '-portrait',
    quality: 70,
  },
  // Lab card pictures: phone framing (unit centred, upper half) rendered on a
  // 4:3 screen, then cropped to a 4:3 close-up around the unit.
  cards: {
    viewport: { width: 1000, height: 750 },
    deviceScaleFactor: 2,
    prefix: 'card',
    steps: ['r100', 'e100', 'v102', 't101'],
    crop: { top: 0, height: 0.62 },
    quality: 74,
  },
};

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

await mkdir(OUT_DIR, { recursive: true });
// SwiftShader lets WebGL run on machines (and CI boxes) without a usable GPU.
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });

const only = process.env.SHAPES?.split(',');
for (const [shape, { suffix = '', prefix = 'plant', steps = STEPS, crop, quality, ...contextOptions }] of Object.entries(
  SHAPES,
)) {
  if (only && !only.includes(shape)) continue;
  for (const theme of THEMES) {
    const context = await browser.newContext(contextOptions);
    await context.addInitScript((t) => localStorage.setItem('theme', t), theme);
    const page = await context.newPage();
    // ?hud=0 hides the copy, scrim and header and always mounts the live stage.
    await page.goto(`${BASE_URL}/?hud=0`, { waitUntil: 'load' });
    await page.waitForSelector('canvas', { timeout: 60_000 });
    await page.waitForTimeout(8_000);

    for (const step of steps) {
      // The camera follows the scroll: a step's pose is reached when its story card sits on the
      // centre line of the screen, or on phones sits at the bottom (the first screen is the top).
      await page.evaluate((id) => {
        const card = document.querySelector(`[data-step="${id}"] article`);
        if (!card) {
          window.scrollTo({ top: 0, behavior: 'instant' });
          return;
        }
        // Same rule as storyAnchorScrollY in src/components/cover/ProcessXCover.tsx.
        let top = 0;
        for (let el = card; el; el = el.offsetParent) top += el.offsetTop;
        const vh = window.innerHeight;
        const y = window.innerWidth < 1024 ? top + card.offsetHeight - vh * 0.94 : top + card.offsetHeight / 2 - vh / 2;
        window.scrollTo({ top: y, behavior: 'instant' });
      }, step);
      // The camera eases in over about a second; leave time for streaming textures too.
      await page.waitForTimeout(4_000);
      const png = await page.screenshot();
      const file = path.join(OUT_DIR, `${prefix}-${step}-${theme}${suffix}.webp`);
      let image = sharp(png);
      if (crop) {
        const { width, height } = await image.metadata();
        const h = Math.round(height * crop.height);
        const w = Math.min(width, Math.round((h * 4) / 3));
        image = sharp(png).extract({ left: Math.round((width - w) / 2), top: Math.round(height * crop.top), width: w, height: h });
      }
      await image.webp({ quality, effort: 6 }).toFile(file);
      console.log(`✓ ${shape} ${theme} ${step} → ${path.relative(process.cwd(), file)}`);
    }
    await context.close();
  }
}

await browser.close();
