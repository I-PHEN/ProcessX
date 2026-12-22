'use client';

/**
 * Zero-asset Web Audio procedural physics synthesizer for ProcessX.
 *
 * - Runs completely offline on the browser's dedicated audio thread (0 GPU draw calls,
 *   0 KB audio files, 0 React re-renders).
 * - Smoothly interpolates every physical sound parameter via `setTargetAtTime`.
 * - Auto-ducks (-13 dB) whenever Gibbs speaks via `gibbsVoice.subscribeSpeaking()`.
 * - Auto-mutes when the browser tab is hidden and cleans up smoothly when disabled.
 */

import { gibbsVoice } from './gibbsVoice';
import { SILENT_PHYSICS_AUDIO, type PhysicsSoundParams } from './physicsAudioParams';

interface AudioGraph {
  ctx: AudioContext;
  masterGain: GainNode;
  duckGain: GainNode;
  whiteBuffer: AudioBuffer;

  // Pump motor hum + blade-pass + flow rush
  motorOsc: OscillatorNode;
  bladeOsc: OscillatorNode;
  motorGain: GainNode;
  flowGain: GainNode;

  // Column vapor hiss + rhythmic flooding chug
  vaporGain: GainNode;
  floodFilter: BiquadFilterNode;
  floodGain: GainNode;
  floodLfo: OscillatorNode;
  floodLfoGain: GainNode;
  floodFilterLfoGain: GainNode;

  // Reactor agitator + thermal boiling rumble + PSV relief shriek
  agitatorOsc: OscillatorNode;
  agitatorGain: GainNode;
  boilFilter: BiquadFilterNode;
  boilGain: GainNode;
  psvJetGain: GainNode;
  psvWhistleOsc: OscillatorNode;
  psvWhistleGain: GainNode;

  // Impulse bus for cavitation gravel & weeping drips
  impulseBus: GainNode;
}

const STORAGE_KEY = 'processx_physics_audio_v1';
const MASTER_VOLUME = 0.42;
const DUCK_GAIN = 0.22;
const TIME_CONST = 0.08;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function createNoiseBuffers(ctx: AudioContext): { white: AudioBuffer; brown: AudioBuffer } {
  const seconds = 3;
  const length = Math.floor(ctx.sampleRate * seconds);
  const white = ctx.createBuffer(1, length, ctx.sampleRate);
  const brown = ctx.createBuffer(1, length, ctx.sampleRate);
  const wData = white.getChannelData(0);
  const bData = brown.getChannelData(0);

  let lastOut = 0;
  for (let i = 0; i < length; i++) {
    const r = Math.random() * 2 - 1;
    wData[i] = r;
    lastOut = (lastOut + 0.04 * r) / 1.04;
    bData[i] = Math.max(-1, Math.min(1, lastOut * 3.2));
  }
  return { white, brown };
}

