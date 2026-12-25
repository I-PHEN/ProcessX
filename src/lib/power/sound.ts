/**
 * The station's sound, made on the spot with Web Audio: a hum whose pitch is the grid's own frequency, the fire, the
 * relief valve, and small signals for what happens in the city. No files. Starts on the player's first tap.
 */
import type { Cue } from './runner';

const KEY = 'processx.power.muted';
export const readMuted = (): boolean => {
  try { return window.localStorage.getItem(KEY) === '1'; } catch { return false; }
};

export class PowerSound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private hum: OscillatorNode[] = [];
  private humGain!: GainNode;
  private fireGain!: GainNode;
  private hissGain!: GainNode;
  private muted: boolean;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  /** Must be called from a tap or a key. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.humGain.connect(this.master);
    for (const [mult, level] of [[2, 0.5], [4, 0.22], [6, 0.08]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = 50 * mult;
      g.gain.value = level;
      o.connect(g).connect(this.humGain);
      o.start();
      this.hum.push(o);
    }
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 7;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 16807) % 2147483647;
      data[i] = (seed / 2147483647) * 2 - 1;
    }
    const band = (type: BiquadFilterType, hz: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      return g;
    };
    this.fireGain = band('lowpass', 210, 0.4);
    this.hissGain = band('highpass', 2600, 0.5);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    try { window.localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* not kept */ }
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  /** A few times a second is enough: the audio clock smooths between. The pitch leans four times harder than the grid. */
  update(hz: number, spin: number, heat: number, relief: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const f = spin < 0.9 ? 50 * spin : 50 + (hz - 50) * 4;
    this.hum.forEach((o, i) => o.frequency.setTargetAtTime(Math.max(8, f * [2, 4, 6][i]), t, 0.08));
    this.humGain.gain.setTargetAtTime(0.1 * Math.min(1, spin), t, 0.2);
    this.fireGain.gain.setTargetAtTime(0.05 + 0.26 * Math.min(1.1, heat), t, 0.15);
    this.hissGain.gain.setTargetAtTime(relief > 0 ? 0.13 : 0, t, relief > 0 ? 0.05 : 0.4);
  }

  quiet(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of [this.humGain, this.fireGain, this.hissGain]) g.gain.setTargetAtTime(0, t, 0.5);
  }

  cue(c: Cue): void {
    const notes: Record<Cue, Array<[number, number, number, OscillatorType, number]>> = {
      // frequency, start, length, shape, level
      event: [[660, 0, 0.12, 'sine', 0.1], [880, 0.1, 0.16, 'sine', 0.1]],
      warn: [[740, 0, 0.1, 'square', 0.05], [740, 0.16, 0.1, 'square', 0.05]],
      lost: [[150, 0, 0.34, 'triangle', 0.4], [75, 0.03, 0.5, 'sine', 0.4]],
      back: [[392, 0, 0.12, 'sine', 0.12], [587, 0.08, 0.2, 'sine', 0.12]],
      trip: [[196, 0, 1.6, 'sawtooth', 0.09], [98, 0, 2.2, 'triangle', 0.28]],
      win: [[523, 0, 0.24, 'sine', 0.13], [659, 0.14, 0.24, 'sine', 0.13], [784, 0.28, 0.5, 'sine', 0.13], [1047, 0.42, 0.7, 'sine', 0.1]],
    };
    const ctx = this.ctx;
    if (!ctx) return;
    for (const [hz, at, len, type, level] of notes[c]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const t = ctx.currentTime + at;
      o.type = type;
      o.frequency.setValueAtTime(hz, t);
      if (c === 'trip' || c === 'lost') o.frequency.exponentialRampToValueAtTime(hz * 0.35, t + len);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(level, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, t + len);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + len + 0.05);
    }
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }
}
