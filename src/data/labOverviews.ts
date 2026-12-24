/**
 * Every lab overview with the 3D parts, camera views and input schema it must match. Validators and
 * the audio generator read this list; a lab page imports only its own overview, to keep bundles lean.
 */
import { BOILER_OVERVIEW } from '@/data/boiler/overview';
import { CSTR_OVERVIEW } from '@/data/cstr/overview';
import { DECANTER_OVERVIEW } from '@/data/decanter/overview';
import { DISTILLATION_OVERVIEW } from '@/data/distillation/overview';
import { FLASH_OVERVIEW } from '@/data/flash/overview';
import { HEAT_EXCHANGER_OVERVIEW } from '@/data/heat-exchanger/overview';
import { PUMP_OVERVIEW } from '@/data/pump/overview';
import type { LabOverview, OverviewVocabulary } from '@/lib/arena/labOverview';
import { getBoilerPresets } from '@/lib/boiler/presets';
import { getCstrPresets } from '@/lib/cstr/presets';
import { getDecanterPresets } from '@/lib/decanter/presets';
import { getDistillationPresets } from '@/lib/distillation/presets';
import { getFlashPresets } from '@/lib/flash/presets';
import { getHeatExchangerPresets } from '@/lib/heatExchanger/presets';
import { MACHINE_BLOCK_REGISTRY } from '@/lib/machine/registry';
import { getPumpPresets } from '@/lib/pump/presets';
import { buildDecanterSpatialTargets } from '@/lib/three/decanterSpatial';
import { buildBoilerSpatialTargets } from '@/lib/three/boilerSpatial';
import { buildFlashSpatialTargets } from '@/lib/three/flashSpatial';
import { buildPumpSpatialTargets } from '@/lib/three/pumpSpatial';
import {
  buildCstrSpatialTargets,
  buildDistillationSpatialTargets,
  buildHeatExchangerSpatialTargets,
} from '@/lib/three/spatialRegistry';
import type { CameraPreset } from '@/lib/three/types';

/** Labs differ in input and result type; the list only needs what they share. */
type AnyInput = Record<string, unknown>;

export interface LabOverviewEntry {
  /** Folder under src/data, and the suffix of public/audio/overview-<dataDir>. */
  dataDir: string;
  overview: LabOverview<AnyInput, unknown, string>;
  vocab: OverviewVocabulary<AnyInput>;
}

type Parts = ReadonlyArray<{ id: string; anchor: readonly [number, number, number] }>;

function entry<TInput extends object, TResult, K extends string>(
  dataDir: string,
  overview: LabOverview<TInput, TResult, K>,
  partsAt: (explode: number) => Parts,
  views: readonly CameraPreset[],
): LabOverviewEntry {
  const block = Object.values(MACHINE_BLOCK_REGISTRY).find((b) => b.slug === overview.slug);
  if (!block) throw new Error(`${overview.slug} has no machine block`);
  return {
    dataDir,
    overview: overview as unknown as LabOverviewEntry['overview'],
    vocab: {
      partsAt: (explode) => new Map(partsAt(explode).map((p) => [p.id, p.anchor])),
      views: new Map(views.map((v) => [v.id, { position: v.position, target: v.target, fov: v.fov ?? 40 }])),
      inputOk: (i) => block.inputSchema.safeParse(i).success,
    },
  };
}

const col = DISTILLATION_OVERVIEW.baseline;
const hx = HEAT_EXCHANGER_OVERVIEW.baseline;

export const LAB_OVERVIEWS: LabOverviewEntry[] = [
  entry('cstr', CSTR_OVERVIEW, (explode) => buildCstrSpatialTargets({ explode }), getCstrPresets()),
  entry(
    'distillation',
    DISTILLATION_OVERVIEW,
    (explode) => buildDistillationSpatialTargets({ explode, stages: col.stages, feedStage: col.feedStage }),
    getDistillationPresets(col.feedStage, col.stages),
  ),
  entry(
    'heat-exchanger',
    HEAT_EXCHANGER_OVERVIEW,
    (explode) => buildHeatExchangerSpatialTargets({ explode, baffleCount: hx.baffleCount, tubePasses: hx.tubePasses }),
    getHeatExchangerPresets(),
  ),
  entry('pump', PUMP_OVERVIEW, (explode) => buildPumpSpatialTargets({ explode }), getPumpPresets()),
  entry('flash', FLASH_OVERVIEW, (explode) => buildFlashSpatialTargets({ explode }), getFlashPresets()),
  entry('decanter', DECANTER_OVERVIEW, (explode) => buildDecanterSpatialTargets({ explode }), getDecanterPresets()),
  entry('boiler', BOILER_OVERVIEW, (explode) => buildBoilerSpatialTargets({ explode }), getBoilerPresets()),
];
