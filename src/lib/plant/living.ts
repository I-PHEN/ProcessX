/**
 * The living plant: the tank farm keeps running between visits.
 *
 * The steady part of the plant (R-100 to T-101) has no memory, so only the tank farm needs to
 * move while nobody is looking. Its clock is a real one: plant time 0 is `clockEpochMs`, so a
 * plant second is a wall second while the page is closed (on the page the operator can still
 * run it at 10× or 60×, which moves the plant clock ahead of the wall).
 *
 * Nothing in a lined-out plant changes on its own, so the plant also lives through the upsets
 * a real tank farm sees every day. They come from a fixed schedule, seeded by the local date, so
 * a plant left on Friday evening and opened on Monday has seen exactly the same weekend on every
 * device:
 *
 *   - Storage switch, most nights between 01:00 and 05:00: the tank-farm operator swings the
 *     T-102 send-out from one storage tank to the next and the route is shut for 6 to 14 min.
 *     S-5 keeps coming in, so T-102 rises about 3 % a minute.
 *   - Fill header sag, most evenings between 17:30 and 21:30: other units are on peak draw and
 *     the battery-limit fill pressure drops, so LV-100 passes 35 to 65 % of its normal flow for
 *     25 to 70 min.
 *
 * On return, `catchUp` steps the tank farm from where it was saved to now with the same code that
 * runs it live, applying each upset at its minute, and returns what happened while away. Quiet
 * stretches are taken in one exact jump (see `trySteadyJump`), so a week away costs a few
 * milliseconds.
 */
import { z } from 'zod';
import { PlantInputSchema, type PlantInput } from './schema';
import {
  ALARM_KINDS,
  setDrivers,
  stepTankSim,
  TANK_IDS,
  TANK_SPECS,
  tankVolumeM3,
  trySteadyJump,
  type AlarmEvent,
  type TankDrivers,
  type TankId,
  type TankSimState,
} from './tanks';

// ---------------------------------------------------------------------------------------------
// The daily upset schedule
// ---------------------------------------------------------------------------------------------

export type UpsetId = 'storage_switch' | 'fill_sag';
export type UpsetPatch = Partial<Pick<TankDrivers, 'fillSupply' | 'sendOutOpen'>>;
export const UPSET_KEYS = ['fillSupply', 'sendOutOpen'] as const;
type UpsetKey = (typeof UPSET_KEYS)[number];

export interface LivingUpset {
  id: UpsetId;
  /** Wall-clock ms on the plant clock. */
  startMs: number;
  endMs: number;
  patch: UpsetPatch;
  tank: TankId;
  title: string;
  detail: string;
}

const MIN = 60_000;
const DAY = 86_400_000;

/** FNV-1a: a stable 32-bit hash of a short string. */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Small, fast, well-mixed PRNG (Mulberry32). Same seed, same numbers, on every engine. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Local calendar day of a wall-clock instant. `tzOffsetMin` is what `Date.getTimezoneOffset()`
 * returns: minutes to add to local time to get UTC (Accra and Reykjavik 0, New York 300).
 */
export function localDayKey(ms: number, tzOffsetMin: number): string {
  return new Date(ms - tzOffsetMin * MIN).toISOString().slice(0, 10);
}

/** Wall-clock ms of local midnight that starts the given day. */
export function localDayStartMs(dayKey: string, tzOffsetMin: number): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d) + tzOffsetMin * MIN;
}

