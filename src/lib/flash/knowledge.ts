import componentsCatalogJson from '@/data/flash/components.json';
import provenanceCatalogJson from '@/data/flash/provenance.json';
import { buildFlashSpatialTargets } from '@/lib/three/flashSpatial';
import { resolveSpatialAlias } from '@/lib/three/spatialRegistry';
import type {
  FlashComponentRecord,
  FlashComponentsCatalog,
  FlashProvenanceCatalog,
  FlashProvenanceEntry,
  FlashResult,
} from './schema';

export { resultToFlash3dState } from './state3d';

const componentsCatalog = componentsCatalogJson as FlashComponentsCatalog;
const provenanceCatalog = provenanceCatalogJson as FlashProvenanceCatalog;

const PROVENANCE_BY_ID = new Map<string, FlashProvenanceEntry>(provenanceCatalog.entries.map((e) => [e.id, e]));
const DEFAULT_FLASH_TARGETS = buildFlashSpatialTargets();

export function getFlashComponentsCatalog(): FlashComponentsCatalog {
  return componentsCatalog;
}

export function getFlashProvenanceCatalog(): FlashProvenanceCatalog {
  return provenanceCatalog;
}

export function normalizeFlashComponentId(rawId: string): string {
  const trimmed = rawId.trim().toLowerCase();
  if (!trimmed) return trimmed;
  if (trimmed === 'platform' || trimmed === 'head') return 'shell';
  return resolveSpatialAlias(trimmed, DEFAULT_FLASH_TARGETS)?.id ?? trimmed;
}

export function resolveFlashProvenanceEntries(ids: string[]): FlashProvenanceEntry[] {
  const out: FlashProvenanceEntry[] = [];
  for (const id of ids) {
    const found = PROVENANCE_BY_ID.get(id);
    if (found) out.push(found);
  }
  return out;
}

const r1 = (v: number) => Number(v.toFixed(1));
const r2 = (v: number) => Number(v.toFixed(2));
const r3 = (v: number) => Number(v.toFixed(3));

function buildLiveTelemetry(id: string, r?: FlashResult): Record<string, string | number | boolean> {
  if (!r) return {};
  const inp = r.inputs;
  switch (id) {
    case 'shell':
      return {
        pressureBar: r3(r.actualPressureBar),
        tempC: r1(r.core.tempC),
        vapourMolPct: r2(r.vapourMolPct),
        poRecoveryPct: r1(r.poRecoveryPct),
        poToColumnKgH: Math.round(r.poToColumnKgH),
        loadPct: Math.round(r.loadFrac * 100),
      };
    case 'skirt':
    case 'p101':
      return {
        npshaM: r2(r.npshaM),
        npshrM: r2(r.npshrM),
        marginRatio: r2(r.npshMarginRatio),
        liquidM3h: r1(r.liquidM3h),
        levelPct: Math.round(r.levelPct),
      };
    case 'inlet_device':
    case 'fv300':
      return {
        feedTempC: r1(inp.feedTempC),
        feedKgH: Math.round(r.feedKgH),
        bubblePressureBar: r3(r.feedBubblePressureBar),
        inletMomentumPa: Math.round(r.inletMomentumPa),
        momentumLimitPa: r.inletMomentumLimitPa,
        device: inp.inletDevice === 'vane' ? 'vane' : 'bare nozzle',
      };
    case 'mesh_pad':
      return {
        demister: inp.demister,
        loadPct: Math.round(r.loadFrac * 100),
        efficiencyPct: r1(r.demisterEfficiency * 100),
        meshDpMbar: r2(r.meshDpMbar),
        entrainedKgH: r1(r.entrainedKgH),
        carryOverKgH: r2(r.carryOverKgH),
      };
    case 'vortex_breaker':
    case 'lt105':
    case 'lv105':
      return {
        levelPct: Math.round(r.levelPct),
        frothTopM: r2(r.frothTopM),
        residenceMin: r1(r.residenceMin),
        surgeToHighMin: r1(r.surgeToHighMin),
        lv105Pct: Math.round(r.lv105OpeningPct),
      };
    case 'ti105':
      return { tempC: r1(r.core.tempC), feedTempC: r1(inp.feedTempC), flashCoolingC: r1(r.flashCoolingC) };
    case 'pi105':
    case 'pt105':
    case 'psv105':
      return {
        pressureBar: r3(r.actualPressureBar),
        setPointBar: r3(inp.drumPressureBar),
        vacuum: inp.vacuumOn ? 'running' : 'tripped',
        pv105Pct: Math.round(r.pv105OpeningPct),
      };
    case 'pv105':
    case 'e106':
      return {
        vapourKgH: Math.round(r.vapourKgH),
        yPoPct: r1(r.core.y.po * 100),
        meohToVapourPct: r1(r.meohToVapourPct),
        pv105Pct: Math.round(r.pv105OpeningPct),
        pgLossKgH: r2(r.pgLossKgH),
        vacuum: inp.vacuumOn ? 'running' : 'tripped',
      };
    default:
      return { pressureBar: r3(r.actualPressureBar), tempC: r1(r.core.tempC) };
  }
}

export function getFlashComponentRecord(rawId: string | null, solved?: FlashResult): FlashComponentRecord | null {
  if (!rawId) return null;
  const id = normalizeFlashComponentId(rawId);
  const found = componentsCatalog.components.find((c) => c.id === id);
  if (!found) return null;
  return { ...found, liveValues: buildLiveTelemetry(found.id, solved) };
}
