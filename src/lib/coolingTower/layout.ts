/** Where everything on the cooling tower stands (Y up). Drawn at a tenth of real size: 55 m of tower is 5.5 here. */
import type { V3 } from '@/lib/three/pipingKit';

export const TOWER = { h: 5.6, r0: 2.05, throat: 1.24, legs: 0.72 } as const;
/** Radius of the shell at a height. */
export function shellRadius(y: number): number {
  const yt = 0.76 * TOWER.h;
  const b = (yt - TOWER.legs) / Math.sqrt((TOWER.r0 / TOWER.throat) ** 2 - 1);
  return TOWER.throat * Math.sqrt(1 + ((y - yt) / b) ** 2);
}
/** The open part of the shell, facing the camera: angle about Y from +Z, and its top. */
export const OPEN = { from: -0.95, to: 0.85, top: 2.45 } as const;
export const PACKING = { y0: 0.98, y1: 1.5, r: 1.72 } as const;
export const SPRAY_Y = 1.78;
export const CATCHER_Y = 2.02;
export const POOL_Y = 0.16;
export const POOL_R = 2.2;
export const WARM_LINE: ReadonlyArray<V3> = [[-3.9, 0.35, 1.5], [-2.75, 0.35, 1.5], [-2.75, SPRAY_Y, 1.5], [-2.75, SPRAY_Y, 0.2], [-1.72, SPRAY_Y, 0.2]];
export const COLD_LINE: ReadonlyArray<V3> = [[1.95, 0.35, 0.95], [2.75, 0.35, 0.95], [2.75, 0.35, 1.7], [3.9, 0.35, 1.7]];
export const BIG_R = 0.13;
export const DRAIN_LINE: ReadonlyArray<V3> = [[0.55, 0.2, 2.15], [0.55, 0.2, 2.75], [1.9, 0.2, 2.75]];
export const DRAIN_VALVE: V3 = [1.15, 0.2, 2.75];
export const TOPUP_LINE: ReadonlyArray<V3> = [[-2.1, 0.62, 2.75], [-0.9, 0.62, 2.75], [-0.9, 0.62, 2.02]];
export const TOPUP_VALVE: V3 = [-1.55, 0.62, 2.75];
export const SMALL_R = 0.045;
export const HOT_GAUGE: V3 = [-2.75, SPRAY_Y + 0.36, 1.5];
export const COLD_GAUGE: V3 = [2.75, 0.78, 1.7];
export const STATION: V3 = [3.35, 0, 0.2];
/** Air: in at the feet, up through the packing, out at the top. */
export const AIR_LINES: ReadonlyArray<ReadonlyArray<V3>> = [
  [[3.4, 0.45, 2.0], [1.5, 0.45, 0.9], [0.65, 0.75, 0.35], [0.5, 2.6, 0.2], [0.4, 5.3, 0.1]],
  [[-3.3, 0.45, 2.4], [-1.4, 0.45, 1.0], [-0.6, 0.75, 0.4], [-0.45, 2.6, 0.2], [-0.35, 5.3, 0.1]],
  [[0.2, 0.45, 3.9], [0.1, 0.45, 1.8], [0.05, 0.8, 0.8], [0, 2.6, 0.35], [0, 5.3, 0.15]],
];
/** Teardown: the shell lifts straight up, then the drop catcher and sprays, then the packing comes forward. */
export const APART = { shell: [0, 1.9, -0.4], sprays: [0, 0.75, 0], packing: [0, 0.2, 1.9] } as const satisfies Record<string, V3>;