/** The upsets of one local day. Every random number is drawn whether used or not, so each stays put. */
export function upsetsForDay(dayKey: string, tzOffsetMin: number): LivingUpset[] {
  const rnd = seededRandom(hash32(`processx-living|${dayKey}`));
  const day0 = localDayStartMs(dayKey, tzOffsetMin);
  const swHappens = rnd() < 0.75;
  const swStart = day0 + Math.round(60 + rnd() * 240) * MIN;
  const swLen = Math.round(6 + rnd() * 8) * MIN;
  const sagHappens = rnd() < 0.6;
  const sagStart = day0 + Math.round(17.5 * 60 + rnd() * 240) * MIN;
  const sagLen = Math.round(25 + rnd() * 45) * MIN;
  const sagSupply = Math.round((0.35 + rnd() * 0.3) * 100) / 100;
  const out: LivingUpset[] = [];
  if (swHappens) {
    out.push({
      id: 'storage_switch',
      startMs: swStart,
      endMs: swStart + swLen,
      patch: { sendOutOpen: false },
      tank: 't102',
      title: 'Storage switch',
      detail: `The T-102 send-out route was shut for ${Math.round(swLen / MIN)} min while storage was switched.`,
    });
  }
  if (sagHappens) {
    out.push({
      id: 'fill_sag',
      startMs: sagStart,
      endMs: sagStart + sagLen,
      patch: { fillSupply: sagSupply },
      tank: 't100',
      title: 'Fill header sag',
      detail: `Fill pressure dropped for ${Math.round(sagLen / MIN)} min, so LV-100 could pass only ${Math.round(sagSupply * 100)} % of its normal flow.`,
    });
  }
  return out;
}

