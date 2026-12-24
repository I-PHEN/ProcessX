/**
 * Headless checks for the static batcher (src/lib/three/staticBatcher.ts): still parts are merged
 * one batch per material with the same picture, and anything that moves, hides, swaps material or
 * leaves the scene is handed back to its own mesh at once.
 *
 *   bun scripts/validate-static-batcher.ts
 */

import assert from 'node:assert/strict';
import * as THREE from 'three';
import { HIDDEN_LAYER, StaticBatcher, isBatchable } from '../src/lib/three/staticBatcher';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const SETTLED = 700; // just past the batcher's settle time
const steel = () => new THREE.MeshStandardMaterial({ color: '#888' });

function box(material: THREE.Material, x: number, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  m.position.set(x, y, z);
  return m;
}

/** Runs the batcher the way the stage does: matrices first, then one update. */
function tick(batcher: StaticBatcher, root: THREE.Object3D, now: number) {
  root.updateMatrixWorld(true);
  batcher.update(now);
}

function setup(meshes: THREE.Mesh[]) {
  const root = new THREE.Group();
  for (const m of meshes) root.add(m);
  const batcher = new StaticBatcher(root);
  tick(batcher, root, 0);
  tick(batcher, root, SETTLED);
  return { root, batcher };
}

const drawn = (m: THREE.Object3D) => m.layers.isEnabled(0);
const hidden = (m: THREE.Object3D) => m.layers.isEnabled(HIDDEN_LAYER) && !m.layers.isEnabled(0);

check('still parts that share a material become one batch; the originals hide but stay', () => {
  const mat = steel();
  const parts = [0, 2, 4, 6].map((x) => box(mat, x));
  const { root, batcher } = setup(parts);
  assert.deepEqual(batcher.stats(), { tracked: 4, batched: 4, batches: 1, rebuilds: 1 });
  assert.equal(batcher.output.children.length, 1);
  for (const p of parts) {
    assert.ok(hidden(p), 'original moved to the hidden layer');
    assert.equal(p.parent, root, 'original still in the scene');
    assert.equal(p.visible, true);
  }
  const batch = batcher.output.children[0] as THREE.Mesh;
  assert.equal(batch.material, mat, 'batch draws with the very same material');
  assert.equal(batch.geometry.attributes.position.count, 4 * 24);
  batch.geometry.computeBoundingBox();
  const bb = batch.geometry.boundingBox!;
  assert.ok(Math.abs(bb.min.x + 0.5) < 1e-6 && Math.abs(bb.max.x - 6.5) < 1e-6, 'parts merged in world position');
});

check('the very first pass batches at once, so the first frame is already cheap', () => {
  // A heavy first frame can stall a weak GPU (or the software renderer the speed budget runs on)
  // before the usual settle time has passed. Nothing has had a chance to move yet when the stage
  // starts, so the first pass batches straight away; anything that then moves is handed back.
  const mat = steel();
  const parts = [0, 2, 4].map((x) => box(mat, x));
  const root = new THREE.Group();
  for (const m of parts) root.add(m);
  const batcher = new StaticBatcher(root);
  batcher.update(0); // matrices never rendered yet: the batcher brings them up to date itself
  assert.equal(batcher.stats().batched, 3);
  const batch = batcher.output.children[0] as THREE.Mesh;
  batch.geometry.computeBoundingBox();
  assert.ok(Math.abs(batch.geometry.boundingBox!.max.x - 4.5) < 1e-6, 'parts merged where they stand');

  // A part mounted later still waits for the settle time, as before.
  const late = box(mat, 8);
  root.add(late);
  tick(batcher, root, 100);
  assert.ok(drawn(late), 'a part that appears later is not batched on sight');
  tick(batcher, root, 100 + SETTLED + 300);
  assert.equal(batcher.stats().batched, 4);
});

check('one batch per material, shadow setting and attribute layout', () => {
  const a = steel();
  const b = steel();
  const parts = [box(a, 0), box(a, 2), box(b, 4), box(b, 6), box(a, 8)];
  parts[4].castShadow = true;
  parts.push(box(a, 10));
  parts[5].castShadow = true;
  const { batcher } = setup(parts);
  assert.equal(batcher.stats().batches, 3);
});

