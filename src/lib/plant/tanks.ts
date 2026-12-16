/**
 * Tank farm dynamics: feed tank T-100 and product tank T-102, each with a PI level loop and the
 * four standard level alarms.
 *
 * The rest of the plant is a steady-state solve; tank levels are not. A level is the running
 * integral of (in - out) / area, so it is stepped in time here:
 *
 *   T-100  in: LV-100 on the battery-limit fill (LIC-100 manipulates it)
 *          out: S-1, the R-100 feed P-100 delivers (set in the Workbench)
 *   T-102  in: S-5, T-101 bottoms (whatever the column makes)
 *          out: P-104 send-out to storage through LV-102 (LIC-102 manipulates it)
 *
 * Loops are tuned by the SIMC rules for an integrating process (Skogestad, 2003): with process
 * gain k = Qmax / (A·H) per second and the valve's stroking lag θ,
 *   Kc = 1 / (k (λ + θ)),   Ti = 4 (λ + θ),
 * where λ is the closed-loop time the operator picks (tight, standard or averaging).
 * Valves are taken as linear installed (an equal-percentage trim against a falling line drop),
 * and their stems follow the controller output with a first-order stroking lag.
 *
 * Everything here is pure and allocation-light, so it runs in a browser tick and in the
 * validation script (scripts/validate-tanks.ts) the same way.
 */

import type { PlantResult, PlantStream } from './schema';

export type TankId = 't100' | 't102';
export type LoopMode = 'auto' | 'manual';
export type LoopTuning = 'tight' | 'standard' | 'averaging';
export type LevelAlarmKind = 'LAHH' | 'LAH' | 'LAL' | 'LALL';
export type AlarmKind = LevelAlarmKind | 'TAH';

export const TANK_IDS: readonly TankId[] = ['t100', 't102'];
export const LEVEL_ALARM_KINDS: readonly LevelAlarmKind[] = ['LAHH', 'LAH', 'LAL', 'LALL'];
export const ALARM_KINDS: readonly AlarmKind[] = [...LEVEL_ALARM_KINDS, 'TAH'];

export interface TankSpec {
  id: TankId;
  tag: string;
  service: string;
  /** Inside diameter and shell height (m); level is measured over the shell height. */
  diameterM: number;
  heightM: number;
  /** Below this level (%) the outlet pump loses suction and the outflow stops. */
  heelPct: number;
  loopTag: string;
  transmitterTag: string;
  valveTag: string;
  /** Where the level valve sits: on the inlet (fill) or the outlet (draw). */
  valveOn: 'inlet' | 'outlet';
  /** Flow through the level valve wide open (m³/h). */
  valveMaxM3h: number;
  /** Stroking lag of the valve (s). */
  valveTauS: number;
  /** The other stream: the one the loop does not set. */
  otherStream: string;
}

export const TANK_SPECS: Record<TankId, TankSpec> = {
  t100: {
    id: 't100',
    tag: 'T-100',
    service: 'Feed tank',
    diameterM: 1.6,
    heightM: 2.6,
    heelPct: 3,
    loopTag: 'LIC-100',
    transmitterTag: 'LT-100',
    valveTag: 'LV-100',
    valveOn: 'inlet',
    valveMaxM3h: 32,
    valveTauS: 4,
    otherStream: 'S-1 to R-100',
  },
  t102: {
    id: 't102',
    tag: 'T-102',
    service: 'Product tank',
    diameterM: 1.6,
    heightM: 2.6,
    heelPct: 3,
    loopTag: 'LIC-102',
    transmitterTag: 'LT-102',
    valveTag: 'LV-102',
    valveOn: 'outlet',
    valveMaxM3h: 24,
    valveTauS: 4,
    otherStream: 'S-5 from T-101',
  },
};

/** Alarm trip points (% of span) and the deadband an alarm needs to clear. */
export const ALARM_LIMITS: Record<LevelAlarmKind, number> = { LAHH: 90, LAH: 80, LAL: 20, LALL: 10 };
export const ALARM_DEADBAND_PCT = 2;
/** TAH: contents too hot for an atmospheric tank of aqueous product (°C), with its deadband. */
export const TEMP_HIGH_C = 50;
export const TEMP_DEADBAND_C = 2;
/** Shell heat loss to a 20 °C hall: a full tank cools with about this time constant (s). */
const HEAT_LOSS_TAU_S = 8 * 3600;
const AMBIENT_C = 20;
/** Overflow nozzle: the level cannot rise above this. */
export const OVERFLOW_PCT = 98;

