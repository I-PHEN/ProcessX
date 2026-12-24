'use client';

/**
 * DistillationColumn — museum-grade procedural 3D Distillation Assembly.
 *
 * Features:
 * - Deep Industrial Slate-Petrol outer cladding + machined silver cutaway rims + brushed steel liner
 * - Complete grounded Pilot Skid: Left Feed Pump P-101 + Preheater E-101 -> Movable Feed Nozzle F-101 ->
 *   Tower T-101 -> Overhead Condenser E-102 + Reflux Drum V-101 + Reboiler E-103 -> D & B Takeoff Headers
 * - Zero-lag imperative 3-stage CAD Teardown (explode 0..1) + slide-out selected tray extraction
 * - Always-on internal cascading downcomer liquid + rising bubbles
 * - Pipe X-Ray mode (FLOW pill) revealing tangential sight-flow capsules inside translucent pipes
 */

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import {
  advanceShaderPhase,
  approach,
  cloneState,
  easeState,
  type EaseTimes,
} from '@/lib/three/motion';
import { getDistillationPresets, TRAY_START_Y, TRAY_TOP_Y } from '@/lib/distillation/presets';
import { colorComposition, colorTemperature } from '@/lib/three/colormaps';
import { mergeStaticParts } from '@/lib/three/geometryMerge';
import {
  type FeedSplitVisuals,
  type HydraulicVisuals,
  computeFeedSplitVisuals,
  computeHydraulicVisuals,
  createLiquidCascadeMaterial,
  createLiquidPoolMaterial,
  createPhaseStreamlineMaterial,
} from '@/lib/three/flowShaders';
import { createGhostMaterialSet, createIndustrialMaterialSet } from '@/lib/three/pbr';
import {
  computeDistillationLiveAnchor,
  getDistillationSubsystem,
} from '@/lib/three/spatialRegistry';
import { LitMaterials } from '@/lib/three/litMaterials';
import { partFocus } from '@/lib/three/partFocus';
import { useSafeDispose } from '@/lib/three/useDispose';
import {
  BoltedFlangeRing,
  buildFilletedPipeGeo,
  FlangedPipe,
  HandwheelValve,
  PressureGauge,
  SightGlass,
} from '@/lib/three/pipeBuilder';
import {
  DEFAULT_OVERLAYS_3D,
  type ColorMode3D,
  type Distill3dState,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import type { StageProbeHit } from '@/lib/three/probe';

export { getDistillationPresets };

const NO_RAYCAST = () => null;

/** Tray froth, downcomer backup, weir curtains and weeping settle over about a
 * second after a change, like a real tray finding its new hydraulic state. */
const HYDRAULIC_EASE: EaseTimes<HydraulicVisuals> = {
  frothH: 0.55,
  frothOpacity: 0.55,
  dcFillFrac: 0.7,
  dcFloodAlert: 0.6,
  dcOpacity: 0.6,
  curtainScaleX: 0.5,
  curtainScaleZ: 0.5,
  curtainOpacity: 0.5,
  weepIntensity: 0.5,
  weepSpeed: 0.5,
  floodIntensity: 0.55,
  entrainmentIntensity: 0.55,
  vaporRiseSpan: 0.55,
};

// ---- design geometry constants (metres) ------------------------------------
const SHELL_R = 0.48;
const SKIRT_H = 0.85;
const TOWER_TOP_Y = 5.12;
const DISH_H = 0.34;

const FEED_SKID_X = -1.48;
const RACK_X = 1.78;
const COND_Y = 4.46;
const DRUM_Y = 3.24;
const REB_Y = 0.66;
const FLANGE_YS = [1.12, 2.38, 3.65, 4.92] as const;

const MAX_TRAYS = 20;

export const DISTILLATION_COLUMN_DIMS: [number, number, number] = [5.1, 5.85, 2.1];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** Elliptical dished head (LatheGeometry along Y). */
function buildDishGeo(r: number, depth: number, dir: 1 | -1) {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0, dir * depth)];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push(
      new THREE.Vector2(
        r * Math.sin((t * Math.PI) / 2),
        dir * depth * Math.cos((t * Math.PI) / 2),
      ),
    );
  }
  return new THREE.LatheGeometry(pts, 32);
}

let _catwalkGeos: {
  grating: THREE.BufferGeometry;
  carbonSteelDark: THREE.BufferGeometry;
  safetyYellow: THREE.BufferGeometry;
} | null = null;

function getCatwalkGeos() {
  if (_catwalkGeos) return _catwalkGeos;
  const rIn = SHELL_R + 0.02;
  const rOut = SHELL_R + 0.5;
  const railH = 0.62;
  const thetaStart = Math.PI * 0.28;
  const thetaLen = Math.PI * 1.44;
  const postCount = 9;

  const grating = new THREE.RingGeometry(rIn, rOut, 28, 1, thetaStart, thetaLen);

  const rMid = (rIn + rOut) / 2;
  const bracketGeo = new THREE.BoxGeometry(rOut - rIn, 0.05, 0.035);
  const carbonSteelDark = mergeStaticParts([
    {
      geometry: new THREE.TorusGeometry(rOut, 0.018, 6, 28, thetaLen),
      position: [0, 0.04, 0],
      rotation: [Math.PI / 2, 0, -thetaStart],
    },
    ...[0.12, 0.4, 0.68, 0.92].map((f) => {
      const a = thetaStart + f * thetaLen;
      return {
        geometry: bracketGeo,
        position: [Math.cos(a) * rMid, -0.04, -Math.sin(a) * rMid] as [number, number, number],
        rotation: [0, a, 0] as [number, number, number],
      };
    }),
  ]);

  const postGeo = new THREE.CylinderGeometry(0.012, 0.012, railH, 6);
  const safetyYellow = mergeStaticParts([
    ...[railH, railH * 0.52].map((rh, idx) => ({
      geometry: new THREE.TorusGeometry(rOut, idx === 0 ? 0.014 : 0.011, 8, 28, thetaLen),
      position: [0, rh, 0] as [number, number, number],
      rotation: [Math.PI / 2, 0, -thetaStart] as [number, number, number],
    })),
    ...Array.from({ length: postCount }, (_, i) => {
      const a = thetaStart + (i / (postCount - 1)) * thetaLen;
      return {
        geometry: postGeo,
        position: [Math.cos(a) * rOut, railH / 2, -Math.sin(a) * rOut] as [number, number, number],
      };
    }),
  ]);

  _catwalkGeos = { grating, carbonSteelDark, safetyYellow };
  return _catwalkGeos;
}

/** Open-sided circular catwalk platform leaving +X corridor clear for piping. */
function CatwalkPlatform({
  y,
  mats,
}: {
  y: number;
  mats: ReturnType<typeof createIndustrialMaterialSet>;
}) {
  const geos = useMemo(() => getCatwalkGeos(), []);

  return (
    <group position={[0, y, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} geometry={geos.grating} material={mats.gratingMat} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={geos.carbonSteelDark} material={mats.carbonSteelDark} raycast={NO_RAYCAST} />
      <mesh geometry={geos.safetyYellow} material={mats.safetyYellow} castShadow raycast={NO_RAYCAST} />
    </group>
  );
}

/** Bolted inspection manway with reinforcement collar & 10 bolts. */
function Manway({
  y,
  angle,
  mats,
}: {
  y: number;
  angle: number;
  mats: ReturnType<typeof createIndustrialMaterialSet>;
}) {
  const dist = SHELL_R + 0.16;
  const geos = useMemo(() => {
    const collarAngle = -angle + Math.PI / 2;
    const flangeSteel = mergeStaticParts([
      {
        geometry: new THREE.CylinderGeometry(0.21, 0.21, 0.025, 18),
        position: [Math.cos(angle) * (SHELL_R + 0.008), 0, Math.sin(angle) * (SHELL_R + 0.008)],
        rotation: [0, collarAngle, Math.PI / 2],
      },
      {
        geometry: new THREE.CylinderGeometry(0.25, 0.25, 0.028, 20),
        position: [Math.cos(angle) * (dist + 0.04), 0, Math.sin(angle) * (dist + 0.04)],
        rotation: [0, collarAngle, Math.PI / 2],
      },
    ]);
    return { flangeSteel, collarAngle };
  }, [angle, dist]);
  useSafeDispose(geos.flangeSteel, (g) => g.dispose());

  const bolts = useMemo(() => {
    const rOuter = 0.145 * 1.56;
    const thick = Math.max(0.018, 0.145 * 0.55);
    const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const center = [Math.cos(angle) * dist, 0, Math.sin(angle) * dist] as const;

    const boltGeo = new THREE.CylinderGeometry(0.145 * 0.14, 0.145 * 0.14, thick * 2.2, 6);
    const g = mergeStaticParts(
      Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2;
        const local = new THREE.Vector3(Math.cos(a) * rOuter, 0, Math.sin(a) * rOuter).applyQuaternion(q);
        return {
          geometry: boltGeo,
          position: [center[0] + local.x, local.y, center[2] + local.z] as [number, number, number],
          quaternion: q,
        };
      }),
    );
    const disc = mergeStaticParts([
      {
        geometry: new THREE.CylinderGeometry(0.145 * 1.95, 0.145 * 1.95, thick, 14),
        position: [center[0], 0, center[2]],
        quaternion: q,
      },
    ]);
    const gasket = mergeStaticParts([
      {
        geometry: new THREE.CylinderGeometry(0.145 * 1.34, 0.145 * 1.34, 0.005, 12),
        position: [
          center[0] + dir.x * thick * 0.56,
          dir.y * thick * 0.56,
          center[2] + dir.z * thick * 0.56,
        ],
        quaternion: q,
      },
    ]);
    return { g, disc, gasket };
  }, [angle, dist]);
  useSafeDispose(bolts, (b) => {
    b.g.dispose();
    b.disc.dispose();
    b.gasket.dispose();
  });

  return (
    <group position={[0, y, 0]}>
      <mesh geometry={geos.flangeSteel} material={mats.flangeSteel} castShadow raycast={NO_RAYCAST} />
      <mesh geometry={bolts.disc} material={mats.flangeSteel} receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={bolts.gasket} material={mats.gasketDark} raycast={NO_RAYCAST} />
      <mesh geometry={bolts.g} material={mats.boltSteel} raycast={NO_RAYCAST} />
      <mesh
        position={[Math.cos(angle) * (SHELL_R + 0.09), 0, Math.sin(angle) * (SHELL_R + 0.09)]}
        rotation={[0, geos.collarAngle, Math.PI / 2]}
        material={mats.vesselCladding}
        castShadow
        raycast={NO_RAYCAST}
      >
        <cylinderGeometry args={[0.155, 0.155, 0.18, 18]} />
      </mesh>
    </group>
  );
}

