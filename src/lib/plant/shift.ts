/**
 * Shift of the day: a short upset on the tank farm, the same for everyone on the same UTC day.
 *
 * A shift is 50 minutes of plant time, played at 10× (five real minutes). It starts from the same
 * lined-out tank farm for everyone, a handover note says what the last shift left, and a fixed
 * timeline of events plays out. The operator answers with the controls they already know (loop
 * mode, set point, tuning, acknowledge, E-104 cooling water) and is scored on how well the plant
 * was held.
 *
 * Everything here is pure and steps in fixed half-second ticks, so a shift is a function of
 * (scenario, operator actions) alone. The browser records each action with its tick; the server
 * replays the same actions through this code and computes the score itself, so a score can be
 * compared but not typed in.
 */
import { z } from 'zod';
import { DEFAULT_COOLER_INPUTS, solveProductCooler, type CoolerInputs } from './productCooler';
import {
  ackAlarms,
  ALARM_LIMITS,
  ALARM_KINDS,
  createTankSim,
  DEFAULT_DRIVERS,
  setDrivers,
  setLoop,
  stepTankSim,
  TANK_IDS,
  type LevelLoopSettings,
  type TankDrivers,
  type TankId,
  type TankSimState,
} from './tanks';
import { seededRandom } from './living';

/** One tick (s). Actions land on tick boundaries; the server replays tick for tick. */
export const SHIFT_TICK_S = 0.5;
export const SHIFT_LENGTH_S = 50 * 60;
export const SHIFT_TICKS = SHIFT_LENGTH_S / SHIFT_TICK_S;
export const SHIFT_SPEED = 10;
export const MAX_SHIFT_ACTIONS = 400;

type CoolerPatch = Partial<Pick<CoolerInputs, 'setPointC' | 'cwAvailable'>>;

export interface ShiftEvent {
  /** Plant seconds from the start of the shift. */
  atS: number;
  drivers?: Partial<TankDrivers>;
  cooler?: CoolerPatch;
  /** What the operator sees in the log when it happens. */
  note: string;
}

export interface ShiftScenario {
  id: string;
  title: string;
  /** The handover note from the last shift, shown before the start. */
  handover: string;
  /** What a good operator does, shown after the shift. */
  lesson: string;
  /** How the plant is left at handover (applied to the lined-out farm before the clock starts). */
  setup: {
    /** Starting levels (%), each held by its loop at that set point. */
    levels?: Partial<Record<TankId, number>>;
    loops?: Partial<Record<TankId, Partial<LevelLoopSettings>>>;
    cooler?: CoolerPatch;
  };
  events: ShiftEvent[];
}

