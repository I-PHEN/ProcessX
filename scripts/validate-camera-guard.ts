/**
 * Headless checks for the lab camera guard (src/lib/three/cameraGuard.ts):
 * the lens never passes through solid steel, never leaves the hall, never loses the unit,
 * and still slips through liquids, see-through steel and open cutaways.
 *
 *   bun scripts/validate-camera-guard.ts
 */

import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  cacheColliderBoxes,
  collectColliders,
  collidersBounds,
  guardCameraStep,
  isTrapped,
  SURFACE_MARGIN,
  TARGET_SLACK_XZ,
  type HallBounds,
} from '../src/lib/three/cameraGuard';

const HALL: HallBounds = { minEyeY: 0.15, backWallZ: -8, halfWidthX: 13, frontZ: 60 };
const steel = () => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });

/** A 1.4 m wide, 2 m tall closed vessel standing on the floor at the origin. */
function vessel(material: THREE.Material = steel(), thetaLength = Math.PI * 2) {
  const root = new THREE.Group();
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.7, 0.7, 2, 48, 1, false, 0, thetaLength),
    material,
  );
  shell.position.y = 1.2;
  root.add(shell);
  root.updateMatrixWorld(true);
  return root;
}

function step(root: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, target = new THREE.Vector3(0, 1.2, 0)) {
  const colliders = collectColliders(root);
  const pos = to.clone();
  const res = guardCameraStep(pos, from.clone(), target, collidersBounds(colliders), colliders, HALL);
  return { pos, target, res };
}

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('camera guard');

check('a dolly into a closed vessel stops short of the wall', () => {
  const { pos, res } = step(vessel(), new THREE.Vector3(0, 1.2, 3), new THREE.Vector3(0, 1.2, 0.3));
  assert.ok(res.blocked);
  assert.ok(pos.z >= 0.7 + SURFACE_MARGIN * 0.8,  `camera at z=${pos.z.toFixed(3)} is inside the shell`);
});

check('a glancing move slides along the wall instead of sticking', () => {
  const from = new THREE.Vector3(-0.8, 1.2, 0.9);
  const { pos, res } = step(vessel(), from, new THREE.Vector3(0.4, 1.2, 0.5));
  assert.ok(res.blocked);
  assert.ok(pos.distanceTo(from) > 0.05, 'camera did not move at all');
  assert.ok(Math.hypot(pos.x, pos.z) >= 0.7, 'slid into the shell');
});

check('moving away from a wall is never blocked', () => {
  const from = new THREE.Vector3(0, 1.2, 0.85);
  const to = new THREE.Vector3(0, 1.2, 2.5);
  const { pos, res } = step(vessel(), from, to);
  assert.equal(res.blocked, false);
  assert.ok(pos.distanceTo(to) < 1e-6);
});

check('liquids (no depth write) are passable', () => {
  const liquid = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
  const { res } = step(vessel(liquid), new THREE.Vector3(0, 1.2, 3), new THREE.Vector3(0, 1.2, 0.3));
  assert.equal(res.blocked, false);
});

check('see-through ghosted steel is passable, glass that reads as solid is not', () => {
  const ghost = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.2 });
  assert.equal(step(vessel(ghost), new THREE.Vector3(0, 1.2, 3), new THREE.Vector3(0, 1.2, 0.3)).res.blocked, false);
  const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.7 });
  assert.equal(step(vessel(glass), new THREE.Vector3(0, 1.2, 3), new THREE.Vector3(0, 1.2, 0.3)).res.blocked, true);
});

check('an open cutaway lets the lens look inside', () => {
  // CylinderGeometry sweeps theta from +z toward +x, so a 270° shell leaves the -x/+z quarter open.
  const from = new THREE.Vector3(-1.6, 1.2, 1.6);
  const to = new THREE.Vector3(-0.3, 1.2, 0.3);
  assert.equal(step(vessel(steel(), Math.PI * 1.5), from, to).res.blocked, false);
  assert.equal(step(vessel(), from, to).res.blocked, true, 'the same move into a closed shell must stop');
});

check('the eye never drops below the floor', () => {
  const { pos } = step(new THREE.Group(), new THREE.Vector3(3, 0.5, 3), new THREE.Vector3(3, -1.5, 3));
  assert.ok(pos.y >= HALL.minEyeY);
});

