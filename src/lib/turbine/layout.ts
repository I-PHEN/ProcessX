/** Where everything on the turbine stands (metres, Y up). The shaft lies along X, steam enters on the left, the cutaway faces +Z. */
import type { V3 } from '@/lib/three/pipingKit';

export const AXIS_Y = 1.62;
export const HOOD = { x0: 1.24, x1: 2.4, r: 1.28 } as const;
/** Each ring of moving blades: root and tip radius. The last one is the real 1.06 m. */
export const ROWS = Array.from({ length: 9 }, (_, i) => {
  const u = i / 8;
  return { x: -1.12 + 2.28 * u ** 0.94, hub: 0.24 + 0.17 * u, tip: 0.36 + 0.7 * u ** 1.55, blades: 30 + 3 * i } as const;
});
export const CASING_IN = [[-1.5, 0.36], [-1.15, 0.42], [-0.6, 0.5], [0.1, 0.72], [0.75, 1.0], [1.24, 1.13]] as const;
export const CASING_OUT = [[-1.62, 0.52], [-1.15, 0.58], [-0.6, 0.66], [0.1, 0.86], [0.75, 1.12], [1.24, 1.25]] as const;
export const CHEST: V3 = [-1.4, AXIS_Y + 0.74, 0];
export const STOP_VALVE: V3 = [-2.75, AXIS_Y + 1.55, 0];
export const STEAM_LINE: ReadonlyArray<V3> = [[-4.0, AXIS_Y + 1.55, 0], [-1.4, AXIS_Y + 1.55, 0], [-1.4, AXIS_Y + 0.98, 0]];
export const STEAM_R = 0.12;
export const BEARINGS_X = [-2.12, 2.6] as const;
export const COUPLING_X = 2.98;
export const GENERATOR_X = 3.3;
export const OIL_PUMP: V3 = [-3.15, 0.45, 0.75];
export const OIL_LINE: ReadonlyArray<V3> = [[-3.15, 0.75, 0.75], [-3.15, 1.05, 0.75], [-2.12, 1.05, 0.75], [-2.12, 1.05, 0.38]];
export const SPEED_GAUGE: V3 = [-2.62, AXIS_Y + 0.42, 0.12];
export const INLET_GAUGE: V3 = [-0.86, AXIS_Y + 1.02, 0.18];
export const VACUUM_GAUGE: V3 = [2.12, AXIS_Y + 1.55, 0.16];
/** Teardown: the casing goes up and back, then the still blades up, then the shaft forward. */
export const APART = { casing: [0, 0.95, -1.5], still: [0, 1.15, -0.35], rotor: [0, 0, 1.35] } as const satisfies Record<string, V3>;
