/** R-100's own process lines, in the reactor's coordinates: the model draws them and the plant's flow follows them. */
import type { PipeLineSpec } from '@/lib/three/pipingKit';

/** S-1 from the skid battery limit up the riser and into the top head. */
export const FEED_LINE_SPEC: PipeLineSpec = {
  points: [
    [-1.78, 0.42, 0.02],
    [-1.22, 0.42, 0.02],
    [-1.22, 3.3, 0.02],
    [-0.46, 3.3, 0.02],
  ],
  radius: 0.0302,
  service: 'flammable',
  label: 'S-1  2"-P-1001',
  markers: [1.0, 2.55],
};

/** Bottom outlet down to the P-103 suction, square to the floor. */
export const PRODUCT_SUCTION_SPEC: PipeLineSpec = {
  points: [
    [0, 0.44, 0],
    [0, 0.24, 0],
    [0, 0.24, 1.08],
    [0.2, 0.24, 1.08],
  ],
  radius: 0.034,
  service: 'flammable',
  label: 'P-103 SUCT',
  labelSide: [1, 0, 0],
};

/** P-103 discharge: the start of S-2, insulated (75 °C product). */
export const PRODUCT_DISCHARGE_SPEC: PipeLineSpec = {
  points: [
    [0.26, 0.36, 1.08],
    [0.26, 0.72, 1.08],
    [1.42, 0.72, 1.08],
  ],
  radius: 0.0365,
  finish: 'insulated',
  insulation: 0.028,
  service: 'flammable',
  label: 'S-2  2½"-P-1002',
};