/** Closed-loop time constant (s) for each tuning choice. */
export const TUNING_LAMBDA_S: Record<LoopTuning, number> = { tight: 45, standard: 120, averaging: 360 };

export interface LevelLoopSettings {
  mode: LoopMode;
  setPointPct: number;
  /** Valve output used in manual (%). */
  manualOutPct: number;
  tuning: LoopTuning;
}

export interface TankDrivers {
  /** S-1 drawn from T-100 by P-100 (m³/h). */
  t100OutM3h: number;
  /** S-5 from T-101 bottoms into T-102 (m³/h). */
  t102InM3h: number;
  /** Fill header availability for LV-100: 1 normal, below 1 when the supply pressure sags. */
  fillSupply: number;
  /** Send-out route from P-104 to storage open. */
  sendOutOpen: boolean;
  /** Temperature of what flows in: battery-limit feed to T-100, E-104 outlet to T-102 (°C). */
  t100InTempC: number;
  t102InTempC: number;
}

export interface AlarmState {
  active: boolean;
  acked: boolean;
}

export interface TankState {
  levelPct: number;
  /** Controller output (%). */
  outPct: number;
  /** Valve stem position (%). */
  valvePct: number;
  /** Integral state of the PI law (fraction of span · 1). */
  integral: number;
  inM3h: number;
  outM3h: number;
  /** Contents temperature, well mixed (°C). */
  tempC: number;
  /** Outlet pump has lost suction. */
  starved: boolean;
  overflowing: boolean;
  spilledM3: number;
  /** Running totals of what has gone in and out (m³), for the mass balance over long runs. */
  inTotalM3: number;
  outTotalM3: number;
  /** Running total of seconds the outlet pump has run dry. */
  starvedTotalS: number;
  alarms: Record<AlarmKind, AlarmState>;
}

export interface AlarmEvent {
  timeS: number;
  tank: TankId;
  /** e.g. LAH-100 */
  tag: string;
  kind: AlarmKind;
  what: 'raised' | 'cleared' | 'acked';
}

export interface TankSimState {
  timeS: number;
  tanks: Record<TankId, TankState>;
  loops: Record<TankId, LevelLoopSettings>;
  drivers: TankDrivers;
  /** Newest first, at most EVENT_LOG_MAX. */
  events: AlarmEvent[];
}

const EVENT_LOG_MAX = 40;
/** Largest integration step (s): far below every time constant in the loop. */
const MAX_STEP_S = 0.5;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function tankAreaM2(spec: TankSpec): number {
  return (Math.PI * spec.diameterM * spec.diameterM) / 4;
}

export function tankVolumeM3(spec: TankSpec): number {
  return tankAreaM2(spec) * spec.heightM;
}

/** Process gain of a level loop: level fraction per second per unit valve fraction. */
export function processGainPerS(spec: TankSpec): number {
  return spec.valveMaxM3h / 3600 / tankVolumeM3(spec);
}

export function loopGains(spec: TankSpec, tuning: LoopTuning): { kc: number; tiS: number; lambdaS: number } {
  const lambdaS = TUNING_LAMBDA_S[tuning];
  const tc = lambdaS + spec.valveTauS;
  return { kc: 1 / (processGainPerS(spec) * tc), tiS: 4 * tc, lambdaS };
}

/** Error in the sense that opens the valve: an inlet valve opens on low level, an outlet one on high. */
function loopError(spec: TankSpec, levelPct: number, setPointPct: number): number {
  const e = (setPointPct - levelPct) / 100;
  return spec.valveOn === 'inlet' ? e : -e;
}

function alarmTag(spec: TankSpec, kind: AlarmKind): string {
  return `${kind}-${spec.tag.split('-')[1]}`;
}

export function alarmTagFor(id: TankId, kind: AlarmKind): string {
  return alarmTag(TANK_SPECS[id], kind);
}

function emptyAlarms(): Record<AlarmKind, AlarmState> {
  return {
    LAHH: { active: false, acked: true },
    LAH: { active: false, acked: true },
    LAL: { active: false, acked: true },
    LALL: { active: false, acked: true },
    TAH: { active: false, acked: true },
  };
}

/** Valve opening (%) that balances the tank at the given drivers. */
export function balancingValvePct(id: TankId, drivers: TankDrivers): number {
  const spec = TANK_SPECS[id];
  if (id === 't100') {
    const cap = spec.valveMaxM3h * clamp(drivers.fillSupply, 0, 1);
    return cap > 0 ? clamp((drivers.t100OutM3h / cap) * 100, 0, 100) : 100;
  }
  const cap = drivers.sendOutOpen ? spec.valveMaxM3h : 0;
  return cap > 0 ? clamp((drivers.t102InM3h / cap) * 100, 0, 100) : 100;
}