/** Horizontal TEMA-AES overhead condenser with Slate-Petrol cladding & copper tube bundle. */
const OverheadCondenser = memo(function OverheadCondenser({
  shellMode,
  mats,
  cwInMats,
  cwOutMats,
}: {
  shellMode: ShellMode;
  mats: ReturnType<typeof createIndustrialMaterialSet>;
  cwInMats?: ReturnType<typeof createIndustrialMaterialSet>;
  cwOutMats?: ReturnType<typeof createIndustrialMaterialSet>;
}) {
  const inValveMats = cwInMats ?? mats;
  const outValveMats = cwOutMats ?? mats;
  const shellR = 0.185;
  const len = 1.24;
  const tubeCount = 31;
  const tubeRef = useRef<THREE.InstancedMesh>(null);
  const tubeGeo = useMemo(() => {
    const g = new THREE.CylinderGeometry(0.01, 0.01, len - 0.14, 6);
    g.rotateX(Math.PI / 2);
    return g;
  }, [len]);
  useSafeDispose(tubeGeo, (g) => g.dispose());

  const tubeCoords = useMemo(() => {
    const pts: Array<[number, number]> = [];
    const pitch = 0.042;
    for (let r = -3; r <= 3; r++) {
      for (let c = -3; c <= 3; c++) {
        const x = c * pitch + (r % 2 ? pitch * 0.5 : 0);
        const y = r * pitch * 0.866;
        if (x * x + y * y <= 0.142 * 0.142 && pts.length < tubeCount) pts.push([x, y]);
      }
    }
    return pts;
  }, []);

  useLayoutEffect(() => {
    const m = tubeRef.current;
    if (!m) return;
    const mat4 = new THREE.Matrix4();
    tubeCoords.forEach(([x, y], i) => {
      mat4.makeTranslation(x, y, 0);
      m.setMatrixAt(i, mat4);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [tubeCoords]);

  const cutAngle = Math.PI * 0.72;
  const staticGeos = useMemo(() => {
    const saddleUpper = new THREE.BoxGeometry(0.26, 0.11, 0.08);
    const saddleBase = new THREE.BoxGeometry(0.32, 0.02, 0.12);
    const saddles = mergeStaticParts([
      ...[-0.36, 0.36].flatMap((z) => [
        { geometry: saddleUpper, position: [0, -0.155, z] as [number, number, number] },
        { geometry: saddleBase, position: [0, -0.213, z] as [number, number, number] },
      ]),
    ]);

    const tubeSheetGeo = new THREE.CylinderGeometry(shellR - 0.004, shellR - 0.004, 0.032, 20);
    const baffleGeo = new THREE.CylinderGeometry(shellR - 0.025, shellR - 0.025, 0.01, 18);
    const internalsSteel = mergeStaticParts([
      ...[-len / 2 + 0.05, len / 2 - 0.05].map((z) => ({
        geometry: tubeSheetGeo,
        position: [0, 0, z] as [number, number, number],
        rotation: [Math.PI / 2, 0, 0] as [number, number, number],
      })),
      ...[-0.38, -0.19, 0, 0.19, 0.38].map((z, idx) => ({
        geometry: baffleGeo,
        position: [0, idx % 2 === 0 ? -0.028 : 0.028, z] as [number, number, number],
        rotation: [Math.PI / 2, 0, 0] as [number, number, number],
      })),
    ]);

    const frontDish = buildDishGeo(shellR + 0.008, 0.16, 1);
    frontDish.rotateX(Math.PI / 2);
    const rearDish = buildDishGeo(shellR, 0.15, -1);
    rearDish.rotateX(Math.PI / 2);
    const dishes = mergeStaticParts([
      { geometry: frontDish, position: [0, 0, len / 2] },
      { geometry: rearDish, position: [0, 0, -len / 2] },
    ]);

    return { saddles, internalsSteel, dishes };
  }, [shellR, len]);
  useSafeDispose(staticGeos, (g) => {
    g.saddles.dispose();
    g.internalsSteel.dispose();
    g.dishes.dispose();
  });

  return (
    <group position={[RACK_X, COND_Y, 0]}>
      <mesh geometry={staticGeos.saddles} material={mats.castIron} castShadow receiveShadow raycast={NO_RAYCAST} />

      {shellMode === 'assembled' && (
        <mesh rotation={[Math.PI / 2, 0, 0]} material={mats.vesselCladding} castShadow receiveShadow raycast={NO_RAYCAST}>
          <cylinderGeometry args={[shellR + 0.004, shellR + 0.004, len, 24]} />
        </mesh>
      )}
      {shellMode === 'cutaway' && (
        <group>
          <mesh rotation={[Math.PI / 2, 0, Math.PI * 0.35]} material={mats.vesselCladding} castShadow raycast={NO_RAYCAST}>
            <cylinderGeometry
              args={[shellR + 0.004, shellR + 0.004, len, 24, 1, true, cutAngle / 2, Math.PI * 2 - cutAngle]}
            />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, Math.PI * 0.35]} material={mats.stainlessCutInner} raycast={NO_RAYCAST}>
            <cylinderGeometry
              args={[shellR - 0.002, shellR - 0.002, len, 24, 1, true, cutAngle / 2, Math.PI * 2 - cutAngle]}
            />
          </mesh>
          {[0.35 * Math.PI + cutAngle / 2, 0.35 * Math.PI - cutAngle / 2].map((a, idx) => (
            <mesh
              key={idx}
              position={[Math.sin(a) * shellR, Math.cos(a) * shellR, 0]}
              rotation={[0, 0, -a]}
              material={mats.stainlessMachinedRim}
              raycast={NO_RAYCAST}
            >
              <boxGeometry args={[0.02, 0.016, len]} />
            </mesh>
          ))}
        </group>
      )}
      {shellMode === 'glass' && (
        <mesh
          rotation={[Math.PI / 2, 0, 0]}
          material={mats.glassShell}
          renderOrder={5}
          raycast={NO_RAYCAST}
        >
          <cylinderGeometry args={[shellR, shellR, len, 24, 1, true]} />
        </mesh>
      )}

      <mesh geometry={staticGeos.internalsSteel} material={mats.flangeSteel} raycast={NO_RAYCAST} />
      <instancedMesh ref={tubeRef} args={[undefined, undefined, tubeCoords.length]} geometry={tubeGeo} material={mats.copperTube} raycast={NO_RAYCAST} />
      <mesh geometry={staticGeos.dishes} material={mats.vesselCladding} castShadow raycast={NO_RAYCAST} />

      <FlangedPipe
        points={[
          [0, -shellR - 0.24, len / 2 + 0.07],
          [0, -shellR * 0.6, len / 2 + 0.07],
        ]}
        radius={0.026}
        material={inValveMats.cwBlue}
        mats={inValveMats}
        flangeEnd={false}
      />
      <FlangedPipe
        points={[
          [0, shellR * 0.6, len / 2 + 0.07],
          [0, shellR + 0.28, len / 2 + 0.07],
        ]}
        radius={0.026}
        material={outValveMats.cwBlue}
        mats={outValveMats}
        flangeStart={false}
      />
      <HandwheelValve
        position={[0, -shellR - 0.15, len / 2 + 0.07]}
        flowDir={[0, 1, 0]}
        stemDir={[0, 0, 1]}
        pipeRadius={0.026}
        mats={inValveMats}
      />
      <HandwheelValve
        position={[0, shellR + 0.18, len / 2 + 0.07]}
        flowDir={[0, 1, 0]}
        stemDir={[0, 0, 1]}
        pipeRadius={0.026}
        mats={outValveMats}
      />
    </group>
  );
});

/** TEMA-K Kettle Reboiler E-103 broadside along X at x = 1.08..2.38. */
const KettleReboiler = memo(function KettleReboiler({
  shellMode,
  poolMat,
  liquidHex,
  xrayPipes = false,
  mats,
  steamMats,
  lgMats,
  bottomsMats,
  ghostedPool = false,
}: {
  shellMode: ShellMode;
  poolMat: THREE.MeshStandardMaterial;
  liquidHex: string;
  xrayPipes?: boolean;
  mats: ReturnType<typeof createIndustrialMaterialSet>;
  steamMats?: ReturnType<typeof createIndustrialMaterialSet>;
  lgMats?: ReturnType<typeof createIndustrialMaterialSet>;
  bottomsMats?: ReturnType<typeof createIndustrialMaterialSet>;
  ghostedPool?: boolean;
}) {
  const sMats = steamMats ?? mats;
  const gMats = lgMats ?? mats;
  const bMats = bottomsMats ?? mats;
  const neckR = 0.22;
  const domeR = 0.34;
  const xHead = 2.38;
  const xConeStart = 1.88;
  const xConeEnd = 1.66;
  const xRear = 1.08;
  const domeCy = REB_Y + 0.1;

  const mergedGeos = useMemo(() => {
    const uTubes = mergeStaticParts([
      {
        geometry: buildFilletedPipeGeo(
          [
            [xHead - 0.04, REB_Y + 0.06, -0.06],
            [1.42, REB_Y + 0.06, -0.06],
            [1.42, REB_Y - 0.06, -0.06],
            [xHead - 0.04, REB_Y - 0.06, -0.06],
          ],
          0.013,
          0.05,
          20,
        ),
      },
      {
        geometry: buildFilletedPipeGeo(
          [
            [xHead - 0.04, REB_Y + 0.07, 0.05],
            [1.38, REB_Y + 0.07, 0.05],
            [1.38, REB_Y - 0.07, 0.05],
            [xHead - 0.04, REB_Y - 0.07, 0.05],
          ],
          0.013,
          0.05,
          20,
        ),
      },
      {
        geometry: buildFilletedPipeGeo(
          [
            [xHead - 0.04, REB_Y + 0.02, 0.0],
            [1.34, REB_Y + 0.02, 0.0],
            [1.34, REB_Y - 0.04, 0.0],
            [xHead - 0.04, REB_Y - 0.04, 0.0],
          ],
          0.013,
          0.04,
          20,
        ),
      },
    ]);

    const saddles = mergeStaticParts(
      [1.3, 2.08].flatMap((sx, idx) => [
        { geometry: new THREE.BoxGeometry(0.16, 0.04, 0.56), position: [sx, 0.02, 0] as [number, number, number] },
        {
          geometry: new THREE.BoxGeometry(0.1, (idx === 0 ? domeCy - domeR : REB_Y - neckR) + 0.06, 0.42),
          position: [sx, (idx === 0 ? domeCy - domeR : REB_Y - neckR) / 2 + 0.04, 0] as [number, number, number],
        },
      ]),
    );

    const baffleGeo = new THREE.CylinderGeometry(neckR * 0.82, neckR * 0.82, 0.012, 16);
    const internalsSteel = mergeStaticParts([
      {
        geometry: new THREE.CylinderGeometry(neckR - 0.004, neckR - 0.004, 0.032, 20),
        position: [xHead - 0.04, REB_Y, 0],
        rotation: [0, 0, Math.PI / 2],
      },
      ...[1.55, 1.85, 2.12].map((bx) => ({
        geometry: baffleGeo,
        position: [bx, REB_Y, 0] as [number, number, number],
        rotation: [0, 0, Math.PI / 2] as [number, number, number],
      })),
      {
        geometry: new THREE.BoxGeometry(0.016, domeR * 1.05, domeR * 1.4),
        position: [1.28, domeCy - domeR * 0.35, 0],
      },
    ]);

    const rearDish = buildDishGeo(domeR, 0.18, -1);
    rearDish.rotateZ(-Math.PI / 2);
    const frontDish = buildDishGeo(neckR + 0.01, 0.16, 1);
    frontDish.rotateZ(-Math.PI / 2);
    const dishes = mergeStaticParts([
      { geometry: rearDish, position: [xRear, domeCy, 0] },
      { geometry: frontDish, position: [xHead, REB_Y, 0] },
    ]);

    return { uTubes, saddles, internalsSteel, dishes };
  }, [domeCy]);

  useSafeDispose(mergedGeos, (g) => {
    g.uTubes.dispose();
    g.saddles.dispose();
    g.internalsSteel.dispose();
    g.dishes.dispose();
  });

  const openCut = shellMode === 'cutaway';
  const thetaLen = openCut ? Math.PI * 1.28 : Math.PI * 2;
  const thetaStart = openCut ? Math.PI * 0.42 : 0;

  return (
    <group>
      <mesh geometry={mergedGeos.saddles} material={mats.castIron} castShadow receiveShadow raycast={NO_RAYCAST} />

      {/* Outer cladding (assembled or cutaway) + inner liner (cutaway) + glass */}
      {shellMode === 'glass' ? (
        <>
          <mesh
            position={[(xConeStart + xHead) / 2, REB_Y, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={mats.glassShell}
            renderOrder={5}
            raycast={NO_RAYCAST}
          >
            <cylinderGeometry args={[neckR, neckR, xHead - xConeStart, 24, 1, true]} />
          </mesh>
          <mesh
            position={[(xConeEnd + xConeStart) / 2, (REB_Y + domeCy) / 2, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={mats.glassShell}
            renderOrder={5}
            raycast={NO_RAYCAST}
          >
            <cylinderGeometry args={[neckR, domeR, xConeStart - xConeEnd, 24, 1, true]} />
          </mesh>
          <mesh
            position={[(xRear + xConeEnd) / 2, domeCy, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={mats.glassShell}
            renderOrder={5}
            raycast={NO_RAYCAST}
          >
            <cylinderGeometry args={[domeR, domeR, xConeEnd - xRear, 28, 1, true]} />
          </mesh>
        </>
      ) : (
        <>
          <mesh
            position={[(xConeStart + xHead) / 2, REB_Y, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={mats.vesselCladding}
            castShadow={!openCut}
            raycast={NO_RAYCAST}
          >
            <cylinderGeometry
              args={[
                neckR + 0.004,
                neckR + 0.004,
                xHead - xConeStart,
                24,
                1,
                openCut,
                thetaStart,
                thetaLen,
              ]}
            />
          </mesh>
          <mesh
            position={[(xConeEnd + xConeStart) / 2, (REB_Y + domeCy) / 2, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={mats.vesselCladding}
            raycast={NO_RAYCAST}
          >
            <cylinderGeometry
              args={[
                neckR + 0.004,
                domeR + 0.004,
                xConeStart - xConeEnd,
                24,
                1,
                openCut,
                thetaStart,
                thetaLen,
              ]}
            />
          </mesh>
          <mesh
            position={[(xRear + xConeEnd) / 2, domeCy, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={mats.vesselCladding}
            castShadow={!openCut}
            raycast={NO_RAYCAST}
          >
            <cylinderGeometry
              args={[
                domeR + 0.004,
                domeR + 0.004,
                xConeEnd - xRear,
                28,
                1,
                openCut,
                thetaStart,
                thetaLen,
              ]}
            />
          </mesh>
          {openCut && (
            <>
              <mesh
                position={[(xConeStart + xHead) / 2, REB_Y, 0]}
                rotation={[0, 0, Math.PI / 2]}
                material={mats.stainlessCutInner}
                raycast={NO_RAYCAST}
              >
                <cylinderGeometry
                  args={[neckR - 0.002, neckR - 0.002, xHead - xConeStart, 24, 1, true, thetaStart, thetaLen]}
                />
              </mesh>
              <mesh
                position={[(xConeEnd + xConeStart) / 2, (REB_Y + domeCy) / 2, 0]}
                rotation={[0, 0, Math.PI / 2]}
                material={mats.stainlessCutInner}
                raycast={NO_RAYCAST}
              >
                <cylinderGeometry
                  args={[neckR - 0.002, domeR - 0.002, xConeStart - xConeEnd, 24, 1, true, thetaStart, thetaLen]}
                />
              </mesh>
              <mesh
                position={[(xRear + xConeEnd) / 2, domeCy, 0]}
                rotation={[0, 0, Math.PI / 2]}
                material={mats.stainlessCutInner}
                raycast={NO_RAYCAST}
              >
                <cylinderGeometry
                  args={[domeR - 0.002, domeR - 0.002, xConeEnd - xRear, 28, 1, true, thetaStart, thetaLen]}
                />
              </mesh>
            </>
          )}
        </>
      )}

      <mesh geometry={mergedGeos.dishes} material={mats.vesselCladding} castShadow raycast={NO_RAYCAST} />
      <mesh geometry={mergedGeos.internalsSteel} material={mats.flangeSteel} raycast={NO_RAYCAST} />
      <mesh geometry={mergedGeos.uTubes} material={mats.copperTube} raycast={NO_RAYCAST} />
      <mesh position={[1.76, REB_Y - 0.04, 0]} rotation={[0, 0, Math.PI / 2]} material={ghostedPool ? mats.ghostAccent : poolMat} raycast={NO_RAYCAST}>
        <cylinderGeometry args={[neckR * 0.88, neckR * 0.88, 0.94, 18, 1, false, 0, Math.PI]} />
      </mesh>

      <FlangedPipe
        points={[
          [xHead + 0.08, REB_Y + neckR + 0.28, 0],
          [xHead + 0.08, REB_Y + neckR * 0.55, 0],
        ]}
        radius={0.028}
        material={sMats.steamAmber}
        mats={sMats}
        flangeEnd={false}
      />
      <HandwheelValve
        position={[xHead + 0.08, REB_Y + neckR + 0.16, 0]}
        flowDir={[0, -1, 0]}
        stemDir={[0, 0, 1]}
        pipeRadius={0.028}
        mats={sMats}
      />
      <FlangedPipe
        points={[
          [xHead + 0.08, REB_Y - neckR * 0.55, 0],
          [xHead + 0.08, 0.02, 0],
        ]}
        radius={0.024}
        material={sMats.steamAmber}
        mats={sMats}
        flangeStart={false}
        flangeEnd={false}
      />
      <mesh position={[xHead + 0.08, 0.014, 0]} material={sMats.castIron} receiveShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[0.14, 0.028, 0.14]} />
      </mesh>

      <SightGlass
        position={[1.18, domeCy, domeR + 0.075]}
        height={0.34}
        level={0.62}
        liquidColor={liquidHex}
        ghosted={gMats.sightGlass === mats.ghostAccent}
        mats={gMats}
      />

      <FlangedPipe
        points={[
          [1.46, domeCy + domeR - 0.02, 0],
          [1.46, 1.32, 0],
          [SHELL_R, 1.32, 0],
        ]}
        radius={0.056}
        mats={mats}
        xray={xrayPipes}
        bendRadius={0.18}
      />
      <FlangedPipe
        points={[
          [0.22, 0.62, 0.28],
          [0.22, 0.42, 0.28],
          [1.45, 0.42, 0.28],
          [1.45, REB_Y - 0.14, 0.16],
        ]}
        radius={0.034}
        mats={mats}
        xray={xrayPipes}
        bendRadius={0.11}
      />
      <FlangedPipe
        points={[
          [1.18, domeCy - domeR + 0.02, 0],
          [1.18, 0.22, 0],
          [1.18, 0.22, 0.52],
          [2.56, 0.22, 0.52],
        ]}
        radius={0.028}
        material={bMats.productEmerald}
        mats={bMats}
        xray={xrayPipes}
        flangeEnd={false}
        bendRadius={0.09}
      />
      <HandwheelValve
        position={[1.76, 0.22, 0.52]}
        flowDir={[1, 0, 0]}
        stemDir={[0, 1, 0]}
        pipeRadius={0.028}
        mats={bMats}
      />
    </group>
  );
});

/** Left Feed Skid Assembly: Centrifugal Feed Pump P-101 + Inline Feed Preheater E-101. */
const FeedSkidAssembly = memo(function FeedSkidAssembly({
  heaterTC,
  topPressureBar,
  columnDeltaPBar = 0.15,
  heaterCollarMat,
  xrayPipes,
  mats,
  pumpMats,
  pi102Mats,
  ti101Mats,
  ghostedCollar = false,
}: {
  heaterTC: number;
  topPressureBar: number;
  columnDeltaPBar?: number;
  heaterCollarMat: THREE.MeshStandardMaterial;
  xrayPipes: boolean;
  mats: ReturnType<typeof createIndustrialMaterialSet>;
  pumpMats?: ReturnType<typeof createIndustrialMaterialSet>;
  pi102Mats?: ReturnType<typeof createIndustrialMaterialSet>;
  ti101Mats?: ReturnType<typeof createIndustrialMaterialSet>;
  ghostedCollar?: boolean;
}) {
  const pMats = pumpMats ?? mats;
  const gPiMats = pi102Mats ?? mats;
  const gTiMats = ti101Mats ?? mats;
  const dischP = topPressureBar + columnDeltaPBar;
  return (
    <group>
      {/* Concrete-anchored skid baseplate (sits flush at y = 0) */}
      <mesh position={[FEED_SKID_X - 0.08, 0.018, 0.06]} material={mats.castIron} receiveShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[1.08, 0.036, 0.56]} />
      </mesh>

      {/* Anchored battery-limit feed suction pedestal & line into P-101 */}
      <mesh position={[-2.18, 0.015, 0.06]} material={pMats.castIron} receiveShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[0.16, 0.03, 0.16]} />
      </mesh>
      <FlangedPipe
        points={[
          [-2.18, 0.03, 0.06],
          [-2.18, 0.22, 0.06],
          [-1.92, 0.22, 0.06],
        ]}
        radius={0.028}
        material={pMats.feedGreen}
        mats={pMats}
        xray={xrayPipes}
        flangeStart={false}
        bendRadius={0.07}
      />

      {/* Centrifugal Feed Pump P-101 + Drive Motor */}
      <group position={[-1.82, 0.22, 0.06]}>
        <mesh position={[0, -0.14, 0]} material={pMats.castIron} castShadow raycast={NO_RAYCAST}>
          <boxGeometry args={[0.24, 0.1, 0.24]} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={pMats.cwBlue} castShadow raycast={NO_RAYCAST}>
          <cylinderGeometry args={[0.105, 0.105, 0.14, 20]} />
        </mesh>
        <mesh position={[0, 0.02, -0.22]} rotation={[Math.PI / 2, 0, 0]} material={pMats.carbonSteelDark} castShadow raycast={NO_RAYCAST}>
          <cylinderGeometry args={[0.072, 0.072, 0.22, 16]} />
        </mesh>
      </group>

      {/* Pump discharge pipe -> Preheater E-101 */}
      <FlangedPipe
        points={[
          [-1.82, 0.31, 0.06],
          [-1.82, 0.38, 0.06],
          [-1.56, 0.38, 0.06],
          [-1.56, 0.34, 0.06],
        ]}
        radius={0.026}
        material={pMats.feedGreen}
        mats={pMats}
        xray={xrayPipes}
        flangeStart={false}
        bendRadius={0.05}
      />
      <PressureGauge
        position={[-1.82, 0.54, 0.06]}
        label="PI-102"
        valueText={dischP.toFixed(2)}
        unit="bar"
        fraction={clamp01((dischP - 0.8) / 1.8)}
        radius={0.056}
        ghosted={gPiMats.brass === gPiMats.ghostSteel}
        mats={gPiMats}
      />

      {/* Inline Horizontal Feed Preheater E-101 */}
      <group position={[-1.28, 0.34, 0.06]}>
        {[-0.18, 0.18].map((sx, idx) => (
          <mesh key={idx} position={[sx, -0.17, 0]} material={mats.castIron} castShadow raycast={NO_RAYCAST}>
            <boxGeometry args={[0.08, 0.26, 0.26]} />
          </mesh>
        ))}
        <mesh rotation={[0, 0, Math.PI / 2]} material={mats.vesselCladding} castShadow receiveShadow raycast={NO_RAYCAST}>
          <cylinderGeometry args={[0.135, 0.135, 0.52, 24]} />
        </mesh>
        {/* Thermal state indicator collar reacting to feedTempC */}
        <mesh rotation={[0, Math.PI / 2, 0]} material={ghostedCollar ? mats.ghostAccent : heaterCollarMat} raycast={NO_RAYCAST}>
          <torusGeometry args={[0.142, 0.017, 10, 24]} />
        </mesh>
        <BoltedFlangeRing position={[-0.26, 0, 0]} direction={[1, 0, 0]} pipeRadius={0.08} boltCount={8} mats={mats} />
        <BoltedFlangeRing position={[0.26, 0, 0]} direction={[1, 0, 0]} pipeRadius={0.08} boltCount={8} mats={mats} />
        {/* Utility steam heating feed stub to skid base */}
        <FlangedPipe
          points={[
            [0.06, -0.13, 0.12],
            [0.06, -0.31, 0.12],
          ]}
          radius={0.018}
          material={mats.steamAmber}
          mats={mats}
          flangeStart={false}
          flangeEnd={false}
        />
        <PressureGauge
          position={[0.12, 0.25, 0.04]}
          label="TI-101"
          valueText={`${Math.round(heaterTC)}`}
          unit="°C"
          fraction={clamp01((heaterTC - 25) / 120)}
          radius={0.056}
          ghosted={gTiMats.brass === gTiMats.ghostSteel}
          mats={gTiMats}
        />
      </group>

      {/* Static bridge pipe meeting movable F-101 vertical riser at x=-0.82, y=0.65 */}
      <FlangedPipe
        points={[
          [-1.02, 0.34, 0.06],
          [-0.82, 0.34, 0.06],
          [-0.82, 0.65, 0.06],
        ]}
        radius={0.032}
        material={mats.feedGreen}
        mats={mats}
        xray={xrayPipes}
        flangeEnd={false}
        bendRadius={0.08}
      />
    </group>
  );
});

/** Grounded Distillate (D) & Bottoms (B) product takeoff rotameter headers anchored to pad at y = 0. */
const ProductTakeoffStation = memo(function ProductTakeoffStation({
  topHex,
  botHex,
  xrayPipes,
  mats,
  fi101Mats,
  fi102Mats,
}: {
  topHex: string;
  botHex: string;
  xrayPipes: boolean;
  mats: ReturnType<typeof createIndustrialMaterialSet>;
  fi101Mats?: ReturnType<typeof createIndustrialMaterialSet>;
  fi102Mats?: ReturnType<typeof createIndustrialMaterialSet>;
}) {
  const topRotMats = fi101Mats ?? mats;
  const botRotMats = fi102Mats ?? mats;
  return (
    <group>
      {/* Distillate (D) lower vertical manifold + bolted floor pedestal */}
      <FlangedPipe
        points={[
          [2.48, 1.15, 0.18],
          [2.48, 0.38, 0.18],
          [2.74, 0.38, 0.18],
        ]}
        radius={0.026}
        material={topRotMats.productEmerald}
        mats={topRotMats}
        xray={xrayPipes}
        bendRadius={0.09}
      />
      <mesh position={[2.74, 0.015, 0.18]} material={topRotMats.castIron} receiveShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[0.18, 0.03, 0.18]} />
      </mesh>
      <mesh position={[2.74, 0.2, 0.18]} material={topRotMats.carbonSteelDark} raycast={NO_RAYCAST}>
        <cylinderGeometry args={[0.03, 0.035, 0.36, 12]} />
      </mesh>
      <SightGlass
        position={[2.48, 0.78, 0.24]}
        height={0.34}
        level={0.68}
        liquidColor={topHex}
        ghosted={topRotMats.sightGlass === topRotMats.ghostAccent}
        mats={topRotMats}
      />

      {/* Bottoms (B) bolted floor pedestal + vertical rotameter */}
      <mesh position={[2.56, 0.015, 0.52]} material={botRotMats.castIron} receiveShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[0.18, 0.03, 0.18]} />
      </mesh>
      <mesh position={[2.56, 0.12, 0.52]} material={botRotMats.carbonSteelDark} raycast={NO_RAYCAST}>
        <cylinderGeometry args={[0.03, 0.035, 0.2, 12]} />
      </mesh>
      <SightGlass
        position={[2.56, 0.42, 0.52]}
        height={0.32}
        level={0.58}
        liquidColor={botHex}
        ghosted={botRotMats.sightGlass === botRotMats.ghostAccent}
        mats={botRotMats}
      />
    </group>
  );
});

/** Single-draw-call X-Ray flow markers strictly inside external process piping (0 internal tower clutter). */
function SightFlowOverlay({
  visible,
  feedY,
  vaporRate,
  liquidRate,
  pinched,
  q,
  lowPower,
}: {
  visible: boolean;
  feedY: number;
  vaporRate: number;
  liquidRate: number;
  pinched: boolean;
  q: number;
  lowPower: boolean;
}) {
  // 0: Boilup vapor return, 1: Overhead vapor duct, 2: Condensate/reflux, 3: Distillate D, 4: Feed F, 5: Sump/reboiler/bottoms B
  const STREAM_COUNTS_FULL = [6, 10, 12, 8, 8, 10] as const;
  const STREAM_COUNTS_ECO = [3, 5, 6, 4, 4, 5] as const;
  const MAX_STREAMS = 54;

  const flowMeshRef = useRef<THREE.InstancedMesh>(null);
  const capsuleGeo = useMemo(() => new THREE.CapsuleGeometry(0.011, 0.054, 4, 8), []);
  const streamMat = useMemo(() => createPhaseStreamlineMaterial(), []);
  useSafeDispose(capsuleGeo, (g) => g.dispose());
  useSafeDispose(streamMat, (m) => m.dispose());

  const matRef = useRef(streamMat);
  useLayoutEffect(() => {
    matRef.current = streamMat;
  }, [streamMat]);
  // Eased stream speeds and their integrated phases (no jumps when rates change)
  const streamMotionRef = useRef({ v: 0.2, l: 0.2, vPhase: 0, lPhase: 0, shader: 0 });

  const feedSplit = useMemo(() => computeFeedSplitVisuals(q), [q]);
  const paramsRef = useRef({ visible, vaporRate, liquidRate, pinched, feedSplit, lowPower });
  useEffect(() => {
    paramsRef.current = { visible, vaporRate, liquidRate, pinched, feedSplit, lowPower };
  }, [visible, vaporRate, liquidRate, pinched, feedSplit, lowPower]);

  const staticCurves = useMemo(
    () => [
      // 0: Boilup vapor return pipe E-103 -> T-101 (amber)
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(1.46, 1.0, 0),
        new THREE.Vector3(1.46, 1.32, 0),
        new THREE.Vector3(0.48, 1.32, 0),
      ]),
      // 1: Overhead vapor duct T-101 -> Condenser E-102 (amber)
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 5.46, 0),
        new THREE.Vector3(0, 5.76, 0),
        new THREE.Vector3(RACK_X, 5.76, 0),
        new THREE.Vector3(RACK_X, COND_Y + 0.185, 0),
      ]),
      // 2: Condensate Drain + Reflux Return (cyan)
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(RACK_X, COND_Y - 0.185, -0.18),
        new THREE.Vector3(RACK_X, DRUM_Y + 0.21, -0.18),
        new THREE.Vector3(RACK_X, DRUM_Y - 0.21, -0.08),
        new THREE.Vector3(RACK_X, 2.98, -0.08),
        new THREE.Vector3(1.1, 2.98, 0),
        new THREE.Vector3(1.1, TRAY_TOP_Y, 0),
        new THREE.Vector3(SHELL_R, TRAY_TOP_Y, 0),
      ]),
      // 3: Distillate Product D (emerald)
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(RACK_X + 0.21, DRUM_Y, 0.18),
        new THREE.Vector3(2.48, DRUM_Y, 0.18),
        new THREE.Vector3(2.48, 1.15, 0.18),
        new THREE.Vector3(2.48, 0.38, 0.18),
        new THREE.Vector3(2.74, 0.38, 0.18),
      ]),
      // 5: Column Sump -> Reboiler -> Bottoms B (cobalt blue)
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.22, 0.62, 0.28),
        new THREE.Vector3(0.22, 0.42, 0.28),
        new THREE.Vector3(1.45, 0.42, 0.28),
        new THREE.Vector3(1.45, REB_Y - 0.14, 0.16),
        new THREE.Vector3(1.18, REB_Y - 0.24, 0),
        new THREE.Vector3(1.18, 0.22, 0),
        new THREE.Vector3(1.18, 0.22, 0.52),
        new THREE.Vector3(2.56, 0.22, 0.52),
      ]),
    ],
    [],
  );

  const feedCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-2.18, 0.22, 0.06),
        new THREE.Vector3(-1.82, 0.34, 0.06),
        new THREE.Vector3(-1.02, 0.34, 0.06),
        new THREE.Vector3(-0.82, 0.34, 0.06),
        new THREE.Vector3(-0.82, Math.max(0.85, feedY), 0.06),
        new THREE.Vector3(-SHELL_R, feedY, 0),
      ]),
    [feedY],
  );

  const feedCurveRef = useRef(feedCurve);
  useEffect(() => {
    feedCurveRef.current = feedCurve;
  }, [feedCurve]);

  const [scratchInit] = useState(() => ({
    dummy: new THREE.Object3D(),
    pt: new THREE.Vector3(),
    tan: new THREE.Vector3(),
    up: new THREE.Vector3(0, 1, 0),
  }));
  const scratchRef = useRef(scratchInit);

  const prevVisibleRef = useRef(visible);
  const warmedRef = useRef(false);

  useLayoutEffect(() => {
    const fm = flowMeshRef.current;
    if (!fm) return;
    const c = new THREE.Color();
    const counts = lowPower ? STREAM_COUNTS_ECO : STREAM_COUNTS_FULL;
    const feedHex = feedSplit.mode === 'vapor' ? '#fb923c' : '#2dd4bf';
    const palette = ['#fbbf24', '#fbbf24', '#38bdf8', '#34d399', feedHex, '#60a5fa'];

    let idx = 0;
    counts.forEach((count, sIdx) => {
      c.set(palette[sIdx]);
      for (let k = 0; k < count; k++) fm.setColorAt(idx++, c);
    });
    while (idx < MAX_STREAMS) {
      c.set('#38bdf8');
      fm.setColorAt(idx++, c);
    }
    if (fm.instanceColor) fm.instanceColor.needsUpdate = true;

    if (visible) {
      fm.count = counts[0] + counts[1] + counts[2] + counts[3] + counts[4] + counts[5];
    } else {
      const d = scratchRef.current?.dummy ?? new THREE.Object3D();
      d.scale.setScalar(0);
      d.updateMatrix();
      fm.setMatrixAt(0, d.matrix);
      fm.instanceMatrix.needsUpdate = true;
      fm.count = 1;
    }
  }, [feedSplit, lowPower, visible]);

  useFrame((_, delta) => {
    const fm = flowMeshRef.current;
    if (!fm) return;
    const p = paramsRef.current;
    const { dummy, pt, tan, up } = scratchRef.current!;

    if (!p.visible) {
      if (!warmedRef.current) {
        warmedRef.current = true;
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        fm.setMatrixAt(0, dummy.matrix);
        fm.instanceMatrix.needsUpdate = true;
        fm.count = 1;
        fm.visible = true;
        return;
      }
      fm.visible = false;
      prevVisibleRef.current = false;
      return;
    }

    warmedRef.current = true;
    fm.visible = true;
    const counts = p.lowPower ? STREAM_COUNTS_ECO : STREAM_COUNTS_FULL;
    if (!prevVisibleRef.current) {
      fm.count = counts[0] + counts[1] + counts[2] + counts[3] + counts[4] + counts[5];
      prevVisibleRef.current = true;
    }

    const dt = Math.min(0.05, delta);
    const mo = streamMotionRef.current;
    mo.v = approach(
      mo.v,
      p.pinched ? 0.08 : Math.max(0.14, Math.min(0.45, p.vaporRate / 2800)),
      0.5,
      dt,
    );
    mo.l = approach(mo.l, Math.max(0.12, Math.min(0.42, p.liquidRate / 2600)), 0.5, dt);
    mo.vPhase = (mo.vPhase + mo.v * dt) % 1;
    mo.lPhase = (mo.lPhase + mo.l * dt) % 1;
    mo.shader = advanceShaderPhase(mo.shader, Math.max(mo.v, mo.l) * 2.8, dt);
    const feedCurveCurr = feedCurveRef.current;

    const sm = matRef.current;
    sm.uniforms.uPhase.value = mo.shader;
    sm.uniforms.uSpeed.value = Math.max(mo.v, mo.l) * 2.8;
    sm.uniforms.uLowPower.value = p.lowPower ? 1 : 0;

    let idx = 0;
    for (let s = 0; s < 6; s++) {
      const count = counts[s];
      const curve =
        s === 0
          ? staticCurves[0]
          : s === 1
            ? staticCurves[1]
            : s === 2
              ? staticCurves[2]
              : s === 3
                ? staticCurves[3]
                : s === 4
                  ? feedCurveCurr
                  : staticCurves[4];
      const phase = s < 2 || (s === 4 && p.feedSplit.mode === 'vapor') ? mo.vPhase : mo.lPhase;
      for (let k = 0; k < count; k++) {
        const u = (k / count + phase) % 1;
        curve.getPointAt(u, pt);
        curve.getTangentAt(u, tan);
        dummy.position.copy(pt);
        dummy.quaternion.setFromUnitVectors(up, tan.normalize());
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        fm.setMatrixAt(idx++, dummy.matrix);
      }
    }
    fm.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={flowMeshRef}
      args={[capsuleGeo, streamMat, MAX_STREAMS]}
      frustumCulled={false}
      renderOrder={7}
      raycast={NO_RAYCAST}
    />
  );
}

