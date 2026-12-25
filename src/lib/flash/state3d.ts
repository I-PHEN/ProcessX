import type { Flash3dState } from '@/lib/three/types';
import { BASELINE_FLASH_INPUT, type FlashResult } from './schema';
import { V102 } from './solver';

/** FV-300 throttles the feed into V-102: its opening follows the feed rate at a steady drop. */
export function fv300OpeningPct(feedKgH: number): number {
  return Math.max(5, Math.min(100, 18 + 42 * (feedKgH / BASELINE_FLASH_INPUT.feedFlowKgH)));
}

export function resultToFlash3dState(res: FlashResult, inService = true): Flash3dState {
  return {
    inService,
    levelPct: res.levelPct,
    levelM: res.levelM,
    foamHeightM: res.foamHeightM,
    tempC: res.core.tempC,
    feedTempC: res.inputs.feedTempC,
    pressureBar: res.actualPressureBar,
    vacuumOn: res.inputs.vacuumOn,
    vapourMolPct: res.vapourMolPct,
    vapourVelocityMs: res.vapourVelocityMs,
    loadFrac: res.loadFrac,
    entrainedKgH: res.entrainedKgH,
    carryOverKgH: res.carryOverKgH,
    demister: res.inputs.demister,
    inletDevice: res.inputs.inletDevice,
    flashing: res.core.regime !== 'subcooled' && res.vapourKmolH > 1e-3,
    yPo: res.core.y.po,
    poRecoveryPct: res.poRecoveryPct,
    meshDpMbar: res.meshDpMbar,
    pv105OpeningPct: res.pv105OpeningPct,
    lv105OpeningPct: res.lv105OpeningPct,
    fv300OpeningPct: fv300OpeningPct(res.feedKgH),
    npshMarginRatio: res.npshMarginRatio,
    liquidM3h: res.liquidM3h,
    feedM3s: res.liquidKgH > 0 ? (res.liquidM3h / 3600) * (res.feedKgH / res.liquidKgH) : 0,
    vapourM3s: (res.vapourKmolH * 0.083145 * (res.core.tempC + 273.15)) / (3600 * Math.max(0.02, res.actualPressureBar)),
    warnings: res.warnings.map((w) => w.code),
  };
}

/** V-102 standing bypassed in the plant: blocked in, empty of flow, level held. */
export function bypassedFlash3dState(): Flash3dState {
  return {
    inService: false,
    levelPct: 50,
    levelM: V102.levelZeroM + V102.levelSpanM * 0.5,
    foamHeightM: 0,
    tempC: 25,
    feedTempC: 25,
    pressureBar: 1.0,
    vacuumOn: false,
    vapourMolPct: 0,
    vapourVelocityMs: 0,
    loadFrac: 0,
    entrainedKgH: 0,
    carryOverKgH: 0,
    demister: 'mesh',
    inletDevice: 'vane',
    flashing: false,
    yPo: 0,
    poRecoveryPct: 0,
    meshDpMbar: 0,
    pv105OpeningPct: 0,
    lv105OpeningPct: 0,
    fv300OpeningPct: 0,
    npshMarginRatio: 0,
    liquidM3h: 0,
    warnings: [],
  };
}
