/** Every machine that can stand in a plant. A new one is one file and one line here. */
import type { AnyUnitModel } from '../unit';
import { CONDENSER, FEED_PUMP, GENERATOR, MIXER, SPLITTER, STEAM_GENERATOR, TURBINE } from './basic';
import { BOILER_B101 } from './boiler';
import { PG_COLUMN, PG_COOLER, PG_DRUM, PG_REACTOR } from './pg';

export const UNIT_MODELS: readonly AnyUnitModel[] = [
  PG_REACTOR, PG_COOLER, PG_DRUM, PG_COLUMN,
  BOILER_B101,
  STEAM_GENERATOR, TURBINE, CONDENSER, FEED_PUMP, GENERATOR, MIXER, SPLITTER,
];

const BY_SLUG = new Map(UNIT_MODELS.map((m) => [m.slug, m]));

export function getUnitModel(slug: string): AnyUnitModel | null {
  return BY_SLUG.get(slug) ?? null;
}
