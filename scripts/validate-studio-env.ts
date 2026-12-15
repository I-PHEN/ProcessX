/**
 * Checks that the baked studio environment map (public/env/studio-env-pmrem.*) is current: made
 * from today's createStudioEnvEquirectTexture() with today's three.js, the right size, intact, and
 * loaded as a texture that draws like the render target PMREMGenerator returns.
 *
 *   bun scripts/validate-studio-env.ts
 *
 * If it fails after a change to the studio environment or a three.js upgrade: npm run bake:env
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createStudioEnvEquirectTexture } from '../src/lib/three/pbr';
import { bakedTexture, STUDIO_ENV_HEIGHT, STUDIO_ENV_URL, STUDIO_ENV_WIDTH } from '../src/lib/three/studioEnvironment';

const root = fileURLToPath(new URL('..', import.meta.url));
const binPath = path.join(root, 'public', STUDIO_ENV_URL);
const meta = JSON.parse(readFileSync(binPath.replace(/\.bin$/, '.json'), 'utf8')) as {
  width: number;
  height: number;
  three: string;
  sourceSha256: string;
  texelsSha256: string;
};
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const STALE = 'the baked studio environment is out of date: run npm run bake:env';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

check('baked with this three.js version', () => {
  assert.equal(meta.three, THREE.REVISION, STALE);
});

check('baked from the current createStudioEnvEquirectTexture()', () => {
  const src = createStudioEnvEquirectTexture().image.data as Uint8Array;
  assert.equal(sha(src), meta.sourceSha256, STALE);
});

check('the file is the size the loader expects and intact', () => {
  assert.equal(meta.width, STUDIO_ENV_WIDTH);
  assert.equal(meta.height, STUDIO_ENV_HEIGHT);
  const bin = readFileSync(binPath);
  assert.equal(bin.length, STUDIO_ENV_WIDTH * STUDIO_ENV_HEIGHT * 4 * 2);
  assert.equal(sha(bin), meta.texelsSha256, 'texel file does not match its description');
});

check("the size is what PMREMGenerator makes from this equirect (3 * max(cube, 112) x 4 * cube)", () => {
  const eq = createStudioEnvEquirectTexture();
  const cube = 2 ** Math.floor(Math.log2(eq.image.width / 4));
  assert.equal(STUDIO_ENV_WIDTH, 3 * Math.max(cube, 16 * 7));
  assert.equal(STUDIO_ENV_HEIGHT, 4 * cube);
});

check('the loaded texture is set up like the PMREM render target', () => {
  const tex = bakedTexture(new Uint16Array(STUDIO_ENV_WIDTH * STUDIO_ENV_HEIGHT * 4));
  assert.equal(tex.mapping, THREE.CubeUVReflectionMapping);
  assert.equal(tex.type, THREE.HalfFloatType);
  assert.equal(tex.format, THREE.RGBAFormat);
  assert.equal(tex.colorSpace, THREE.LinearSRGBColorSpace);
  assert.equal(tex.magFilter, THREE.LinearFilter);
  assert.equal(tex.minFilter, THREE.LinearFilter);
  assert.equal(tex.generateMipmaps, false);
  assert.equal(tex.flipY, false);
  assert.equal(tex.image.height, STUDIO_ENV_HEIGHT, 'materials compile against this height');
});

console.log(`\n${passed} studio environment checks passed`);