check('ghosted parts merge, though they are see-through: one flat colour looks the same in any order', () => {
  const ghost = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.2, depthWrite: false });
  ghost.userData.flatGhost = true;
  const mat = steel();
  const parts = [0, 2, 4].map((x) => box(mat, x));
  const { root, batcher } = setup(parts);
  for (const p of parts) p.material = ghost;
  tick(batcher, root, 5000);
  assert.ok(parts.every(drawn), 'drawn as themselves at once');
  tick(batcher, root, 5000 + SETTLED + 300);
  assert.equal(batcher.stats().batches, 1);
  assert.equal((batcher.output.children[0] as THREE.Mesh).material, ghost);
});

check('transparent, shader, instanced and multi-material meshes are never batched', () => {
  const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.4 });
  const shader = new THREE.ShaderMaterial();
  const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(), steel(), 4);
  const multi = new THREE.Mesh(new THREE.BoxGeometry(), [steel(), steel()]);
  assert.equal(isBatchable(box(glass, 0)), false);
  assert.equal(isBatchable(box(shader, 0)), false);
  assert.equal(isBatchable(inst), false);
  assert.equal(isBatchable(multi), false);
  const custom = steel();
  custom.onBeforeCompile = () => {};
  assert.equal(isBatchable(box(custom, 0)), false);
  const { batcher } = setup([box(glass, 0), box(glass, 2), box(shader, 4), box(shader, 6)]);
  assert.equal(batcher.stats().batches, 0);
});

check('noBatch on a group keeps everything under it out of the batches (parts known to spin)', () => {
  const mat = steel();
  const still = [0, 2].map((x) => box(mat, x));
  const spin = new THREE.Group();
  spin.userData.noBatch = true;
  const inner = new THREE.Group();
  inner.add(box(mat, 4), box(mat, 6));
  spin.add(inner);
  const root = new THREE.Group();
  root.add(...still, spin);
  const batcher = new StaticBatcher(root);
  tick(batcher, root, 0);
  tick(batcher, root, SETTLED);
  assert.equal(batcher.stats().tracked, 2, 'the spinning group is not even tracked');
  assert.equal(batcher.stats().batched, 2);
  for (const m of inner.children) assert.ok(drawn(m));
});

check('a cylinder (several geometry groups, one material) is batchable', () => {
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 16), steel());
  assert.ok(cyl.geometry.groups.length > 1);
  assert.equal(isBatchable(cyl), true);
});

check('a part that moves leaves its batch at once and rejoins where it now stands', () => {
  const mat = steel();
  const parts = [0, 2, 4].map((x) => box(mat, x));
  const { root, batcher } = setup(parts);
  parts[1].position.y = 3;
  tick(batcher, root, 1000);
  assert.equal(batcher.stats().batches, 0, 'stale batch dropped on the next pass');
  for (const p of parts) assert.ok(drawn(p), 'originals drawn again while the batch is out of date');
  tick(batcher, root, 1000 + SETTLED + 300);
  assert.equal(batcher.stats().batched, 3);
  const batch = batcher.output.children[0] as THREE.Mesh;
  batch.geometry.computeBoundingBox();
  assert.ok(Math.abs(batch.geometry.boundingBox!.max.y - 3.5) < 1e-6, 'moved part merged at its new place');
});

check('a part that keeps moving stays out, and does not stop the rest from batching', () => {
  const mat = steel();
  const parts = [0, 2, 4, 6].map((x) => box(mat, x));
  const { root, batcher } = setup(parts);
  const spinner = parts[3];
  let now = SETTLED;
  for (let i = 0; i < 30; i++) {
    now += 100;
    spinner.rotation.y += 0.1;
    tick(batcher, root, now);
  }
  const s = batcher.stats();
  assert.equal(s.batched, 3, 'the three still parts are batched');
  assert.ok(drawn(spinner), 'the spinning part draws itself');
  const rebuilds = s.rebuilds;
  for (let i = 0; i < 30; i++) {
    now += 100;
    spinner.rotation.y += 0.1;
    tick(batcher, root, now);
  }
  assert.equal(batcher.stats().rebuilds, rebuilds, 'a moving part does not cause rebuild after rebuild');
});

check('at a very low frame rate a spinning part still counts as moving, so the rest batches', () => {
  // A slow device (or the software renderer the speed budget runs on) can take seconds per frame,
  // so passes arrive further apart than the moving window. A part that changes on every pass must
  // still be set aside, or it holds every rebuild back for good.
  const mat = steel();
  const parts = [0, 2, 4, 6].map((x) => box(mat, x));
  const root = new THREE.Group();
  for (const m of parts) root.add(m);
  const batcher = new StaticBatcher(root);
  const spinner = parts[3];
  let now = 0;
  for (let i = 0; i < 4; i++) {
    spinner.rotation.y += 0.1;
    tick(batcher, root, now);
    now += 4500;
  }
  assert.equal(batcher.stats().batched, 3, 'the three still parts are batched');
  assert.ok(drawn(spinner), 'the spinning part draws itself');
});

