/**
 * Static batching for the equipment models: fewer draw calls, same picture, same interactivity.
 *
 * The models are written as hundreds of small meshes (bolts, ladders, brackets, nozzles), each a
 * draw call, and the plant has about 600 of them. Most never move and never change. This batcher
 * watches every mesh under the equipment root and, once a mesh has stood still for a moment,
 * merges it with the other still meshes that share its material into one mesh per material.
 *
 * Nothing about the models changes:
 * - The original meshes stay in the scene with their `visible` flags, events and materials. They
 *   are only moved to HIDDEN_LAYER, which the camera does not draw but the stage raycasters do
 *   test, so clicking, hover, probe pins and the camera guard all still see the real parts.
 * - Anything that moves, swaps material, changes visibility or rewrites its geometry is noticed
 *   within a few frames: its batch is dropped at once (originals return to the default layer) and
 *   rebuilt after the scene settles. Parts that keep changing (impellers, valve stems) stay out
 *   of the batch.
 * - Custom shaders (which read local positions), transparent and instanced meshes are never batched.
 *   Ghosted parts are (`material.userData.flatGhost`): one flat colour without depth looks the same
 *   in any order, and a ghosted machine is a hundred of them.
 * - `userData.noBatch` on a mesh, or on a group (for everything under it), keeps it out: use it for
 *   parts known to move all the time, such as an agitator shaft, so they are never batched first
 *   and handed back a moment later.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Layer the camera skips but the stage raycasters enable. */
export const HIDDEN_LAYER = 31;

/**
 * A mesh must be still this long before it joins a batch (ms). The exception is the batcher's very
 * first pass, when the stage starts: nothing has had a chance to move yet, so everything there is
 * batched at once and the first frame is as cheap as the rest. A heavy unbatched first frame can
 * stall a weak GPU (or the software renderer the speed budget runs on) for seconds, long before
 * the settle time would have passed. Anything that does move is handed back on the next pass.
 */
const SETTLE_MS = 600;
/**
 * A mesh that changed twice within this window counts as moving (ms). So does one that changed on
 * two passes in a row, however far apart they were: at a few frames a second (or one frame every
 * few seconds on a software renderer) a spinning part would otherwise never count as moving, and
 * its fresh change on every pass would hold every rebuild back for good.
 */
const MOVING_WINDOW_MS = 4000;
/** A moving mesh is reconsidered after it has been still this long (ms). */
const MOVING_COOLDOWN_MS = 8000;
/** Rebuilds are at least this far apart (ms). */
const MIN_REBUILD_GAP_MS = 900;
/** A batch needs at least this many meshes to be worth a merged copy. */
const MIN_BATCH = 2;

interface Tracked {
  mesh: THREE.Mesh;
  matrix: THREE.Matrix4;
  material: THREE.Material | THREE.Material[];
  geometry: THREE.BufferGeometry;
  geometryVersion: number;
  visible: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  lastChange: number;
  prevChange: number;
  /** Batcher pass of the last change (not counting the first sighting). */
  lastChangePass: number;
  movingUntil: number;
  /** Batch the mesh is drawn by, if any. */
  batchKey: string | null;
  /** The mesh's own layers, restored when it leaves its batch. */
  layerMask: number;
  /** Already offered to a batch since its last change (so a lone mesh does not force rebuilds). */
  considered: boolean;
}

export interface BatcherStats {
  tracked: number;
  batched: number;
  batches: number;
  rebuilds: number;
}

const KEEP_ATTRIBUTES = new Set(['position', 'normal', 'uv', 'color', 'tangent']);

function geometryVersion(geo: THREE.BufferGeometry): number {
  let v = geo.index ? geo.index.version : 0;
  for (const name in geo.attributes) {
    const attr = geo.attributes[name] as THREE.BufferAttribute;
    v += attr.version ?? 0;
  }
  return v;
}

