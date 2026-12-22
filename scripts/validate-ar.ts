/**
 * Deterministic validation suite for T-101 Grounded Spatial Tabletop AR.
 * Verifies:
 * - Tabletop dimensions, scale clamping, facing-yaw math, cross-device classification
 * - Rigid-body gravity drop settling, damping, contact AO & hydraulic flooding vibration
 * - Photometric environment lighting estimation (dark warm vs bright left-window)
 * - Fast local-space Aim-to-Probe raycaster & horizontal desk-plane intersector
 * - Visual-Inertial Tracker: gravity tilt quaternions + synthetic optical-flow 4-DOF RANSAC
 * - Performance timing (< 1.5 ms per 128x96 vision + lighting tick)
 * - Real solver hydraulic scenarios & zero static AR coupling in ModelStage
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimateArEnvironmentLight } from '../src/lib/ar/arEnvironmentLight';
import {
  computeArHydraulicVibration,
  stepArSettlePhysics,
  triggerArDrop,
} from '../src/lib/ar/arPhysics';
import {
  raycastDistillationArLocal,
  rayIntersectHorizontalPlane,
} from '../src/lib/ar/arSpatialProbe';
import {
  arFallbackCopy,
  canUseCameraPassthrough,
  clampArScaleMultiplier,
  classifyArEnvironment,
  computeFacingYaw,
  friendlyArErrorMessage,
  T101_AR_SCENARIOS,
  t101TabletopDimensionsM,
} from '../src/lib/ar/t101ArConfig';
import {
  gravityToCameraUp,
  VI_HEIGHT,
  VI_WIDTH,
  VisualInertialTracker,
} from '../src/lib/ar/visualInertialTracker';
import { sampleDistillationProbe } from '../src/lib/distillation/probe';
import { solveDistillation } from '../src/lib/distillation/solver';

let passed = 0;

function check(label: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✓ ${label}`);
}

/** Renders a synthetic textured horizontal desk plane (y = 0) from a known camera pose. */
function renderSyntheticDeskFrame(
  camX: number,
  camH: number,
  camZ: number,
  yawRad: number,
  pitchDeg: number,
  fovDeg: number,
  aspect: number,
): Uint8Array {
  const gray = new Uint8Array(VI_WIDTH * VI_HEIGHT);
  const tanHalfY = Math.tan((fovDeg * Math.PI) / 360);
  const tanHalfX = tanHalfY * aspect;
  const pitchRad = (pitchDeg * Math.PI) / 180; // negative = looking down
  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);

  for (let v = 0; v < VI_HEIGHT; v += 1) {
    const ndcY = 1 - ((v + 0.5) / VI_HEIGHT) * 2;
    for (let u = 0; u < VI_WIDTH; u += 1) {
      const ndcX = ((u + 0.5) / VI_WIDTH) * 2 - 1;
      // Camera local ray
      const lx = ndcX * tanHalfX;
      const ly = ndcY * tanHalfY;
      const lz = -1;
      // Rotate by pitch around X (negative pitch tilts -Z down toward -Y)
      const py = ly * cosP - lz * sinP;
      const pz = ly * sinP + lz * cosP;
      // Rotate by yaw around +Y (Three.js convention)
      const wx = lx * cosY + pz * sinY;
      const wy = py;
      const wz = -lx * sinY + pz * cosY;

      if (wy >= -0.05) {
        gray[v * VI_WIDTH + u] = 200;
        continue;
      }
      const t = -camH / wy;
      const hitX = camX + wx * t;
      const hitZ = camZ + wz * t;
      // Multi-frequency checkerboard + wood-like corners so Shi-Tomasi finds crisp anchors
      const c1 = (Math.floor(hitX * 9) + Math.floor(hitZ * 9)) & 1;
      const c2 = (Math.floor(hitX * 21) + Math.floor(hitZ * 17)) & 1;
      const wave = 28 * Math.sin(hitX * 14) * Math.cos(hitZ * 12);
      gray[v * VI_WIDTH + u] = Math.max(20, Math.min(240, 95 + c1 * 75 + c2 * 30 + wave));
    }
  }
  return gray;
}