/** Single-draw-call thermal duty trace (Qr steam supply + Qc condenser rejection). */
function HeatPathOverlay({
  visible,
  qrMW,
  qcMW,
}: {
  visible: boolean;
  qrMW: number;
  qcMW: number;
}) {
  const HOT_COUNT = 12;
  const COLD_COUNT = 12;
  const hotRef = useRef<THREE.InstancedMesh>(null);
  const coldRef = useRef<THREE.InstancedMesh>(null);
  const beadGeo = useMemo(() => new THREE.SphereGeometry(0.032, 10, 8), []);
  const hotMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#fb923c',
        emissive: '#ea580c',
        emissiveIntensity: 0.9,
        roughness: 0.2,
      }),
    [],
  );
  const coldMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.85,
        roughness: 0.2,
      }),
    [],
  );
  useSafeDispose(beadGeo, (g) => g.dispose());
  useSafeDispose(hotMat, (m) => m.dispose());
  useSafeDispose(coldMat, (m) => m.dispose());

  const paramsRef = useRef({ visible, qrMW, qcMW });
  useEffect(() => {
    paramsRef.current = { visible, qrMW, qcMW };
  }, [visible, qrMW, qcMW]);

  const hotCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(2.46, 1.15, 0.08),
        new THREE.Vector3(2.46, REB_Y + 0.04, 0.08),
        new THREE.Vector3(1.5, REB_Y + 0.04, 0.08),
        new THREE.Vector3(1.46, 1.32, 0.08),
        new THREE.Vector3(SHELL_R + 0.05, 1.32, 0.08),
      ]),
    [],
  );
  const coldCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(RACK_X, COND_Y - 0.42, 0.69),
        new THREE.Vector3(RACK_X, COND_Y, 0.62),
        new THREE.Vector3(RACK_X, COND_Y, -0.45),
        new THREE.Vector3(RACK_X, COND_Y + 0.14, 0.62),
        new THREE.Vector3(RACK_X, COND_Y + 0.46, 0.69),
      ]),
    [],
  );

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const ptTmp = useMemo(() => new THREE.Vector3(), []);
  const beadMotionRef = useRef({ h: 0.2, c: 0.2, hPhase: 0, cPhase: 0 });

  useFrame((state, delta) => {
    const hm = hotRef.current;
    const cm = coldRef.current;
    if (!hm || !cm) return;
    const p = paramsRef.current;
    hm.visible = p.visible;
    cm.visible = p.visible;
    if (!p.visible) return;

    const t = state.clock.getElapsedTime();
    const dt = Math.min(0.05, delta);
    const mo = beadMotionRef.current;
    mo.h = approach(mo.h, Math.max(0.14, Math.min(0.45, p.qrMW / 18)), 0.5, dt);
    mo.c = approach(mo.c, Math.max(0.14, Math.min(0.45, p.qcMW / 18)), 0.5, dt);
    mo.hPhase = (mo.hPhase + mo.h * dt) % 1;
    mo.cPhase = (mo.cPhase + mo.c * dt) % 1;
    const hScale = Math.max(0.7, Math.min(1.45, 0.65 + p.qrMW / 12));
    const cScale = Math.max(0.7, Math.min(1.45, 0.65 + p.qcMW / 12));

    for (let i = 0; i < HOT_COUNT; i++) {
      const u = (i / HOT_COUNT + mo.hPhase) % 1;
      hotCurve.getPointAt(u, ptTmp);
      dummy.position.copy(ptTmp);
      dummy.scale.setScalar(hScale * (0.85 + 0.2 * Math.sin(t * 5 + i)));
      dummy.updateMatrix();
      hm.setMatrixAt(i, dummy.matrix);
    }
    hm.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < COLD_COUNT; i++) {
      const u = (i / COLD_COUNT + mo.cPhase) % 1;
      coldCurve.getPointAt(u, ptTmp);
      dummy.position.copy(ptTmp);
      dummy.scale.setScalar(cScale * (0.85 + 0.2 * Math.sin(t * 5 + i)));
      dummy.updateMatrix();
      cm.setMatrixAt(i, dummy.matrix);
    }
    cm.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={hotRef} args={[beadGeo, hotMat, HOT_COUNT]} frustumCulled={false} raycast={NO_RAYCAST} />
      <instancedMesh ref={coldRef} args={[beadGeo, coldMat, COLD_COUNT]} frustumCulled={false} raycast={NO_RAYCAST} />
    </group>
  );
}

/** Faint CAD alignment leader lines visible during teardown. */
function ExplodeLeaderLines({ visible }: { visible: boolean }) {
  const geo = useMemo(() => {
    const pts = [
      // Condenser
      new THREE.Vector3(RACK_X, COND_Y, 0),
      new THREE.Vector3(RACK_X + 0.72, COND_Y + 0.34, 0),
      // Reflux drum
      new THREE.Vector3(RACK_X, DRUM_Y, 0),
      new THREE.Vector3(RACK_X + 0.92, DRUM_Y + 0.05, 0),
      // Reboiler
      new THREE.Vector3(1.65, REB_Y, 0),
      new THREE.Vector3(1.65 + 0.78, REB_Y - 0.06, 0),
      // Feed nozzle & feed skid
      new THREE.Vector3(-SHELL_R, 2.95, 0),
      new THREE.Vector3(-SHELL_R - 0.68, 2.95, 0),
      new THREE.Vector3(FEED_SKID_X, 0.34, 0.06),
      new THREE.Vector3(FEED_SKID_X - 0.68, 0.34, 0.06),
    ];
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, []);
  const mat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#94a3b8',
        transparent: true,
        opacity: 0.45,
      }),
    [],
  );
  useSafeDispose(geo, (g) => g.dispose());
  useSafeDispose(mat, (m) => m.dispose());

  if (!visible) return null;
  return <lineSegments geometry={geo} material={mat} raycast={NO_RAYCAST} />;
}

