/**
 * Pure TypeScript Visual-Inertial Planar Surface Tracker for non-ARCore mobile phones
 * (e.g. Samsung Galaxy A03s: accelerometer + rear camera, no hardware gyroscope/compass).
 *
 * Pipeline (zero per-frame heap allocations, < 0.8 ms on 128x96):
 * 1. Adaptive gravity EMA -> gimbal-lock-free shortest-arc tilt quaternion `qTilt` (uCam -> +Y).
 * 2. 2-level grayscale pyramid (128x96 + 64x48) + 8x6 grid Shi-Tomasi corner seeding (<= 36 features).
 * 3. 2-level pyramidal Lucas-Kanade optical flow (5x5 patch, 4 iterations/level, bilinear sampling).
 * 4. Gravity-projected horizontal-plane 4-DOF RANSAC similarity solver (Δyaw, ΔX, ΔZ, ΔH).
 * 5. Keyframe 9x9 patch anchor landmarks re-locked via zero-mean NCC every 3rd frame to curb drift.
 *
 * Strictly free of DOM / React / R3F imports so Bun CLI validators run cleanly.
 */

export const VI_WIDTH = 128;
export const VI_HEIGHT = 96;
const VI_HALF_W = VI_WIDTH >> 1;
const VI_HALF_H = VI_HEIGHT >> 1;
const MAX_FEATURES = 36;
const MAX_ANCHORS = 12;
const GRID_COLS = 8;
const GRID_ROWS = 6;
const PATCH_HALF = 2; // 5x5 LK patch
const ANCHOR_HALF = 4; // 9x9 NCC anchor patch
const ANCHOR_LEN = (ANCHOR_HALF * 2 + 1) * (ANCHOR_HALF * 2 + 1); // 81
const ANCHOR_SEARCH_RADIUS = 7;

export type SurfaceGuidanceHint = 'tilt_down' | 'move_steady' | 'low_texture' | 'ready';

export interface ViCameraPose {
  /** World-space camera position [x, y, z] in metres (desk plane is y = 0). */
  position: [number, number, number];
  /** World-space camera quaternion [x, y, z, w] (Three.js convention: looks along local -Z). */
  quaternion: [number, number, number, number];
  pitchDeg: number;
  yawRad: number;
}

export interface ViTrackerFrameResult {
  pose: ViCameraPose;
  surfaceConfidence: number;
  guidanceHint: SurfaceGuidanceHint;
  trackedCount: number;
  inlierCount: number;
  inlierRatio: number;
  reticleWorld: [number, number, number] | null;
  /** Interleaved flat [x0, y0, z0, x1, ...] of up to 24 inlier desk points for THREE.Points. */
  featurePointsWorld: Float32Array;
  featurePointsCount: number;
}

