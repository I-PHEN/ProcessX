/** T-101's pipes as the model draws them, in the column's coordinates (its axis at x = 0), and the way through its trays. */
import type { V3 } from '@/lib/three/pipingKit';
import { flowLine, type FlowLine } from '@/lib/three/flowLines';
import { TRAY_TOP_Y } from './presets';

export const FEED_R = 0.032;
export const OVERHEAD: V3[] = [[0, 5.46, 0], [0, 5.76, 0], [1.78, 5.76, 0], [1.78, 4.645, 0]];
export const DISTILLATE: V3[] = [[1.99, 3.24, 0.18], [2.48, 3.24, 0.18], [2.48, 0.38, 0.18], [2.74, 0.38, 0.18]];
export const BOTTOMS: V3[] = [[1.18, 0.22, 0], [1.18, 0.22, 0.52], [2.56, 0.22, 0.52], [2.56, 0.62, 0.52]];
export const feedPipe = (nozzleY: number): V3[] => [[-1.82, 0.34, 0.06], [-0.82, 0.34, 0.06], [-0.82, nozzleY, 0.06], [-0.48, nozzleY, 0.06]];
const CONDENSATE: V3[] = [[1.78, 4.275, -0.18], [1.78, 3.45, -0.18]];
const REFLUX: V3[] = [[1.78, 3.03, -0.08], [1.78, 2.98, -0.08], [1.1, 2.98, 0], [1.1, TRAY_TOP_Y, 0], [0.48, TRAY_TOP_Y, 0]];
const TO_REBOILER: V3[] = [[0.22, 0.62, 0.28], [0.22, 0.42, 0.28], [1.45, 0.42, 0.28], [1.45, 0.52, 0.16]];
const BOILUP: V3[] = [[1.46, 1.08, 0], [1.46, 1.32, 0], [0.48, 1.32, 0]];

export type ColumnStream = 'feed' | 'overhead' | 'condensate' | 'reflux' | 'distillate' | 'sump' | 'boilup' | 'bottoms';

export function columnPipes(feedY: number): Array<FlowLine & { id: ColumnStream }> {
  const l = (id: ColumnStream, points: V3[], r: number) => ({ ...flowLine(id, points, r), id });
  return [
    l('feed', feedPipe(feedY), FEED_R),
    l('overhead', OVERHEAD, 0.056),
    l('condensate', CONDENSATE, 0.036),
    l('reflux', REFLUX, 0.03),
    l('distillate', DISTILLATE, 0.026),
    l('sump', TO_REBOILER, 0.034),
    l('boilup', BOILUP, 0.056),
    l('bottoms', BOTTOMS, 0.028),
  ];
}

/** Molar volume of the benzene and toluene the column handles (m³/kmol), near its boiling point. */
const LIQUID_M3_KMOL = 0.1;
const GAS_R = 0.083145; // bar·m³/(kmol·K)

/** Every stream round the column in m³/s, from the solved molar flows (kmol/h). */
export function columnFlows(s: { V: number; L: number; Vbar: number; Lbar: number; topC: number; bottomC: number; topBar: number; bottomBar: number }): Record<ColumnStream, number> {
  const gas = (kmolH: number, tC: number, bar: number) => (kmolH * GAS_R * (tC + 273.15)) / bar / 3600;
  const liquid = (kmolH: number) => (Math.max(0, kmolH) * LIQUID_M3_KMOL) / 3600;
  const D = s.V - s.L;
  const B = s.Lbar - s.Vbar;
  return {
    feed: liquid(D + B),
    overhead: gas(s.V, s.topC, s.topBar),
    condensate: liquid(s.V),
    reflux: liquid(s.L),
    distillate: liquid(D),
    sump: liquid(s.Lbar),
    boilup: gas(s.Vbar, s.bottomC, s.bottomBar),
    bottoms: liquid(B),
  };
}

/** Liquid across one tray, down to the next and back the other way; vapour straight up through them all. */
export function columnInside(trays: number, spacing: number, liquidDepth: number): FlowLine[] {
  const zig: V3[] = [];
  for (let i = 0; i < trays; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const y = TRAY_TOP_Y - i * spacing + liquidDepth;
    zig.push([-side * 0.33, y, 0.2], [side * 0.33, y, 0.2]);
  }
  const bottom = TRAY_TOP_Y - (trays - 1) * spacing;
  zig.push([(trays % 2 ? 1 : -1) * 0.33, bottom - 0.2, 0.2]);
  return [flowLine('liquid', zig, 0.02), flowLine('vapour', [[0, bottom - 0.12, 0.02], [0, TRAY_TOP_Y + 0.42, 0.02]], 0.02)];
}
