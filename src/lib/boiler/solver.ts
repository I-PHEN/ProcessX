/**
 * B-101: D-type water-tube package boiler, natural gas, 10 t/h of saturated steam at 10 bar gauge.
 *
 * Furnace: one well-stirred hot zone radiating to the water walls. Generating bank: ε-NTU with
 * boiling water on the cold side. Drum: saturated, at the pressure where steam made equals steam
 * drawn. If the feed cannot keep up, the settled state is found by letting tube surface run dry
 * until the boiler makes only what the feed allows. Pure TypeScript.
 */
import { burn, flueEnthalpyKW, type Flue } from './combustion';
import type { BoilerInput, BoilerResult, BoilerTrip, BoilerWarning } from './schema';
import { feedEnthalpy, satProps, tSatC, type SatProps } from './steam';

const ATM = 1.01325;
const SIGMA = 5.670374e-11; // kW/m²·K⁴

export const B101 = {
  lhvKJkg: 50010,
  hhvKJkg: 55500,
  /** Fuel at 100 % fire. */
  maxFuelKgS: 0.182,
  /** Water-wall area facing the flame, and its flame-to-wall exchange factor. */
  wallAreaM2: 28,
  wallExchange: 0.5,
  /** Hottest spot over the average wall flux. */
  peakFactor: 1.6,
  bankAreaM2: 240,
  /** Gas-side coefficient in the bank at full flue flow, kW/m²·K; scales as flow^0.6. */
  bankH: 0.05,
  fullFlueKgS: 3.7,
  boilingH: 15,
  tubeWallM: 0.0032,
  steelK: 45,
  /** Mixed calcium and silica scale, W/m·K. Published values run from about 0.2 to 2.5. */
  scaleK: 1.0,
  /** Carbon-steel tube: long-service oxidation limit (850 °F). */
  metalLimitC: 454,
  /** Steam-only cooling inside a dry tube, kW/m²·K. */
  dryH: 0.06,
  steelMeltC: 1450,
  tubeMassKg: 6500,
  steelCp: 0.62,
  /** Casing loss, share of full-fire heat. */
  casingFrac: 0.01,
  pumpKgH: 16000,
  drumIdM: 1.1,
  drumLengthM: 4.0,
  /** Gauge glass covers this much either side of the drum centre line. */
  glassHalfM: 0.25,
  normalLevelPct: 50,
  lowWaterTripPct: 20,
  highPressureTripBarG: 12.5,
  reliefSetBarG: 14,
  mawpBarG: 14,
  reliefAreaMm2: 1841,
  coTripPpm: 2000,
  tdsLimitPpm: 3500,
} as const;

const CASING_KW = B101.casingFrac * B101.maxFuelKgS * B101.hhvKJkg;

/** API 520 (SI) steam relief capacity, Kd = 0.975, saturated steam. */
export function reliefCapacityKgH(pBarG: number, blockedPct: number): number {
  return (B101.reliefAreaMm2 * 0.975 * (pBarG + ATM) * 100 * (1 - blockedPct / 100)) / 190.5;
}

/** Water in the drum up to a gauge-glass reading, m³. */
function drumWaterM3(levelPct: number): number {
  const r = B101.drumIdM / 2;
  const h = r + B101.glassHalfM * (levelPct / 50 - 1);
  return B101.drumLengthM * (r * r * Math.acos((r - h) / r) - (r - h) * Math.sqrt(2 * r * h - h * h));
}

