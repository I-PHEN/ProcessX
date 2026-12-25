/** Lines the Flow view draws arrows along, and how fast real flow is shown. No React: validators use it too. */
import type { V3 } from './pipingKit';

export interface FlowLine {
  id: string;
  points: ReadonlyArray<V3>;
  /** Outside radius of the pipe itself, and of the pipe with its insulation. */
  radius: number;
  outerRadius: number;
}

/** What one line shows this frame. A negative speed runs backwards, as gas does in a surging compressor. */
export interface ArrowNow {
  speed: number;
  color: string;
}

export const flowLine = (id: string, points: ReadonlyArray<V3>, radius: number, insulation = 0): FlowLine => ({ id, points, radius, outerRadius: radius + insulation });

/** Half real speed for liquids, so the eye can follow it; vapour is capped (it really does tens of metres a second). */
const SHOWN = 0.5;
const MAX_SHOWN_MS = 1.6;
const MIN_SHOWN_MS = 0.1;

/** How fast the arrows in a pipe move (m/s in the scene) for this much flow; 0 when nothing flows. */
export function shownSpeed(m3s: number, radius: number): number {
  if (!(m3s > 1e-7)) return 0;
  const inside = radius * 0.88;
  return Math.max(MIN_SHOWN_MS, Math.min(MAX_SHOWN_MS, (SHOWN * m3s) / (Math.PI * inside * inside)));
}

export const FLOW_COLORS = {
  vapour: '#fbbf24',
  liquid: '#38bdf8',
  waterIn: '#22d3ee',
  waterOut: '#0e9bb5',
  warm: '#f59e0b',
  hot: '#ef4444',
} as const;

/** Cold, warm or hot liquid, as the plant's streams are coloured. */
export function heatColor(tempC: number): string {
  if (tempC < 45) return FLOW_COLORS.liquid;
  return tempC < 64 ? FLOW_COLORS.warm : FLOW_COLORS.hot;
}