check('the eye stays in front of the back wall and inside the hall', () => {
  const { pos } = step(new THREE.Group(), new THREE.Vector3(0, 2, -6), new THREE.Vector3(80, 2, -30));
  assert.ok(pos.z >= HALL.backWallZ);
  assert.ok(pos.x <= HALL.halfWidthX);
});

check('a view framed outside the hall is not snapped back on the first touch', () => {
  // Phones pull a preset back along its line of sight to fit a tall screen, which can leave the
  // eye past the hall's side line. The first orbit step must not teleport it inside.
  const from = new THREE.Vector3(HALL.halfWidthX + 17, 9, 12);
  const to = from.clone().add(new THREE.Vector3(-0.05, 0, 0.12));
  const { pos } = step(vessel(), from, to, new THREE.Vector3(0, 1.2, 0));
  assert.ok(pos.distanceTo(to) < 1e-6, `eye jumped ${pos.distanceTo(to).toFixed(2)} m`);
});

check('a view outside the hall may come back in but not go further out', () => {
  const from = new THREE.Vector3(HALL.halfWidthX + 5, 3, 12);
  const out = step(vessel(), from, from.clone().add(new THREE.Vector3(0.5, 0, 0))).pos;
  assert.ok(Math.abs(out.x - from.x) < 1e-6, `eye moved further out to x=${out.x.toFixed(2)}`);
  const back = step(vessel(), from, from.clone().add(new THREE.Vector3(-0.5, 0, 0))).pos;
  assert.ok(Math.abs(back.x - (from.x - 0.5)) < 1e-6, 'eye could not come back toward the hall');
  const low = new THREE.Vector3(2, 0.05, 6);
  const up = step(vessel(), low, low.clone().add(new THREE.Vector3(0, -0.02, 0.1))).pos;
  assert.ok(Math.abs(up.y - low.y) < 1e-6, `eye below the floor was moved to y=${up.y.toFixed(3)}`);
});

check('orbiting along a limit keeps the distance by rising, instead of zooming in', () => {
  const hall: HallBounds = { ...HALL, maxEyeY: 40 };
  const target = new THREE.Vector3(0, 1.2, 0);
  const from = new THREE.Vector3(6, 4, -6);
  const to = new THREE.Vector3(2, 4, -14); // past the back limit at z = -8
  const reach = to.distanceTo(target);
  const pos = to.clone();
  const res = guardCameraStep(pos, from, target, null, [], hall);
  assert.ok(res.hallClamped);
  assert.ok(pos.z >= hall.backWallZ);
  assert.ok(Math.abs(pos.distanceTo(target) - reach) < 1e-6, `distance ${pos.distanceTo(target).toFixed(3)} vs ${reach.toFixed(3)}`);
  assert.ok(pos.y > to.y, 'the eye rose');
});

check('the rise stops at the height cap, and without a cap the old clamp applies', () => {
  const target = new THREE.Vector3(0, 1.2, 0);
  const to = new THREE.Vector3(0, 2, -40);
  const capped = to.clone();
  guardCameraStep(capped, new THREE.Vector3(0, 2, -6), target, null, [], { ...HALL, maxEyeY: 6 });
  assert.equal(capped.y, 6);
  const plain = to.clone();
  guardCameraStep(plain, new THREE.Vector3(0, 2, -6), target, null, [], HALL);
  assert.equal(plain.y, 2);
  assert.equal(plain.z, HALL.backWallZ);
});

check('rising along a limit still stops under solid steel', () => {
  const roof = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 10), steel());
  roof.position.set(0, 6, -8);
  const root = new THREE.Group();
  root.add(roof);
  root.updateMatrixWorld(true);
  const colliders = collectColliders(root);
  const pos = new THREE.Vector3(0, 3, -20);
  guardCameraStep(pos, new THREE.Vector3(0, 3, -6), new THREE.Vector3(0, 1.2, 0), null, colliders, { ...HALL, maxEyeY: 40 });
  assert.ok(pos.y < 6 - 0.1, `eye at y=${pos.y.toFixed(2)} went through the roof`);
});

