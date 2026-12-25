/**
 * Every lab overview with the 3D parts, camera views and input schema it must match. Validators and
 * the audio generator read this list; a lab page imports only its own overview, to keep bundles lean.
 */
import { BOILER_OVERVIEW } from '@/data/boiler/overview';
import { BOILER_FIX } from '@/data/boiler/fix';
import { BOILER_PARTS } from '@/data/boiler/partNotes';
import { BOILER_PROVE } from '@/data/boiler/prove';
import { COMPRESSOR_OVERVIEW } from '@/data/compressor/overview';
import { COMPRESSOR_FIX } from '@/data/compressor/fix';
import { COMPRESSOR_PARTS } from '@/data/compressor/partNotes';
import { COMPRESSOR_PROVE } from '@/data/compressor/prove';
import { CSTR_OVERVIEW } from '@/data/cstr/overview';
import { CSTR_FIX } from '@/data/cstr/fix';
import { CSTR_PARTS } from '@/data/cstr/partNotes';
import { CSTR_PROVE } from '@/data/cstr/prove';
import { DECANTER_OVERVIEW } from '@/data/decanter/overview';
import { DECANTER_FIX } from '@/data/decanter/fix';
import { DECANTER_PARTS } from '@/data/decanter/partNotes';
import { DECANTER_PROVE } from '@/data/decanter/prove';
import { DISTILLATION_OVERVIEW } from '@/data/distillation/overview';
import { DISTILLATION_FIX } from '@/data/distillation/fix';
import { DISTILLATION_PARTS } from '@/data/distillation/partNotes';
import { DISTILLATION_PROVE } from '@/data/distillation/prove';
import { FLASH_OVERVIEW } from '@/data/flash/overview';
import { FLASH_FIX } from '@/data/flash/fix';
import { FLASH_PARTS } from '@/data/flash/partNotes';
import { FLASH_PROVE } from '@/data/flash/prove';
import { HEAT_EXCHANGER_OVERVIEW } from '@/data/heat-exchanger/overview';
import { HX_FIX } from '@/data/heat-exchanger/fix';
import { HX_PARTS } from '@/data/heat-exchanger/partNotes';
import { HX_PROVE } from '@/data/heat-exchanger/prove';
import { PUMP_OVERVIEW } from '@/data/pump/overview';
import { PUMP_FIX } from '@/data/pump/fix';
import { PUMP_PARTS } from '@/data/pump/partNotes';
import { PUMP_PROVE } from '@/data/pump/prove';
import { COOLING_TOWER_FIX } from '@/data/cooling-tower/fix';
import { COOLING_TOWER_OVERVIEW } from '@/data/cooling-tower/overview';
import { COOLING_TOWER_PROVE } from '@/data/cooling-tower/prove';
import { GENERATOR_FIX } from '@/data/generator/fix';
import { GENERATOR_OVERVIEW } from '@/data/generator/overview';
import { GENERATOR_PROVE } from '@/data/generator/prove';
import { TURBINE_FIX } from '@/data/turbine/fix';
import { TURBINE_OVERVIEW } from '@/data/turbine/overview';
import { TURBINE_PROVE } from '@/data/turbine/prove';
import type { LabOverview, OverviewVocabulary } from '@/lib/arena/labOverview';
import type { PartNotes } from '@/lib/arena/partNotes';
import { getBoilerPresets } from '@/lib/boiler/presets';
import { getCompressorPresets } from '@/lib/compressor/presets';
import { getCstrPresets } from '@/lib/cstr/presets';
import { getDecanterPresets } from '@/lib/decanter/presets';
import { getDistillationPresets } from '@/lib/distillation/presets';
import { getFlashPresets } from '@/lib/flash/presets';
import { getHeatExchangerPresets } from '@/lib/heatExchanger/presets';
import { MACHINE_BLOCK_REGISTRY } from '@/lib/machine/registry';
import type { FixSet } from '@/lib/fix/types';
import type { ProveSet } from '@/lib/prove/types';
import { getPumpPresets } from '@/lib/pump/presets';
import { buildDecanterSpatialTargets } from '@/lib/three/decanterSpatial';
import { buildBoilerSpatialTargets } from '@/lib/three/boilerSpatial';
import { buildCompressorSpatialTargets } from '@/lib/three/compressorSpatial';
import { buildFlashSpatialTargets } from '@/lib/three/flashSpatial';
import { buildPumpSpatialTargets } from '@/lib/three/pumpSpatial';
import {
  buildCstrSpatialTargets,
  buildDistillationSpatialTargets,
  buildHeatExchangerSpatialTargets,
} from '@/lib/three/spatialRegistry';
import type { CameraPreset } from '@/lib/three/types';
import { COOLING_TOWER_PARTS } from '@/lib/coolingTower/parts';
import { getCoolingTowerPresets } from '@/lib/coolingTower/presets';
import { GENERATOR_PARTS } from '@/lib/generator/parts';
import { getGeneratorPresets } from '@/lib/generator/presets';
import { TURBINE_PARTS } from '@/lib/turbine/parts';
import { getTurbinePresets } from '@/lib/turbine/presets';

