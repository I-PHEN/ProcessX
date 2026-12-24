/**
 * Where everything on D-101 sits (metres, Y up). The vessel axis runs along X, grade is y = 0 and the
 * cutaway faces +Z. Shared by the 3D model, the spatial targets, the probe and the cameras.
 */
import { lineDistanceAt, type V3 } from '@/lib/three/pipingKit';
import { D101 } from './solver';

export const SHELL_R = D101.idM / 2;
export const SHELL_RO = SHELL_R + 0.012;
export const FLOOR_Y = D101.bottomY;
export const AXIS_Y = FLOOR_Y + SHELL_R;
export const TOP_Y = FLOOR_Y + D101.idM;
export const X_LEFT = -D101.ttM / 2;
export const X_RIGHT = D101.ttM / 2;
export const WEIR_X = X_LEFT + D101.settlingLengthM;
export const HEAD_D = SHELL_R / 2;

export const INLET_X = X_LEFT + 0.35;
export const PACK_X: readonly [number, number] = [-0.45, -0.45 + D101.packLengthM];
export const PACK_Y: readonly [number, number] = [FLOOR_Y + 0.3, FLOOR_Y + D101.weirM - 0.04];
export const GLYCEROL_X = 0.85;
export const BOX_X = (WEIR_X + X_RIGHT) / 2;
/** Liquid standing in the biodiesel box behind the weir. */
export const BOX_LEVEL_M = 0.62;
export const SADDLE_X: readonly [number, number] = [-1.15, 1.15];

/** LT-101 and its three-colour gauge stand off the left head. */
export const BRIDLE: V3 = [X_LEFT - HEAD_D - 0.2, 0, 0.3];
export const TI_X = -0.95;
export const VENT_X = BOX_X;
export const MANWAY_X = 0.05;

/** Teardown travel: the top shell lifts, then the diverter, the plate pack and the weir come up out of it. */
export const DECANTER_TEARDOWN = { topLift: 1.75, diverterLift: 0.85, packLift: 1.0, weirLift: 0.85 } as const;

export const FEED_R = 0.0445;
export const FEED_POINTS: ReadonlyArray<V3> = [
  [-2.95, 0.04, -0.55],
  [-2.95, TOP_Y + 0.42, -0.55],
  [INLET_X, TOP_Y + 0.42, -0.55],
  [INLET_X, TOP_Y + 0.42, 0],
  [INLET_X, TOP_Y + 0.14, 0],
];

export const GLYCEROL_R = 0.0302;
const GLYCEROL_Y = 0.55;
const GLYCEROL_Z = 0.8;
export const GLYCEROL_POINTS: ReadonlyArray<V3> = [
  [GLYCEROL_X, FLOOR_Y - 0.1, 0],
  [GLYCEROL_X, GLYCEROL_Y, 0],
  [GLYCEROL_X, GLYCEROL_Y, GLYCEROL_Z],
  [2.85, GLYCEROL_Y, GLYCEROL_Z],
  [2.85, 0.04, GLYCEROL_Z],
];
export const LV101_POS: V3 = [1.95, GLYCEROL_Y, GLYCEROL_Z];
export const LV101_AT = lineDistanceAt(GLYCEROL_POINTS, GLYCEROL_R, LV101_POS);
export const LV101_BLOCK_AT = lineDistanceAt(GLYCEROL_POINTS, GLYCEROL_R, [1.5, GLYCEROL_Y, GLYCEROL_Z]);

export const BIODIESEL_R = 0.0445;
const BIODIESEL_Y = 0.78;
export const BIODIESEL_POINTS: ReadonlyArray<V3> = [
  [BOX_X, FLOOR_Y - 0.1, 0],
  [BOX_X, BIODIESEL_Y, 0],
  [2.85, BIODIESEL_Y, 0],
  [2.85, 0.04, 0],
];

/** Half-width of the vessel at height `h` above its floor. */
export function halfChord(h: number): number {
  const y = Math.max(0, Math.min(D101.idM, h));
  return Math.sqrt(Math.max(0, y * (D101.idM - y)));
}
