/**
 * Plant piping routes: every line between the units, the rack that carries them and the
 * cooling-water mains, in plant coordinates (metres, R-100 at x = -5.4, E-100 at x = -0.5,
 * T-101 at x = 4.8). Every run is horizontal or vertical, as site piping is; the piping check
 * (scripts/validate-piping.ts) holds that, along with clearances between lines.
 */

import {
  INLET_FLANGE_X as V102_INLET_FLANGE_X,
  INLET_Y as V102_INLET_Y,
  LIQUID_FLANGE_Y as V102_LIQUID_FLANGE_Y,
  P101_AXIS_Y as V102_P101_AXIS_Y,
  s6Spec,
  V102_PLANT_ORIGIN,
} from '@/lib/flash/layout';
import { DISCHARGE_Y as P100_DISCHARGE_Y, FV100_X as P100_FV100_X } from '@/lib/pump/layout';
import { lineDistanceAt, type PipeLineSpec, type PipeRackSpec, type V3 } from '@/lib/three/pipingKit';

/** Cooling-water routes for R-100 in its own coordinates (matches CstrUtilityRoutes). */
export interface PlantUtilityRoutes {
  cwSupply: ReadonlyArray<V3>;
  cwReturn: ReadonlyArray<V3>;
  headerTieIn?: boolean;
}

/** E-100 sits on concrete piers this high, so its bottom nozzles clear the S-3 run. */
export const E100_LIFT = 0.25;
/** Pipe rack: frames along X, column lines at two Z, top of steel. */
export const RACK: PipeRackSpec = { xs: [-3.75, -2.25, -0.75, 0.75, 2.05], zA: -0.55, zB: -1.25, topY: 1.7 };
/** Bare line centre on the rack: beam top + wear pad + radius. */
export const HEADER_Y = 1.757;
/** Insulated S-2 rides on T-shoes taller than its insulation. */
export const S2_RACK_Y = 1.81;
export const CWS_Z = -0.85;
export const CWR_Z = -1.05;

/**
 * The tank farm stands back and to the left of R-100 in its own bunded area: P-100's skid sits
 * square to the plant grid (not turned), its suction header towards T-100 on the west and its
 * discharge header pointing east at R-100's feed side.
 */
export const P100_ORIGIN: [number, number, number] = [-9.9, 0, -2.2];
/** Turn of the P-100 skid about Y. The skid model's discharge runs along its own +X. */
export const P100_YAW = 0;
/** Plant-yard scale for the P-100 skid so it reads clearly beside T-100 and R-100. */
export const P100_PLANT_SCALE = 1.25;

/** A point in the P-100 skid's own frame, placed in the plant. */
export function p100ToPlant([x, y, z]: readonly [number, number, number]): [number, number, number] {
  const sx = x * P100_PLANT_SCALE;
  const sy = y * P100_PLANT_SCALE;
  const sz = z * P100_PLANT_SCALE;
  const c = Math.cos(P100_YAW);
  const sn = Math.sin(P100_YAW);
  return [P100_ORIGIN[0] + sx * c + sz * sn, P100_ORIGIN[1] + sy, P100_ORIGIN[2] - sx * sn + sz * c];
}

/** The skid's discharge flange, where S-1 starts (meets the skid end flange face-to-face). */
export const P100_DISCHARGE_FLANGE = p100ToPlant([P100_FV100_X - 0.092, P100_DISCHARGE_Y, 0]);
/** S-1 comes forward on this line, clear of R-100's west platform, then drops to the feed skid. */
const S1_X = -8.25;
const R100_FEED_INLET: [number, number, number] = [-7.18, 0.42, 0.02];

/** S-1 from the P-100 discharge header, forward past R-100's platform and into its feed skid inlet. */
export const S1_POINTS: ReadonlyArray<[number, number, number]> = [
  P100_DISCHARGE_FLANGE,
  [S1_X, P100_DISCHARGE_FLANGE[1], P100_DISCHARGE_FLANGE[2]],
  [S1_X, P100_DISCHARGE_FLANGE[1], R100_FEED_INLET[2]],
  [S1_X, R100_FEED_INLET[1], R100_FEED_INLET[2]],
  R100_FEED_INLET,
];

