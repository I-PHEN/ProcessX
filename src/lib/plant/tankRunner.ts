/**
 * Runs the tank farm in plant time on the browser clock. One runner lives for the plant page:
 * the 3D reads its state every frame (no React work), and the Workbench subscribes to a version
 * counter that ticks a few times a second.
 */

import type { PlantResult } from './schema';
import { advanceLiving, catchUp, type AwayReport, type LivingClock, type LivingPlantSave } from './living';
import { DEFAULT_COOLER_INPUTS, liquidCpKJkgK, solveProductCooler, type CoolerInputs, type CoolerResult } from './productCooler';
import {
  ackAlarms,
  createTankSim,
  setDrivers,
  setLoop,
  stepTankSim,
  tankFlowsFromPlant,
  type LevelLoopSettings,
  type TankDrivers,
  type TankId,
  type TankSimState,
} from './tanks';

export const TANK_SPEEDS = [1, 10, 60] as const;
export type TankSpeed = (typeof TANK_SPEEDS)[number];

/** A browser tab in the background can stall for seconds; never jump more than this at once. */
const MAX_WALL_STEP_S = 1;
/** Trend: one sample of each level this often (plant seconds), this many kept (40 min). */
export const TREND_DT_S = 10;
export const TREND_SAMPLES = 240;

export interface TankTrend {
  /** Plant time of the newest sample (s). */
  endS: number;
  t100: number[];
  t102: number[];
}

export class TankSimRunner {
  readonly state: TankSimState;
  speed: TankSpeed = 10;
  paused = false;
  readonly trend: TankTrend = { endS: 0, t100: [], t102: [] };
  /** Set once the plant is living: its clock and the daily upsets run it (see living.ts). */
  living: LivingClock | null = null;
  /** The Workbench may stage upsets (lose fill pressure, shut the send-out) on this plant. */
  readonly allowUpsets: boolean = true;
  /** The speed is set by the run itself (a shift) and cannot be changed. */
  readonly fixedSpeed: boolean = false;
  private version = 0;
  private listeners = new Set<() => void>();

  /** E-104 product cooler between T-101 and T-102 (steady: it settles in seconds). */
  coolerInputs: CoolerInputs = { ...DEFAULT_COOLER_INPUTS };
  cooler: CoolerResult = solveProductCooler(this.coolerInputs);

  constructor(drivers?: TankDrivers, plant?: PlantResult) {
    if (plant) this.coolerInputs = { ...this.coolerInputs, ...coolerFeedFromPlant(plant) };
    this.cooler = solveProductCooler(this.coolerInputs);
    this.state = createTankSim(
      drivers ? { ...drivers, ...(plant ? tankFlowsFromPlant(plant) : {}), t102InTempC: this.cooler.hotOutC } : undefined,
    );
    this.sample();
  }

  /** The steady plant moved: new boundary flows for the tanks and a new S-5 into E-104. */
  setPlant(res: PlantResult): void {
    this.coolerInputs = { ...this.coolerInputs, ...coolerFeedFromPlant(res) };
    this.cooler = solveProductCooler(this.coolerInputs);
    setDrivers(this.state, { ...tankFlowsFromPlant(res), t102InTempC: this.cooler.hotOutC });
    this.bump();
  }

  setCooler(patch: Partial<Pick<CoolerInputs, 'setPointC' | 'cwAvailable'>>): void {
    this.coolerInputs = { ...this.coolerInputs, ...patch };
    this.cooler = solveProductCooler(this.coolerInputs);
    setDrivers(this.state, { t102InTempC: this.cooler.hotOutC });
    this.bump();
  }

  /** Advance by this much wall time (s), scaled by the speed; the trend samples on plant time. */
  advance(wallDtS: number): void {
    if (this.paused || !(wallDtS > 0)) return;
    let remaining = Math.min(wallDtS, MAX_WALL_STEP_S) * this.speed;
    while (remaining > 1e-9) {
      const toSample = this.trend.endS + TREND_DT_S - this.state.timeS;
      const h = Math.min(remaining, Math.max(1e-6, toSample));
      if (this.living) advanceLiving(this.state, this.living, h);
      else stepTankSim(this.state, h);
      remaining -= h;
      if (this.state.timeS >= this.trend.endS + TREND_DT_S - 1e-6) this.sample();
    }
    this.bump();
  }

