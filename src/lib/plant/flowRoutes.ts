/**
 * Where everything in the plant flows, end to end: feed tank, pump, reactor, exchanger, drum, column,
 * product tank, and the cooling water beside them. Each route follows the pipe the models draw, so the
 * arrows of the Flow view and of the walk-through always sit on a real line (`validate:piping`), and
 * each moves at the speed of the liquid or vapour the solver puts in that pipe.
 */
import { FEED_LINE_SPEC, PRODUCT_DISCHARGE_SPEC, PRODUCT_SUCTION_SPEC } from '@/lib/cstr/lines';
import { AXIS_Y, CASING_X, DISCHARGE_PIPE_R, DISCHARGE_Y, FV100_X, SUCTION_FLANGE_X, SUCTION_HEADER_X, SUCTION_PIPE_R, SUCTION_Y, TANK_R, TANK_X, TANK_Z } from '@/lib/pump/layout';
import type { PipeLineSpec, V3 } from '@/lib/three/pipingKit';
import { buildDistillationSpatialTargets } from '@/lib/three/spatialRegistry';
import {
  CWR_HEADER, CWS_HEADER, E100_CWS, e100CwrSpec, P100_PLANT_SCALE, p100ToPlant, R100_PLANT_ROUTES, S1_SPEC, S2_SPEC, S3_BASE, S3_POINTS, S3_RISER_POINTS, S6_PLANT_SPEC, S7_SPEC,
} from './piping';
import type { FlowKind } from './flows';
import { E104_CWR_SPEC, E104_CWS_SPEC, S5_BYPASS_SPEC, S5_COOL_SPEC, S5_SPEC, SENDOUT_SPEC, T100_FILL_SPEC, T102_SUCTION_SPEC } from './tankLayout';

export interface FlowRoute {
  id: string;
  kind: FlowKind;
  points: ReadonlyArray<V3>;
  /** Outside radius of the pipe itself, and of the pipe with its insulation. */
  radius: number;
  outerRadius: number;
  /** Cooling water on its way in or back. */
  water?: 'in' | 'out';
}

const R100_X = -5.4;
const T101_X = 4.8;
/** The column's own pipes as `DistillationColumn` draws them, in the column's coordinates. */
const FEED_R = 0.032;
const OVERHEAD: V3[] = [[0, 5.46, 0], [0, 5.76, 0], [1.78, 5.76, 0], [1.78, 4.645, 0]];
const DISTILLATE: V3[] = [[1.99, 3.24, 0.18], [2.48, 3.24, 0.18], [2.48, 0.38, 0.18], [2.74, 0.38, 0.18]];
const BOTTOMS: V3[] = [[1.18, 0.22, 0], [1.18, 0.22, 0.52], [2.56, 0.22, 0.52], [2.56, 0.62, 0.52]];
const feedPipe = (nozzleY: number): V3[] => [[-1.82, 0.34, 0.06], [-0.82, 0.34, 0.06], [-0.82, nozzleY, 0.06], [-0.48, nozzleY, 0.06]];

const shift = (dx: number, pts: ReadonlyArray<V3>): V3[] => pts.map(([x, y, z]) => [x + dx, y, z]);

function onLine(id: string, kind: FlowKind, spec: Pick<PipeLineSpec, 'points' | 'radius' | 'insulation'>, extra: Partial<FlowRoute> = {}): FlowRoute {
  return { id, kind, points: spec.points, radius: spec.radius, outerRadius: spec.radius + (spec.insulation ?? 0), ...extra };
}

export interface FlowRouteSetup {
  /** The column's trays: its feed pipe climbs to the feed tray. */
  stages: number;
  feedStage: number;
  tubePasses: 1 | 2;
}

