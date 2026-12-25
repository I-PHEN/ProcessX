import componentsCatalogJson from '@/data/cstr/components.json';
import provenanceCatalogJson from '@/data/cstr/provenance.json';
import {
  buildCstrSpatialTargets,
  resolveSpatialAlias,
} from '@/lib/three/spatialRegistry';
import type { Cstr3dState } from '@/lib/three/types';
import type {
  CstrComponentRecord,
  CstrComponentsCatalog,
  CstrProvenanceCatalog,
  CstrProvenanceEntry,
  CstrResult,
} from './schema';

const componentsCatalog = componentsCatalogJson as CstrComponentsCatalog;
const provenanceCatalog = provenanceCatalogJson as CstrProvenanceCatalog;

const PROVENANCE_BY_ID = new Map<string, CstrProvenanceEntry>(
  provenanceCatalog.entries.map((e) => [e.id, e]),
);

const DEFAULT_CSTR_TARGETS = buildCstrSpatialTargets();

export function normalizeCstrComponentId(rawId: string): string {
  const trimmed = rawId.trim().toLowerCase();
  if (!trimmed) return trimmed;
  return resolveSpatialAlias(trimmed, DEFAULT_CSTR_TARGETS)?.id ?? trimmed;
}

export function resolveCstrProvenanceEntries(ids: string[]): CstrProvenanceEntry[] {
  const out: CstrProvenanceEntry[] = [];
  for (const id of ids) {
    const found = PROVENANCE_BY_ID.get(id);
    if (found) out.push(found);
  }
  return out;
}

export function getCstrProvenanceCatalog(): CstrProvenanceCatalog {
  return provenanceCatalog;
}

export function resultToCstr3dState(res: CstrResult): Cstr3dState {
  return {
    feedM3s: res.inputs.feedFlowM3s,
    coolantM3s: res.inputs.coolantFlowKgS / 1000,
    tempC: res.tempC,
    jacketTempC: res.jacketTempC,
    jacketInletTempC: res.inputs.coolantInletTempC,
    jacketOutletTempC: res.jacketOutletTempC,
    conversion: res.conversion,
    qGenKW: res.qGenKW,
    qJacketKW: res.qJacketKW,
    actualRpm: res.actualRpm,
    bafflesInstalled: res.inputs.bafflesInstalled,
    vortexDepthNorm: res.mixing.vortexDepthNorm,
    effectiveMixFrac: res.mixing.effectiveMixFrac,
    hotspotDeltaC: res.mixing.hotspotDeltaC,
    jacketVelocityMs: res.heatTransfer.jacketVelocityMs,
    jacketFouling: res.inputs.jacketFouling,
    foulingSharePct: res.heatTransfer.resistances.foulingPct,
    tv100OpeningPct: res.tv100OpeningPct,
    fv100OpeningPct: res.fv100OpeningPct,
    vesselPressureBar: res.safety.vesselPressureBar,
    boilIntensity: res.safety.boilIntensity,
    psvLiftFrac: res.safety.psvLiftFrac,
    psvVentKgS: res.safety.psvVentKgS,
    safetyRegime: res.safety.regime,
    warnings: res.warnings,
  };
}

