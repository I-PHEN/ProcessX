import componentsCatalogJson from '@/data/pump/components.json';
import provenanceCatalogJson from '@/data/pump/provenance.json';
import { buildPumpSpatialTargets } from '@/lib/three/pumpSpatial';
import { resolveSpatialAlias } from '@/lib/three/spatialRegistry';
import type { Pump3dState } from '@/lib/three/types';
import { BASELINE_PUMP_INPUT } from './schema';
import { solvePump, solvePumpFlow } from './solver';
import type {
  PumpComponentRecord,
  PumpComponentsCatalog,
  PumpProvenanceCatalog,
  PumpProvenanceEntry,
  PumpResult,
} from './schema';

const componentsCatalog = componentsCatalogJson as PumpComponentsCatalog;
const provenanceCatalog = provenanceCatalogJson as PumpProvenanceCatalog;

const PROVENANCE_BY_ID = new Map<string, PumpProvenanceEntry>(
  provenanceCatalog.entries.map((e) => [e.id, e]),
);

const DEFAULT_PUMP_TARGETS = buildPumpSpatialTargets();

export function getPumpComponentsCatalog(): PumpComponentsCatalog {
  return componentsCatalog;
}

export function normalizePumpComponentId(rawId: string): string {
  const trimmed = rawId.trim().toLowerCase();
  if (!trimmed) return trimmed;
  if (trimmed === 'discharge_line') return 'fv100';
  return resolveSpatialAlias(trimmed, DEFAULT_PUMP_TARGETS)?.id ?? trimmed;
}

export function resolvePumpProvenanceEntries(ids: string[]): PumpProvenanceEntry[] {
  const out: PumpProvenanceEntry[] = [];
  for (const id of ids) {
    const found = PROVENANCE_BY_ID.get(id);
    if (found) out.push(found);
  }
  return out;
}

export function getPumpProvenanceCatalog(): PumpProvenanceCatalog {
  return provenanceCatalog;
}

export function resultToPump3dState(res: PumpResult): Pump3dState {
  const inp = res.inputs;
  const sign = inp.reverseRotation ? -1 : 1;
  return {
    speedRpmA: inp.speedRpm * sign,
    speedRpmB: inp.pumpsRunning === 2 ? inp.speedRpm * sign : 0,
    impellerDiaMm: inp.impellerDiaMm,
    flowM3h: res.flowM3h,
    bepRatio: res.bepRatio,
    headM: res.headM,
    suctionPressureBarG: res.suctionPressureBarG,
    dischargePressureBarG: res.dischargePressureBarG,
    downstreamPressureBarG: res.dischargePressureBarG - res.valveDpBar,
    suctionVelocityMs: res.suctionVelocityMs,
    dischargeVelocityMs: res.dischargeVelocityMs,
    npshMarginRatio: res.npshMarginRatio,
    npshaM: res.npshaM,
    npshrM: res.npshrM,
    cavitationIntensity: res.cavitationIntensity,
    gasVolPct: inp.gasVolPct,
    vibrationMmS: res.vibrationMmS,
    tankLevelM: inp.tankLevelM,
    valveOpeningPct: inp.valveOpeningPct,
    suctionValveOpeningPct: inp.suctionValveOpeningPct,
    strainerBlockagePct: inp.strainerBlockagePct,
    wearRingClearanceMm: inp.wearRingClearanceMm,
    pumpsRunning: inp.pumpsRunning,
    motorLoadPct: res.motorLoadPct,
    liquidTempC: inp.liquidTempC,
    temperatureRiseC: res.temperatureRiseC,
    deadheadHeatingCPerMin: res.deadheadHeatingCPerMin,
    deadhead: res.region === 'deadhead',
    warnings: res.warnings.map((w) => w.code),
  };
}

const r1 = (v: number) => Number(v.toFixed(1));
const r2 = (v: number) => Number(v.toFixed(2));

