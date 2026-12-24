/**
 * Pure deterministic solver-to-audio parameter mappers for ProcessX.
 *
 * Kept strictly free of DOM / Web Audio / React imports so headless Bun tests
 * can verify acoustic mappings directly against live physics solvers.
 */

import type { CstrResult } from '@/lib/cstr/schema';
import type { DistillationResult } from '@/lib/distillation/schema';
import type { PlantFocusId, PlantResult } from '@/lib/plant/schema';
import type { PumpResult } from '@/lib/pump/schema';

export type PhysicsAudioAlertLevel = 'calm' | 'caution' | 'alarm';

export interface PhysicsSoundParams {
  /** Fundamental shaft frequency for pump/motor hum (Hz). */
  motorHumHz: number;
  /** Blade-pass harmonic frequency (Hz, ~6x shaft speed). */
  bladePassHz: number;
  /** Smooth electric motor + casing hum level (0..0.30). */
  motorHumGain: number;
  /** Pipe turbulent flow / valve throttling rush (0..0.18). */
  flowWhooshGain: number;
  /** Cavitation bubble-implosion gravel/marble crackle intensity (0..1). */
  cavitationIntensity: number;

  /** Steady sieve-tray vapor hiss (0..0.16). */
  vaporHissGain: number;
  /** Rhythmic tray flooding liquid-slugging chug rate (Hz). */
  floodChugRateHz: number;
  /** Flooding low-mid chug body amplitude (0..0.34). */
  floodChugGain: number;
  /** Low-vapor tray weeping trickle intensity (0..0.14). */
  weepDripGain: number;

  /** Reactor agitator mechanical rumble frequency (Hz). */
  agitatorRumbleHz: number;
  /** Reactor agitator mechanical hum level (0..0.18). */
  agitatorGain: number;
  /** Thermal runaway / nucleate boiling low rumble (0..0.34). */
  thermalBoilGain: number;
  /** PSV-100 choked-flow relief shriek & discharge jet level (0..0.40). */
  psvShriekGain: number;
  /** PSV-100 resonant whistle pitch (Hz, tracks overpressure). */
  psvPitchHz: number;

  /** Compressor surge: heavy blows, one for each time the gas turns back (Hz, 0..0.34). */
  thumpRateHz: number;
  thumpGain: number;
  /** Fast-rotor whine that follows shaft speed (Hz, 0..0.12). */
  whineHz: number;
  whineGain: number;

  /** Acoustic severity for header UI cue. */
  alertLevel: PhysicsAudioAlertLevel;
  /** Short plain-English description of what the user is hearing. */
  activeSignature: string;
}

export const SILENT_PHYSICS_AUDIO: PhysicsSoundParams = {
  motorHumHz: 48,
  bladePassHz: 288,
  motorHumGain: 0,
  flowWhooshGain: 0,
  cavitationIntensity: 0,
  vaporHissGain: 0,
  floodChugRateHz: 1.5,
  floodChugGain: 0,
  weepDripGain: 0,
  agitatorRumbleHz: 32,
  agitatorGain: 0,
  thermalBoilGain: 0,
  psvShriekGain: 0,
  psvPitchHz: 1950,
  thumpRateHz: 1,
  thumpGain: 0,
  whineHz: 800,
  whineGain: 0,
  alertLevel: 'calm',
  activeSignature: 'Quiet',
};

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-9, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Maps live P-100 Centrifugal Pump physics to motor hum, valve rush, and
 * unmistakable cavitation gravel/marble crackle.
 */
