/**
 * Procedural offscreen-canvas PBR texture & material generator.
 *
 * 100% deterministic and offline-safe (zero external asset downloads).
 * Produces tangent-space normal maps via finite-difference heightfields,
 * anisotropic brushed stainless steel, sand-cast steel, triangular-pitch
 * perforated sieve decks, bar walkway grating, Bourdon gauge faces, and
 * studio pad textures.
 */

import * as THREE from 'three';

const _brushedCache = new Map<
  string,
  { normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture }
>();
const _castCache = new Map<
  number,
  { normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture }
>();
let _sieveCache: { map: THREE.CanvasTexture; normalMap: THREE.DataTexture } | null = null;
const _gratingCache = new Map<
  string,
  { map: THREE.CanvasTexture; alphaMap: THREE.CanvasTexture }
>();
const _studioFloorCache: Partial<Record<'dark' | 'light', { map: THREE.CanvasTexture }>> = {};
const _gaugeDialCache = new Map<string, THREE.CanvasTexture>();
let _flowStreakCache: THREE.CanvasTexture | null = null;
let _softShadowCache: THREE.CanvasTexture | null = null;
let _studioEnvCache: THREE.DataTexture | null = null;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Converts a seamless 2D scalar heightfield [0..1] into a tangent-space normal map. */
function normalFromHeight(
  heights: Float32Array,
  w: number,
  h: number,
  strength: number,
): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  const isPow2 = (w & (w - 1)) === 0 && (h & (h - 1)) === 0;
  const wMask = w - 1;
  const hMask = h - 1;

  for (let y = 0; y < h; y++) {
    const ym = isPow2 ? (y - 1) & hMask : (y - 1 + h) % h;
    const yp = isPow2 ? (y + 1) & hMask : (y + 1) % h;
    const rowM = ym * w;
    const row0 = y * w;
    const rowP = yp * w;

    for (let x = 0; x < w; x++) {
      const xm = isPow2 ? (x - 1) & wMask : (x - 1 + w) % w;
      const xp = isPow2 ? (x + 1) & wMask : (x + 1) % w;

      const dx =
        heights[rowM + xp] + 2 * heights[row0 + xp] + heights[rowP + xp] -
        (heights[rowM + xm] + 2 * heights[row0 + xm] + heights[rowP + xm]);
      const dy =
        heights[rowP + xm] + 2 * heights[rowP + x] + heights[rowP + xp] -
        (heights[rowM + xm] + 2 * heights[rowM + x] + heights[rowM + xp]);
      const nx = -dx * strength;
      const ny = -dy * strength;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const idx = (row0 + x) * 4;
      data[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function roughnessFromValues(
  vals: Float32Array,
  w: number,
  h: number,
): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = Math.round(Math.max(0, Math.min(1, vals[i])) * 255);
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createBrushedSteelMaps(repeatX = 3, repeatY = 3) {
  const key = `${repeatX}x${repeatY}`;
  const cached = _brushedCache.get(key);
  if (cached) return cached;

  const w = 64;
  const h = 64;
  const rand = mulberry32(4109);
  const heights = new Float32Array(w * h);
  const rough = new Float32Array(w * h);

  // Subtle horizontal rolling-mill bands + 360 anisotropic micro-streaks
  for (let y = 0; y < h; y++) {
    const band = Math.sin((y / h) * Math.PI * 12) * 0.08 + (rand() - 0.5) * 0.14;
    for (let x = 0; x < w; x++) {
      heights[y * w + x] = 0.5 + band;
      rough[y * w + x] = 0.30 + band * 0.18;
    }
  }
  for (let k = 0; k < 360; k++) {
    const y = Math.floor(rand() * h);
    const x0 = Math.floor(rand() * w);
    const len = 6 + Math.floor(rand() * 19);
    const amp = (rand() - 0.5) * 0.38;
    for (let dx = 0; dx < len; dx++) {
      const idx = y * w + ((x0 + dx) & 63);
      heights[idx] += amp;
      rough[idx] -= amp * 0.12;
    }
  }

  const normalMap = normalFromHeight(heights, w, h, 1.35);
  const roughnessMap = roughnessFromValues(rough, w, h);
  normalMap.repeat.set(repeatX, repeatY);
  roughnessMap.repeat.set(repeatX, repeatY);
  const entry = { normalMap, roughnessMap };
  _brushedCache.set(key, entry);
  return entry;
}

export function createCastMetalMaps(repeat = 4) {
  const cached = _castCache.get(repeat);
  if (cached) return cached;

  const w = 64;
  const h = 64;
  const rand = mulberry32(9917);
  const heights = new Float32Array(w * h);
  const rough = new Float32Array(w * h);

  for (let i = 0; i < w * h; i++) {
    const n = (rand() - 0.5) * 0.55;
    heights[i] = 0.5 + n;
    rough[i] = 0.56 + n * 0.18;
  }

  const normalMap = normalFromHeight(heights, w, h, 1.6);
  const roughnessMap = roughnessFromValues(rough, w, h);
  normalMap.repeat.set(repeat, repeat);
  roughnessMap.repeat.set(repeat, repeat);
  const entry = { normalMap, roughnessMap };
  _castCache.set(repeat, entry);
  return entry;
}

export function createSievePlateMaps() {
  if (_sieveCache) return _sieveCache;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Brushed stainless base
  ctx.fillStyle = '#9ea5ae';
  ctx.fillRect(0, 0, size, size);
  const rand = mulberry32(7331);
  for (let i = 0; i < 240; i++) {
    const y = rand() * size;
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(20,24,30,0.08)';
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Triangular-pitch sieve tray perforations (6x6 cells tiled 3.5x3.5 ≈ 21x21 visually)
  const heights = new Float32Array(size * size).fill(0.8);
  const pitch = size / 6;
  const rowStep = pitch * 0.866;
  const holeR = pitch * 0.25;

  const holes: Array<[number, number]> = [];
  const rows = Math.ceil(size / rowStep) + 1;
  for (let r = 0; r < rows; r++) {
    const y = r * rowStep;
    const xOff = r % 2 === 0 ? 0 : pitch * 0.5;
    for (let c = -1; c <= 7; c++) {
      const x = c * pitch + xOff;
      holes.push([x, y]);
    }
  }

  for (const [hx, hy] of holes) {
    // subtle chamfer highlight around orifice
    ctx.fillStyle = '#6b727d';
    ctx.beginPath();
    ctx.arc(hx, hy, holeR * 1.15, 0, Math.PI * 2);
    ctx.fill();

    // dark deep perforation
    ctx.fillStyle = '#181c22';
    ctx.beginPath();
    ctx.arc(hx, hy, holeR, 0, Math.PI * 2);
    ctx.fill();

    const minX = Math.max(0, Math.floor(hx - holeR * 1.3));
    const maxX = Math.min(size - 1, Math.ceil(hx + holeR * 1.3));
    const minY = Math.max(0, Math.floor(hy - holeR * 1.3));
    const maxY = Math.min(size - 1, Math.ceil(hy + holeR * 1.3));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const d = Math.hypot(x - hx, y - hy);
        if (d < holeR) heights[y * size + x] = 0.05;
        else if (d < holeR * 1.25) heights[y * size + x] = 0.45;
      }
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3.5, 3.5);
  map.anisotropy = 4;

  const normalMap = normalFromHeight(heights, size, size, 1.5);
  normalMap.repeat.set(3.5, 3.5);
  _sieveCache = { map, normalMap };
  return _sieveCache;
}

export function createGratingMaps(repeatX = 14, repeatY = 4) {
  const key = `${repeatX}x${repeatY}`;
  const cached = _gratingCache.get(key);
  if (cached) return cached;

  const size = 128;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext('2d')!;

  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = size;
  alphaCanvas.height = size;
  const actx = alphaCanvas.getContext('2d')!;

  cctx.fillStyle = '#6f7782';
  cctx.fillRect(0, 0, size, size);
  actx.fillStyle = '#000000';
  actx.fillRect(0, 0, size, size);

  // Bearing bars & twisted cross rods
  actx.fillStyle = '#ffffff';
  cctx.fillStyle = '#8b939e';
  const step = 32;
  for (let i = 0; i < size; i += step) {
    cctx.fillRect(i, 0, 7, size);
    actx.fillRect(i, 0, 7, size);
    cctx.fillRect(0, i, size, 5);
    actx.fillRect(0, i, size, 5);
    // crisp top edge highlight
    cctx.fillStyle = '#b4bcc7';
    cctx.fillRect(i, 0, 2, size);
    cctx.fillStyle = '#8b939e';
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);

  const alphaMap = new THREE.CanvasTexture(alphaCanvas);
  alphaMap.colorSpace = THREE.NoColorSpace;
  alphaMap.wrapS = THREE.RepeatWrapping;
  alphaMap.wrapT = THREE.RepeatWrapping;
  alphaMap.repeat.set(repeatX, repeatY);

  const entry = { map, alphaMap };
  _gratingCache.set(key, entry);
  return entry;
}

export function createGaugeDialTexture(
  label: string,
  valueText: string,
  unit: string,
  fraction = 0.52,
  drawNeedle = true,
): THREE.CanvasTexture {
  const key = `${label}|${valueText}|${unit}|${fraction.toFixed(2)}|${drawNeedle ? 1 : 0}`;
  const cached = _gaugeDialCache.get(key);
  if (cached) return cached;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.45;

  // Enamel white dial face
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Safe green zone & red overpressure arc (from 135° to 405°)
  const startA = Math.PI * 0.75;
  const spanA = Math.PI * 1.5;
  ctx.strokeStyle = '#15803d';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.8, startA, startA + spanA * 0.75);
  ctx.stroke();

  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.8, startA + spanA * 0.75, startA + spanA);
  ctx.stroke();

  // Graduated ticks
  for (let i = 0; i <= 24; i++) {
    const a = startA + (i / 24) * spanA;
    const major = i % 4 === 0;
    const r0 = r * (major ? 0.66 : 0.73);
    const r1 = r * 0.86;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = major ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Typography
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(label, cx, cy - 26);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px monospace';
  ctx.fillText(valueText, cx, cy + 54);

  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(unit, cx, cy + 78);

  // Needle
  if (drawNeedle) {
    const clamped = Math.max(0.03, Math.min(0.97, fraction));
    const needleA = startA + clamped * spanA;
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(needleA) * 18, cy - Math.sin(needleA) * 18);
    ctx.lineTo(cx + Math.cos(needleA) * (r * 0.72), cy + Math.sin(needleA) * (r * 0.72));
    ctx.stroke();
  }

  // Brass pivot cap
  ctx.fillStyle = '#ca8a04';
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (_gaugeDialCache.size > 64) {
    const oldestKey = _gaugeDialCache.keys().next().value;
    if (oldestKey) _gaugeDialCache.delete(oldestKey);
  }
  _gaugeDialCache.set(key, tex);
  return tex;
}

export function createFlowStreakTexture(): THREE.CanvasTexture {
  if (_flowStreakCache) return _flowStreakCache;

  const w = 64;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const rand = mulberry32(8421);
  // Subtle continuous falling film base + seamless vertical rivulet streaks
  const baseGrad = ctx.createLinearGradient(0, 0, w, 0);
  baseGrad.addColorStop(0, 'rgba(255,255,255,0.10)');
  baseGrad.addColorStop(0.5, 'rgba(255,255,255,0.22)');
  baseGrad.addColorStop(1, 'rgba(255,255,255,0.10)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 14; i++) {
    const x = 3 + rand() * (w - 6);
    const width = 1.6 + rand() * 3.0;
    const len = 30 + rand() * 54;
    const y0 = rand() * h;
    for (const dy of [0, -h]) {
      const yy = y0 + dy;
      const g = ctx.createLinearGradient(0, yy, 0, yy + len);
      g.addColorStop(0, 'rgba(255,255,255,0.0)');
      g.addColorStop(0.22, 'rgba(255,255,255,0.58)');
      g.addColorStop(0.65, 'rgba(255,255,255,0.92)');
      g.addColorStop(1, 'rgba(255,255,255,0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - width * 0.5, yy, width, len);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.5);
  _flowStreakCache = tex;
  return tex;
}

export function createStudioFloorMaps(dark: boolean) {
  const slot: 'dark' | 'light' = dark ? 'dark' : 'light';
  const cached = _studioFloorCache[slot];
  if (cached) return cached;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(dark ? 1123 : 5521);

  ctx.fillStyle = dark ? '#1a2029' : '#9EB0C4';
  ctx.fillRect(0, 0, size, size);

  // Subtle concrete/epoxy troweled speckle
  for (let i = 0; i < 700; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1 + rand() * 2;
    ctx.fillStyle = dark
      ? rand() > 0.5
        ? 'rgba(255,255,255,0.024)'
        : 'rgba(0,0,0,0.09)'
      : rand() > 0.5
        ? 'rgba(255,255,255,0.16)'
        : 'rgba(15,23,42,0.08)';
    ctx.fillRect(x, y, s, s);
  }

  // Faint architectural expansion joint lines
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.16)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, size - 1, size - 1);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 14);
  map.anisotropy = 4;
  const entry = { map };
  _studioFloorCache[slot] = entry;
  return entry;
}

export function createSoftShadowTexture(): THREE.CanvasTexture {
  if (_softShadowCache) return _softShadowCache;

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  g.addColorStop(0, 'rgba(15, 23, 42, 0.45)');
  g.addColorStop(0.55, 'rgba(15, 23, 42, 0.18)');
  g.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  _softShadowCache = tex;
  return tex;
}

/**
 * Lightweight 64x32 procedural equirectangular studio lighting dome (<1 ms CPU, zero 3D render pass).
 * Replaces synchronous 30-mesh RoomEnvironment scene capture while preserving metallic reflections.
 */
export function createStudioEnvEquirectTexture(): THREE.DataTexture {
  if (_studioEnvCache) return _studioEnvCache;

  const w = 64;
  const h = 32;
  const data = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    // DataTexture default flipY=false: y=0 maps to bottom (nadir), y=h-1 maps to top (zenith)
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const azim = u * Math.PI * 2;

      let r = 24;
      let g = 30;
      let b = 38;

      if (v >= 0.75) {
        // Bright neutral-warm overhead softbox band
        const topMix = (v - 0.75) / 0.25;
        const rib = 0.88 + 0.12 * Math.cos(azim * 2);
        r = (210 + 42 * topMix) * rib;
        g = (206 + 42 * topMix) * rib;
        b = (198 + 42 * topMix) * rib;
      } else if (v >= 0.5) {
        // Upper horizon + cool studio rim strips + warm key wrap
        const t = (v - 0.5) / 0.25;
        const coolRim = Math.pow(Math.max(0, Math.cos(azim - 2.3)), 4);
        const warmKey = Math.pow(Math.max(0, Math.cos(azim + 0.7)), 3);
        const rimBand = Math.exp(-Math.pow((t - 0.35) / 0.3, 2));
        r = 78 + 85 * t + 72 * warmKey * rimBand + 40 * coolRim * rimBand;
        g = 86 + 88 * t + 66 * warmKey * rimBand + 58 * coolRim * rimBand;
        b = 98 + 90 * t + 54 * warmKey * rimBand + 84 * coolRim * rimBand;
      } else if (v >= 0.42) {
        // Neutral horizon transition band
        const t = (v - 0.42) / 0.08;
        r = 34 + 40 * t;
        g = 40 + 44 * t;
        b = 48 + 48 * t;
      } else {
        // Grounded slate/charcoal bounce below horizon
        const floorFade = v / 0.42;
        r = 16 + 18 * floorFade;
        g = 20 + 20 * floorFade;
        b = 26 + 22 * floorFade;
      }

      const idx = (y * w + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  _studioEnvCache = tex;
  return tex;
}

let _prewarmPromise: Promise<void> | null = null;
let _prewarmedDark: boolean | null = null;

/**
 * Progressively pre-builds procedural PBR textures across macrotasks
 * so WebGL initialization never blocks page scroll or first interaction.
 */
export function prewarmIndustrialTextures(dark: boolean): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (_prewarmPromise && _prewarmedDark === dark) return _prewarmPromise;

  _prewarmedDark = dark;
  const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  _prewarmPromise = (async () => {
    createBrushedSteelMaps(3, 3);
    await yieldFrame();
    createCastMetalMaps(4);
    await yieldFrame();
    createSievePlateMaps();
    await yieldFrame();
    createGratingMaps(14, 4);
    await yieldFrame();
    createFlowStreakTexture();
    await yieldFrame();
    createStudioFloorMaps(dark);
    await yieldFrame();
    createSoftShadowTexture();
  })();

  return _prewarmPromise;
}

export interface IndustrialMaterialSet {
  vesselCladding: THREE.MeshStandardMaterial;
  stainlessShell: THREE.MeshStandardMaterial;
  stainlessCutInner: THREE.MeshStandardMaterial;
  stainlessMachinedRim: THREE.MeshStandardMaterial;
  carbonSteelDark: THREE.MeshStandardMaterial;
  flangeSteel: THREE.MeshStandardMaterial;
  gasketDark: THREE.MeshStandardMaterial;
  boltSteel: THREE.MeshStandardMaterial;
  copperTube: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  glassShell: THREE.MeshStandardMaterial;
  sightGlass: THREE.MeshStandardMaterial;
  insulatedJacket: THREE.MeshStandardMaterial;
  valveRed: THREE.MeshStandardMaterial;
  cwBlue: THREE.MeshStandardMaterial;
  steamAmber: THREE.MeshStandardMaterial;
  feedGreen: THREE.MeshStandardMaterial;
  productEmerald: THREE.MeshStandardMaterial;
  safetyYellow: THREE.MeshStandardMaterial;
  gratingMat: THREE.MeshStandardMaterial;
  sieveMat: THREE.MeshStandardMaterial;
  castIron: THREE.MeshStandardMaterial;
  chromeBezel: THREE.MeshStandardMaterial;
  xrayPipeGlass: THREE.MeshStandardMaterial;
  ghostCladding: THREE.MeshStandardMaterial;
  ghostSteel: THREE.MeshStandardMaterial;
  ghostAccent: THREE.MeshStandardMaterial;
  flowStreakTex: THREE.Texture;
  dispose: () => void;
}

export function createIndustrialMaterialSet(dark: boolean): IndustrialMaterialSet {
  const brushed = createBrushedSteelMaps(3, 3);
  const cast = createCastMetalMaps(4);
  const sieve = createSievePlateMaps();
  const grating = createGratingMaps(14, 4);
  const flowStreakTex = createFlowStreakTexture();

  const vesselCladding = new THREE.MeshStandardMaterial({
    color: dark ? '#293B4D' : '#2D4052',
    metalness: 0.56,
    roughness: 0.36,
    normalMap: brushed.normalMap,
    normalScale: new THREE.Vector2(0.16, 0.16),
    roughnessMap: brushed.roughnessMap,
    envMapIntensity: 1.3,
  });

  const stainlessShell = new THREE.MeshStandardMaterial({
    color: dark ? '#c4cad2' : '#cfd4dc',
    metalness: 0.88,
    roughness: 0.30,
    normalMap: brushed.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughnessMap: brushed.roughnessMap,
    envMapIntensity: 1.35,
  });

  const stainlessCutInner = new THREE.MeshStandardMaterial({
    color: dark ? '#b0b9c4' : '#c2cad4',
    metalness: 0.84,
    roughness: 0.32,
    normalMap: brushed.normalMap,
    normalScale: new THREE.Vector2(0.14, 0.14),
    side: THREE.DoubleSide,
    envMapIntensity: 1.25,
  });

  const stainlessMachinedRim = new THREE.MeshStandardMaterial({
    color: '#e5eaf0',
    metalness: 0.92,
    roughness: 0.15,
    envMapIntensity: 1.65,
  });

  const carbonSteelDark = new THREE.MeshStandardMaterial({
    color: '#3e444d',
    metalness: 0.65,
    roughness: 0.54,
    normalMap: cast.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughnessMap: cast.roughnessMap,
    envMapIntensity: 1.0,
  });

  const flangeSteel = new THREE.MeshStandardMaterial({
    color: '#b6bcc5',
    metalness: 0.86,
    roughness: 0.34,
    normalMap: brushed.normalMap,
    normalScale: new THREE.Vector2(0.12, 0.12),
    envMapIntensity: 1.25,
  });

  const gasketDark = new THREE.MeshStandardMaterial({
    color: '#1b1f24',
    metalness: 0.1,
    roughness: 0.85,
  });

  const boltSteel = new THREE.MeshStandardMaterial({
    color: '#525861',
    metalness: 0.9,
    roughness: 0.25,
    envMapIntensity: 1.3,
  });

  const copperTube = new THREE.MeshStandardMaterial({
    color: '#b87449',
    metalness: 0.88,
    roughness: 0.26,
    normalMap: brushed.normalMap,
    normalScale: new THREE.Vector2(0.12, 0.12),
    envMapIntensity: 1.4,
  });

  const brass = new THREE.MeshStandardMaterial({
    color: '#c9a23b',
    metalness: 0.86,
    roughness: 0.28,
    envMapIntensity: 1.3,
  });

  // Alpha-blended borosilicate glass (fast MeshStandardMaterial avoids clearcoat shader compile stall)
  const glassShell = new THREE.MeshStandardMaterial({
    color: dark ? '#b8dcf8' : '#d6ebff',
    transparent: true,
    opacity: dark ? 0.17 : 0.21,
    roughness: 0.06,
    metalness: 0.12,
    envMapIntensity: 1.35,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const sightGlass = new THREE.MeshStandardMaterial({
    color: '#dff0ff',
    transparent: true,
    opacity: 0.30,
    roughness: 0.06,
    metalness: 0.12,
    envMapIntensity: 1.5,
    depthWrite: false,
  });

  const insulatedJacket = new THREE.MeshStandardMaterial({
    color: '#cbd1d9',
    metalness: 0.62,
    roughness: 0.42,
    normalMap: brushed.normalMap,
    normalScale: new THREE.Vector2(0.1, 0.1),
  });

  const valveRed = new THREE.MeshStandardMaterial({
    color: '#b92d22',
    metalness: 0.22,
    roughness: 0.42,
    envMapIntensity: 1.0,
  });

  // Service colours are enamel paint on steel, as in a real plant: muted, satin, never neon.
  const cwBlue = new THREE.MeshStandardMaterial({
    color: '#35617f',
    metalness: 0.25,
    roughness: 0.5,
  });

  const steamAmber = new THREE.MeshStandardMaterial({
    color: '#9c6136',
    metalness: 0.25,
    roughness: 0.5,
  });

  const feedGreen = new THREE.MeshStandardMaterial({
    color: '#4b7560',
    metalness: 0.25,
    roughness: 0.5,
  });

  const productEmerald = new THREE.MeshStandardMaterial({
    color: '#3f7a60',
    metalness: 0.25,
    roughness: 0.5,
  });

  const safetyYellow = new THREE.MeshStandardMaterial({
    color: '#e59c14',
    metalness: 0.25,
    roughness: 0.46,
  });

  const gratingMat = new THREE.MeshStandardMaterial({
    map: grating.map,
    alphaMap: grating.alphaMap,
    alphaTest: 0.45,
    metalness: 0.72,
    roughness: 0.42,
    side: THREE.DoubleSide,
  });

  const sieveMat = new THREE.MeshStandardMaterial({
    map: sieve.map,
    normalMap: sieve.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    metalness: 0.78,
    roughness: 0.36,
    side: THREE.DoubleSide,
  });

  const castIron = new THREE.MeshStandardMaterial({
    color: '#30343b',
    metalness: 0.55,
    roughness: 0.66,
    normalMap: cast.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: cast.roughnessMap,
  });

  const chromeBezel = new THREE.MeshStandardMaterial({
    color: '#e2e6ec',
    metalness: 0.94,
    roughness: 0.14,
    envMapIntensity: 1.6,
  });

  const xrayPipeGlass = new THREE.MeshStandardMaterial({
    color: dark ? '#93c5fd' : '#64748b',
    transparent: true,
    opacity: dark ? 0.24 : 0.28,
    roughness: 0.08,
    metalness: 0.1,
    envMapIntensity: 1.25,
    depthWrite: false,
  });

  // Pre-allocated map-free transparent ghost materials (zero runtime shader recompiles)
  // Ghosts are barely seen but cover most of the screen, layer on layer. Plain lighting keeps 60 frames
  // a second where full metal lighting drops to 54.
  // Typed as the metal they stand in for, so a ghost set fits wherever a material set does.
  const ghost = (look: THREE.MeshLambertMaterialParameters) =>
    new THREE.MeshLambertMaterial(look) as unknown as THREE.MeshStandardMaterial;
  const ghostCladding = ghost({
    color: dark ? '#475569' : '#64748b',
    transparent: true,
    opacity: dark ? 0.14 : 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const ghostSteel = ghost({
    color: dark ? '#64748b' : '#94a3b8',
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });

  const ghostAccent = ghost({
    color: dark ? '#94a3b8' : '#64748b',
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });

  for (const m of [ghostCladding, ghostSteel, ghostAccent]) m.userData.flatGhost = true;

  const mats: THREE.Material[] = [
    vesselCladding,
    stainlessShell,
    stainlessCutInner,
    stainlessMachinedRim,
    carbonSteelDark,
    flangeSteel,
    gasketDark,
    boltSteel,
    copperTube,
    brass,
    glassShell,
    sightGlass,
    insulatedJacket,
    valveRed,
    cwBlue,
    steamAmber,
    feedGreen,
    productEmerald,
    safetyYellow,
    gratingMat,
    sieveMat,
    castIron,
    chromeBezel,
    xrayPipeGlass,
    ghostCladding,
    ghostSteel,
    ghostAccent,
  ];

  return {
    vesselCladding,
    stainlessShell,
    stainlessCutInner,
    stainlessMachinedRim,
    carbonSteelDark,
    flangeSteel,
    gasketDark,
    boltSteel,
    copperTube,
    brass,
    glassShell,
    sightGlass,
    insulatedJacket,
    valveRed,
    cwBlue,
    steamAmber,
    feedGreen,
    productEmerald,
    safetyYellow,
    gratingMat,
    sieveMat,
    castIron,
    chromeBezel,
    xrayPipeGlass,
    ghostCladding,
    ghostSteel,
    ghostAccent,
    flowStreakTex,
    dispose: () => {
      mats.forEach((m) => m.dispose());
    },
  };
}

export function createGhostMaterialSet(mats: IndustrialMaterialSet): IndustrialMaterialSet {
  return {
    vesselCladding: mats.ghostCladding,
    stainlessShell: mats.ghostSteel,
    stainlessCutInner: mats.ghostCladding,
    stainlessMachinedRim: mats.ghostSteel,
    carbonSteelDark: mats.ghostSteel,
    flangeSteel: mats.ghostSteel,
    gasketDark: mats.ghostSteel,
    boltSteel: mats.ghostSteel,
    copperTube: mats.ghostSteel,
    brass: mats.ghostSteel,
    glassShell: mats.ghostAccent,
    sightGlass: mats.ghostAccent,
    insulatedJacket: mats.ghostCladding,
    valveRed: mats.ghostAccent,
    cwBlue: mats.ghostAccent,
    steamAmber: mats.ghostAccent,
    feedGreen: mats.ghostAccent,
    productEmerald: mats.ghostAccent,
    safetyYellow: mats.ghostAccent,
    gratingMat: mats.ghostSteel,
    sieveMat: mats.ghostSteel,
    castIron: mats.ghostSteel,
    chromeBezel: mats.ghostSteel,
    xrayPipeGlass: mats.ghostAccent,
    ghostCladding: mats.ghostCladding,
    ghostSteel: mats.ghostSteel,
    ghostAccent: mats.ghostAccent,
    flowStreakTex: mats.flowStreakTex,
    dispose: () => {},
  };
}
