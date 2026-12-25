/**
 * Camera solidity: the pure maths behind StageCameraGuard.
 *
 * Kept free of React so `bun scripts/validate-camera-guard.ts` can check it headlessly.
 */

import * as THREE from 'three';

export interface HallBounds {
  /** Lowest the eye may sit, metres above the floor. */
  minEyeY: number;
  /** Smallest z the eye may reach (just in front of the back wall). */
  backWallZ: number;
  /** The eye stays within this distance of x = 0 (inside the side column lines). */
  halfWidthX: number;
  /** Largest z the eye may reach (the front of the hall is open). */
  frontZ: number;
  /**
   * When a wall or side limit stops the eye, it rises up to this height to keep its distance from
   * the target, instead of being pulled in (which read as the view zooming in on its own). Leave
   * unset to keep the old behaviour: the eye is simply clamped and the distance shrinks.
   */
  maxEyeY?: number;
  /**
   * What the eye may look at, for a scene wider than its machines (the power station and its city). Without it a drag
   * keeps the look-at point over the machines themselves.
   */
  reach?: { min: readonly [number, number, number]; max: readonly [number, number, number] };
}

/** Stand-off kept between the lens and any solid surface (m). */
export const SURFACE_MARGIN = 0.12;
/** How far the orbit target may leave the equipment footprint (m). */
export const TARGET_SLACK_XZ = 0.6;
export const TARGET_SLACK_TOP = 0.4;
export const TARGET_MIN_Y = 0.05;

const _ray = new THREE.Raycaster();
const _hits: THREE.Intersection[] = [];
const _box = new THREE.Box3();
const _boxHit = new THREE.Vector3();
const _move = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _shift = new THREE.Vector3();
const _clamped = new THREE.Vector3();
const _desired = new THREE.Vector3();
const _slideFrom = new THREE.Vector3();
const _slideTo = new THREE.Vector3();

function isVisibleInWorld(obj: THREE.Object3D): boolean {
  let o: THREE.Object3D | null = obj;
  while (o) {
    if (!o.visible) return false;
    o = o.parent;
  }
  return true;
}

/** A surface the camera should not pass through: drawn, writes depth, and not see-through. */
export function isSolidMaterial(material: THREE.Material | THREE.Material[]): boolean {
  const list = Array.isArray(material) ? material : [material];
  return list.some((m) => {
    if (!m || !m.visible) return false;
    if (m.depthWrite === false) return false; // liquids, vapour, flow ribbons, glows
    if (m.transparent && m.opacity < 0.5) return false; // ghosted steel you can see through
    return true;
  });
}

/** Every visible, solid mesh under `root`. */
export function collectColliders(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    if (mesh.userData.noCollide) return;
    if (!isSolidMaterial(mesh.material)) return;
    if (!isVisibleInWorld(mesh)) return;
    out.push(mesh);
  });
  return out;
}

/** World-space box around the colliders, or null when there are none. */
export function collidersBounds(colliders: THREE.Mesh[]): THREE.Box3 | null {
  const box = new THREE.Box3();
  for (const mesh of colliders) box.expandByObject(mesh);
  return box.isEmpty() ? null : box;
}

/** World boxes of a collider list, worked out once when the list was collected (see cacheColliderBoxes). */
const _worldBoxes = new WeakMap<THREE.Mesh[], THREE.Box3[]>();

function worldBox(mesh: THREE.Mesh, out: THREE.Box3): THREE.Box3 {
  const geo = mesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  return out.copy(geo.boundingBox!).applyMatrix4(mesh.matrixWorld);
}

/**
 * Works out each collider's world box once, for every sweep that uses this list. Moving a box into
 * the world costs eight matrix products; a thousand parts, a few sweeps a frame, every frame of a
 * drag, was a noticeable share of a phone's frame. The list itself is only as fresh as its last
 * collection (the guard re-collects every so often while the student interacts), and the boxes
 * only pick which parts get the exact test, which always uses the part's current position.
 */
