/**
 * Where everything on V-102 sits (metres, Y up), in the drum's own frame: the drum axis is the
 * Y axis, grade is y = 0, the front (+Z) faces the camera. Shared by the 3D model, the spatial
 * targets, the probe, the camera presets and the plant piping.
 *
 * V-102 is a vertical drum, 1.2 m ID by 3.0 m tangent to tangent with 2:1 ellipsoidal heads,
 * standing on a 1.8 m skirt so that P-101 has static head on a liquid at its boiling point. The
 * feed enters through an 8" side nozzle onto a vane inlet device; vapour leaves from the top
 * head through a 150 mm knitted mesh pad; liquid leaves from the bottom head through a vortex
 * breaker and out of the skirt to P-101.
 */

import { lineDistanceAt, type PipeLineSpec, type V3 } from '@/lib/three/pipingKit';
import { SUCTION_Y } from '@/lib/pump/layout';
import { V102 } from './solver';

export const PAD_TOP_Y = 0.15;
export const PAD_R = 0.95;
export const SHELL_R = 0.6;
export const SHELL_T = 0.012;
export const SHELL_RO = SHELL_R + SHELL_T;
/** Bottom tangent line above grade. */
export const BTL_Y = V102.skirtM;
/** Top tangent line. */
export const TTL_Y = BTL_Y + V102.ttM;
export const HEAD_D = SHELL_R / 2;
export const HEAD_TOP_Y = TTL_Y + HEAD_D;
export const HEAD_BOTTOM_Y = BTL_Y - HEAD_D;

/** Height above BTL of a level reading (% of LT-105). */
export function levelToY(levelPct: number): number {
  return BTL_Y + V102.levelZeroM + (V102.levelSpanM * Math.max(0, Math.min(100, levelPct))) / 100;
}

/** Top head surface height at radius r from the axis. */
export function topHeadY(r: number): number {
  return TTL_Y + HEAD_D * Math.sqrt(Math.max(0, 1 - (r / SHELL_RO) ** 2));
}

// ---------------------------------------------------------------- nozzles and internals

export const INLET_Y = BTL_Y + V102.inletM;
/** Feed nozzle N1: 8" neck reducing to a 3" flange on the -X side. */
export const INLET_NECK_R = 0.1095;
export const S3_R = 0.0445;
export const INLET_FLANGE_X = -(SHELL_RO + 0.3);
export const MESH_BOTTOM_Y = BTL_Y + V102.meshM;
export const MESH_TOP_Y = MESH_BOTTOM_Y + V102.meshThickM;
/** Vapour nozzle N2 on the top head: 8". */
export const VAPOUR_R = 0.1095;
export const VAPOUR_FLANGE_Y = HEAD_TOP_Y + 0.24;
/** Liquid nozzle N3 at the bottom head: 3". */
export const LIQUID_R = 0.0445;
export const LIQUID_FLANGE_Y = HEAD_BOTTOM_Y - 0.14;

/** Level bridle LT-105 / LG-105 (compass yaw from +Z towards +X). */
/**
 * Instruments sit beside the cutaway window (±55° about +Z), never in it, so none of them is left
 * floating where the shell has been cut away.
 */
export const BRIDLE_YAW = 1.12;
export const BRIDLE_RADIUS = SHELL_RO + 0.26;
export const BRIDLE_LO_Y = BTL_Y + V102.levelZeroM;
export const BRIDLE_HI_Y = BTL_Y + V102.levelZeroM + V102.levelSpanM;
/** Manway on the back-left, out of the cutaway window and clear of the S-3 riser. */
export const MANWAY_YAW = -2.2;
export const MANWAY_Y = BTL_Y + 0.8;
export const TI_YAW = 1.45;
export const TI_Y = BTL_Y + 0.55;
export const PI_YAW = 1.45;
export const PI_Y = TTL_Y - 0.35;
export const LADDER_YAW = 2.45;
export const PLATFORM_Y = TTL_Y - 0.05;
export const PLATFORM_YAW: [number, number] = [1.95, 4.25];
export const PLATFORM_R: [number, number] = [SHELL_RO + 0.08, SHELL_RO + 0.92];
/** PSV-105 and PT-105 on the top head (x, z offsets from the axis). */
export const PSV_AT: [number, number] = [-0.3, 0.16];
export const PT_AT: [number, number] = [0.26, -0.28];

/** Teardown travel: top head lifts, then the mesh pad, then the vane inlet slides out of N1. */
export const FLASH_TEARDOWN = { headLiftY: 1.15, meshLiftY: 0.75, vaneSlideX: -0.75 } as const;