function buildLiveTelemetry(id: string, r?: PumpResult): Record<string, string | number | boolean> {
  if (!r) return {};
  const inp = r.inputs;
  switch (id) {
    case 'casing':
      return {
        flowM3h: r1(r.flowM3h),
        headM: r1(r.headM),
        bepRatio: r2(r.bepRatio),
        region: r.region,
        radialLoadN: Math.round(r.radialLoadN),
        dischargeBarG: r2(r.dischargePressureBarG),
      };
    case 'impeller':
      return {
        diameterMm: inp.impellerDiaMm,
        speedRpm: inp.speedRpm,
        rotation: inp.reverseRotation ? 'reverse' : 'forward',
        tipSpeedMs: r1((Math.PI * inp.impellerDiaMm * 1e-3 * inp.speedRpm) / 60),
        efficiencyPct: r1(r.efficiencyPct),
        nq: r1(r.specificSpeedNq),
      };
    case 'wear_rings':
      return {
        clearanceMm: r2(inp.wearRingClearanceMm),
        extraLeakageM3h: r2(r.extraLeakageM3h),
        efficiencyLossPts: r1(r.efficiencyLossPts),
      };
    case 'mech_seal':
      return {
        sealChamberBarG: r2(r.suctionPressureBarG + 0.25 * (r.dischargePressureBarG - r.suctionPressureBarG)),
        liquidTempC: r1(inp.liquidTempC + r.temperatureRiseC),
        flushPlan: 'API Plan 11',
      };
    case 'bearing_frame':
      return {
        vibrationMmS: r2(r.vibrationMmS),
        zone: r.vibrationZone,
        radialLoadN: Math.round(r.radialLoadN),
      };
    case 'coupling':
    case 'motor':
      return {
        shaftPowerKW: r2(r.shaftPowerPerPumpKW),
        motorLoadPct: Math.round(r.motorLoadPct),
        motorCurrentA: r1(r.motorCurrentA),
        motorEfficiencyPct: r1(r.motorEfficiencyPct),
        rotation: inp.reverseRotation ? 'reverse' : 'forward',
      };
    case 'vfd':
      return {
        speedRpm: inp.speedRpm,
        frequencyHz: r1((inp.speedRpm / 2950) * 50),
        electricalKW: r2(r.electricalPowerKW),
        annualMWh: r1(r.annualEnergyMWh),
      };
    case 'baseplate':
      return { vibrationMmS: r2(r.vibrationMmS), zone: r.vibrationZone };
    case 't100':
      return {
        levelM: r2(inp.tankLevelM),
        pressureKPa: r1(inp.tankPressureKPa),
        liquidTempC: r1(inp.liquidTempC),
        vapourPressureKPa: r2(r.vapourPressureKPa),
        gasVolPct: r1(inp.gasVolPct),
      };
    case 'suction_line':
    case 'strainer':
    case 'hv101':
      return {
        hv101Pct: Math.round(inp.suctionValveOpeningPct),
        strainerBlockedPct: Math.round(inp.strainerBlockagePct),
        strainerDpKPa: r1(r.strainerDpKPa),
        suctionFrictionM: r2(r.suctionFrictionM),
        velocityMs: r2(r.suctionVelocityMs),
      };
    case 'pi101':
      return {
        suctionBarG: r2(r.suctionPressureBarG),
        npshaM: r1(r.npshaM),
        npshrM: r1(r.npshrM),
        marginRatio: r2(r.npshMarginRatio),
        cavitation: r.cavitation,
      };
    case 'pi102':
    case 'check_valve':
      return {
        dischargeBarG: r2(r.dischargePressureBarG),
        headM: r1(r.headM),
        shutoffHeadM: r1(r.shutoffHeadM),
      };
    case 'fv100':
      return {
        openingPct: Math.round(inp.valveOpeningPct),
        valveDpBar: r2(r.valveDpBar),
        valveLossKW: r2(r.valveLossKW),
        vfdAltSavingKW: r.vfdAlternative?.feasible ? r2(r.vfdAlternative.savingKW) : 0,
      };
    case 'ft100':
      return {
        flowM3h: r1(r.flowM3h),
        flowLs: r2(r.flowLs),
        velocityMs: r2(r.dischargeVelocityMs),
      };
    case 'p100b':
      return {
        pumpsRunning: inp.pumpsRunning,
        flowPerPumpM3h: r1(r.flowPerPumpM3h),
        totalFlowM3h: r1(r.flowM3h),
      };
    default:
      return { flowM3h: r1(r.flowM3h), headM: r1(r.headM), efficiencyPct: r1(r.efficiencyPct) };
  }
}

export function getPumpComponentRecord(rawId: string | null, solved?: PumpResult): PumpComponentRecord | null {
  if (!rawId) return null;
  const id = normalizePumpComponentId(rawId);
  const found = componentsCatalog.components.find((c) => c.id === id);
  if (!found) return null;
  return { ...found, liveValues: buildLiveTelemetry(found.id, solved) };
}