/** Labs differ in input and result type; the list only needs what they share. */
type AnyInput = Record<string, unknown>;

export interface LabOverviewEntry {
  /** Folder under src/data, and the suffix of public/audio/overview-<dataDir>. */
  dataDir: string;
  overview: LabOverview<AnyInput, unknown, string>;
  vocab: OverviewVocabulary<AnyInput>;
  /** The parts bar, and the plain note behind every part. */
  presets: readonly CameraPreset[];
  parts: PartNotes<unknown>;
  prove: ProveSet<AnyInput, unknown>;
  fix: FixSet<AnyInput, unknown>;
  solve: (input: AnyInput) => unknown;
}

type Parts = ReadonlyArray<{ id: string; anchor: readonly [number, number, number] }>;

function entry<TInput extends object, TResult, K extends string>(
  dataDir: string,
  overview: LabOverview<TInput, TResult, K>,
  partsAt: (explode: number) => Parts,
  views: readonly CameraPreset[],
  parts: PartNotes<TResult>,
  prove: ProveSet<TInput, TResult>,
  fix: FixSet<TInput, TResult>,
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
    presets: views,
    parts: parts as PartNotes<unknown>,
    prove: prove as unknown as LabOverviewEntry['prove'],
    fix: fix as unknown as LabOverviewEntry['fix'],
    solve: (input) => block.solve(input as never),
  };
}

const col = DISTILLATION_OVERVIEW.baseline;
const hx = HEAT_EXCHANGER_OVERVIEW.baseline;

export const LAB_OVERVIEWS: LabOverviewEntry[] = [
  entry('cstr', CSTR_OVERVIEW, (explode) => buildCstrSpatialTargets({ explode }), getCstrPresets(), CSTR_PARTS, CSTR_PROVE, CSTR_FIX),
  entry(
    'distillation',
    DISTILLATION_OVERVIEW,
    (explode) => buildDistillationSpatialTargets({ explode, stages: col.stages, feedStage: col.feedStage }),
    getDistillationPresets(col.feedStage, col.stages),
    DISTILLATION_PARTS, DISTILLATION_PROVE, DISTILLATION_FIX,
  ),
  entry(
    'heat-exchanger',
    HEAT_EXCHANGER_OVERVIEW,
    (explode) => buildHeatExchangerSpatialTargets({ explode, baffleCount: hx.baffleCount, tubePasses: hx.tubePasses }),
    getHeatExchangerPresets(),
    HX_PARTS, HX_PROVE, HX_FIX,
  ),
  entry('pump', PUMP_OVERVIEW, (explode) => buildPumpSpatialTargets({ explode }), getPumpPresets(), PUMP_PARTS, PUMP_PROVE, PUMP_FIX),
  entry('flash', FLASH_OVERVIEW, (explode) => buildFlashSpatialTargets({ explode }), getFlashPresets(), FLASH_PARTS, FLASH_PROVE, FLASH_FIX),
  entry('decanter', DECANTER_OVERVIEW, (explode) => buildDecanterSpatialTargets({ explode }), getDecanterPresets(), DECANTER_PARTS, DECANTER_PROVE, DECANTER_FIX),
  entry('boiler', BOILER_OVERVIEW, (explode) => buildBoilerSpatialTargets({ explode }), getBoilerPresets(), BOILER_PARTS, BOILER_PROVE, BOILER_FIX),
  entry('compressor', COMPRESSOR_OVERVIEW, (explode) => buildCompressorSpatialTargets({ explode }), getCompressorPresets(), COMPRESSOR_PARTS, COMPRESSOR_PROVE, COMPRESSOR_FIX),
  entry('turbine', TURBINE_OVERVIEW, (explode) => TURBINE_PARTS.targets(explode), getTurbinePresets(), TURBINE_PARTS.notes, TURBINE_PROVE, TURBINE_FIX),
  entry('generator', GENERATOR_OVERVIEW, (explode) => GENERATOR_PARTS.targets(explode), getGeneratorPresets(), GENERATOR_PARTS.notes, GENERATOR_PROVE, GENERATOR_FIX),
  entry('cooling-tower', COOLING_TOWER_OVERVIEW, (explode) => COOLING_TOWER_PARTS.targets(explode), getCoolingTowerPresets(), COOLING_TOWER_PARTS.notes, COOLING_TOWER_PROVE, COOLING_TOWER_FIX),
];