export const SHIFT_SCENARIOS: readonly ShiftScenario[] = [
  {
    id: 'lic100_manual',
    title: 'Left in manual',
    handover:
      'Instrument tech stroke-tested LV-100 overnight and left LIC-100 in manual at 30 %. Nothing else to report.',
    lesson:
      'At 30 % LV-100 passes about 9.6 m³/h while P-100 draws 14.4, so T-100 falls about 1.5 % a minute and P-100 loses suction inside 40 minutes. Putting LIC-100 back in auto in the first minute is the whole job.',
    setup: { loops: { t100: { mode: 'manual', manualOutPct: 30 } } },
    events: [],
  },
  {
    id: 'storage_switch',
    title: 'Long storage switch',
    handover:
      'Tank farm will switch product storage 10 minutes into your shift. They say the T-102 send-out route will be shut for about 16 minutes.',
    lesson:
      'With the send-out shut, S-5 fills T-102 about 3 % a minute, so 16 minutes adds nearly 50 % and a tank at 50 % runs into its high-high alarm and the overflow. Putting LIC-102 on tight tuning and dropping its set point to about 25 % before the switch makes the room; set it back to 50 % once the route is open.',
    setup: {},
    events: [
      { atS: 600, drivers: { sendOutOpen: false }, note: 'Storage switch: T-102 send-out route shut.' },
      { atS: 600 + 16 * 60, drivers: { sendOutOpen: true }, note: 'Storage switch done: send-out route open.' },
    ],
  },
  {
    id: 'e104_cw_trip',
    title: 'Cooling water trip',
    handover: 'Quiet night. Cooling water pumps were swapped at 05:30; keep an eye on the CW header.',
    lesson:
      'When E-104 loses cooling water, S-5 reaches T-102 near 99 °C and the tank contents pass the 50 °C high-temperature alarm within minutes. Restoring the cooling water quickly is what matters; the tank then cools as fresh cool product dilutes it.',
    setup: {},
    events: [{ atS: 180, cooler: { cwAvailable: false }, note: 'E-104 cooling water supply lost.' }],
  },
  {
    id: 'fill_sag',
    title: 'Fill header sag',
    handover:
      'Utilities warn that a unit next door starts up 8 minutes into your shift. The fill header will sag to about 30 % for half an hour.',
    lesson:
      'At 30 % supply LV-100 can pass only 9.6 m³/h against 14.4 drawn, so T-100 loses about 1.5 % a minute for 32 minutes: nearly 50 %. Raising the LIC-100 set point to about 75 % before the sag fills the tank while there is supply, and it rides the sag out above the low alarm.',
    setup: {},
    events: [
      { atS: 480, drivers: { fillSupply: 0.3 }, note: 'Fill header pressure sagging: supply down to 30 %.' },
      { atS: 480 + 32 * 60, drivers: { fillSupply: 1 }, note: 'Fill header pressure back to normal.' },
    ],
  },
  {
    id: 'sump_dump',
    title: 'Column sump dump',
    handover:
      'T-102 is running high at 68 % and LIC-102 is still on averaging tuning from last week. T-101 will dump its sump 4 minutes in: S-5 at about 21 m³/h for 12 minutes.',
    lesson:
      'Averaging tuning lets the level swing so the send-out stays smooth, which is right for small changes. From 68 %, a surge of more than double the normal flow swings it past the 80 % high alarm. Tight tuning opens LV-102 fast enough (it passes 24 m³/h) to hold the level close.',
    setup: { levels: { t102: 68 }, loops: { t102: { tuning: 'averaging' } } },
    events: [
      { atS: 240, drivers: { t102InM3h: 21 }, note: 'T-101 sump dump: S-5 up to 21 m³/h.' },
      { atS: 240 + 12 * 60, drivers: { t102InM3h: DEFAULT_DRIVERS.t102InM3h }, note: 'Sump dump finished.' },
    ],
  },
];

export function scenarioById(id: string): ShiftScenario | null {
  return SHIFT_SCENARIOS.find((s) => s.id === id) ?? null;
}

