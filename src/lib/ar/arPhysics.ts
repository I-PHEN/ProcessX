/**
 * Pure deterministic rigid-body settling & live hydraulic-vibration solver for T-101 Tabletop AR.
 * Strictly free of DOM / React / R3F imports so Bun CLI validators run cleanly.
 */

const GRAVITY_MPS2 = 9.81;
const SKID_RESTITUTION = 0.14;
const SWAY_OMEGA = 17.0; // rad/s (~2.7 Hz 1st-mode column cantilever sway)
const SWAY_ZETA = 0.42; // heavily damped steel skid on elastomeric neoprene pads

export interface ArSettleState {
  active: boolean;
  atRest: boolean;
  yOffsetM: number;
  vyMpS: number;
  bounceCount: number;
  padSquash: number;
  swayPitchRad: number;
  swayPitchVel: number;
  swayRollRad: number;
  swayRollVel: number;
  contactShadowScale: number;
  contactShadowOpacity: number;
}

export function createArSettleState(): ArSettleState {
  return {
    active: false,
    atRest: true,
    yOffsetM: 0,
    vyMpS: 0,
    bounceCount: 0,
    padSquash: 0,
    swayPitchRad: 0,
    swayPitchVel: 0,
    swayRollRad: 0,
    swayRollVel: 0,
    contactShadowScale: 1,
    contactShadowOpacity: 0.48,
  };
}

export function triggerArDrop(
  dropHeightM = 0.18,
  lateralVelX = 0,
  lateralVelZ = 0,
): ArSettleState {
  const y0 = Math.max(0, dropHeightM);
  return {
    active: true,
    atRest: false,
    yOffsetM: y0,
    vyMpS: 0,
    bounceCount: 0,
    padSquash: 0,
    swayPitchRad: 0,
    swayPitchVel: Math.max(-1.2, Math.min(1.2, lateralVelZ * 0.4)),
    swayRollRad: 0,
    swayRollVel: Math.max(-1.2, Math.min(1.2, -lateralVelX * 0.4)),
    contactShadowScale: 1 + y0 * 1.4,
    contactShadowOpacity: 0.48 / (1 + y0 * 11),
  };
}

/** Excites subtle damped column sway when sliding the skid across the horizontal desk plane. */
export function nudgeArSlideSway(state: ArSettleState, dvx: number, dvz: number): void {
  if (!state.active) return;
  const maxImp = 0.8;
  const impRoll = Math.max(-maxImp, Math.min(maxImp, -dvx * 2.2));
  const impPitch = Math.max(-maxImp, Math.min(maxImp, dvz * 2.2));
  state.swayRollVel = Math.max(-1.8, Math.min(1.8, state.swayRollVel + impRoll));
  state.swayPitchVel = Math.max(-1.8, Math.min(1.8, state.swayPitchVel + impPitch));
  if (Math.hypot(impRoll, impPitch) > 0.01) {
    state.atRest = false;
  }
}

export function stepArSettlePhysics(
  state: ArSettleState,
  dtS: number,
): { impacted: boolean; impactIntensity: number } {
  if (!state.active) return { impacted: false, impactIntensity: 0 };
  const dt = Math.min(0.05, Math.max(0, dtS));
  if (dt === 0) return { impacted: false, impactIntensity: 0 };

  let impacted = false;
  let impactIntensity = 0;

  if (state.yOffsetM > 0 || state.vyMpS !== 0) {
    state.vyMpS -= GRAVITY_MPS2 * dt;
    state.yOffsetM += state.vyMpS * dt;

    if (state.yOffsetM <= 0) {
      const impactSpeed = Math.abs(state.vyMpS);
      state.yOffsetM = 0;

      if (state.bounceCount === 0 && impactSpeed > 0.35) {
        impacted = true;
        impactIntensity = Math.min(1, impactSpeed / 1.9);
        state.vyMpS = impactSpeed * SKID_RESTITUTION;
        state.bounceCount = 1;
        state.padSquash = 1;
        state.swayPitchVel += 0.55 * impactIntensity;
        state.swayRollVel += 0.28 * impactIntensity;
      } else {
        state.vyMpS = 0;
        if (impactSpeed > 0.12) {
          state.padSquash = Math.max(state.padSquash, Math.min(0.5, impactSpeed / 1.2));
        }
      }
    }
  }

  // 2nd-order damped cantilever sway oscillator
  const k = SWAY_OMEGA * SWAY_OMEGA;
  const c = 2 * SWAY_ZETA * SWAY_OMEGA;

  const pitchAcc = -k * state.swayPitchRad - c * state.swayPitchVel;
  state.swayPitchVel += pitchAcc * dt;
  state.swayPitchRad += state.swayPitchVel * dt;

  const rollAcc = -k * state.swayRollRad - c * state.swayRollVel;
  state.swayRollVel += rollAcc * dt;
  state.swayRollRad += state.swayRollVel * dt;

  state.padSquash *= Math.exp(-dt * 14);
  if (state.padSquash < 0.002) state.padSquash = 0;

  if (
    state.yOffsetM === 0 &&
    state.vyMpS === 0 &&
    state.padSquash === 0 &&
    Math.hypot(state.swayPitchRad, state.swayRollRad) < 0.0004 &&
    Math.hypot(state.swayPitchVel, state.swayRollVel) < 0.002
  ) {
    state.swayPitchRad = 0;
    state.swayPitchVel = 0;
    state.swayRollRad = 0;
    state.swayRollVel = 0;
    state.atRest = true;
  } else {
    state.atRest = false;
  }

  state.contactShadowScale = 1 + state.yOffsetM * 1.4;
  state.contactShadowOpacity = 0.48 / (1 + state.yOffsetM * 11);

  return { impacted, impactIntensity };
}

/** Deterministic multi-harmonic chug vibration transmitted through the column skid during flooding. */
export function computeArHydraulicVibration(
  elapsedS: number,
  floodFrac: number,
  downcomerBackupFrac: number,
): { dxM: number; dzM: number; rollRad: number; pitchRad: number } {
  const sev = Math.max(0, Math.min(1, (Math.max(floodFrac, downcomerBackupFrac) - 0.8) / 0.25));
  if (sev <= 0) {
    return { dxM: 0, dzM: 0, rollRad: 0, pitchRad: 0 };
  }

  const w1 = elapsedS * Math.PI * 2 * 2.9;
  const w2 = elapsedS * Math.PI * 2 * 6.7;
  const w3 = elapsedS * Math.PI * 2 * 13.3;

  const chug = 0.55 * Math.sin(w1) + 0.3 * Math.sin(w2 + 0.8) + 0.15 * Math.sin(w3 + 1.9);
  const cross = 0.5 * Math.cos(w1 * 0.93 + 0.5) + 0.35 * Math.sin(w2 * 1.07 + 2.1) + 0.15 * Math.cos(w3);

  return {
    dxM: chug * 0.0014 * sev,
    dzM: cross * 0.0012 * sev,
    rollRad: chug * 0.0032 * sev,
    pitchRad: cross * 0.0026 * sev,
  };
}
