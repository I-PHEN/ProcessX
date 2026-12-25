/**
 * Callout anchors and camera framing for every selectable part of the P-100 skid.
 * Coordinates come from src/lib/pump/layout.ts, the same numbers the 3D model is built from.
 */

import {
  AXIS_Y,
  CASING_X,
  CHECK_VALVE_Y,
  COUPLING_X,
  DISCHARGE_Y,
  FT100_X,
  FV100_X,
  HV101_X,
  MOTOR_X,
  PUMP_B_Z,
  STRAINER_X,
  TANK_BOTTOM_Y,
  TANK_HEIGHT,
  TANK_X,
  TANK_Z,
  TEARDOWN,
  VFD_POS,
} from '@/lib/pump/layout';
import { computeTeardownFactors, type SpatialTarget } from './spatialRegistry';

export interface PumpSpatialOptions {
  explode?: number;
}

export function buildPumpSpatialTargets(opts: PumpSpatialOptions = {}): SpatialTarget[] {
  const { u1, u2, u3 } = computeTeardownFactors(opts.explode ?? 0);
  const rotorDx = TEARDOWN.rotorSlideX * u2;
  const motorDx = TEARDOWN.motorSlideX * u2;
  const impellerDy = TEARDOWN.impellerLiftY * u3;
  const guardDy = TEARDOWN.guardLiftY * u1;
  const motorMid = (MOTOR_X[0] + MOTOR_X[1]) / 2;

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
    id,
    tag,
    title,
    category,
    subsystem,
    anchor,
    boundsSize,
    viewNormal,
    focusPadding: 1.5,
    fov: 34,
    calloutOffset: [0.18, 0.26, 0.12],
    aliases,
    ...extra,
  });

  return [
    t('casing', 'P-100A', 'Volute Casing', 'vessel', 'casing', [CASING_X, AXIS_Y, 0], [0.22, 0.42, 0.42], [0.35, 0.3, 0.88],
      ['casing', 'volute', 'pump', 'p-100', 'p100', 'p-100a', 'pump casing'], { isPrimaryTag: true }),
    t('impeller', 'Impeller', 'Closed Radial Impeller', 'internal', 'rotor', [CASING_X - 0.002 + rotorDx, AXIS_Y + impellerDy, 0], [0.06, 0.22, 0.22], [0.25, 0.2, 0.95],
      ['impeller', 'vanes', 'blades', 'eye', 'trim', 'impeller diameter'], { focusPadding: 2.8, isPrimaryTag: true }),
    t('wear_rings', 'Wear Rings', 'Casing and Impeller Wear Rings', 'internal', 'rotor', [CASING_X - 0.05 + rotorDx, AXIS_Y + impellerDy, 0], [0.04, 0.09, 0.09], [0.2, 0.25, 0.95],
      ['wear ring', 'wear rings', 'clearance', 'leakage'], { focusPadding: 2.4 }),
    t('mech_seal', 'Mech. Seal', 'Cartridge Mechanical Seal', 'internal', 'rotor', [-0.45 + rotorDx, AXIS_Y, 0], [0.07, 0.12, 0.12], [0.3, 0.35, 0.89],
      ['seal', 'mechanical seal', 'plan 11'], { focusPadding: 2.4 }),
    t('bearing_frame', 'Bearing Frame', 'Bearing Frame and Shaft', 'vessel', 'rotor', [-0.3 + rotorDx, AXIS_Y, 0], [0.34, 0.2, 0.18], [0.3, 0.4, 0.86],
      ['bearing', 'bearings', 'bearing frame', 'shaft', 'vibration']),
    t('coupling', 'Coupling', 'Spacer Coupling and Guard', 'vessel', 'drive', [(COUPLING_X[0] + COUPLING_X[1]) / 2 + rotorDx * 0.5, AXIS_Y + guardDy, 0], [0.18, 0.22, 0.22], [0.3, 0.45, 0.84],
      ['coupling', 'guard', 'spacer', 'rotation']),
    t('motor', 'M-100', '7.5 kW IE3 Motor', 'vessel', 'drive', [motorMid + motorDx, AXIS_Y, 0], [0.6, 0.3, 0.3], [0.35, 0.35, 0.87],
      ['motor', 'm-100', 'm100', 'drive', 'current', 'amps'], { isPrimaryTag: true }),
    t('vfd', 'VFD-100', 'Variable Frequency Drive', 'valve_instrument', 'drive', [VFD_POS[0], 0.95, VFD_POS[2]], [0.5, 0.9, 0.3], [0.2, 0.2, 0.96],
      ['vfd', 'vfd-100', 'speed', 'drive speed', 'frequency', 'inverter'], { isPrimaryTag: true }),
    t('baseplate', 'Baseplate', 'Grouted Baseplate', 'vessel', 'supports', [0, 0.22, 0], [1.9, 0.12, 0.56], [0.3, 0.6, 0.74],
      ['baseplate', 'skid', 'plinth', 'alignment']),
    t('t100', 'T-100', 'Feed Tank', 'vessel', 'suction', [TANK_X, TANK_BOTTOM_Y + TANK_HEIGHT * 0.55, TANK_Z], [1.3, 2.3, 1.3], [0.55, 0.25, 0.8],
      ['tank', 't-100', 't100', 'feed tank', 'level', 'suction tank', 'vortex'], { focusPadding: 1.3, fov: 38, isPrimaryTag: true }),
    t('suction_line', 'Suction Line', '3" Suction Line', 'vessel', 'suction', [-1.15, AXIS_Y, 0], [1.6, 0.12, 0.12], [0.2, 0.45, 0.87],
      ['suction line', 'suction pipe', 'suction side', 'reducer', 'suction', 'inlet pipe', 'inlet']),
    t('discharge_line', 'Discharge Line', '2" Discharge Line', 'vessel', 'discharge', [CASING_X + 0.35, DISCHARGE_Y, 0], [1.2, 0.5, 0.12], [0.25, 0.35, 0.9],
      ['discharge line', 'discharge pipe', 'discharge side', 'discharge', 'outlet pipe', 'outlet']),
    t('strainer', 'Y-100', 'Suction Basket Strainer', 'valve_instrument', 'suction', [STRAINER_X, AXIS_Y + 0.05, 0], [0.22, 0.34, 0.22], [0.25, 0.4, 0.88],
      ['strainer', 'y-100', 'y100', 'basket', 'filter'], { isPrimaryTag: true }),
    t('hv101', 'HV-101', 'Suction Gate Valve', 'valve_instrument', 'suction', [HV101_X, AXIS_Y + 0.12, 0], [0.18, 0.4, 0.2], [0.25, 0.35, 0.9],
      ['hv-101', 'hv101', 'suction valve', 'gate valve', 'isolation valve'], { isPrimaryTag: true }),
    t('pi101', 'PI-101', 'Suction Pressure Gauge', 'valve_instrument', 'instrumentation', [-0.7, AXIS_Y + 0.22, 0.02], [0.1, 0.12, 0.1], [0.15, 0.2, 0.97],
      ['pi-101', 'pi101', 'suction gauge', 'suction pressure', 'vacuum'], { focusPadding: 2.6, isPrimaryTag: true }),
    t('pi102', 'PI-102', 'Discharge Pressure Gauge', 'valve_instrument', 'instrumentation', [CASING_X + 0.1, 0.96, 0.02], [0.1, 0.12, 0.1], [0.15, 0.2, 0.97],
      ['pi-102', 'pi102', 'discharge gauge', 'discharge pressure'], { focusPadding: 2.6, isPrimaryTag: true }),
    t('check_valve', 'NRV-100', 'Swing Check Valve', 'valve_instrument', 'discharge', [CASING_X, CHECK_VALVE_Y, 0], [0.14, 0.2, 0.14], [0.3, 0.3, 0.9],
      ['check valve', 'nrv', 'nrv-100', 'non-return valve']),
    t('fv100', 'FV-100', 'Flow Control Valve', 'valve_instrument', 'discharge', [FV100_X, DISCHARGE_Y + 0.12, 0], [0.26, 0.55, 0.24], [0.3, 0.25, 0.92],
      ['fv-100', 'fv100', 'control valve', 'discharge valve', 'throttle', 'valve'], { isPrimaryTag: true }),
    t('ft100', 'FT-100', 'Magnetic Flowmeter', 'valve_instrument', 'instrumentation', [FT100_X, DISCHARGE_Y, 0], [0.2, 0.24, 0.16], [0.25, 0.3, 0.92],
      ['ft-100', 'ft100', 'flowmeter', 'flow meter', 'flow'], { isPrimaryTag: true }),
    t('p100b', 'P-100B', 'Standby Pump', 'vessel', 'casing', [CASING_X + 0.4, AXIS_Y, PUMP_B_Z], [1.6, 0.5, 0.5], [0.3, 0.45, 0.84],
      ['p-100b', 'p100b', 'standby', 'spare pump', 'parallel', 'second pump'], { focusPadding: 1.3, isPrimaryTag: true }),
  ];
}

/** Ring overlay for the selected part (radius in metres, rotation as Euler XYZ). */
export function computePumpHighlightRing(
  partId: string,
  targets: SpatialTarget[],
): { anchor: [number, number, number]; ringRadius: number; ringRotation: [number, number, number] } | null {
  const found = targets.find((tt) => tt.id === partId);
  if (!found) return null;
  const axial = partId === 'casing' || partId === 'impeller' || partId === 'wear_rings' || partId === 'mech_seal';
  return {
    anchor: found.anchor,
    ringRadius: Math.max(found.boundsSize[1], found.boundsSize[2]) * 0.62,
    ringRotation: axial ? [0, Math.PI / 2, 0] : [Math.PI / 2, 0, 0],
  };
}