export function cacheColliderBoxes(colliders: THREE.Mesh[]): void {
  _worldBoxes.set(
    colliders,
    colliders.map((mesh) => worldBox(mesh, new THREE.Box3())),
  );
}

/**
 * Raycast with the class method, not the instance's: the models switch picking off on many solid
 * meshes (`raycast={NO_RAYCAST}`) so clicks reach the part behind, but the lens must still collide.
 */
function raycastSolids(colliders: THREE.Mesh[], ray: THREE.Raycaster): THREE.Intersection | null {
  _hits.length = 0;
  const boxes = _worldBoxes.get(colliders);
  for (let i = 0; i < colliders.length; i++) {
    const mesh = colliders[i];
    // Cheap reject first: the move is a short segment, but Mesh.raycast only tests the infinite
    // ray against the bounding sphere, so a big merged part anywhere along the line of sight
    // would otherwise cost a test of every one of its triangles, every frame of an orbit.
    const box = boxes ? boxes[i] : worldBox(mesh, _box);
    if (!box.containsPoint(ray.ray.origin)) {
      const at = ray.ray.intersectBox(box, _boxHit);
      if (!at || at.distanceTo(ray.ray.origin) > ray.far) continue;
    }
    const proto = Object.getPrototypeOf(mesh) as { raycast: THREE.Mesh['raycast'] };
    proto.raycast.call(mesh, ray, _hits);
  }
  if (_hits.length === 0) return null;
  let best = _hits[0];
  for (const h of _hits) if (h.distance < best.distance) best = h;
  return best;
}

/**
 * Moves `from` toward `to` but stops SURFACE_MARGIN short of the first solid surface in the way.
 * Writes the reachable point to `out` and returns the surface's world normal, facing back toward
 * `from`, when something was in the way.
 */
export function sweep(
  colliders: THREE.Mesh[],
  from: THREE.Vector3,
  to: THREE.Vector3,
  out: THREE.Vector3,
  normalOut: THREE.Vector3 = _normal,
): THREE.Vector3 | null {
  _move.subVectors(to, from);
  const len = _move.length();
  out.copy(to);
  if (len < 1e-5 || colliders.length === 0) return null;
  _dir.copy(_move).divideScalar(len);
  _ray.set(from, _dir);
  _ray.near = 0;
  _ray.far = len + SURFACE_MARGIN;
  const hit = raycastSolids(colliders, _ray);
  if (!hit) return null;
  const travel = Math.max(0, hit.distance - SURFACE_MARGIN);
  out.copy(from).addScaledVector(_dir, Math.min(travel, len));
  if (!hit.face) return normalOut.copy(_dir).negate();
  _normalMatrix.getNormalMatrix(hit.object.matrixWorld);
  normalOut.copy(hit.face.normal).applyMatrix3(_normalMatrix).normalize();
  // Double-sided shells can report either face: point it back the way we came.
  if (normalOut.dot(_dir) > 0) normalOut.negate();
  return normalOut;
}

const _escapeTo = new THREE.Vector3();
const _escapeOut = new THREE.Vector3();
const _escapeNormal = new THREE.Vector3();

/**
 * True when the lens sits somewhere it could not back out of: zooming straight out along the line
 * of sight would hit steel. A preset or an old saved view can leave the camera inside a closed
 * shell; while that is so the guard lets it move freely, so a student is never shut in.
 */
export function isTrapped(colliders: THREE.Mesh[], pos: THREE.Vector3, target: THREE.Vector3): boolean {
  _escapeTo.subVectors(pos, target);
  const d = _escapeTo.length();
  if (d < 1e-4) return false;
  _escapeTo.multiplyScalar(Math.max(1.5, 2 / d)).add(pos);
  return sweep(colliders, pos, _escapeTo, _escapeOut, _escapeNormal) !== null;
}

export interface GuardStepResult {
  targetClamped: boolean;
  blocked: boolean;
  hallClamped: boolean;
}

/**
 * One guard step after the controls moved the camera from `last` to `pos` around `target`.
 * Mutates `pos` and `target` in place.
 */
