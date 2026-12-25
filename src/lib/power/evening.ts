/**
 * One evening at the power station, stepped through time. The player sets the fire; everything else follows.
 *
 * - The drum stores heat. More fire than steam lifts its pressure, more steam than fire drops it.
 * - The governor opens and shuts the turbine valve to hold 50 Hz. Steam flow through it follows pressure.
 * - The swing equation gives the frequency: what the turbine makes, less what the city takes, speeds the shaft up or
 *   slows it down (Kundur, Power System Stability and Control, ch. 3 and 11).
 * - Protection sheds districts from 49.0 Hz down, as European grids do (ENTSO-E emergency code, 49.0 to 48.0 Hz).
 *
 * The one cheat: four hours of evening fit in 100 seconds, so everything slow in the boiler (stored heat,
 * stored water, the fire's delay) runs BOILER_HURRY times faster than in a real drum boiler. The shaft
 * runs at real speed. Deterministic: the same seed and the same moves give the same evening. Pure TypeScript.
 */
import { boilingAt } from '@/lib/fluids/water';
import { condensingC, expansion, STATION, solveStation } from './station';

// ---------------------------------------------------------------- the city

export interface District {
  id: string;
  name: string;
  /** Of the city's demand. */
  share: number;
}
/** In the order protection drops them: the hospital goes last. An invented city. */
export const DISTRICTS: readonly District[] = [
  { id: 'stadium', name: 'Stadium', share: 0.14 },
  { id: 'harbour', name: 'Harbour', share: 0.17 },
  { id: 'market', name: 'Market', share: 0.18 },
  { id: 'hillside', name: 'Hillside', share: 0.19 },
  { id: 'oldtown', name: 'Old Town', share: 0.2 },
  { id: 'hospital', name: 'Hospital', share: 0.12 },
];

// ---------------------------------------------------------------- constants

/** Seconds of play, and the city's clock over that time. */
export const EVENING_S = 100;
export const START_MIN = 18 * 60;
export const EVENING_MIN = 240;
export const DT = 0.02;
export const BOILER_HURRY = 10;

/** A real drum boiler of this size: about 32 t of water and 60 t of hot steel. */
export const LOOP_WATER_KG = 32_000;
const WATER_KG = LOOP_WATER_KG / BOILER_HURRY;
const STEEL_KJ_PER_K = (60_000 * 0.5) / BOILER_HURRY;
/** Water between the normal level and an empty gauge glass. */
const GLASS_KG = 7_000 / BOILER_HURRY;
/** Fan, burner and tube metal: about 40 s from the gas valve to the steam. */
const FIRE_LAG_S = 40 / BOILER_HURRY;

export const FIRE_MAX = 1.15;
const FULL_HEAT = STATION.fullHeatKW;
const DESIGN_FLOW = 36.8;
/** Steam flow with the turbine valve wide open, kg/s per bar (choked flow follows pressure). */
const VALVE_K = DESIGN_FLOW / 0.9 / STATION.steamBar;
/** The relief valve passes this share of full steam: a power-operated valve, which buys time and no more. */
const RELIEF_SHARE = 0.15;
/** Turbine and generator together, seconds of stored energy at full output (Kundur table 3.2: 2.5 to 6). */
const INERTIA_H = 5;
const RATED_KW = 45_000;
/** Motors slow down with the grid: 1 % less frequency takes 1.5 % less power. */
const LOAD_DAMPING = 1.5;

export const LIMITS = {
  /** Where the needle belongs. */
  goodBar: [72, 85] as const,
  reliefOpenBar: 87,
  reliefShutBar: 84,
  overpressureBar: 96,
  underpressureBar: 42,
  goodHz: [49.5, 50.5] as const,
  shedHz: [49.0, 48.8, 48.6, 48.4, 48.2, 48.0] as const,
  shedDelayS: 0.3,
  underspeedHz: 47,
  overspeedHz: 55,
  lowWaterPct: 12,
} as const;

/** Lights coming back all at once take more than they did: fridges and fans restart together. */
const COLD_PICKUP = 0.25;
const COLD_PICKUP_S = 6;

// ---------------------------------------------------------------- the evening's story

