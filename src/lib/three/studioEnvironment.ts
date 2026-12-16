/**
 * The studio environment map: the soft reflections every 3D stage uses.
 *
 * It is the same PMREM ("prefiltered, mipmapped radiance environment map") that three.js's
 * PMREMGenerator makes from createStudioEnvEquirectTexture(), but baked once by
 * scripts/bake-studio-env.mjs and shipped as a 172 KB file. Building it in the browser compiled a
 * blur shader that takes about 1.2 s on a cold Windows laptop (the single slowest shader on the
 * page) and blocked the page while the plant was being built.
 *
 * If the file cannot be loaded, the stage builds the map in the browser as before.
 */

import * as THREE from 'three';
import { createStudioEnvEquirectTexture } from './pbr';

export const STUDIO_ENV_URL = '/env/studio-env-pmrem.bin';
/** Size of the baked map; must match public/env/studio-env-pmrem.json (validate:env checks). */
export const STUDIO_ENV_WIDTH = 336;
export const STUDIO_ENV_HEIGHT = 64;

let baked: Promise<THREE.DataTexture | null> | null = null;

/** Starts loading the baked map (once) and resolves with it, or with null if it cannot be had. */
export function loadBakedStudioEnvironment(): Promise<THREE.DataTexture | null> {
  if (baked) return baked;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return Promise.resolve(null);
  baked = fetch(STUDIO_ENV_URL)
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then((buf) => {
      if (buf.byteLength !== STUDIO_ENV_WIDTH * STUDIO_ENV_HEIGHT * 4 * 2) throw new Error('unexpected size');
      return bakedTexture(new Uint16Array(buf));
    })
    .catch(() => null);
  return baked;
}

/** A texture that draws exactly like the render target PMREMGenerator returns. */
export function bakedTexture(texels: Uint16Array): THREE.DataTexture {
  const tex = new THREE.DataTexture(texels, STUDIO_ENV_WIDTH, STUDIO_ENV_HEIGHT, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.name = 'PMREM.cubeUv';
  tex.mapping = THREE.CubeUVReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false; // rows were read back bottom to top, as the render target stores them
  tex.needsUpdate = true;
  return tex;
}

const perRenderer = new WeakMap<THREE.WebGLRenderer, Promise<THREE.Texture>>();

/**
 * The environment map for this renderer: the baked one when it loads, otherwise built here with
 * PMREMGenerator exactly as before. The shader warm-up waits for this, so the materials compile
 * with the environment already in place (it is part of their shaders).
 */
export function studioEnvironmentFor(gl: THREE.WebGLRenderer): Promise<THREE.Texture> {
  let env = perRenderer.get(gl);
  if (!env) {
    env = loadBakedStudioEnvironment().then((tex) => {
      if (tex) return tex;
      const pmrem = new THREE.PMREMGenerator(gl);
      const rt = pmrem.fromEquirectangular(createStudioEnvEquirectTexture());
      pmrem.dispose();
      return rt.texture;
    });
    perRenderer.set(gl, env);
  }
  return env;
}