export function pumpResultToAudioParams(result: PumpResult): PhysicsSoundParams {
  const rpm = clamp(result.inputs.speedRpm, 0, 4000);
  const shaftHz = clamp(rpm / 60, 14, 72);
  const bladePassHz = clamp(shaftHz * 6, 84, 430);
  const speedFrac = clamp(rpm / 2950, 0, 1.3);
  const powerFrac = clamp(result.electricalPowerKW / 12, 0.15, 1.3);

  const flowFrac = clamp(result.flowM3h / 180, 0, 1.25);
  const valvePinch = clamp(1 - result.inputs.valveOpeningPct / 100, 0, 1);
  const deadheadBump = result.region === 'deadhead' ? 0.08 : 0;
  const reverseBump = result.inputs.reverseRotation ? 0.05 : 0;

  const motorHumGain =
    rpm < 50 ? 0 : clamp(0.06 + 0.12 * speedFrac * (0.65 + 0.35 * powerFrac) + deadheadBump + reverseBump, 0, 0.28);

  const flowWhooshGain =
    rpm < 50
      ? 0
      : clamp(0.03 + 0.08 * flowFrac + 0.07 * valvePinch * Math.min(1, flowFrac + 0.25), 0, 0.17);

  // Cavitation gravel: driven straight from solver cavitationIntensity, with minor rumble on gas binding
  const gasCrack = result.inputs.gasVolPct > 2 ? clamp((result.inputs.gasVolPct - 2) / 14, 0, 0.35) : 0;
  const rawCav = rpm < 150 ? 0 : clamp(Math.max(result.cavitationIntensity, gasCrack * 0.7), 0, 1);
  const cavitationIntensity = rawCav < 0.02 ? 0 : rawCav;

  let alertLevel: PhysicsAudioAlertLevel = 'calm';
  let activeSignature = `P-100 steady hum (${Math.round(rpm)} RPM)`;
  if (result.cavitation === 'breakdown' || result.cavitation === 'cavitating' || cavitationIntensity >= 0.35) {
    alertLevel = 'alarm';
    activeSignature =
      result.cavitation === 'breakdown'
        ? 'P-100 severe cavitation breakdown (gravel roar)'
        : 'P-100 cavitation gravel & impeller crackle';
  } else if (result.cavitation === 'incipient' || cavitationIntensity >= 0.1) {
    alertLevel = 'caution';
    activeSignature = 'P-100 incipient cavitation ticks';
  } else if (result.region === 'deadhead') {
    alertLevel = 'alarm';
    activeSignature = 'P-100 deadhead recirculation strain';
  } else if (result.inputs.reverseRotation) {
    alertLevel = 'alarm';
    activeSignature = 'P-100 reverse-rotation impeller churn';
  } else if (valvePinch >= 0.65 && flowFrac > 0.1) {
    alertLevel = 'caution';
    activeSignature = 'P-100 throttled discharge valve hiss';
  }

  return {
    ...SILENT_PHYSICS_AUDIO,
    motorHumHz: shaftHz,
    bladePassHz,
    motorHumGain,
    flowWhooshGain,
    cavitationIntensity,
    alertLevel,
    activeSignature,
  };
}

/**
 * Maps live T-101 Distillation Column hydraulics to steady sieve-tray vapor hiss,
 * rhythmic tray-flooding chug/gurgle, or low-vapor weeping trickle.
 */
export function distillationResultToAudioParams(result: DistillationResult): PhysicsSoundParams {
  const floodFrac = Math.max(
    result.hydraulics.maxJetFloodFrac,
    result.hydraulics.maxDowncomerBackupFrac * 0.92,
  );
  const dutyFrac = clamp(result.QrMW / 3.2, 0.15, 1.4);

  const vaporHissGain = clamp(0.04 + 0.08 * dutyFrac + 0.04 * clamp(floodFrac, 0, 1.2), 0, 0.16);
  const floodRamp = smoothstep(0.68, 1.05, floodFrac);
  const floodChugGain = clamp(floodRamp * 0.33, 0, 0.34);
  const floodChugRateHz = clamp(1.3 + floodRamp * 3.1, 1.3, 4.6);

  const weeping = result.hydraulics.regime === 'weeping';
  const dumping = result.hydraulics.regime === 'dumping';
  const weepDripGain =
    weeping || dumping
      ? clamp(
          (dumping ? 0.09 : 0.06) + clamp(result.hydraulics.maxWeepRatio - 1, 0, 2.5) * 0.03,
          0.05,
          0.14,
        )
      : 0;

  let alertLevel: PhysicsAudioAlertLevel = 'calm';
  let activeSignature = `T-101 steady vapor flow (${Math.round(floodFrac * 100)}% flood)`;
  if (
    result.hydraulics.regime === 'flooding' ||
    result.hydraulics.regime === 'downcomer_flood' ||
    floodFrac >= 0.85
  ) {
    alertLevel = 'alarm';
    activeSignature =
      result.hydraulics.regime === 'downcomer_flood'
        ? 'T-101 downcomer backup & tray lugging'
        : 'T-101 tray flooding chug & liquid slugging';
  } else if (dumping) {
    alertLevel = 'alarm';
    activeSignature = 'T-101 tray dumping rain (low vapor velocity)';
  } else if (result.hydraulics.regime === 'near_flood' || floodFrac >= 0.75) {
    alertLevel = 'caution';
    activeSignature = 'T-101 approaching tray flooding';
  } else if (weeping) {
    alertLevel = 'caution';
    activeSignature = 'T-101 tray weeping trickle';
  }

  return {
    ...SILENT_PHYSICS_AUDIO,
    vaporHissGain,
    floodChugRateHz,
    floodChugGain,
    weepDripGain,
    alertLevel,
    activeSignature,
  };
}

