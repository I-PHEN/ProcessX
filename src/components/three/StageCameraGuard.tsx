'use client';

/**
 * StageCameraGuard — makes the lab camera behave like it is standing in a real plant hall.
 *
 * Without it, a student could zoom straight through a vessel wall, pan the unit off screen into an
 * empty void, or orbit below the floor and see the equipment from underneath. After OrbitControls
 * moves the camera each frame, this guard:
 *
 * 1. keeps the orbit target over the equipment (so panning can never lose the unit),
 * 2. stops the camera at solid steel instead of passing through it, sliding along the surface
 *    when the move was a glancing one. Open cutaways, see-through ghosted steel and liquids stay
 *    passable, so a student can still look inside a sectioned unit,
 * 3. keeps the eye above the floor and in front of the back wall.
 *
 * Preset glides and snaps are authored to be valid and are never blocked: the camera rig marks the
 * guard busy while it moves the camera itself. The maths lives in `@/lib/three/cameraGuard`.
 */

import { useEffect, useRef, type MutableRefObject, type RefObject } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  cacheColliderBoxes,
  collectColliders,
  collidersBounds,
  guardCameraStep,
  isTrapped,
  type HallBounds,
} from '@/lib/three/cameraGuard';

export type { HallBounds } from '@/lib/three/cameraGuard';

/** Shared between the camera rig and the guard so preset moves are never fought. */
export interface CameraGuardSignal {
  /** True while the rig is gliding the camera to a preset or target. */
  busy: boolean;
  /** Set when the rig teleported the camera; the guard re-baselines on the next frame. */
  reset: boolean;
}

export function createCameraGuardSignal(): CameraGuardSignal {
  return { busy: false, reset: true };
}

interface OrbitLike {
  target: THREE.Vector3;
  addEventListener: (type: 'start' | 'end', fn: () => void) => void;
  removeEventListener: (type: 'start' | 'end', fn: () => void) => void;
}

/** Re-collect colliders at most this often while the student keeps interacting (ms). */
const COLLIDER_REFRESH_MS = 1500;

export function StageCameraGuard({
  enabled,
  controlsRef,
  equipmentRef,
  hallRef,
  signalRef,
  hall,
  contentKey,
}: {
  enabled: boolean;
  controlsRef: RefObject<OrbitLike | null>;
  equipmentRef: RefObject<THREE.Group | null>;
  /** Hall steel the lens also bumps into (columns, pipe rack); not part of the orbit footprint. */
  hallRef?: RefObject<THREE.Object3D | null>;
  signalRef: MutableRefObject<CameraGuardSignal>;
  hall: HallBounds;
  /** Changes whenever the visible equipment changes (model, shell view, teardown, isolate…). */
  contentKey: string;
}) {
  const camera = useThree((s) => s.camera);
  const lastPosRef = useRef(new THREE.Vector3());
  const hasBaselineRef = useRef(false);
  const collidersRef = useRef<THREE.Mesh[]>([]);
  const boundsRef = useRef<THREE.Box3 | null>(null);
  const refreshedAtRef = useRef(0);
  const dirtyRef = useRef(true);
  const interactingRef = useRef(false);
  const trappedRef = useRef(false);
  const checkTrapRef = useRef(true);

  useEffect(() => {
    dirtyRef.current = true;
    checkTrapRef.current = true;
  }, [contentKey]);

  // The first collision pass needs a bounding box for every part (about 800 on the plant), which
  // three works out on first use: on a phone that held up the first frame of the first drag for a
  // tenth of a second. Work them out while the page is idle instead.
  useEffect(() => {
    if (!enabled) return;
    let idle = 0;
    const warm = () => {
      for (const root of [equipmentRef.current, hallRef?.current]) {
        root?.traverse((obj) => {
          const mesh = obj as THREE.Mesh &
            Partial<Pick<THREE.InstancedMesh, 'boundingBox' | 'boundingSphere' | 'computeBoundingBox' | 'computeBoundingSphere'>>;
          if (!mesh.isMesh || !mesh.geometry) return;
          if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
          if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
          // Instanced meshes keep their own box around every instance.
          if (mesh.boundingBox === null) mesh.computeBoundingBox?.();
          if (mesh.boundingSphere === null) mesh.computeBoundingSphere?.();
        });
      }
    };
    const timer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(warm, { timeout: 2_000 });
      else warm();
    }, 800);
    return () => {
      window.clearTimeout(timer);
      if (idle && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle);
    };
  }, [enabled, contentKey, equipmentRef, hallRef]);

  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl || !enabled) return;
    const onStart = () => {
      interactingRef.current = true;
      dirtyRef.current = true;
    };
    const onEnd = () => {
      interactingRef.current = false;
    };
    ctrl.addEventListener('start', onStart);
    ctrl.addEventListener('end', onEnd);
    return () => {
      ctrl.removeEventListener('start', onStart);
      ctrl.removeEventListener('end', onEnd);
    };
  }, [controlsRef, enabled]);

  // Default priority: runs after OrbitControls (drei updates them at -1) and after the camera rig.
  useFrame(() => {
    const signal = signalRef.current;
    const ctrl = controlsRef.current;
    if (!enabled || !ctrl) {
      hasBaselineRef.current = false;
      return;
    }

    if (signal.busy || signal.reset || !hasBaselineRef.current) {
      signal.reset = false;
      lastPosRef.current.copy(camera.position);
      hasBaselineRef.current = true;
      checkTrapRef.current = true;
      return;
    }

    // Nothing moved this frame (a pan moves the camera too, so the target is covered as well).
    const last = lastPosRef.current;
    if (camera.position.distanceToSquared(last) < 1e-10) return;

    const now = performance.now();
    const stale = interactingRef.current && now - refreshedAtRef.current > COLLIDER_REFRESH_MS;
    const root = equipmentRef.current;
    if ((dirtyRef.current || stale) && root) {
      root.updateMatrixWorld(true);
      const equipment = collectColliders(root);
      boundsRef.current = collidersBounds(equipment);
      const hallRoot = hallRef?.current;
      collidersRef.current = hallRoot ? [...equipment, ...collectColliders(hallRoot)] : equipment;
      cacheColliderBoxes(collidersRef.current);
      refreshedAtRef.current = now;
      dirtyRef.current = false;
    }

    // A new view (preset, snap, first frame) might start inside a closed shell. Check once, and
    // keep checking while trapped, so collisions only switch on once the lens is in the open.
    if (checkTrapRef.current || trappedRef.current) {
      trappedRef.current = isTrapped(collidersRef.current, last, ctrl.target);
      checkTrapRef.current = false;
    }

    guardCameraStep(
      camera.position,
      last,
      ctrl.target,
      boundsRef.current,
      collidersRef.current,
      hall,
      !trappedRef.current,
    );
    last.copy(camera.position);
  });

  return null;
}
