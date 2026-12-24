/**
 * Where everything on K-101 sits (metres, Y up). The shaft runs along X: motor, gearbox, then the
 * compressor, which the cutaway opens towards +Z. Gas comes in overhead from the left, drops into the
 * near end of the casing, leaves at the far end, and is cooled on the right. The recycle runs back over
 * the top. The 3D model, the camera targets and the gas path all read these numbers.
 */
import type { V3 } from '@/lib/three/pipingKit';

export const AXIS_Y = 1.3;
/** Casing barrel. */
export const CASING = { x0: 0.3, x1: 1.8, r: 0.6, wall: 0.07 } as const;
export const WHEELS: readonly number[] = [0.66, 0.98, 1.3];
export const WHEEL_R = 0.2;
export const EYE_R = 0.105;
export const DIFFUSER_R = 0.38;
export const VOLUTE = { x: 1.5, r: 0.36, tube0: 0.05, tube1: 0.115 } as const;
export const SHAFT = { x0: -0.12, x1: 2.22, r: 0.055 } as const;
export const SEAL_X: readonly [number, number] = [0.34, 1.76];
export const BEARING_X: readonly [number, number] = [0.08, 2.04];
export const GEARBOX = { x0: -1.0, x1: -0.28 } as const;
export const MOTOR = { x0: -2.75, x1: -1.2, r: 0.5 } as const;

const TOP_Y = 2.75;
const RECYCLE_Y = 3.35;
const BACK_Z = -0.75;
export const SUCTION_X = 0.45;
export const DISCHARGE_X = VOLUTE.x;
export const COOLER = { x: 2.95, z: BACK_Z, r: 0.33, y0: 0.45, y1: 2.35 } as const;
const OUT_Y = 0.85;
const TEE_X = 3.55;

export const SUCTION_R = 0.14;
export const DISCHARGE_R = 0.11;
export const RECYCLE_R = 0.0715;

export const SUCTION_LINE: ReadonlyArray<V3> = [[-3.05, TOP_Y, BACK_Z], [SUCTION_X, TOP_Y, BACK_Z], [SUCTION_X, TOP_Y, 0], [SUCTION_X, AXIS_Y + CASING.r, 0]];
export const HOT_LINE: ReadonlyArray<V3> = [[DISCHARGE_X, AXIS_Y + CASING.r, 0], [DISCHARGE_X, TOP_Y, 0], [DISCHARGE_X, TOP_Y, BACK_Z], [COOLER.x, TOP_Y, BACK_Z], [COOLER.x, COOLER.y1, BACK_Z]];
export const OUT_LINE: ReadonlyArray<V3> = [[COOLER.x + COOLER.r, OUT_Y, BACK_Z], [5.35, OUT_Y, BACK_Z]];
export const RECYCLE_LINE: ReadonlyArray<V3> = [[TEE_X, OUT_Y, BACK_Z], [TEE_X, RECYCLE_Y, BACK_Z], [-2.7, RECYCLE_Y, BACK_Z], [-2.7, TOP_Y, BACK_Z]];

export const STRAINER: V3 = [-1.85, TOP_Y, BACK_Z];
export const FLOW_METER: V3 = [-1.0, TOP_Y, BACK_Z];
export const ANALYSER: V3 = [-0.35, 2.28, BACK_Z];
export const GAUGE: V3 = [DISCHARGE_X, 2.36, 0.24];
export const CHECK_VALVE: V3 = [3.95, OUT_Y, BACK_Z];
export const DISCHARGE_VALVE: V3 = [4.7, OUT_Y, BACK_Z];
export const RECYCLE_VALVE: V3 = [0.95, RECYCLE_Y, BACK_Z];

/** Travel at full teardown: casing back, then the still parts up, then the rotor forward and its ends off. */
export const TEARDOWN = { casingZ: -1.5, stillY: 1.25, rotorZ: 0.85, endX: 0.42, wheelX: 0.16 } as const;

/** Through the wheels, as [x, radius]: into each eye, out to the rim, round the diffuser and back. */
export const GAS_INSIDE: ReadonlyArray<readonly [number, number]> = [
  [SUCTION_X, 0.5],
  [SUCTION_X + 0.02, 0.2],
  ...WHEELS.flatMap((x, i): Array<readonly [number, number]> => [
    [x - 0.09, EYE_R - 0.02],
    [x + 0.02, WHEEL_R],
    [x + 0.03, DIFFUSER_R],
    ...(i < WHEELS.length - 1 ? ([[x + 0.12, DIFFUSER_R], [x + 0.16, 0.2]] as const) : ([[VOLUTE.x, VOLUTE.r + 0.05]] as const)),
  ]),
  [DISCHARGE_X, 0.55],
];
