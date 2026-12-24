/** Callout anchors and camera framing for every selectable part of K-101, from the model's own layout. */
import {
  ANALYSER, AXIS_Y, BEARING_X, CASING, CHECK_VALVE, COOLER, DIFFUSER_R, DISCHARGE_VALVE, FLOW_METER, GAUGE, GEARBOX, MOTOR,
  RECYCLE_VALVE, SEAL_X, SHAFT, STRAINER, TEARDOWN, VOLUTE, WHEEL_R, WHEELS,
} from '@/lib/compressor/layout';
import { computeTeardownFactors, type SpatialTarget } from './spatialRegistry';

export function buildCompressorSpatialTargets(opts: { explode?: number } = {}): SpatialTarget[] {
  const { u1, u2, u3 } = computeTeardownFactors(opts.explode ?? 0);
  const casingZ = TEARDOWN.casingZ * u1;
  const stillY = TEARDOWN.stillY * u2;
  const rotorZ = TEARDOWN.rotorZ * u3;
  const endX = TEARDOWN.endX * u3;
  type P3 = [number, number, number];
  const t = (
    id: string, tag: string, title: string,
    category: SpatialTarget['category'], subsystem: SpatialTarget['subsystem'],
    anchor: P3, boundsSize: P3, viewNormal: P3, aliases: string[], extra: Partial<SpatialTarget> = {},
  ): SpatialTarget => ({
    id, tag, title, category, subsystem, anchor, boundsSize, viewNormal,
    focusPadding: 1.6, fov: 38, calloutOffset: [0.3, 0.35, 0.2], aliases, ...extra,
  });
  return [
    t('casing', 'K-101', 'Compressor Casing', 'vessel', 'casing', [CASING.x1 - 0.25, AXIS_Y + 0.45, 0.38 + casingZ], [1.6, 1.3, 1.3], [-0.2, 0.3, 0.93],
      ['casing', 'compressor', 'k-101', 'barrel', 'body', 'surge'], { focusPadding: 1.8, isPrimaryTag: true }),
    t('impellers', 'Wheels', 'Impellers', 'internal', 'rotor', [WHEELS[1], AXIS_Y + 0.08, WHEEL_R * 0.8 + rotorZ], [0.9, 0.45, 0.45], [-0.3, 0.25, 0.92],
      ['impeller', 'impellers', 'wheel', 'wheels', 'blades', 'vanes'], { focusPadding: 1.7, isPrimaryTag: true }),
    t('shaft', 'Shaft', 'Shaft', 'internal', 'rotor', [SHAFT.x1 - 0.55 + endX * 0.3, AXIS_Y, SHAFT.r + rotorZ], [2.3, 0.2, 0.2], [-0.15, 0.3, 0.94],
      ['shaft', 'rotor', 'spindle'], { focusPadding: 1.2 }),
    t('diffusers', 'Diffusers', 'Diffusers', 'internal', 'casing', [WHEELS[0] + 0.14, AXIS_Y - 0.12 + stillY, DIFFUSER_R * 0.92], [1.1, 0.9, 0.9], [-0.35, 0.2, 0.91],
      ['diffuser', 'diffusers', 'diaphragm', 'return channel', 'stator'], { focusPadding: 1.5 }),
    t('volute', 'Volute', 'Volute', 'internal', 'casing', [VOLUTE.x, AXIS_Y - 0.1 + stillY, VOLUTE.r + 0.08], [0.3, 0.95, 0.95], [0.2, 0.25, 0.95],
      ['volute', 'scroll', 'collector', 'snail'], { focusPadding: 1.6 }),
    t('seals', 'Seals', 'Shaft Seals', 'internal', 'rotor', [SEAL_X[1] + endX * 0.6, AXIS_Y + 0.06, 0.13 + rotorZ], [0.12, 0.3, 0.3], [0.5, 0.25, 0.83],
      ['seal', 'seals', 'gas seal', 'dry gas seal', 'labyrinth'], { focusPadding: 2.4 }),
    t('bearings', 'Bearings', 'Journal and Thrust Bearings', 'internal', 'rotor', [BEARING_X[1] + endX, AXIS_Y + 0.1, 0.16 + rotorZ], [0.35, 0.4, 0.4], [0.55, 0.28, 0.79],
      ['bearing', 'bearings', 'thrust bearing', 'journal bearing', 'thrust collar'], { focusPadding: 2.1, isPrimaryTag: true }),
    t('motor', 'KM-101', 'Electric Motor', 'vessel', 'drive', [(MOTOR.x0 + MOTOR.x1) / 2, AXIS_Y + 0.15, MOTOR.r], [1.6, 1.2, 1.1], [-0.3, 0.25, 0.92],
      ['motor', 'driver', 'km-101', 'drive', 'electric motor'], { focusPadding: 2.3, isPrimaryTag: true }),
    t('gearbox', 'Gearbox', 'Speed-increasing Gearbox', 'vessel', 'drive', [(GEARBOX.x0 + GEARBOX.x1) / 2, AXIS_Y + 0.1, 0.36], [0.75, 0.95, 0.75], [-0.2, 0.3, 0.93],
      ['gearbox', 'gear', 'coupling', 'gears'], { focusPadding: 2.4 }),
    t('strainer', 'ST-101', 'Suction Strainer', 'valve_instrument', 'suction', [STRAINER[0], STRAINER[1], STRAINER[2] + 0.2], [0.5, 0.7, 0.5], [-0.3, 0.25, 0.92],
      ['strainer', 'filter', 'st-101', 'basket', 'suction strainer'], { focusPadding: 1.9, isPrimaryTag: true }),
    t('flow_meter', 'FT-101', 'Suction Flow Meter', 'valve_instrument', 'instrumentation', [FLOW_METER[0], FLOW_METER[1] + 0.2, FLOW_METER[2] + 0.12], [0.35, 0.6, 0.4], [-0.2, 0.25, 0.95],
      ['flow meter', 'ft-101', 'flow', 'flow transmitter'], { focusPadding: 3, isPrimaryTag: true }),
    t('gas_analyser', 'AT-101', 'Gas Analyser', 'valve_instrument', 'instrumentation', [ANALYSER[0], ANALYSER[1], ANALYSER[2] + 0.14], [0.3, 0.4, 0.2], [-0.1, 0.2, 0.97],
      ['analyser', 'analyzer', 'gas analyser', 'at-101', 'composition', 'gas weight', 'chromatograph'], { focusPadding: 5, isPrimaryTag: true }),
    t('pressure_gauge', 'PI-101', 'Discharge Pressure Gauge', 'valve_instrument', 'instrumentation', [GAUGE[0], GAUGE[1], GAUGE[2]], [0.25, 0.25, 0.2], [0.2, 0.2, 0.96],
      ['pressure gauge', 'pi-101', 'discharge pressure', 'gauge'], { focusPadding: 3, isPrimaryTag: true }),
    t('cooler', 'E-101', 'Gas Cooler', 'vessel', 'discharge', [COOLER.x, 1.5, COOLER.z + COOLER.r], [0.8, 2.1, 0.8], [0.15, 0.2, 0.97],
      ['cooler', 'aftercooler', 'e-101', 'gas cooler'], { focusPadding: 1.9, isPrimaryTag: true }),
    t('check_valve', 'NRV-101', 'Check Valve', 'valve_instrument', 'discharge', [CHECK_VALVE[0], CHECK_VALVE[1] + 0.08, CHECK_VALVE[2] + 0.18], [0.4, 0.45, 0.4], [0.1, 0.3, 0.95],
      ['check valve', 'nrv-101', 'non-return valve', 'one way valve'], { focusPadding: 2 }),
    t('discharge_valve', 'PV-101', 'Discharge Valve', 'valve_instrument', 'discharge', [DISCHARGE_VALVE[0], DISCHARGE_VALVE[1] + 0.15, DISCHARGE_VALVE[2] + 0.15], [0.6, 1.0, 0.6], [0.25, 0.25, 0.93],
      ['discharge valve', 'pv-101', 'outlet valve', 'pipeline valve'], { focusPadding: 1.8, isPrimaryTag: true }),
    t('recycle_valve', 'FV-101', 'Anti-surge Recycle Valve', 'valve_instrument', 'discharge', [RECYCLE_VALVE[0], RECYCLE_VALVE[1] + 0.1, RECYCLE_VALVE[2] + 0.12], [0.6, 0.8, 0.5], [-0.15, 0.25, 0.95],
      ['recycle valve', 'fv-101', 'anti-surge valve', 'recycle', 'bypass', 'spill back'], { focusPadding: 1.9, isPrimaryTag: true }),
  ];
}
