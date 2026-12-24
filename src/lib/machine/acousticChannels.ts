/**
 * Universal acoustic channel abstraction bridging any MachineBlockSpec into the
 * existing zero-asset PhysicsAudioEngine synthesizer with zero Web Audio graph duplication.
 *
 * Strictly pure TypeScript (no DOM / Web Audio / React imports).
 */

import {
  type PhysicsAudioAlertLevel,
  type PhysicsSoundParams,
  SILENT_PHYSICS_AUDIO,
} from '@/lib/audio/physicsAudioParams';

export interface UniversalAcousticChannels {
  /** Rotating shaft/impeller hum (pumps, compressors, blowers, centrifuges). */
  rotational?: {
    shaftHz: number;
    bladePassHz?: number;
    gain: number;
  };
  /** Turbulent liquid/gas rush through valves, tubes, or headers (0..1 normalized). */
  flowTurbulence?: number;
  /** Bubble-implosion gravel/crackle (cavitation, flash suction starvations; 0..1). */
  cavitationGravel?: number;
  /** Steady vapor/gas velocity hiss (columns, flash drums, boilers; 0..1). */
  vaporHiss?: number;
  /** Rhythmic slugging / surge / flooding pulsation. */
  pulsationChug?: {
    rateHz: number;
    gain: number;
  };
  /** Low-flow liquid weeping / trickling (0..1). */
  liquidDrip?: number;
  /** Heavy low-frequency mechanical rumble (agitators, decanters, compressors). */
  mechanicalRumble?: {
    hz: number;
    gain: number;
  };
  /** Boiling / runaway low-frequency rumble (0..1). */
  thermalBoil?: number;
  /** Relief valve / PSV choked-flow whistle & jet. */
  reliefShriek?: {
    pitchHz: number;
    gain: number;
  };
  /** Compressor surge: one heavy blow each time the gas turns back. */
  surgeThump?: {
    rateHz: number;
    gain: number;
  };
  /** Whine of a fast rotor. Give a pitch a person can stand: a real blade-pass note is far higher. */
  rotorWhine?: {
    hz: number;
    gain: number;
  };
  alertLevel: PhysicsAudioAlertLevel;
  activeSignature: string;
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Deterministically maps universal industrial acoustic channels into the clamped
 * parameter envelope consumed by PhysicsAudioEngine.
 */
export function universalChannelsToPhysicsAudio(
  ch: UniversalAcousticChannels,
): PhysicsSoundParams {
  const motorHumHz = ch.rotational ? clamp(ch.rotational.shaftHz, 14, 90) : SILENT_PHYSICS_AUDIO.motorHumHz;
  const bladePassHz = ch.rotational
    ? clamp(ch.rotational.bladePassHz ?? ch.rotational.shaftHz * 6, 60, 520)
    : SILENT_PHYSICS_AUDIO.bladePassHz;
  const motorHumGain = ch.rotational ? clamp(ch.rotational.gain, 0, 0.3) : 0;

  const flowWhooshGain = clamp((ch.flowTurbulence ?? 0) * 0.18, 0, 0.18);
  const cavitationIntensity = clamp(ch.cavitationGravel ?? 0, 0, 1);
  const vaporHissGain = clamp((ch.vaporHiss ?? 0) * 0.16, 0, 0.16);

  const floodChugRateHz = ch.pulsationChug
    ? clamp(ch.pulsationChug.rateHz, 0.8, 5.0)
    : SILENT_PHYSICS_AUDIO.floodChugRateHz;
  const floodChugGain = ch.pulsationChug ? clamp(ch.pulsationChug.gain, 0, 0.34) : 0;
  const weepDripGain = clamp((ch.liquidDrip ?? 0) * 0.14, 0, 0.14);

  const agitatorRumbleHz = ch.mechanicalRumble
    ? clamp(ch.mechanicalRumble.hz, 16, 80)
    : SILENT_PHYSICS_AUDIO.agitatorRumbleHz;
  const agitatorGain = ch.mechanicalRumble ? clamp(ch.mechanicalRumble.gain, 0, 0.18) : 0;

  const thermalBoilGain = clamp((ch.thermalBoil ?? 0) * 0.34, 0, 0.34);
  const psvShriekGain = ch.reliefShriek ? clamp(ch.reliefShriek.gain, 0, 0.4) : 0;
  const psvPitchHz = ch.reliefShriek
    ? clamp(ch.reliefShriek.pitchHz, 1200, 3600)
    : SILENT_PHYSICS_AUDIO.psvPitchHz;

  const thumpRateHz = ch.surgeThump ? clamp(ch.surgeThump.rateHz, 0.4, 4) : SILENT_PHYSICS_AUDIO.thumpRateHz;
  const thumpGain = ch.surgeThump ? clamp(ch.surgeThump.gain, 0, 0.34) : 0;
  const whineHz = ch.rotorWhine ? clamp(ch.rotorWhine.hz, 300, 1400) : SILENT_PHYSICS_AUDIO.whineHz;
  const whineGain = ch.rotorWhine ? clamp(ch.rotorWhine.gain, 0, 0.12) : 0;

  return {
    motorHumHz,
    bladePassHz,
    motorHumGain,
    flowWhooshGain,
    cavitationIntensity,
    vaporHissGain,
    floodChugRateHz,
    floodChugGain,
    weepDripGain,
    agitatorRumbleHz,
    agitatorGain,
    thermalBoilGain,
    psvShriekGain,
    psvPitchHz,
    thumpRateHz,
    thumpGain,
    whineHz,
    whineGain,
    alertLevel: ch.alertLevel,
    activeSignature: ch.activeSignature || 'Quiet',
  };
}