/** Monotonic root find; `rising` says which way f goes with x. */
function bisect(lo: number, hi: number, f: (x: number) => number, rising: boolean, steps = 38): number {
  for (let i = 0; i < steps; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0 === rising) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

interface Fire {
  fuelKgS: number;
  flue: Flue;
  furnaceExitC: number;
  stackC: number;
  fluxKWm2: number;
  absorbedKW: number;
}

/** Heat the water takes from a given fire, with only `wet` of the tube surface wetted. */
function fireBoiler(fuelKgS: number, input: BoilerInput, tSat: number, wet: number): Fire {
  const flue = burn(fuelKgS, input.excessAirPct);
  const heatIn = fuelKgS * B101.lhvKJkg - flue.coLossKW - CASING_KW;
  if (fuelKgS <= 0 || heatIn <= 0) {
    return { fuelKgS, flue, furnaceExitC: tSat, stackC: tSat, fluxKWm2: 0, absorbedKW: 0 };
  }
  const scaleR = input.scaleMm / B101.scaleK; // m²·K/kW
  const wallR = 1 / B101.boilingH + (B101.tubeWallM / B101.steelK) * 1000 + scaleR;
  const k = SIGMA * B101.wallExchange;
  const wallFlux = (gasC: number) => {
    const g4 = (gasC + 273.15) ** 4;
    let q = 0;
    for (let i = 0; i < 6; i++) {
      const ts = tSat + 273.15 + q * wallR;
      q -= (q - k * (g4 - ts ** 4)) / (1 + 4 * k * ts ** 3 * wallR);
    }
    return q;
  };
  const area = B101.wallAreaM2 * wet;
  const exitC = bisect(tSat, 2300, (t) => flueEnthalpyKW(flue, t) + area * wallFlux(t) - heatIn, true);
  const fluxKWm2 = wallFlux(exitC);

  const hGas = B101.bankH * (flue.fluekgS / B101.fullFlueKgS) ** 0.6;
  const ua = (B101.bankAreaM2 * wet) / (1 / hGas + scaleR);
  const hExit = flueEnthalpyKW(flue, exitC);
  let stackC = tSat + 0.1 * (exitC - tSat);
  for (let i = 0; i < 12; i++) {
    const cap = (hExit - flueEnthalpyKW(flue, stackC)) / Math.max(1e-6, exitC - stackC);
    const next = tSat + (exitC - tSat) * Math.exp(-ua / Math.max(1e-9, cap));
    // With no wet surface the gas leaves as it came; keep the secant slope defined.
    stackC = Math.min(next, exitC - 1e-3);
  }
  return { fuelKgS, flue, furnaceExitC: exitC, stackC, fluxKWm2, absorbedKW: heatIn - flueEnthalpyKW(flue, stackC) };
}

/** Dissolved solids and wet steam: above the limit the drum foams, and foam carries water out. */
function drumSolids(input: BoilerInput): { tds: number; moisture: number } {
  const b = input.blowdownPct / 100;
  const moistureAt = (c: number) => 0.0005 + 0.01 * Math.max(0, c / B101.tdsLimitPpm - 1);
  const tds = bisect(input.feedTdsPpm, 4e5, (c) => c * (b + (1 - b) * moistureAt(c)) - input.feedTdsPpm, true, 60);
  return { tds, moisture: moistureAt(tds) };
}

/** Heat to turn feed into one kg of (slightly wet) steam plus its share of blowdown, kJ/kg. */
function dutyPerKgSteam(input: BoilerInput, sat: SatProps, moisture: number): number {
  const b = input.blowdownPct / 100;
  const hs = sat.hg - moisture * sat.hfg;
  return hs + (b / (1 - b)) * sat.hf - feedEnthalpy(input.feedwaterTempC, sat.pBar) / (1 - b);
}

interface Running {
  pAbs: number;
  sat: SatProps;
  fire: Fire;
  firing: number;
  /** All steam leaving the drum, kg/h. */
  evapKgH: number;
  reliefKgH: number;
  wet: number;
  shortKgH: number;
}

function run(input: BoilerInput, moisture: number): Running {
  const pSet = input.pressureSetBarG + ATM;
  const b = input.blowdownPct / 100;
  const feedMax = (B101.pumpKgH * input.feedwaterAvailPct) / 100;
  const evapMax = feedMax * (1 - b);
  const auto = input.burnerMode === 'auto';
  const satAt = (p: number) => satProps(tSatC(p));
  const evap = (firing: number, sat: SatProps, wet: number) =>
    (3600 * fireBoiler(firing * B101.maxFuelKgS, input, sat.tempC, wet).absorbedKW) / dutyPerKgSteam(input, sat, moisture);
  const relief = (p: number) => {
    const over = (p - ATM) / B101.reliefSetBarG - 1;
    return over <= 0 ? 0 : reliefCapacityKgH(p - ATM, input.reliefBlockedPct) * Math.min(1, over / 0.03);
  };
  // The plant's valves pass steam in proportion to pressure (choked flow).
  const leaving = (p: number) => (input.steamDemandKgH * p) / pSet + relief(p);
  const pressureFor = (firing: number) =>
    bisect(1.2, 75, (p) => leaving(p) - Math.max(0, evap(firing, satAt(p), 1)), true, 30);

  let firing = auto ? 1 : input.manualFiringPct / 100;
  let pAbs = pSet;
  if (auto && evap(1, satAt(pSet), 1) >= input.steamDemandKgH) {
    const sat = satAt(pSet);
    firing = bisect(0, 1, (x) => evap(x, sat, 1) - input.steamDemandKgH, true);
  } else {
    pAbs = pressureFor(firing);
  }
  let sat = satAt(pAbs);
  let evapKgH = leaving(pAbs);
  let wet = 1;
  let shortKgH = 0;

  if (evapKgH > evapMax * (1 + 1e-9)) {
    // The feed cannot keep up. The level falls until bare tubes cut the steam to what the feed allows.
    shortKgH = evapKgH / (1 - b) - feedMax;
    evapKgH = evapMax;
    pAbs = Math.max(1.2, bisect(1.2, 75, (p) => leaving(p) - evapKgH, true));
    sat = satAt(pAbs);
    // The controller sees pressure fall and calls for full fire.
    if (auto) firing = 1;
    wet = evapKgH > 0 ? bisect(0, 1, (w) => evap(firing, sat, w) - evapKgH, true) : 0;
  }
  const fire = fireBoiler(firing * B101.maxFuelKgS, input, sat.tempC, wet);
  const reliefKgH = Math.min(relief(pAbs), evapKgH);
  return { pAbs, sat, fire, firing, evapKgH, reliefKgH, wet, shortKgH };
}

/** Bare steel facing the flame, cooled only by passing steam. */
function dryTubeC(fire: Fire, tSat: number): number {
  const g4 = (fire.furnaceExitC + 273.15) ** 4;
  const k = SIGMA * B101.wallExchange;
  const t = bisect(tSat, 2300, (x) => B101.dryH * (x - tSat) - k * (g4 - (x + 273.15) ** 4), true);
  return Math.min(t, B101.steelMeltC);
}

export function solveBoiler(input: BoilerInput): BoilerResult {
  const { tds, moisture } = drumSolids(input);
  const s = run(input, moisture);
  const lowWater = s.shortKgH > 0;
  const pG = s.pAbs - ATM;
  const { flue } = s.fire;

  let trip: BoilerTrip | null = null;
  if (!input.tripsBypassed) {
    if (flue.coPpm > B101.coTripPpm) trip = 'combustibles';
    else if (pG > B101.highPressureTripBarG) trip = 'high_pressure';
    else if (lowWater) trip = 'low_water';
  }

  const shortKgMin = s.shortKgH / 60;
  const drop = (toPct: number) =>
    lowWater ? ((drumWaterM3(B101.normalLevelPct) - drumWaterM3(toPct)) * s.sat.rhoF) / shortKgMin : null;
  const reliefCapacity = reliefCapacityKgH(B101.reliefSetBarG * 1.06, input.reliefBlockedPct);
  const shared = {
    inputs: input,
    trip,
    // What the analyser and the clock read when the trip came, or read now.
    o2DryPct: flue.o2DryPct,
    coPpm: flue.coPpm,
    minutesToLowWater: drop(B101.lowWaterTripPct),
    minutesToBareTubes: drop(0),
    drumTdsPpm: tds,
    reliefCapacityKgH: reliefCapacity,
  };

  if (trip) {
    // Fire out, steam valve shut, drum bottled up at the pressure it had, or at the limit that tripped it.
    const p = Math.min(pG, B101.highPressureTripBarG);
    const steamTempC = tSatC(p + ATM);
    return {
      ...shared,
      pressureBarG: p,
      steamTempC,
      steamKgH: 0, reliefKgH: 0, feedKgH: 0, blowdownKgH: 0, moisturePct: 0,
      firingPct: 0, fuelKgH: 0, fuelKW: 0, airKgH: 0, flueKgH: 0,
      furnaceExitC: steamTempC, stackTempC: steamTempC,
      heat: { steam: 0, blowdown: 0, dryFlue: 0, flueMoisture: 0, unburned: 0, casing: 0 },
      efficiencyPct: 0,
      levelPct: lowWater ? B101.lowWaterTripPct : B101.normalLevelPct,
      dryTubePct: 0, avgFluxKWm2: 0, peakFluxKWm2: 0, scaleDropC: 0,
      tubeMetalC: steamTempC, quenchSteamKg: 0, solidsOutPpmKgH: 0,
      warnings: warningsFor(input, { trip, pG: p, flue, tds, dryPct: 0, metalC: steamTempC, reliefKgH: 0, reliefCapacity, overloaded: false }),
    };
  }

  const { sat, fire } = s;
  const b = input.blowdownPct / 100;
  const feedKgH = s.evapKgH / (1 - b);
  const blowdownKgH = feedKgH * b;
  const fuelKW = fire.fuelKgS * B101.hhvKJkg;
  const hFeed = feedEnthalpy(input.feedwaterTempC, sat.pBar);
  const heatSteam = (s.evapKgH / 3600) * (sat.hg - moisture * sat.hfg - hFeed);
  const heatBlowdown = (blowdownKgH / 3600) * (sat.hf - hFeed);
  const wetSensible = flueEnthalpyKW(flue, fire.stackC, true);
  const avgFlux = s.wet > 0 ? fire.fluxKWm2 : 0;
  const peakFlux = avgFlux * B101.peakFactor;
  const scaleDropC = (peakFlux * input.scaleMm) / B101.scaleK;
  const wetMetalC = sat.tempC + peakFlux / B101.boilingH + scaleDropC + (peakFlux * B101.tubeWallM * 1000) / B101.steelK;
  const dryPct = lowWater ? 100 * (1 - s.wet) : 0;
  const dryC = dryPct > 0 ? dryTubeC(fire, sat.tempC) : 0;
  const metalC = Math.max(wetMetalC, dryC);

  return {
    ...shared,
    pressureBarG: pG,
    steamTempC: sat.tempC,
    steamKgH: s.evapKgH - s.reliefKgH,
    reliefKgH: s.reliefKgH,
    feedKgH,
    blowdownKgH,
    moisturePct: 100 * moisture,
    firingPct: 100 * s.firing,
    fuelKgH: 3600 * fire.fuelKgS,
    fuelKW,
    airKgH: 3600 * flue.airKgS,
    flueKgH: 3600 * flue.fluekgS,
    furnaceExitC: fire.furnaceExitC,
    stackTempC: fire.stackC,
    heat: {
      steam: heatSteam,
      blowdown: heatBlowdown,
      dryFlue: flueEnthalpyKW(flue, fire.stackC) - wetSensible,
      flueMoisture: wetSensible + fire.fuelKgS * (B101.hhvKJkg - B101.lhvKJkg),
      unburned: flue.coLossKW,
      casing: Math.min(CASING_KW, fuelKW),
    },
    efficiencyPct: fuelKW > 0 ? (100 * heatSteam) / fuelKW : 0,
    levelPct: lowWater ? 0 : B101.normalLevelPct,
    dryTubePct: dryPct,
    avgFluxKWm2: avgFlux,
    peakFluxKWm2: peakFlux,
    scaleDropC,
    tubeMetalC: metalC,
    quenchSteamKg: (B101.tubeMassKg * (dryPct / 100) * B101.steelCp * Math.max(0, dryC - sat.tempC)) / sat.hfg,
    solidsOutPpmKgH: tds * (blowdownKgH + s.evapKgH * moisture),
    warnings: warningsFor(input, {
      trip, pG, flue, tds, dryPct, metalC, reliefKgH: s.reliefKgH, reliefCapacity,
      overloaded: !lowWater && pG < input.pressureSetBarG - 0.05,
    }),
  };
}

function warningsFor(
  input: BoilerInput,
  s: {
    trip: BoilerTrip | null; pG: number; flue: Flue; tds: number; dryPct: number; metalC: number;
    reliefKgH: number; reliefCapacity: number; overloaded: boolean;
  },
): BoilerWarning[] {
  const out: BoilerWarning[] = [];
  const add = (code: BoilerWarning['code'], severity: BoilerWarning['severity'], message: string) => out.push({ code, severity, message });
  if (s.trip === 'low_water') add('TRIP_LOW_WATER', 'critical', `Low-water trip at ${B101.lowWaterTripPct} % in the glass. The burner is off and the tubes are still covered.`);
  if (s.trip === 'high_pressure') add('TRIP_HIGH_PRESSURE', 'critical', `High-pressure trip at ${B101.highPressureTripBarG} bar. The burner is off.`);
  if (s.trip === 'combustibles') add('TRIP_COMBUSTIBLES', 'critical', `Combustibles trip: ${Math.round(s.flue.coPpm).toLocaleString('en-US')} ppm CO in the flue gas.`);
  if (s.dryPct > 0) add('TUBES_DRY', 'critical', `${s.dryPct.toFixed(0)} % of the tube surface has no water behind it.`);
  if (s.metalC > B101.metalLimitC) add('TUBE_OVERHEAT', 'critical', `Hottest tube metal is ${s.metalC.toFixed(0)} °C. Its limit is ${B101.metalLimitC} °C.`);
  else if (s.metalC > B101.metalLimitC - 80) add('TUBE_HOT', 'warning', `Hottest tube metal is ${s.metalC.toFixed(0)} °C, close to its ${B101.metalLimitC} °C limit.`);
  if (s.pG > B101.mawpBarG * 1.06) add('OVERPRESSURE', 'critical', `Drum at ${s.pG.toFixed(1)} bar; it is built for ${B101.mawpBarG} bar.`);
  if (s.reliefKgH > 0) add('RELIEF_LIFTING', 'warning', `Relief valve is passing ${Math.round(s.reliefKgH).toLocaleString('en-US')} kg/h of steam.`);
  if (input.reliefBlockedPct > 10) add('RELIEF_BLOCKED', 'warning', `Relief valve can pass only ${Math.round(s.reliefCapacity).toLocaleString('en-US')} kg/h.`);
  if (!s.trip && s.flue.coPpm > 400) add('CO_HIGH', s.flue.coPpm > B101.coTripPpm ? 'critical' : 'warning', `${Math.round(s.flue.coPpm).toLocaleString('en-US')} ppm CO: the fire is short of air.`);
  if (s.tds > B101.tdsLimitPpm) add('FOAMING', 'warning', `Drum water holds ${Math.round(s.tds).toLocaleString('en-US')} ppm solids (limit ${B101.tdsLimitPpm.toLocaleString('en-US')}). It foams and wets the steam.`);
  if (s.overloaded) add('OVERLOAD', 'warning', `Full fire and pressure still sags to ${s.pG.toFixed(1)} bar. The plant wants more steam than this boiler makes.`);
  if (input.tripsBypassed) add('TRIPS_BYPASSED', 'warning', 'Safety trips are jumpered out.');
  return out;
}
