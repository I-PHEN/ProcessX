/** Today's propylene glycol plant written as data. `/plant` still uses solvePlant; validate:engine proves they agree. */
import { fromFlashVec } from '@/lib/fluids/poMixture';
import type { PlantPackConnection, PlantPackSpec } from '@/lib/machine/blockSpec';
import { BASELINE_V102_INPUT, type PlantInput, PlantInputSchema, type PlantResult } from '@/lib/plant/schema';
import { judgePlant, plantFeedStream } from '@/lib/plant/solver';
import { solvePack } from '../solve';
import type { UnitOutput } from '../unit';
import { type PG_COLUMN, type PG_COOLER, type PG_DRUM, type PG_REACTOR, reactorControls } from '../units/pg';

const PIPES: readonly PlantPackConnection[] = [
  { id: 'S-2', fromUnit: 'R-100', fromPort: 'effluent_out', toUnit: 'E-100', toPort: 'hot_in', kind: 'material', streamLabel: 'Hot product' },
  { id: 'S-3', fromUnit: 'E-100', fromPort: 'hot_out', toUnit: 'V-102', toPort: 'feed_in', kind: 'material', streamLabel: 'Cooled product' },
  { id: 'S-7', fromUnit: 'V-102', fromPort: 'liquid_out', toUnit: 'T-101', toPort: 'feed_in', kind: 'material', streamLabel: 'Column feed' },
];

export function pgPlantPack(input: PlantInput): PlantPackSpec {
  const s1 = plantFeedStream(input.r100);
  return {
    id: 'pg-plant',
    name: 'Propylene glycol plant',
    industry: 'chemicals',
    description: 'Propylene oxide and water react to glycol; the product is cooled, stripped of oxide and dried of methanol.',
    units: [
      { id: 'R-100', blockSlug: 'cstr', label: 'Reactor', initialPatch: { ...reactorControls(input.r100) } },
      { id: 'E-100', blockSlug: 'heat-exchanger', label: 'Cooler', initialPatch: { ...input.e100 } },
      { id: 'V-102', blockSlug: 'flash-drum', label: 'Flash drum', initialPatch: { ...(input.v102 ?? BASELINE_V102_INPUT) } },
      { id: 'T-101', blockSlug: 'distillation', label: 'Column', initialPatch: { ...input.t101 } },
    ],
    connections: PIPES,
    feeds: [{
      id: 'S-1', toUnit: 'R-100', toPort: 'feed_in', streamLabel: 'Fresh feed',
      // The plant counts its feed's heat its own way, so that figure is carried in.
      stream: { fluid: 'po-hydrolysis', kmolH: fromFlashVec(s1.speciesKmolH), tempC: s1.tempC, pressureBar: s1.pressureBar, enthalpyKW: s1.enthalpyKW },
    }],
  };
}

type ResultOf<M> = M extends { solve(...a: never[]): UnitOutput<infer R> } ? R : never;

const CACHE = new Map<string, PlantResult>();
const MAX_CACHE = 256;

/** The same answer in the same shape as solvePlant, through the engine. */
export function solvePgPlant(raw: PlantInput): PlantResult {
  const input = PlantInputSchema.parse(raw);
  const key = JSON.stringify(input);
  const hit = CACHE.get(key);
  if (hit) return { ...hit, solveTimeMs: 0.01 };

  const t0 = performance.now();
  const plant = solvePack(pgPlantPack(input));
  if (plant.status !== 'solved') throw new Error(plant.problem ?? plant.status);
  const r100 = plant.units['R-100'].result as ResultOf<typeof PG_REACTOR>;
  const e100 = plant.units['E-100'].result as ResultOf<typeof PG_COOLER>;
  const v102 = plant.units['V-102'].result as ResultOf<typeof PG_DRUM>;
  const t101 = plant.units['T-101'].result as ResultOf<typeof PG_COLUMN>;
  // The plant's own names for its pipes, which the screens read.
  const { id, label } = v102.v102Res ? v102.columnFeedRaw : e100.s3Pre;
  const res = judgePlant(
    input,
    { s1: plantFeedStream(input.r100), ...r100, ...e100, ...v102, columnFeed: { ...t101.s3, id, label }, s4: t101.s4, s5: t101.s5, t101Res: t101.col },
    t0,
  );
  if (CACHE.size >= MAX_CACHE) CACHE.delete(CACHE.keys().next().value as string);
  CACHE.set(key, res);
  return res;
}
