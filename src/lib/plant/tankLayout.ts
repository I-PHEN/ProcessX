/**
 * Where the tank farm sits in the plant (metres, plant coordinates) and the lines that serve it.
 *
 * T-100 stands where the P-100 skid's suction stub points, so its outlet nozzle bolts straight to
 * the pump header. It is filled from the battery limit (a line rising from a floor sleeve)
 * through the LV-100 station, into a nozzle high on the shell with a dip pipe inside.
 *
 * T-102 stands past T-101. S-5 leaves the bottoms rotameter FI-102, rises beside the tank and
 * enters high on the shell; the outlet runs straight into P-104, whose discharge goes through
 * the LV-102 station and down into a floor sleeve to storage.
 */

import { lineDistanceAt, type PipeLineSpec, type V3 } from '@/lib/three/pipingKit';
import { P100_ORIGIN } from './piping';
import { SUCTION_Y, TANK_R as P100_LAB_TANK_R, TANK_X as P100_LAB_TANK_X, TANK_Z as P100_LAB_TANK_Z } from '@/lib/pump/layout';
import { TANK_SPECS, type TankId } from './tanks';

/** Top of each tank's concrete ringwall; the tank bottom plate sits on it. */
export const TANK_BASE_Y = 0.42;
/** Outlet nozzle height above the bottom plate (centreline). */
export const OUTLET_ABOVE_BOTTOM = SUCTION_Y - TANK_BASE_Y;
/** Cutaway: the shell stays whole up to this height above the bottom, so low nozzles keep their wall. */
export const CUT_FROM_ABOVE_BOTTOM = 0.42;
/** Shell nozzles stand this far proud of the shell to their flange face. */
export const NOZZLE_PROJECTION = 0.15;

export const TANK_RADIUS: Record<TankId, number> = {
  t100: TANK_SPECS.t100.diameterM / 2,
  t102: TANK_SPECS.t102.diameterM / 2,
};

/** P-100's suction stub flange face, in plant coordinates (the skid is turned half round). */
export const P100_SUCTION_STUB: V3 = [
  P100_ORIGIN[0] - (P100_LAB_TANK_X + P100_LAB_TANK_R - 0.03),
  SUCTION_Y,
  P100_ORIGIN[2] - P100_LAB_TANK_Z,
];

export interface TankPlacement {
  id: TankId;
  center: [number, number];
  /** Outlet nozzle: compass direction it points (unit XZ) and its flange face. */
  outletDir: [number, number];
  /** Inlet nozzle, high on the shell. */
  inletDir: [number, number];
  inletY: number;
  /**
   * Compass angles (radians from +Z toward +X) of the ladder, magnetic level gauge and shell
   * manway. The cutaway opens a 90° window on +Z (the camera side) above the outlet band, so
   * the gauge and manway sit outside it.
   */
  ladderYaw: number;
  gaugeYaw: number;
  manwayYaw: number;
  /** Roof: radar level transmitter and roof manway. */
  radarYaw: number;
}

const T100_X = P100_SUCTION_STUB[0] + NOZZLE_PROJECTION + TANK_RADIUS.t100;

export const TANK_PLACEMENTS: Record<TankId, TankPlacement> = {
  t100: {
    id: 't100',
    center: [T100_X, P100_SUCTION_STUB[2]],
    outletDir: [-1, 0],
    inletDir: [1, 0],
    inletY: 2.8,
    ladderYaw: Math.PI,
    gaugeYaw: -0.96,
    manwayYaw: 1.05,
    radarYaw: 2.4,
  },
  t102: {
    id: 't102',
    center: [9.3, 0.52],
    outletDir: [0, 1],
    inletDir: [-1, 0],
    inletY: 2.75,
    ladderYaw: Math.PI / 2,
    gaugeYaw: -0.96,
    manwayYaw: -2.2,
    radarYaw: 2.4,
  },
};

/** Flange face of a shell nozzle in the given direction. */
export function nozzleFace(id: TankId, dir: [number, number], y: number): V3 {
  const [cx, cz] = TANK_PLACEMENTS[id].center;
  const r = TANK_RADIUS[id] + NOZZLE_PROJECTION;
  return [cx + dir[0] * r, y, cz + dir[1] * r];
}

// ---------------------------------------------------------------------------------------------
// T-100 fill from the battery limit through LV-100
// ---------------------------------------------------------------------------------------------

export const FILL_R = 0.0445; // 3"
const T100_INLET = nozzleFace('t100', TANK_PLACEMENTS.t100.inletDir, TANK_PLACEMENTS.t100.inletY);
const FILL_RISER_X = T100_INLET[0] + 0.36;
const FILL_Z = T100_INLET[2];

export const T100_FILL_POINTS: ReadonlyArray<V3> = [
  [-0.82, 0.0, FILL_Z],
  [-0.82, 0.45, FILL_Z],
  [FILL_RISER_X, 0.45, FILL_Z],
  [FILL_RISER_X, T100_INLET[1], FILL_Z],
  T100_INLET,
];

export const T100_FILL_SPEC: PipeLineSpec = {
  points: T100_FILL_POINTS,
  radius: FILL_R,
  service: 'flammable',
  label: 'FEED  3"-P-1000',
  flangeStart: false,
  labelSide: [0, 0, 1],
};