/**
 * Maps live R-100 Jacketed CSTR thermodynamics and safety state to agitator rumble,
 * runaway boiling intensity, and PSV-100 choked-flow relief shriek.
 */
export function cstrResultToAudioParams(result: CstrResult): PhysicsSoundParams {
  const rpm = clamp(result.actualRpm, 0, 260);
  const agitatorRumbleHz = clamp(22 + (rpm / 240) * 44, 22, 68);
  const agitatorGain = rpm < 5 ? 0 : clamp(0.04 + (rpm / 240) * 0.12, 0, 0.16);

  // Boiling / thermal runaway rumble starts building past ~80 °C and intensifies into boiling/runaway
  const tempRamp = smoothstep(78, 128, result.tempC);
  const evapBoost = clamp(result.safety.qEvapKW / 1200, 0, 0.25);
  const regimeBoost =
    result.safety.regime === 'relief_venting' || result.safety.regime === 'boiling'
      ? 0.12
      : result.safety.regime === 'runaway'
        ? 0.08
        : 0;
  const thermalBoilGain = clamp(tempRamp * 0.24 + evapBoost * 0.35 + regimeBoost, 0, 0.34);

  const psvLift = clamp(result.safety.psvLiftFrac, 0, 1);
  const psvShriekGain = psvLift > 0.01 ? clamp(0.11 + psvLift * 0.28, 0, 0.4) : 0;
  const overPressure = clamp(result.safety.vesselPressureBar - 3.6, 0, 1.6);
  // Keep whistle below harsh 3-4 kHz ear-canal resonance while sounding unmistakably pressurized
  const psvPitchHz = clamp(1850 + overPressure * 420 + psvLift * 180, 1800, 2650);

  let alertLevel: PhysicsAudioAlertLevel = 'calm';
  let activeSignature =
    rpm < 5
      ? 'R-100 agitator tripped (no mixing)'
      : `R-100 steady agitation (${Math.round(result.tempC)} °C)`;

  if (psvLift > 0.01 || result.safety.regime === 'relief_venting') {
    alertLevel = 'alarm';
    activeSignature = `R-100 PSV-100 relief shriek (${result.safety.vesselPressureBar.toFixed(2)} bar)`;
  } else if (result.safety.regime === 'boiling' || result.safety.regime === 'runaway') {
    alertLevel = 'alarm';
    activeSignature = `R-100 thermal runaway & boiling rumble (${Math.round(result.tempC)} °C)`;
  } else if (rpm < 5) {
    alertLevel = 'alarm';
    activeSignature = 'R-100 agitator trip (silence / hot-spot risk)';
  } else if (result.safety.regime === 'elevated' || result.tempC >= 82) {
    alertLevel = 'caution';
    activeSignature = `R-100 rising thermal rumble (${Math.round(result.tempC)} °C)`;
  }

  return {
    ...SILENT_PHYSICS_AUDIO,
    agitatorRumbleHz,
    agitatorGain,
    thermalBoilGain,
    psvShriekGain,
    psvPitchHz,
    alertLevel,
    activeSignature,
  };
}

/**
 * Maps the Connected PG Plant train (R-100 -> E-100 -> V-102 -> T-101) into a
 * spatialized mix weighted toward the currently focused unit, while letting active
 * plant alarms (PSV relief, runaway, column flooding) always remain audible.
 */