export const DEFAULT_DRIVERS: TankDrivers = {
  t100OutM3h: 14.4,
  t102InM3h: 9.3,
  fillSupply: 1,
  sendOutOpen: true,
  t100InTempC: 20,
  t102InTempC: 40,
};

export const DEFAULT_LOOPS: Record<TankId, LevelLoopSettings> = {
  t100: { mode: 'auto', setPointPct: 60, manualOutPct: 45, tuning: 'standard' },
  t102: { mode: 'auto', setPointPct: 50, manualOutPct: 39, tuning: 'standard' },
};

/** A tank farm lined out: each level at its set point, each valve at the opening that holds it. */
export function createTankSim(drivers: TankDrivers = DEFAULT_DRIVERS): TankSimState {
  const loops = structuredClone(DEFAULT_LOOPS);
  const s: TankSimState = {
    timeS: 0,
    tanks: {} as Record<TankId, TankState>,
    loops,
    drivers: { ...drivers },
    events: [],
  };
  for (const id of TANK_IDS) {
    const spec = TANK_SPECS[id];
    const u = balancingValvePct(id, drivers);
    const { kc } = loopGains(spec, loops[id].tuning);
    loops[id].manualOutPct = Math.round(u);
    s.tanks[id] = {
      levelPct: loops[id].setPointPct,
      outPct: u,
      valvePct: u,
      integral: u / 100 / kc,
      inM3h: 0,
      outM3h: 0,
      tempC: id === 't100' ? drivers.t100InTempC : drivers.t102InTempC,
      starved: false,
      overflowing: false,
      spilledM3: 0,
      inTotalM3: 0,
      outTotalM3: 0,
      starvedTotalS: 0,
      alarms: emptyAlarms(),
    };
    updateFlows(s, id);
  }
  return s;
}

function updateFlows(s: TankSimState, id: TankId): void {
  const spec = TANK_SPECS[id];
  const t = s.tanks[id];
  const d = s.drivers;
  const valveFlow = (spec.valveMaxM3h * t.valvePct) / 100;
  const pumpable = t.levelPct > spec.heelPct;
  if (id === 't100') {
    t.inM3h = valveFlow * clamp(d.fillSupply, 0, 1);
    t.outM3h = pumpable ? Math.max(0, d.t100OutM3h) : 0;
  } else {
    t.inM3h = Math.max(0, d.t102InM3h);
    t.outM3h = pumpable && d.sendOutOpen ? valveFlow : 0;
  }
  t.starved = !pumpable && (id === 't100' ? d.t100OutM3h > 0 : d.sendOutOpen && t.valvePct > 0.5);
}

function logEvent(s: TankSimState, ev: AlarmEvent): void {
  s.events.unshift(ev);
  if (s.events.length > EVENT_LOG_MAX) s.events.length = EVENT_LOG_MAX;
}

function updateAlarms(s: TankSimState, id: TankId): void {
  const spec = TANK_SPECS[id];
  const t = s.tanks[id];
  const L = t.levelPct;
  for (const kind of ALARM_KINDS) {
    const a = t.alarms[kind];
    let tripped: boolean;
    let clear: boolean;
    if (kind === 'TAH') {
      tripped = t.tempC >= TEMP_HIGH_C;
      clear = t.tempC < TEMP_HIGH_C - TEMP_DEADBAND_C;
    } else {
      const limit = ALARM_LIMITS[kind];
      const high = kind === 'LAH' || kind === 'LAHH';
      tripped = high ? L >= limit : L <= limit;
      clear = high ? L < limit - ALARM_DEADBAND_PCT : L > limit + ALARM_DEADBAND_PCT;
    }
    if (!a.active && tripped) {
      a.active = true;
      a.acked = false;
      logEvent(s, { timeS: s.timeS, tank: id, tag: alarmTag(spec, kind), kind, what: 'raised' });
    } else if (a.active && clear) {
      a.active = false;
      logEvent(s, { timeS: s.timeS, tank: id, tag: alarmTag(spec, kind), kind, what: 'cleared' });
    }
  }
}

