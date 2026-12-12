import { PUMP_FEED_MIN_M3H } from './solver';
import type { PumpAutopsyCase, PumpResult } from './schema';

/** R-100 needs at least this feed (m³/h). */
export const PUMP_SPEC_MIN_FLOW = PUMP_FEED_MIN_M3H;
/** NPSH margin ratio the lab treats as healthy. */
export const PUMP_SPEC_MIN_NPSH_RATIO = 1.5;
/** Bearing-housing vibration above this is zone C (mm/s RMS). */
export const PUMP_SPEC_MAX_VIBRATION = 4.5;

export function pumpInSpec(r: PumpResult): boolean {
  return (
    r.flowM3h >= PUMP_SPEC_MIN_FLOW &&
    r.npshMarginRatio >= PUMP_SPEC_MIN_NPSH_RATIO &&
    r.vibrationMmS < PUMP_SPEC_MAX_VIBRATION &&
    r.motorLoadPct <= 100 &&
    !r.inputs.reverseRotation
  );
}

export interface PumpComparison {
  flowDeltaM3h: number;
  headDeltaM: number;
  efficiencyDeltaPts: number;
  electricalDeltaKW: number;
  electricalDeltaPct: number;
  npshMarginDeltaM: number;
  vibrationDeltaMmS: number;
  annualCostDeltaUsd: number;
}

export function comparePumpRuns(baseline: PumpResult, current: PumpResult): PumpComparison {
  return {
    flowDeltaM3h: current.flowM3h - baseline.flowM3h,
    headDeltaM: current.headM - baseline.headM,
    efficiencyDeltaPts: current.efficiencyPct - baseline.efficiencyPct,
    electricalDeltaKW: current.electricalPowerKW - baseline.electricalPowerKW,
    electricalDeltaPct:
      ((current.electricalPowerKW - baseline.electricalPowerKW) / Math.max(0.01, baseline.electricalPowerKW)) * 100,
    npshMarginDeltaM: current.npshMarginM - baseline.npshMarginM,
    vibrationDeltaMmS: current.vibrationMmS - baseline.vibrationMmS,
    annualCostDeltaUsd: current.annualCostUsd - baseline.annualCostUsd,
  };
}

export interface RecoveryCheck {
  label: string;
  value: string;
  ok: boolean;
}

/** Each recovery criterion of a fault case, checked against the live result. */
export function checkPumpRecovery(c: PumpAutopsyCase, r: PumpResult): { checks: RecoveryCheck[]; recovered: boolean } {
  const rc = c.recovery;
  const i = r.inputs;
  const checks: RecoveryCheck[] = [];
  if (rc.minFlowM3h !== undefined)
    checks.push({ label: `Feed ≥ ${rc.minFlowM3h} m³/h`, value: `${r.flowM3h.toFixed(1)} m³/h`, ok: r.flowM3h >= rc.minFlowM3h });
  if (rc.minNpshMarginRatio !== undefined)
    checks.push({
      label: `NPSH margin ratio ≥ ${rc.minNpshMarginRatio}`,
      value: r.npshMarginRatio.toFixed(2),
      ok: r.npshMarginRatio >= rc.minNpshMarginRatio,
    });
  if (rc.maxVibrationMmS !== undefined)
    checks.push({ label: `Vibration < ${rc.maxVibrationMmS} mm/s`, value: `${r.vibrationMmS.toFixed(1)} mm/s`, ok: r.vibrationMmS < rc.maxVibrationMmS });
  if (rc.minEfficiencyPct !== undefined)
    checks.push({ label: `Efficiency ≥ ${rc.minEfficiencyPct} %`, value: `${r.efficiencyPct.toFixed(1)} %`, ok: r.efficiencyPct >= rc.minEfficiencyPct });
  if (rc.maxMotorLoadPct !== undefined)
    checks.push({ label: `Motor load ≤ ${rc.maxMotorLoadPct} %`, value: `${r.motorLoadPct.toFixed(0)} %`, ok: r.motorLoadPct <= rc.maxMotorLoadPct });
  if (rc.requireForwardRotation)
    checks.push({ label: 'Rotation forward', value: i.reverseRotation ? 'Reverse' : 'Forward', ok: !i.reverseRotation });
  if (rc.maxGasVolPct !== undefined)
    checks.push({ label: `Gas ≤ ${rc.maxGasVolPct} %`, value: `${i.gasVolPct.toFixed(1)} %`, ok: i.gasVolPct <= rc.maxGasVolPct });
  if (rc.maxStrainerBlockagePct !== undefined)
    checks.push({
      label: `Strainer blockage ≤ ${rc.maxStrainerBlockagePct} %`,
      value: `${i.strainerBlockagePct.toFixed(0)} %`,
      ok: i.strainerBlockagePct <= rc.maxStrainerBlockagePct,
    });
  if (rc.maxWearRingClearanceMm !== undefined)
    checks.push({
      label: `Ring clearance ≤ ${rc.maxWearRingClearanceMm} mm`,
      value: `${i.wearRingClearanceMm.toFixed(2)} mm`,
      ok: i.wearRingClearanceMm <= rc.maxWearRingClearanceMm,
    });
  if (rc.minSuctionValveOpeningPct !== undefined)
    checks.push({
      label: `HV-101 ≥ ${rc.minSuctionValveOpeningPct} % open`,
      value: `${i.suctionValveOpeningPct.toFixed(0)} %`,
      ok: i.suctionValveOpeningPct >= rc.minSuctionValveOpeningPct,
    });
  if (rc.minBepRatio !== undefined)
    checks.push({
      label: `Flow per pump ≥ ${Math.round(rc.minBepRatio * 100)} % of BEP`,
      value: `${(r.bepRatio * 100).toFixed(0)} %`,
      ok: r.bepRatio >= rc.minBepRatio,
    });
  if (rc.maxPumpsRunning !== undefined)
    checks.push({ label: `Pumps running ≤ ${rc.maxPumpsRunning}`, value: String(i.pumpsRunning), ok: i.pumpsRunning <= rc.maxPumpsRunning });
  return { checks, recovered: checks.length > 0 && checks.every((c2) => c2.ok) };
}