/** Whether a mesh can ever be batched, whatever its state. */
export function isBatchable(mesh: THREE.Mesh): boolean {
  if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return false;
  if ((mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) return false;
  if (mesh.userData.noBatch || mesh.userData.staticBatch) return false;
  if (mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  const m = mesh.material;
  if (!m || Array.isArray(m)) return false;
  if ((m as THREE.ShaderMaterial).isShaderMaterial) return false;
  if ((m.transparent && !m.userData.flatGhost) || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
  const geo = mesh.geometry;
  if (!geo || !geo.attributes.position) return false;
  if ((geo as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) return false;
  // Groups only matter with a material array (rejected above); one material draws the whole geometry.
  if (Object.keys(geo.morphAttributes).length > 0) return false;
  if (geo.drawRange.start !== 0 || geo.drawRange.count !== Infinity) return false;
  for (const name in geo.attributes) {
    if ((geo.attributes[name] as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return false;
  }
  if (geo.index && (geo.index as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return false;
  return true;
}

/** Geometries merge only when their kept attributes have the same layout. */
function attributeSignature(geo: THREE.BufferGeometry): string {
  const parts: string[] = [geo.index ? 'i' : 'n'];
  for (const name of Object.keys(geo.attributes).sort()) {
    if (!KEEP_ATTRIBUTES.has(name)) continue;
    const a = geo.attributes[name] as THREE.BufferAttribute;
    parts.push(`${name}:${a.itemSize}:${a.array.constructor.name}:${a.normalized ? 1 : 0}`);
  }
  return parts.join(',');
}

function batchKeyOf(mesh: THREE.Mesh): string {
  const m = mesh.material as THREE.Material;
  return `${m.uuid}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}|${mesh.renderOrder}|${attributeSignature(mesh.geometry)}`;
}

/** Reverse every triangle's winding (for parts placed with a mirrored transform). */
function flipWinding(g: THREE.BufferGeometry): void {
  if (g.index) {
    const idx = g.index.array;
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const tmp = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = tmp;
    }
    return;
  }
  for (const name in g.attributes) {
    const a = g.attributes[name] as THREE.BufferAttribute;
    const arr = a.array;
    const n = a.itemSize;
    for (let v = 0; v + 2 < a.count; v += 3) {
      const b = (v + 1) * n;
      const c = (v + 2) * n;
      for (let k = 0; k < n; k++) {
        const tmp = arr[b + k];
        arr[b + k] = arr[c + k];
        arr[c + k] = tmp;
      }
    }
  }
}

export class StaticBatcher {
  private tracked = new Map<THREE.Mesh, Tracked>();
  private batches = new Map<string, { mesh: THREE.Mesh; members: Tracked[] }>();
  private seen = new Set<THREE.Mesh>();
  private lastRebuild = -Infinity;
  private rebuilds = 0;
  /** Number of update passes so far. */
  private pass = 0;
  readonly output = new THREE.Group();

  constructor(private readonly root: THREE.Object3D) {
    this.output.name = 'static_batches';
    this.output.matrixAutoUpdate = false;
  }

  stats(): BatcherStats {
    let batched = 0;
    for (const b of this.batches.values()) batched += b.members.length;
    return { tracked: this.tracked.size, batched, batches: this.batches.size, rebuilds: this.rebuilds };
  }

  /** Put every original back on its own layers and free the merged copies. */
  dispose(): void {
    for (const key of [...this.batches.keys()]) this.drop(key);
    this.tracked.clear();
  }

  /**
   * One pass: notice changes, drop stale batches, and rebuild what has settled.
   * Call every few frames; matrices are current from the previous render.
   */
  update(now: number): void {
    this.pass += 1;
    // The first pass can come before anything was rendered, so bring the matrices up to date.
    if (this.pass === 1) this.root.updateWorldMatrix(true, true);
    const seen = this.seen;
    seen.clear();
    this.walk(this.root, true, false, now);

    // Meshes that left the scene or can no longer be batched (unmounted, turned transparent).
    for (const [mesh, t] of this.tracked) {
      if (seen.has(mesh)) continue;
      if (t.batchKey) this.drop(t.batchKey);
      this.tracked.delete(mesh);
    }

    if (now - this.lastRebuild < MIN_REBUILD_GAP_MS) return;
    // Rebuild once every changed mesh has settled; moving parts are left out and do not hold it up.
    const dirtyKeys = new Set<string>();
    let waiting = false;
    for (const t of this.tracked.values()) {
      if (t.considered || t.batchKey || !t.visible || now < t.movingUntil) continue;
      if (now - t.lastChange < SETTLE_MS) waiting = true;
      else dirtyKeys.add(batchKeyOf(t.mesh));
    }
    if (!waiting && dirtyKeys.size > 0) this.rebuild(dirtyKeys, now);
  }

  private walk(obj: THREE.Object3D, parentVisible: boolean, parentOptedOut: boolean, now: number): void {
    const visible = parentVisible && obj.visible;
    const optedOut = parentOptedOut || Boolean(obj.userData.noBatch);
    if (!optedOut && obj !== this.output && (obj as THREE.Mesh).isMesh && isBatchable(obj as THREE.Mesh)) {
      this.observe(obj as THREE.Mesh, visible, now);
    }
    const children = obj.children;
    for (let i = 0; i < children.length; i++) {
      if (children[i] !== this.output) this.walk(children[i], visible, optedOut, now);
    }
  }

  private observe(mesh: THREE.Mesh, visible: boolean, now: number): void {
    this.seen.add(mesh);
    const t = this.tracked.get(mesh);
    if (!t) {
      this.tracked.set(mesh, {
        mesh,
        matrix: mesh.matrixWorld.clone(),
        material: mesh.material,
        geometry: mesh.geometry,
        geometryVersion: geometryVersion(mesh.geometry),
        visible,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        renderOrder: mesh.renderOrder,
        lastChange: this.pass === 1 ? now - SETTLE_MS : now,
        prevChange: -Infinity,
        lastChangePass: -Infinity,
        movingUntil: 0,
        batchKey: null,
        layerMask: mesh.layers.mask,
        considered: false,
      });
      return;
    }
    const gv = geometryVersion(mesh.geometry);
    const changed =
      !t.matrix.equals(mesh.matrixWorld) ||
      t.material !== mesh.material ||
      t.geometry !== mesh.geometry ||
      t.geometryVersion !== gv ||
      t.visible !== visible ||
      t.castShadow !== mesh.castShadow ||
      t.receiveShadow !== mesh.receiveShadow ||
      t.renderOrder !== mesh.renderOrder;
    if (!changed) return;
    t.matrix.copy(mesh.matrixWorld);
    t.material = mesh.material;
    t.geometry = mesh.geometry;
    t.geometryVersion = gv;
    t.visible = visible;
    t.castShadow = mesh.castShadow;
    t.receiveShadow = mesh.receiveShadow;
    t.renderOrder = mesh.renderOrder;
    if (now - t.prevChange < MOVING_WINDOW_MS || t.lastChangePass === this.pass - 1) {
      t.movingUntil = now + MOVING_COOLDOWN_MS;
    }
    t.lastChangePass = this.pass;
    t.prevChange = t.lastChange;
    t.lastChange = now;
    t.considered = false;
    if (t.batchKey) this.drop(t.batchKey);
  }

  /** Rebuild the batches for the given keys from every settled, visible, still mesh that has them. */
  private rebuild(keys: Set<string>, now: number): void {
    const groups = new Map<string, Tracked[]>();
    for (const t of this.tracked.values()) {
      if (!t.visible || now < t.movingUntil || now - t.lastChange < SETTLE_MS) continue;
      const key = batchKeyOf(t.mesh);
      if (!keys.has(key)) continue;
      let list = groups.get(key);
      if (!list) groups.set(key, (list = []));
      list.push(t);
    }
    for (const [key, members] of groups) {
      this.drop(key);
      for (const t of members) t.considered = true;
      if (members.length < MIN_BATCH) continue;
      const parts: THREE.BufferGeometry[] = [];
      for (const t of members) {
        const src = t.mesh.geometry;
        const g = new THREE.BufferGeometry();
        for (const name in src.attributes) {
          if (KEEP_ATTRIBUTES.has(name)) g.setAttribute(name, (src.attributes[name] as THREE.BufferAttribute).clone());
        }
        if (src.index) g.setIndex(src.index.clone());
        g.applyMatrix4(t.mesh.matrixWorld);
        if (t.mesh.matrixWorld.determinant() < 0) flipWinding(g);
        parts.push(g);
      }
      const merged = mergeGeometries(parts, false);
      for (const g of parts) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      const first = members[0].mesh;
      const batch = new THREE.Mesh(merged, first.material);
      batch.name = `static_batch_${members.length}`;
      batch.castShadow = first.castShadow;
      batch.receiveShadow = first.receiveShadow;
      batch.renderOrder = first.renderOrder;
      batch.matrixAutoUpdate = false;
      batch.raycast = () => {};
      batch.userData.noCollide = true;
      batch.userData.staticBatch = true;
      this.output.add(batch);
      this.batches.set(key, { mesh: batch, members });
      for (const t of members) {
        t.batchKey = key;
        t.layerMask = t.mesh.layers.mask;
        t.mesh.layers.set(HIDDEN_LAYER);
      }
    }
    this.lastRebuild = now;
    this.rebuilds += 1;
  }

  private drop(key: string): void {
    const b = this.batches.get(key);
    if (!b) return;
    for (const t of b.members) {
      t.batchKey = null;
      t.considered = false;
      t.mesh.layers.mask = t.layerMask;
    }
    this.output.remove(b.mesh);
    b.mesh.geometry.dispose();
    this.batches.delete(key);
  }
}
