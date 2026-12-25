/** Where everything on the generator stands (metres, Y up). The shaft lies along X, the turbine is on the left, the cutaway faces +Z. */
import type { V3 } from '@/lib/three/pipingKit';

export const AXIS_Y = 1.62;
export const FRAME = { x0: -1.75, x1: 1.75, r: 1.18 } as const;
export const IRON = { x0: -1.12, x1: 1.12, bore: 0.6, r: 1.0 } as const;
export const MAGNET = { half: 1.08, r: 0.5 } as const;
export const FAN_X = 1.42;
export const BEARINGS_X = [-2.25, 2.25] as const;
export const COUPLING_X = -2.75;
export const EXCITER: V3 = [3.0, AXIS_Y, 0];
export const COOLER: V3 = [0, 0.42, 0.72];
export const SWITCH: V3 = [3.35, 1.15, -1.25];
export const LEAN_GAUGE: V3 = [-1.05, AXIS_Y + 1.62, 0.16];
export const THERMOMETER: V3 = [0.95, AXIS_Y + 1.55, 0.16];
export const WATER_IN: ReadonlyArray<V3> = [[-2.9, 0.42, 1.35], [-1.2, 0.42, 1.35], [-1.2, 0.42, 0.95]];
export const WATER_OUT: ReadonlyArray<V3> = [[1.2, 0.42, 0.95], [1.2, 0.42, 1.35], [2.9, 0.42, 1.35]];
export const WATER_R = 0.075;
/** Three bars from the coils to the switch. */
export const BARS: ReadonlyArray<ReadonlyArray<V3>> = [-0.28, 0, 0.28].map((d) => [[1.35 + d * 0.7, AXIS_Y + 0.95, -0.35], [1.35 + d * 0.7, 3.25, -0.7], [3.35 + d, 3.25, -1.25], [3.35 + d, 2.2, -1.25]]);
/** Teardown: the shell goes up and back, then the iron and coils up, then the magnet forward. */
export const APART = { frame: [0, 0.9, -1.6], iron: [0, 1.25, -0.4], magnet: [0, -0.1, 1.5] } as const satisfies Record<string, V3>;