function buildLiveTelemetry(
  id: string,
  solved?: CstrResult,
): Record<string, string | number | boolean> {
  if (!solved) return {};
  switch (id) {
    case 'vessel_shell':
      return {
        tempC: Number(solved.tempC.toFixed(1)),
        conversionPct: Number((solved.conversion * 100).toFixed(1)),
        pressureBar: Number(solved.safety.vesselPressureBar.toFixed(2)),
        tauSec: Math.round(solved.residenceTimeSec),
        damkohler: Number(solved.damkohler.toFixed(2)),
        qGenKW: Number(solved.qGenKW.toFixed(0)),
      };
    case 'cooling_jacket':
    case 'spiral_baffle':
      return {
        qJacketKW: Number(solved.qJacketKW.toFixed(0)),
        uOverallWm2K: Number(solved.heatTransfer.uOverallWm2K.toFixed(0)),
        hoWm2K: Number(solved.heatTransfer.hoWm2K.toFixed(0)),
        jacketOutC: Number(solved.jacketOutletTempC.toFixed(1)),
        jacketVelMs: Number(solved.heatTransfer.jacketVelocityMs.toFixed(2)),
        foulingPct: Number(solved.heatTransfer.resistances.foulingPct.toFixed(1)),
      };
    case 'agitator_drive':
    case 'gearbox':
      return {
        rpm: Number(solved.actualRpm.toFixed(0)),
        shaftPowerKW: Number(solved.mixing.shaftPowerKW.toFixed(2)),
        motorPowerKW: Number(solved.mixing.motorPowerKW.toFixed(2)),
        torqueNm: Number(solved.mixing.torqueNm.toFixed(0)),
        reynolds: Math.round(solved.mixing.reynolds),
        powerNumber: Number(solved.mixing.powerNumber.toFixed(2)),
      };
    case 'impellers':
    case 'wall_baffles':
      return {
        rpm: Number(solved.actualRpm.toFixed(0)),
        bafflesInstalled: solved.inputs.bafflesInstalled,
        blendTime95Sec: Number(solved.mixing.blendTime95Sec.toFixed(1)),
        vortexDepthCm: Number((solved.mixing.vortexDepthM * 100).toFixed(1)),
        effectiveMixPct: Number((solved.mixing.effectiveMixFrac * 100).toFixed(0)),
        hiWm2K: Math.round(solved.heatTransfer.hiWm2K),
      };
    case 'mechanical_seal':
    case 'seal_pot':
      return {
        rpm: Number(solved.actualRpm.toFixed(0)),
        vesselPBar: Number(solved.safety.vesselPressureBar.toFixed(2)),
        barrierPBar: Number((solved.safety.vesselPressureBar + 1.5).toFixed(2)),
        tipSpeedMs: Number(solved.mixing.tipSpeedMs.toFixed(2)),
      };
    case 'feed_diptube':
    case 'feed_valve':
      return {
        feedLps: Number((solved.inputs.feedFlowM3s * 1000).toFixed(2)),
        feedConcMolM3: Math.round(solved.inputs.feedConcMolM3),
        feedTempC: Number(solved.inputs.feedTempC.toFixed(1)),
        fv100Pct: Number(solved.fv100OpeningPct.toFixed(0)),
        hotspotDeltaC: Number(solved.mixing.hotspotDeltaC.toFixed(1)),
      };
    case 'psv_relief':
      return {
        vesselPBar: Number(solved.safety.vesselPressureBar.toFixed(2)),
        setPointBar: 3.6,
        psvLiftPct: Number((solved.safety.psvLiftFrac * 100).toFixed(0)),
        psvVentKgS: Number(solved.safety.psvVentKgS.toFixed(2)),
        qEvapKW: Number(solved.safety.qEvapKW.toFixed(0)),
        bubblePointC: Number(solved.safety.bubblePointC.toFixed(1)),
      };
    case 'coolant_valve':
      return {
        tv100Pct: Number(solved.tv100OpeningPct.toFixed(0)),
        coolantKgS: Number(solved.coolantFlowActualKgS.toFixed(2)),
        jacketInC: Number(solved.inputs.coolantInletTempC.toFixed(1)),
        jacketOutC: Number(solved.jacketOutletTempC.toFixed(1)),
        controlMode: solved.inputs.controlMode === 'auto_pid' ? 'Auto PID' : 'Manual',
        jacketDpKPa: Number(solved.heatTransfer.jacketDpKPa.toFixed(1)),
      };
    case 'thermowell':
      return {
        bulkTempC: Number(solved.tempC.toFixed(1)),
        measuredTempC: Number(solved.measuredTempC.toFixed(1)),
        setpointC: Number(solved.inputs.tempSetpointC.toFixed(1)),
        pidMode: solved.inputs.controlMode === 'auto_pid' ? 'Auto PID' : 'Manual',
      };
    case 'pressure_gauge':
    case 'n2_blanket':
      return {
        vesselPBar: Number(solved.safety.vesselPressureBar.toFixed(2)),
        vaporPBar: Number(solved.safety.vaporPressureBar.toFixed(2)),
        bubblePointC: Number(solved.safety.bubblePointC.toFixed(1)),
        regime: solved.safety.regime,
      };
    case 'level_glass':
      return {
        volumeM3: 2.5,
        fillPct: 77,
        boilIntensityPct: Number((solved.safety.boilIntensity * 100).toFixed(0)),
        tempC: Number(solved.tempC.toFixed(1)),
      };
    case 'bottom_valve':
    case 'product_pump':
      return {
        conversionPct: Number((solved.conversion * 100).toFixed(1)),
        outletConcMolM3: Number(solved.concMolM3.toFixed(0)),
        flowLps: Number((solved.inputs.feedFlowM3s * 1000).toFixed(2)),
        tempC: Number(solved.tempC.toFixed(1)),
      };
    default:
      return {
        tempC: Number(solved.tempC.toFixed(1)),
        conversionPct: Number((solved.conversion * 100).toFixed(1)),
        pressureBar: Number(solved.safety.vesselPressureBar.toFixed(2)),
      };
  }
}

export function getCstrComponentRecord(
  rawId: string | null,
  solved?: CstrResult,
): CstrComponentRecord | null {
  if (!rawId) return null;
  const id = normalizeCstrComponentId(rawId);
  const found = componentsCatalog.components.find((c) => c.id === id);
  if (!found) return null;
  return {
    ...found,
    liveValues: buildLiveTelemetry(found.id, solved),
  };
}