export function formatPumpCalloutTelemetry(
  rawId: string | null,
  r: PumpResult,
): Array<{ label: string; value: string; accent?: boolean }> {
  const id = normalizePumpComponentId(rawId ?? '');
  const inp = r.inputs;
  switch (id) {
    case 'impeller':
    case 'wear_rings':
      return [
        { label: 'Ø', value: `${Math.round(inp.impellerDiaMm)} mm` },
        { label: 'N', value: `${Math.round(inp.speedRpm)} rpm`, accent: inp.reverseRotation },
        {
          label: 'Ring gap',
          value: `${inp.wearRingClearanceMm.toFixed(2)} mm`,
          accent: inp.wearRingClearanceMm >= 0.6,
        },
        { label: 'η', value: `${r.efficiencyPct.toFixed(0)}%` },
      ];
    case 'motor':
    case 'coupling':
    case 'vfd':
      return [
        { label: 'Speed', value: `${Math.round(inp.speedRpm)} rpm` },
        { label: 'Load', value: `${Math.round(r.motorLoadPct)}%`, accent: r.motorLoadPct > 100 },
        { label: 'P_el', value: `${r.electricalPowerKW.toFixed(2)} kW` },
        { label: 'I', value: `${r.motorCurrentA.toFixed(1)} A` },
      ];
    case 'bearing_frame':
    case 'baseplate':
    case 'mech_seal':
      return [
        { label: 'Vib', value: `${r.vibrationMmS.toFixed(1)} mm/s`, accent: r.vibrationMmS > 4.5 },
        { label: 'Zone', value: r.vibrationZone, accent: r.vibrationZone === 'C' || r.vibrationZone === 'D' },
        { label: 'Q/Q_BEP', value: r.bepRatio.toFixed(2), accent: r.region !== 'por' },
      ];
    case 't100':
    case 'suction_line':
    case 'strainer':
    case 'hv101':
    case 'pi101':
      return [
        { label: 'P_s', value: `${r.suctionPressureBarG.toFixed(2)} barg` },
        { label: 'NPSHa', value: `${r.npshaM.toFixed(1)} m` },
        { label: 'NPSHr', value: `${r.npshrM.toFixed(1)} m` },
        {
          label: 'Margin',
          value: `${r.npshMarginRatio.toFixed(2)}×`,
          accent: r.npshMarginRatio < 1.5,
        },
      ];
    case 'fv100':
      return [
        { label: 'FV-100', value: `${Math.round(inp.valveOpeningPct)}%` },
        { label: 'ΔP valve', value: `${r.valveDpBar.toFixed(2)} bar` },
        { label: 'Wasted', value: `${r.valveLossKW.toFixed(2)} kW`, accent: r.valveLossKW > 1 },
      ];
    case 'ft100':
    case 'p100b':
      return [
        { label: 'Flow', value: `${r.flowM3h.toFixed(1)} m³/h`, accent: r.flowM3h < 13.5 },
        { label: 'Pumps', value: `${inp.pumpsRunning}` },
        { label: 'Per pump', value: `${r.flowPerPumpM3h.toFixed(1)} m³/h` },
      ];
    default:
      return [
        { label: 'Flow', value: `${r.flowM3h.toFixed(1)} m³/h`, accent: r.flowM3h < 13.5 },
        { label: 'Head', value: `${r.headM.toFixed(1)} m` },
        { label: 'P_d', value: `${r.dischargePressureBarG.toFixed(2)} barg` },
        { label: 'Q/Q_BEP', value: r.bepRatio.toFixed(2), accent: r.region !== 'por' },
      ];
  }
}

const FEED_STATE_CACHE = new Map<string, Pump3dState>();

/**
 * P-100 as it runs inside the connected plant: FV-100 opened just enough to deliver the S-1 feed
 * that R-100 is set to take, at the feed temperature. Cached, since the plant re-solves often.
 */
export function pumpStateForPlantFeed(feedFlowM3h: number, feedTempC: number): Pump3dState {
  const key = `${feedFlowM3h.toFixed(2)}|${feedTempC.toFixed(1)}`;
  const hit = FEED_STATE_CACHE.get(key);
  if (hit) return hit;
  const base = { ...BASELINE_PUMP_INPUT, liquidTempC: Math.max(5, Math.min(95, feedTempC)) };
  let lo = 0;
  let hi = 100;
  if (solvePumpFlow({ ...base, valveOpeningPct: 100 }) <= feedFlowM3h) {
    lo = 100;
  } else {
    for (let k = 0; k < 22; k++) {
      const mid = (lo + hi) / 2;
      if (solvePumpFlow({ ...base, valveOpeningPct: mid }) < feedFlowM3h) lo = mid;
      else hi = mid;
    }
  }
  const state = resultToPump3dState(solvePump({ ...base, valveOpeningPct: lo }));
  if (FEED_STATE_CACHE.size > 64) FEED_STATE_CACHE.clear();
  FEED_STATE_CACHE.set(key, state);
  return state;
}
