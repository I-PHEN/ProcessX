/**
 * Runs one evening against the wall clock and tells the page when something changed that is worth a render: a district,
 * a message, the pump, the end. Needles and numbers are read straight from `state` each frame instead.
 */
import {
  advanceEvening, canReconnect, carefulOperator, DISTRICTS, type Evening, EVENT_TEXT, type EventKind, LIMITS, setFire, startEvening, startSparePump, toggleDistrict, WARNING_S,
} from './evening';
import { type EveningScore, scoreEvening } from './share';

export type Tone = 'calm' | 'soon' | 'danger' | 'good';
export interface Banner {
  id: string;
  tone: Tone;
  text: string;
}
export type Cue = 'warn' | 'lost' | 'back' | 'event' | 'trip' | 'win';

const SHOWN_AFTER_S = 3.6;

export function bannerFor(s: Evening): Banner | null {
  const say = (id: string, tone: Tone, text: string): Banner => ({ id, tone, text });
  if (s.done) return null;
  if (s.pumpOut && !s.sparePump) return say('pump', 'danger', 'The feed pump stopped! Start the spare before the boiler runs dry.');
  if (s.bar > LIMITS.reliefOpenBar - 0.5 || s.reliefOpen) return say('over', 'danger', 'Too much steam! Cut the fire.');
  if (s.bar < 64) return say('under', 'danger', 'Steam is running out. More fire!');
  const lost = s.losses[s.losses.length - 1];
  if (lost && !s.districts[lost.district].on && s.t - lost.atS < SHOWN_AFTER_S) {
    return say(`lost${s.losses.length}`, 'danger', lost.byHand ? `You switched off ${DISTRICTS[lost.district].name}.` : `${DISTRICTS[lost.district].name} went dark. The city wanted more than you could make.`);
  }
  for (const e of s.plan.events) {
    const since = s.t - e.atS;
    if (since >= 0 && since < SHOWN_AFTER_S) return say(`${e.kind}-now`, 'soon', EVENT_TEXT[e.kind].now);
    if (since < 0 && since > -WARNING_S) return say(`${e.kind}-soon`, 'soon', EVENT_TEXT[e.kind].soon);
  }
  if (s.bar > 72) {
    const dark = s.districts.findIndex((_, i) => canReconnect(s, i));
    if (dark >= 0) return say('relight', 'good', `Steam is back. Tap ${DISTRICTS[dark].name} to light it again.`);
  }
  if (s.t < 7) return say('start', 'calm', 'People are coming home. Drag the fire up as they switch on.');
  if (s.bar < LIMITS.goodBar[0] + 1.5) return say('low', 'soon', 'Steam is falling. A little more fire.');
  if (s.bar > LIMITS.goodBar[1] - 1) return say('high', 'soon', 'Steam is climbing. Ease the fire.');
  return null;
}

/** How each event is named on the evening's timeline. */
export const EVENT_NAME: Record<EventKind, string> = { kettles: 'half-time', cloudburst: 'cloudburst', heat: 'hot spell', pump: 'pump', bedtime: 'bedtime' };

export class EveningRunner {
  readonly state: Evening;
  score: EveningScore | null = null;
  banner: Banner | null;
  onCue: ((cue: Cue) => void) | null = null;
  private readonly carry = { s: 0 };
  private version = 0;
  private key = '';
  private readonly listeners = new Set<() => void>();

  constructor(readonly seed: number, readonly demo = false) {
    this.state = startEvening(seed);
    this.banner = bannerFor(this.state);
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = (): number => this.version;

  /** Called once a frame with the time since the last one. A stalled tab does not cost the player anything. */
  frame(dt: number): void {
    const s = this.state;
    if (s.done) return;
    const lost = s.losses.length;
    if (this.demo) carefulOperator(s);
    advanceEvening(s, Math.min(dt, 0.1), this.carry);
    if (s.losses.length > lost && !s.losses[s.losses.length - 1].byHand) this.onCue?.('lost');
    const banner = bannerFor(s);
    if (banner?.id !== this.banner?.id) {
      if (banner?.tone === 'danger' && !banner.id.startsWith('lost')) this.onCue?.('warn');
      else if (banner?.tone === 'soon') this.onCue?.('event');
      this.banner = banner;
    }
    if (s.done) {
      this.score = scoreEvening(s);
      this.onCue?.(s.trip ? 'trip' : 'win');
    }
    this.publish();
  }

  setFire(fire: number): void {
    if (!this.demo) setFire(this.state, fire);
  }
  sparePump(): void {
    startSparePump(this.state);
    this.publish();
  }
  toggle(i: number): boolean {
    const was = this.state.districts[i].on;
    const ok = toggleDistrict(this.state, i);
    if (ok && !was) this.onCue?.('back');
    this.publish();
    return ok;
  }

  private publish(): void {
    const s = this.state;
    let key = `${s.done ? 1 : 0}${s.pumpOut ? 1 : 0}${s.sparePump ? 1 : 0}${this.banner?.id ?? ''}`;
    for (let i = 0; i < s.districts.length; i++) key += s.districts[i].on ? 'o' : canReconnect(s, i) ? 'r' : 'x';
    if (key === this.key) return;
    this.key = key;
    this.version += 1;
    this.listeners.forEach((f) => f());
  }
}

const BEST_KEY = 'processx.power.best.v1';
/** Best minutes of light per evening, on this device. */
export function readBest(seed: number): number | null {
  try {
    const all = JSON.parse(window.localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>;
    return typeof all[seed] === 'number' ? all[seed] : null;
  } catch {
    return null;
  }
}
/** Returns true when this beats the best so far. */
export function saveBest(seed: number, litMin: number): boolean {
  const before = readBest(seed);
  if (before !== null && before >= litMin) return false;
  try {
    const all = JSON.parse(window.localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>;
    all[seed] = Math.round(litMin * 10) / 10;
    window.localStorage.setItem(BEST_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the score still shows.
  }
  return before !== null;
}
