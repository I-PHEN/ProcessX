#!/usr/bin/env node
/**
 * Bakes the studio environment map (the reflections every 3D stage uses) into public/env/.
 *
 * The stage used to build this map in the browser on every visit with three.js's PMREMGenerator.
 * Its blur shader alone takes about 1.2 s to compile on a cold Windows laptop and blocks the page
 * while the plant is being built, so it is now built once here, with the very same generator, and
 * shipped as a file (see src/lib/three/studioEnvironment.ts).
 *
 *   npm run bake:env
 *
 * Rebake whenever createStudioEnvEquirectTexture() in src/lib/three/pbr.ts or the three.js version
 * changes; `npm run validate:env` fails until you do. Needs Playwright with Chromium.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const OUT_DIR = path.join(root, 'public', 'env');
const NAME = 'studio-env-pmrem';

// 1. Bundle the real generator code (three.js + createStudioEnvEquirectTexture) for the browser.
// Inside the project (git-ignored) so the bundler resolves three.js from node_modules.
mkdirSync(path.join(root, '.next', 'cache'), { recursive: true });
const work = mkdtempSync(path.join(root, '.next', 'cache', 'bake-env-'));
const entry = path.join(work, 'entry.ts');
writeFileSync(
  entry,
  `import * as THREE from 'three';
import { createStudioEnvEquirectTexture } from ${JSON.stringify(path.join(root, 'src/lib/three/pbr.ts').replace(/\\/g, '/'))};
(window as any).bake = () => {
  const renderer = new THREE.WebGLRenderer();
  const equirect = createStudioEnvEquirectTexture();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromEquirectangular(equirect);
  const out = new Uint16Array(rt.width * rt.height * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, out);
  return {
    width: rt.width,
    height: rt.height,
    data: Array.from(out),
    source: Array.from(equirect.image.data as Uint8Array),
    three: THREE.REVISION,
  };
};
`,
);
const bundle = path.join(work, 'bundle.js');
execFileSync('bun', ['build', entry, '--target=browser', '--outfile', bundle], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

// 2. Run it in Chromium (software rendering, so the result does not depend on this machine's GPU).
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let result;
try {
  const page = await browser.newPage();
  await page.goto('about:blank');
  await page.addScriptTag({ content: readFileSync(bundle, 'utf8') });
  result = await page.evaluate(() => window.bake());
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}

// 3. Write the half-float RGBA texels and a small description next to them.
mkdirSync(OUT_DIR, { recursive: true });
const texels = Buffer.from(new Uint16Array(result.data).buffer);
writeFileSync(path.join(OUT_DIR, `${NAME}.bin`), texels);
const meta = {
  width: result.width,
  height: result.height,
  format: 'RGBA half-float, rows bottom to top (as read back from the render target)',
  three: result.three,
  sourceSha256: createHash('sha256').update(Buffer.from(result.source)).digest('hex'),
  texelsSha256: createHash('sha256').update(texels).digest('hex'),
};
writeFileSync(path.join(OUT_DIR, `${NAME}.json`), `${JSON.stringify(meta, null, 2)}\n`);
console.log(`Wrote public/env/${NAME}.bin (${meta.width}x${meta.height}, ${texels.length} bytes, three r${meta.three})`);