export const LV100_BLOCK_A = lineDistanceAt(T100_FILL_POINTS, FILL_R, [-1.12, 0.45, FILL_Z]);
export const LV100_AT = lineDistanceAt(T100_FILL_POINTS, FILL_R, [-1.47, 0.45, FILL_Z]);
export const LV100_BLOCK_B = lineDistanceAt(T100_FILL_POINTS, FILL_R, [-1.82, 0.45, FILL_Z]);

// ---------------------------------------------------------------------------------------------
// T-102: S-5 in from FI-102, P-104 out through LV-102
// ---------------------------------------------------------------------------------------------

export const S5_R = 0.0302; // 2"
/** Top of the FI-102 bottoms rotameter at T-101's takeoff station (T-101 at x = 4.8). */
export const FI102_TOP: V3 = [4.8 + 2.56, 0.62, 0.52];
const T102_INLET = nozzleFace('t102', TANK_PLACEMENTS.t102.inletDir, TANK_PLACEMENTS.t102.inletY);
const S5_RISER_X = T102_INLET[0] - 0.26;

export const S5_POINTS: ReadonlyArray<V3> = [
  FI102_TOP,
  [FI102_TOP[0], 0.95, FI102_TOP[2]],
  [S5_RISER_X, 0.95, FI102_TOP[2]],
  [S5_RISER_X, T102_INLET[1], FI102_TOP[2]],
  T102_INLET,
];

export const S5_SPEC: PipeLineSpec = {
  points: S5_POINTS,
  radius: S5_R,
  finish: 'insulated',
  insulation: 0.025,
  service: 'flammable',
  label: 'S-5  2"-P-1005',
  labelSide: [0, 0, 1],
  supports: [{ at: [7.75, 0.95, FI102_TOP[2]], baseY: 0, kind: 'post' }],
};

/** P-104 send-out pump: shaft along +Z (motor away from the tank), suction on the tank side. */
export const P104_AXIS_Y = SUCTION_Y;
const T102_OUTLET = nozzleFace('t102', TANK_PLACEMENTS.t102.outletDir, P104_AXIS_Y);
export const P104_SUCTION_FLANGE_Z = T102_OUTLET[2] + 0.62;
/** Pump origin (casing centre on the shaft line at grade); its suction flange is 0.24 m upstream. */
export const P104_ORIGIN: V3 = [T102_OUTLET[0], 0, P104_SUCTION_FLANGE_Z + 0.24];
export const P104_DISCHARGE_TOP: V3 = [P104_ORIGIN[0], P104_AXIS_Y + 0.3, P104_ORIGIN[2]];

export const PUMP_SUCTION_R = 0.0445; // 3" suction, as pump practice

export const T102_SUCTION_POINTS: ReadonlyArray<V3> = [T102_OUTLET, [T102_OUTLET[0], P104_AXIS_Y, P104_SUCTION_FLANGE_Z]];

export const T102_SUCTION_SPEC: PipeLineSpec = {
  points: T102_SUCTION_POINTS,
  radius: PUMP_SUCTION_R,
  service: 'flammable',
  label: 'PG  3"-P-1006',
  markers: [],
};

export const T102_GATE_AT = lineDistanceAt(T102_SUCTION_POINTS, PUMP_SUCTION_R, [T102_OUTLET[0], P104_AXIS_Y, T102_OUTLET[2] + 0.3]);

const SENDOUT_Y = 1.25;
const SENDOUT_END_X = P104_ORIGIN[0] + 1.45;

export const SENDOUT_POINTS: ReadonlyArray<V3> = [
  P104_DISCHARGE_TOP,
  [P104_ORIGIN[0], SENDOUT_Y, P104_ORIGIN[2]],
  [SENDOUT_END_X, SENDOUT_Y, P104_ORIGIN[2]],
  [SENDOUT_END_X, 0.0, P104_ORIGIN[2]],
];

export const SENDOUT_SPEC: PipeLineSpec = {
  points: SENDOUT_POINTS,
  radius: S5_R,
  service: 'flammable',
  label: 'PG  2"-P-1007',
  flangeEnd: false,
  labelSide: [0, 0, 1],
  supports: [{ at: [SENDOUT_END_X - 0.2, SENDOUT_Y, P104_ORIGIN[2]], baseY: 0, kind: 'post' }],
};

export const P104_BLOCK_AT = lineDistanceAt(SENDOUT_POINTS, S5_R, [P104_ORIGIN[0], 1.0, P104_ORIGIN[2]]);
export const LV102_BLOCK_A = lineDistanceAt(SENDOUT_POINTS, S5_R, [P104_ORIGIN[0] + 0.35, SENDOUT_Y, P104_ORIGIN[2]]);
export const LV102_AT = lineDistanceAt(SENDOUT_POINTS, S5_R, [P104_ORIGIN[0] + 0.72, SENDOUT_Y, P104_ORIGIN[2]]);
export const LV102_BLOCK_B = lineDistanceAt(SENDOUT_POINTS, S5_R, [P104_ORIGIN[0] + 1.08, SENDOUT_Y, P104_ORIGIN[2]]);

/** Floor sleeves where the battery-limit lines go below grade. */
export const TANK_SLEEVES: ReadonlyArray<[number, number]> = [
  [T100_FILL_POINTS[0][0], T100_FILL_POINTS[0][2]],
  [SENDOUT_END_X, P104_ORIGIN[2]],
];

export const TANK_LINES: ReadonlyArray<[string, PipeLineSpec]> = [
  ['T-100 fill', T100_FILL_SPEC],
  ['S-5', S5_SPEC],
  ['T-102 suction', T102_SUCTION_SPEC],
  ['P-104 send-out', SENDOUT_SPEC],
];
