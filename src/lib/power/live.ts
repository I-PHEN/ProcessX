/**
 * What the 3D station and city read every frame. The page writes this one object in place, either from the steady
 * station or from the running evening, so nothing re-renders and nothing is allocated while it runs. No React.
 */
import { baselineBoiler3dState, type Boiler3dState } from '@/lib/boiler/state3d';
import { DISTRICTS, EVENING_S, type Evening, litShare, waterPct } from './evening';
import type { StationResult } from './station';

/** The story's glowing drop: water, steam, or the spark that goes on to the city. */
export type DropKind = 'water' | 'steam' | 'spark';
export interface DropRun {
  path: ReadonlyArray<readonly [number, number, number]>;
  kind: DropKind;
  /** Metres a second along the path; it starts again at the end. */
  speed: number;
}

export interface PowerLive {
  /** Heat from the fire, 1 at the design fire. */
  heat: number;
  bar: number;
  waterPct: number;
  hz: number;
  /** 0 stopped to 1 at 50 Hz. */
  spin: number;
  cityKW: number;
  steamKgS: number;
  feedKgS: number;
  /** Cooling water, always the same: its pumps have one speed. */
  coolingKgS: number;
  evaporatedKgS: number;
  exhaustC: number;
  /** 0 shut to 1 wide open. */
  relief: number;
  /** Target brightness of each district, 0 or 1, in the order of DISTRICTS. */
  lit: Float32Array;
  litShare: number;
  /** 0 just after sunset, 1 deep night. */
  night: number;
  rain: number;
  hot: number;
  /** Null when no story is playing. */
  drop: DropRun | null;
  /** B-101's own state object, kept in step. */
  boiler: Boiler3dState;
}

const FULL_KGS = 36.8;

export function createPowerLive(): PowerLive {
  return {
    heat: 1, bar: 80, waterPct: 50, hz: 50, spin: 1, cityKW: 0, steamKgS: FULL_KGS, feedKgS: FULL_KGS, coolingKgS: 1900, evaporatedKgS: 27, exhaustC: 42,
    relief: 0, lit: new Float32Array(DISTRICTS.length).fill(1), litShare: 1, night: 0.78, rain: 0, hot: 0, drop: null,
    boiler: { ...baselineBoiler3dState() },
  };
}

function boilerFrom(l: PowerLive): void {
  const b = l.boiler;
  b.firingFrac = Math.min(1.1, l.heat);
  b.levelPct = l.waterPct;
  b.dryFrac = 0;
  b.steamFrac = Math.min(1.2, l.steamKgS / FULL_KGS);
  // The station draws its own tall jet of steam instead of B-101's small one.
  b.reliefFrac = 0;
  b.sootFrac = 0;
}

/** The steady station. Districts stay lit in full: this is a station with its load. */
export function liveFromStation(l: PowerLive, r: StationResult): void {
  l.heat = r.input.firePct / 100;
  l.bar = r.steamBar;
  l.waterPct = 50;
  l.hz = 50;
  l.spin = 1;
  l.cityKW = r.cityKW;
  l.steamKgS = r.steamKgS;
  l.feedKgS = r.steamKgS;
  l.evaporatedKgS = r.tower.evaporatedKgS;
  l.exhaustC = r.exhaustC;
  l.relief = 0;
  l.night = 0.78;
  l.rain = 0;
  l.hot = Math.max(0, Math.min(1, (r.input.airC - 30) / 10));
  // Less power lights fewer districts: the ones protection would keep.
  let left = r.cityKW / 38_000;
  l.litShare = 0;
  for (let i = DISTRICTS.length - 1; i >= 0; i--) {
    const on = left >= DISTRICTS[i].share * 0.6;
    l.lit[i] = on ? 1 : 0;
    if (on) l.litShare += DISTRICTS[i].share;
    left -= DISTRICTS[i].share;
  }
  boilerFrom(l);
}

const rise = (t: number, from: number, over: number) => Math.max(0, Math.min(1, (t - from) / over));

export function liveFromEvening(l: PowerLive, s: Evening, dt: number): void {
  l.heat = s.trip ? Math.max(0, l.heat - dt * 1.2) : s.heat;
  l.bar = s.bar;
  l.waterPct = waterPct(s);
  l.hz = s.hz;
  // After a trip the shaft coasts down.
  l.spin = s.trip ? Math.max(0, l.spin - dt * 0.16) : s.hz / 50;
  l.cityKW = s.takenKW;
  l.steamKgS = s.trip ? 0 : s.steamKgS;
  l.feedKgS = s.trip ? 0 : s.feedKgS;
  l.evaporatedKgS = (s.trip ? 0 : s.steamKgS) * 0.73;
  l.exhaustC = s.condC;
  l.relief = s.reliefOpen || s.trip === 'overpressure' ? 1 : 0;
  for (let i = 0; i < DISTRICTS.length; i++) l.lit[i] = s.districts[i].on && !s.trip ? 1 : 0;
  l.litShare = litShare(s);
  l.night = 0.12 + 0.88 * Math.min(1, s.t / (EVENING_S * 0.6));
  l.rain = 0;
  l.hot = 0;
  for (const e of s.plan.events) {
    if (e.kind === 'cloudburst') l.rain = rise(s.t, e.atS - 0.6, 2) * (1 - rise(s.t, e.atS + 15, 5));
    else if (e.kind === 'heat') l.hot = rise(s.t, e.atS, 5);
  }
  boilerFrom(l);
}
