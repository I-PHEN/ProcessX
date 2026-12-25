/**
 * Moist air and the cooling tower. The tower can only cool water toward the wet-bulb temperature of the air,
 * which is why a hot, sticky day costs a power station output. Pure TypeScript.
 *
 * Tower: effectiveness-NTU for counterflow, Braun, Klein & Mitchell, ASHRAE Transactions 95(2), 1989.
 * Air: ASHRAE Handbook of Fundamentals (2021), chapter 1, ideal moist air at sea level.
 */
import { saturationBar } from '@/lib/fluids/water';

const SEA_LEVEL_BAR = 1.01325;
const CP_WATER = 4.18;

/** Water carried by saturated air, kg per kg of dry air. */
export const saturatedHumidity = (tempC: number): number => humidity(tempC, 100);

/** Water in air at this relative humidity, which is a share of the vapour pressure. */
export function humidity(tempC: number, relativeHumidityPct: number): number {
  const p = (relativeHumidityPct / 100) * saturationBar(tempC);
  return (0.622 * p) / (SEA_LEVEL_BAR - p);
}

/** Enthalpy of moist air, kJ per kg of dry air. */
export const airEnthalpy = (tempC: number, w: number): number => 1.006 * tempC + w * (2501 + 1.86 * tempC);
const saturatedEnthalpy = (tempC: number) => airEnthalpy(tempC, saturatedHumidity(tempC));

/** Where a rising function of temperature reaches `target`. */
function temperatureAt(f: (t: number) => number, target: number, lo: number, hi: number): number {
  for (let i = 0; i < 44; i++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) < target) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** The coldest that evaporation can make a wet thing in this air. */
export function wetBulbC(airC: number, relativeHumidityPct: number): number {
  const w = humidity(airC, relativeHumidityPct);
  // Adiabatic saturation: air and evaporated water leave saturated at the wet-bulb temperature.
  const gap = (t: number) => saturatedEnthalpy(t) - (saturatedHumidity(t) - w) * CP_WATER * t;
  return temperatureAt(gap, airEnthalpy(airC, w), 0.1, airC);
}

export interface TowerDesign {
  /** Water over the packing and dry air up the shell, kg/s. */
  waterKgS: number;
  airKgS: number;
  /** Size of the packing, as number of transfer units. */
  ntu: number;
}

export interface TowerResult {
  hotWaterC: number;
  coldWaterC: number;
  wetBulbC: number;
  /** Water that leaves as vapour: the plume. */
  evaporatedKgS: number;
  /** The air as it leaves the top, saturated. */
  airOutC: number;
}

/** The two water temperatures at which the tower gets rid of exactly this much heat. */
export function solveTower(d: TowerDesign, heatKW: number, airC: number, relativeHumidityPct: number): TowerResult {
  const w = humidity(airC, relativeHumidityPct);
  const hIn = airEnthalpy(airC, w);
  const range = heatKW / (d.waterKgS * CP_WATER);
  const removed = (hot: number): number => {
    const cold = hot - range;
    const slope = (saturatedEnthalpy(hot) - saturatedEnthalpy(cold)) / Math.max(range, 1e-6);
    const m = (d.airKgS * slope) / (d.waterKgS * CP_WATER);
    const e = Math.exp(-d.ntu * (1 - m));
    const eff = Math.abs(1 - m) < 1e-6 ? d.ntu / (1 + d.ntu) : (1 - e) / (1 - m * e);
    return eff * d.airKgS * (saturatedEnthalpy(hot) - hIn);
  };
  const wet = wetBulbC(airC, relativeHumidityPct);
  const hot = temperatureAt(removed, heatKW, Math.max(wet, range + 0.2), 75);
  const airOut = temperatureAt(saturatedEnthalpy, hIn + heatKW / d.airKgS, 0.1, 75);
  return { hotWaterC: hot, coldWaterC: hot - range, wetBulbC: wet, evaporatedKgS: d.airKgS * (saturatedHumidity(airOut) - w), airOutC: airOut };
}
