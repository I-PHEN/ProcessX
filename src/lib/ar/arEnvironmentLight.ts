/**
 * Pure photometric environment lighting estimator for T-101 Tabletop AR.
 * Samples a small RGBA video frame buffer (e.g. 128x96) at stride 2 (~0.04 ms)
 * to match exposure, ambient sky tint, desk bounce color, key-light direction, and shadow density.
 * Strictly free of DOM / React / R3F imports.
 */

export interface ArEnvironmentLighting {
  ambientLuminance: number;
  exposure: number;
  keyIntensity: number;
  hemiIntensity: number;
  skyColorHex: string;
  groundBounceHex: string;
  keyLightDir: [number, number, number];
  shadowOpacity: number;
}

export const DEFAULT_AR_LIGHTING: ArEnvironmentLighting = {
  ambientLuminance: 0.58,
  exposure: 0.94,
  keyIntensity: 1.25,
  hemiIntensity: 0.85,
  skyColorHex: '#f1f5f9',
  groundBounceHex: '#64748b',
  keyLightDir: [0.38, 0.84, 0.39],
  shadowOpacity: 0.36,
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  if (!Number.isFinite(n)) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(hexA);
  const [br, bg, bb] = hexToRgb(hexB);
  return rgbToHex(lerp(ar, br, t), lerp(ag, bg, t), lerp(ab, bb, t));
}

