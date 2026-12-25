/**
 * Central registry of all reusable MachineBlockSpec units.
 *
 * Adding a new industrial machine (e.g. D-101 Decanter, B-101 Boiler, K-101 Compressor)
 * only requires creating `src/lib/machine/blocks/<unit>Block.ts` and registering it here.
 * `/api/tutor` automatically discovers registered blocks via `getUniversalGibbsHandler`.
 */

import { DECANTER_OVERVIEW } from '@/data/decanter/overview';
import { BOILER_OVERVIEW } from '@/data/boiler/overview';
import { COMPRESSOR_OVERVIEW } from '@/data/compressor/overview';
import { COOLING_TOWER_OVERVIEW } from '@/data/cooling-tower/overview';
import { GENERATOR_OVERVIEW } from '@/data/generator/overview';
import { TURBINE_OVERVIEW } from '@/data/turbine/overview';
import type { LabOverview } from '@/lib/arena/labOverview';
import type { AnyMachineBlockSpec } from './blockSpec';
import { BOILER_MACHINE_BLOCK } from './blocks/boilerBlock';
import { COMPRESSOR_MACHINE_BLOCK } from './blocks/compressorBlock';
import { CSTR_MACHINE_BLOCK } from './blocks/cstrBlock';
import { DECANTER_MACHINE_BLOCK } from './blocks/decanterBlock';
import { DISTILLATION_MACHINE_BLOCK } from './blocks/distillationBlock';
import { FLASH_MACHINE_BLOCK } from './blocks/flashBlock';
import { HEAT_EXCHANGER_MACHINE_BLOCK } from './blocks/heatExchangerBlock';
import { PUMP_MACHINE_BLOCK } from './blocks/pumpBlock';
import { COOLING_TOWER_MACHINE_BLOCK } from './blocks/coolingTowerBlock';
import { GENERATOR_MACHINE_BLOCK } from './blocks/generatorBlock';
import { TURBINE_MACHINE_BLOCK } from './blocks/turbineBlock';
import { createUniversalGibbsHandler } from './gibbsAdapter';

export const MACHINE_BLOCK_REGISTRY: readonly AnyMachineBlockSpec[] = [
  PUMP_MACHINE_BLOCK,
  CSTR_MACHINE_BLOCK,
  DISTILLATION_MACHINE_BLOCK,
  HEAT_EXCHANGER_MACHINE_BLOCK,
  FLASH_MACHINE_BLOCK,
  DECANTER_MACHINE_BLOCK,
  BOILER_MACHINE_BLOCK,
  COMPRESSOR_MACHINE_BLOCK,
  TURBINE_MACHINE_BLOCK,
  GENERATOR_MACHINE_BLOCK,
  COOLING_TOWER_MACHINE_BLOCK,
];

/**
 * Guided stories for machines that talk through the universal Gibbs adapter. Labs with their own
 * Gibbs route (the first five) wire theirs there instead.
 */
const STORY_BY_SLUG: Readonly<Record<string, LabOverview<any, any, string>>> = {
  decanter: DECANTER_OVERVIEW,
  boiler: BOILER_OVERVIEW,
  compressor: COMPRESSOR_OVERVIEW,
  turbine: TURBINE_OVERVIEW,
  generator: GENERATOR_OVERVIEW,
  'cooling-tower': COOLING_TOWER_OVERVIEW,
};

const BY_KEY = new Map<string, AnyMachineBlockSpec>();
for (const block of MACHINE_BLOCK_REGISTRY) {
  BY_KEY.set(block.slug.toLowerCase(), block);
  BY_KEY.set(block.id.toLowerCase(), block);
}

const GIBBS_HANDLER_CACHE = new Map<string, ReturnType<typeof createUniversalGibbsHandler>>();

export function listMachineBlocks(): readonly AnyMachineBlockSpec[] {
  return MACHINE_BLOCK_REGISTRY;
}

export function getMachineBlock(slugOrId: string): AnyMachineBlockSpec | null {
  return BY_KEY.get(slugOrId.trim().toLowerCase()) ?? null;
}

export function getUniversalGibbsHandler(slugOrId: string) {
  const block = getMachineBlock(slugOrId);
  if (!block) return null;
  let cached = GIBBS_HANDLER_CACHE.get(block.slug);
  if (!cached) {
    cached = createUniversalGibbsHandler(block, STORY_BY_SLUG[block.slug]);
    GIBBS_HANDLER_CACHE.set(block.slug, cached);
  }
  return cached;
}