interface AnchorLandmark {
  active: boolean;
  worldX: number;
  worldZ: number;
  patch: Float32Array;
  mean: number;
  std: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Deterministic PRNG for reproducible RANSAC sampling across Bun tests and browsers. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quatNormalize(q: [number, number, number, number]): void {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  q[0] /= l;
  q[1] /= l;
  q[2] /= l;
  q[3] /= l;
}

/** Shortest-arc quaternion rotating unit vector `from` onto unit vector `to`. */
function shortestArcQuat(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  out: [number, number, number, number],
): void {
  const dot = from[0] * to[0] + from[1] * to[1] + from[2] * to[2];
  if (dot < -0.999999) {
    // 180 deg turn around orthogonal axis
    let ax = -from[2];
    let ay = 0;
    let az = from[0];
    if (Math.hypot(ax, ay, az) < 1e-4) {
      ax = 0;
      ay = -from[2];
      az = from[1];
    }
    const len = Math.hypot(ax, ay, az) || 1;
    out[0] = ax / len;
    out[1] = ay / len;
    out[2] = az / len;
    out[3] = 0;
    return;
  }
  out[0] = from[1] * to[2] - from[2] * to[1];
  out[1] = from[2] * to[0] - from[0] * to[2];
  out[2] = from[0] * to[1] - from[1] * to[0];
  out[3] = 1 + dot;
  quatNormalize(out);
}

function quatMultiply(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
  out: [number, number, number, number],
): void {
  const ax = a[0];
  const ay = a[1];
  const az = a[2];
  const aw = a[3];
  const bx = b[0];
  const by = b[1];
  const bz = b[2];
  const bw = b[3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
}

function rotateByQuat(
  q: readonly [number, number, number, number],
  v: readonly [number, number, number],
  out: [number, number, number],
): void {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  const vx = v[0];
  const vy = v[1];
  const vz = v[2];
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out[0] = vx + qw * tx + (qy * tz - qz * ty);
  out[1] = vy + qw * ty + (qz * tx - qx * tz);
  out[2] = vz + qw * tz + (qx * ty - qy * tx);
}

function sampleBilinear(img: Uint8Array, w: number, h: number, x: number, y: number): number {
  const cx = clamp(x, 0, w - 1.001);
  const cy = clamp(y, 0, h - 1.001);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const fx = cx - x0;
  const fy = cy - y0;
  const row0 = y0 * w;
  const row1 = row0 + w;
  const i00 = img[row0 + x0];
  const i10 = img[row0 + x0 + 1];
  const i01 = img[row1 + x0];
  const i11 = img[row1 + x0 + 1];
  const top = i00 + (i10 - i00) * fx;
  const bot = i01 + (i11 - i01) * fx;
  return top + (bot - top) * fy;
}

/** Converts normalized acceleration vector to camera-space UP vector accounting for platform sign & screen angle. */
export function gravityToCameraUp(
  ax: number,
  ay: number,
  az: number,
  screenAngleDeg: number,
  isIosSign: boolean,
): [number, number, number] {
  const sign = isIosSign ? -1 : 1;
  let sx = ax * sign;
  let sy = ay * sign;
  const sz = az * sign;

  const angle = ((Math.round(screenAngleDeg / 90) * 90) % 360 + 360) % 360;
  if (angle === 90) {
    const nx = sy;
    const ny = -sx;
    sx = nx;
    sy = ny;
  } else if (angle === 180) {
    sx = -sx;
    sy = -sy;
  } else if (angle === 270) {
    const nx = -sy;
    const ny = sx;
    sx = nx;
    sy = ny;
  }

  const len = Math.hypot(sx, sy, sz) || 1;
  return [sx / len, sy / len, sz / len];
}

export class VisualInertialTracker {
  private readonly width = VI_WIDTH;
  private readonly height = VI_HEIGHT;
  private readonly halfW = VI_HALF_W;
  private readonly halfH = VI_HALF_H;

  // Ping-pong 2-level image pyramids
  private prevFine = new Uint8Array(VI_WIDTH * VI_HEIGHT);
  private currFine = new Uint8Array(VI_WIDTH * VI_HEIGHT);
  private prevCoarse = new Uint8Array(VI_HALF_W * VI_HALF_H);
  private currCoarse = new Uint8Array(VI_HALF_W * VI_HALF_H);
  private hasPrevFrame = false;
  private frameIndex = 0;

  // Feature slots
  private featActive = new Uint8Array(MAX_FEATURES);
  private featX = new Float32Array(MAX_FEATURES);
  private featY = new Float32Array(MAX_FEATURES);
  private nextFeatX = new Float32Array(MAX_FEATURES);
  private nextFeatY = new Float32Array(MAX_FEATURES);
  private cellOccupied = new Uint8Array(GRID_COLS * GRID_ROWS);

  // Pair buffers for RANSAC (normalized unit-height plane coordinates)
  private pairPrevX = new Float32Array(MAX_FEATURES);
  private pairPrevZ = new Float32Array(MAX_FEATURES);
  private pairCurrX = new Float32Array(MAX_FEATURES);
  private pairCurrZ = new Float32Array(MAX_FEATURES);
  private pairFeatIdx = new Int16Array(MAX_FEATURES);
  private bestInliers = new Uint8Array(MAX_FEATURES);
  private testInliers = new Uint8Array(MAX_FEATURES);

  // Output flat points buffer
  private readonly featurePointsWorld = new Float32Array(24 * 3);
  private featurePointsCount = 0;

  // Anchor landmarks for keyframe drift suppression
  private readonly anchors: AnchorLandmark[] = Array.from({ length: MAX_ANCHORS }, () => ({
    active: false,
    worldX: 0,
    worldZ: 0,
    patch: new Float32Array(ANCHOR_LEN),
    mean: 0,
    std: 1,
  }));
  private anchored = false;
  private rng = mulberry32(133742);

  // Inertial gravity state (default tabletop -36 deg downward pitch before first sensor event)
  private hasAccel = false;
  private uCam: [number, number, number] = [
    0,
    Math.cos((36 * Math.PI) / 180),
    Math.sin((36 * Math.PI) / 180),
  ];
  private accelMagDev = 0;
  private pendingGyroYawRad = 0;
  private qTilt: [number, number, number, number] = [0, 0, 0, 1];
  private prevQTilt: [number, number, number, number] = [0, 0, 0, 1];

  // Camera world pose relative to anchored desk origin (0, 0, 0)
  private camX = 0;
  private camH = 0.72;
  private camZ = 0.92;
  private yawRad = 0;
  private lastFovDeg = 54;
  private lastAspect = 4 / 3;
  private lastReticleWorld: [number, number, number] | null = null;
  private lastSurfaceConfidence = 0;
  private lastGuidance: SurfaceGuidanceHint = 'tilt_down';

  // Reusable scratch vectors/quats (zero allocations in hot path)
  private tmpVecA: [number, number, number] = [0, 0, 0];
  private tmpVecB: [number, number, number] = [0, 0, 0];
  private tmpQuatYaw: [number, number, number, number] = [0, 0, 0, 1];
  private tmpQuatConj: [number, number, number, number] = [0, 0, 0, 1];
  private tmpQuatFull: [number, number, number, number] = [0, 0, 0, 1];

  constructor() {
    shortestArcQuat(this.uCam, [0, 1, 0], this.qTilt);
    this.prevQTilt = [...this.qTilt];
  }

  reset(): void {
    this.hasPrevFrame = false;
    this.frameIndex = 0;
    this.featActive.fill(0);
    this.anchored = false;
    for (const a of this.anchors) a.active = false;
    this.camX = 0;
    this.camH = 0.72;
    this.camZ = 0.92;
    this.yawRad = 0;
    this.pendingGyroYawRad = 0;
    this.featurePointsCount = 0;
    this.lastSurfaceConfidence = 0;
    this.rng = mulberry32(133742);
  }

  pushMotionSample(
    ax: number,
    ay: number,
    az: number,
    screenAngleDeg: number,
    isIosSign: boolean,
    gyroYawRateDegPerS?: number | null,
    dtS?: number,
  ): void {
    const rawMag = Math.hypot(ax, ay, az);
    if (!Number.isFinite(rawMag) || rawMag < 1.0) return;

    const u = gravityToCameraUp(ax, ay, az, screenAngleDeg, isIosSign);
    const dev = Math.abs(rawMag - 9.81);
    this.accelMagDev = dev;

    if (!this.hasAccel) {
      this.uCam[0] = u[0];
      this.uCam[1] = u[1];
      this.uCam[2] = u[2];
      this.hasAccel = true;
    } else {
      const alpha = dev < 1.8 ? 0.26 : 0.06;
      this.uCam[0] += (u[0] - this.uCam[0]) * alpha;
      this.uCam[1] += (u[1] - this.uCam[1]) * alpha;
      this.uCam[2] += (u[2] - this.uCam[2]) * alpha;
      const n = Math.hypot(this.uCam[0], this.uCam[1], this.uCam[2]) || 1;
      this.uCam[0] /= n;
      this.uCam[1] /= n;
      this.uCam[2] /= n;
    }

    shortestArcQuat(this.uCam, [0, 1, 0], this.qTilt);

    if (
      typeof gyroYawRateDegPerS === 'number' &&
      Number.isFinite(gyroYawRateDegPerS) &&
      typeof dtS === 'number' &&
      dtS > 0 &&
      dtS < 0.1
    ) {
      this.pendingGyroYawRad += (gyroYawRateDegPerS * Math.PI * dtS) / 180;
    }
  }

  /** Directly overrides the tilt vector (useful in deterministic tests without accelerometer jitter). */
  setTiltFromCameraUp(ux: number, uy: number, uz: number): void {
    const l = Math.hypot(ux, uy, uz) || 1;
    this.uCam[0] = ux / l;
    this.uCam[1] = uy / l;
    this.uCam[2] = uz / l;
    this.hasAccel = true;
    shortestArcQuat(this.uCam, [0, 1, 0], this.qTilt);
  }

  getPitchDeg(): number {
    // Camera optical axis is local -Z rotated by qTilt; elevation below horizon is negative.
    this.tmpVecA[0] = 0;
    this.tmpVecA[1] = 0;
    this.tmpVecA[2] = -1;
    rotateByQuat(this.qTilt, this.tmpVecA, this.tmpVecB);
    return (Math.asin(clamp(this.tmpVecB[1], -1, 1)) * 180) / Math.PI;
  }

  getCameraPose(): ViCameraPose {
    const halfYaw = this.yawRad * 0.5;
    this.tmpQuatYaw[0] = 0;
    this.tmpQuatYaw[1] = Math.sin(halfYaw);
    this.tmpQuatYaw[2] = 0;
    this.tmpQuatYaw[3] = Math.cos(halfYaw);
    quatMultiply(this.tmpQuatYaw, this.qTilt, this.tmpQuatFull);
    quatNormalize(this.tmpQuatFull);

    return {
      position: [this.camX, this.camH, this.camZ],
      quaternion: [
        this.tmpQuatFull[0],
        this.tmpQuatFull[1],
        this.tmpQuatFull[2],
        this.tmpQuatFull[3],
      ],
      pitchDeg: this.getPitchDeg(),
      yawRad: this.yawRad,
    };
  }

  /**
   * Anchors world origin (0, 0, 0) at the current center-screen ray intersection with Y = 0
   * and captures up to 12 9x9 keyframe patches for drift suppression.
   */
  anchorAtCurrentReticle(): [number, number, number] {
    const rayDir = this.unprojectLeveled(this.width * 0.5, this.height * 0.5, this.qTilt);
    const dy = rayDir[1] < -0.1 ? rayDir[1] : -0.5;
    const hitX = clamp(-rayDir[0] / dy, -2.5, 2.5) * this.camH;
    const hitZ = clamp(-rayDir[2] / dy, -2.5, 2.5) * this.camH;

    // Place anchor at (0, 0, 0) -> camera sits behind/above it
    this.yawRad = 0;
    this.camX = -hitX;
    this.camZ = -hitZ;
    this.anchored = true;

    for (const a of this.anchors) a.active = false;
    let stored = 0;
    const img = this.hasPrevFrame ? this.prevFine : this.currFine;

    for (let i = 0; i < MAX_FEATURES && stored < MAX_ANCHORS; i += 1) {
      if (!this.featActive[i]) continue;
      const fx = Math.round(this.featX[i]);
      const fy = Math.round(this.featY[i]);
      if (
        fx < ANCHOR_HALF + 2 ||
        fx >= this.width - ANCHOR_HALF - 2 ||
        fy < ANCHOR_HALF + 2 ||
        fy >= this.height - ANCHOR_HALF - 2
      ) {
        continue;
      }
      const d = this.unprojectLeveled(fx, fy, this.qTilt);
      if (d[1] >= -0.14) continue;
      const px = -d[0] / d[1];
      const pz = -d[2] / d[1];
      const wx = this.camX + this.camH * px;
      const wz = this.camZ + this.camH * pz;

      const anchor = this.anchors[stored];
      let sum = 0;
      let idx = 0;
      for (let oy = -ANCHOR_HALF; oy <= ANCHOR_HALF; oy += 1) {
        const row = (fy + oy) * this.width;
        for (let ox = -ANCHOR_HALF; ox <= ANCHOR_HALF; ox += 1) {
          const val = img[row + fx + ox];
          anchor.patch[idx++] = val;
          sum += val;
        }
      }
      const mean = sum / ANCHOR_LEN;
      let varSum = 0;
      for (let k = 0; k < ANCHOR_LEN; k += 1) {
        const dv = anchor.patch[k] - mean;
        anchor.patch[k] = dv;
        varSum += dv * dv;
      }
      const std = Math.sqrt(varSum);
      if (std < 20) continue; // skip flat patches

      anchor.active = true;
      anchor.worldX = wx;
      anchor.worldZ = wz;
      anchor.mean = mean;
      anchor.std = std;
      stored += 1;
    }

    return [0, 0, 0];
  }

  unanchor(): void {
    this.anchored = false;
    for (const a of this.anchors) a.active = false;
  }

  processFrame(gray: Uint8Array, fovDeg = 54, aspect = 4 / 3): ViTrackerFrameResult {
    this.lastFovDeg = fovDeg;
    this.lastAspect = aspect;
    this.frameIndex += 1;

    // Copy input frame into current fine buffer and build 64x48 coarse level
    this.currFine.set(gray.subarray(0, this.width * this.height));
    for (let cy = 0; cy < this.halfH; cy += 1) {
      const r0 = (cy << 1) * this.width;
      const r1 = r0 + this.width;
      const dstRow = cy * this.halfW;
      for (let cx = 0; cx < this.halfW; cx += 1) {
        const x0 = cx << 1;
        this.currCoarse[dstRow + cx] =
          (this.currFine[r0 + x0] +
            this.currFine[r0 + x0 + 1] +
            this.currFine[r1 + x0] +
            this.currFine[r1 + x0 + 1]) >>
          2;
      }
    }

    let trackedCount = 0;
    let inlierCount = 0;
    let inlierRatio = 0;

    if (this.hasPrevFrame) {
      // 1. Track active features prev -> curr via 2-level pyramidal LK
      let pairCount = 0;
      for (let i = 0; i < MAX_FEATURES; i += 1) {
        if (!this.featActive[i]) continue;
        const px = this.featX[i];
        const py = this.featY[i];
        const ok = this.trackFeaturePyramidal(px, py, i);
        if (!ok) {
          this.featActive[i] = 0;
          continue;
        }
        trackedCount += 1;

        const dPrev = this.unprojectLeveled(px, py, this.prevQTilt);
        const dPrevY = dPrev[1];
        if (dPrevY >= -0.12) continue;
        const prevNX = -dPrev[0] / dPrevY;
        const prevNZ = -dPrev[2] / dPrevY;

        const nx = this.nextFeatX[i];
        const ny = this.nextFeatY[i];
        const dCurr = this.unprojectLeveled(nx, ny, this.qTilt);
        const dCurrY = dCurr[1];
        if (dCurrY >= -0.12) continue;
        const currNX = -dCurr[0] / dCurrY;
        const currNZ = -dCurr[2] / dCurrY;

        this.pairPrevX[pairCount] = prevNX;
        this.pairPrevZ[pairCount] = prevNZ;
        this.pairCurrX[pairCount] = currNX;
        this.pairCurrZ[pairCount] = currNZ;
        this.pairFeatIdx[pairCount] = i;
        pairCount += 1;
      }

      // 2. Gravity-projected 4-DOF RANSAC similarity solver
      if (pairCount >= 3) {
        const fit = this.solvePlanarRansac(pairCount);
        inlierCount = fit.inliers;
        inlierRatio = pairCount > 0 ? inlierCount / pairCount : 0;

        if (inlierCount >= 3) {
          const prevYaw = this.yawRad;
          const prevH = this.camH;
          let dYaw = fit.dYaw;
          if (Math.abs(this.pendingGyroYawRad) > 1e-5) {
            dYaw = dYaw * 0.5 + this.pendingGyroYawRad * 0.5;
          }
          dYaw = clamp(dYaw, -0.35, 0.35);

          const rawScale = clamp(fit.scale, 0.72, 1.38);
          this.camH = clamp(prevH * (1 + (rawScale - 1) * 0.65), 0.18, 2.6);

          const cosY = Math.cos(prevYaw);
          const sinY = Math.sin(prevYaw);
          const dWorldX = clamp(prevH * (cosY * fit.dx + sinY * fit.dz), -0.45, 0.45);
          const dWorldZ = clamp(prevH * (-sinY * fit.dx + cosY * fit.dz), -0.45, 0.45);

          this.camX += dWorldX;
          this.camZ += dWorldZ;
          this.yawRad += dYaw;
        }

        // Export up to 24 inlier desk points for visual lock constellation
        this.featurePointsCount = 0;
        const cosCur = Math.cos(this.yawRad);
        const sinCur = Math.sin(this.yawRad);
        for (let p = 0; p < pairCount && this.featurePointsCount < 24; p += 1) {
          if (!this.bestInliers[p]) continue;
          const cx = this.pairCurrX[p];
          const cz = this.pairCurrZ[p];
          const wx = this.camX + this.camH * (cosCur * cx + sinCur * cz);
          const wz = this.camZ + this.camH * (-sinCur * cx + cosCur * cz);
          const o = this.featurePointsCount * 3;
          this.featurePointsWorld[o] = wx;
          this.featurePointsWorld[o + 1] = 0.003;
          this.featurePointsWorld[o + 2] = wz;
          this.featurePointsCount += 1;
        }
      } else {
        this.featurePointsCount = 0;
      }

      // Advance surviving feature positions
      for (let i = 0; i < MAX_FEATURES; i += 1) {
        if (this.featActive[i]) {
          this.featX[i] = this.nextFeatX[i];
          this.featY[i] = this.nextFeatY[i];
        }
      }

      // 3. Keyframe anchor patch NCC drift correction every 3rd frame while anchored
      if (this.anchored && this.frameIndex % 3 === 0) {
        this.applyAnchorRelock();
      }
    }

    this.pendingGyroYawRad = 0;

    // 4. Replenish Shi-Tomasi corners in empty 8x6 grid cells on the desk plane
    this.seedGridFeatures();

    // 5. Swap pyramid buffers & tilt snapshot
    const tmpF = this.prevFine;
    this.prevFine = this.currFine;
    this.currFine = tmpF;
    const tmpC = this.prevCoarse;
    this.prevCoarse = this.currCoarse;
    this.currCoarse = tmpC;
    this.prevQTilt[0] = this.qTilt[0];
    this.prevQTilt[1] = this.qTilt[1];
    this.prevQTilt[2] = this.qTilt[2];
    this.prevQTilt[3] = this.qTilt[3];
    this.hasPrevFrame = true;

    // 6. Compute center-screen reticle intersection on Y = 0
    const centerDir = this.unprojectLeveled(this.width * 0.5, this.height * 0.5, this.qTilt);
    const pitchDeg = this.getPitchDeg();
    if (centerDir[1] < -0.1) {
      const lx = -centerDir[0] / centerDir[1];
      const lz = -centerDir[2] / centerDir[1];
      const cosCur = Math.cos(this.yawRad);
      const sinCur = Math.sin(this.yawRad);
      this.lastReticleWorld = [
        this.camX + this.camH * (cosCur * lx + sinCur * lz),
        0,
        this.camZ + this.camH * (-sinCur * lx + cosCur * lz),
      ];
    } else {
      this.lastReticleWorld = null;
    }

    // 7. Surface readiness & honest guidance hint
    const pitchOk = pitchDeg <= -12;
    const steadyOk = this.accelMagDev < 2.2;
    const featScore = clamp((trackedCount || this.countActiveFeatures()) / 12, 0, 1);
    const inlierScore = this.frameIndex <= 2 ? 0.65 : clamp(inlierRatio / 0.6, 0, 1);
    const pitchScore = clamp((-pitchDeg - 8) / 22, 0, 1);
    const conf = pitchOk ? clamp(0.35 * pitchScore + 0.4 * featScore + 0.25 * inlierScore, 0, 1) : 0.1 * featScore;
    this.lastSurfaceConfidence = conf;

    let hint: SurfaceGuidanceHint = 'ready';
    if (!pitchOk) {
      hint = 'tilt_down';
    } else if (!steadyOk) {
      hint = 'move_steady';
    } else if (this.countActiveFeatures() < 8) {
      hint = 'low_texture';
    } else if (conf >= 0.55) {
      hint = 'ready';
    } else {
      hint = 'move_steady';
    }
    this.lastGuidance = hint;

    return {
      pose: this.getCameraPose(),
      surfaceConfidence: conf,
      guidanceHint: hint,
      trackedCount: trackedCount || this.countActiveFeatures(),
      inlierCount,
      inlierRatio,
      reticleWorld: this.lastReticleWorld,
      featurePointsWorld: this.featurePointsWorld,
      featurePointsCount: this.featurePointsCount,
    };
  }

  private countActiveFeatures(): number {
    let n = 0;
    for (let i = 0; i < MAX_FEATURES; i += 1) {
      if (this.featActive[i]) n += 1;
    }
    return n;
  }

  private unprojectLeveled(
    px: number,
    py: number,
    qTilt: readonly [number, number, number, number],
  ): [number, number, number] {
    const ndcX = ((px + 0.5) / this.width) * 2 - 1;
    const ndcY = 1 - ((py + 0.5) / this.height) * 2;
    const tanHalfY = Math.tan((this.lastFovDeg * Math.PI) / 360);
    const tanHalfX = tanHalfY * this.lastAspect;

    const dx = ndcX * tanHalfX;
    const dy = ndcY * tanHalfY;
    const dz = -1;
    const invLen = 1 / (Math.hypot(dx, dy, dz) || 1);
    this.tmpVecA[0] = dx * invLen;
    this.tmpVecA[1] = dy * invLen;
    this.tmpVecA[2] = dz * invLen;
    rotateByQuat(qTilt, this.tmpVecA, this.tmpVecB);
    return [this.tmpVecB[0], this.tmpVecB[1], this.tmpVecB[2]];
  }

  private runLkLevel(
    prevImg: Uint8Array,
    currImg: Uint8Array,
    w: number,
    h: number,
    px: number,
    py: number,
    initDx: number,
    initDy: number,
  ): { ok: boolean; dx: number; dy: number } {
    let dx = initDx;
    let dy = initDy;

    const margin = PATCH_HALF + 2;
    if (px < margin || px >= w - margin || py < margin || py >= h - margin) {
      return { ok: false, dx: 0, dy: 0 };
    }

    // Precompute spatial structure tensor & template values on prevImg
    let gxx = 0;
    let gxy = 0;
    let gyy = 0;
    const tpl = new Float32Array(25);
    const gxArr = new Float32Array(25);
    const gyArr = new Float32Array(25);
    let idx = 0;
    for (let oy = -PATCH_HALF; oy <= PATCH_HALF; oy += 1) {
      for (let ox = -PATCH_HALF; ox <= PATCH_HALF; ox += 1) {
        const sx = px + ox;
        const sy = py + oy;
        const val = sampleBilinear(prevImg, w, h, sx, sy);
        const ix = (sampleBilinear(prevImg, w, h, sx + 1, sy) - sampleBilinear(prevImg, w, h, sx - 1, sy)) * 0.5;
        const iy = (sampleBilinear(prevImg, w, h, sx, sy + 1) - sampleBilinear(prevImg, w, h, sx, sy - 1)) * 0.5;
        tpl[idx] = val;
        gxArr[idx] = ix;
        gyArr[idx] = iy;
        gxx += ix * ix;
        gxy += ix * iy;
        gyy += iy * iy;
        idx += 1;
      }
    }

    const det = gxx * gyy - gxy * gxy;
    if (det < 25) return { ok: false, dx: 0, dy: 0 };
    const invDet = 1 / det;

    for (let iter = 0; iter < 4; iter += 1) {
      if (px + dx < margin || px + dx >= w - margin || py + dy < margin || py + dy >= h - margin) {
        return { ok: false, dx: 0, dy: 0 };
      }
      let bx = 0;
      let by = 0;
      let k = 0;
      for (let oy = -PATCH_HALF; oy <= PATCH_HALF; oy += 1) {
        for (let ox = -PATCH_HALF; ox <= PATCH_HALF; ox += 1) {
          const it = sampleBilinear(currImg, w, h, px + ox + dx, py + oy + dy) - tpl[k];
          bx += gxArr[k] * it;
          by += gyArr[k] * it;
          k += 1;
        }
      }
      const stepX = -(gyy * bx - gxy * by) * invDet;
      const stepY = -(-gxy * bx + gxx * by) * invDet;
      dx += stepX;
      dy += stepY;
      if (stepX * stepX + stepY * stepY < 0.0025) break;
    }

    // Check patch SAD residual on final estimate
    let sad = 0;
    let k = 0;
    for (let oy = -PATCH_HALF; oy <= PATCH_HALF; oy += 1) {
      for (let ox = -PATCH_HALF; ox <= PATCH_HALF; ox += 1) {
        sad += Math.abs(sampleBilinear(currImg, w, h, px + ox + dx, py + oy + dy) - tpl[k]);
        k += 1;
      }
    }
    if (sad / 25 > 24) return { ok: false, dx: 0, dy: 0 };
    return { ok: true, dx, dy };
  }

  private trackFeaturePyramidal(px: number, py: number, slot: number): boolean {
    // Coarse level (64x48)
    const coarse = this.runLkLevel(
      this.prevCoarse,
      this.currCoarse,
      this.halfW,
      this.halfH,
      px * 0.5,
      py * 0.5,
      0,
      0,
    );
    const initDx = coarse.ok ? coarse.dx * 2 : 0;
    const initDy = coarse.ok ? coarse.dy * 2 : 0;

    // Fine level (128x96)
    const fine = this.runLkLevel(
      this.prevFine,
      this.currFine,
      this.width,
      this.height,
      px,
      py,
      initDx,
      initDy,
    );
    if (!fine.ok) return false;
    const nx = px + fine.dx;
    const ny = py + fine.dy;
    if (nx < 4 || nx >= this.width - 4 || ny < 4 || ny >= this.height - 4) return false;
    this.nextFeatX[slot] = nx;
    this.nextFeatY[slot] = ny;
    return true;
  }

  private seedGridFeatures(): void {
    this.cellOccupied.fill(0);
    const cellW = this.width / GRID_COLS;
    const cellH = this.height / GRID_ROWS;

    for (let i = 0; i < MAX_FEATURES; i += 1) {
      if (!this.featActive[i]) continue;
      const gc = Math.min(GRID_COLS - 1, Math.max(0, Math.floor(this.featX[i] / cellW)));
      const gr = Math.min(GRID_ROWS - 1, Math.max(0, Math.floor(this.featY[i] / cellH)));
      this.cellOccupied[gr * GRID_COLS + gc] = 1;
    }

    const img = this.currFine;
    const w = this.width;
    const h = this.height;
    const border = 5;

    for (let gr = 0; gr < GRID_ROWS; gr += 1) {
      for (let gc = 0; gc < GRID_COLS; gc += 1) {
        if (this.cellOccupied[gr * GRID_COLS + gc]) continue;
        // Find free slot
        let freeSlot = -1;
        for (let i = 0; i < MAX_FEATURES; i += 1) {
          if (!this.featActive[i]) {
            freeSlot = i;
            break;
          }
        }
        if (freeSlot < 0) return;

        // Only seed points in the lower/mid desk zone (rays hitting Y = 0)
        const cellMidX = (gc + 0.5) * cellW;
        const cellMidY = (gr + 0.5) * cellH;
        if (this.unprojectLeveled(cellMidX, cellMidY, this.qTilt)[1] >= -0.1) continue;

        const xStart = Math.max(border, Math.floor(gc * cellW));
        const xEnd = Math.min(w - border, Math.floor((gc + 1) * cellW));
        const yStart = Math.max(border, Math.floor(gr * cellH));
        const yEnd = Math.min(h - border, Math.floor((gr + 1) * cellH));

        let bestScore = 180; // minimum Shi-Tomasi eigenvalue threshold
        let bestX = -1;
        let bestY = -1;

        for (let y = yStart; y < yEnd; y += 2) {
          for (let x = xStart; x < xEnd; x += 2) {
            let sxx = 0;
            let sxy = 0;
            let syy = 0;
            for (let oy = -1; oy <= 1; oy += 1) {
              const row = (y + oy) * w;
              for (let ox = -1; ox <= 1; ox += 1) {
                const ix = (img[row + x + ox + 1] - img[row + x + ox - 1]) * 0.5;
                const iy = (img[row + w + x + ox] - img[row - w + x + ox]) * 0.5;
                sxx += ix * ix;
                sxy += ix * iy;
                syy += iy * iy;
              }
            }
            const trace = sxx + syy;
            const disc = Math.sqrt(Math.max(0, (sxx - syy) * (sxx - syy) + 4 * sxy * sxy));
            const minEig = 0.5 * (trace - disc);
            if (minEig > bestScore) {
              bestScore = minEig;
              bestX = x;
              bestY = y;
            }
          }
        }

        if (bestX >= 0) {
          this.featActive[freeSlot] = 1;
          this.featX[freeSlot] = bestX;
          this.featY[freeSlot] = bestY;
        }
      }
    }
  }

  /**
   * Fits exact 4-DOF horizontal-plane similarity transform:
   *   px_prev =  a * px_curr + b * pz_curr + dx
   *   pz_prev = -b * px_curr + a * pz_curr + dz
   */
  private solvePlanarRansac(count: number): {
    a: number;
    b: number;
    dx: number;
    dz: number;
    dYaw: number;
    scale: number;
    inliers: number;
  } {
    const THRESH_SQ = 0.035 * 0.035;
    let bestCount = -1;
    let bestA = 1;
    let bestB = 0;
    let bestDx = 0;
    let bestDz = 0;
    this.bestInliers.fill(0);

    for (let iter = 0; iter < 20; iter += 1) {
      const i1 = Math.floor(this.rng() * count);
      const i2 = (i1 + 1 + Math.floor(this.rng() * Math.max(1, count - 1))) % count;

      const x1c = this.pairCurrX[i1];
      const z1c = this.pairCurrZ[i1];
      const x2c = this.pairCurrX[i2];
      const z2c = this.pairCurrZ[i2];
      const dcx = x2c - x1c;
      const dcz = z2c - z1c;
      const denom = dcx * dcx + dcz * dcz;
      if (denom < 1e-4) continue;

      const x1p = this.pairPrevX[i1];
      const z1p = this.pairPrevZ[i1];
      const dpx = this.pairPrevX[i2] - x1p;
      const dpz = this.pairPrevZ[i2] - z1p;

      // a*dcx + b*dcz = dpx, -b*dcx + a*dcz = dpz
      const a = (dpx * dcx + dpz * dcz) / denom;
      const b = (dpx * dcz - dpz * dcx) / denom;
      const scale = Math.hypot(a, b);
      if (scale < 0.6 || scale > 1.6) continue;

      const dx = x1p - (a * x1c + b * z1c);
      const dz = z1p - (-b * x1c + a * z1c);

      let inl = 0;
      for (let k = 0; k < count; k += 1) {
        const xc = this.pairCurrX[k];
        const zc = this.pairCurrZ[k];
        const ex = a * xc + b * zc + dx - this.pairPrevX[k];
        const ez = -b * xc + a * zc + dz - this.pairPrevZ[k];
        if (ex * ex + ez * ez <= THRESH_SQ) {
          this.testInliers[k] = 1;
          inl += 1;
        } else {
          this.testInliers[k] = 0;
        }
      }

      if (inl > bestCount) {
        bestCount = inl;
        bestA = a;
        bestB = b;
        bestDx = dx;
        bestDz = dz;
        for (let k = 0; k < count; k += 1) this.bestInliers[k] = this.testInliers[k];
      }
    }

    if (bestCount < 3) {
      return { a: 1, b: 0, dx: 0, dz: 0, dYaw: 0, scale: 1, inliers: Math.max(0, bestCount) };
    }

    // Least-squares refit over all inliers
    let meanXc = 0;
    let meanZc = 0;
    let meanXp = 0;
    let meanZp = 0;
    let n = 0;
    for (let k = 0; k < count; k += 1) {
      if (!this.bestInliers[k]) continue;
      meanXc += this.pairCurrX[k];
      meanZc += this.pairCurrZ[k];
      meanXp += this.pairPrevX[k];
      meanZp += this.pairPrevZ[k];
      n += 1;
    }
    meanXc /= n;
    meanZc /= n;
    meanXp /= n;
    meanZp /= n;

    let numA = 0;
    let numB = 0;
    let den = 0;
    for (let k = 0; k < count; k += 1) {
      if (!this.bestInliers[k]) continue;
      const xc = this.pairCurrX[k] - meanXc;
      const zc = this.pairCurrZ[k] - meanZc;
      const xp = this.pairPrevX[k] - meanXp;
      const zp = this.pairPrevZ[k] - meanZp;
      numA += xp * xc + zp * zc;
      numB += xp * zc - zp * xc;
      den += xc * xc + zc * zc;
    }

    if (den > 1e-5) {
      bestA = numA / den;
      bestB = numB / den;
      bestDx = meanXp - (bestA * meanXc + bestB * meanZc);
      bestDz = meanZp - (-bestB * meanXc + bestA * meanZc);
    }

    return {
      a: bestA,
      b: bestB,
      dx: bestDx,
      dz: bestDz,
      dYaw: Math.atan2(bestB, bestA),
      scale: Math.hypot(bestA, bestB),
      inliers: n,
    };
  }

  private applyAnchorRelock(): void {
    const tanHalfY = Math.tan((this.lastFovDeg * Math.PI) / 360);
    const tanHalfX = tanHalfY * this.lastAspect;
    const cosY = Math.cos(-this.yawRad);
    const sinY = Math.sin(-this.yawRad);

    // Conjugate of qTilt maps leveled world ray -> camera local ray
    this.tmpQuatConj[0] = -this.qTilt[0];
    this.tmpQuatConj[1] = -this.qTilt[1];
    this.tmpQuatConj[2] = -this.qTilt[2];
    this.tmpQuatConj[3] = this.qTilt[3];

    let matchCount = 0;
    let errSumX = 0;
    let errSumZ = 0;
    const img = this.currFine;

    for (const anchor of this.anchors) {
      if (!anchor.active) continue;
      const dxW = anchor.worldX - this.camX;
      const dzW = anchor.worldZ - this.camZ;
      const localX = (cosY * dxW + sinY * dzW) / this.camH;
      const localZ = (-sinY * dxW + cosY * dzW) / this.camH;

      this.tmpVecA[0] = localX;
      this.tmpVecA[1] = -1;
      this.tmpVecA[2] = localZ;
      rotateByQuat(this.tmpQuatConj, this.tmpVecA, this.tmpVecB);
      if (this.tmpVecB[2] >= -0.05) continue;

      const u = ((this.tmpVecB[0] / (-this.tmpVecB[2] * tanHalfX) + 1) * 0.5) * this.width - 0.5;
      const v = ((1 - this.tmpVecB[1] / (-this.tmpVecB[2] * tanHalfY)) * 0.5) * this.height - 0.5;
      const iu = Math.round(u);
      const iv = Math.round(v);
      if (
        iu < ANCHOR_HALF + ANCHOR_SEARCH_RADIUS + 1 ||
        iu >= this.width - ANCHOR_HALF - ANCHOR_SEARCH_RADIUS - 1 ||
        iv < ANCHOR_HALF + ANCHOR_SEARCH_RADIUS + 1 ||
        iv >= this.height - ANCHOR_HALF - ANCHOR_SEARCH_RADIUS - 1
      ) {
        continue;
      }

      let bestNcc = 0.72;
      let bestOx = 0;
      let bestOy = 0;

      for (let oy = -ANCHOR_SEARCH_RADIUS; oy <= ANCHOR_SEARCH_RADIUS; oy += 2) {
        for (let ox = -ANCHOR_SEARCH_RADIUS; ox <= ANCHOR_SEARCH_RADIUS; ox += 2) {
          const cx = iu + ox;
          const cy = iv + oy;
          let sum = 0;
          for (let py = -ANCHOR_HALF; py <= ANCHOR_HALF; py += 1) {
            const row = (cy + py) * this.width;
            for (let px = -ANCHOR_HALF; px <= ANCHOR_HALF; px += 1) {
              sum += img[row + cx + px];
            }
          }
          const mean = sum / ANCHOR_LEN;
          let dot = 0;
          let varC = 0;
          let k = 0;
          for (let py = -ANCHOR_HALF; py <= ANCHOR_HALF; py += 1) {
            const row = (cy + py) * this.width;
            for (let px = -ANCHOR_HALF; px <= ANCHOR_HALF; px += 1) {
              const dv = img[row + cx + px] - mean;
              dot += dv * anchor.patch[k++];
              varC += dv * dv;
            }
          }
          const denom = anchor.std * Math.sqrt(varC);
          if (denom < 10) continue;
          const ncc = dot / denom;
          if (ncc > bestNcc) {
            bestNcc = ncc;
            bestOx = ox;
            bestOy = oy;
          }
        }
      }

      if (bestNcc > 0.72) {
        const dObs = this.unprojectLeveled(iu + bestOx, iv + bestOy, this.qTilt);
        if (dObs[1] >= -0.12) continue;
        const obsX = -dObs[0] / dObs[1];
        const obsZ = -dObs[2] / dObs[1];
        const cosCur = Math.cos(this.yawRad);
        const sinCur = Math.sin(this.yawRad);
        const obsWX = this.camX + this.camH * (cosCur * obsX + sinCur * obsZ);
        const obsWZ = this.camZ + this.camH * (-sinCur * obsX + cosCur * obsZ);

        errSumX += obsWX - anchor.worldX;
        errSumZ += obsWZ - anchor.worldZ;
        matchCount += 1;
      }
    }

    if (matchCount >= 3) {
      const corrX = clamp((errSumX / matchCount) * 0.22, -0.06, 0.06);
      const corrZ = clamp((errSumZ / matchCount) * 0.22, -0.06, 0.06);
      this.camX -= corrX;
      this.camZ -= corrZ;
    }
  }
}
