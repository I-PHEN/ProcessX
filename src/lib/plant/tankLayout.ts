/**
 * Where the tank farm sits in the plant (metres, plant coordinates) and the lines that serve it.
 *
 * The plant is laid out in two rows: the process units (R-100, E-100, V-102, T-101) stand in the
 * front row, and the storage stands apart at either end, a little back, each in its own bund.
 *
 * T-100 stands back and to the left of R-100, where the P-100 skid's suction stub points, so its
 * outlet nozzle bolts straight to the pump header. It is filled from the battery limit (a line
 * rising from a floor sleeve in front of the bund) through the LV-100 station, into a nozzle high
 * on the far side of the shell with a dip pipe inside.
 *
 * T-102 stands past T-101 on the right. S-5 leaves the bottoms rotameter FI-102 hot and runs back
 * to product cooler E-104 behind the tank (with TV-104 on a bypass round it), then comes forward
 * at grade, rises beside the tank and enters high on the shell; the outlet runs straight into
 * P-104, whose discharge goes through the LV-102 station and down into a floor sleeve to storage.
 */

import { lineDistanceAt, type PipeLineSpec, type V3 } from '@/lib/three/pipingKit';
import { P100_DISCHARGE_FLANGE, p100ToPlant } from './piping';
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

/** P-100's suction stub flange face, in plant coordinates. */
export const P100_SUCTION_STUB: V3 = p100ToPlant([P100_LAB_TANK_X + P100_LAB_TANK_R - 0.03, SUCTION_Y, P100_LAB_TANK_Z]);
/** T-100 outlet nozzle height above its bottom plate, matching P-100's scaled suction stub. */
export const T100_OUTLET_ABOVE_BOTTOM = P100_SUCTION_STUB[1] - TANK_BASE_Y;
/** The way the suction stub faces, out of the skid towards T-100 (unit XZ, plant frame). */
const P100_STUB_DIR: [number, number] = (() => {
  const a = p100ToPlant([0, 0, 0]);
  const b = p100ToPlant([-1, 0, 0]);
  return [b[0] - a[0], b[2] - a[2]];
})();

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

const T100_OFFSET = NOZZLE_PROJECTION + TANK_RADIUS.t100;

/** T-102's centre: right of T-101, with room on its west side for E-104's outlet riser. */
export const T102_CENTER: [number, number] = [11.35, -0.2];