check('hiding a part (or its parent) or swapping its material drops the batch', () => {
  const mat = steel();
  const group = new THREE.Group();
  const parts = [0, 2, 4].map((x) => box(mat, x));
  group.add(parts[2]);
  const root = new THREE.Group();
  root.add(parts[0], parts[1], group);
  const batcher = new StaticBatcher(root);
  tick(batcher, root, 0);
  tick(batcher, root, SETTLED);
  assert.equal(batcher.stats().batched, 3);

  group.visible = false;
  tick(batcher, root, 2000);
  assert.equal(batcher.stats().batched, 2, 'rebuilt straight away without the hidden part');
  assert.ok(drawn(parts[2]), 'the hidden part is back on its own layer (still invisible via visible=false)');

  parts[0].material = new THREE.MeshStandardMaterial({ color: 'orange' });
  tick(batcher, root, 4000);
  assert.equal(batcher.stats().batches, 0, 'material swap (selection highlight) drops the batch');
  assert.ok(drawn(parts[0]) && drawn(parts[1]));
});

check('turning a part see-through (ghosting) hands it back at once', () => {
  const mats = [steel(), steel(), steel()];
  const parts = [box(mats[0], 0), box(mats[0], 2), box(mats[1], 4), box(mats[1], 6)];
  const { root, batcher } = setup(parts);
  assert.equal(batcher.stats().batches, 2);
  mats[0].transparent = true;
  mats[0].opacity = 0.2;
  tick(batcher, root, 1500);
  assert.equal(batcher.stats().batches, 1);
  assert.ok(drawn(parts[0]) && drawn(parts[1]));
  assert.ok(hidden(parts[2]) && hidden(parts[3]), 'unrelated batch kept');
});

check('a part that unmounts leaves no batch behind', () => {
  const mat = steel();
  const parts = [0, 2, 4].map((x) => box(mat, x));
  const { root, batcher } = setup(parts);
  root.remove(parts[0]);
  tick(batcher, root, 1500);
  assert.equal(batcher.stats().tracked, 2);
  assert.ok(batcher.stats().batched <= 2, 'the removed part is in no batch');
  for (const b of batcher.output.children as THREE.Mesh[]) {
    b.geometry.computeBoundingBox();
    assert.ok(b.geometry.boundingBox!.min.x > 1, 'what is left batched holds only the remaining parts');
  }
  assert.ok(drawn(parts[0]));
});

check('a mirrored part keeps its faces pointing outward', () => {
  const mat = steel();
  const a = box(mat, 0);
  const b = box(mat, 3);
  b.scale.x = -1;
  const { batcher } = setup([a, b]);
  const geo = (batcher.output.children[0] as THREE.Mesh).geometry;
  const pos = geo.attributes.position;
  const idx = geo.index!;
  const centre = new THREE.Vector3(3, 0, 0);
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const n = new THREE.Vector3();
  let checked = 0;
  for (let i = 0; i < idx.count; i += 3) {
    va.fromBufferAttribute(pos, idx.getX(i));
    if (va.x < 2) continue; // the mirrored box only
    vb.fromBufferAttribute(pos, idx.getX(i + 1));
    vc.fromBufferAttribute(pos, idx.getX(i + 2));
    n.subVectors(vc, vb).cross(new THREE.Vector3().subVectors(va, vb));
    const mid = va.clone().add(vb).add(vc).divideScalar(3).sub(centre);
    assert.ok(n.dot(mid) > 0, 'triangle winding faces out of the box');
    checked += 1;
  }
  assert.equal(checked, 12);
});

check('the merged batch is never picked and never collides; dispose restores every original', () => {
  const mat = steel();
  const parts = [0, 2].map((x) => box(mat, x));
  const { batcher } = setup(parts);
  const batch = batcher.output.children[0] as THREE.Mesh;
  assert.equal(batch.userData.noCollide, true);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
  ray.layers.enable(HIDDEN_LAYER);
  assert.equal(ray.intersectObject(batch).length, 0, 'batch is not pickable');
  const hits = ray.intersectObjects(parts);
  assert.equal(hits[0]?.object, parts[0], 'the real part is still pickable on the hidden layer');
  batcher.dispose();
  for (const p of parts) assert.ok(drawn(p));
  assert.equal(batcher.output.children.length, 0);
});

console.log(`\n${passed} static batcher checks passed`);