  protected sample(): void {
    this.trend.endS = this.state.timeS;
    this.trend.t100.push(this.state.tanks.t100.levelPct);
    this.trend.t102.push(this.state.tanks.t102.levelPct);
    if (this.trend.t100.length > TREND_SAMPLES) {
      this.trend.t100.shift();
      this.trend.t102.shift();
    }
  }

  setSpeed(speed: TankSpeed): void {
    this.speed = speed;
    this.bump();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.bump();
  }

  setLoop(id: TankId, patch: Partial<LevelLoopSettings>): void {
    setLoop(this.state, id, patch);
    this.bump();
  }

  setDrivers(patch: Partial<TankDrivers>): void {
    const next = { ...patch };
    // A driver an upset is overriding takes the operator's change once the upset ends.
    if (this.living) {
      for (const key of Object.keys(next) as Array<keyof TankDrivers>) {
        if (key in this.living.held) {
          (this.living.held as Record<string, unknown>)[key] = next[key];
          delete next[key];
        }
      }
    }
    setDrivers(this.state, next);
    this.bump();
  }

  /** Makes this plant a living one, on a clock that starts at plant time 0 = clockEpochMs. */
  startLiving(clock: LivingClock): void {
    this.living = { ...clock, held: { ...clock.held } };
    this.bump();
  }

  /** Puts a saved plant back exactly as it was (the 3D keeps its reference to `state`). */
  restore(save: LivingPlantSave): void {
    const sim = structuredClone(save.sim);
    this.state.timeS = sim.timeS;
    this.state.tanks = sim.tanks;
    this.state.loops = sim.loops;
    this.state.drivers = sim.drivers;
    this.state.events = sim.events;
    this.coolerInputs = { ...this.coolerInputs, setPointC: save.cooler.setPointC, cwAvailable: save.cooler.cwAvailable };
    this.cooler = solveProductCooler(this.coolerInputs);
    this.living = { clockEpochMs: save.clockEpochMs, tzOffsetMin: save.tzOffsetMin, held: { ...save.held } };
    this.resetTrend();
    this.bump();
  }

  /**
   * Run at 10× or 60× on the page, the plant clock gets ahead of the wall. Before it is saved the
   * clock is set back to the wall, so the time away is measured from when the page was left and
   * the night's upsets come at their real hour.
   */
  rebaseToWall(nowMs: number): void {
    if (!this.living) return;
    const ahead = this.living.clockEpochMs + this.state.timeS * 1000 - nowMs;
    if (ahead > 0) this.living.clockEpochMs -= ahead;
  }

  /** Runs the plant through the time it was left alone, up to the wall clock now. */
  catchUp(nowMs: number): AwayReport | null {
    if (!this.living) return null;
    const report = catchUp(this.state, this.living, nowMs);
    this.resetTrend();
    this.bump();
    return report;
  }

  private resetTrend(): void {
    this.trend.t100.length = 0;
    this.trend.t102.length = 0;
    this.sample();
  }

  ack(id?: TankId): void {
    ackAlarms(this.state, id);
    this.bump();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = (): number => this.version;

  protected bump(): void {
    this.version += 1;
    for (const fn of this.listeners) fn();
  }
}

/** S-5 as E-104 sees it, and the cooling water it shares with E-100 (one CW header). */
export function coolerFeedFromPlant(res: PlantResult): Pick<CoolerInputs, 'hotKgH' | 'hotInC' | 'cpHotKJkgK' | 'cwInC'> {
  const s5 = res.streams.s5;
  return { hotKgH: s5.massFlowKgH, hotInC: s5.tempC, cpHotKJkgK: liquidCpKJkgK(s5), cwInC: res.inputs.e100.tColdInC };
}
