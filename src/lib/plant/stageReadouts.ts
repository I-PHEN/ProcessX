/**
 * The plant's label vocabulary: each key names one live number in PlantResult. Labels are built
 * from these keys and the shared formatter, never from typed text.
 */
import { MAX_STAGE_LABELS } from '@/lib/arena/directorTypes';
import { formatReadout, type FormattedReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import type { StageLabel3D } from '@/lib/three/types';
import type { PlantResult } from './schema';
import { plantPartAnchor } from './stageAnchors';

export const PLANT_READOUTS = {
  'r100.conversion': { label: 'Conversion', unit: 'fraction_pct', read: (r) => r.r100.conversion },
  'r100.poLeftPct': { label: 'PO unreacted', unit: 'fraction_pct', read: (r) => 1 - r.r100.conversion },
  'r100.adiabaticRiseK': { label: 'Rise if uncooled', unit: 'K', read: (r) => r.r100.adiabaticTempRiseK },
  'r100.tempC': { label: 'Reactor', unit: 'degC', read: (r) => r.r100.tempC },
  'r100.heatReleasedKW': { label: 'Heat released', unit: 'kW', read: (r) => r.r100.qGenKW },
  'r100.feedHeatKW': { label: 'Warms the feed', unit: 'kW', read: (r) => r.r100.qSensibleFeedKW },
  'r100.jacketHeatKW': { label: 'Jacket removes', unit: 'kW', read: (r) => r.r100.qJacketKW },
  'r100.residenceTimeS': { label: 'Residence time', unit: 's', read: (r) => r.r100.residenceTimeSec },
  'e100.hotInC': { label: 'Hot in', unit: 'degC', read: (r) => r.e100.tHotInC },
  'e100.hotOutC': { label: 'Hot out', unit: 'degC', read: (r) => r.e100.tHotOutC },
  'v102.vapourPct': { label: 'Vapour', unit: 'pct', read: (r) => r.v102?.vapourMolPct ?? null },
  'v102.poToVapourPct': { label: 'PO to vapour', unit: 'pct', read: (r) => r.v102?.poRecoveryPct ?? null },
  't101.pgKgH': { label: 'PG product', unit: 'kg_h', read: (r) => r.pgProdKgH },
  't101.topPurity': { label: 'Top purity', unit: 'fraction_pct', read: (r) => r.t101.xD },
  't101.flooding': { label: 'Flooding', unit: 'fraction_pct', read: (r) => r.t101.maxFloodFrac },
} satisfies Record<string, ReadoutDef<PlantResult>>;

export type PlantReadoutKey = keyof typeof PLANT_READOUTS;

export function isPlantReadoutKey(k: string): k is PlantReadoutKey {
  return Object.hasOwn(PLANT_READOUTS, k);
}

export function formatPlantReadout(key: PlantReadoutKey, result: PlantResult): FormattedReadout {
  return formatReadout<PlantResult, PlantReadoutKey>(PLANT_READOUTS, key, result);
}

/** Height between two labels pinned to the same part (m). */
const LABEL_STACK_M = 0.38;

export function buildPlantStageLabels(
  labels: ReadonlyArray<{ at: string; readout: PlantReadoutKey }>,
  result: PlantResult,
): StageLabel3D[] {
  const out: StageLabel3D[] = [];
  const onPart = new Map<string, number>();
  for (const l of labels.slice(0, MAX_STAGE_LABELS)) {
    const anchor = plantPartAnchor(l.at);
    if (!anchor || !isPlantReadoutKey(l.readout)) continue;
    const n = onPart.get(l.at) ?? 0;
    onPart.set(l.at, n + 1);
    const f = formatPlantReadout(l.readout, result);
    out.push({
      id: `${l.at}|${l.readout}`,
      position: [anchor.position[0], anchor.position[1] + n * LABEL_STACK_M, anchor.position[2]],
      title: f.label,
      value: f.text,
    });
  }
  return out;
}
