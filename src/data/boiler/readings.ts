/**
 * How the boiler's lessons write a number: always read from a solved boiler, rounded as the lab's own
 * gauges round it. `validate:boiler` fails on any digit in a lesson that does not come from here.
 */
import type { BoilerResult } from '@/lib/boiler/schema';
import { B101 } from '@/lib/boiler/solver';

type Read = (r: BoilerResult) => string;

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const bar = (v: number) => `${Number(v.toPrecision(3))} bar`;
const degC = (v: number) => `${n0(v)} °C`;
const kgH = (v: number) => `${n0(v)} kg/h`;
const pct = (v: number) => `${Number(v.toFixed(1))} %`;
const minutes = (v: number | null) => (v === null ? 'never' : `${v.toFixed(0)} minutes`);

const READINGS = {
  // What the gauges say.
  pressure: (r) => bar(r.pressureBarG),
  steam: (r) => kgH(r.steamKgH),
  level: (r) => pct(r.levelPct),
  boilsAt: (r) => degC(r.steamTempC),
  metal: (r) => degC(r.tubeMetalC),
  scaleDrop: (r) => degC(r.scaleDropC),
  furnace: (r) => degC(r.furnaceExitC),
  stack: (r) => degC(r.stackTempC),
  gas: (r) => kgH(r.fuelKgH),
  air: (r) => kgH(r.airKgH),
  oxygen: (r) => pct(r.o2DryPct),
  carbonMonoxide: (r) => n0(r.coPpm),
  salt: (r) => n0(r.drumTdsPpm),
  drain: (r) => kgH(r.blowdownKgH),
  feed: (r) => kgH(r.feedKgH),
  relief: (r) => kgH(r.reliefKgH),
  reliefCanPass: (r) => kgH(r.reliefCapacityKgH),
  wetSteam: (r) => `${r.moisturePct.toFixed(2)} %`,
  waterInSteam: (r) => kgH((r.moisturePct / 100) * r.steamKgH),
  dryTubes: (r) => pct(Math.round(r.dryTubePct)),
  flashSteam: (r) => `${n0(r.quenchSteamKg)} kg`,
  toSwitch: (r) => minutes(r.minutesToLowWater),
  toEmpty: (r) => minutes(r.minutesToBareTubes),
  // What it was set to.
  wanted: (r) => kgH(r.inputs.steamDemandKgH),
  feedArrivesAt: (r) => degC(r.inputs.feedwaterTempC),
  feedSalt: (r) => n0(r.inputs.feedTdsPpm),
  spareAir: (r) => pct(r.inputs.excessAirPct),
  manualFire: (r) => pct(r.inputs.manualFiringPct),
  scale: (r) => `${r.inputs.scaleMm.toFixed(1)} mm`,
  pumpsCanGive: (r) => kgH((B101.pumpKgH * r.inputs.feedwaterAvailPct) / 100),
  // How it was built.
  steelLimit: () => degC(B101.metalLimitC),
  builtFor: () => bar(B101.mawpBarG),
  pressureSwitch: () => bar(B101.highPressureTripBarG),
  reliefOpensAt: () => bar(B101.reliefSetBarG),
  waterSwitch: () => pct(B101.lowWaterTripPct),
  saltLimit: () => n0(B101.tdsLimitPpm),
} satisfies Record<string, Read>;

export const READ: Readonly<Record<keyof typeof READINGS, Read>> = READINGS;