/** Every upset that overlaps [fromMs, toMs), oldest first. */
export function upsetsBetween(fromMs: number, toMs: number, tzOffsetMin: number): LivingUpset[] {
  const out: LivingUpset[] = [];
  if (!(toMs > fromMs)) return out;
  // Start a day early: an upset that began yesterday evening can still be running.
  for (let day = localDayStartMs(localDayKey(fromMs - DAY, tzOffsetMin), tzOffsetMin); day < toMs; day += DAY) {
    for (const u of upsetsForDay(localDayKey(day + DAY / 2, tzOffsetMin), tzOffsetMin)) {
      if (u.endMs > fromMs && u.startMs < toMs) out.push(u);
    }
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}

// ---------------------------------------------------------------------------------------------
// The clock and how upsets act on the tank farm
// ---------------------------------------------------------------------------------------------

export interface LivingClock {
  /** Wall-clock ms at plant time 0. */
  clockEpochMs: number;
  tzOffsetMin: number;
  /**
   * The operator's own value of each driver an upset is overriding right now. When the upset
   * ends, the driver goes back to this; a change the operator makes meanwhile lands here.
   */
  held: Partial<Pick<TankDrivers, UpsetKey>>;
}

export function plantClockMs(s: TankSimState, clock: LivingClock): number {
  return clock.clockEpochMs + s.timeS * 1000;
}

/** Puts the upsets active at the current plant time on the tank farm, and lifts the ones that ended. */
export function syncUpsets(s: TankSimState, clock: LivingClock, active: readonly LivingUpset[]): void {
  const now = plantClockMs(s, clock);
  const patch: UpsetPatch = {};
  for (const u of active) if (u.startMs <= now && now < u.endMs) Object.assign(patch, u.patch);
  const next: Partial<TankDrivers> = {};
  for (const key of UPSET_KEYS) {
    if (key in patch) {
      if (!(key in clock.held)) (clock.held as Record<UpsetKey, unknown>)[key] = s.drivers[key];
      (next as Record<UpsetKey, unknown>)[key] = patch[key];
    } else if (key in clock.held) {
      (next as Record<UpsetKey, unknown>)[key] = clock.held[key];
      delete clock.held[key];
    }
  }
  if (Object.keys(next).length) setDrivers(s, next);
}

/** The next upset start or end strictly after `nowMs`, or Infinity. */
export function nextUpsetEdgeMs(nowMs: number, upsets: readonly LivingUpset[]): number {
  let best = Infinity;
  for (const u of upsets) {
    if (u.startMs > nowMs && u.startMs < best) best = u.startMs;
    if (u.endMs > nowMs && u.endMs < best) best = u.endMs;
  }
  return best;
}

/**
 * Advances the tank farm by dtS plant seconds on its clock, applying upsets on the minute they
 * start and end. `allowJump` false forces half-second steps all the way (used to check the jumps).
 */
export function advanceLiving(s: TankSimState, clock: LivingClock, dtS: number, allowJump = true): void {
  if (!(dtS > 0)) return;
  const now = plantClockMs(s, clock);
  advanceWith(s, clock, dtS, upsetsBetween(now, now + dtS * 1000, clock.tzOffsetMin), allowJump);
}

/** Plain step size between checks for a quiet plant: short enough to start a jump soon after the loops settle. */
const CHUNK_S = 60;

function advanceWith(
  s: TankSimState,
  clock: LivingClock,
  dtS: number,
  upsets: readonly LivingUpset[],
  allowJump: boolean,
): void {
  const endMs = plantClockMs(s, clock) + dtS * 1000;
  let guard = 0;
  while (guard++ < 1_000_000) {
    const now = plantClockMs(s, clock);
    if (now >= endMs - 1e-3) break;
    syncUpsets(s, clock, upsets);
    const edge = Math.min(endMs, nextUpsetEdgeMs(now, upsets));
    const spanS = (edge - now) / 1000;
    if (allowJump && spanS > CHUNK_S && trySteadyJump(s, spanS)) continue;
    stepTankSim(s, Math.min(spanS, CHUNK_S));
  }
  syncUpsets(s, clock, upsets);
}

// ---------------------------------------------------------------------------------------------
// Catching up after time away
// ---------------------------------------------------------------------------------------------

/** The longest absence that is simulated; beyond it the plant is shown as it was a week on. */
export const MAX_CATCH_UP_MS = 7 * DAY;
/** Shorter than this, a return is not worth a report. */
export const AWAY_REPORT_MIN_MS = 10 * MIN;

export interface AwayAlarm {
  tag: string;
  tank: TankId;
  kind: AlarmEvent['kind'];
  /** Plant clock ms when it was raised, and when it cleared (null if still standing). */
  raisedMs: number;
  clearedMs: number | null;
}

export interface AwayTankSummary {
  minLevelPct: number;
  maxLevelPct: number;
  spilledM3: number;
  /** Seconds the outlet pump ran dry. */
  starvedS: number;
}

export interface AwayReport {
  fromMs: number;
  toMs: number;
  /** How much of the absence was actually simulated (less than toMs - fromMs past a week). */
  simulatedMs: number;
  capped: boolean;
  upsets: LivingUpset[];
  alarms: AwayAlarm[];
  tanks: Record<TankId, AwayTankSummary>;
}

/**
 * Runs the plant from its clock to `nowMs` and reports what happened. If the plant clock is
 * already ahead (it was run at 10× on the page), there is nothing to catch up.
 */
export function catchUp(s: TankSimState, clock: LivingClock, nowMs: number, allowJump = true): AwayReport {
  const fromMs = plantClockMs(s, clock);
  const tanks = Object.fromEntries(
    TANK_IDS.map((id) => [
      id,
      { minLevelPct: s.tanks[id].levelPct, maxLevelPct: s.tanks[id].levelPct, spilledM3: 0, starvedS: 0 },
    ]),
  ) as Record<TankId, AwayTankSummary>;
  const report: AwayReport = {
    fromMs,
    toMs: Math.max(fromMs, nowMs),
    simulatedMs: 0,
    capped: false,
    upsets: [],
    alarms: [],
    tanks,
  };
  if (!(nowMs > fromMs)) return report;

  // Past a week, the plant runs the last week only: the clock skips the days before it.
  let startMs = fromMs;
  if (nowMs - fromMs > MAX_CATCH_UP_MS) {
    startMs = nowMs - MAX_CATCH_UP_MS;
    clock.clockEpochMs += startMs - fromMs;
    report.capped = true;
  }
  report.simulatedMs = nowMs - startMs;
  report.upsets = upsetsBetween(startMs, nowMs, clock.tzOffsetMin);

  const spilled0 = Object.fromEntries(TANK_IDS.map((id) => [id, s.tanks[id].spilledM3])) as Record<TankId, number>;
  const open = new Map<string, AwayAlarm>();
  let seenTimeS = s.timeS;
  const eventMs = (e: AlarmEvent) => clock.clockEpochMs + e.timeS * 1000;

  const starved0 = Object.fromEntries(TANK_IDS.map((id) => [id, s.tanks[id].starvedTotalS])) as Record<TankId, number>;
  const endMs = nowMs;
  const SLICE_S = 30;
  let guard = 0;
  while (guard++ < 1_000_000) {
    const now = plantClockMs(s, clock);
    if (now >= endMs - 1e-3) break;
    syncUpsets(s, clock, report.upsets);
    const edge = Math.min(endMs, nextUpsetEdgeMs(now, report.upsets));
    const spanS = (edge - now) / 1000;
    // A quiet stretch goes in one exact jump to the next upset edge; anything moving is stepped
    // 30 s at a time, and the log and the level extremes are read after each slice.
    if (!(allowJump && spanS > CHUNK_S && trySteadyJump(s, spanS))) {
      advanceWith(s, clock, Math.min(SLICE_S, spanS), report.upsets, false);
    }
    // New log entries since the last look, oldest first (the log keeps 40, far more than a slice raises).
    const fresh = s.events.filter((e) => e.timeS > seenTimeS).reverse();
    seenTimeS = s.timeS;
    for (const e of fresh) {
      if (e.what === 'raised') {
        const a: AwayAlarm = { tag: e.tag, tank: e.tank, kind: e.kind, raisedMs: eventMs(e), clearedMs: null };
        report.alarms.push(a);
        open.set(e.tag, a);
      } else if (e.what === 'cleared') {
        const a = open.get(e.tag);
        if (a) {
          a.clearedMs = eventMs(e);
          open.delete(e.tag);
        }
      }
    }
    for (const id of TANK_IDS) {
      const sum = tanks[id];
      sum.minLevelPct = Math.min(sum.minLevelPct, s.tanks[id].levelPct);
      sum.maxLevelPct = Math.max(sum.maxLevelPct, s.tanks[id].levelPct);
    }
  }
  syncUpsets(s, clock, report.upsets);
  for (const id of TANK_IDS) tanks[id].starvedS = s.tanks[id].starvedTotalS - starved0[id];
  for (const id of TANK_IDS) tanks[id].spilledM3 = s.tanks[id].spilledM3 - spilled0[id];
  return report;
}

/** Plain-language headline of a report, e.g. "2 alarms while you were away". */
export function awayHeadline(r: AwayReport): string {
  const n = r.alarms.length;
  const spill = TANK_IDS.some((id) => r.tanks[id].spilledM3 > 0.001);
  if (spill) return 'A tank overflowed while you were away';
  if (n === 0) return r.upsets.length ? 'Your plant rode out every upset' : 'Nothing went wrong while you were away';
  return `${n} alarm${n === 1 ? '' : 's'} while you were away`;
}

// ---------------------------------------------------------------------------------------------
// What is saved
// ---------------------------------------------------------------------------------------------

const finite = (lo: number, hi: number) => z.number().finite().min(lo).max(hi);
const AlarmStateSchema = z.object({ active: z.boolean(), acked: z.boolean() });
const TankStateSchema = z.object({
  levelPct: finite(0, 100),
  outPct: finite(0, 100),
  valvePct: finite(0, 100),
  integral: finite(-1e6, 1e6),
  inM3h: finite(0, 1e4),
  outM3h: finite(0, 1e4),
  tempC: finite(-50, 400),
  starved: z.boolean(),
  overflowing: z.boolean(),
  spilledM3: finite(0, 1e9),
  inTotalM3: finite(0, 1e12).default(0),
  outTotalM3: finite(0, 1e12).default(0),
  starvedTotalS: finite(0, 1e12).default(0),
  alarms: z.object(Object.fromEntries(ALARM_KINDS.map((k) => [k, AlarmStateSchema])) as Record<
    (typeof ALARM_KINDS)[number],
    typeof AlarmStateSchema
  >),
});
const LoopSchema = z.object({
  mode: z.enum(['auto', 'manual']),
  setPointPct: finite(5, 95),
  manualOutPct: finite(0, 100),
  tuning: z.enum(['tight', 'standard', 'averaging']),
});
const DriversSchema = z.object({
  t100OutM3h: finite(0, 1e4),
  t102InM3h: finite(0, 1e4),
  fillSupply: finite(0, 1),
  sendOutOpen: z.boolean(),
  t100InTempC: finite(-50, 400),
  t102InTempC: finite(-50, 400),
});
const EventSchema = z.object({
  timeS: finite(0, 1e10),
  tank: z.enum(['t100', 't102']),
  tag: z.string().max(16),
  kind: z.enum(['LAHH', 'LAH', 'LAL', 'LALL', 'TAH']),
  what: z.enum(['raised', 'cleared', 'acked']),
});
export const TankSimStateSchema = z.object({
  timeS: finite(0, 1e10),
  tanks: z.object({ t100: TankStateSchema, t102: TankStateSchema }),
  loops: z.object({ t100: LoopSchema, t102: LoopSchema }),
  drivers: DriversSchema,
  events: z.array(EventSchema).max(40),
});

export const LIVING_SAVE_VERSION = 1;

export const LivingPlantSaveSchema = z.object({
  v: z.literal(LIVING_SAVE_VERSION),
  /** Wall-clock ms when this copy was written: newest wins across devices. */
  savedAtMs: z.number().int().min(0).max(8_640_000_000_000),
  clockEpochMs: z.number().finite().min(0).max(8_640_000_000_000),
  tzOffsetMin: z.number().int().min(-840).max(840),
  held: z.object({ fillSupply: finite(0, 1).optional(), sendOutOpen: z.boolean().optional() }).default({}),
  input: PlantInputSchema,
  cooler: z.object({ setPointC: finite(20, 80), cwAvailable: z.boolean() }),
  sim: TankSimStateSchema,
});

export type LivingPlantSave = z.infer<typeof LivingPlantSaveSchema>;

export function parseLivingSave(raw: unknown): LivingPlantSave | null {
  const r = LivingPlantSaveSchema.safeParse(raw);
  return r.success ? (r.data as LivingPlantSave) : null;
}

export function buildLivingSave(args: {
  nowMs: number;
  clock: LivingClock;
  input: PlantInput;
  cooler: { setPointC: number; cwAvailable: boolean };
  sim: TankSimState;
}): LivingPlantSave {
  return {
    v: LIVING_SAVE_VERSION,
    savedAtMs: Math.round(args.nowMs),
    clockEpochMs: args.clock.clockEpochMs,
    tzOffsetMin: args.clock.tzOffsetMin,
    held: { ...args.clock.held },
    input: structuredClone(args.input),
    cooler: { setPointC: args.cooler.setPointC, cwAvailable: args.cooler.cwAvailable },
    sim: structuredClone({ ...args.sim, events: args.sim.events.slice(0, 40) }),
  };
}

/** Total liquid held in a tank now (m³). */
export function heldM3(s: TankSimState, id: TankId): number {
  return (s.tanks[id].levelPct / 100) * tankVolumeM3(TANK_SPECS[id]);
}

/** Wall-clock time of day on the plant clock, e.g. "03:10". */
export function clockLabel(ms: number, tzOffsetMin: number): string {
  return new Date(ms - tzOffsetMin * MIN).toISOString().slice(11, 16);
}

/** Day and time on the plant clock, e.g. "Sat 03:10". */
export function clockDayLabel(ms: number, tzOffsetMin: number): string {
  const d = new Date(ms - tzOffsetMin * MIN);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
  return `${day} ${d.toISOString().slice(11, 16)}`;
}