/** S-2 from the P-103 discharge flange up onto the rack and down into E-100's N-1. */
export const S2_POINTS: ReadonlyArray<[number, number, number]> = [
  [-3.98, 0.72, 1.08],
  [-3.2, 0.72, 1.08],
  [-3.2, S2_RACK_Y, 1.08],
  [-3.2, S2_RACK_Y, -0.65],
  [-1.42, S2_RACK_Y, -0.65],
  [-1.42, S2_RACK_Y, 0.0],
  [-1.42, 1.145 + E100_LIFT, 0.0],
];

/**
 * S-3 from E-100's N-2 along a grade sleeper through TI-300 and the FV-300 station (2½"), then
 * through a 3" × 2½" reducing flange pair up the riser into V-102's feed nozzle N1. The let-down
 * valve sits at grade where it can be reached; the static head of the riser keeps the liquid
 * from flashing until it nears the drum.
 */
/** Where the 2½" sleeper run ends at the reducing flanges; the 3" riser carries on to the drum. */
const S3_END_Z = V102_PLANT_ORIGIN[2] - 0.22;
export const S3_POINTS: ReadonlyArray<[number, number, number]> = [
  [0.42, 0.175 + E100_LIFT, 0.0],
  [0.42, 0.22, 0.0],
  [0.42, 0.22, S3_END_Z],
];
export const S3_RISER_R = 0.0445;
export const S3_RISER_POINTS: ReadonlyArray<[number, number, number]> = [
  [0.42, 0.22, S3_END_Z],
  [0.42, 0.22, V102_PLANT_ORIGIN[2]],
  [0.42, V102_INLET_Y, V102_PLANT_ORIGIN[2]],
  [V102_PLANT_ORIGIN[0] + V102_INLET_FLANGE_X, V102_INLET_Y, V102_PLANT_ORIGIN[2]],
];

/**
 * S-7 from V-102's bottom nozzle N3 down through the skirt opening and along grade to P-101's
 * suction at T-101's feed skid. It falls all the way: a pump suction on boiling liquid must not
 * have a high point where vapour can collect.
 */
export const S7_R = 0.0445;
export const S7_POINTS: ReadonlyArray<[number, number, number]> = [
  [V102_PLANT_ORIGIN[0], V102_LIQUID_FLANGE_Y, V102_PLANT_ORIGIN[2]],
  [V102_PLANT_ORIGIN[0], V102_P101_AXIS_Y, V102_PLANT_ORIGIN[2]],
  [2.4, V102_P101_AXIS_Y, V102_PLANT_ORIGIN[2]],
  [2.4, V102_P101_AXIS_Y, 0.06],
  [2.4, 0.22, 0.06],
  [2.58, 0.22, 0.06],
];

/** R-100 cooling water in R-100's own coordinates (R-100 sits at x = -5.4), tied into the rack headers. */
export const R100_PLANT_ROUTES: PlantUtilityRoutes = {
  cwSupply: [
    [1.86, HEADER_Y, CWS_Z],
    [1.86, 1.14, CWS_Z],
    [1.86, 1.14, -0.38],
    [0.98, 1.14, -0.38],
  ],
  cwReturn: [
    [0.98, 2.52, -0.38],
    [1.86, 2.52, -0.38],
    [1.86, 2.52, CWR_Z],
    [1.86, HEADER_Y, CWR_Z],
  ],
  headerTieIn: true,
};

export const S1_SPEC: PipeLineSpec = {
  points: S1_POINTS,
  radius: 0.0302,
  service: 'flammable',
  label: 'S-1  2"-P-1001',
  labelSide: [1, 0, 0],
  supports: [
    { at: [S1_X, P100_DISCHARGE_FLANGE[1], -1.4], baseY: 0, kind: 'post' },
    { at: [S1_X, P100_DISCHARGE_FLANGE[1], -0.6], baseY: 0, kind: 'post' },
  ],
};

export const S2_SPEC: PipeLineSpec = {
  points: S2_POINTS,
  radius: 0.0365,
  finish: 'insulated',
  insulation: 0.028,
  service: 'flammable',
  label: 'S-2  2½"-P-1002',
  supports: [
    { at: [-3.2, S2_RACK_Y, 0.3], baseY: 0, kind: 'post' },
    { at: [-2.25, S2_RACK_Y, -0.65], baseY: RACK.topY, kind: 'shoe' },
  ],
};

