/**
 * Shared physics colormap utilities for 2D textbook PFD trays & 3D column internals.
 *
 * Ensures 1-to-1 color correspondence between the 2D SVG flowsheet column
 * stages, its on-sheet gradient legend, and the 3D procedural column trays
 * and liquid holdup pools.
 */

export type ColumnColorMode = 'blueprint' | 'composition' | 'temperature';

export interface LegendStop {
  offset: number;
  color: string;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function sampleStops(stops: ReadonlyArray<{ t: number; hex: string }>, uRaw: number): string {
  const u = clamp01(uRaw);
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    if (u <= b.t || i === stops.length - 1) {
      const span = Math.max(1e-9, b.t - a.t);
      const f = clamp01((u - a.t) / span);
      const [r1, g1, b1] = hexToRgb(a.hex);
      const [r2, g2, b2] = hexToRgb(b.hex);
      return rgbToHex(lerp(r1, r2, f), lerp(g1, g2, f), lerp(b1, b2, f));
    }
  }
  return stops[stops.length - 1].hex;
}

const COMP_STOPS = [
  { t: 0.0, hex: '#2D6CDF' }, // heavy key / toluene-rich (bottoms)
  { t: 0.36, hex: '#22A8B5' }, // mid-stripping transition
  { t: 0.68, hex: '#2EA866' }, // rectifying enrichment
  { t: 1.0, hex: '#E8A628' }, // pure light key / benzene-rich (overhead)
] as const;

const TEMP_STOPS = [
  { t: 0.0, hex: '#2E6BE6' }, // coolest tray (top)
  { t: 0.35, hex: '#3CB4A0' }, // upper-mid column
  { t: 0.7, hex: '#E69B24' }, // lower-mid column
  { t: 1.0, hex: '#DC3B2E' }, // hottest stage (reboiler)
] as const;

/**
 * Color for light-key liquid mole fraction x in [0, 1].
 * #2D6CDF (heavy/toluene) → #22A8B5 → #2EA866 → #E8A628 (light/benzene).
 */
export function colorComposition(x: number): string {
  return sampleStops(COMP_STOPS, x);
}

/**
 * Color for stage temperature in °C normalized across [tMinC, tMaxC].
 * #2E6BE6 (cool top) → #3CB4A0 → #E69B24 → #DC3B2E (hot reboiler).
 */
export function colorTemperature(tempC: number, tMinC: number, tMaxC: number): string {
  const span = Math.max(1e-4, tMaxC - tMinC);
  return sampleStops(TEMP_STOPS, (tempC - tMinC) / span);
}

/** Gradient stops for SVG <linearGradient> or CSS linear-gradient legends. */
export function legendStopsFor(mode: Exclude<ColumnColorMode, 'blueprint'>): LegendStop[] {
  const src = mode === 'composition' ? COMP_STOPS : TEMP_STOPS;
  return src.map((s) => ({ offset: s.t, color: s.hex }));
}

/** Numeric RGB tuple (0..1) for direct Three.js Color.setRGB without allocations. */
export function colorToLinearFloats(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  const srgbToLinear = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
}