export function plantResultToAudioParams(
  result: PlantResult,
  focusedUnit: PlantFocusId = 'overview',
): PhysicsSoundParams {
  const rAudio = cstrResultToAudioParams(result.r100);

  const tFlood = Math.max(result.t101.maxFloodFrac, result.t101.downcomerBackupFrac * 0.9);
  const tFloodRamp = smoothstep(0.7, 1.02, tFlood);
  const tVaporHiss = clamp(0.035 + 0.075 * clamp(result.t101.qrKW / 2200, 0.2, 1.4), 0, 0.14);
  const tFloodChug = clamp(tFloodRamp * 0.32, 0, 0.33);
  const tFloodRate = clamp(1.35 + tFloodRamp * 3.0, 1.35, 4.5);
  const tWeep = result.t101.hydraulicRegime === 'weeping' ? 0.08 : 0;

  // Focus weights: bring focused unit forward without muting upstream/downstream alarms
  const rBaseWeight = focusedUnit === 'r100' ? 1.0 : focusedUnit === 't101' ? 0.4 : 0.78;
  const tBaseWeight = focusedUnit === 't101' ? 1.0 : focusedUnit === 'r100' ? 0.4 : 0.78;
  const rAlarmWeight = rAudio.alertLevel === 'alarm' ? Math.max(rBaseWeight, 0.88) : rBaseWeight;
  const tAlarmWeight = tFlood >= 0.85 ? Math.max(tBaseWeight, 0.85) : tBaseWeight;

  // Gentle E-100 / transfer pipe rush when focused on E-100 or overview
  const flowWhooshGain = focusedUnit === 'e100' ? 0.085 : 0.04;

  const psvActive = rAudio.psvShriekGain > 0.05;
  const rHot = result.r100.safety.regime === 'runaway' || result.r100.safety.regime === 'boiling';
  const tFlooding =
    result.t101.hydraulicRegime === 'jet_flooding' ||
    result.t101.hydraulicRegime === 'downcomer_flooding' ||
    tFlood >= 0.85;

  let alertLevel: PhysicsAudioAlertLevel = 'calm';
  let activeSignature = 'PG Train steady plant hum';
  if (psvActive && tFlooding) {
    alertLevel = 'alarm';
    activeSignature = 'Cascade alarm: R-100 PSV shriek + T-101 flooding';
  } else if (psvActive) {
    alertLevel = 'alarm';
    activeSignature = `R-100 PSV-100 relief shriek (${result.r100.safety.vesselPressureBar.toFixed(2)} bar)`;
  } else if (tFlooding) {
    alertLevel = 'alarm';
    activeSignature = `T-101 tray flooding chug (${Math.round(tFlood * 100)}% flood)`;
  } else if (rHot) {
    alertLevel = 'alarm';
    activeSignature = `R-100 thermal runaway rumble (${Math.round(result.r100.tempC)} °C)`;
  } else if (result.overallStatus === 'warning' || tFlood >= 0.76 || rAudio.alertLevel === 'caution') {
    alertLevel = 'caution';
    activeSignature =
      tFlood >= 0.76
        ? `T-101 rising flood (${Math.round(tFlood * 100)}%)`
        : `Plant caution · R-100 ${Math.round(result.r100.tempC)} °C`;
  }

  return {
    ...SILENT_PHYSICS_AUDIO,
    motorHumHz: 49,
    bladePassHz: 294,
    motorHumGain: focusedUnit === 'overview' ? 0.035 : 0.02,
    flowWhooshGain,
    cavitationIntensity: 0,
    vaporHissGain: clamp(tVaporHiss * tBaseWeight, 0, 0.16),
    floodChugRateHz: tFloodRate,
    floodChugGain: clamp(tFloodChug * tAlarmWeight, 0, 0.34),
    weepDripGain: clamp(tWeep * tBaseWeight, 0, 0.14),
    agitatorRumbleHz: rAudio.agitatorRumbleHz,
    agitatorGain: clamp(rAudio.agitatorGain * rBaseWeight, 0, 0.18),
    thermalBoilGain: clamp(rAudio.thermalBoilGain * rAlarmWeight, 0, 0.34),
    psvShriekGain: clamp(rAudio.psvShriekGain * rAlarmWeight, 0, 0.4),
    psvPitchHz: rAudio.psvPitchHz,
    alertLevel,
    activeSignature,
  };
}