export function plantFlowRoutes({ stages, feedStage, tubePasses }: FlowRouteSetup): FlowRoute[] {
  const nozzle = buildDistillationSpatialTargets({ stages, feedStage }).find((t) => t.id === 'feed_nozzle');
  if (!nozzle) throw new Error('the column has no feed nozzle in its spatial registry');
  const suction: V3[] = [[TANK_X + TANK_R, SUCTION_Y, TANK_Z], [SUCTION_HEADER_X, SUCTION_Y, TANK_Z], [SUCTION_HEADER_X, SUCTION_Y, 0], [SUCTION_FLANGE_X, SUCTION_Y, 0]];
  const discharge: V3[] = [[CASING_X, AXIS_Y + 0.33, 0], [CASING_X, DISCHARGE_Y, 0], [FV100_X - 0.1, DISCHARGE_Y, 0]];
  const inR100 = (pts: ReadonlyArray<V3>) => ({ points: shift(R100_X, pts), radius: 0.0365 });
  const inT101 = (pts: ReadonlyArray<V3>, radius: number) => ({ points: shift(T101_X, pts), radius });
  return [
    onLine('fill', 'fill', T100_FILL_SPEC),
    onLine('suction', 's1', { points: suction.map(p100ToPlant), radius: SUCTION_PIPE_R * P100_PLANT_SCALE }),
    onLine('discharge', 's1', { points: discharge.map(p100ToPlant), radius: DISCHARGE_PIPE_R * P100_PLANT_SCALE }),
    onLine('s1', 's1', { ...S1_SPEC, points: [...S1_SPEC.points, ...shift(R100_X, FEED_LINE_SPEC.points).slice(1)] }),
    onLine('reactor_out', 's2', { ...PRODUCT_SUCTION_SPEC, points: shift(R100_X, PRODUCT_SUCTION_SPEC.points) }),
    onLine('s2', 's2', { ...S2_SPEC, points: [...shift(R100_X, PRODUCT_DISCHARGE_SPEC.points), ...S2_SPEC.points.slice(1)] }),
    onLine('s3', 's3', { ...S3_BASE, points: [...S3_POINTS, ...S3_RISER_POINTS.slice(1)] }),
    onLine('s6', 's6', S6_PLANT_SPEC),
    onLine('s7', 's7', S7_SPEC),
    onLine('column_feed', 's7', inT101(feedPipe(nozzle.anchor[1]), FEED_R)),
    onLine('column_overhead', 's4', inT101(OVERHEAD, 0.056)),
    onLine('column_distillate', 's4', inT101(DISTILLATE, 0.026)),
    onLine('column_bottoms', 's5', inT101(BOTTOMS, 0.03)),
    onLine('s5_hot', 's5', S5_SPEC),
    onLine('s5_bypass', 's5_bypass', S5_BYPASS_SPEC),
    onLine('s5_cooled', 's5_cooled', S5_COOL_SPEC),
    onLine('product_out', 'sendout', T102_SUCTION_SPEC),
    onLine('sendout', 'sendout', SENDOUT_SPEC),
    onLine('cws_header', 'cw_total', CWS_HEADER, { water: 'in' }),
    onLine('cws_e100', 'cw_e100', E100_CWS, { water: 'in' }),
    onLine('cws_r100', 'cw_r100', inR100(R100_PLANT_ROUTES.cwSupply), { water: 'in' }),
    onLine('cws_e104', 'cw_e104', E104_CWS_SPEC, { water: 'in' }),
    onLine('cwr_e100', 'cw_e100', e100CwrSpec(tubePasses), { water: 'out' }),
    onLine('cwr_r100', 'cw_r100', inR100(R100_PLANT_ROUTES.cwReturn), { water: 'out' }),
    onLine('cwr_header', 'cw_total', CWR_HEADER, { water: 'out' }),
    onLine('cwr_e104', 'cw_e104', E104_CWR_SPEC, { water: 'out' }),
  ];
}

/** Half real speed for liquids, so the eye can follow it; vapour is capped (it really does tens of metres a second). */
const SHOWN = 0.5;
const MAX_SHOWN_MS = 1.6;
const MIN_SHOWN_MS = 0.1;

/** How fast the arrows in a pipe move (m/s in the scene) for this much flow; 0 when nothing flows. */
export function shownSpeed(m3s: number, radius: number): number {
  if (!(m3s > 1e-7)) return 0;
  const inside = radius * 0.88;
  return Math.max(MIN_SHOWN_MS, Math.min(MAX_SHOWN_MS, (SHOWN * m3s) / (Math.PI * inside * inside)));
}