export type EventKind = 'kettles' | 'cloudburst' | 'heat' | 'pump' | 'bedtime';
export interface EveningEvent {
  kind: EventKind;
  atS: number;
}
/** The player is told this long before it happens. */
export const WARNING_S = 5;

export const EVENT_TEXT: Record<EventKind, { soon: string; now: string }> = {
  kettles: { soon: 'Half-time soon. Every kettle in the city goes on.', now: 'Half-time! The kettles are on.' },
  cloudburst: { soon: 'Dark clouds coming. Everyone will switch the lights on.', now: 'Cloudburst! Lights and TVs go on everywhere.' },
  heat: { soon: 'Hot air rolling in. Fans go on, and the cooling tower struggles.', now: 'Hot spell. More fans, and less power from the same steam.' },
  pump: { soon: 'The feed pump sounds rough.', now: 'The feed pump stopped! The boiler is running out of water.' },
  bedtime: { soon: 'People are going to bed soon.', now: 'Lights out, good night. Bring the fire down.' },
};

/** Small, fast, seeded: mulberry32. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface EveningPlan {
  seed: number;
  events: readonly EveningEvent[];
  baseAirC: number;
  /** Slow wander of the demand, so no two evenings are alike. */
  wobble: readonly [number, number, number, number];
  peak: number;
}

export function planEvening(seed: number): EveningPlan {
  const r = rng(seed * 7919 + 13);
  const kinds: EventKind[] = r() < 0.5 ? ['kettles', 'cloudburst', 'pump'] : r() < 0.5 ? ['kettles', 'heat', 'pump'] : ['cloudburst', 'heat', 'pump'];
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  const slots = [19 + 5 * r(), 39 + 6 * r(), 60 + 6 * r()];
  return {
    seed,
    events: [...kinds.map((kind, i) => ({ kind, atS: slots[i] })), { kind: 'bedtime' as const, atS: 82 }],
    baseAirC: 24 + 4 * r(),
    wobble: [r() * 6.28, r() * 6.28, 0.09 + 0.05 * r(), 0.21 + 0.08 * r()],
    peak: 32.5 + 1.8 * r(),
  };
}

const smooth = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};
/** 0 before, 1 while it lasts, 0 after. */
const pulse = (t: number, at: number, rise: number, hold: number, fall: number) => smooth((t - at) / rise) * (1 - smooth((t - at - rise - hold) / fall));

/** Through the evening: home from work, dinner and TV, then bed (MW, before events). */
function baseDemandMW(p: EveningPlan, t: number): number {
  const climb = smooth((t + 6) / 52);
  const late = smooth((t - 80) / 17);
  const wander = 0.45 * Math.sin(t * p.wobble[2] + p.wobble[0]) + 0.3 * Math.sin(t * p.wobble[3] + p.wobble[1]);
  return 19 + (p.peak - 19) * climb - 13.5 * late + wander * smooth(t / 8);
}

/** What the whole city would take at 50 Hz with every district connected, kW. */
export function cityDemandKW(p: EveningPlan, t: number): number {
  let mw = baseDemandMW(p, t);
  for (const e of p.events) {
    if (e.kind === 'kettles') mw += 5.2 * pulse(t, e.atS, 1.8, 6, 3);
    else if (e.kind === 'cloudburst') mw += 4.4 * pulse(t, e.atS, 2.5, 12, 5);
    else if (e.kind === 'heat') mw += 2.8 * smooth((t - e.atS) / 5);
  }
  return mw * 1000;
}

/** Air outside: cools through the evening, jumps in a hot spell, drops in the rain. */
export function eveningAirC(p: EveningPlan, t: number): number {
  let c = p.baseAirC - 3 * (t / EVENING_S);
  for (const e of p.events) {
    if (e.kind === 'heat') c += 11 * smooth((t - e.atS) / 5);
    else if (e.kind === 'cloudburst') c -= 4 * smooth((t - e.atS) / 4);
  }
  return c;
}