export const S3_BASE: PipeLineSpec = {
  points: S3_POINTS,
  radius: 0.034,
  service: 'flammable',
  label: 'S-3  2½"-P-1003',
  labelSide: [1, 0, 0],
  markers: [0.42],
  supports: [{ at: [0.42, 0.22, 0.16], baseY: 0.15, kind: 'sleeper' }],
};
export const S3_TI300_AT: [number, number, number] = [0.42, 0.345, 0.28];
export const S3_BLOCK_A = lineDistanceAt(S3_POINTS, 0.034, [0.42, 0.22, 0.52]);
export const S3_CV = lineDistanceAt(S3_POINTS, 0.034, [0.42, 0.22, 0.82]);
export const S3_BLOCK_B = lineDistanceAt(S3_POINTS, 0.034, [0.42, 0.22, 1.12]);

export const S3_RISER_SPEC: PipeLineSpec = {
  points: S3_RISER_POINTS,
  radius: S3_RISER_R,
  service: 'flammable',
  label: 'S-3  3"-P-1003',
  labelSide: [1, 0, 0],
  markers: [1.4],
};

export const S7_SPEC: PipeLineSpec = {
  points: S7_POINTS,
  radius: S7_R,
  service: 'flammable',
  label: 'S-7  3"-P-1007',
  labelSide: [0, 1, 0],
  markers: [2.1],
  supports: [
    { at: [2.4, V102_P101_AXIS_Y, 1.1], baseY: 0, kind: 'post' },
    { at: [2.4, V102_P101_AXIS_Y, 0.5], baseY: 0, kind: 'post' },
  ],
};

/** S-6 vapour off V-102, in plant coordinates (the drum model draws it). */
export const S6_PLANT_SPEC: PipeLineSpec = s6Spec(V102_PLANT_ORIGIN);

export const CWS_HEADER: PipeLineSpec = {
  points: [
    [2.3, 0.0, CWS_Z],
    [2.3, HEADER_Y, CWS_Z],
    [-4.0, HEADER_Y, CWS_Z],
  ],
  radius: 0.0445,
  service: 'water',
  label: 'CWS  3"-CW-2001',
  flangeStart: false,
  blindEnd: true,
  breaks: [4.0],
  supports: RACK.xs.map((x) => ({ at: [x, HEADER_Y, CWS_Z] as const, baseY: RACK.topY, kind: 'shoe' as const })),
};

export const CWR_HEADER: PipeLineSpec = {
  points: [
    [-4.0, HEADER_Y, CWR_Z],
    [2.3, HEADER_Y, CWR_Z],
    [2.3, 0.0, CWR_Z],
  ],
  radius: 0.0445,
  service: 'water',
  label: 'CWR  3"-CW-2002',
  flangeStart: false,
  blindStart: true,
  flangeEnd: false,
  breaks: [3.9],
  labelSide: [0, 0, 1],
  supports: RACK.xs.map((x) => ({ at: [x, HEADER_Y, CWR_Z] as const, baseY: RACK.topY, kind: 'shoe' as const })),
};

/** E-100 tube-side cooling water: CWS drops off the header and rises into N-3 under the channel. */
export const E100_CWS: PipeLineSpec = {
  points: [
    [-2.55, HEADER_Y, CWS_Z],
    [-2.55, 0.2, CWS_Z],
    [-2.55, 0.2, 0.0],
    [-1.931, 0.2, 0.0],
    [-1.931, 0.185 + E100_LIFT, 0.0],
  ],
  radius: 0.0302,
  service: 'water',
  label: 'CWS  2"-CW-2021',
  flangeStart: false,
  labelSide: [1, 0, 0],
  supports: [{ at: [-2.55, 0.2, -0.42], baseY: 0, kind: 'post' }],
};

export function e100CwrSpec(tubePasses: 1 | 2): PipeLineSpec {
  const x = tubePasses === 1 ? 0.888 : -1.931;
  return {
    points: [
      [x, 1.095 + E100_LIFT, 0.0],
      [x, 2.1, 0.0],
      [x, 2.1, CWR_Z],
      [x, HEADER_Y, CWR_Z],
    ],
    radius: 0.0302,
    service: 'water',
    label: 'CWR  2"-CW-2022',
    flangeEnd: false,
    labelSide: [1, 0, 0],
  };
}
