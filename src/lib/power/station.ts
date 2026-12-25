/**
 * The power station running steadily: fire and air temperature in, electricity out. The steam loop is a
 * plant pack solved by the plant engine on IF97 steam; the condenser and the cooling tower close it.
 *
 * Size and settings: a single-casing condensing set of tens of megawatts, enough for a town.
 * - 80 bar and 510 °C at the boiler: the usual class for 30 to 60 MW industrial sets (Siemens SST-300 brochure:
 *   up to 50 MW, 140 bar, 540 °C).
 * - Turbine 84 % and pump 78 % isentropic, generator 98 %: Moran & Shapiro chapter 8; El-Wakil, Powerplant Technology.
 * - Gas-fired boiler 88 %: US DOE steam tip sheets give 85 to 90 % for large gas boilers with an economiser.
 * - No reheat and no feed heaters, so it sits a few points under a real station of this size.
 */
import { WATER } from '@/lib/fluids/water';
import { saturationBar } from '@/lib/fluids/water';
import { rankinePack } from '@/lib/plantEngine/packs/steam';
import { type PlantSolution, solvePack } from '@/lib/plantEngine/solve';
import { solveTower, type TowerDesign, type TowerResult } from './air';

const ONE = { H2O: 1 };

export const STATION = {
  steamBar: 80,
  steamC: 510,
  turbinePct: 84,
  pumpPct: 78,
  generatorPct: 98,
  boilerPct: 88,
  /** Heat into the water and steam at 100 % fire, kW. */
  fullHeatKW: 119_000,
  /** Lower heating value of natural gas, MJ/kg (typical pipeline gas). */
  gasMJkg: 48,
  tower: { waterKgS: 1900, airKgS: 1650, ntu: 1.75 } satisfies TowerDesign,
  /** Condenser: heat it passes per degree, kW/K (about 3400 m² at 2.8 kW/m²K, Heat Exchange Institute range). */
  condenserUA: 9500,
  /** Lift and friction the cooling-water pumps work against, m, and their efficiency. */
  coolingHeadM: 18,
  coolingPumpPct: 80,
  humidityPct: 70,
  /** Speed of a two-pole generator on a 50 Hz grid. */
  rpm: 3000,
  hz: 50,
  /** Evening peak of one home, kW: 1 kW is the usual after-diversity figure for homes without electric heating. */
  homeKW: 1,
} as const;

export interface StationInput {
  /** 100 is the design fire. */
  firePct: number;
  airC: number;
}
export const STATION_BASELINE: StationInput = { firePct: 100, airC: 27 };
export const STATION_RANGE = { firePct: [40, 110], airC: [8, 40] } as const;

export interface StationResult {
  input: StationInput;
  steamKgS: number;
  steamC: number;
  steamBar: number;
  feedwaterC: number;
  exhaustC: number;
  exhaustBar: number;
  /** Share of the exhaust that is water droplets, %. */
  exhaustWetPct: number;
  fuelKW: number;
  gasKgS: number;
  heatKW: number;
  shaftKW: number;
  generatorKW: number;
  /** What the station's own pumps use. */
  ownUseKW: number;
  /** What goes out on the lines. */
  cityKW: number;
  rejectedKW: number;
  stackKW: number;
  efficiencyPct: number;
  tower: TowerResult;
  homes: number;
  /** The engine's own answer, for the validator. */
  loop: PlantSolution;
}

const CP_WATER = 4.18;
const tower = STATION.tower;
/** Share of the way from cold water to steam temperature that the cooling water gets. */
const condenserReach = 1 - Math.exp(-STATION.condenserUA / (tower.waterKgS * CP_WATER));

/** Temperature the exhaust steam settles at when the condenser must get rid of this heat. */
export function condensingC(rejectedKW: number, airC: number): { tempC: number; tower: TowerResult } {
  const t = solveTower(tower, rejectedKW, airC, STATION.humidityPct);
  return { tempC: t.coldWaterC + (t.hotWaterC - t.coldWaterC) / condenserReach, tower: t };
}

const coolingPumpKW = (tower.waterKgS * 9.81 * STATION.coolingHeadM) / 1000 / (STATION.coolingPumpPct / 100);

export function solveStation(input: StationInput): StationResult {
  const heatKW = (STATION.fullHeatKW * input.firePct) / 100;
  const fuelKW = heatKW / (STATION.boilerPct / 100);
  // The colder the condenser, the more work per kilogram, and the less heat left to reject: go round until it settles.
  let kgS = heatKW / 3200;
  let rejected = heatKW * 0.66;
  let loop!: PlantSolution;
  let cond!: ReturnType<typeof condensingC>;
  for (let i = 0; i < 12; i++) {
    cond = condensingC(rejected, input.airC);
    const pack = rankinePack({
      kgH: kgS * 3600, boilerBar: STATION.steamBar, steamTempC: STATION.steamC, condenserBar: saturationBar(cond.tempC),
      turbinePct: STATION.turbinePct, pumpPct: STATION.pumpPct, generatorPct: STATION.generatorPct,
    });
    // On a cold night the condenser sits below the pack's own 20 °C first guess, which would then be steam.
    loop = solvePack({ ...pack, loopStarts: { condensate: { ...pack.loopStarts!.condensate, tempC: 5 } } });
    if (loop.status !== 'solved') throw new Error(`Power station: ${loop.problem}`);
    const ratio = heatKW / loop.units.BOIL.heatKW;
    kgS *= ratio;
    const next = -loop.units.COND.heatKW * ratio;
    const moved = Math.abs(next - rejected) / heatKW + Math.abs(ratio - 1);
    rejected = next;
    if (moved < 1e-10) break;
  }
  const shaftKW = -loop.units.TURB.powerKW;
  const generatorKW = (shaftKW * STATION.generatorPct) / 100;
  const ownUseKW = loop.units.PUMP.powerKW + coolingPumpKW;
  const cityKW = generatorKW - ownUseKW;
  return {
    input,
    steamKgS: kgS,
    steamC: loop.streams.steam.tempC,
    steamBar: loop.streams.steam.pressureBar,
    feedwaterC: loop.streams.feedwater.tempC,
    exhaustC: loop.streams.exhaust.tempC,
    exhaustBar: loop.streams.exhaust.pressureBar,
    exhaustWetPct: 100 * (1 - loop.streams.exhaust.vapourFrac),
    fuelKW,
    gasKgS: fuelKW / 1000 / STATION.gasMJkg,
    heatKW,
    shaftKW,
    generatorKW,
    ownUseKW,
    cityKW,
    rejectedKW: -loop.units.COND.heatKW,
    stackKW: fuelKW - heatKW,
    efficiencyPct: (100 * cityKW) / fuelKW,
    tower: cond.tower,
    homes: cityKW / STATION.homeKW,
    loop,
  };
}

/** Work one kilogram of steam does in the turbine, and its enthalpy on the way in (kJ/kg). */
export function expansion(steamBar: number, condC: number): { workKJkg: number; hInKJkg: number } {
  const inlet = WATER.at(ONE, STATION.steamC, steamBar);
  const out = WATER.atEntropy!(ONE, inlet.sKJkgK!, saturationBar(condC));
  return { workKJkg: (STATION.turbinePct / 100) * (inlet.hKJkg - out.hKJkg), hInKJkg: inlet.hKJkg };
}