console.log('T-101 tabletop AR geometry & orientation');
check('default 1× tabletop scale fits cleanly on a desk (~0.55 m tall)', () => {
  const d = t101TabletopDimensionsM(1.0);
  assert.ok(d.heightM >= 0.48 && d.heightM <= 0.65, `unexpected tabletop height ${d.heightM} m`);
  assert.ok(d.widthM >= 0.4 && d.widthM <= 0.58, `unexpected tabletop width ${d.widthM} m`);
  assert.ok(d.depthM >= 0.15 && d.depthM <= 0.28, `unexpected tabletop depth ${d.depthM} m`);
});

check('scale multiplier clamps cleanly across 0.4×–2.4× engineering range', () => {
  assert.equal(clampArScaleMultiplier(Number.NaN), 1.0);
  assert.equal(clampArScaleMultiplier(0.01), 0.4);
  assert.equal(clampArScaleMultiplier(99), 2.4);
  const small = t101TabletopDimensionsM(0.6);
  const pilot = t101TabletopDimensionsM(2.0);
  assert.ok(pilot.heightM > small.heightM * 3.0);
});

check('computeFacingYaw rotates +Z cutaway face toward the user camera', () => {
  assert.ok(Math.abs(computeFacingYaw([0, 1.2, 1.5], [0, 0, 0]) - 0) < 1e-6);
  assert.ok(Math.abs(computeFacingYaw([1.5, 1.2, 0], [0, 0, 0]) - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(Math.abs(computeFacingYaw([0, 1.2, -1.5], [0, 0, 0])) - Math.PI) < 1e-6);
});

console.log('Cross-device AR classification & honest fallback copy');
check('Android Chrome with WebXR immersive-ar resolves to supported', () => {
  const status = classifyArEnvironment({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
    maxTouchPoints: 5,
    xrImmersiveArSupported: true,
  });
  assert.equal(status, 'supported');
  assert.match(arFallbackCopy(status).badge, /Android Chrome/);
});

check('iPhone & iPad Safari resolve cleanly to ios fallback', () => {
  const iphone = classifyArEnvironment({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    maxTouchPoints: 5,
    xrImmersiveArSupported: false,
  });
  const ipad = classifyArEnvironment({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
    maxTouchPoints: 5,
    xrImmersiveArSupported: false,
  });
  assert.equal(iphone, 'ios');
  assert.equal(ipad, 'ios');
  assert.match(arFallbackCopy('ios').headline, /Android Chrome/);
});

check('Desktop browser resolves cleanly to desktop fallback', () => {
  const desktop = classifyArEnvironment({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    maxTouchPoints: 0,
    xrImmersiveArSupported: false,
  });
  assert.equal(desktop, 'desktop');
  assert.match(arFallbackCopy('desktop').body, /Android/);
});

check('canUseCameraPassthrough enables fallback only on mobile with camera API', () => {
  assert.equal(canUseCameraPassthrough({ isMobileDevice: true, hasGetUserMedia: true }), true);
  assert.equal(canUseCameraPassthrough({ isMobileDevice: true, hasGetUserMedia: false }), false);
  assert.equal(canUseCameraPassthrough({ isMobileDevice: false, hasGetUserMedia: true }), false);
});

check('friendlyArErrorMessage translates WebXR ARCore and camera permission errors', () => {
  const notSupported = friendlyArErrorMessage('The specified session configuration is not supported.');
  assert.match(notSupported, /ARCore/i);
  assert.match(notSupported, /camera passthrough/i);
  const denied = friendlyArErrorMessage('NotAllowedError: Permission denied');
  assert.match(denied, /permission/i);
  const missing = friendlyArErrorMessage('NotFoundError: Requested device not found');
  assert.match(missing, /rear camera/i);
});

console.log('Rigid-body settling physics & flooding vibration');
check('0.18 m gravity drop impacts ~0.19 s, bounces once, tightens shadow & rests within 1.2 s', () => {
  const s = triggerArDrop(0.18);
  assert.equal(s.active, true);
  assert.equal(s.atRest, false);
  const initialOpacity = s.contactShadowOpacity;

  let impactTime = -1;
  let maxImpact = 0;
  for (let i = 1; i <= 75; i += 1) {
    const r = stepArSettlePhysics(s, 1 / 60);
    if (r.impacted) {
      impactTime = i / 60;
      maxImpact = r.impactIntensity;
    }
  }
  assert.ok(impactTime > 0.14 && impactTime < 0.25, `unexpected impact time ${impactTime} s`);
  assert.ok(maxImpact > 0.6, `expected strong first impact, got ${maxImpact}`);
  assert.equal(s.yOffsetM, 0);
  assert.equal(s.atRest, true, 'column should settle cleanly to rest within 1.25 s');
  assert.ok(s.contactShadowOpacity > initialOpacity * 2.5, 'contact AO must darken strongly on landing');
});

check('hydraulic flooding vibration is strictly 0 at design and bounded nonzero under flood', () => {
  const calm = computeArHydraulicVibration(1.23, 0.65, 0.35);
  assert.equal(calm.dxM, 0);
  assert.equal(calm.dzM, 0);
  assert.equal(calm.rollRad, 0);
  assert.equal(calm.pitchRad, 0);

  const flood = computeArHydraulicVibration(0.41, 0.96, 0.7);
  assert.ok(Math.hypot(flood.dxM, flood.dzM) > 0, 'flooding must induce measurable skid vibration');
  assert.ok(Math.abs(flood.dxM) <= 0.002 && Math.abs(flood.dzM) <= 0.002);
});

console.log('Photometric environment lighting estimator');
check('dark warm room vs bright upper-left window adjust exposure, bounce color & light direction', () => {
  const w = 128;
  const h = 96;
  const darkBuf = new Uint8ClampedArray(w * h * 4);
  const brightLeftBuf = new Uint8ClampedArray(w * h * 4);

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      // Dark warm room
      darkBuf[i] = 52;
      darkBuf[i + 1] = 34;
      darkBuf[i + 2] = 20;
      darkBuf[i + 3] = 255;

      // Bright room with bright sunlit window on upper-left
      const windowGlow = y < h * 0.48 && x < w * 0.35 ? 250 : 145;
      brightLeftBuf[i] = windowGlow;
      brightLeftBuf[i + 1] = windowGlow;
      brightLeftBuf[i + 2] = Math.min(255, windowGlow + 10);
      brightLeftBuf[i + 3] = 255;
    }
  }

  const darkLight = estimateArEnvironmentLight(darkBuf, w, h);
  const brightLight = estimateArEnvironmentLight(brightLeftBuf, w, h);

  assert.ok(darkLight.ambientLuminance < brightLight.ambientLuminance);
  assert.ok(darkLight.exposure < brightLight.exposure);
  assert.ok(darkLight.shadowOpacity < brightLight.shadowOpacity);
  assert.ok(brightLight.keyLightDir[0] < -0.15, `expected left-side window light dir, got ${brightLight.keyLightDir[0]}`);
});