export function polar(yaw: number, r: number, y: number): [number, number, number] {
  return [r * Math.sin(yaw), y, r * Math.cos(yaw)];
}

// ---------------------------------------------------------------- vacuum package (drum frame)

/** E-106 vacuum condenser and VP-106 liquid-ring pump, beside the drum on +X. */
export const PKG_X = 1.8;
export const E106_R = 0.22;
export const E106_Y: [number, number] = [1.0, 2.0];
export const E106_INLET_Y = E106_Y[1] + 0.2;

/** S-6: vapour off the top head, over and down into E-106 through PV-105. */
export const S6_LOCAL_POINTS: ReadonlyArray<V3> = [
  [0, VAPOUR_FLANGE_Y, 0],
  [0, HEAD_TOP_Y + 0.75, 0],
  [PKG_X, HEAD_TOP_Y + 0.75, 0],
  [PKG_X, E106_INLET_Y, 0],
];
export const PV105_LOCAL_AT = lineDistanceAt(S6_LOCAL_POINTS, VAPOUR_R, [PKG_X, 3.3, 0]);

function shift(points: ReadonlyArray<V3>, o: V3): V3[] {
  return points.map(([x, y, z]) => [x + o[0], y + o[1], z + o[2]] as V3);
}

export function s6Spec(origin: V3 = [0, 0, 0]): PipeLineSpec {
  return {
    points: shift(S6_LOCAL_POINTS, origin),
    radius: VAPOUR_R,
    service: 'flammable',
    label: 'S-6  8"-VP-1006',
    labelSide: [0, 0, 1],
  };
}

// ---------------------------------------------------------------- lab lines (drum frame)

/** S-3 in the lab: from the battery limit, through the FV-300 station, up to N1. */
export const LAB_S3_POINTS: ReadonlyArray<V3> = [
  [-2.7, 0.04, 0],
  [-2.7, 0.45, 0],
  [-1.35, 0.45, 0],
  [-1.35, INLET_Y, 0],
  [INLET_FLANGE_X, INLET_Y, 0],
];
export const LAB_FV300_BLOCK_A = lineDistanceAt(LAB_S3_POINTS, S3_R, [-2.27, 0.45, 0]);
export const LAB_FV300_AT = lineDistanceAt(LAB_S3_POINTS, S3_R, [-1.93, 0.45, 0]);
export const LAB_FV300_BLOCK_B = lineDistanceAt(LAB_S3_POINTS, S3_R, [-1.6, 0.45, 0]);

/** P-101 in the lab, suction facing -X towards the drum. */
export const LAB_P101_ORIGIN: V3 = [1.62, 0, 1.15];
/** Same end-suction pump as P-104 (src/components/three/models/TankFarm.tsx). */
export const P101_AXIS_Y = SUCTION_Y;
export const LAB_S7_POINTS: ReadonlyArray<V3> = [
  [0, LIQUID_FLANGE_Y, 0],
  [0, P101_AXIS_Y, 0],
  [1.0, P101_AXIS_Y, 0],
  [1.0, P101_AXIS_Y, LAB_P101_ORIGIN[2]],
  [LAB_P101_ORIGIN[0] - 0.229, P101_AXIS_Y, LAB_P101_ORIGIN[2]],
];
export const LAB_S7D_R = 0.0302;
export const LAB_S7D_POINTS: ReadonlyArray<V3> = [
  [LAB_P101_ORIGIN[0], P101_AXIS_Y + 0.3, LAB_P101_ORIGIN[2]],
  [LAB_P101_ORIGIN[0], 1.45, LAB_P101_ORIGIN[2]],
  [3.35, 1.45, LAB_P101_ORIGIN[2]],
  [3.35, 0.04, LAB_P101_ORIGIN[2]],
];
export const LAB_LV105_BLOCK_A = lineDistanceAt(LAB_S7D_POINTS, LAB_S7D_R, [2.2, 1.45, LAB_P101_ORIGIN[2]]);
export const LAB_LV105_AT = lineDistanceAt(LAB_S7D_POINTS, LAB_S7D_R, [2.55, 1.45, LAB_P101_ORIGIN[2]]);
export const LAB_LV105_BLOCK_B = lineDistanceAt(LAB_S7D_POINTS, LAB_S7D_R, [2.9, 1.45, LAB_P101_ORIGIN[2]]);

// ---------------------------------------------------------------- the drum in the plant

/**
 * V-102 stands between E-100 and T-101, just in front of the process row: close enough that its
 * vacuum package does not stand out in front of the column, far enough that its pad clears E-100.
 */
export const V102_PLANT_ORIGIN: V3 = [1.7, 0, 1.5];