export function guardCameraStep(
  pos: THREE.Vector3,
  last: THREE.Vector3,
  target: THREE.Vector3,
  bounds: THREE.Box3 | null,
  colliders: THREE.Mesh[],
  hall: HallBounds,
  /** False while the lens is trapped inside a shell (see isTrapped): only the hall applies. */
  collide = true,
): GuardStepResult {
  const result: GuardStepResult = { targetClamped: false, blocked: false, hallClamped: false };

  // 1. Keep the orbit target over the equipment. A pan moves camera and target together, so the
  //    camera is shifted by the same amount to keep the student's framing.
  if (hall.reach) {
    const { min, max } = hall.reach;
    _clamped.set(
      THREE.MathUtils.clamp(target.x, min[0], max[0]),
      THREE.MathUtils.clamp(target.y, min[1], max[1]),
      THREE.MathUtils.clamp(target.z, min[2], max[2]),
    );
  } else if (bounds) {
    _clamped.set(
      THREE.MathUtils.clamp(target.x, bounds.min.x - TARGET_SLACK_XZ, bounds.max.x + TARGET_SLACK_XZ),
      THREE.MathUtils.clamp(
        target.y,
        Math.max(TARGET_MIN_Y, bounds.min.y),
        Math.max(TARGET_MIN_Y, bounds.max.y + TARGET_SLACK_TOP),
      ),
      THREE.MathUtils.clamp(target.z, bounds.min.z - TARGET_SLACK_XZ, bounds.max.z + TARGET_SLACK_XZ),
    );
  } else {
    _clamped.set(target.x, Math.max(TARGET_MIN_Y, target.y), target.z);
  }
  if (!_clamped.equals(target)) {
    _shift.subVectors(_clamped, target);
    target.copy(_clamped);
    pos.add(_shift);
    result.targetClamped = true;
  }

  // 2. Stop at solid steel; slide along it if the move was glancing.
  _desired.copy(pos);
  const n = collide ? sweep(colliders, last, _desired, pos) : null;
  if (n) {
    result.blocked = true;
    _slideTo.subVectors(_desired, pos);
    _slideTo.addScaledVector(n, -_slideTo.dot(n));
    if (_slideTo.lengthSq() > 1e-8) {
      _slideFrom.copy(pos);
      _slideTo.add(pos);
      sweep(colliders, _slideFrom, _slideTo, pos);
    }
  }

  // 3. Stay above the floor and inside the hall. A view can start outside a limit (on a tall phone
  //    presets pull back to fit the screen), so a limit the eye was already past only stops it
  //    going further out rather than snapping it across the plant on the first touch.
  const before = _shift.copy(pos);
  const reach = pos.distanceTo(target);
  pos.y = Math.max(pos.y, Math.min(hall.minEyeY, last.y));
  pos.x = THREE.MathUtils.clamp(pos.x, Math.min(-hall.halfWidthX, last.x), Math.max(hall.halfWidthX, last.x));
  pos.z = THREE.MathUtils.clamp(pos.z, Math.min(hall.backWallZ, last.z), Math.max(hall.frontZ, last.z));
  const sideClamped = pos.x !== before.x || pos.z !== before.z;
  // A wall or side limit pulled the eye in: rise to keep the same distance from the target, so
  // orbiting along the limit does not zoom the view in by itself (and leave it zoomed in).
  if (sideClamped && hall.maxEyeY !== undefined) {
    const flat = Math.hypot(pos.x - target.x, pos.z - target.z);
    const rise = Math.sqrt(Math.max(0, reach * reach - flat * flat));
    const y = Math.min(hall.maxEyeY, Math.max(pos.y, target.y + rise));
    if (y > pos.y) {
      _desired.set(pos.x, y, pos.z);
      if (collide) sweep(colliders, _slideFrom.copy(pos), _desired, pos);
      else pos.copy(_desired);
    }
  }
  result.hallClamped = !before.equals(pos);

  return result;
}
