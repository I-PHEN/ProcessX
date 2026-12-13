import { FLASH_SPEC } from './solver';
import type { FlashAutopsyCase, FlashResult } from './schema';

export { FLASH_SPEC, flashInSpec } from './solver';

export interface FlashComparison {
  poToColumnDeltaKgH: number;
  poRecoveryDeltaPts: number;
  meohToVapourDeltaPts: number;
  vapourDeltaKgH: number;
  drumTempDeltaC: number;
  loadDeltaPts: number;
  carryOverDeltaKgH: number;
  npshMarginDelta: number;
}

export function compareFlashRuns(baseline: FlashResult, current: FlashResult): FlashComparison {
  return {
    poToColumnDeltaKgH: current.poToColumnKgH - baseline.poToColumnKgH,
    poRecoveryDeltaPts: current.poRecoveryPct - baseline.poRecoveryPct,
    meohToVapourDeltaPts: current.meohToVapourPct - baseline.meohToVapourPct,
    vapourDeltaKgH: current.vapourKgH - baseline.vapourKgH,
    drumTempDeltaC: current.core.tempC - baseline.core.tempC,
    loadDeltaPts: (current.loadFrac - baseline.loadFrac) * 100,
    carryOverDeltaKgH: current.carryOverKgH - baseline.carryOverKgH,
    npshMarginDelta: current.npshMarginRatio - baseline.npshMarginRatio,
  };
}

export interface RecoveryCheck {
  label: string;
  value: string;
  ok: boolean;
}

const DEMISTER_LABEL: Record<FlashResult['inputs']['demister'], string> = {
  mesh: 'Mesh pad, clean',
  plugged: 'Mesh pad, plugged',
  damaged: 'Mesh pad, torn',
  none: 'No mesh pad',
};

/** Each recovery criterion of a fault case, checked against the live result. */
export function checkFlashRecovery(c: FlashAutopsyCase, r: FlashResult): { checks: RecoveryCheck[]; recovered: boolean } {
  const rc = c.recovery;
  const i = r.inputs;
  const checks: RecoveryCheck[] = [];
  if (rc.requireVacuum) checks.push({ label: 'Vacuum system running', value: i.vacuumOn ? 'Running' : 'Tripped', ok: i.vacuumOn });
  if (rc.maxPoToColumnKgH !== undefined)
    checks.push({ label: `PO to T-101 ≤ ${rc.maxPoToColumnKgH} kg/h`, value: `${r.poToColumnKgH.toFixed(0)} kg/h`, ok: r.poToColumnKgH <= rc.maxPoToColumnKgH });
  if (rc.maxCarryOverKgH !== undefined)
    checks.push({ label: `Carry-over ≤ ${rc.maxCarryOverKgH} kg/h`, value: `${r.carryOverKgH.toFixed(1)} kg/h`, ok: r.carryOverKgH <= rc.maxCarryOverKgH });
  if (rc.maxLoadFrac !== undefined)
    checks.push({ label: `Vapour load ≤ ${Math.round(rc.maxLoadFrac * 100)} %`, value: `${(r.loadFrac * 100).toFixed(0)} %`, ok: r.loadFrac <= rc.maxLoadFrac });
  if (rc.minResidenceMin !== undefined)
    checks.push({ label: `Residence ≥ ${rc.minResidenceMin} min`, value: `${r.residenceMin.toFixed(1)} min`, ok: r.residenceMin >= rc.minResidenceMin });
  if (rc.minNpshMarginRatio !== undefined)
    checks.push({ label: `P-101 NPSH margin ≥ ${rc.minNpshMarginRatio}`, value: `${r.npshMarginRatio.toFixed(2)}×`, ok: r.npshMarginRatio >= rc.minNpshMarginRatio });
  if (rc.requireDemister)
    checks.push({ label: 'Mesh pad clean and whole', value: DEMISTER_LABEL[i.demister], ok: i.demister === 'mesh' });
  if (rc.maxFoamingPct !== undefined)
    checks.push({ label: `Foaming ≤ ${rc.maxFoamingPct} %`, value: `${i.foamingPct.toFixed(0)} %`, ok: i.foamingPct <= rc.maxFoamingPct });
  if (rc.minLevelPct !== undefined)
    checks.push({ label: `Level ≥ ${rc.minLevelPct} %`, value: `${i.levelSetPct.toFixed(0)} %`, ok: i.levelSetPct >= rc.minLevelPct });
  if (rc.maxLevelPct !== undefined)
    checks.push({ label: `Level ≤ ${rc.maxLevelPct} %`, value: `${i.levelSetPct.toFixed(0)} %`, ok: i.levelSetPct <= rc.maxLevelPct });
  return { checks, recovered: checks.length > 0 && checks.every((c2) => c2.ok) };
}

/** Short label for the headline badge. */
export function flashStatusBadge(r: FlashResult): { label: string; tone: 'ok' | 'warning' | 'critical' } {
  const crit = r.warnings.find((w) => w.severity === 'critical');
  if (!r.inputs.vacuumOn) return { label: 'Vacuum lost', tone: 'critical' };
  if (crit) {
    const map: Partial<Record<string, string>> = {
      VAPOUR_OVERLOAD: 'Overloaded',
      MESH_FLOODING: 'Pad flooding',
      MESH_DAMAGED: 'Pad torn',
      CARRY_OVER: 'Carry-over',
      FROTH_HIGH: 'Foaming over',
      FOAMING: 'Foaming',
      NPSH_LOW: 'P-101 short of NPSH',
      PO_SLIP: 'PO slipping',
    };
    return { label: map[crit.code] ?? 'Off spec', tone: 'critical' };
  }
  if (r.core.regime === 'subcooled') return { label: 'Not flashing', tone: 'warning' };
  if (r.poToColumnKgH > FLASH_SPEC.maxPoToColumnKgH) return { label: 'PO slipping', tone: 'warning' };
  if (r.carryOverKgH > FLASH_SPEC.maxCarryOverKgH) return { label: 'Carry-over', tone: 'warning' };
  if (r.loadFrac > FLASH_SPEC.maxLoadFrac) return { label: 'High load', tone: 'warning' };
  if (r.npshMarginRatio < FLASH_SPEC.minNpshMarginRatio) return { label: 'Low NPSH', tone: 'warning' };
  if (r.residenceMin < FLASH_SPEC.minResidenceMin) return { label: 'Short holdup', tone: 'warning' };
  return { label: 'In spec', tone: 'ok' };
}