/** UTC day key, e.g. 2026-12-13. Everyone shares the shift of the UTC day. */
export function utcDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function dayIndex(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/**
 * The shift of a UTC day. Each block of five days plays every scenario once, in an order shuffled
 * by the block, so each comes about once a week and never twice in a row.
 */
export function shiftForDay(dayKey: string): ShiftScenario {
  const n = SHIFT_SCENARIOS.length;
  const idx = dayIndex(dayKey);
  const block = Math.floor(idx / n);
  const order = blockOrder(block);
  // Never the same shift two days running across a block boundary either. Swapping the first two
  // leaves each block's last shift where it was, so this needs no look further back.
  if (order[0] === blockOrder(block - 1)[n - 1]) [order[0], order[1]] = [order[1], order[0]];
  return SHIFT_SCENARIOS[order[idx - block * n]];
}

function blockOrder(block: number): number[] {
  const n = SHIFT_SCENARIOS.length;
  const order = SHIFT_SCENARIOS.map((_, i) => i);
  const rnd = seededRandom(Math.imul(block, 2654435761));
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

// ---------------------------------------------------------------------------------------------
// Actions and scoring
// ---------------------------------------------------------------------------------------------

export type ShiftAction =
  | { tick: number; kind: 'loop'; tank: TankId; patch: Partial<LevelLoopSettings> }
  | { tick: number; kind: 'ack'; tank?: TankId }
  | { tick: number; kind: 'cooler'; patch: CoolerPatch };

const tick = z.number().int().min(0).max(SHIFT_TICKS);
const tankId = z.enum(['t100', 't102']);
export const ShiftActionSchema = z.discriminatedUnion('kind', [
  z.object({
    tick,
    kind: z.literal('loop'),
    tank: tankId,
    patch: z
      .object({
        mode: z.enum(['auto', 'manual']).optional(),
        setPointPct: z.number().finite().min(5).max(95).optional(),
        manualOutPct: z.number().finite().min(0).max(100).optional(),
        tuning: z.enum(['tight', 'standard', 'averaging']).optional(),
      })
      .strict(),
  }),
  z.object({ tick, kind: z.literal('ack'), tank: tankId.optional() }),
  z.object({
    tick,
    kind: z.literal('cooler'),
    patch: z
      .object({ setPointC: z.number().finite().min(20).max(80).optional(), cwAvailable: z.boolean().optional() })
      .strict(),
  }),
]);
export const ShiftActionsSchema = z.array(ShiftActionSchema).max(MAX_SHIFT_ACTIONS);

/** Penalty points, by what the operator let happen. */
export interface ShiftPenalties {
  /** Levels outside the 20 to 80 % alarm band. */
  band: number;
  /** Levels past the trip points (10 % and 90 %). */
  trip: number;
  /** An outlet pump running dry. */
  starved: number;
  /** Product over the overflow. */
  spill: number;
  /** Tank contents above the 50 °C alarm. */
  hot: number;
  /** Alarms left unacknowledged for more than 30 s. */
  response: number;
}

/** Points per second (per m³ for spill). A shift with nothing held right loses all 100. */
export const PENALTY_RATES = {
  band: 0.03,
  trip: 0.06,
  starved: 0.12,
  spillPerM3: 40,
  hot: 0.04,
  response: 0.01,
} as const;
const ACK_GRACE_S = 30;

export interface ShiftState {
  scenario: ShiftScenario;
  sim: TankSimState;
  cooler: CoolerInputs;
  tick: number;
  nextEvent: number;
  penalties: ShiftPenalties;
  /** Seconds each unacknowledged alarm has been waiting, by tag. */
  unackedS: Record<string, number>;
  /** Notes of the timeline events that have happened, newest first. */
  log: Array<{ atS: number; note: string }>;
}

function applyCooler(st: ShiftState, patch: CoolerPatch): void {
  st.cooler = { ...st.cooler, ...patch };
  setDrivers(st.sim, { t102InTempC: solveProductCooler(st.cooler).hotOutC });
}

/**
 * A new shift on the lined-out farm. Pass `sim` to set one up in place (the plant page hands in
 * the state its 3D is already drawing).
 */
export function createShift(scenario: ShiftScenario, sim?: TankSimState): ShiftState {
  const cooler = { ...DEFAULT_COOLER_INPUTS, ...scenario.setup.cooler };
  const fresh = createTankSim({ ...DEFAULT_DRIVERS, t102InTempC: solveProductCooler(cooler).hotOutC });
  const target = sim ?? fresh;
  if (sim) Object.assign(sim, fresh);
  for (const id of TANK_IDS) {
    const level = scenario.setup.levels?.[id];
    if (level !== undefined) {
      target.tanks[id].levelPct = level;
      setLoop(target, id, { setPointPct: level });
    }
    const patch = scenario.setup.loops?.[id];
    if (patch) setLoop(target, id, patch);
  }
  return {
    scenario,
    sim: target,
    cooler,
    tick: 0,
    nextEvent: 0,
    penalties: { band: 0, trip: 0, starved: 0, spill: 0, hot: 0, response: 0 },
    unackedS: {},
    log: [],
  };
}

export function shiftTimeS(st: ShiftState): number {
  return st.tick * SHIFT_TICK_S;
}

export function shiftDone(st: ShiftState): boolean {
  return st.tick >= SHIFT_TICKS;
}

/** Applies one operator action now (at the current tick). */
export function applyShiftAction(st: ShiftState, a: ShiftAction): void {
  if (a.kind === 'loop') setLoop(st.sim, a.tank, a.patch);
  else if (a.kind === 'ack') ackAlarms(st.sim, a.tank);
  else applyCooler(st, a.patch);
}

/** One tick: due events, the plant, then the score. */
export function stepShift(st: ShiftState): void {
  if (shiftDone(st)) return;
  const now = shiftTimeS(st);
  const events = st.scenario.events;
  while (st.nextEvent < events.length && events[st.nextEvent].atS <= now) {
    const ev = events[st.nextEvent++];
    if (ev.drivers) setDrivers(st.sim, ev.drivers);
    if (ev.cooler) applyCooler(st, ev.cooler);
    st.log.unshift({ atS: ev.atS, note: ev.note });
  }
  const spilled0 = st.sim.tanks.t100.spilledM3 + st.sim.tanks.t102.spilledM3;
  stepTankSim(st.sim, SHIFT_TICK_S);
  st.tick += 1;

  const dt = SHIFT_TICK_S;
  const p = st.penalties;
  for (const id of TANK_IDS) {
    const t = st.sim.tanks[id];
    const L = t.levelPct;
    if (L < ALARM_LIMITS.LAL || L > ALARM_LIMITS.LAH) p.band += PENALTY_RATES.band * dt;
    if (L <= ALARM_LIMITS.LALL || L >= ALARM_LIMITS.LAHH) p.trip += PENALTY_RATES.trip * dt;
    if (t.starved) p.starved += PENALTY_RATES.starved * dt;
    if (t.alarms.TAH.active) p.hot += PENALTY_RATES.hot * dt;
    for (const kind of ALARM_KINDS) {
      const key = `${id}:${kind}`;
      if (t.alarms[kind].acked) {
        delete st.unackedS[key];
        continue;
      }
      const waited = (st.unackedS[key] ?? 0) + dt;
      st.unackedS[key] = waited;
      if (waited > ACK_GRACE_S) p.response += PENALTY_RATES.response * dt;
    }
  }
  p.spill += (st.sim.tanks.t100.spilledM3 + st.sim.tanks.t102.spilledM3 - spilled0) * PENALTY_RATES.spillPerM3;
}

export function shiftScore(p: ShiftPenalties): number {
  const lost = p.band + p.trip + p.starved + p.spill + p.hot + p.response;
  return Math.max(0, Math.min(100, Math.round(100 - lost)));
}

export interface ShiftOutcome {
  score: number;
  penalties: ShiftPenalties;
}

/**
 * Plays a whole shift from its actions (sorted by tick; out-of-order or past-the-end actions are
 * refused). This is what the server runs to score a shift.
 */
export function replayShift(scenario: ShiftScenario, actions: readonly ShiftAction[]): ShiftOutcome | null {
  const st = createShift(scenario);
  let i = 0;
  let lastTick = 0;
  for (const a of actions) {
    if (a.tick < lastTick || a.tick > SHIFT_TICKS) return null;
    lastTick = a.tick;
  }
  while (!shiftDone(st)) {
    while (i < actions.length && actions[i].tick === st.tick) applyShiftAction(st, actions[i++]);
    stepShift(st);
  }
  return { score: shiftScore(st.penalties), penalties: { ...st.penalties } };
}

/** One line for the result card and for sharing. */
export function shiftShareText(dayKey: string, scenario: ShiftScenario, score: number): string {
  return `ProcessX shift of the day, ${dayKey} (${scenario.title}): ${score}/100`;
}