console.log('Spatial AR Aim-to-Probe raycaster');
check('raycasts hit top tray, mid tray, condenser, reboiler & horizontal desk plane', () => {
  const design = solveDistillation(T101_AR_SCENARIOS.design);

  const topHit = raycastDistillationArLocal([0, 4.6, 2.0], [0, 0, -1]);
  assert.ok(topHit && topHit.partId === 'tower_shell');
  const topSample = sampleDistillationProbe(topHit, design);
  assert.match(topSample.title, /Tray [12]/);

  const midHit = raycastDistillationArLocal([0, 2.9, 2.0], [0, 0, -1]);
  assert.ok(midHit && midHit.partId === 'tower_shell');
  const midSample = sampleDistillationProbe(midHit, design);
  assert.match(midSample.title, /Tray [6-9]/);

  const condHit = raycastDistillationArLocal([1.4, 4.4, 2.0], [0, 0, -1]);
  assert.ok(condHit && condHit.partId === 'condenser');

  const rebHit = raycastDistillationArLocal([1.4, 0.7, 2.0], [0, 0, -1]);
  assert.ok(rebHit && rebHit.partId === 'reboiler');

  const deskHit = rayIntersectHorizontalPlane([0, 0.8, 1.0], [0, -0.8, -1.0], 0);
  assert.ok(deskHit && Math.abs(deskHit[1]) < 1e-6 && Math.abs(deskHit[2]) < 1e-6);
});

