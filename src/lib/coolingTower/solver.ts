/**
 * CT-101, a natural-draught cooling tower 55 m high: the one at the power station, on its own. Nothing turns in it. Warm damp
 * air is lighter than the air outside, so it climbs and pulls fresh air in at the feet; how much depends on the heat, and
 * the heat it can carry depends on the air. Salt stays behind when water leaves as cloud. Pure TypeScript.
 */
import { saturationBar } from '@/lib/fluids/water';
import { airEnthalpy, humidity, saturatedHumidity, solveTower } from '@/lib/power/air';
import { expansion, STATION } from '@/lib/power/station';
import type { CoolingTowerInput, CoolingTowerResult, TowerWarning } from './schema';

export const CT101 = {
  heightM: 55,
  /** From the top of the packing to the rim: what does the pulling. */
  draughtM: 44,
  /** Area of the packing, m². */
  areaM2: 900,
  /** Mineral salt in the river, mg per litre, and in the sea. */
  riverPpm: 220,
  seaPpm: 35_000,
  /** Crust starts to form above this. */
  crustPpm: 1700,
  /** Drops carried off, as a share of the water going round: with the catcher and without. */
  drift: 0.00005,
  driftBare: 0.002,
  warmLimitC: 33,
  /** The turbine trips when its condenser rises to this. */
  tripBar: 0.25,
  /** Merkel's packing law, NTU = c (L/G)^0.4, set by the design day. */
  packing: 1.75 / (1900 / 1650) ** 0.4,
} as const;

/** Density of damp air, kg/m³. Water vapour is lighter than air, so damp air is lighter than dry. */
export const airDensity = (tempC: number, w: number): number => (101_325 / (287.05 * (tempC + 273.15))) * ((1 + w) / (1 + 1.6078 * w));

/** Resistance of legs, packing and rim together, set so that the design day draws 1,650 kg/s. */
let _k: number | null = null;
function draughtFlow(outside: number, inside: number): number {
  const push = Math.max(0, outside - inside) * 9.81 * CT101.draughtM;
  return CT101.areaM2 * Math.sqrt((2 * outside * push) / (_k ?? 1));
}
function resistance(): number {
  if (_k !== null) return _k;
  const w = humidity(27, 70);
  const t = solveTower({ waterKgS: 1900, airKgS: 1650, ntu: 1.75 }, 78_000, 27, 70);
  const outside = airDensity(27, w);
  const inside = airDensity(t.airOutC, saturatedHumidity(t.airOutC));
  _k = 1;
  const free = draughtFlow(outside, inside);
  _k = (free / 1650) ** 2;
  return _k;
}

function turbineAt(coldC: number, rangeC: number, waterKgS: number): { mw: number; bar: number } {
  const reach = 1 - Math.exp(-STATION.condenserUA / (waterKgS * 4.18));
  const condC = Math.min(90, coldC + rangeC / reach);
  return { mw: (36.8 * expansion(STATION.steamBar, condC).workKJkg * STATION.generatorPct) / 100 / 1000, bar: saturationBar(condC) };
}

