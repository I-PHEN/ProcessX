/**
 * Deterministic validation suite for T-101 Android WebXR Tabletop AR.
 * Verifies tabletop dimensions, facing-yaw math, cross-device classification,
 * real solver hydraulic scenarios, and zero static AR coupling in ModelStage.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
import { solveDistillation } from '../src/lib/distillation/solver';

let passed = 0;

function check(label: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✓ ${label}`);
}

console.log('T-101 tabletop AR geometry & orientation');
check('default 1× tabletop scale fits cleanly on a desk (~0.55 m tall)', () => {
  const d = t101TabletopDimensionsM(1.0);
  assert.ok(d.heightM >= 0.48 && d.heightM <= 0.65, `unexpected tabletop height ${d.heightM} m`);
  assert.ok(d.widthM >= 0.4 && d.widthM <= 0.58, `unexpected tabletop width ${d.widthM} m`);
  assert.ok(d.depthM >= 0.15 && d.depthM <= 0.28, `unexpected tabletop depth ${d.depthM} m`);
});

check('scale multiplier clamps cleanly against invalid or extreme values', () => {
  assert.equal(clampArScaleMultiplier(Number.NaN), 1.0);
  assert.equal(clampArScaleMultiplier(0.01), 0.4);
  assert.equal(clampArScaleMultiplier(99), 2.0);
  const small = t101TabletopDimensionsM(0.6);
  const large = t101TabletopDimensionsM(1.5);
  assert.ok(large.heightM > small.heightM * 2.2);
});

check('computeFacingYaw rotates +Z cutaway face toward the user camera', () => {
  // User standing at +Z looking toward origin -> yaw = 0
  assert.ok(Math.abs(computeFacingYaw([0, 1.2, 1.5], [0, 0, 0]) - 0) < 1e-6);
  // User standing at +X -> yaw = +PI/2
  assert.ok(Math.abs(computeFacingYaw([1.5, 1.2, 0], [0, 0, 0]) - Math.PI / 2) < 1e-6);
  // User standing at -Z -> |yaw| = PI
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

console.log('Zero-overhead isolation check');
check('ModelStage and PersistentStageProvider do not statically import AR canvas', () => {
  const root = process.cwd();
  const modelStage = readFileSync(join(root, 'src/components/three/ModelStage.tsx'), 'utf8');
  const persistent = readFileSync(join(root, 'src/components/three/PersistentStageProvider.tsx'), 'utf8');
  assert.ok(!modelStage.includes('T101ArCanvas'), 'ModelStage must stay AR-free');
  assert.ok(!persistent.includes('T101ArCanvas'), 'PersistentStageProvider must stay AR-free');
});

console.log(`\nAll ${passed} T-101 tabletop AR checks passed.`);