/** Contents temperature after dt (s) at the current hold-up and inflow. */
function tempAfter(s: TankSimState, id: TankId, dt: number): number {
  const spec = TANK_SPECS[id];
  const t = s.tanks[id];
  const heldM3 = (t.levelPct / 100) * tankAreaM2(spec) * spec.heightM;
  const tin = id === 't100' ? s.drivers.t100InTempC : s.drivers.t102InTempC;
  const qIn = t.inM3h / 3600;
  if (heldM3 < 0.02) return qIn > 0 ? tin : t.tempC;
  // Exact step of dT/dt = (qIn/V)(Tin - T) - (T - Tamb)/τ over dt at the current hold-up.
  const a = qIn / heldM3 + 1 / HEAT_LOSS_TAU_S;
  const tEq = ((qIn / heldM3) * tin + AMBIENT_C / HEAT_LOSS_TAU_S) / a;
  return tEq + (t.tempC - tEq) * Math.exp(-a * dt);
}

function stepOnce(s: TankSimState, id: TankId, dt: number): void {
  const spec = TANK_SPECS[id];
  const t = s.tanks[id];
  const loop = s.loops[id];
  const { kc, tiS } = loopGains(spec, loop.tuning);

  // 1. Controller: PI on the transmitter reading, with conditional integration as anti-windup.
  if (loop.mode === 'auto') {
    const e = loopError(spec, t.levelPct, loop.setPointPct);
    const raw = kc * (e + t.integral);
    const saturatedHigh = raw >= 1 && e > 0;
    const saturatedLow = raw <= 0 && e < 0;
    if (!saturatedHigh && !saturatedLow) t.integral += (e / tiS) * dt;
    t.outPct = clamp(kc * (e + t.integral) * 100, 0, 100);
  } else {
    t.outPct = clamp(loop.manualOutPct, 0, 100);
    // Track the output so a switch back to auto is bumpless.
    t.integral = t.outPct / 100 / kc - loopError(spec, t.levelPct, loop.setPointPct);
  }

  // 2. Valve stem follows the output with its stroking lag (exact first-order step).
  t.valvePct += (t.outPct - t.valvePct) * (1 - Math.exp(-dt / spec.valveTauS));

  // 3. Flows and the level balance.
  updateFlows(s, id);
  t.inTotalM3 += (t.inM3h / 3600) * dt;
  t.outTotalM3 += (t.outM3h / 3600) * dt;
  if (t.starved) t.starvedTotalS += dt;
  const area = tankAreaM2(spec);
  const dLevelPct = (((t.inM3h - t.outM3h) / 3600) * dt) / (area * spec.heightM) * 100;
  let next = t.levelPct + dLevelPct;
  t.overflowing = false;
  if (next > OVERFLOW_PCT) {
    t.spilledM3 += ((next - OVERFLOW_PCT) / 100) * area * spec.heightM;
    next = OVERFLOW_PCT;
    t.overflowing = true;
  }
  // 4. Contents temperature: well-mixed energy balance on the liquid held, plus shell losses.
  t.tempC = tempAfter(s, id, dt);

  t.levelPct = Math.max(0, next);
  updateFlows(s, id);
  updateAlarms(s, id);
}

/** Advances the tank farm by dtS seconds of plant time (any size: it sub-steps). */
export function stepTankSim(s: TankSimState, dtS: number): void {
  if (!(dtS > 0)) return;
  const n = Math.max(1, Math.ceil(dtS / MAX_STEP_S));
  const h = dtS / n;
  for (let i = 0; i < n; i++) {
    s.timeS += h;
    for (const id of TANK_IDS) stepOnce(s, id, h);
  }
}

/**
 * When nothing in the tank farm is moving, the next dtS seconds can be taken in one exact jump
 * instead of thousands of half-second steps. "Not moving" means every valve has reached its
 * controller output, every level is balanced (or held at the overflow, spilling at a steady
 * rate), every loop in auto sits on its set point, and no alarm would change on the way: the
 * flows are then constant, so levels, totals and temperatures have closed-form answers.
 * Returns false, and changes nothing, if any of that does not hold.
 */
