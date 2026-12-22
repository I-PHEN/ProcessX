/**
 * Pure Three.js bolted raised-face flange geometry cache.
 * Kept free of React / @react-three/fiber so headless Bun validators (`validate:stage`,
 * `validate:piping`) can import `pipingKit` without pulling in R3F.
 */

import * as THREE from 'three';
import { mergeStaticParts } from './geometryMerge';

export interface FlangeGeometryBundle {
  flangeSteel: THREE.BufferGeometry;
  gasket: THREE.BufferGeometry;
  bolts: THREE.BufferGeometry;
}

const _flangeCache = new Map<string, FlangeGeometryBundle>();

export function getFlangeGeos(pipeRadius: number, boltCount: number): FlangeGeometryBundle {
  const key = `${pipeRadius.toFixed(4)}|${boltCount}`;
  const cached = _flangeCache.get(key);
  if (cached) return cached;

  const outerR = pipeRadius * 1.95;
  const boltCircleR = pipeRadius * 1.56;
  const thick = Math.max(0.018, pipeRadius * 0.55);
  const boltR = Math.max(0.0045, pipeRadius * 0.14);

  const flangeSteel = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(outerR, outerR, thick, 14) },
    {
      geometry: new THREE.CylinderGeometry(pipeRadius * 1.32, pipeRadius * 1.05, thick * 0.7, 12),
      position: [0, -thick * 0.72, 0],
    },
  ]);

  const gasket = mergeStaticParts([
    {
      geometry: new THREE.CylinderGeometry(pipeRadius * 1.34, pipeRadius * 1.34, 0.005, 12),
      position: [0, thick * 0.56, 0],
    },
  ]);

  const boltGeo = new THREE.CylinderGeometry(boltR, boltR, thick * 2.2, 6);
  const bolts = mergeStaticParts(
    Array.from({ length: boltCount }, (_, i) => {
      const a = (i / boltCount) * Math.PI * 2;
      return {
        geometry: boltGeo,
        position: [Math.cos(a) * boltCircleR, 0, Math.sin(a) * boltCircleR] as [number, number, number],
      };
    }),
  );

  const bundle = { flangeSteel, gasket, bolts };
  _flangeCache.set(key, bundle);
  return bundle;
}