export const DistillationColumnModel = memo(function DistillationColumnModel({
  shellMode = 'cutaway',
  colorMode = 'composition',
  distillState,
  overlays = DEFAULT_OVERLAYS_3D,
  trayExtractEnabled = true,
  preview = false,
  lowPower = false,
  dark = false,
  selectedPartId = null,
  highlightedPartId = null,
  litPartIds = null,
  onPartSelect,
  onPartHover,
  onAssembliesReady,
}: {
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  distillState?: Distill3dState;
  overlays?: StageOverlays3D;
  trayExtractEnabled?: boolean;
  preview?: boolean;
  lowPower?: boolean;
  dark?: boolean;
  selectedPartId?: string | null;
  highlightedPartId?: string | null;
  /** The set a bar button lights together; counts while its part is the one selected. */
  litPartIds?: readonly string[] | null;
  onPartSelect?: (partId: string | null, hit?: StageProbeHit) => void;
  onPartHover?: (part: { id: string; label: string } | null) => void;
  onAssembliesReady?: () => void;
}) {
  const onAssembliesReadyRef = useRef(onAssembliesReady);
  useEffect(() => {
    onAssembliesReadyRef.current = onAssembliesReady;
  }, [onAssembliesReady]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      onAssembliesReadyRef.current?.();
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const mats = useMemo(() => createIndustrialMaterialSet(dark), [dark]);
  const ghostMats = useMemo(() => createGhostMaterialSet(mats), [mats]);
  const lit = useMemo(() => new LitMaterials(), []);
  useSafeDispose(lit, (l) => l.dispose());
  const litMats = useMemo(() => lit.setOf(mats), [lit, mats]);
  useSafeDispose(mats, (m) => m.dispose());

  // Shared pooled materials + pre-compiled instanced GLSL shaders (zero runtime recompilations)
  const pools = useMemo(() => {
    const trayLiquidMat = createLiquidPoolMaterial(false);
    // Standard with no environment light looks like the Lambert this used to be, and shares a shader
    // the plant already compiles (one less on a first visit).
    const trayFrothMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0,
      emissive: '#3b82b6',
      emissiveIntensity: 0.18,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const trayCurtainMat = createLiquidCascadeMaterial(false);
    const dcBackupMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.15,
      metalness: 0.04,
      transparent: true,
      opacity: 0.88,
      envMapIntensity: 1.2,
    });
    const weepRainMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
    });
    const sumpMat = new THREE.MeshStandardMaterial({
      color: '#2D6CDF',
      roughness: 0.16,
      metalness: 0.04,
      transparent: true,
      opacity: 0.9,
      envMapIntensity: 1.2,
    });
    const drumLiquidMat = new THREE.MeshStandardMaterial({
      color: '#E8A628',
      roughness: 0.14,
      metalness: 0.04,
      transparent: true,
      opacity: 0.86,
      envMapIntensity: 1.2,
    });
    const kettlePoolMat = new THREE.MeshStandardMaterial({
      color: '#2D6CDF',
      roughness: 0.14,
      metalness: 0.04,
      transparent: true,
      opacity: 0.86,
      envMapIntensity: 1.2,
    });
    const bubbleMat = new THREE.MeshStandardMaterial({
      color: '#fffbeb',
      emissive: '#fef3c7',
      emissiveIntensity: 0.28,
      roughness: 0.14,
      transparent: true,
      opacity: 0.72,
    });
    const heaterCollarMat = new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#ea580c',
      emissiveIntensity: 0.6,
      roughness: 0.24,
      metalness: 0.2,
    });
    const cascadeMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#38bdf8',
      emissiveIntensity: 0.22,
      roughness: 0.12,
      metalness: 0.05,
      transparent: true,
      opacity: 0.88,
    });
    const highlightRingMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#f59e0b',
      emissiveIntensity: 0.95,
      roughness: 0.25,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    const hitProxyMat = new THREE.MeshBasicMaterial({ visible: false });
    return {
      trayLiquidMat,
      trayFrothMat,
      trayCurtainMat,
      dcBackupMat,
      weepRainMat,
      sumpMat,
      drumLiquidMat,
      kettlePoolMat,
      bubbleMat,
      heaterCollarMat,
      cascadeMat,
      highlightRingMat,
      hitProxyMat,
    };
  }, []);

  const poolsRef = useRef(pools);
  useLayoutEffect(() => {
    poolsRef.current = pools;
  }, [pools]);

  useSafeDispose(pools, (p) => {
    p.trayLiquidMat.dispose();
    p.trayFrothMat.dispose();
    p.trayCurtainMat.dispose();
    p.dcBackupMat.dispose();
    p.weepRainMat.dispose();
    p.sumpMat.dispose();
    p.drumLiquidMat.dispose();
    p.kettlePoolMat.dispose();
    p.bubbleMat.dispose();
    p.heaterCollarMat.dispose();
    p.cascadeMat.dispose();
    p.highlightRingMat.dispose();
    p.hitProxyMat.dispose();
  });

  // Shared tray geometries allocated once for all trays
  const trayGeos = useMemo(() => {
    const trayRingGeo = new THREE.TorusGeometry(SHELL_R - 0.015, 0.012, 6, 24);
    trayRingGeo.rotateX(Math.PI / 2);
    const sieveDeckGeo = new THREE.CylinderGeometry(SHELL_R - 0.022, SHELL_R - 0.022, 0.012, 24);
    const weirGeo = new THREE.BoxGeometry(0.012, 0.042, SHELL_R * 1.44);
    const apronUnitGeo = new THREE.BoxGeometry(0.012, 1, SHELL_R * 1.44);
    const liquidPoolGeo = new THREE.CylinderGeometry(SHELL_R - 0.04, SHELL_R - 0.04, 0.024, 24);
    const frothUnitGeo = new THREE.CylinderGeometry(SHELL_R - 0.05, SHELL_R - 0.05, 1, 20);
    const curtainUnitGeo = new THREE.BoxGeometry(0.022, 1, SHELL_R * 1.25);
    const dcBackupUnitGeo = new THREE.BoxGeometry(0.062, 1, 0.34);
    const weepRainGeo = new THREE.CylinderGeometry(0.0045, 0.003, 0.048, 5);
    return {
      trayRingGeo,
      sieveDeckGeo,
      weirGeo,
      apronUnitGeo,
      liquidPoolGeo,
      frothUnitGeo,
      curtainUnitGeo,
      dcBackupUnitGeo,
      weepRainGeo,
    };
  }, []);

  useSafeDispose(trayGeos, (g) => {
    g.trayRingGeo.dispose();
    g.sieveDeckGeo.dispose();
    g.weirGeo.dispose();
    g.apronUnitGeo.dispose();
    g.liquidPoolGeo.dispose();
    g.frothUnitGeo.dispose();
    g.curtainUnitGeo.dispose();
    g.dcBackupUnitGeo.dispose();
    g.weepRainGeo.dispose();
  });

  // Pre-merged static hardware (66 individual React meshes collapsed into 5 draw calls)
  const staticFrameGeos = useMemo(() => {
    const lugBox = new THREE.BoxGeometry(0.1, 0.11, 0.075);
    const anchorBolt = new THREE.CylinderGeometry(0.015, 0.015, 0.05, 6);
    const anchorLugs = mergeStaticParts(
      Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        const r = SHELL_R + 0.095;
        return {
          geometry: lugBox,
          position: [Math.cos(a) * r, 0.13, Math.sin(a) * r] as [number, number, number],
          rotation: [0, -a, 0] as [number, number, number],
        };
      }),
    );
    const anchorBolts = mergeStaticParts(
      Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        const r = SHELL_R + 0.095;
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, 0));
        const off = new THREE.Vector3(0.02, 0.075, 0).applyQuaternion(q);
        return {
          geometry: anchorBolt,
          position: [Math.cos(a) * r + off.x, 0.13 + off.y, Math.sin(a) * r + off.z] as [number, number, number],
          quaternion: q,
        };
      }),
    );

    const stileGeo = new THREE.CylinderGeometry(0.014, 0.014, TOWER_TOP_Y, 6);
    const rungGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.32, 6);
    const hoopGeo = new THREE.TorusGeometry(0.28, 0.011, 6, 16, Math.PI * 1.3);
    const safetyLadder = mergeStaticParts([
      ...[-0.16, 0.16].map((zOff) => ({
        geometry: stileGeo,
        position: [0, TOWER_TOP_Y / 2, zOff] as [number, number, number],
      })),
      ...Array.from({ length: 18 }, (_, i) => ({
        geometry: rungGeo,
        position: [0, 0.35 + i * 0.27, 0] as [number, number, number],
        rotation: [Math.PI / 2, 0, 0] as [number, number, number],
      })),
      ...[2.4, 3.2, 4.0, 4.8].map((hy) => ({
        geometry: hoopGeo,
        position: [-0.18, hy, 0] as [number, number, number],
        rotation: [Math.PI / 2, 0, 0] as [number, number, number],
      })),
    ]);

    const rackCoords: Array<[number, number]> = [
      [1.36, -0.36],
      [2.2, -0.36],
      [1.36, 0.36],
      [2.2, 0.36],
    ];
    const plateGeo = new THREE.BoxGeometry(0.16, 0.036, 0.16);
    const pipeRackPlates = mergeStaticParts(
      rackCoords.map(([cx, cz]) => ({
        geometry: plateGeo,
        position: [cx, 0.018, cz] as [number, number, number],
      })),
    );

    const colGeo = new THREE.BoxGeometry(0.075, 4.3, 0.075);
    const beamLong = new THREE.BoxGeometry(0.92, 0.07, 0.07);
    const beamCross = new THREE.BoxGeometry(0.07, 0.07, 0.78);
    const braceGeo = new THREE.BoxGeometry(0.035, 1.0, 0.035);
    const pipeRackSteel = mergeStaticParts([
      ...rackCoords.map(([cx, cz]) => ({
        geometry: colGeo,
        position: [cx, 2.15, cz] as [number, number, number],
      })),
      ...[2.92, 4.22].flatMap((by) => [
        { geometry: beamLong, position: [RACK_X, by, -0.36] as [number, number, number] },
        { geometry: beamLong, position: [RACK_X, by, 0.36] as [number, number, number] },
        { geometry: beamCross, position: [RACK_X - 0.42, by, 0] as [number, number, number] },
        { geometry: beamCross, position: [RACK_X + 0.42, by, 0] as [number, number, number] },
      ]),
      ...[1.4, 3.4].map((my) => ({
        geometry: braceGeo,
        position: [2.2, my, 0] as [number, number, number],
        rotation: [Math.PI / 4, 0, 0] as [number, number, number],
      })),
    ]);

    return { anchorLugs, anchorBolts, safetyLadder, pipeRackPlates, pipeRackSteel };
  }, []);

  useSafeDispose(staticFrameGeos, (g) => {
    g.anchorLugs.dispose();
    g.anchorBolts.dispose();
    g.safetyLadder.dispose();
    g.pipeRackPlates.dispose();
    g.pipeRackSteel.dispose();
  });

  const totalStages = Math.max(6, Math.min(MAX_TRAYS, Math.round(distillState?.stages ?? 14)));
  const trayCount = totalStages - 1;
  const nf = Math.max(2, Math.min(trayCount, Math.round(distillState?.feedStage ?? 7)));
  const pinched = Boolean(distillState?.pinched);
  const vbar = distillState?.Vbar ?? 510;
  const vaporV = distillState?.V ?? 796;
  const liquidL = distillState?.L ?? 569;
  const refluxR = distillState?.reflux ?? 2.5;

  const traySpacing = (TRAY_TOP_Y - TRAY_START_Y) / Math.max(1, trayCount - 1);
  const trayY = (idx: number) => TRAY_TOP_Y - idx * traySpacing;
  const feedY = trayY(nf - 1);

  // Stage colors from shared physics colormap (1..totalStages, stageTempC already in °C)
  const stageColors = useMemo(() => {
    const sx = distillState?.stageX;
    const st = distillState?.stageTempC;
    const tValsC = st && st.length > 0 ? st : [];
    const tMin = tValsC.length ? Math.min(...tValsC) : 86;
    const tMax = tValsC.length ? Math.max(...tValsC) : 122;

    return Array.from({ length: totalStages }, (_, i) => {
      if (colorMode === 'realistic') {
        const frac = 1 - i / Math.max(1, totalStages - 1);
        const c = new THREE.Color('#3b82b6').lerp(new THREE.Color('#8ec5e8'), frac);
        return `#${c.getHexString()}`;
      }
      if (colorMode === 'temperature') {
        const tc =
          tValsC.length > 0
            ? tValsC[Math.min(tValsC.length - 1, Math.round((i / Math.max(1, totalStages - 1)) * (tValsC.length - 1)))]
            : 88 + (i / Math.max(1, totalStages - 1)) * 33;
        return colorTemperature(tc, tMin, tMax);
      }
      const x =
        sx && sx.length > 0
          ? sx[Math.min(sx.length - 1, Math.round((i / Math.max(1, totalStages - 1)) * (sx.length - 1)))]
          : 0.95 - (i / Math.max(1, totalStages - 1)) * 0.92;
      return colorComposition(x);
    });
  }, [totalStages, colorMode, distillState]);

  const topHex = stageColors[0] ?? '#E8A628';
  const botHex = stageColors[stageColors.length - 1] ?? '#2D6CDF';
  const heaterTC = distillState?.heaterTC ?? 103;
  const topPressureBar = distillState?.topPressureBar ?? 1.3;
  const columnDeltaPBar = distillState?.columnDeltaPBar ?? 0.15;

  const dishTop = useMemo(() => buildDishGeo(SHELL_R + 0.004, DISH_H, 1), []);
  const dishBot = useMemo(() => buildDishGeo(SHELL_R + 0.004, DISH_H, -1), []);
  useSafeDispose(dishTop, (g) => g.dispose());
  useSafeDispose(dishBot, (g) => g.dispose());

  const sectionBoltGeo = useMemo(() => new THREE.CylinderGeometry(0.011, 0.011, 0.072, 6), []);
  const bubbleGeo = useMemo(() => new THREE.SphereGeometry(0.0078, 7, 6), []);
  const cascadeGeo = useMemo(() => new THREE.CapsuleGeometry(0.006, 0.018, 4, 6), []);
  useSafeDispose(sectionBoltGeo, (g) => g.dispose());
  useSafeDispose(bubbleGeo, (g) => g.dispose());
  useSafeDispose(cascadeGeo, (g) => g.dispose());

  const sectionBoltsRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = sectionBoltsRef.current;
    if (!m) return;
    const mat4 = new THREE.Matrix4();
    let idx = 0;
    const bR = SHELL_R + 0.075;
    for (const fy of FLANGE_YS) {
      for (let b = 0; b < 20; b++) {
        const a = (b / 20) * Math.PI * 2;
        mat4.makeTranslation(Math.cos(a) * bR, fy, Math.sin(a) * bR);
        m.setMatrixAt(idx++, mat4);
      }
    }
    m.instanceMatrix.needsUpdate = true;
  }, []);

  const trayRingInstRef = useRef<THREE.InstancedMesh>(null);
  const sieveDeckInstRef = useRef<THREE.InstancedMesh>(null);
  const weirInstRef = useRef<THREE.InstancedMesh>(null);
  const apronInstRef = useRef<THREE.InstancedMesh>(null);
  const liquidPoolInstRef = useRef<THREE.InstancedMesh>(null);
  const frothInstRef = useRef<THREE.InstancedMesh>(null);
  const curtainInstRef = useRef<THREE.InstancedMesh>(null);
  const dcBackupInstRef = useRef<THREE.InstancedMesh>(null);
  const weepRainInstRef = useRef<THREE.InstancedMesh>(null);

  const lightParticles = preview || lowPower;
  const feedQ = distillState?.q ?? 0.88;
  const floodFrac = distillState?.floodFrac ?? 0.55;
  const downcomerBackupFrac = distillState?.downcomerBackupFrac ?? 0.35;
  const weepRatio = distillState?.weepRatio ?? 0.45;

  const feedSplit = useMemo(() => computeFeedSplitVisuals(feedQ), [feedQ]);
  const hydraulicVis = useMemo(
    () =>
      computeHydraulicVisuals({
        floodFrac,
        downcomerBackupFrac,
        weepRatio,
        traySpacing,
        vbar,
        pinched,
      }),
    [floodFrac, downcomerBackupFrac, weepRatio, traySpacing, vbar, pinched],
  );

  // ONE clean rising-vapor system: fine effervescent bubbles off each active sieve deck
  // (+ F-101 flash vapor when q < 1). Feed slots first so active tray slots stay contiguous.
  const MAX_FEED_BUBBLES = 14;
  const MAX_BUBBLES_PER_TRAY = 20;
  const maxBubbleCount = MAX_FEED_BUBBLES + MAX_TRAYS * MAX_BUBBLES_PER_TRAY;
  const feedBubbles = lightParticles ? 3 : MAX_FEED_BUBBLES;
  const bubblesPerTray = lightParticles ? 2 : MAX_BUBBLES_PER_TRAY;
  const activeBubbleCount = feedBubbles + trayCount * bubblesPerTray;
  const bubbleRef = useRef<THREE.InstancedMesh>(null);
  const bubbleSeeds = useMemo(() => {
    const out: Array<{
      kind: 'feed' | 'tray';
      tray: number;
      x: number;
      z: number;
      size: number;
      speed: number;
      phase: number;
    }> = [];
    for (let k = 0; k < feedBubbles; k++) {
      const s = ((k * 61 + 17) % 953) / 953;
      const s2 = ((k * 37 + 29) % 929) / 929;
      out.push({
        kind: 'feed',
        tray: 0,
        x: -0.34 + (k / Math.max(1, feedBubbles - 1)) * 0.54,
        z: 0.03 + (s2 - 0.5) * 0.12,
        size: 0.75 + s * 0.5,
        speed: 0.8 + s * 0.5,
        phase: (k / feedBubbles + s2 * 0.4) % 1,
      });
    }
    for (let t = 0; t < MAX_TRAYS; t++) {
      const flip = t % 2 === 0 ? 1 : -1;
      for (let k = 0; k < bubblesPerTray; k++) {
        const s1 = ((t * 47 + k * 61 + 17) % 953) / 953;
        const s2 = ((t * 79 + k * 31 + 11) % 929) / 929;
        const s3 = ((t * 23 + k * 97 + 5) % 911) / 911;
        // Active perforated area only — stays clear of the outlet weir / downcomer (flip * 0.24)
        let x = flip * (0.18 - s1 * 0.56);
        let z = (s2 - 0.5) * 0.62;
        const r = Math.hypot(x, z);
        const maxR = SHELL_R - 0.1;
        if (r > maxR) {
          x *= maxR / r;
          z *= maxR / r;
        }
        out.push({
          kind: 'tray',
          tray: t,
          x,
          z,
          size: 0.55 + s3 * 0.6,
          speed: 0.7 + s1 * 0.6,
          phase: (k / bubblesPerTray + s3 * 0.35) % 1,
        });
      }
    }
    return out;
  }, [bubblesPerTray, feedBubbles]);

  // Liquid inlets only: reflux nozzle onto tray 1 + F-101 sparger liquid (tray-to-tray liquid
  // is shown by the continuous downcomer waterfall shader, not floating pills)
  const MAX_REFLUX_DROPS = 8;
  const MAX_FEED_DROPS = 10;
  const maxCascadeCount = MAX_REFLUX_DROPS + MAX_FEED_DROPS;
  const refluxDrops = lightParticles ? 3 : MAX_REFLUX_DROPS;
  const feedDrops = lightParticles ? 3 : MAX_FEED_DROPS;
  const activeCascadeCount = refluxDrops + feedDrops;
  const cascadeRef = useRef<THREE.InstancedMesh>(null);
  const cascadeSeeds = useMemo(() => {
    const out: Array<{ kind: 'reflux' | 'feed'; k: number; zFrac: number; speed: number; phase: number }> = [];
    for (let k = 0; k < refluxDrops; k++) {
      const s = ((k * 71 + 11) % 941) / 941;
      out.push({
        kind: 'reflux',
        k,
        zFrac: (k / Math.max(1, refluxDrops - 1) - 0.5) * 2,
        speed: 0.95 + s * 0.4,
        phase: (k / refluxDrops + s * 0.3) % 1,
      });
    }
    for (let k = 0; k < feedDrops; k++) {
      const s = ((k * 83 + 23) % 947) / 947;
      out.push({
        kind: 'feed',
        k,
        zFrac: Math.sin(k * 1.7),
        speed: 1.0 + s * 0.45,
        phase: (k / feedDrops + s * 0.25) % 1,
      });
    }
    return out;
  }, [refluxDrops, feedDrops]);

  // Fixed-capacity sieve-deck weeping rain streaks (0 draw calls unless weepRatio > 1.0)
  const MAX_WEEP_PER_TRAY = 7;
  const maxWeepCount = MAX_TRAYS * MAX_WEEP_PER_TRAY;
  const weepPerTray = lightParticles ? 3 : MAX_WEEP_PER_TRAY;
  const activeWeepCount = trayCount * weepPerTray;
  const weepSeeds = useMemo(() => {
    const out: Array<{ tray: number; xLocal: number; zLocal: number; speed: number; phase: number }> = [];
    for (let t = 0; t < MAX_TRAYS; t++) {
      const flip = t % 2 === 0 ? 1 : -1;
      for (let k = 0; k < weepPerTray; k++) {
        const s1 = ((t * 59 + k * 43 + 19) % 967) / 967;
        const s2 = ((t * 31 + k * 89 + 23) % 919) / 919;
        let xLocal = flip * (0.14 - s1 * 0.42);
        let zLocal = (s2 - 0.5) * 0.48;
        const r = Math.hypot(xLocal, zLocal);
        const maxR = SHELL_R - 0.1;
        if (r > maxR) {
          xLocal *= maxR / r;
          zLocal *= maxR / r;
        }
        out.push({
          tray: t,
          xLocal,
          zLocal,
          speed: 0.85 + s1 * 0.45,
          phase: (k / weepPerTray + s2 * 0.35) % 1,
        });
      }
    }
    return out;
  }, [weepPerTray]);

  const focus = partFocus(highlightedPartId, selectedPartId, litPartIds);
  const activeHighlight = focus.id;
  const frothH = hydraulicVis.frothH;
  const isolating = Boolean(overlays.isolate && activeHighlight);
  const ghosting = Boolean(overlays.ghost && !isolating && activeHighlight);
  const isolatedTrayMatch = /^tray_(\d{2})$/.exec(activeHighlight ?? '');
  const isolatedTrayNum = isolatedTrayMatch ? Number.parseInt(isolatedTrayMatch[1], 10) : -1;
  const traysGhosted =
    ghosting && isolatedTrayNum < 0 && activeHighlight !== 'tower_shell';
  const isolateKey = isolating ? (activeHighlight ?? 'none') : 'all';

  // Synchronously bind instanced instanceColor & shared material states BEFORE Frame 1 compiles shaders
  useLayoutEffect(() => {
    const pr = poolsRef.current;
    const liq = liquidPoolInstRef.current;
    const fro = frothInstRef.current;
    const cur = curtainInstRef.current;
    const dc = dcBackupInstRef.current;
    const c = new THREE.Color();
    const foamAlertCol = new THREE.Color('#fbbf24');
    const dcAlertCol = new THREE.Color('#f97316');

    for (let i = 0; i < MAX_TRAYS; i++) {
      const hex = stageColors[Math.min(i, Math.max(0, stageColors.length - 1))] ?? '#3b82b6';
      if (liq) {
        c.set(hex);
        liq.setColorAt(i, c);
      }
      if (cur) {
        c.set(hex);
        cur.setColorAt(i, c);
      }
      if (fro) {
        c.set(pinched ? '#f59e0b' : hex);
        if (!pinched && hydraulicVis.floodIntensity > 0.01) {
          c.lerp(foamAlertCol, hydraulicVis.floodIntensity * 0.78);
        }
        fro.setColorAt(i, c);
      }
      if (dc) {
        c.set(hex);
        if (hydraulicVis.dcFloodAlert > 0.01) {
          c.lerp(dcAlertCol, hydraulicVis.dcFloodAlert * 0.72);
        }
        dc.setColorAt(i, c);
      }
    }
    if (liq?.instanceColor) liq.instanceColor.needsUpdate = true;
    if (cur?.instanceColor) cur.instanceColor.needsUpdate = true;
    if (fro?.instanceColor) fro.instanceColor.needsUpdate = true;
    if (dc?.instanceColor) dc.instanceColor.needsUpdate = true;

    const cm = cascadeRef.current;
    if (cm) {
      for (let i = 0; i < cascadeSeeds.length; i++) {
        const seed = cascadeSeeds[i];
        if (seed.kind === 'reflux') {
          c.set(topHex);
        } else {
          c.set(stageColors[Math.max(0, Math.min(stageColors.length - 1, nf - 1))] ?? '#2dd4bf');
        }
        cm.setColorAt(i, c);
      }
      for (let i = cascadeSeeds.length; i < maxCascadeCount; i++) {
        c.set('#38bdf8');
        cm.setColorAt(i, c);
      }
      if (cm.instanceColor) cm.instanceColor.needsUpdate = true;
    }

    const wr = weepRainInstRef.current;
    if (wr) {
      for (let i = 0; i < weepSeeds.length; i++) {
        c.set(stageColors[weepSeeds[i].tray] ?? '#38bdf8');
        wr.setColorAt(i, c);
      }
      for (let i = weepSeeds.length; i < maxWeepCount; i++) {
        c.set('#38bdf8');
        wr.setColorAt(i, c);
      }
      if (wr.instanceColor) wr.instanceColor.needsUpdate = true;
    }

    const frothMidHex =
      hydraulicVis.floodIntensity > 0.35 || pinched
        ? '#d97706'
        : (stageColors[Math.floor(trayCount / 2)] ?? '#3b82b6');
    pr.trayFrothMat.emissive.set(frothMidHex);
    pr.trayFrothMat.setValues({
      emissiveIntensity: pinched ? 0.35 : 0.18 + hydraulicVis.floodIntensity * 0.28,
      opacity: hydraulicVis.frothOpacity,
    });
    pr.sumpMat.color.set(botHex);
    pr.drumLiquidMat.color.set(topHex);
    pr.kettlePoolMat.color.set(botHex);
    pr.dcBackupMat.opacity = hydraulicVis.dcOpacity;
    pr.bubbleMat.color.set(
      pinched || hydraulicVis.entrainmentIntensity > 0.3 ? '#fde68a' : '#fffbeb',
    );
    pr.bubbleMat.emissive.set(
      pinched || hydraulicVis.entrainmentIntensity > 0.3 ? '#f59e0b' : '#fef3c7',
    );

    const tNorm = clamp01((heaterTC - 25) / 120);
    const collarCol = new THREE.Color('#38bdf8').lerp(
      tNorm < 0.5 ? new THREE.Color('#fbbf24') : new THREE.Color('#f97316'),
      tNorm < 0.5 ? tNorm * 2 : 0.5 + (tNorm - 0.5),
    );
    if (tNorm >= 0.5) {
      collarCol.copy(new THREE.Color('#fbbf24')).lerp(new THREE.Color('#f97316'), (tNorm - 0.5) * 2);
    }
    pr.heaterCollarMat.color.copy(collarCol);
    pr.heaterCollarMat.emissive.copy(collarCol);

    // Sync shader flags cleanly without recreating materials
    const darkFlag = dark ? 1 : 0;
    const ecoFlag = lightParticles ? 1 : 0;
    pr.trayLiquidMat.uniforms.uDark.value = darkFlag;
    pr.trayLiquidMat.uniforms.uLowPower.value = ecoFlag;
    pr.trayLiquidMat.uniforms.uFlood.value = hydraulicVis.floodIntensity;

    pr.trayCurtainMat.uniforms.uDark.value = darkFlag;
    pr.trayCurtainMat.uniforms.uLowPower.value = ecoFlag;
    pr.trayCurtainMat.uniforms.uWeepThin.value = hydraulicVis.weepIntensity;
    pr.trayCurtainMat.uniforms.uOpacity.value = hydraulicVis.curtainOpacity;
  }, [
    trayCount,
    stageColors,
    pinched,
    cascadeSeeds,
    weepSeeds,
    maxCascadeCount,
    maxWeepCount,
    topHex,
    botHex,
    heaterTC,
    nf,
    dark,
    lightParticles,
    hydraulicVis,
  ]);

  const dummyRef = useRef<THREE.Object3D | null>(null);
  const getDummy = useCallback(() => {
    if (!dummyRef.current) dummyRef.current = new THREE.Object3D();
    return dummyRef.current;
  }, []);

  useLayoutEffect(() => {
    if (bubbleRef.current) bubbleRef.current.count = activeBubbleCount;
    if (cascadeRef.current) cascadeRef.current.count = activeCascadeCount;
    if (weepRainInstRef.current) {
      const wm = weepRainInstRef.current;
      if (hydraulicVis.weepActive) {
        wm.count = activeWeepCount;
      } else {
        const d = getDummy();
        d.position.set(0, 0, 0);
        d.scale.setScalar(0);
        d.updateMatrix();
        wm.setMatrixAt(0, d.matrix);
        wm.instanceMatrix.needsUpdate = true;
        wm.count = 1;
      }
    }
  }, [activeBubbleCount, activeCascadeCount, activeWeepCount, hydraulicVis.weepActive, getDummy]);

  const dcWarmedRef = useRef(false);
  const weepWarmedRef = useRef(false);

  // Imperative refs for zero-lag teardown, tray slide-out, and dirty-tracked instanced matrices
  const catwalkGroupRef = useRef<THREE.Group>(null);
  const feedSkidGroupRef = useRef<THREE.Group>(null);
  const feedGroupRef = useRef<THREE.Group>(null);
  const condenserGroupRef = useRef<THREE.Group>(null);
  const drumGroupRef = useRef<THREE.Group>(null);
  const reboilerGroupRef = useRef<THREE.Group>(null);
  const highlightRingRef = useRef<THREE.Mesh>(null);

  const curExplodeRef = useRef(overlays.explode);
  const trayExtractZRef = useRef<Float32Array>(new Float32Array(MAX_TRAYS));
  const previewFrameRef = useRef(1);
  const prevU3Ref = useRef(-1);
  const prevTrayCountRef = useRef(-1);
  const prevTraySpacingRef = useRef(-1);
  const prevFrothHRef = useRef(-1);
  const prevDcFillRef = useRef(-1);
  const prevDcVisibleRef = useRef(false);
  const prevCurtainXRef = useRef(-1);
  const prevIsolateKeyRef = useRef('');

  const applyTrayTransforms = useCallback(
    (
      trayCountVal: number,
      traySpacingVal: number,
      hydVis: HydraulicVisuals,
      u3Val: number,
      isolatingVal: boolean,
      allowedHighlight: string | null,
      isolatedTrayNumVal: number,
    ) => {
      const rings = trayRingInstRef.current;
      const decks = sieveDeckInstRef.current;
      const weirs = weirInstRef.current;
      const aprons = apronInstRef.current;
      const poolsInst = liquidPoolInstRef.current;
      const froths = frothInstRef.current;
      const curtains = curtainInstRef.current;
      const dcBackups = dcBackupInstRef.current;
      if (!rings || !decks || !weirs || !aprons || !poolsInst || !froths || !curtains) return;

      const dummy = getDummy();
      rings.count = trayCountVal;
      decks.count = trayCountVal;
      weirs.count = trayCountVal;
      aprons.count = trayCountVal;
      poolsInst.count = trayCountVal;
      froths.count = trayCountVal;
      curtains.count = trayCountVal;
      if (dcBackups) {
        if (hydVis.dcBackupVisible) {
          dcBackups.count = trayCountVal;
        } else {
          dummy.position.set(0, 0, 0);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          dcBackups.setMatrixAt(0, dummy.matrix);
          dcBackups.count = 1;
        }
      }

      const midIdx = (trayCountVal - 1) / 2;
      const showAllTrays = !isolatingVal || allowedHighlight === 'tower_shell';

      for (let i = 0; i < trayCountVal; i++) {
        const stageNum = i + 1;
        const trayVisible =
          showAllTrays || (isolatedTrayNumVal > 0 && isolatedTrayNumVal === stageNum);
        if (!trayVisible) {
          dummy.position.set(0, 0, 0);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          rings.setMatrixAt(i, dummy.matrix);
          decks.setMatrixAt(i, dummy.matrix);
          weirs.setMatrixAt(i, dummy.matrix);
          aprons.setMatrixAt(i, dummy.matrix);
          poolsInst.setMatrixAt(i, dummy.matrix);
          froths.setMatrixAt(i, dummy.matrix);
          curtains.setMatrixAt(i, dummy.matrix);
          if (dcBackups && hydVis.dcBackupVisible) dcBackups.setMatrixAt(i, dummy.matrix);
          continue;
        }

        const flip = i % 2 === 0 ? 1 : -1;
        const isLast = i === trayCountVal - 1;
        const baseY = TRAY_TOP_Y - i * traySpacingVal;
        const fanY = baseY + (midIdx - i) * 0.13 * u3Val;
        const zPos = 0.22 * u3Val + trayExtractZRef.current[i];
        const weirX = flip * 0.24;
        const dcX = flip * 0.29;
        const apronH = traySpacingVal * (isLast ? 0.56 : 0.76);
        const apronY = fanY - traySpacingVal * (isLast ? 0.3 : 0.44);
        const curtainH = traySpacingVal * (isLast ? 0.54 : 0.74);

        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);

        dummy.position.set(0, fanY, zPos);
        dummy.updateMatrix();
        rings.setMatrixAt(i, dummy.matrix);
        decks.setMatrixAt(i, dummy.matrix);

        dummy.position.set(weirX, fanY + 0.024, zPos);
        dummy.updateMatrix();
        weirs.setMatrixAt(i, dummy.matrix);

        dummy.position.set(-flip * 0.07, fanY + 0.018, zPos);
        dummy.updateMatrix();
        poolsInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(-flip * 0.07, fanY + 0.03 + hydVis.frothH / 2, zPos);
        dummy.scale.set(1, hydVis.frothH, 1);
        dummy.updateMatrix();
        froths.setMatrixAt(i, dummy.matrix);

        dummy.position.set(dcX + flip * 0.03, apronY, zPos);
        dummy.scale.set(hydVis.curtainScaleX, curtainH, hydVis.curtainScaleZ);
        dummy.updateMatrix();
        curtains.setMatrixAt(i, dummy.matrix);

        dummy.position.set(dcX, apronY, zPos);
        dummy.rotation.set(0, 0, flip * 0.07);
        dummy.scale.set(1, apronH, 1);
        dummy.updateMatrix();
        aprons.setMatrixAt(i, dummy.matrix);

        if (dcBackups && hydVis.dcBackupVisible) {
          const apronBottom = apronY - apronH * 0.5;
          const topLipY = fanY + 0.025;
          const pocketH = Math.max(0.02, topLipY - apronBottom);
          const colH = Math.max(0.01, pocketH * hydVis.dcFillFrac);
          dummy.position.set(flip * 0.345, apronBottom + colH * 0.5, zPos);
          dummy.rotation.set(0, 0, flip * 0.05);
          dummy.scale.set(1, colH, 1);
          dummy.updateMatrix();
          dcBackups.setMatrixAt(i, dummy.matrix);
        }
      }

      rings.instanceMatrix.needsUpdate = true;
      decks.instanceMatrix.needsUpdate = true;
      weirs.instanceMatrix.needsUpdate = true;
      aprons.instanceMatrix.needsUpdate = true;
      poolsInst.instanceMatrix.needsUpdate = true;
      froths.instanceMatrix.needsUpdate = true;
      curtains.instanceMatrix.needsUpdate = true;
      if (dcBackups) dcBackups.instanceMatrix.needsUpdate = true;
    },
    [getDummy],
  );

  // Sync initial and structural tray instance matrices before Frame 1
  useLayoutEffect(() => {
    const eInit = curExplodeRef.current;
    const initialU3 = clamp01((eInit - 0.65) / 0.35);
    applyTrayTransforms(
      trayCount,
      traySpacing,
      hydraulicVis,
      initialU3,
      isolating,
      activeHighlight,
      isolatedTrayNum,
    );
    prevU3Ref.current = initialU3;
    prevTrayCountRef.current = trayCount;
    prevTraySpacingRef.current = traySpacing;
    prevFrothHRef.current = hydraulicVis.frothH;
    prevDcFillRef.current = hydraulicVis.dcFillFrac;
    prevDcVisibleRef.current = hydraulicVis.dcBackupVisible;
    prevCurtainXRef.current = hydraulicVis.curtainScaleX;
    prevIsolateKeyRef.current = isolateKey;
  }, [
    applyTrayTransforms,
    trayCount,
    traySpacing,
    hydraulicVis,
    isolating,
    activeHighlight,
    isolatedTrayNum,
    isolateKey,
  ]);

  // Tray hydraulics as the scene shows them: froth, downcomer backup and weeping
  // swell or settle over about a second instead of snapping to the new state.
  const hydLiveRef = useRef<HydraulicVisuals>(cloneState(hydraulicVis));
  const trayMotionRef = useRef({
    liq: 1,
    vap: 1,
    weep: 1,
    liqPhase: 0,
    vapPhase: 0,
    weepPhase: 0,
    poolShader: 0,
    curtainShader: 0,
  });

  const liveParamsRef = useRef({
    trayCount,
    traySpacing,
    hydraulicVis,
    feedSplit,
    shellMode,
    pinched,
    vbar,
    liquidL,
    nf,
    feedY,
    explode: overlays.explode,
    activeHighlight,
    trayExtractEnabled,
    isolate: overlays.isolate,
    isolating,
    traysGhosted,
    isolatedTrayNum,
    isolateKey,
    lightParticles,
    activeBubbleCount,
    activeCascadeCount,
    activeWeepCount,
    bubbleSeeds,
    cascadeSeeds,
    weepSeeds,
    feedDrops,
  });
  useLayoutEffect(() => {
    liveParamsRef.current = {
      trayCount,
      traySpacing,
      hydraulicVis,
      feedSplit,
      shellMode,
      pinched,
      vbar,
      liquidL,
      nf,
      feedY,
      explode: overlays.explode,
      activeHighlight,
      trayExtractEnabled,
      isolate: overlays.isolate,
      isolating,
      traysGhosted,
      isolatedTrayNum,
      isolateKey,
      lightParticles,
      activeBubbleCount,
      activeCascadeCount,
      activeWeepCount,
      bubbleSeeds,
      cascadeSeeds,
      weepSeeds,
      feedDrops,
    };
  }, [
    trayCount,
    traySpacing,
    hydraulicVis,
    feedSplit,
    shellMode,
    pinched,
    vbar,
    liquidL,
    nf,
    feedY,
    overlays.explode,
    activeHighlight,
    trayExtractEnabled,
    overlays.isolate,
    isolating,
    traysGhosted,
    isolatedTrayNum,
    isolateKey,
    lightParticles,
    activeBubbleCount,
    activeCascadeCount,
    activeWeepCount,
    bubbleSeeds,
    cascadeSeeds,
    weepSeeds,
    feedDrops,
  ]);

  useFrame((state, delta) => {
    const p = liveParamsRef.current;
    const t = state.clock.getElapsedTime();
    const dt = Math.min(0.05, delta);
    const dummy = getDummy();
    const pr = poolsRef.current;
    const hv = hydLiveRef.current;
    easeState(hv, p.hydraulicVis, HYDRAULIC_EASE, dt);
    const mo = trayMotionRef.current;

    // 1. Zero-lag 3-stage CAD Teardown damping
    curExplodeRef.current = THREE.MathUtils.damp(curExplodeRef.current, p.explode, 9, dt);
    const e = curExplodeRef.current;
    const u1 = clamp01(e / 0.35);
    const u2 = clamp01((e - 0.3) / 0.4);
    const u3 = clamp01((e - 0.65) / 0.35);

    if (catwalkGroupRef.current) {
      catwalkGroupRef.current.position.set(-0.55 * u1, 0, -0.35 * u1);
    }
    if (condenserGroupRef.current) {
      condenserGroupRef.current.position.set(0.72 * u2, 0.34 * u2, 0);
    }
    if (drumGroupRef.current) {
      drumGroupRef.current.position.set(0.92 * u2, 0.05 * u2, 0);
    }
    if (reboilerGroupRef.current) {
      reboilerGroupRef.current.position.set(0.78 * u2, -0.06 * u2, 0);
    }
    if (feedGroupRef.current) {
      feedGroupRef.current.position.set(-0.68 * u2, 0, 0);
    }
    if (feedSkidGroupRef.current) {
      feedSkidGroupRef.current.position.set(-0.68 * u2, 0, 0);
    }

    // 2. Dirty-tracked per-tray vertical fan-out, downcomer backup, vapor plumes & slide-out inspection
    const midIdx = (p.trayCount - 1) / 2;
    const match = /^tray_(\d{2})$/.exec(p.activeHighlight ?? '');
    const activeTrayZeroIdx = match ? Number.parseInt(match[1], 10) - 1 : -1;

    let anyTrayMoved = false;
    for (let i = 0; i < p.trayCount; i++) {
      const targetExtract =
        p.trayExtractEnabled && i === activeTrayZeroIdx && p.shellMode !== 'assembled' ? 0.62 : 0;
      const prevZ = trayExtractZRef.current[i];
      const nextZ = THREE.MathUtils.damp(prevZ, targetExtract, 10, dt);
      if (Math.abs(nextZ - prevZ) > 1e-4) {
        anyTrayMoved = true;
      }
      trayExtractZRef.current[i] = Math.abs(nextZ - targetExtract) < 1e-4 ? targetExtract : nextZ;
    }

    const traysDirty =
      anyTrayMoved ||
      Math.abs(u3 - prevU3Ref.current) > 1e-4 ||
      p.trayCount !== prevTrayCountRef.current ||
      Math.abs(p.traySpacing - prevTraySpacingRef.current) > 1e-4 ||
      Math.abs(hv.frothH - prevFrothHRef.current) > 1e-4 ||
      Math.abs(hv.dcFillFrac - prevDcFillRef.current) > 1e-4 ||
      hv.dcBackupVisible !== prevDcVisibleRef.current ||
      Math.abs(hv.curtainScaleX - prevCurtainXRef.current) > 1e-4 ||
      p.isolateKey !== prevIsolateKeyRef.current;

    if (traysDirty) {
      applyTrayTransforms(
        p.trayCount,
        p.traySpacing,
        hv,
        u3,
        p.isolating,
        p.activeHighlight,
        p.isolatedTrayNum,
      );
      prevU3Ref.current = u3;
      prevTrayCountRef.current = p.trayCount;
      prevTraySpacingRef.current = p.traySpacing;
      prevFrothHRef.current = hv.frothH;
      prevDcFillRef.current = hv.dcFillFrac;
      prevDcVisibleRef.current = hv.dcBackupVisible;
      prevCurtainXRef.current = hv.curtainScaleX;
      prevIsolateKeyRef.current = p.isolateKey;
    }

    // 3. Track active highlight ring smoothly
    const ring = highlightRingRef.current;
    if (ring) {
      if (!p.activeHighlight) {
        ring.visible = false;
      } else {
        const extractZ = activeTrayZeroIdx >= 0 ? trayExtractZRef.current[activeTrayZeroIdx] : 0;
        const liveAnchor = computeDistillationLiveAnchor(p.activeHighlight, {
          stages: p.trayCount + 1,
          feedStage: p.nf,
          u2,
          u3,
          extractZ,
        });
        if (liveAnchor) {
          ring.visible = true;
          const pulse = 1 + 0.035 * Math.sin(t * 4.2);
          ring.scale.set(pulse, pulse, 1);
          ring.position.set(liveAnchor.anchor[0], liveAnchor.anchor[1], liveAnchor.anchor[2]);
          ring.rotation.set(
            liveAnchor.ringRotation[0],
            liveAnchor.ringRotation[1],
            liveAnchor.ringRotation[2],
          );
        } else {
          ring.visible = false;
        }
      }
    }

    const showInternals = p.shellMode !== 'assembled' && !p.isolate && !p.traysGhosted;
    mo.liq = approach(
      mo.liq,
      p.pinched ? 0.25 : Math.max(0.35, Math.min(2.4, p.liquidL / 550)),
      0.5,
      dt,
    );
    mo.vap = approach(
      mo.vap,
      p.pinched ? 0.14 : Math.max(0.28, Math.min(2.4, p.vbar / 550)) * (1 + 0.65 * hv.floodIntensity),
      0.5,
      dt,
    );
    const liqDrive = mo.liq;
    const vaporDrive = mo.vap;
    mo.liqPhase += liqDrive * dt;
    mo.vapPhase += vaporDrive * dt;
    mo.weepPhase += hv.weepSpeed * dt;
    mo.poolShader = advanceShaderPhase(mo.poolShader, liqDrive, dt);
    mo.curtainShader = advanceShaderPhase(
      mo.curtainShader,
      liqDrive * (1 - 0.3 * hv.weepIntensity),
      dt,
    );

    // Update GPU shader time/flow uniforms (zero allocation, zero CPU instance loop for curtains/pools)
    if (showInternals) {
      pr.trayLiquidMat.uniforms.uTime.value = t;
      pr.trayLiquidMat.uniforms.uPhase.value = mo.poolShader;
      pr.trayLiquidMat.uniforms.uSpeed.value = liqDrive;
      pr.trayLiquidMat.uniforms.uFlood.value = hv.floodIntensity;

      pr.trayCurtainMat.uniforms.uTime.value = t;
      pr.trayCurtainMat.uniforms.uPhase.value = mo.curtainShader;
      pr.trayCurtainMat.uniforms.uSpeed.value = liqDrive * (1 - 0.3 * hv.weepIntensity);
      pr.trayCurtainMat.uniforms.uWeepThin.value = hv.weepIntensity;
      pr.trayCurtainMat.uniforms.uOpacity.value = hv.curtainOpacity;
    }

    const dcm = dcBackupInstRef.current;
    if (dcm) {
      const showDc = showInternals && hv.dcBackupVisible;
      if (!showDc) {
        if (!dcWarmedRef.current) {
          if (showInternals) dcWarmedRef.current = true;
          dcm.visible = showInternals;
        } else {
          dcm.visible = false;
        }
      } else {
        dcWarmedRef.current = true;
        dcm.visible = true;
      }
    }

    const runParticles =
      showInternals &&
      (!p.lightParticles || ((previewFrameRef.current = (previewFrameRef.current + 1) & 1) === 0));

    // 4. Effervescent rising vapor micro-bubbles (active sieve decks + two-phase feed flash)
    const m = bubbleRef.current;
    if (m) {
      m.visible = showInternals;
      if (runParticles) {
        const riseSpan = hv.vaporRiseSpan;
        const entrainBoost = 1 + 0.45 * hv.entrainmentIntensity;
        const wobbleAmp = 0.011 + 0.014 * hv.entrainmentIntensity;
        const fVapFrac = p.feedSplit.vaporFrac;
        const feedIdxZero = Math.max(0, Math.min(p.trayCount - 1, p.nf - 1));
        const feedFanY =
          TRAY_TOP_Y - feedIdxZero * p.traySpacing + (midIdx - feedIdxZero) * 0.13 * u3;
        const feedZ = 0.22 * u3 + trayExtractZRef.current[feedIdxZero];
        const feedBubbleHeight =
          p.traySpacing * (0.45 + 0.55 * fVapFrac + 0.25 * p.feedSplit.superheatBoost);
        const bSeeds = p.bubbleSeeds;
        const bCount = Math.min(p.activeBubbleCount, bSeeds.length);

        for (let i = 0; i < bCount; i++) {
          const b = bSeeds[i];
          const u = (mo.vapPhase * b.speed + b.phase) % 1;
          if (b.kind === 'feed') {
            if (fVapFrac < 0.02) {
              dummy.position.set(0, 0, 0);
              dummy.rotation.set(0, 0, 0);
              dummy.scale.setScalar(0);
              dummy.updateMatrix();
              m.setMatrixAt(i, dummy.matrix);
              continue;
            }
            const x = b.x - 0.68 * u2 + Math.sin(t * 4.8 + i) * 0.008;
            const y = feedFanY + 0.02 + u * feedBubbleHeight;
            const z = b.z + feedZ + Math.cos(t * 4.1 + i) * 0.008;
            const sc =
              Math.sin(u * Math.PI) *
              b.size *
              (0.7 + 0.65 * fVapFrac + 0.3 * p.feedSplit.superheatBoost) *
              (p.pinched ? 0.65 : 1);
            dummy.position.set(x, y, z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(sc * 0.85, sc * 1.12, sc * 0.85);
            dummy.updateMatrix();
            m.setMatrixAt(i, dummy.matrix);
            continue;
          }

          const baseTrayY = TRAY_TOP_Y - b.tray * p.traySpacing;
          const fanY = baseTrayY + (midIdx - b.tray) * 0.13 * u3;
          const y = fanY + 0.018 + u * riseSpan;
          const wobble = Math.sin(t * 5.2 + i) * wobbleAmp;
          const x = b.x + wobble;
          const z =
            b.z +
            Math.cos(t * 4.2 + i) * wobbleAmp * 0.85 +
            0.22 * u3 +
            trayExtractZRef.current[b.tray];
          const sc = Math.sin(u * Math.PI) * b.size * (p.pinched ? 0.65 : entrainBoost);
          dummy.position.set(x, y, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(sc * 0.85, sc * (1.0 + 0.42 * hv.entrainmentIntensity), sc * 0.85);
          dummy.updateMatrix();
          m.setMatrixAt(i, dummy.matrix);
        }
        m.instanceMatrix.needsUpdate = true;
      }
    }

    // 5. Liquid inlets only: reflux nozzle onto tray 1 + q-split sparger liquid at F-101
    const cm = cascadeRef.current;
    if (cm) {
      cm.visible = showInternals;
      if (runParticles) {
        const feedIdxZero = Math.max(0, Math.min(p.trayCount - 1, p.nf - 1));
        const feedDiv = Math.max(1, p.feedDrops - 1);
        const cSeeds = p.cascadeSeeds;
        const cCount = Math.min(p.activeCascadeCount, cSeeds.length);
        const fLiqFrac = p.feedSplit.liquidFrac;
        const fLiqScaleBoost = fLiqFrac * (1 + 0.35 * p.feedSplit.subcoolBoost);

        for (let i = 0; i < cCount; i++) {
          const seed = cSeeds[i];
          const u = (mo.liqPhase * seed.speed + seed.phase) % 1;
          let sc = Math.sin(u * Math.PI) * (p.pinched ? 0.68 : 1.0);
          dummy.rotation.set(0, 0, 0);

          if (seed.kind === 'reflux') {
            const topFanY = TRAY_TOP_Y + (midIdx - 0) * 0.13 * u3;
            const x = SHELL_R - 0.06 - u * 0.24;
            const y = topFanY + 0.085 - Math.pow(u, 1.3) * 0.13;
            const z = seed.zFrac * 0.12 + 0.22 * u3 + trayExtractZRef.current[0];
            dummy.position.set(x, y, z);
            dummy.rotation.set(0, 0, 0.42);
          } else {
            // Pure vapor feeds (q <= 0) emit zero downward liquid drops
            if (fLiqFrac < 0.02) {
              sc = 0;
            } else {
              sc *= Math.max(0.35, fLiqScaleBoost);
            }
            const feedFanY =
              TRAY_TOP_Y - feedIdxZero * p.traySpacing + (midIdx - feedIdxZero) * 0.13 * u3;
            const x = -0.34 + (seed.k / feedDiv) * 0.56 - 0.68 * u2;
            const y = feedFanY + 0.055 - Math.pow(u, 1.35) * (0.095 + 0.03 * fLiqFrac);
            const z = seed.zFrac * 0.11 + 0.22 * u3 + trayExtractZRef.current[feedIdxZero];
            dummy.position.set(x, y, z);
          }
          dummy.scale.setScalar(sc);
          dummy.updateMatrix();
          cm.setMatrixAt(i, dummy.matrix);
        }
        cm.instanceMatrix.needsUpdate = true;
      }
    }

    // 6. Sieve-deck weeping rain (0 pixels on boot pre-warm; 0 draw calls after boot unless weepRatio > 1.0)
    const wm = weepRainInstRef.current;
    if (wm) {
      const showWeep = showInternals && hv.weepActive;
      if (!showWeep) {
        // A preview (the home page hero) never shows weeping, so it skips the boot pre-warm draw.
        if (!weepWarmedRef.current && !preview) {
          weepWarmedRef.current = true;
          dummy.position.set(0, 0, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          wm.setMatrixAt(0, dummy.matrix);
          wm.instanceMatrix.needsUpdate = true;
          wm.count = 1;
          wm.visible = showInternals;
        } else {
          wm.visible = false;
        }
      } else {
        weepWarmedRef.current = true;
        wm.visible = true;
        if (runParticles) {
          const wLen = 0.72 + 0.85 * hv.weepIntensity;
          const wSeeds = p.weepSeeds;
          const wCount = Math.min(p.activeWeepCount, wSeeds.length);
          wm.count = wCount;
          for (let i = 0; i < wCount; i++) {
            const w = wSeeds[i];
            const u = (mo.weepPhase * w.speed + w.phase) % 1;
            const baseTrayY = TRAY_TOP_Y - w.tray * p.traySpacing;
            const fanY = baseTrayY + (midIdx - w.tray) * 0.13 * u3;
            const dropSpan = (w.tray === p.trayCount - 1 ? 0.54 : 0.84) * p.traySpacing;
            const y = fanY - 0.015 - Math.pow(u, 1.32) * dropSpan;
            const z = w.zLocal + 0.22 * u3 + trayExtractZRef.current[w.tray];
            const env = Math.sin(u * Math.PI);
            dummy.position.set(w.xLocal, y, z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(0.9 * env, wLen * env, 0.9 * env);
            dummy.updateMatrix();
            wm.setMatrixAt(i, dummy.matrix);
          }
          wm.instanceMatrix.needsUpdate = true;
        }
      }
    }
  });

  // Cutaway opening centered facing front (+Z, skewed slightly toward +X)
  const cutOpenAngle = Math.PI * 0.72;
  const cutOpenCenter = Math.PI * 0.14;
  const cylThetaStart = cutOpenCenter + cutOpenAngle / 2;
  const cylThetaLen = Math.PI * 2 - cutOpenAngle;
  const rimA1 = cylThetaStart;
  const rimA2 = cylThetaStart + cylThetaLen;

  const shellHeight = TOWER_TOP_Y - SKIRT_H;
  const shellMidY = (TOWER_TOP_Y + SKIRT_H) / 2;

  const interactive = Boolean(!preview && (onPartSelect || onPartHover));
  const partBind = (id: string, label: string) =>
    interactive
      ? {
          onClick: (e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation();
            onPartSelect?.(selectedPartId === id ? null : id, {
            partId: id,
            point: [e.point.x, e.point.y, e.point.z],
          });
          },
          onPointerOver: (e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation();
            onPartHover?.({ id, label });
          },
          onPointerOut: (e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation();
            onPartHover?.(null);
          },
        }
      : {};

  const trayInstBind = interactive
    ? {
        onClick: (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (e.instanceId === undefined) return;
          const id = `tray_${String(e.instanceId + 1).padStart(2, '0')}`;
          onPartSelect?.(selectedPartId === id ? null : id, {
            partId: id,
            point: [e.point.x, e.point.y, e.point.z],
          });
        },
        onPointerMove: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          if (e.instanceId === undefined) return;
          const idx = e.instanceId;
          const stageNum = idx + 1;
          const id = `tray_${String(stageNum).padStart(2, '0')}`;
          const xVal =
            distillState?.stageX[idx] ?? 0.9 - (idx / Math.max(1, totalStages - 1)) * 0.85;
          const tVal =
            distillState?.stageTempC[idx] ?? 89 + (idx / Math.max(1, totalStages - 1)) * 32;
          onPartHover?.({
            id,
            label: `Tray ${stageNum}${stageNum === nf ? ' (feed)' : ''} · x ${(xVal * 100).toFixed(1)}% · ${tVal.toFixed(1)} °C`,
          });
        },
        onPointerOut: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          onPartHover?.(null);
        },
      }
    : {};

  const xrayPipes = Boolean(overlays.flowPath && !isolating && !ghosting);
  const feedRiserH = Math.max(0.15, feedY - 0.65);

  const activeSubsystem = getDistillationSubsystem(activeHighlight);
  const showTowerShell = !isolating || activeSubsystem === 'column';
  const showCatwalksAndRack = !isolating || activeSubsystem === 'column';
  const showFeedSkid = !isolating || activeSubsystem === 'feed_skid';
  const showFeed = !isolating || activeSubsystem === 'feed_line';
  const showCondenser = !isolating || activeSubsystem === 'condenser';
  const showDrum = !isolating || activeSubsystem === 'reflux_drum';
  const showReboiler = !isolating || activeSubsystem === 'reboiler';
  const showTakeoffStation =
    !isolating ||
    activeSubsystem === 'reflux_drum' ||
    activeSubsystem === 'reboiler' ||
    activeSubsystem === 'takeoff';

  const matsFor = (partIds: string[], vesselParentIds?: string[]) => {
    if (!ghosting && !isolating) return mats;
    if (ghosting) {
      return partIds.some(focus.has) ? litMats : ghostMats;
    }
    if (
      activeHighlight &&
      (partIds.some(focus.has) ||
        (vesselParentIds && vesselParentIds.includes(activeHighlight)))
    ) {
      return mats;
    }
    return ghostMats;
  };

  const towerMats = matsFor(['tower_shell']);
  const towerGhosted = towerMats === ghostMats;
  const catwalkMats = matsFor(['tower_shell']);
  const feedSkidMats = matsFor(['feed_preheater']);
  const feedPumpMats = matsFor(['feed_pump'], ['feed_preheater']);
  const pi102Mats = matsFor(['pi_102'], ['feed_preheater']);
  const ti101Mats = matsFor(['ti_101'], ['feed_preheater']);
  const feedRiserMats = matsFor(['feed_nozzle', 'feed_valve']);
  const feedNozzleMats = matsFor(['feed_nozzle']);
  const feedValveMats = matsFor(['feed_valve'], ['feed_nozzle']);
  const condenserMats = matsFor(['condenser']);
  const pi101Mats = matsFor(['pi_101'], ['condenser']);
  const cwInMats = matsFor(['cw_valve_in'], ['condenser']);
  const cwOutMats = matsFor(['cw_valve_out'], ['condenser']);
  const drumMats = matsFor(['reflux_drum']);
  const lg101Mats = matsFor(['lg_101'], ['reflux_drum']);
  const refluxPumpMats = matsFor(['reflux_pump'], ['reflux_drum']);
  const refluxValveMats = matsFor(['reflux_valve'], ['reflux_drum']);
  const distillateValveMats = matsFor(['distillate_valve'], ['reflux_drum']);
  const refluxPipeMats = matsFor(['reflux_drum', 'reflux_pump', 'reflux_valve']);
  const distillatePipeMats = matsFor(['reflux_drum', 'distillate_valve']);
  const reboilerMats = matsFor(['reboiler']);
  const steamValveMats = matsFor(['steam_valve'], ['reboiler']);
  const lg102Mats = matsFor(['lg_102'], ['reboiler']);
  const bottomsValveMats = matsFor(['bottoms_valve'], ['reboiler']);
  const fi101Mats = matsFor(['fi_101'], ['reflux_drum']);
  const fi102Mats = matsFor(['fi_102'], ['reboiler']);

  const anchorMeta = computeDistillationLiveAnchor(activeHighlight, {
    stages: totalStages,
    feedStage: nf,
    u2: 0,
    u3: 0,
  });
  const ringRadius = anchorMeta?.ringRadius ?? SHELL_R + 0.16;
  const ringTubeRadius = Math.min(0.018, Math.max(0.0085, ringRadius * 0.08));

  return (
    <group>
      {/* 1. VESSEL SHELL, SKIRT, FLANGES & MANWAYS (Clickable: tower_shell) */}
      <group visible={showTowerShell}>
        <mesh position={[0, 0.02, 0]} material={towerMats.castIron} receiveShadow raycast={NO_RAYCAST}>
          <cylinderGeometry args={[SHELL_R + 0.24, SHELL_R + 0.26, 0.04, 32]} />
        </mesh>
        <mesh position={[0, 0.062, 0]} material={towerMats.carbonSteelDark} castShadow receiveShadow raycast={NO_RAYCAST}>
          <cylinderGeometry args={[SHELL_R + 0.18, SHELL_R + 0.19, 0.045, 32]} />
        </mesh>
        <mesh geometry={staticFrameGeos.anchorLugs} material={towerMats.carbonSteelDark} raycast={NO_RAYCAST} />
        <mesh geometry={staticFrameGeos.anchorBolts} material={towerMats.boltSteel} raycast={NO_RAYCAST} />
        <mesh
          position={[0, SKIRT_H / 2, 0]}
          material={towerMats.carbonSteelDark}
          castShadow
          receiveShadow
          {...partBind('tower_shell', 'Column Vessel T-101')}
        >
          <cylinderGeometry args={[SHELL_R, SHELL_R, SKIRT_H, 32]} />
        </mesh>
        <mesh position={[0, SKIRT_H * 0.45, SHELL_R - 0.02]} rotation={[Math.PI / 2, 0, 0]} material={towerMats.castIron} raycast={NO_RAYCAST}>
          <cylinderGeometry args={[0.16, 0.16, 0.08, 18]} />
        </mesh>
        <mesh
          position={[0, SKIRT_H, 0]}
          geometry={dishBot}
          material={towerMats.vesselCladding}
          castShadow
          {...partBind('tower_shell', 'Column Vessel T-101')}
        />

        {/* MAIN VESSEL SHELL: Deep Slate-Petrol outer cladding + bright machined silver rims */}
        {shellMode === 'assembled' && (
          <mesh
            position={[0, shellMidY, 0]}
            material={towerMats.vesselCladding}
            castShadow
            receiveShadow
            {...partBind('tower_shell', 'Column Vessel T-101')}
          >
            <cylinderGeometry args={[SHELL_R + 0.005, SHELL_R + 0.005, shellHeight, 32]} />
          </mesh>
        )}
        {shellMode === 'cutaway' && (
          <group>
            {/* Outer Slate-Petrol cladding */}
            <mesh
              position={[0, shellMidY, 0]}
              material={towerMats.vesselCladding}
              castShadow
              receiveShadow
              {...partBind('tower_shell', 'Column Vessel T-101')}
            >
              <cylinderGeometry
                args={[SHELL_R + 0.006, SHELL_R + 0.006, shellHeight, 32, 1, true, cylThetaStart, cylThetaLen]}
              />
            </mesh>
            {/* Inner brushed stainless wall */}
            <mesh position={[0, shellMidY, 0]} material={towerMats.stainlessCutInner} receiveShadow raycast={NO_RAYCAST}>
              <cylinderGeometry
                args={[SHELL_R - 0.002, SHELL_R - 0.002, shellHeight, 32, 1, true, cylThetaStart, cylThetaLen]}
              />
            </mesh>
            {/* Bright machined cut edge trims */}
            {[rimA1, rimA2].map((a, idx) => (
              <mesh
                key={idx}
                position={[Math.sin(a) * (SHELL_R - 0.006), shellMidY, Math.cos(a) * (SHELL_R - 0.006)]}
                rotation={[0, a, 0]}
                material={towerMats.stainlessMachinedRim}
                castShadow
                raycast={NO_RAYCAST}
              >
                <boxGeometry args={[0.026, shellHeight, 0.042]} />
              </mesh>
            ))}
            {[SKIRT_H + 0.015, TOWER_TOP_Y - 0.015].map((ry, idx) => (
              <mesh
                key={idx}
                position={[0, ry, 0]}
                rotation={[Math.PI / 2, 0, Math.PI / 2 - cylThetaStart]}
                material={towerMats.stainlessMachinedRim}
                raycast={NO_RAYCAST}
              >
                <torusGeometry args={[SHELL_R - 0.006, 0.016, 8, 28, cylThetaLen]} />
              </mesh>
            ))}
          </group>
        )}
        {shellMode === 'glass' && (
          <mesh
            position={[0, shellMidY, 0]}
            material={towerMats.glassShell}
            renderOrder={5}
            raycast={NO_RAYCAST}
          >
            <cylinderGeometry args={[SHELL_R, SHELL_R, shellHeight, 32, 1, true]} />
          </mesh>
        )}

        {FLANGE_YS.map((fy, idx) => (
          <group key={idx} position={[0, fy, 0]}>
            <mesh material={towerMats.flangeSteel} castShadow receiveShadow raycast={NO_RAYCAST}>
              <cylinderGeometry args={[SHELL_R + 0.11, SHELL_R + 0.11, 0.036, 32]} />
            </mesh>
            <mesh position={[0, 0.02, 0]} material={towerMats.gasketDark} raycast={NO_RAYCAST}>
              <cylinderGeometry args={[SHELL_R + 0.05, SHELL_R + 0.05, 0.006, 28]} />
            </mesh>
          </group>
        ))}
        <instancedMesh
          ref={sectionBoltsRef}
          args={[undefined, undefined, FLANGE_YS.length * 20]}
          geometry={sectionBoltGeo}
          material={towerMats.boltSteel}
          raycast={NO_RAYCAST}
        />

        <mesh
          position={[0, TOWER_TOP_Y, 0]}
          geometry={dishTop}
          material={towerMats.vesselCladding}
          castShadow
          {...partBind('tower_shell', 'Column Vessel T-101')}
        />

        <mesh position={[-SHELL_R - 0.008, 1.52, 0.08]} rotation={[0, -Math.PI / 2, 0]} material={towerMats.brass} raycast={NO_RAYCAST}>
          <boxGeometry args={[0.18, 0.11, 0.01]} />
        </mesh>
        <Manway y={1.72} angle={Math.PI * 0.78} mats={towerMats} />
        <Manway y={3.18} angle={Math.PI * 0.78} mats={towerMats} />
        <Manway y={4.42} angle={Math.PI * 0.78} mats={towerMats} />

        <mesh position={[0, SKIRT_H + 0.08, 0]} material={towerGhosted ? mats.ghostAccent : pools.sumpMat} raycast={NO_RAYCAST}>
          <cylinderGeometry args={[SHELL_R - 0.04, SHELL_R - 0.14, 0.24, 24]} />
        </mesh>
      </group>

      {/* 2. INSTANCED CLICKABLE & EXTRACTABLE SIEVE TRAYS (tray_01..tray_{N-1}) */}
      <group>
        <instancedMesh
          ref={trayRingInstRef}
          args={[undefined, undefined, MAX_TRAYS]}
          geometry={trayGeos.trayRingGeo}
          material={traysGhosted ? ghostMats.carbonSteelDark : mats.carbonSteelDark}
          frustumCulled={false}
          raycast={NO_RAYCAST}
        />
        <instancedMesh
          ref={sieveDeckInstRef}
          args={[undefined, undefined, MAX_TRAYS]}
          geometry={trayGeos.sieveDeckGeo}
          material={traysGhosted ? ghostMats.sieveMat : mats.sieveMat}
          receiveShadow
          frustumCulled={false}
          {...trayInstBind}
        />
        <instancedMesh
          ref={weirInstRef}
          args={[undefined, undefined, MAX_TRAYS]}
          geometry={trayGeos.weirGeo}
          material={traysGhosted ? ghostMats.flangeSteel : mats.flangeSteel}
          frustumCulled={false}
          raycast={NO_RAYCAST}
        />
        <instancedMesh
          ref={apronInstRef}
          args={[undefined, undefined, MAX_TRAYS]}
          geometry={trayGeos.apronUnitGeo}
          material={traysGhosted ? ghostMats.flangeSteel : mats.flangeSteel}
          frustumCulled={false}
          raycast={NO_RAYCAST}
        />
        <instancedMesh
          ref={liquidPoolInstRef}
          visible={!traysGhosted}
          args={[undefined, undefined, MAX_TRAYS]}
          geometry={trayGeos.liquidPoolGeo}
          material={pools.trayLiquidMat}
          frustumCulled={false}
          {...trayInstBind}
        />
        <instancedMesh
          ref={frothInstRef}
          visible={!traysGhosted}
          args={[undefined, undefined, MAX_TRAYS]}
          geometry={trayGeos.frothUnitGeo}
          material={pools.trayFrothMat}
          frustumCulled={false}
          raycast={NO_RAYCAST}
        />
        <instancedMesh
          ref={curtainInstRef}
          visible={!traysGhosted}
          args={[undefined, undefined, MAX_TRAYS]}
          geometry={trayGeos.curtainUnitGeo}
          material={pools.trayCurtainMat}
          frustumCulled={false}
          raycast={NO_RAYCAST}
        />
        <instancedMesh
          ref={dcBackupInstRef}
          visible={!traysGhosted}
          args={[undefined, undefined, MAX_TRAYS]}
          geometry={trayGeos.dcBackupUnitGeo}
          material={pools.dcBackupMat}
          frustumCulled={false}
          raycast={NO_RAYCAST}
        />
        <instancedMesh
          ref={weepRainInstRef}
          visible={!traysGhosted}
          args={[undefined, undefined, maxWeepCount]}
          geometry={trayGeos.weepRainGeo}
          material={pools.weepRainMat}
          renderOrder={2}
          frustumCulled={false}
          raycast={NO_RAYCAST}
        />

        <instancedMesh
          ref={bubbleRef}
          args={[undefined, undefined, maxBubbleCount]}
          geometry={bubbleGeo}
          material={pools.bubbleMat}
          frustumCulled={false}
          raycast={NO_RAYCAST}
        />
        <instancedMesh
          ref={cascadeRef}
          args={[undefined, undefined, maxCascadeCount]}
          geometry={cascadeGeo}
          material={pools.cascadeMat}
          frustumCulled={false}
          raycast={NO_RAYCAST}
        />
      </group>

      {/* 3A. LEFT FEED SKID: PUMP P-101 + GAUGE PI-102 + INLINE PREHEATER E-101 + THERMOMETER TI-101 */}
      <group ref={feedSkidGroupRef} visible={showFeedSkid}>
        <mesh
          position={[-1.82, 0.22, -0.04]}
          material={pools.hitProxyMat}
          {...partBind('feed_pump', 'Feed Pump P-101')}
        >
          <boxGeometry args={[0.32, 0.3, 0.48]} />
        </mesh>
        <mesh
          position={[-1.82, 0.52, 0.06]}
          material={pools.hitProxyMat}
          {...partBind('pi_102', `Pump Discharge Gauge PI-102 (${(topPressureBar + columnDeltaPBar).toFixed(2)} bar)`)}
        >
          <boxGeometry args={[0.16, 0.2, 0.14]} />
        </mesh>
        <mesh
          position={[-1.28, 0.32, 0.06]}
          material={pools.hitProxyMat}
          {...partBind('feed_preheater', `Inline Feed Preheater E-101 (${Math.round(heaterTC)} °C)`)}
        >
          <boxGeometry args={[0.6, 0.34, 0.34]} />
        </mesh>
        <mesh
          position={[-1.16, 0.6, 0.1]}
          material={pools.hitProxyMat}
          {...partBind('ti_101', `Feed Temp Indicator TI-101 (${Math.round(heaterTC)} °C)`)}
        >
          <boxGeometry args={[0.16, 0.18, 0.14]} />
        </mesh>
        <FeedSkidAssembly
          heaterTC={heaterTC}
          topPressureBar={topPressureBar}
          columnDeltaPBar={columnDeltaPBar}
          heaterCollarMat={pools.heaterCollarMat}
          xrayPipes={xrayPipes}
          mats={feedSkidMats}
          pumpMats={feedPumpMats}
          pi102Mats={pi102Mats}
          ti101Mats={ti101Mats}
          ghostedCollar={feedSkidMats === ghostMats}
        />
      </group>

      {/* 3B. MOVABLE FEED RISER, HANDWHEEL VALVE FV-101 & SPARGER F-101 */}
      <group ref={feedGroupRef} visible={showFeed}>
        {/* Dynamic vertical riser driven purely by transform scale/position (zero TubeGeometry rebuilds) */}
        <mesh
          position={[-0.82, 0.65 + feedRiserH / 2, 0.06]}
          scale={[1, feedRiserH, 1]}
          material={xrayPipes ? feedRiserMats.xrayPipeGlass : feedRiserMats.feedGreen}
          renderOrder={xrayPipes ? 6 : 0}
          raycast={NO_RAYCAST}
        >
          <cylinderGeometry args={[0.032, 0.032, 1, 14]} />
        </mesh>

        {/* Sliding upper feed elbow, handwheel valve FV-101, nozzle & internal sparger */}
        <group position={[0, feedY, 0]}>
          <mesh
            position={[-0.82, -0.32, 0.12]}
            material={pools.hitProxyMat}
            {...partBind('feed_valve', 'Feed Inlet Valve FV-101')}
          >
            <boxGeometry args={[0.24, 0.24, 0.28]} />
          </mesh>
          <mesh
            position={[-0.56, 0, 0.03]}
            material={pools.hitProxyMat}
            {...partBind('feed_nozzle', `Feed Nozzle F-101 · Tray ${nf}`)}
          >
            <boxGeometry args={[0.6, 0.22, 0.22]} />
          </mesh>
          <mesh
            position={[-0.82, 0, 0.06]}
            material={xrayPipes ? feedNozzleMats.xrayPipeGlass : feedNozzleMats.feedGreen}
            renderOrder={xrayPipes ? 6 : 0}
            raycast={NO_RAYCAST}
          >
            <sphereGeometry args={[0.038, 12, 10]} />
          </mesh>
          <FlangedPipe
            points={[
              [-0.82, 0, 0.06],
              [-SHELL_R, 0, 0],
            ]}
            radius={0.032}
            material={feedNozzleMats.feedGreen}
            mats={feedNozzleMats}
            xray={xrayPipes}
            flangeStart={false}
            bendRadius={0.08}
          />
          <HandwheelValve
            position={[-0.82, -0.32, 0.06]}
            flowDir={[0, 1, 0]}
            stemDir={[0, 0, 1]}
            pipeRadius={0.032}
            mats={feedValveMats}
          />
          <mesh
            position={[-SHELL_R - 0.015, 0, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={feedNozzleMats.feedGreen}
            raycast={NO_RAYCAST}
          >
            <cylinderGeometry args={[0.078, 0.078, 0.04, 18]} />
          </mesh>
          <mesh
            position={[-0.06, 0, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={feedNozzleMats.feedGreen}
            raycast={NO_RAYCAST}
          >
            <cylinderGeometry args={[0.022, 0.022, SHELL_R * 1.48, 14]} />
          </mesh>
        </group>
      </group>

      {/* 8. KETTLE REBOILER E-103 + STEAM VALVE SV-101 + SIGHT GLASS LG-102 + BOTTOMS VALVE BV-101 */}
      <group ref={reboilerGroupRef} visible={showReboiler}>
        <mesh
          position={[1.69, 0.68, -0.02]}
          material={pools.hitProxyMat}
          {...partBind('reboiler', `Kettle Reboiler E-103 (Stage ${totalStages})`)}
        >
          <boxGeometry args={[1.3, 0.8, 0.68]} />
        </mesh>
        <mesh
          position={[2.48, 1.04, 0.08]}
          material={pools.hitProxyMat}
          {...partBind('steam_valve', 'Heating Steam Valve SV-101')}
        >
          <boxGeometry args={[0.24, 0.24, 0.28]} />
        </mesh>
        <mesh
          position={[1.18, 0.76, 0.44]}
          material={pools.hitProxyMat}
          {...partBind('lg_102', 'Reboiler Level Sight Glass LG-102')}
        >
          <boxGeometry args={[0.18, 0.4, 0.18]} />
        </mesh>
        <mesh
          position={[1.76, 0.24, 0.52]}
          material={pools.hitProxyMat}
          {...partBind('bottoms_valve', 'Bottoms Control Valve BV-101')}
        >
          <boxGeometry args={[0.24, 0.28, 0.24]} />
        </mesh>
        <KettleReboiler
          shellMode={shellMode}
          poolMat={pools.kettlePoolMat}
          liquidHex={botHex}
          xrayPipes={xrayPipes}
          mats={reboilerMats}
          steamMats={steamValveMats}
          lgMats={lg102Mats}
          bottomsMats={bottomsValveMats}
          ghostedPool={reboilerMats === ghostMats}
        />
      </group>

      {/* 6. OVERHEAD CONDENSER E-102 + GAUGE PI-101 + CW VALVES CWV-101 / CWV-102 */}
      <group ref={condenserGroupRef} visible={showCondenser}>
        <mesh
          position={[RACK_X, COND_Y, -0.02]}
          material={pools.hitProxyMat}
          {...partBind('condenser', 'Overhead Condenser E-102')}
        >
          <boxGeometry args={[0.5, 0.5, 1.28]} />
        </mesh>
        <mesh
          position={[0.92, 5.9, 0.03]}
          material={pools.hitProxyMat}
          {...partBind('pi_101', `Overhead Pressure Gauge PI-101 (${topPressureBar.toFixed(2)} bar)`)}
        >
          <boxGeometry args={[0.2, 0.22, 0.16]} />
        </mesh>
        <mesh
          position={[RACK_X, 4.125, 0.74]}
          material={pools.hitProxyMat}
          {...partBind('cw_valve_in', 'Cooling Water Supply Valve CWV-101')}
        >
          <boxGeometry args={[0.22, 0.22, 0.24]} />
        </mesh>
        <mesh
          position={[RACK_X, 4.825, 0.74]}
          material={pools.hitProxyMat}
          {...partBind('cw_valve_out', 'Cooling Water Return Valve CWV-102')}
        >
          <boxGeometry args={[0.22, 0.22, 0.24]} />
        </mesh>
        <FlangedPipe
          points={[
            [0, TOWER_TOP_Y + DISH_H, 0],
            [0, 5.76, 0],
            [RACK_X, 5.76, 0],
            [RACK_X, COND_Y + 0.185, 0],
          ]}
          radius={0.056}
          mats={condenserMats}
          xray={xrayPipes}
          bendRadius={0.2}
        />
        <PressureGauge
          position={[0.92, 5.9, 0.03]}
          label="PI-101"
          valueText={topPressureBar.toFixed(2)}
          unit="bar"
          fraction={clamp01((topPressureBar - 0.8) / 1.8)}
          ghosted={pi101Mats.brass === pi101Mats.ghostSteel}
          mats={pi101Mats}
        />
        <OverheadCondenser
          shellMode={shellMode}
          mats={condenserMats}
          cwInMats={cwInMats}
          cwOutMats={cwOutMats}
        />
      </group>

      {/* 7. REFLUX DRUM V-101 + SIGHT GLASS LG-101 + PUMP P-102 + VALVES LV-101 / DV-101 */}
      <group ref={drumGroupRef} visible={showDrum}>
        <mesh
          position={[RACK_X, DRUM_Y, -0.02]}
          material={pools.hitProxyMat}
          {...partBind('reflux_drum', 'Reflux Drum V-101')}
        >
          <boxGeometry args={[0.48, 0.5, 1.14]} />
        </mesh>
        <mesh
          position={[2.11, DRUM_Y, 0.15]}
          material={pools.hitProxyMat}
          {...partBind('lg_101', 'Reflux Drum Sight Glass LG-101')}
        >
          <boxGeometry args={[0.16, 0.4, 0.18]} />
        </mesh>
        <mesh
          position={[1.18, 3.04, 0]}
          material={pools.hitProxyMat}
          {...partBind('reflux_pump', 'Centrifugal Reflux Pump P-102')}
        >
          <boxGeometry args={[0.42, 0.32, 0.28]} />
        </mesh>
        <mesh
          position={[1.1, 3.88, 0.08]}
          material={pools.hitProxyMat}
          {...partBind('reflux_valve', 'Reflux Return Valve LV-101')}
        >
          <boxGeometry args={[0.24, 0.24, 0.28]} />
        </mesh>
        <mesh
          position={[2.48, 2.86, 0.24]}
          material={pools.hitProxyMat}
          {...partBind('distillate_valve', 'Distillate Product Valve DV-101')}
        >
          <boxGeometry args={[0.24, 0.24, 0.28]} />
        </mesh>
        <group position={[RACK_X, DRUM_Y, 0]}>
          {[-0.28, 0.28].map((z, idx) => (
            <mesh key={idx} position={[0, -0.22, z]} material={drumMats.castIron} castShadow raycast={NO_RAYCAST}>
              <boxGeometry args={[0.32, 0.17, 0.08]} />
            </mesh>
          ))}
          {shellMode === 'glass' ? (
            <mesh
              rotation={[Math.PI / 2, 0, 0]}
              material={drumMats.glassShell}
              renderOrder={5}
              raycast={NO_RAYCAST}
            >
              <cylinderGeometry args={[0.21, 0.21, 0.92, 24, 1, true]} />
            </mesh>
          ) : (
            <>
              <mesh
                rotation={[Math.PI / 2, 0, 0]}
                material={drumMats.vesselCladding}
                castShadow={shellMode === 'assembled'}
                raycast={NO_RAYCAST}
              >
                <cylinderGeometry
                  args={[
                    0.214,
                    0.214,
                    0.92,
                    24,
                    1,
                    shellMode === 'cutaway',
                    shellMode === 'cutaway' ? Math.PI * 0.72 : 0,
                    shellMode === 'cutaway' ? Math.PI * 1.28 : Math.PI * 2,
                  ]}
                />
              </mesh>
              {shellMode === 'cutaway' && (
                <mesh rotation={[Math.PI / 2, 0, 0]} material={drumMats.stainlessCutInner} raycast={NO_RAYCAST}>
                  <cylinderGeometry
                    args={[0.208, 0.208, 0.92, 24, 1, true, Math.PI * 0.72, Math.PI * 1.28]}
                  />
                </mesh>
              )}
            </>
          )}
          {[-0.46, 0.46].map((z, idx) => (
            <mesh key={idx} position={[0, 0, z]} scale={[1, 1, 0.65]} material={drumMats.vesselCladding} castShadow raycast={NO_RAYCAST}>
              <sphereGeometry args={[0.214, 20, 14]} />
            </mesh>
          ))}
          <mesh position={[0, -0.06, 0]} rotation={[Math.PI / 2, 0, 0]} material={drumMats === ghostMats ? mats.ghostAccent : pools.drumLiquidMat} raycast={NO_RAYCAST}>
            <cylinderGeometry args={[0.185, 0.185, 0.84, 18, 1, false, 0, Math.PI]} />
          </mesh>
          <SightGlass
            position={[0.27, 0, 0.15]}
            height={0.34}
            level={Math.max(0.25, Math.min(0.85, 0.45 + refluxR * 0.06))}
            liquidColor={topHex}
            ghosted={lg101Mats.sightGlass === lg101Mats.ghostAccent}
            mats={lg101Mats}
          />
        </group>

        <FlangedPipe
          points={[
            [RACK_X, COND_Y - 0.185, -0.18],
            [RACK_X, DRUM_Y + 0.21, -0.18],
          ]}
          radius={0.036}
          mats={drumMats}
          xray={xrayPipes}
        />

        <group position={[1.18, 2.86, 0]}>
          <mesh position={[0, 0.08, 0]} material={refluxPumpMats.castIron} castShadow raycast={NO_RAYCAST}>
            <boxGeometry args={[0.34, 0.06, 0.22]} />
          </mesh>
          <mesh position={[-0.08, 0.19, 0]} rotation={[0, 0, Math.PI / 2]} material={refluxPumpMats.cwBlue} castShadow raycast={NO_RAYCAST}>
            <cylinderGeometry args={[0.095, 0.095, 0.14, 18]} />
          </mesh>
          <mesh position={[0.08, 0.18, 0]} rotation={[0, 0, Math.PI / 2]} material={refluxPumpMats.carbonSteelDark} castShadow raycast={NO_RAYCAST}>
            <cylinderGeometry args={[0.068, 0.068, 0.18, 14]} />
          </mesh>
        </group>
        <FlangedPipe
          points={[
            [RACK_X, DRUM_Y - 0.21, -0.08],
            [RACK_X, 2.98, -0.08],
            [1.1, 2.98, 0],
          ]}
          radius={0.03}
          mats={refluxPipeMats}
          xray={xrayPipes}
          bendRadius={0.08}
        />
        <FlangedPipe
          points={[
            [1.1, 3.06, 0],
            [1.1, TRAY_TOP_Y, 0],
            [SHELL_R, TRAY_TOP_Y, 0],
          ]}
          radius={0.03}
          mats={refluxPipeMats}
          xray={xrayPipes}
          bendRadius={0.12}
        />
        <HandwheelValve
          position={[1.1, 3.88, 0]}
          flowDir={[0, 1, 0]}
          stemDir={[0, 0, 1]}
          pipeRadius={0.03}
          mats={refluxValveMats}
        />
        <FlangedPipe
          points={[
            [RACK_X + 0.21, DRUM_Y, 0.18],
            [2.48, DRUM_Y, 0.18],
            [2.48, 1.15, 0.18],
          ]}
          radius={0.026}
          material={distillatePipeMats.productEmerald}
          mats={distillatePipeMats}
          xray={xrayPipes}
          bendRadius={0.09}
        />
        <HandwheelValve
          position={[2.48, 2.86, 0.18]}
          flowDir={[0, -1, 0]}
          stemDir={[0, 0, 1]}
          pipeRadius={0.026}
          mats={distillateValveMats}
        />
      </group>

      {/* 8B. GROUNDED DISTILLATE (D) & BOTTOMS (B) TAKEOFF ROTAMETER HEADERS */}
      <group visible={showTakeoffStation}>
        <mesh
          position={[2.48, 0.78, 0.24]}
          material={pools.hitProxyMat}
          {...partBind('fi_101', 'Distillate Rotameter FI-101')}
        >
          <boxGeometry args={[0.18, 0.42, 0.18]} />
        </mesh>
        <mesh
          position={[2.56, 0.42, 0.52]}
          material={pools.hitProxyMat}
          {...partBind('fi_102', 'Bottoms Rotameter FI-102')}
        >
          <boxGeometry args={[0.18, 0.4, 0.18]} />
        </mesh>
        <ProductTakeoffStation
          topHex={topHex}
          botHex={botHex}
          xrayPipes={xrayPipes}
          mats={mats}
          fi101Mats={fi101Mats}
          fi102Mats={fi102Mats}
        />
      </group>

      {/* 4. CATWALK PLATFORMS & CAGED SAFETY LADDER (peels outward in Stage 1 teardown) */}
      <group ref={catwalkGroupRef} visible={showCatwalksAndRack}>
        <CatwalkPlatform y={2.88} mats={catwalkMats} />
        <CatwalkPlatform y={4.66} mats={catwalkMats} />
        <group position={[-SHELL_R - 0.24, 0, -0.34]} rotation={[0, -0.58, 0]}>
          <mesh geometry={staticFrameGeos.safetyLadder} material={catwalkMats.safetyYellow} raycast={NO_RAYCAST} />
        </group>
      </group>

      {/* 5. STRUCTURAL STEEL PIPE RACK */}
      <group visible={showCatwalksAndRack}>
        <mesh geometry={staticFrameGeos.pipeRackPlates} material={catwalkMats.castIron} receiveShadow raycast={NO_RAYCAST} />
        <mesh geometry={staticFrameGeos.pipeRackSteel} material={catwalkMats.carbonSteelDark} castShadow receiveShadow raycast={NO_RAYCAST} />
      </group>

      {/* 10. IMPERATIVELY TRACKED SELECTION HIGHLIGHT RING */}
      <mesh ref={highlightRingRef} visible={false} material={pools.highlightRingMat} raycast={NO_RAYCAST}>
        <torusGeometry args={[ringRadius, ringTubeRadius, 10, 32]} />
      </mesh>

      {/* 9. CONDITIONAL PROCESS OVERLAYS & CAD TEARDOWN LEADER LINES */}
      <SightFlowOverlay
        visible={Boolean(xrayPipes && overlays.explode < 0.06)}
        feedY={feedY}
        vaporRate={vaporV}
        liquidRate={liquidL}
        pinched={pinched}
        q={feedQ}
        lowPower={lightParticles}
      />
      {overlays.heatPath && !isolating && (
        <HeatPathOverlay
          visible
          qrMW={distillState?.QrMW ?? 6.31}
          qcMW={distillState?.QcMW ?? 6.69}
        />
      )}
      {overlays.explode > 0.08 && !isolating && <ExplodeLeaderLines visible />}
    </group>
  );
});
