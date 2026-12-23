/** Callout anchors and camera framing for every selectable part of D-101, from the layout the 3D uses. */
import {
  AXIS_Y,
  BIODIESEL_POINTS,
  BOX_X,
  BRIDLE,
  DECANTER_TEARDOWN,
  FLOOR_Y,
  GLYCEROL_X,
  INLET_X,
  LV101_POS,
  PACK_X,
  PACK_Y,
  SADDLE_X,
  SHELL_RO,
  TI_X,
  TOP_Y,
  VENT_X,
  WEIR_X,
} from '@/lib/decanter/layout';
import { BASELINE_DECANTER_INPUT } from '@/lib/decanter/schema';
import { D101 } from '@/lib/decanter/solver';
import { computeTeardownFactors, type SpatialTarget } from './spatialRegistry';

export interface DecanterSpatialOptions {
  explode?: number;
  /** Live interface height above the vessel floor (m); the design height when omitted. */
  interfaceM?: number;
}

export function buildDecanterSpatialTargets(opts: DecanterSpatialOptions = {}): SpatialTarget[] {
  const { u1, u2, u3 } = computeTeardownFactors(opts.explode ?? 0);
  const T = DECANTER_TEARDOWN;
  const interfaceM = opts.interfaceM ?? (BASELINE_DECANTER_INPUT.interfaceSetPct / 100) * D101.idM;
  const t = (
    id: string,
    tag: string,
    title: string,
    category: SpatialTarget['category'],
    subsystem: SpatialTarget['subsystem'],
    anchor: [number, number, number],
    boundsSize: [number, number, number],
    viewNormal: [number, number, number],
    aliases: string[],
    extra: Partial<SpatialTarget> = {},
  ): SpatialTarget => ({
    id, tag, title, category, subsystem, anchor, boundsSize, viewNormal,
    focusPadding: 1.6, fov: 36, calloutOffset: [0.3, 0.35, 0.2], aliases, ...extra,
  });

  return [
    t('shell', 'D-101', 'Gravity Decanter', 'vessel', 'vessel', [-0.75, AXIS_Y + 0.35, 0.45], [4.2, 1.3, 1.3], [0.28, 0.3, 0.91],
      ['shell', 'vessel', 'decanter', 'd-101', 'd101', 'separator', 'settler'], { focusPadding: 1.2, fov: 40, isPrimaryTag: true }),
    t('saddles', 'Saddles', 'Support Saddles', 'vessel', 'supports', [SADDLE_X[0], 0.65, 0.35], [0.4, 0.9, 1.0], [0.25, 0.2, 0.95],
      ['saddles', 'saddle', 'supports', 'legs']),
    t('inlet_diverter', 'Diverter', 'Inlet Diverter', 'internal', 'internals', [INLET_X, FLOOR_Y + 0.72 + T.diverterLift * u1, 0.2], [0.35, 0.5, 0.7], [-0.3, 0.3, 0.9],
      ['inlet diverter', 'diverter', 'inlet', 'splash plate', 'feed nozzle', 'feed'], { focusPadding: 2.2, isPrimaryTag: true }),
    t('plate_pack', 'Plate Pack', 'Coalescing Plate Pack', 'internal', 'internals', [(PACK_X[0] + PACK_X[1]) / 2, (PACK_Y[0] + PACK_Y[1]) / 2 + T.packLift * u2, 0.4], [1.0, 0.7, 1.0], [0.2, 0.25, 0.95],
      ['plate pack', 'plates', 'coalescer', 'plate', 'lamella'], { focusPadding: 1.9, isPrimaryTag: true }),
    t('emulsion_band', 'Interface', 'Interface and Emulsion Band', 'internal', 'liquid', [-0.75, FLOOR_Y + interfaceM, 0.5], [3.0, 0.25, 1.1], [0.05, 0.15, 0.98],
      ['interface', 'emulsion', 'emulsion band', 'rag layer', 'band', 'layers'], { focusPadding: 1.5, isPrimaryTag: true }),
    t('weir', 'Weir', 'Overflow Weir', 'internal', 'internals', [WEIR_X, FLOOR_Y + D101.weirM + T.weirLift * u3, 0.1], [0.1, 1.0, 1.1], [0.45, 0.4, 0.8],
      ['weir', 'overflow', 'crest'], { focusPadding: 2, isPrimaryTag: true }),
    t('biodiesel_outlet', 'Biodiesel Out', 'Biodiesel Box and Outlet', 'internal', 'liquid', [BOX_X, BIODIESEL_POINTS[1][1], 0.06], [0.6, 1.0, 0.6], [0.45, 0.2, 0.87],
      ['biodiesel outlet', 'biodiesel box', 'oil box', 'product', 'biodiesel'], { focusPadding: 2 }),
    t('glycerol_outlet', 'Glycerol Out', 'Glycerol Outlet and Vortex Breaker', 'internal', 'liquid', [GLYCEROL_X, FLOOR_Y - 0.12, 0.05], [0.4, 0.4, 0.4], [0.2, 0.15, 0.97],
      ['glycerol outlet', 'vortex breaker', 'bottom outlet', 'glycerol', 'glycerine'], { focusPadding: 2.6 }),
    t('lv101', 'LV-101', 'Glycerol Level Valve', 'valve_instrument', 'liquid', [LV101_POS[0], LV101_POS[1] + 0.2, LV101_POS[2]], [0.3, 0.5, 0.3], [0.35, 0.3, 0.89],
      ['lv-101', 'lv101', 'level valve', 'glycerol valve'], { focusPadding: 2.2, isPrimaryTag: true }),
    t('lt101', 'LT-101', 'Interface Gauge', 'valve_instrument', 'instrumentation', [BRIDLE[0], FLOOR_Y + 0.55, BRIDLE[2]], [0.3, 1.3, 0.3], [-0.45, 0.15, 0.88],
      ['lt-101', 'lt101', 'lic-101', 'level', 'level gauge', 'interface gauge'], { isPrimaryTag: true }),
    t('ti101', 'TI-101', 'Feed Temperature', 'valve_instrument', 'instrumentation', [TI_X, TOP_Y + 0.24 + T.topLift * u1, 0], [0.2, 0.3, 0.2], [0.1, 0.35, 0.93],
      ['ti-101', 'ti101', 'temperature', 'thermometer'], { focusPadding: 2.8, isPrimaryTag: true }),
    t('vent', 'PSV-101', 'Vent and Nitrogen Blanket', 'valve_instrument', 'vapour', [VENT_X, TOP_Y + 0.4 + T.topLift * u1, 0], [0.3, 0.5, 0.3], [0.35, 0.35, 0.87],
      ['vent', 'psv-101', 'psv101', 'nitrogen', 'blanket', 'relief valve'], { focusPadding: 2.4, isPrimaryTag: true }),
  ].map((p) => (p.id === 'shell' ? { ...p, boundsSize: [4.2, 2 * SHELL_RO, 2 * SHELL_RO] as [number, number, number] } : p));
}