class PhysicsAudioEngine {
  private graph: AudioGraph | null = null;
  private enabled = false;
  private tabHidden = false;
  private currentParams: PhysicsSoundParams = SILENT_PHYSICS_AUDIO;
  private activeSubscribers = 0;
  private impulseTimer: number | null = null;
  private visibilityBound = false;
  private listeners = new Set<() => void>();

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.enabled = window.localStorage.getItem(STORAGE_KEY) === '1';
      } catch {
        this.enabled = false;
      }
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  subscribeEnabled(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private notifyEnabled(): void {
    this.listeners.forEach((cb) => cb());
  }

  /** Register an active lab/plant screen; fades to silence when the last arena unmounts. */
  mountScene(): () => void {
    this.activeSubscribers++;
    this.bindGlobalListeners();
    if (this.enabled) {
      this.ensureGraphAndResume(false);
    }
    return () => {
      this.activeSubscribers = Math.max(0, this.activeSubscribers - 1);
      if (this.activeSubscribers === 0) {
        this.currentParams = SILENT_PHYSICS_AUDIO;
        this.applyMasterState();
        this.stopImpulseLoop();
      }
    };
  }

  /** User-initiated toggle from the header sound button. */
  setEnabled(next: boolean): void {
    this.enabled = next;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage restrictions
      }
    }
    this.notifyEnabled();

    if (next) {
      this.bindGlobalListeners();
      this.ensureGraphAndResume(true);
      this.applyParams(this.currentParams);
      this.applyMasterState();
      this.syncImpulseLoop();
    } else {
      this.applyMasterState();
      this.stopImpulseLoop();
    }
  }

  toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  /** Called whenever a user gesture happens so a persisted 'enabled' session unlocks cleanly. */
  unlockFromGesture(): void {
    if (!this.enabled || this.activeSubscribers === 0) return;
    this.ensureGraphAndResume(true);
    this.applyParams(this.currentParams);
    this.applyMasterState();
    this.syncImpulseLoop();
  }

  updateParams(params: PhysicsSoundParams): void {
    this.currentParams = params;
    if (!this.enabled || this.activeSubscribers === 0) return;
    if (!this.graph) {
      this.ensureGraphAndResume(false);
    }
    this.applyParams(params);
    this.syncImpulseLoop();
  }

  private bindGlobalListeners(): void {
    if (typeof window === 'undefined' || this.visibilityBound) return;
    this.visibilityBound = true;

    this.tabHidden = document.visibilityState === 'hidden';
    document.addEventListener('visibilitychange', () => {
      this.tabHidden = document.visibilityState === 'hidden';
      this.applyMasterState();
      this.syncImpulseLoop();
    });

    gibbsVoice.subscribeSpeaking((speaking) => {
      if (!this.graph) return;
      const now = this.graph.ctx.currentTime;
      const target = speaking ? DUCK_GAIN : 1.0;
      this.graph.duckGain.gain.setTargetAtTime(target, now, speaking ? 0.06 : 0.22);
    });
  }

  private ensureGraphAndResume(fromUserGesture: boolean): void {
    if (!this.graph) {
      const Ctor = getAudioContextCtor();
      if (!Ctor) return;
      try {
        const ctx = new Ctor();
        this.graph = this.buildGraph(ctx);
      } catch {
        return;
      }
    }
    if (this.graph && this.graph.ctx.state === 'suspended' && fromUserGesture) {
      void this.graph.ctx.resume().catch(() => {
        // browser may still require a direct click
      });
    }
  }

  private buildGraph(ctx: AudioContext): AudioGraph {
    const { white, brown } = createNoiseBuffers(ctx);

    // Master bus: scene -> duckGain -> masterGain -> compressor -> destination
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;
    compressor.connect(ctx.destination);

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(compressor);

    const duckGain = ctx.createGain();
    duckGain.gain.value = gibbsVoice.isSpeaking() ? DUCK_GAIN : 1.0;
    duckGain.connect(masterGain);

    // Shared looping noise sources
    const whiteSrc = ctx.createBufferSource();
    whiteSrc.buffer = white;
    whiteSrc.loop = true;

    const brownSrc = ctx.createBufferSource();
    brownSrc.buffer = brown;
    brownSrc.loop = true;

    // 1. Pump Motor Hum + 6-vane Blade Pass
    const motorOsc = ctx.createOscillator();
    motorOsc.type = 'triangle';
    motorOsc.frequency.value = 49;

    const bladeOsc = ctx.createOscillator();
    bladeOsc.type = 'sine';
    bladeOsc.frequency.value = 294;

    const bladeTrim = ctx.createGain();
    bladeTrim.gain.value = 0.35;
    bladeOsc.connect(bladeTrim);

    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 420;
    motorFilter.Q.value = 0.8;

    const motorGain = ctx.createGain();
    motorGain.gain.value = 0;
    motorOsc.connect(motorFilter);
    bladeTrim.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(duckGain);

    // 2. Pipe turbulent flow / valve rush
    const flowFilter = ctx.createBiquadFilter();
    flowFilter.type = 'bandpass';
    flowFilter.frequency.value = 680;
    flowFilter.Q.value = 0.85;
    const flowGain = ctx.createGain();
    flowGain.gain.value = 0;
    whiteSrc.connect(flowFilter);
    flowFilter.connect(flowGain);
    flowGain.connect(duckGain);

    // 3. Column steady sieve-tray vapor hiss
    const vaporFilter = ctx.createBiquadFilter();
    vaporFilter.type = 'bandpass';
    vaporFilter.frequency.value = 1750;
    vaporFilter.Q.value = 0.9;
    const vaporGain = ctx.createGain();
    vaporGain.gain.value = 0;
    whiteSrc.connect(vaporFilter);
    vaporFilter.connect(vaporGain);
    vaporGain.connect(duckGain);

    // 4. Column rhythmic flooding chug / liquid slugging
    const floodFilter = ctx.createBiquadFilter();
    floodFilter.type = 'bandpass';
    floodFilter.frequency.value = 190;
    floodFilter.Q.value = 2.3;

    const floodGain = ctx.createGain();
    floodGain.gain.value = 0;

    const floodLfo = ctx.createOscillator();
    floodLfo.type = 'sine';
    floodLfo.frequency.value = 2.2;

    const floodLfoGain = ctx.createGain();
    floodLfoGain.gain.value = 0;
    floodLfo.connect(floodLfoGain);
    floodLfoGain.connect(floodGain.gain);

    const floodFilterLfoGain = ctx.createGain();
    floodFilterLfoGain.gain.value = 55;
    floodLfo.connect(floodFilterLfoGain);
    floodFilterLfoGain.connect(floodFilter.frequency);

    brownSrc.connect(floodFilter);
    floodFilter.connect(floodGain);
    floodGain.connect(duckGain);

    // 5. Reactor agitator mechanical rumble
    const agitatorOsc = ctx.createOscillator();
    agitatorOsc.type = 'sine';
    agitatorOsc.frequency.value = 34;
    const agitatorGain = ctx.createGain();
    agitatorGain.gain.value = 0;
    agitatorOsc.connect(agitatorGain);
    agitatorGain.connect(duckGain);

    // 6. Reactor thermal runaway / nucleate boiling low rumble
    const boilFilter = ctx.createBiquadFilter();
    boilFilter.type = 'lowpass';
    boilFilter.frequency.value = 280;
    boilFilter.Q.value = 1.6;
    const boilGain = ctx.createGain();
    boilGain.gain.value = 0;
    brownSrc.connect(boilFilter);
    boilFilter.connect(boilGain);
    boilGain.connect(duckGain);

    // 7. PSV-100 choked-flow relief jet + spring-valve whistle
    const psvJetFilter = ctx.createBiquadFilter();
    psvJetFilter.type = 'bandpass';
    psvJetFilter.frequency.value = 3100;
    psvJetFilter.Q.value = 1.6;
    const psvJetGain = ctx.createGain();
    psvJetGain.gain.value = 0;
    whiteSrc.connect(psvJetFilter);
    psvJetFilter.connect(psvJetGain);
    psvJetGain.connect(duckGain);

    const psvWhistleOsc = ctx.createOscillator();
    psvWhistleOsc.type = 'sine';
    psvWhistleOsc.frequency.value = 2500;
    const psvShimmerLfo = ctx.createOscillator();
    psvShimmerLfo.type = 'sine';
    psvShimmerLfo.frequency.value = 19;
    const psvShimmerGain = ctx.createGain();
    psvShimmerGain.gain.value = 22;
    psvShimmerLfo.connect(psvShimmerGain);
    psvShimmerGain.connect(psvWhistleOsc.frequency);

    const psvWhistleGain = ctx.createGain();
    psvWhistleGain.gain.value = 0;
    psvWhistleOsc.connect(psvWhistleGain);
    psvWhistleGain.connect(duckGain);

    // 8. Impulse bus for cavitation marble pops & weeping drips
    const impulseBus = ctx.createGain();
    impulseBus.gain.value = 1.0;
    impulseBus.connect(duckGain);

    whiteSrc.start();
    brownSrc.start();
    motorOsc.start();
    bladeOsc.start();
    floodLfo.start();
    agitatorOsc.start();
    psvWhistleOsc.start();
    psvShimmerLfo.start();

    return {
      ctx,
      masterGain,
      duckGain,
      whiteBuffer: white,
      motorOsc,
      bladeOsc,
      motorGain,
      flowGain,
      vaporGain,
      floodFilter,
      floodGain,
      floodLfo,
      floodLfoGain,
      floodFilterLfoGain,
      agitatorOsc,
      agitatorGain,
      boilFilter,
      boilGain,
      psvJetGain,
      psvWhistleOsc,
      psvWhistleGain,
      impulseBus,
    };
  }

  private applyMasterState(): void {
    if (!this.graph) return;
    const shouldPlay = this.enabled && !this.tabHidden && this.activeSubscribers > 0;
    const now = this.graph.ctx.currentTime;
    this.graph.masterGain.gain.setTargetAtTime(shouldPlay ? MASTER_VOLUME : 0, now, 0.08);
  }

  private applyParams(p: PhysicsSoundParams): void {
    const g = this.graph;
    if (!g) return;
    const now = g.ctx.currentTime;

    g.motorOsc.frequency.setTargetAtTime(p.motorHumHz, now, TIME_CONST);
    g.bladeOsc.frequency.setTargetAtTime(p.bladePassHz, now, TIME_CONST);
    g.motorGain.gain.setTargetAtTime(p.motorHumGain, now, TIME_CONST);
    g.flowGain.gain.setTargetAtTime(p.flowWhooshGain, now, TIME_CONST);

    g.vaporGain.gain.setTargetAtTime(p.vaporHissGain, now, TIME_CONST);
    g.floodLfo.frequency.setTargetAtTime(p.floodChugRateHz, now, TIME_CONST);
    // Keep base gain >= modulation depth so the chug breathes cleanly without inverting phase
    const chugBase = p.floodChugGain * 0.65;
    const chugMod = p.floodChugGain * 0.45;
    g.floodGain.gain.setTargetAtTime(chugBase, now, TIME_CONST);
    g.floodLfoGain.gain.setTargetAtTime(chugMod, now, TIME_CONST);
    g.floodFilter.frequency.setTargetAtTime(165 + p.floodChugGain * 260, now, TIME_CONST);

    g.agitatorOsc.frequency.setTargetAtTime(p.agitatorRumbleHz, now, TIME_CONST);
    g.agitatorGain.gain.setTargetAtTime(p.agitatorGain, now, TIME_CONST);
    g.boilGain.gain.setTargetAtTime(p.thermalBoilGain, now, TIME_CONST);
    g.boilFilter.frequency.setTargetAtTime(220 + p.thermalBoilGain * 750, now, TIME_CONST);

    g.psvJetGain.gain.setTargetAtTime(p.psvShriekGain * 0.72, now, TIME_CONST);
    g.psvWhistleOsc.frequency.setTargetAtTime(p.psvPitchHz, now, TIME_CONST);
    // Keep pure tone restrained so it sounds like an industrial relief whistle, never harsh
    g.psvWhistleGain.gain.setTargetAtTime(p.psvShriekGain * 0.14, now, TIME_CONST);

    this.applyMasterState();
  }

  private needsImpulses(): boolean {
    if (!this.enabled || this.tabHidden || this.activeSubscribers === 0) return false;
    return (
      this.currentParams.cavitationIntensity > 0.04 ||
      this.currentParams.floodChugGain > 0.08 ||
      this.currentParams.weepDripGain > 0.04 ||
      this.currentParams.thermalBoilGain > 0.14
    );
  }

  private syncImpulseLoop(): void {
    if (!this.needsImpulses()) {
      this.stopImpulseLoop();
      return;
    }
    if (this.impulseTimer !== null || typeof window === 'undefined') return;
    this.impulseTimer = window.setInterval(() => {
      this.emitPhysicsImpulses();
    }, 55);
  }

  private stopImpulseLoop(): void {
    if (this.impulseTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.impulseTimer);
      this.impulseTimer = null;
    }
  }

  /** Schedules crisp micro-transients directly on the Web Audio clock (gravel pops / boil bubbles / drips). */
  private emitPhysicsImpulses(): void {
    const g = this.graph;
    if (!g || g.ctx.state !== 'running') return;
    const p = this.currentParams;
    const now = g.ctx.currentTime;

    // 1. P-100 cavitation gravel / marble implosion bursts
    if (p.cavitationIntensity > 0.04) {
      const intensity = p.cavitationIntensity;
      // Between 0..5 sharp micro-pops per 55 ms window
      const expected = 0.35 + intensity * intensity * 4.2;
      const count = Math.floor(expected) + (Math.random() < expected % 1 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const t = now + Math.random() * 0.052;
        const dur = 0.004 + Math.random() * 0.011;
        const freq = 1350 + Math.random() * 3900;
        const amp = (0.08 + intensity * 0.34) * (0.45 + Math.random() * 0.55);
        this.triggerNoisePop(g, t, dur, freq, 4.2 + Math.random() * 3.5, amp);
      }
    }

    // 2. T-101 heavy tray flooding wet bubble pops
    if (p.floodChugGain > 0.08 && Math.random() < p.floodChugGain * 2.1) {
      const t = now + Math.random() * 0.05;
      const freq = 260 + Math.random() * 360;
      this.triggerBubbleBlip(g, t, freq, freq * 1.45, 0.032, p.floodChugGain * 0.28);
    }

    // 3. T-101 tray weeping sparse liquid drips
    if (p.weepDripGain > 0.04 && Math.random() < p.weepDripGain * 2.2) {
      const t = now + Math.random() * 0.05;
      const freq = 620 + Math.random() * 520;
      this.triggerBubbleBlip(g, t, freq, freq * 1.6, 0.022, p.weepDripGain * 0.32);
    }

    // 4. R-100 vigorous nucleate boiling pops
    if (p.thermalBoilGain > 0.14 && Math.random() < p.thermalBoilGain * 1.8) {
      const t = now + Math.random() * 0.05;
      const freq = 180 + Math.random() * 340;
      this.triggerBubbleBlip(g, t, freq, freq * 1.32, 0.028, p.thermalBoilGain * 0.22);
    }
  }

  private triggerNoisePop(
    g: AudioGraph,
    startTime: number,
    duration: number,
    freq: number,
    q: number,
    peakGain: number,
  ): void {
    const src = g.ctx.createBufferSource();
    src.buffer = g.whiteBuffer;
    const offset = Math.random() * Math.max(0.1, g.whiteBuffer.duration - duration - 0.05);

    const bp = g.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, startTime);
    bp.Q.setValueAtTime(q, startTime);

    const env = g.ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.0012);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(bp);
    bp.connect(env);
    env.connect(g.impulseBus);

    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      env.disconnect();
    };
    src.start(startTime, offset, duration + 0.005);
  }

  private triggerBubbleBlip(
    g: AudioGraph,
    startTime: number,
    startFreq: number,
    endFreq: number,
    duration: number,
    peakGain: number,
  ): void {
    const osc = g.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);

    const env = g.ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(env);
    env.connect(g.impulseBus);

    osc.onended = () => {
      osc.disconnect();
      env.disconnect();
    };
    osc.start(startTime);
    osc.stop(startTime + duration + 0.005);
  }
}

export const physicsAudio = new PhysicsAudioEngine();
