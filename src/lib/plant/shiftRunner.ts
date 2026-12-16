/**
 * Runs the shift of the day on the plant page. It is a tank-farm runner like the living plant's,
 * so the 3D and the Tanks panel draw it the same way, but time moves in the shift's fixed ticks
 * at 10×, every control the operator touches is recorded with its tick, and the upset buttons
 * are off. The recorded actions are what the server replays to score the shift.
 */
import { DEFAULT_DRIVERS, type LevelLoopSettings, type TankDrivers, type TankId } from './tanks';
import { solveProductCooler, type CoolerInputs } from './productCooler';
import {
  applyShiftAction,
  createShift,
  MAX_SHIFT_ACTIONS,
  SHIFT_SPEED,
  SHIFT_TICK_S,
  shiftDone,
  shiftScore,
  stepShift,
  type ShiftAction,
  type ShiftScenario,
  type ShiftState,
} from './shift';
import { TankSimRunner, TREND_DT_S, type TankSpeed } from './tankRunner';

export class ShiftRunner extends TankSimRunner {
  override readonly allowUpsets = false;
  override readonly fixedSpeed = true;
  readonly shift: ShiftState;
  readonly actions: ShiftAction[] = [];
  private carryS = 0;
  private reported = false;
  /** Called once, when the shift's clock runs out or it is handed over early. */
  onDone: ((runner: ShiftRunner) => void) | null = null;

  constructor(
    readonly day: string,
    scenario: ShiftScenario,
  ) {
    super(DEFAULT_DRIVERS);
    this.speed = SHIFT_SPEED as TankSpeed;
    this.shift = createShift(scenario, this.state);
    this.syncCooler();
    this.trend.t100.length = 0;
    this.trend.t102.length = 0;
    this.sample();
  }

  get done(): boolean {
    return shiftDone(this.shift);
  }

  get score(): number {
    return shiftScore(this.shift.penalties);
  }

  override advance(wallDtS: number): void {
    if (this.paused || this.done || !(wallDtS > 0)) return;
    this.carryS += Math.min(wallDtS, 1) * SHIFT_SPEED;
    while (this.carryS >= SHIFT_TICK_S && !this.done) {
      stepShift(this.shift);
      this.carryS -= SHIFT_TICK_S;
      if (this.state.timeS >= this.trend.endS + TREND_DT_S - 1e-6) this.sample();
    }
    this.syncCooler();
    this.bump();
    this.reportDone();
  }

  private reportDone(): void {
    if (!this.done || this.reported) return;
    this.reported = true;
    this.onDone?.(this);
  }

  /** Ends the shift now: the rest of it plays out with no more actions. */
  finishNow(): void {
    while (!this.done) stepShift(this.shift);
    this.syncCooler();
    this.bump();
    this.reportDone();
  }

  private act(a: ShiftAction): void {
    if (this.done) return;
    this.actions.push(a);
    applyShiftAction(this.shift, a);
    this.syncCooler();
    this.bump();
  }

  override setSpeed(_speed: TankSpeed): void {}

  override setLoop(id: TankId, patch: Partial<LevelLoopSettings>): void {
    // Only what actually changes is recorded: a slider held still sends the same value again.
    const loop = this.state.loops[id];
    const changed: Partial<LevelLoopSettings> = {};
    for (const key of Object.keys(patch) as Array<keyof LevelLoopSettings>) {
      if (patch[key] !== undefined && patch[key] !== loop[key]) (changed as Record<string, unknown>)[key] = patch[key];
    }
    if (Object.keys(changed).length) this.act({ tick: this.shift.tick, kind: 'loop', tank: id, patch: changed });
  }

  /** Over the cap the shift still plays, but it cannot be sent to be ranked. */
  get rankable(): boolean {
    return this.actions.length <= MAX_SHIFT_ACTIONS;
  }

  override ack(id?: TankId): void {
    this.act(id ? { tick: this.shift.tick, kind: 'ack', tank: id } : { tick: this.shift.tick, kind: 'ack' });
  }

  override setCooler(patch: Partial<Pick<CoolerInputs, 'setPointC' | 'cwAvailable'>>): void {
    this.act({ tick: this.shift.tick, kind: 'cooler', patch: { ...patch } });
  }

  /** No staged upsets in a shift: the timeline brings its own. */
  override setDrivers(_patch: Partial<TankDrivers>): void {}

  private syncCooler(): void {
    this.coolerInputs = { ...this.shift.cooler };
    this.cooler = solveProductCooler(this.coolerInputs);
  }
}