check('a scene wider than its machines may be looked at from end to end, and no further', () => {
  const hall: HallBounds = { ...HALL, reach: { min: [-20, 0.3, -32], max: [20, 12, 12] } };
  const bounds = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
  // Looking at the city, far from the machines: the first drag must not pull the view home.
  const from = new THREE.Vector3(0.5, 5.6, -4.8);
  const to = from.clone().add(new THREE.Vector3(0.1, 0, 0.1));
  const target = new THREE.Vector3(-2.4, 3.6, -30);
  const pos = to.clone();
  assert.equal(guardCameraStep(pos, from, target, bounds, [], hall).targetClamped, false);
  assert.ok(pos.distanceTo(to) < 1e-6, `eye jumped ${pos.distanceTo(to).toFixed(2)} m`);
  const off = new THREE.Vector3(0, 3, 60);
  guardCameraStep(new THREE.Vector3(0, 5, 70), new THREE.Vector3(0, 5, 70), off, bounds, [], hall);
  assert.equal(off.z, 12);
});

check('panning far away keeps the target over the unit and keeps the framing', () => {
  const root = vessel();
  const from = new THREE.Vector3(0, 1.6, 4);
  const pan = new THREE.Vector3(12, -3, 0);
  const target = new THREE.Vector3(0, 1.2, 0).add(pan);
  const { pos, target: t, res } = step(root, from, from.clone().add(pan), target);
  assert.ok(res.targetClamped);
  assert.ok(t.x <= 0.7 + TARGET_SLACK_XZ + 1e-6, `target x=${t.x}`);
  assert.ok(t.y >= 0.05, `target y=${t.y}`);
  // Same offset from target as before the clamp: the student's view direction is kept.
  const before = from.clone().add(pan).sub(new THREE.Vector3(0, 1.2, 0).add(pan));
  const after = pos.clone().sub(t);
  assert.ok(before.distanceTo(after) < 0.2, 'framing changed');
});

check('meshes with picking switched off still collide', () => {
  const root = vessel();
  (root.children[0] as THREE.Mesh).raycast = () => {};
  const { res } = step(root, new THREE.Vector3(0, 1.2, 3), new THREE.Vector3(0, 1.2, 0.3));
  assert.ok(res.blocked);
});

check('hidden parts do not collide', () => {
  const root = vessel();
  root.children[0].visible = false;
  const { res } = step(root, new THREE.Vector3(0, 1.2, 3), new THREE.Vector3(0, 1.2, 0.3));
  assert.equal(res.blocked, false);
});

check('a lens left inside a closed shell is reported trapped, and can back out', () => {
  const root = vessel();
  const colliders = collectColliders(root);
  const target = new THREE.Vector3(0, 1.2, 0);
  assert.equal(isTrapped(colliders, new THREE.Vector3(0, 1.2, 0.4), target), true);
  assert.equal(isTrapped(colliders, new THREE.Vector3(0, 1.2, 3), target), false);
  const pos = new THREE.Vector3(0, 1.2, 2.5);
  const res = guardCameraStep(pos, new THREE.Vector3(0, 1.2, 0.4), target, null, colliders, HALL, false);
  assert.equal(res.blocked, false);
  assert.ok(pos.z > 2.4);
});

check('a collider list with its world boxes cached blocks exactly like a fresh one', () => {
  const root = vessel();
  root.position.set(2, 0, -1);
  root.updateMatrixWorld(true);
  const colliders = collectColliders(root);
  const fresh = colliders.slice();
  cacheColliderBoxes(colliders);
  const target = new THREE.Vector3(2, 1.2, -1);
  for (const [from, to] of [
    [new THREE.Vector3(2, 1.2, 2), new THREE.Vector3(2, 1.2, -0.7)],
    [new THREE.Vector3(1.2, 1.2, -0.1), new THREE.Vector3(2.8, 1.2, -0.3)],
  ] as const) {
    const a = to.clone();
    const b = to.clone();
    const ra = guardCameraStep(a, from, target.clone(), null, colliders, HALL);
    const rb = guardCameraStep(b, from, target.clone(), null, fresh, HALL);
    assert.equal(ra.blocked, rb.blocked);
    assert.ok(a.distanceTo(b) < 1e-6, `cached ${a.toArray()} vs fresh ${b.toArray()}`);
  }
});

console.log(`\n${passed} camera guard checks passed`);
