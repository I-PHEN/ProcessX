'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { HIDDEN_LAYER, StaticBatcher } from '@/lib/three/staticBatcher';

/** `?batch=0` turns batching off, to compare pictures or rule it out while debugging. */
const BATCHING_OFF =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('batch') === '0';

/** Checks the scene for changes every this many frames. */
const FRAME_STRIDE = 2;

/**
 * Draws the still parts under `rootRef` as one merged mesh per material (see StaticBatcher), so the
 * plant costs a fraction of the draw calls with the same picture. The originals stay pickable:
 * this also turns on HIDDEN_LAYER for the pointer raycaster.
 */
export function StaticBatching({ rootRef, enabled = true }: { rootRef: RefObject<THREE.Object3D | null>; enabled?: boolean }) {
  const scene = useThree((s) => s.scene);
  const raycaster = useThree((s) => s.raycaster);
  const batcherRef = useRef<StaticBatcher | null>(null);
  // Starts one short of the stride so the very first frame runs a pass and is drawn batched.
  const frameRef = useRef(FRAME_STRIDE - 1);

  useEffect(() => {
    raycaster.layers.enable(HIDDEN_LAYER);
  }, [raycaster]);

  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || BATCHING_OFF || !root) return;
    const batcher = new StaticBatcher(root);
    batcherRef.current = batcher;
    scene.add(batcher.output);
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('perf') === '1') {
      (window as unknown as { __processxBatcher?: StaticBatcher }).__processxBatcher = batcher;
    }
    return () => {
      batcher.dispose();
      scene.remove(batcher.output);
      batcherRef.current = null;
    };
  }, [enabled, rootRef, scene]);

  useFrame(() => {
    const batcher = batcherRef.current;
    if (!batcher) return;
    frameRef.current = (frameRef.current + 1) % FRAME_STRIDE;
    if (frameRef.current === 0) batcher.update(performance.now());
  });

  return null;
}