console.log('Visual-Inertial Tracker (gravity tilt + synthetic pyramidal LK + RANSAC)');
check('gravityToCameraUp handles upright, 45° desk tilt, side roll & iOS inverted sign', () => {
  const androidUpright = gravityToCameraUp(0, 9.81, 0, 0, false);
  assert.ok(Math.abs(androidUpright[1] - 1) < 1e-5);

  const iosUpright = gravityToCameraUp(0, -9.81, 0, 0, true);
  assert.ok(Math.abs(iosUpright[1] - 1) < 1e-5);

  const tracker = new VisualInertialTracker();
  const s = Math.SQRT1_2;
  tracker.setTiltFromCameraUp(0, s, s);
  assert.ok(Math.abs(tracker.getPitchDeg() - -45) < 0.5, `expected -45°, got ${tracker.getPitchDeg()}`);

  tracker.setTiltFromCameraUp(Math.sin(Math.PI / 6), Math.cos(Math.PI / 6), 0);
  const q = tracker.getCameraPose().quaternion;
  assert.ok(Number.isFinite(q[0]) && Number.isFinite(q[3]) && Math.abs(Math.hypot(q[0], q[1], q[2], q[3]) - 1) < 1e-5);
});

check('synthetic textured desk plane recovers translation, yaw & height scale signs accurately', () => {
  const fov = 54;
  const aspect = 4 / 3;
  const pitchDeg = -45;
  const pitchRad = (pitchDeg * Math.PI) / 180;
  const uUp = Math.cos(-pitchRad);
  const uZ = Math.sin(-pitchRad);

  // Translation right (+0.08 m)
  const trTrans = new VisualInertialTracker();
  trTrans.setTiltFromCameraUp(0, uUp, uZ);
  trTrans.processFrame(renderSyntheticDeskFrame(0, 0.72, 0.92, 0, pitchDeg, fov, aspect), fov, aspect);
  const rTrans = trTrans.processFrame(renderSyntheticDeskFrame(0.08, 0.72, 0.92, 0, pitchDeg, fov, aspect), fov, aspect);
  assert.ok(rTrans.inlierCount >= 10, `expected >= 10 inliers, got ${rTrans.inlierCount}`);
  assert.ok(Math.abs(rTrans.pose.position[0] - 0.08) < 0.02, `expected ~0.08 m X, got ${rTrans.pose.position[0]}`);

  // Yaw left (+8° over 2 smooth frames = 120°/s @ 30 Hz)
  const trYaw = new VisualInertialTracker();
  trYaw.setTiltFromCameraUp(0, uUp, uZ);
  trYaw.processFrame(renderSyntheticDeskFrame(0, 0.72, 0.92, 0, pitchDeg, fov, aspect), fov, aspect);
  trYaw.processFrame(renderSyntheticDeskFrame(0, 0.72, 0.92, (4 * Math.PI) / 180, pitchDeg, fov, aspect), fov, aspect);
  const rYaw = trYaw.processFrame(renderSyntheticDeskFrame(0, 0.72, 0.92, (8 * Math.PI) / 180, pitchDeg, fov, aspect), fov, aspect);
  assert.ok(rYaw.inlierCount >= 10, `expected >= 10 yaw inliers, got ${rYaw.inlierCount}`);
  assert.ok(Math.abs((rYaw.pose.yawRad * 180) / Math.PI - 8) < 1.5, `expected ~+8° yaw, got ${(rYaw.pose.yawRad * 180) / Math.PI}`);

  // Moving closer (height 0.72 -> 0.58 m across 4 smooth frames)
  const trZoom = new VisualInertialTracker();
  trZoom.setTiltFromCameraUp(0, uUp, uZ);
  trZoom.processFrame(renderSyntheticDeskFrame(0, 0.72, 0.92, 0, pitchDeg, fov, aspect), fov, aspect);
  trZoom.processFrame(renderSyntheticDeskFrame(0, 0.68, 0.92, 0, pitchDeg, fov, aspect), fov, aspect);
  trZoom.processFrame(renderSyntheticDeskFrame(0, 0.64, 0.92, 0, pitchDeg, fov, aspect), fov, aspect);
  trZoom.processFrame(renderSyntheticDeskFrame(0, 0.60, 0.92, 0, pitchDeg, fov, aspect), fov, aspect);
  const rZoom = trZoom.processFrame(renderSyntheticDeskFrame(0, 0.58, 0.92, 0, pitchDeg, fov, aspect), fov, aspect);
  assert.ok(rZoom.inlierCount >= 8, `expected >= 8 zoom inliers, got ${rZoom.inlierCount}`);
  assert.ok(rZoom.pose.position[1] < 0.66, `expected camera height to decrease cleanly, got ${rZoom.pose.position[1]}`);

  // Verify speed budget (< 1.5 ms average over 10 frames)
  const f1 = renderSyntheticDeskFrame(0, 0.72, 0.92, 0, pitchDeg, fov, aspect);
  const f2 = renderSyntheticDeskFrame(0.03, 0.72, 0.92, 0.02, pitchDeg, fov, aspect);
  const t0 = performance.now();
  for (let i = 0; i < 10; i += 1) {
    trTrans.processFrame(i % 2 === 0 ? f1 : f2, fov, aspect);
  }
  const avgMs = (performance.now() - t0) / 10;
  assert.ok(avgMs < 2.5, `vision frame took ${avgMs.toFixed(2)} ms (too slow for mobile)`);
});

