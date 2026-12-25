/** How many cases and questions each lab has. Runs on the server: it reads the labs' own data, solvers and all. */
import { BOILER_FIX } from '@/data/boiler/fix';
import { BOILER_PROVE } from '@/data/boiler/prove';
import { COMPRESSOR_FIX } from '@/data/compressor/fix';
import { COMPRESSOR_PROVE } from '@/data/compressor/prove';
import { CSTR_FIX } from '@/data/cstr/fix';
import { CSTR_PROVE } from '@/data/cstr/prove';
import { DECANTER_FIX } from '@/data/decanter/fix';
import { DECANTER_PROVE } from '@/data/decanter/prove';
import { DISTILLATION_FIX } from '@/data/distillation/fix';
import { DISTILLATION_PROVE } from '@/data/distillation/prove';
import { FLASH_FIX } from '@/data/flash/fix';
import { FLASH_PROVE } from '@/data/flash/prove';
import { HX_FIX } from '@/data/heat-exchanger/fix';
import { HX_PROVE } from '@/data/heat-exchanger/prove';
import { PUMP_FIX } from '@/data/pump/fix';
import { PUMP_PROVE } from '@/data/pump/prove';
import { COOLING_TOWER_FIX } from '@/data/cooling-tower/fix';
import { COOLING_TOWER_PROVE } from '@/data/cooling-tower/prove';
import { GENERATOR_FIX } from '@/data/generator/fix';
import { GENERATOR_PROVE } from '@/data/generator/prove';
import { TURBINE_FIX } from '@/data/turbine/fix';
import { TURBINE_PROVE } from '@/data/turbine/prove';
import type { CaseName, MachineTotals } from './carryOn';

const LABS: ReadonlyArray<[slug: string, fix: { cases: ReadonlyArray<CaseName> }, prove: readonly unknown[]]> = [
  ['pump', PUMP_FIX, PUMP_PROVE],
  ['cstr', CSTR_FIX, CSTR_PROVE],
  ['heat-exchanger', HX_FIX, HX_PROVE],
  ['flash-drum', FLASH_FIX, FLASH_PROVE],
  ['distillation', DISTILLATION_FIX, DISTILLATION_PROVE],
  ['decanter', DECANTER_FIX, DECANTER_PROVE],
  ['boiler', BOILER_FIX, BOILER_PROVE],
  ['compressor', COMPRESSOR_FIX, COMPRESSOR_PROVE],
  ['turbine', TURBINE_FIX, TURBINE_PROVE],
  ['generator', GENERATOR_FIX, GENERATOR_PROVE],
  ['cooling-tower', COOLING_TOWER_FIX, COOLING_TOWER_PROVE],
];

export const machineTotals = (): MachineTotals[] =>
  LABS.map(([slug, fix, prove]) => ({
    slug,
    cases: fix.cases.length,
    questions: prove.length,
    caseList: fix.cases.map(({ id, title, headline }) => ({ id, title, headline })),
  }));