export const clockMinutes = (t: number): number => START_MIN + (EVENING_MIN * t) / EVENING_S;
export function clockText(t: number): string {
  const m = Math.floor(clockMinutes(t) + 1e-6);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- steam, looked up

/**
 * The turbine's work and the condenser need IF97 and the tower solver. Both are smooth, so they are worked out once on
 * a grid and read between its points: about 0.02 % off, and thousands of times faster.
 */
interface Tables {
  work: Float64Array;
  hIn: Float64Array;
  cond: Float64Array;
}
const P0 = 36, P1 = 100, NP = 17;
const C0 = 10, C1 = 62, NC = 27;
const Q0 = 0, Q1 = 110_000, NQ = 23;
const A0 = 5, A1 = 45, NA = 21;
let _tables: Tables | null = null;
function tables(): Tables {
  if (_tables) return _tables;
  const work = new Float64Array(NP * NC);
  const hIn = new Float64Array(NP);
  for (let i = 0; i < NP; i++) {
    const p = P0 + ((P1 - P0) * i) / (NP - 1);
    for (let j = 0; j < NC; j++) {
      const x = expansion(p, C0 + ((C1 - C0) * j) / (NC - 1));
      work[i * NC + j] = x.workKJkg;
      hIn[i] = x.hInKJkg;
    }
  }
  const cond = new Float64Array(NQ * NA);
  for (let i = 0; i < NQ; i++) for (let j = 0; j < NA; j++) cond[i * NA + j] = condensingC(Q0 + ((Q1 - Q0) * i) / (NQ - 1), A0 + ((A1 - A0) * j) / (NA - 1)).tempC;
  return (_tables = { work, hIn, cond });
}
function between(t: Float64Array, nj: number, u: number, v: number, ni: number): number {
  const a = Math.max(0, Math.min(ni - 1.000001, u));
  const b = Math.max(0, Math.min(nj - 1.000001, v));
  const i = Math.floor(a), j = Math.floor(b);
  const f = a - i, g = b - j;
  const k = i * nj + j;
  return (1 - f) * ((1 - g) * t[k] + g * t[k + 1]) + f * ((1 - g) * t[k + nj] + g * t[k + nj + 1]);
}
export const tableWork = (bar: number, condC: number): number => between(tables().work, NC, ((bar - P0) / (P1 - P0)) * (NP - 1), ((condC - C0) / (C1 - C0)) * (NC - 1), NP);
export const tableCondC = (rejectedKW: number, airC: number): number => between(tables().cond, NA, ((rejectedKW - Q0) / (Q1 - Q0)) * (NQ - 1), ((airC - A0) / (A1 - A0)) * (NA - 1), NQ);
function tableHIn(bar: number): number {
  const u = Math.max(0, Math.min(NP - 1.000001, ((bar - P0) / (P1 - P0)) * (NP - 1)));
  const i = Math.floor(u);
  return tables().hIn[i] + (u - i) * (tables().hIn[i + 1] - tables().hIn[i]);
}

/** Boiling water and the steam above it, in the drum. Straight lines between 5-bar points. */
const SAT_STEP = 4;
let _sat: Array<{ hf: number; hg: number; tC: number }> | null = null;
function drumSteam(bar: number, out: { hf: number; hg: number; store: number }): void {
  _sat ??= Array.from({ length: 30 }, (_, i) => {
    const p = 8 + i * SAT_STEP;
    const f = boilingAt(p, 0);
    return { hf: f.hKJkg, hg: boilingAt(p, 1).hKJkg, tC: f.tempC };
  });
  const u = Math.max(0, Math.min(_sat.length - 1.000001, (bar - 8) / SAT_STEP));
  const i = Math.floor(u);
  const a = _sat[i], b = _sat[i + 1], f = u - i;
  out.hf = a.hf + f * (b.hf - a.hf);
  out.hg = a.hg + f * (b.hg - a.hg);
  // Heat that lifts the drum by one bar: hotter water and hotter steel.
  out.store = (WATER_KG * (b.hf - a.hf) + STEEL_KJ_PER_K * (b.tC - a.tC)) / SAT_STEP;
}

// ---------------------------------------------------------------- state

export type TripReason = 'overpressure' | 'low-water' | 'underspeed' | 'overspeed' | 'no-steam';

export interface DistrictState {
  on: boolean;
  /** Seconds since it came back; large when it has long been on. */
  onForS: number;
  offForS: number;
  /** Switched off by the player, not by protection. */
  byHand: boolean;
}

export interface Loss {
  atS: number;
  district: number;
  byHand: boolean;
  firePct: number;
  bar: number;
  demandKW: number;
  /** What the turbine could make at that moment with its valve wide open. */
  canMakeKW: number;
}

export interface Evening {
  plan: EveningPlan;
  t: number;
  done: boolean;
  trip: TripReason | null;
  /** The player's fire, 0 to FIRE_MAX, and the heat that has arrived from it. */
  fire: number;
  heat: number;
  bar: number;
  waterKg: number;
  valve: number;
  governor: number;
  hz: number;
  airC: number;
  condC: number;
  steamKgS: number;
  feedKgS: number;
  reliefOpen: boolean;
  reliefKgS: number;
  /** Electricity made, asked for by the connected districts, and asked for by the whole city. */
  madeKW: number;
  takenKW: number;
  cityKW: number;
  ownUseKW: number;
  pumpOut: boolean;
  sparePump: boolean;
  spareInS: number;
  districts: DistrictState[];
  lowForS: number;
  tripForS: number;
  losses: Loss[];
  /** Every switch, on or off, in order. */
  changes: Array<{ atS: number; district: number; on: boolean }>;
  // Score
  litMin: number;
  /** Clock minutes with every district lit. */
  allLitMin: number;
  steamBlownKg: number;
  lowestHz: number;
  energyKWh: number;
  heatKWh: number;
  /** Running heat balance of drum and turbine, for the validator (kJ). */
  audit: { inKJ: number; outKJ: number; storedKJ: number };
}

/** The first and last moments use the same settled station: pressure on target and the fire matching the city. */
export function startEvening(seed: number): Evening {
  const plan = planEvening(seed);
  const airC = eveningAirC(plan, 0);
  const demand = cityDemandKW(plan, 0);
  // Fire that exactly feeds the opening demand.
  const own = ownUse();
  let kgS = (demand + own) / 1040;
  let condC = 40;
  for (let i = 0; i < 20; i++) {
    const w = tableWork(STATION.steamBar, condC);
    kgS = (demand + own) / ((w * STATION.generatorPct) / 100);
    condC = tableCondC(kgS * (tableHIn(STATION.steamBar) - w - 4.18 * condC), airC);
  }
  const heat = (kgS * (tableHIn(STATION.steamBar) - feedH(condC))) / FULL_HEAT;
  const valve = kgS / (VALVE_K * STATION.steamBar);
  return {
    plan, t: 0, done: false, trip: null,
    fire: heat, heat,
    bar: STATION.steamBar, waterKg: WATER_KG, valve, governor: valve, hz: STATION.hz,
    airC, condC, steamKgS: kgS, feedKgS: kgS, reliefOpen: false, reliefKgS: 0,
    madeKW: demand, takenKW: demand, cityKW: demand, ownUseKW: own,
    pumpOut: false, sparePump: false, spareInS: 0,
    districts: DISTRICTS.map(() => ({ on: true, onForS: 999, offForS: 0, byHand: false })),
    lowForS: 0, tripForS: 0, losses: [], changes: [],
    litMin: 0, allLitMin: 0, steamBlownKg: 0, lowestHz: 50, energyKWh: 0, heatKWh: 0,
    audit: { inKJ: 0, outKJ: 0, storedKJ: 0 },
  };
}

/** The station's own pumps, taken from the steady design. */
let _own: number | null = null;
const ownUse = () => (_own ??= solveStation({ firePct: 100, airC: 27 }).ownUseKW);
/** Feedwater: condensate, warmed a little by the pump. */
const feedH = (condC: number) => 4.18 * condC + 10.5;

export const waterPct = (s: Evening): number => Math.max(0, Math.min(100, 50 + (50 * (s.waterKg - WATER_KG)) / GLASS_KG));
/** The most the turbine can make at this pressure with its valve wide open, kW to the city. */
export const canMakeKW = (s: Evening): number => (VALVE_K * s.bar * tableWork(s.bar, s.condC) * STATION.generatorPct) / 100 - s.ownUseKW;
export const isLit = (s: Evening, i: number): boolean => s.districts[i].on && !s.trip;
export const litShare = (s: Evening): number => (s.trip ? 0 : s.districts.reduce((a, d, i) => a + (d.on ? DISTRICTS[i].share : 0), 0));

// ---------------------------------------------------------------- moves

export function setFire(s: Evening, fire: number): void {
  if (!s.done) s.fire = Math.max(0, Math.min(FIRE_MAX, fire));
}
export function startSparePump(s: Evening): void {
  if (!s.done && s.pumpOut && !s.sparePump) {
    s.sparePump = true;
    s.spareInS = 1.2;
  }
}
/**
 * Switch a district off to save the rest, or bring it back. Like a real control room, a district may come back only once
 * the grid is steady and the turbine has room for it, and not in the first three seconds.
 */
export const canReconnect = (s: Evening, i: number): boolean =>
  !s.done && !s.districts[i].on && s.districts[i].offForS > 3 && s.hz > 49.4 && canMakeKW(s) > s.takenKW + 1.2 * DISTRICTS[i].share * s.cityKW;
export function toggleDistrict(s: Evening, i: number): boolean {
  if (s.done) return false;
  const d = s.districts[i];
  if (d.on) {
    drop(s, i, true);
    return true;
  }
  if (!canReconnect(s, i)) return false;
  d.on = true;
  d.onForS = 0;
  d.byHand = false;
  s.changes.push({ atS: s.t, district: i, on: true });
  return true;
}
function drop(s: Evening, i: number, byHand: boolean): void {
  const d = s.districts[i];
  d.on = false;
  d.offForS = 0;
  d.byHand = byHand;
  s.changes.push({ atS: s.t, district: i, on: false });
  s.losses.push({ atS: s.t, district: i, byHand, firePct: s.fire * 100, bar: s.bar, demandKW: s.takenKW, canMakeKW: canMakeKW(s) });
}

// ---------------------------------------------------------------- one step

const _drum = { hf: 0, hg: 0, store: 0 };
const { max, min } = Math;

export function stepEvening(s: Evening, dt = DT): void {
  if (s.done) return;
  s.t += dt;
  const { plan } = s;

  // The city
  s.airC = eveningAirC(plan, s.t);
  s.cityKW = cityDemandKW(plan, s.t);
  let share = 0;
  for (let i = 0; i < DISTRICTS.length; i++) {
    const d = s.districts[i];
    if (d.on) {
      share += DISTRICTS[i].share * (1 + COLD_PICKUP * max(0, 1 - d.onForS / COLD_PICKUP_S));
      d.onForS += dt;
    } else d.offForS += dt;
  }
  s.takenKW = s.cityKW * share * (1 + (LOAD_DAMPING * (s.hz - STATION.hz)) / STATION.hz);

  // Fire and drum
  s.heat += (s.fire - s.heat) * (1 - Math.exp(-dt / FIRE_LAG_S));
  const heatKW = s.heat * FULL_HEAT;
  drumSteam(s.bar, _drum);
  const hSteam = tableHIn(s.bar);
  s.steamKgS = VALVE_K * s.valve * s.bar;

  if (s.bar > LIMITS.reliefOpenBar) s.reliefOpen = true;
  else if (s.bar < LIMITS.reliefShutBar) s.reliefOpen = false;
  s.reliefKgS = s.reliefOpen ? RELIEF_SHARE * DESIGN_FLOW : 0;

  // Water: the feed controller holds the level unless the pump is out
  const pumpAt = plan.events.find((e) => e.kind === 'pump');
  if (pumpAt && !s.pumpOut && !s.sparePump && s.t >= pumpAt.atS) s.pumpOut = true;
  if (s.sparePump && s.pumpOut) {
    s.spareInS -= dt;
    if (s.spareInS <= 0) s.pumpOut = false;
  }
  const wanted = s.pumpOut ? 0 : max(0, min(1.6 * DESIGN_FLOW, s.steamKgS + s.reliefKgS + 0.09 * (WATER_KG - s.waterKg)));
  s.feedKgS += (wanted - s.feedKgS) * (1 - Math.exp(-dt / 0.35));

  const inKW = heatKW + s.feedKgS * feedH(s.condC);
  const outKW = s.steamKgS * hSteam + s.reliefKgS * _drum.hg;
  const dWater = s.feedKgS - s.steamKgS - s.reliefKgS;
  const dBar = (inKW - outKW - _drum.hf * dWater) / _drum.store;
  s.bar += dBar * dt;
  s.waterKg += dWater * dt;
  s.audit.inKJ += inKW * dt;
  s.audit.outKJ += outKW * dt;
  s.audit.storedKJ += (dBar * _drum.store + dWater * _drum.hf) * dt;

  // Turbine and condenser
  const work = tableWork(s.bar, s.condC);
  const steamKW = (s.steamKgS * work * STATION.generatorPct) / 100;
  s.madeKW = steamKW - s.ownUseKW;
  const settle = tableCondC(s.steamKgS * (hSteam - work - 4.18 * s.condC), s.airC);
  s.condC += (settle - s.condC) * (1 - Math.exp(-dt / 2.5));

  // Shaft: 2H/f0 · df/dt = (made − taken) / rated
  s.hz += ((s.madeKW - s.takenKW) / RATED_KW) * (STATION.hz / (2 * INERTIA_H)) * dt;
  s.lowestHz = min(s.lowestHz, s.hz);

  // Governor: 4 % droop with a slow reset back to 50 Hz, valve stroke 0.4 s
  const slow = (STATION.hz - s.hz) / STATION.hz;
  const want = s.governor + slow / 0.04;
  if ((want < 1 || slow < 0) && (want > 0 || slow > 0)) s.governor = max(0, min(1, s.governor + (slow / 0.04 / 2.2) * dt));
  const move = max(0, min(1, want)) - s.valve;
  s.valve += max(-2.5 * dt, min(2.5 * dt, move * (1 - Math.exp(-dt / 0.15))));

  // Protection
  const down = s.districts.reduce((n, d) => n + (d.on ? 0 : 1), 0);
  if (down < DISTRICTS.length && s.hz < LIMITS.shedHz[min(down, LIMITS.shedHz.length - 1)]) {
    s.lowForS += dt;
    if (s.lowForS >= LIMITS.shedDelayS) {
      s.lowForS = 0;
      drop(s, s.districts.findIndex((d) => d.on), false);
    }
  } else s.lowForS = 0;
  const bad: TripReason | null =
    s.bar > LIMITS.overpressureBar ? 'overpressure'
    : s.bar < LIMITS.underpressureBar ? 'no-steam'
    : waterPct(s) < LIMITS.lowWaterPct ? 'low-water'
    : s.hz > LIMITS.overspeedHz ? 'overspeed'
    : s.hz < LIMITS.underspeedHz ? 'underspeed'
    : null;
  s.tripForS = bad ? s.tripForS + dt : 0;

  // Score
  const minutes = (EVENING_MIN * dt) / EVENING_S;
  const lit = s.districts.reduce((a, d, i) => a + (d.on ? DISTRICTS[i].share : 0), 0);
  s.litMin += lit * minutes;
  if (lit > 0.999) s.allLitMin += minutes;
  s.steamBlownKg += s.reliefKgS * dt;
  s.energyKWh += (s.takenKW * dt) / 3600;
  s.heatKWh += (heatKW * dt) / 3600;

  if (bad && s.tripForS >= 0.15) {
    s.trip = bad;
    s.done = true;
    s.madeKW = 0;
    s.takenKW = 0;
  } else if (s.t >= EVENING_S - 1e-9) s.done = true;
}

/** Steps to the wall clock in fixed slices, so the frame rate never changes the physics. */
export function advanceEvening(s: Evening, seconds: number, carry: { s: number }): void {
  carry.s += seconds;
  while (carry.s >= DT && !s.done) {
    stepEvening(s);
    carry.s -= DT;
  }
  if (s.done) carry.s = 0;
}

// ---------------------------------------------------------------- a careful operator

/**
 * Plays the way a good player would: heat for the demand a few seconds ahead, trimmed by the pressure. Used by the
 * validator to prove every evening can be won, and by the page for its demonstration.
 */
export function carefulOperator(s: Evening): void {
  if (s.pumpOut && !s.sparePump) startSparePump(s);
  const ahead = cityDemandKW(s.plan, min(EVENING_S, s.t + 3.4));
  const work = (tableWork(s.bar, s.condC) * STATION.generatorPct) / 100;
  const kgS = (ahead * litShare(s) + s.ownUseKW) / work;
  const heat = kgS * (tableHIn(s.bar) - feedH(s.condC));
  setFire(s, heat / FULL_HEAT + 0.035 * (80 - s.bar));
}
