/** Two small steam plants as data. They prove the engine; they are not labs. */
import type { PlantPackSpec } from '@/lib/machine/blockSpec';
import { getFluid } from '@/lib/fluids/registry';
import type { PlantSolution } from '../solve';

const kmolH = (kgH: number) => ({ H2O: kgH / getFluid('water').species.H2O.mw });

export interface RankineSettings {
  /** Water going round. */
  kgH: number;
  boilerBar: number;
  /** Null: saturated steam. */
  steamTempC: number | null;
  condenserBar: number;
  turbinePct: number;
  pumpPct: number;
  generatorPct?: number;
}

/** Boiler, turbine, condenser, pump: the textbook Rankine cycle, with a generator on the shaft. */
export function rankinePack(c: RankineSettings): PlantPackSpec {
  return {
    id: 'rankine', name: 'Steam cycle', industry: 'power',
    description: 'Water boiled, expanded through a turbine, condensed and pumped back.',
    units: [
      { id: 'BOIL', blockSlug: 'steam-generator', label: 'Boiler', initialPatch: { steamTempC: c.steamTempC } },
      { id: 'TURB', blockSlug: 'turbine', label: 'Turbine', initialPatch: { exhaustBar: c.condenserBar, isentropicPct: c.turbinePct } },
      { id: 'GEN', blockSlug: 'generator', label: 'Generator', initialPatch: { efficiencyPct: c.generatorPct ?? 98 } },
      { id: 'COND', blockSlug: 'condenser', label: 'Condenser' },
      { id: 'PUMP', blockSlug: 'feed-pump', label: 'Feed pump', initialPatch: { dischargeBar: c.boilerBar, isentropicPct: c.pumpPct } },
    ],
    connections: [
      { id: 'steam', fromUnit: 'BOIL', fromPort: 'steam_out', toUnit: 'TURB', toPort: 'steam_in', kind: 'material' },
      { id: 'exhaust', fromUnit: 'TURB', fromPort: 'exhaust_out', toUnit: 'COND', toPort: 'steam_in', kind: 'material' },
      { id: 'condensate', fromUnit: 'COND', fromPort: 'water_out', toUnit: 'PUMP', toPort: 'water_in', kind: 'material' },
      { id: 'feedwater', fromUnit: 'PUMP', fromPort: 'water_out', toUnit: 'BOIL', toPort: 'water_in', kind: 'material' },
      { id: 'shaft', fromUnit: 'TURB', fromPort: 'shaft', toUnit: 'GEN', toPort: 'shaft', kind: 'shaft' },
    ],
    // Nothing enters or leaves, so this also says how much water goes round.
    loopStarts: { condensate: { fluid: 'water', kmolH: kmolH(c.kgH), tempC: 20, pressureBar: c.condenserBar } },
  };
}

export interface CycleFigures {
  heatInKW: number;
  heatOutKW: number;
  /** Turbine shaft less pump shaft. */
  netKW: number;
  efficiencyPct: number;
  /** Share of the turbine's work the pump takes back. */
  backWorkPct: number;
}

export function cycleFigures(s: PlantSolution): CycleFigures {
  const turbine = -s.units.TURB.powerKW;
  const pump = s.units.PUMP.powerKW;
  const heatInKW = s.units.BOIL.heatKW;
  return { heatInKW, heatOutKW: -s.units.COND.heatKW, netKW: turbine - pump, efficiencyPct: (100 * (turbine - pump)) / heatInKW, backWorkPct: (100 * pump) / turbine };
}

/** The boiler lab's B-101 on a small turbine. Blowdown leaves the loop, so fresh water sets how much goes round. */
export function boilerHousePack(c: { makeUpKgH: number; blowdownPct: number }): PlantPackSpec {
  return {
    id: 'boiler-house', name: 'Boiler house', industry: 'power',
    description: 'B-101 drives a turbine; its condensate comes back, and make-up water replaces the blowdown.',
    units: [
      { id: 'TEE', blockSlug: 'mixer', label: 'Condensate and make-up' },
      { id: 'PUMP', blockSlug: 'feed-pump', label: 'Feed pump', initialPatch: { dischargeBar: 15, isentropicPct: 75 } },
      { id: 'B-101', blockSlug: 'boiler', label: 'Boiler', initialPatch: { blowdownPct: c.blowdownPct } },
      { id: 'TURB', blockSlug: 'turbine', label: 'Turbine', initialPatch: { exhaustBar: 0.2, isentropicPct: 75 } },
      { id: 'COND', blockSlug: 'condenser', label: 'Condenser' },
    ],
    feeds: [{ id: 'make-up', toUnit: 'TEE', toPort: 'in_a', stream: { fluid: 'water', kmolH: kmolH(c.makeUpKgH), tempC: 25, pressureBar: 1 } }],
    connections: [
      { id: 'suction', fromUnit: 'TEE', fromPort: 'out', toUnit: 'PUMP', toPort: 'water_in', kind: 'material' },
      { id: 'feedwater', fromUnit: 'PUMP', fromPort: 'water_out', toUnit: 'B-101', toPort: 'feedwater_in', kind: 'material' },
      { id: 'steam', fromUnit: 'B-101', fromPort: 'steam_out', toUnit: 'TURB', toPort: 'steam_in', kind: 'material' },
      { id: 'exhaust', fromUnit: 'TURB', fromPort: 'exhaust_out', toUnit: 'COND', toPort: 'steam_in', kind: 'material' },
      { id: 'condensate', fromUnit: 'COND', fromPort: 'water_out', toUnit: 'TEE', toPort: 'in_b', kind: 'material' },
    ],
    loopStarts: { condensate: { fluid: 'water', kmolH: kmolH(6000), tempC: 55, pressureBar: 0.2 } },
  };
}
