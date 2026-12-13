/**
 * Callout anchors and camera framing for every selectable part of V-102 in its lab.
 * Coordinates come from src/lib/flash/layout.ts, the same numbers the 3D model is built from.
 */

import {
  BRIDLE_HI_Y,
  BRIDLE_LO_Y,
  BRIDLE_RADIUS,
  BRIDLE_YAW,
  BTL_Y,
  E106_Y,
  FLASH_TEARDOWN,
  HEAD_TOP_Y,
  INLET_Y,
  LAB_P101_ORIGIN,
  MESH_BOTTOM_Y,
  MESH_TOP_Y,
  P101_AXIS_Y,
  PI_Y,
  PI_YAW,
  PKG_X,
  PSV_AT,
  PT_AT,
  SHELL_RO,
  TI_Y,
  TI_YAW,
  TTL_Y,
  polar,
} from '@/lib/flash/layout';
import { computeTeardownFactors, type SpatialTarget } from './spatialRegistry';

export interface FlashSpatialOptions {
  explode?: number;
}

export function buildFlashSpatialTargets(opts: FlashSpatialOptions = {}): SpatialTarget[] {
  const { u1, u2, u3 } = computeTeardownFactors(opts.explode ?? 0);
  const headDy = FLASH_TEARDOWN.headLiftY * u1;
  const meshDy = FLASH_TEARDOWN.headLiftY * u1 * 0.6 + FLASH_TEARDOWN.meshLiftY * u2;
  const vaneDx = FLASH_TEARDOWN.vaneSlideX * u3;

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
    fov: 36,
    calloutOffset: [0.3, 0.35, 0.2],
    aliases,
    ...extra,
  });

  const bridleMid = polar(BRIDLE_YAW, BRIDLE_RADIUS, (BRIDLE_LO_Y + BRIDLE_HI_Y) / 2);
  /** Look at a shell-mounted instrument square on, leaning a little towards the front of the hall. */
  const faceOn = (yaw: number): [number, number, number] => {
    const x = Math.sin(yaw);
    const z = Math.cos(yaw) + 0.35;
    const y = 0.18;
    const len = Math.hypot(x, y, z);
    return [x / len, y / len, z / len];
  };
  return [
    t('shell', 'V-102', 'Vacuum Flash Drum', 'vessel', 'vessel', [0, (BTL_Y + TTL_Y) / 2, 0], [1.3, 3.6, 1.3], [0.3, 0.2, 0.93],
      ['shell', 'drum', 'v-102', 'v102', 'flash drum', 'flash', 'vessel', 'knock-out drum', 'separator'], { focusPadding: 1.25, fov: 40, isPrimaryTag: true }),
    t('skirt', 'Skirt', 'Fire-proofed Support Skirt', 'vessel', 'supports', [0, BTL_Y * 0.5, 0], [1.3, BTL_Y, 1.3], [0.35, 0.3, 0.89],
      ['skirt', 'support', 'elevation', 'height']),
    t('inlet_device', 'Vane Inlet', 'Vane Inlet Device', 'internal', 'internals', [-0.25 + vaneDx, INLET_Y, 0], [0.7, 0.4, 0.6], [0.2, 0.25, 0.95],
      ['inlet device', 'vane', 'vanes', 'schoepentoeter', 'inlet', 'feed nozzle', 'n1'], { focusPadding: 2.2, isPrimaryTag: true }),
    t('mesh_pad', 'Mesh Pad', 'Wire Mesh Demister', 'internal', 'internals', [0, (MESH_BOTTOM_Y + MESH_TOP_Y) / 2 + meshDy, 0], [1.2, 0.2, 1.2], [0.2, 0.35, 0.92],
      ['mesh pad', 'mesh', 'demister', 'mist eliminator', 'pad', 'wire mesh'], { focusPadding: 1.8, isPrimaryTag: true }),
    t('vortex_breaker', 'Vortex Breaker', 'Cross-plate Vortex Breaker', 'internal', 'internals', [0, BTL_Y - 0.12, 0], [0.4, 0.2, 0.4], [0.2, 0.4, 0.9],
      ['vortex breaker', 'vortex', 'outlet', 'n3'], { focusPadding: 2.6 }),
    t('lt105', 'LT-105', 'Level Bridle and Gauge Glass', 'valve_instrument', 'instrumentation', bridleMid, [0.25, BRIDLE_HI_Y - BRIDLE_LO_Y + 0.2, 0.25], faceOn(BRIDLE_YAW),
      ['lt-105', 'lt105', 'lg-105', 'level', 'level transmitter', 'gauge glass', 'lic-105', 'bridle'], { isPrimaryTag: true }),
    t('ti105', 'TI-105', 'Drum Temperature', 'valve_instrument', 'instrumentation', polar(TI_YAW, SHELL_RO + 0.15, TI_Y), [0.12, 0.12, 0.2], faceOn(TI_YAW),
      ['ti-105', 'ti105', 'temperature', 'drum temperature', 'thermowell'], { focusPadding: 2.8, isPrimaryTag: true }),
    t('pi105', 'PI-105', 'Drum Vacuum Gauge', 'valve_instrument', 'instrumentation', polar(PI_YAW, SHELL_RO + 0.18, PI_Y), [0.14, 0.14, 0.14], faceOn(PI_YAW),
      ['pi-105', 'pi105', 'vacuum gauge', 'pressure gauge', 'drum pressure', 'gauge'], { focusPadding: 2.8, isPrimaryTag: true }),
    t('pt105', 'PT-105', 'Pressure Transmitter (PIC-105)', 'valve_instrument', 'instrumentation', [PT_AT[0], HEAD_TOP_Y + 0.2 + headDy, PT_AT[1]], [0.15, 0.3, 0.15], [0.3, 0.45, 0.84],
      ['pt-105', 'pt105', 'pic-105', 'pic105', 'pressure controller', 'pressure set point', 'set point']),
    t('psv105', 'PSV-105', 'Pressure Relief Valve', 'valve_instrument', 'vessel', [PSV_AT[0], HEAD_TOP_Y + 0.3 + headDy, PSV_AT[1]], [0.25, 0.45, 0.25], [0.3, 0.45, 0.84],
      ['psv-105', 'psv105', 'relief valve', 'safety valve', 'psv']),
    t('pv105', 'PV-105', 'Vacuum Control Valve', 'valve_instrument', 'vapour', [PKG_X, 3.3, 0], [0.35, 0.5, 0.35], [0.4, 0.25, 0.88],
      ['pv-105', 'pv105', 'vacuum valve', 'pressure control valve', 's-6', 'vapour line', 'overhead'], { isPrimaryTag: true }),
    t('e106', 'E-106', 'Vacuum Condenser and Pump', 'vessel', 'vapour', [PKG_X, (E106_Y[0] + E106_Y[1]) / 2, 0], [1.0, 1.6, 1.0], [0.45, 0.25, 0.86],
      ['e-106', 'e106', 'vp-106', 'vp106', 'vacuum pump', 'vacuum system', 'condenser', 'vacuum package', 'liquid ring'], { isPrimaryTag: true }),
    t('fv300', 'FV-300', 'Feed Let-down Valve', 'valve_instrument', 'feed', [-1.93, 0.65, 0], [0.4, 0.55, 0.3], [0.25, 0.3, 0.92],
      ['fv-300', 'fv300', 'feed valve', 'let-down valve', 's-3', 'feed'], { isPrimaryTag: true }),
    t('p101', 'P-101', 'Column Feed Pump', 'vessel', 'liquid', [LAB_P101_ORIGIN[0], P101_AXIS_Y, LAB_P101_ORIGIN[2]], [0.9, 0.6, 0.45], [0.35, 0.35, 0.87],
      ['p-101', 'p101', 'pump', 'column feed pump', 'npsh'], { isPrimaryTag: true }),
    t('lv105', 'LV-105', 'Level Control Valve', 'valve_instrument', 'liquid', [2.55, 1.6, LAB_P101_ORIGIN[2]], [0.3, 0.45, 0.3], [0.3, 0.3, 0.9],
      ['lv-105', 'lv105', 'level valve', 'level control valve', 's-7'], { isPrimaryTag: true }),
  ];
}