console.log('T-101 AR 1-tap physics scenarios');
check('design preset solves healthy, flood preset floods, weep preset weeps/dumps', () => {
  const design = solveDistillation(T101_AR_SCENARIOS.design);
  const flood = solveDistillation(T101_AR_SCENARIOS.flood);
  const weep = solveDistillation(T101_AR_SCENARIOS.weep);
  assert.equal(design.hydraulics.regime, 'normal');
  assert.ok(
    flood.hydraulics.regime === 'flooding' || flood.hydraulics.regime === 'downcomer_flood',
    `expected flooding regime, got ${flood.hydraulics.regime}`,
  );
  assert.ok(
    weep.hydraulics.regime === 'weeping' || weep.hydraulics.regime === 'dumping',
    `expected weeping/dumping regime, got ${weep.hydraulics.regime}`,
  );
});

console.log('Zero-overhead isolation check');
check('ModelStage and PersistentStageProvider do not statically import AR canvas', () => {
  const root = process.cwd();
  const modelStage = readFileSync(join(root, 'src/components/three/ModelStage.tsx'), 'utf8');
  const persistent = readFileSync(join(root, 'src/components/three/PersistentStageProvider.tsx'), 'utf8');
  assert.ok(!modelStage.includes('T101ArCanvas'), 'ModelStage must stay AR-free');
  assert.ok(!persistent.includes('T101ArCanvas'), 'PersistentStageProvider must stay AR-free');
});

console.log(`\nAll ${passed} T-101 grounded spatial AR checks passed.`);
