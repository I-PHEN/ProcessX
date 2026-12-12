/**
 * Plant piping routes: every line between the units, the rack that carries them and the
 * cooling-water mains, in plant coordinates (metres, R-100 at x = -5.4, E-100 at x = -0.5,
 * T-101 at x = 4.8). Every run is horizontal or vertical, as site piping is; the piping check
 * (scripts/validate-piping.ts) holds that, along with clearances between lines.
 */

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

/** S-1 from the P-100 discharge header round to R-100's feed skid inlet. */
export const S1_POINTS: ReadonlyArray<[number, number, number]> = [
  [-7.06, 1.62, 2.15],
  [-7.62, 1.62, 2.15],
  [-7.62, 1.62, 0.02],
  [-7.62, 0.42, 0.02],
  [-7.18, 0.42, 0.02],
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

/** S-3 from E-100's N-2 along grade sleepers, through the FV-300 station, to P-101's suction. */
export const S3_POINTS: ReadonlyArray<[number, number, number]> = [
  [0.42, 0.175 + E100_LIFT, 0.0],
  [0.42, 0.22, 0.0],
  [0.42, 0.22, 0.56],
  [2.3, 0.22, 0.56],
  [2.3, 0.22, 0.06],
  [2.58, 0.22, 0.06],
];

/** P-100 skid origin in the plant; turned half round so its discharge faces R-100's feed side. */
export const P100_ORIGIN: [number, number, number] = [-6.6, 0, 2.15];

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
    { at: [-7.62, 1.62, 1.75], baseY: 0, kind: 'post' },
    { at: [-7.62, 1.62, 0.75], baseY: 0, kind: 'post' },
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
  markers: [0.62],
  supports: [
    { at: [0.42, 0.22, 0.32], baseY: 0.15, kind: 'sleeper' },
    { at: [2.1, 0.22, 0.56], baseY: 0.15, kind: 'sleeper' },
    { at: [2.3, 0.22, 0.3], baseY: 0.15, kind: 'sleeper' },
  ],
};
export const S3_BLOCK_A = lineDistanceAt(S3_POINTS, 0.034, [0.86, 0.22, 0.56]);
export const S3_CV = lineDistanceAt(S3_POINTS, 0.034, [1.3, 0.22, 0.56]);
export const S3_BLOCK_B = lineDistanceAt(S3_POINTS, 0.034, [1.74, 0.22, 0.56]);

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
