/**
 * Fast pure local-space raycaster & horizontal desk-plane intersector for T-101 Tabletop AR.
 * Connects center-screen AR camera aim directly to `DISTILLATION_PROBE_VOLUME` and
 * `sampleDistillationProbe` with zero React/Three mesh raycast overhead.
 */

import { DISTILLATION_PROBE_VOLUME } from '@/lib/distillation/probe';
import { probeVolumeHit, type StageProbeHit } from '@/lib/three/probe';

interface PartAabb {
  partId: string;
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

const T101_AR_COMPONENT_BOXES: readonly PartAabb[] = [
  { partId: 'condenser', min: [0.82, 4.0, -0.46], max: [2.1, 4.9, 0.46] },
  { partId: 'reflux_drum', min: [0.82, 2.9, -0.46], max: [2.1, 3.88, 0.46] },
  { partId: 'reboiler', min: [0.72, 0.2, -0.56], max: [2.28, 1.28, 0.56] },
  { partId: 'feed_pump', min: [-1.98, 0.12, -0.56], max: [-0.68, 1.28, 0.56] },
];

function rayIntersectAabb(
  origin: readonly [number, number, number],
  dir: readonly [number, number, number],
  min: readonly [number, number, number],
  max: readonly [number, number, number],
): number | null {
  let tMin = -Infinity;
  let tMax = Infinity;

  for (let i = 0; i < 3; i += 1) {
    const o = origin[i];
    const d = dir[i];
    if (Math.abs(d) < 1e-8) {
      if (o < min[i] || o > max[i]) return null;
      continue;
    }
    let t1 = (min[i] - o) / d;
    let t2 = (max[i] - o) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (tMax < 0) return null;
  return tMin >= 0 ? tMin : tMax;
}

/**
 * Casts a ray in `DistillationColumnModel` local metres against the 4 primary side vessels
 * plus the main column shell cylinder (`DISTILLATION_PROBE_VOLUME`).
 */
export function raycastDistillationArLocal(
  localOrigin: readonly [number, number, number],
  localDir: readonly [number, number, number],
): StageProbeHit | null {
  let bestT = Infinity;
  let bestHit: StageProbeHit | null = null;

  for (const box of T101_AR_COMPONENT_BOXES) {
    const t = rayIntersectAabb(localOrigin, localDir, box.min, box.max);
    if (t !== null && t >= 0 && t < bestT) {
      bestT = t;
      bestHit = {
        partId: box.partId,
        point: [
          localOrigin[0] + localDir[0] * t,
          localOrigin[1] + localDir[1] * t,
          localOrigin[2] + localDir[2] * t,
        ],
      };
    }
  }

  const colHit = probeVolumeHit(
    [localOrigin[0], localOrigin[1], localOrigin[2]],
    [localDir[0], localDir[1], localDir[2]],
    DISTILLATION_PROBE_VOLUME,
  );
  if (colHit) {
    const tCol = Math.hypot(
      colHit.point[0] - localOrigin[0],
      colHit.point[1] - localOrigin[1],
      colHit.point[2] - localOrigin[2],
    );
    const dirLen = Math.hypot(localDir[0], localDir[1], localDir[2]) || 1;
    const normalizedT = tCol / dirLen;
    if (normalizedT < bestT) {
      bestHit = colHit;
    }
  }

  return bestHit;
}

/** Intersects a world-space ray with the horizontal desk plane `Y = planeY`. */
export function rayIntersectHorizontalPlane(
  worldOrigin: readonly [number, number, number],
  worldDir: readonly [number, number, number],
  planeY = 0,
): [number, number, number] | null {
  const dy = worldDir[1];
  if (Math.abs(dy) < 1e-4) return null;
  const t = (planeY - worldOrigin[1]) / dy;
  if (t <= 0.05 || t > 12) return null;
  return [
    worldOrigin[0] + worldDir[0] * t,
    planeY,
    worldOrigin[2] + worldDir[2] * t,
  ];
}