export function trySteadyJump(s: TankSimState, dtS: number): boolean {
  if (!(dtS > 0)) return false;
  const endTemps = {} as Record<TankId, number>;
  for (const id of TANK_IDS) {
    const spec = TANK_SPECS[id];
    const t = s.tanks[id];
    const loop = s.loops[id];
    if (Math.abs(t.outPct - t.valvePct) > 1e-6) return false;
    const net = t.inM3h - t.outM3h;
    if (t.overflowing ? net < 0 : Math.abs(net) > 1e-6) return false;
    if (loop.mode === 'auto' && Math.abs(loopError(spec, t.levelPct, loop.setPointPct)) > 1e-9) return false;
    const t1 = tempAfter(s, id, dtS);
    const hi = Math.max(t.tempC, t1);
    const lo = Math.min(t.tempC, t1);
    const tah = t.alarms.TAH;
    if (!tah.active && hi >= TEMP_HIGH_C) return false;
    if (tah.active && lo < TEMP_HIGH_C - TEMP_DEADBAND_C) return false;
    endTemps[id] = t1;
  }
  s.timeS += dtS;
  for (const id of TANK_IDS) {
    const spec = TANK_SPECS[id];
    const t = s.tanks[id];
    const loop = s.loops[id];
    const net = t.inM3h - t.outM3h;
    t.inTotalM3 += (t.inM3h / 3600) * dtS;
    t.outTotalM3 += (t.outM3h / 3600) * dtS;
    if (t.starved) t.starvedTotalS += dtS;
    if (t.overflowing) t.spilledM3 += (net / 3600) * dtS;
    else t.levelPct += ((net / 3600) * dtS) / tankVolumeM3(spec) * 100;
    if (loop.mode === 'auto') {
      const { tiS } = loopGains(spec, loop.tuning);
      t.integral += (loopError(spec, t.levelPct, loop.setPointPct) / tiS) * dtS;
    }
    t.tempC = endTemps[id];
  }
  return true;
}

/** Changes a loop's settings; mode and tuning changes are bumpless. */
export function setLoop(s: TankSimState, id: TankId, patch: Partial<LevelLoopSettings>): void {
  const spec = TANK_SPECS[id];
  const t = s.tanks[id];
  const loop = s.loops[id];
  if (patch.mode === 'manual' && loop.mode === 'auto') loop.manualOutPct = Math.round(t.outPct);
  Object.assign(loop, patch);
  loop.setPointPct = clamp(loop.setPointPct, 5, 95);
  loop.manualOutPct = clamp(loop.manualOutPct, 0, 100);
  // Re-seed the integral so the output does not jump when Kc changes or auto resumes.
  const { kc } = loopGains(spec, loop.tuning);
  t.integral = t.outPct / 100 / kc - loopError(spec, t.levelPct, loop.setPointPct);
}

export function setDrivers(s: TankSimState, patch: Partial<TankDrivers>): void {
  Object.assign(s.drivers, patch);
  for (const id of TANK_IDS) updateFlows(s, id);
}

/** Operator acknowledges every alarm on one tank (or both); cleared ones then leave the list. */
export function ackAlarms(s: TankSimState, id?: TankId): void {
  for (const tid of id ? [id] : TANK_IDS) {
    const spec = TANK_SPECS[tid];
    for (const kind of ALARM_KINDS) {
      const a = s.tanks[tid].alarms[kind];
      if (!a.acked) {
        a.acked = true;
        logEvent(s, { timeS: s.timeS, tank: tid, tag: alarmTag(spec, kind), kind, what: 'acked' });
      }
    }
  }
}

/** Alarms an operator still has to see: active, or returned to normal but not acknowledged. */
export function standingAlarms(s: TankSimState): Array<{ tank: TankId; kind: AlarmKind; tag: string } & AlarmState> {
  const out: Array<{ tank: TankId; kind: AlarmKind; tag: string } & AlarmState> = [];
  for (const id of TANK_IDS) {
    for (const kind of ALARM_KINDS) {
      const a = s.tanks[id].alarms[kind];
      if (a.active || !a.acked) out.push({ tank: id, kind, tag: alarmTagFor(id, kind), ...a });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Coupling to the steady-state plant
// ---------------------------------------------------------------------------------------------

/** Pure-liquid densities near ambient (kg/m³); mixed by ideal volume. */
const LIQUID_RHO = { po: 829, meoh: 791, h2o: 997, pg: 1036 } as const;
const MW = { po: 58.08, meoh: 32.042, h2o: 18.015, pg: 76.095 } as const;

export function liquidDensityKgM3(stream: Pick<PlantStream, 'moleFrac'>): number {
  let mass = 0;
  let vol = 0;
  for (const k of ['po', 'meoh', 'h2o', 'pg'] as const) {
    const m = stream.moleFrac[k] * MW[k];
    mass += m;
    vol += m / LIQUID_RHO[k];
  }
  return vol > 0 ? mass / vol : 1000;
}

/** The two flows the plant solve sets: S-1 out of T-100 and S-5 into T-102. */
export function tankFlowsFromPlant(res: PlantResult): Pick<TankDrivers, 't100OutM3h' | 't102InM3h' | 't100InTempC'> {
  const s5 = res.streams.s5;
  return {
    t100OutM3h: res.inputs.r100.feedFlowM3s * 3600,
    t102InM3h: s5.massFlowKgH / liquidDensityKgM3(s5),
    t100InTempC: res.inputs.r100.feedTempC,
  };
}