export const TANK_PLACEMENTS: Record<TankId, TankPlacement> = {
  t100: {
    id: 't100',
    center: [P100_SUCTION_STUB[0] + P100_STUB_DIR[0] * T100_OFFSET, P100_SUCTION_STUB[2] + P100_STUB_DIR[1] * T100_OFFSET],
    outletDir: [-P100_STUB_DIR[0], -P100_STUB_DIR[1]],
    inletDir: [P100_STUB_DIR[0], P100_STUB_DIR[1]],
    inletY: 2.8,
    ladderYaw: Math.PI,
    gaugeYaw: 0.96,
    manwayYaw: -1.05,
    radarYaw: -2.4,
  },
  t102: {
    id: 't102',
    center: T102_CENTER,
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
/** The riser stands just off the inlet nozzle; the line comes back to it along grade from the front. */
const FILL_RISER_X = T100_INLET[0] + TANK_PLACEMENTS.t100.inletDir[0] * 0.36;
const FILL_Z = T100_INLET[2];
const FILL_SLEEVE_Z = FILL_Z + 2.15;

export const T100_FILL_POINTS: ReadonlyArray<V3> = [
  [FILL_RISER_X, 0.0, FILL_SLEEVE_Z],
  [FILL_RISER_X, 0.45, FILL_SLEEVE_Z],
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
  labelSide: [1, 0, 0],
};

export const LV100_BLOCK_A = lineDistanceAt(T100_FILL_POINTS, FILL_R, [FILL_RISER_X, 0.45, FILL_SLEEVE_Z - 0.32]);
export const LV100_AT = lineDistanceAt(T100_FILL_POINTS, FILL_R, [FILL_RISER_X, 0.45, FILL_SLEEVE_Z - 0.67]);
export const LV100_BLOCK_B = lineDistanceAt(T100_FILL_POINTS, FILL_R, [FILL_RISER_X, 0.45, FILL_SLEEVE_Z - 1.02]);

// ---------------------------------------------------------------------------------------------
// T-102: S-5 in from FI-102, P-104 out through LV-102
// ---------------------------------------------------------------------------------------------

export const S5_R = 0.0302; // 2"
/** Top of the FI-102 bottoms rotameter at T-101's takeoff station (T-101 at x = 4.8). */
export const FI102_TOP: V3 = [4.8 + 2.56, 0.62, 0.52];
const T102_INLET = nozzleFace('t102', TANK_PLACEMENTS.t102.inletDir, TANK_PLACEMENTS.t102.inletY);

// E-104: horizontal shell-and-tube on two saddles, axis along X, right of T-101 and back from
// T-102 so it stands in the second row, out of the way of every view of the column.
export const E104_Z = -1.55;
export const E104_AXIS_Y = 0.75;
export const E104_SHELL_R = 0.27;
/** West end of E-104's shell; the rest of the exchanger is placed from it. */
const E104_X0 = 8.15;
export const E104_SHELL_X: [number, number] = [E104_X0, E104_X0 + 2.0];
export const E104_CHANNEL_X: [number, number] = [E104_X0 + 2.0, E104_X0 + 2.35];
export const E104_SADDLE_X = [E104_X0 + 0.45, E104_X0 + 1.6] as const;
/** Nozzle flange faces: product in on top at the rear, out underneath at the channel end; CW on the channel. */
export const E104_HOT_IN: V3 = [E104_X0 + 0.4, E104_AXIS_Y + E104_SHELL_R + 0.14, E104_Z];
export const E104_HOT_OUT: V3 = [E104_X0 + 1.85, E104_AXIS_Y - E104_SHELL_R - 0.12, E104_Z];
export const E104_CW_IN: V3 = [E104_X0 + 2.2, E104_AXIS_Y - E104_SHELL_R - 0.14, E104_Z];
export const E104_CW_OUT: V3 = [E104_X0 + 2.2, E104_AXIS_Y + E104_SHELL_R + 0.14, E104_Z];

const S5_HOT_Y = 1.45;
const S5_COOL_Y = 0.2;
const S5_RISER_X = E104_HOT_OUT[0];
const T102_Z = TANK_PLACEMENTS.t102.center[1];
/** The TV-104 bypass crosses between the hot and cooled lines here, partway along their runs. */
const BYPASS_Z = E104_Z + 0.7;

/** S-5 hot, from FI-102 over to the right and back to E-104's product inlet. */
export const S5_POINTS: ReadonlyArray<V3> = [
  FI102_TOP,
  [FI102_TOP[0], S5_HOT_Y, FI102_TOP[2]],
  [E104_HOT_IN[0], S5_HOT_Y, FI102_TOP[2]],
  [E104_HOT_IN[0], S5_HOT_Y, E104_Z],
  E104_HOT_IN,
];

export const S5_SPEC: PipeLineSpec = {
  points: S5_POINTS,
  radius: S5_R,
  // Hot: insulated for personnel protection.
  finish: 'insulated',
  insulation: 0.025,
  service: 'flammable',
  label: 'S-5  2"-P-1005',
  labelSide: [0, 0, 1],
};

/** S-5 cooled, from E-104's outlet forward along grade and up into T-102. */
export const S5_COOL_POINTS: ReadonlyArray<V3> = [
  E104_HOT_OUT,
  [S5_RISER_X, S5_COOL_Y, E104_Z],
  [S5_RISER_X, S5_COOL_Y, T102_Z],
  [S5_RISER_X, T102_INLET[1], T102_Z],
  T102_INLET,
];

export const S5_COOL_SPEC: PipeLineSpec = {
  points: S5_COOL_POINTS,
  radius: S5_R,
  service: 'flammable',
  label: 'S-5  2"-P-1008',
  labelSide: [1, 0, 0],
  supports: [{ at: [S5_RISER_X, S5_COOL_Y, E104_Z + 0.35], baseY: 0.15, kind: 'sleeper' }],
};

/** TV-104 bypass: tees off the hot line and drops into the cooled line. */
export const S5_BYPASS_POINTS: ReadonlyArray<V3> = [
  [E104_HOT_IN[0], S5_HOT_Y, BYPASS_Z],
  [S5_RISER_X, S5_HOT_Y, BYPASS_Z],
  [S5_RISER_X, S5_COOL_Y, BYPASS_Z],
];

export const S5_BYPASS_SPEC: PipeLineSpec = {
  points: S5_BYPASS_POINTS,
  radius: S5_R,
  service: 'flammable',
  label: 'S-5 BYPASS',
  flangeStart: false,
  flangeEnd: false,
  markers: [],
};

export const TV104_AT = lineDistanceAt(S5_BYPASS_POINTS, S5_R, [(E104_HOT_IN[0] + S5_RISER_X) / 2, S5_HOT_Y, BYPASS_Z]);
/** TI-104 on the cooled line, downstream of where the bypass rejoins. */
export const TI104_POS: V3 = [S5_RISER_X, S5_COOL_Y + S5_R + 0.13, (BYPASS_Z + T102_Z) / 2];

export const E104_CW_R = 0.0445; // 3"
const CWR_Y = 1.55;
/** The water return runs back, away from the plant, before it drops below grade. */
const CWR_DROP_Z = E104_Z - 1.1;

export const E104_CWS_SPEC: PipeLineSpec = {
  points: [[E104_CW_IN[0], 0, E104_Z], E104_CW_IN],
  radius: E104_CW_R,
  service: 'water',
  label: 'CWS  3"-CW-2041',
  flangeStart: false,
  markers: [],
};

export const E104_CWR_POINTS: ReadonlyArray<V3> = [
  E104_CW_OUT,
  [E104_CW_OUT[0], CWR_Y, E104_Z],
  [E104_CW_OUT[0], CWR_Y, CWR_DROP_Z],
  [E104_CW_OUT[0], 0, CWR_DROP_Z],
];

export const E104_CWR_SPEC: PipeLineSpec = {
  points: E104_CWR_POINTS,
  radius: E104_CW_R,
  service: 'water',
  label: 'CWR  3"-CW-2042',
  flangeEnd: false,
  labelSide: [1, 0, 0],
};

/** Balancing valve that sets E-104's design water flow. */
export const E104_CWR_GATE_AT = lineDistanceAt(E104_CWR_POINTS, E104_CW_R, [E104_CW_OUT[0], CWR_Y, (E104_Z + CWR_DROP_Z) / 2]);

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
  [E104_CW_IN[0], E104_Z],
  [E104_CW_OUT[0], CWR_DROP_Z],
  [SENDOUT_END_X, P104_ORIGIN[2]],
];

export const TANK_LINES: ReadonlyArray<[string, PipeLineSpec]> = [
  ['T-100 fill', T100_FILL_SPEC],
  ['S-5 hot', S5_SPEC],
  ['S-5 cooled', S5_COOL_SPEC],
  ['S-5 bypass', S5_BYPASS_SPEC],
  ['E-104 CWS', E104_CWS_SPEC],
  ['E-104 CWR', E104_CWR_SPEC],
  ['T-102 suction', T102_SUCTION_SPEC],
  ['P-104 send-out', SENDOUT_SPEC],
];

/**
 * The tank farm's bund: a low concrete wall round T-100 and the P-100 skid that holds a spill of
 * the whole tank with margin (0.3 m over ~22 m² is 6.6 m³ against T-100's 5.2 m³). Wall
 * centrelines in plant metres; the fill line and S-1 cross over it.
 */
export const BUND_WALL_H = 0.3;
export const BUND_WALL_T = 0.2;
export const TANK_FARM_BUND = {
  x0: T100_FILL_POINTS[0][0] - 0.5,
  x1: Math.max(P100_DISCHARGE_FLANGE[0] + 0.44, p100ToPlant([1.15, 0, 0])[0]),
  z0: TANK_PLACEMENTS.t100.center[1] - TANK_RADIUS.t100 - 0.75,
  z1: T100_FILL_POINTS[0][2] + 0.32,
} as const;