export function solveCoolingTower(input: CoolingTowerInput): CoolingTowerResult {
  resistance();
  const heatKW = input.heatMW * 1000;
  const wIn = humidity(input.airC, input.humidityPct);
  const outside = airDensity(input.airC, wIn);
  const driftKgS = input.waterKgS * (input.catcher === 'missing' ? CT101.driftBare : CT101.drift);

  // The more air climbs, the cooler it leaves and the weaker its pull: exactly one flow satisfies both.
  const hIn = airEnthalpy(input.airC, wIn);
  const settle = (block: number): { air: number; outC: number } => {
    let lo = 0.1;
    let hi = 95;
    let air = 0;
    for (let i = 0; i < 48; i++) {
      const outC = 0.5 * (lo + hi);
      const w = saturatedHumidity(outC);
      const gain = airEnthalpy(outC, w) - hIn;
      air = gain > 0 ? heatKW / gain : Infinity;
      if (air > draughtFlow(outside, airDensity(outC, w)) * block) lo = outC;
      else hi = outC;
    }
    return { air, outC: 0.5 * (lo + hi) };
  };
  // Salt closes the packing, which slows the air: go round until they agree.
  let air = 1650;
  let crust = 0;
  let salt = 0;
  for (let i = 0; i < 40; i++) {
    // Crust also stands in the way of the air.
    const flow = settle((1 - 0.0045 * crust) * (1 - input.boardsPct / 100) ** 0.85);
    air = flow.air;
    // Salt: what comes in with the top-up must leave with the drain and the flying drops.
    const leaves = input.drainKgS + driftKgS;
    const evaporated = Math.max(0, air * (saturatedHumidity(flow.outC) - wIn));
    salt = (CT101.riverPpm * (evaporated + leaves)) / Math.max(leaves, 1e-6);
    const crustNext = Math.max(0, Math.min(70, 70 * (1 - Math.exp(-(salt - CT101.crustPpm) / 5200))));
    const moved = Math.abs(crustNext - crust);
    crust = crustNext;
    if (moved < 1e-7) break;
  }
  const open = Math.max(0.12, (1 - crust / 100) * (1 - input.spraysBlockedPct / 100) ** 0.9);
  const t = solveTower({ waterKgS: input.waterKgS, airKgS: air, ntu: CT101.packing * (input.waterKgS / air) ** 0.4 * open }, heatKW, input.airC, input.humidityPct);

  const { mw, bar } = turbineAt(t.coldWaterC, t.hotWaterC - t.coldWaterC, input.waterKgS);
  const warnings: TowerWarning[] = [];
  const warn = (code: TowerWarning['code'], severity: TowerWarning['severity'], message: string) => warnings.push({ code, severity, message });
  const icing = input.airC <= -3 && t.coldWaterC < 9;
  if (icing) warn('ICE', 'critical', `The water leaves at ${t.coldWaterC.toFixed(1)} °C into air at ${input.airC.toFixed(0)} °C. Ice is growing on the packing at the edge, and it weighs tonnes.`);
  if (crust > 45) warn('CRUST_COLLAPSE', 'critical', `Salt has closed ${crust.toFixed(0)} % of the packing. It is now heavy enough to bring it down.`);
  else if (crust > 6) warn('CRUST', 'warning', `Salt crust has closed ${crust.toFixed(0)} % of the packing.`);
  if (bar >= CT101.tripBar) warn('VACUUM_TRIP', 'critical', `Water this warm lets the turbine’s condenser rise to ${bar.toFixed(2)} bar. The turbine has tripped.`);
  else if (t.coldWaterC > CT101.warmLimitC) warn('WARM_WATER', 'warning', `The water goes back at ${t.coldWaterC.toFixed(1)} °C. The turbine loses power with every degree.`);
  if (input.catcher === 'missing') warn('DRIFT', 'warning', `Without the drop catcher ${driftKgS.toFixed(1)} kilos of pool water a second rain on the neighbours, salt and germs and all.`);
  if (input.spraysBlockedPct >= 25) warn('SPRAYS', 'warning', 'Blocked sprays leave dry patches. The air takes the easy way, through the dry part.');
  if (input.drainKgS > 14) warn('WASTEFUL', 'info', 'The drain is wide open. The pool is clean, and a lot of good water runs away.');

  return {
    inputs: input,
    regime: icing ? 'icing' : crust > 6 ? 'crusted' : t.coldWaterC > CT101.warmLimitC ? 'struggling' : 'cooling',
    hotC: t.hotWaterC, coldC: t.coldWaterC, wetBulbC: t.wetBulbC, gapC: t.coldWaterC - t.wetBulbC,
    airKgS: air, airMs: air / outside / CT101.areaM2, airOutC: t.airOutC,
    cloudKgS: Math.max(0, t.evaporatedKgS), driftKgS, topUpKgS: Math.max(0, t.evaporatedKgS) + driftKgS + input.drainKgS,
    saltPpm: salt, seaShare: salt / CT101.seaPpm, crustPct: crust,
    turbineMW: bar >= CT101.tripBar ? 0 : mw, condenserBar: bar,
    warnings,
  };
}