export function estimateArEnvironmentLight(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  prev?: ArEnvironmentLighting,
): ArEnvironmentLighting {
  if (width < 4 || height < 4 || rgba.length < width * height * 4) {
    return prev ?? DEFAULT_AR_LIGHTING;
  }

  let totalLum = 0;
  let totalCount = 0;

  // Upper region -> ambient sky tint & key-light direction centroid
  let skyR = 0;
  let skyG = 0;
  let skyB = 0;
  let skyWeight = 0;
  let dirWeightedX = 0;
  let dirWeightedZ = 0;
  let dirLumSum = 0;

  // Lower-center desk region -> ground bounce color
  let gndR = 0;
  let gndG = 0;
  let gndB = 0;
  let gndCount = 0;

  const ySkyMax = Math.floor(height * 0.48);
  const yGndMin = Math.floor(height * 0.52);
  const yGndMax = Math.floor(height * 0.9);
  const xGndMin = Math.floor(width * 0.25);
  const xGndMax = Math.floor(width * 0.75);

  // Track contrast variance for shadow sharpness
  let lumSqSum = 0;

  const stride = 2;
  for (let y = 0; y < height; y += stride) {
    const ny = y / Math.max(1, height - 1);
    const inSky = y <= ySkyMax;
    const inGndY = y >= yGndMin && y <= yGndMax;

    for (let x = 0; x < width; x += stride) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

      totalLum += lum;
      lumSqSum += lum * lum;
      totalCount += 1;

      if (inSky) {
        // Weight brighter sky/lamp pixels slightly higher for natural ambient tint
        const w = 0.25 + lum * lum;
        skyR += r * w;
        skyG += g * w;
        skyB += b * w;
        skyWeight += w;

        const nx = (x / Math.max(1, width - 1)) * 2 - 1; // -1 left, +1 right
        const lw = Math.pow(lum, 2.2);
        dirWeightedX += nx * lw;
        dirWeightedZ += (0.5 - ny) * lw;
        dirLumSum += lw;
      }

      if (inGndY && x >= xGndMin && x <= xGndMax) {
        gndR += r;
        gndG += g;
        gndB += b;
        gndCount += 1;
      }
    }
  }

  if (totalCount === 0) return prev ?? DEFAULT_AR_LIGHTING;

  const meanLum = clamp01(totalLum / totalCount);
  const ambientLuminance = Math.max(0.08, Math.min(1, meanLum));
  const variance = Math.max(0, lumSqSum / totalCount - meanLum * meanLum);
  const stdDev = Math.sqrt(variance);

  // Mix sampled sky tint 55% with clean neutral studio white so colors stay plausible
  const rawSkyR = skyWeight > 0 ? skyR / skyWeight : 235;
  const rawSkyG = skyWeight > 0 ? skyG / skyWeight : 240;
  const rawSkyB = skyWeight > 0 ? skyB / skyWeight : 248;
  const skyColorHex = rgbToHex(
    lerp(241, rawSkyR, 0.55),
    lerp(245, rawSkyG, 0.55),
    lerp(249, rawSkyB, 0.55),
  );

  // Desk bounce albedo (slightly muted so steel reflections remain natural)
  const rawGndR = gndCount > 0 ? gndR / gndCount : 100;
  const rawGndG = gndCount > 0 ? gndG / gndCount : 116;
  const rawGndB = gndCount > 0 ? gndB / gndCount : 139;
  const groundBounceHex = rgbToHex(
    lerp(96, rawGndR, 0.72),
    lerp(104, rawGndG, 0.72),
    lerp(116, rawGndB, 0.72),
  );

  // Key-light direction pointing from bright upper region toward desk origin (ly >= 0.55)
  let lx = dirLumSum > 1e-4 ? (dirWeightedX / dirLumSum) * 1.15 : 0.35;
  let lz = dirLumSum > 1e-4 ? (dirWeightedZ / dirLumSum) * 0.75 + 0.32 : 0.39;
  lx = Math.max(-0.82, Math.min(0.82, lx));
  lz = Math.max(-0.55, Math.min(0.75, lz));
  let ly = Math.max(0.55, Math.sqrt(Math.max(0.3, 1 - lx * lx - lz * lz)));
  const norm = Math.hypot(lx, ly, lz);
  lx /= norm;
  ly /= norm;
  lz /= norm;

  const lumNorm = clamp01((ambientLuminance - 0.08) / 0.82);
  const exposure = Math.max(0.7, Math.min(1.1, lerp(0.74, 1.08, lumNorm)));
  const keyIntensity = Math.max(0.65, Math.min(1.65, lerp(0.68, 1.62, lumNorm)));
  const hemiIntensity = Math.max(0.45, Math.min(1.1, lerp(0.48, 1.06, lumNorm)));
  const shadowOpacity = Math.max(
    0.22,
    Math.min(0.48, 0.22 + lumNorm * 0.16 + clamp01(stdDev * 1.4) * 0.1),
  );

  const raw: ArEnvironmentLighting = {
    ambientLuminance,
    exposure,
    keyIntensity,
    hemiIntensity,
    skyColorHex,
    groundBounceHex,
    keyLightDir: [lx, ly, lz],
    shadowOpacity,
  };

  if (!prev) return raw;

  const alpha = 0.22;
  const dx = lerp(prev.keyLightDir[0], raw.keyLightDir[0], alpha);
  const dy = lerp(prev.keyLightDir[1], raw.keyLightDir[1], alpha);
  const dz = lerp(prev.keyLightDir[2], raw.keyLightDir[2], alpha);
  const dNorm = Math.hypot(dx, dy, dz) || 1;

  return {
    ambientLuminance: lerp(prev.ambientLuminance, raw.ambientLuminance, alpha),
    exposure: lerp(prev.exposure, raw.exposure, alpha),
    keyIntensity: lerp(prev.keyIntensity, raw.keyIntensity, alpha),
    hemiIntensity: lerp(prev.hemiIntensity, raw.hemiIntensity, alpha),
    skyColorHex: lerpHex(prev.skyColorHex, raw.skyColorHex, alpha),
    groundBounceHex: lerpHex(prev.groundBounceHex, raw.groundBounceHex, alpha),
    keyLightDir: [dx / dNorm, dy / dNorm, dz / dNorm],
    shadowOpacity: lerp(prev.shadowOpacity, raw.shadowOpacity, alpha),
  };
}
