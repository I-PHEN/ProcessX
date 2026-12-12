'use client';

/**
 * Reusable mechanical 3D piping & process instrumentation primitives.
 *
 * - `buildFilletedPipeGeo`: swept TubeGeometry with true tangential quadratic
 *   corner bends (no awkward overlapping sphere joints).
 * - `<BoltedFlangeRing />`: cached merged flange disc, gasket, and bolt ring (3 draw calls).
 * - `<FlangedPipe />`: swept pipe run with bolted flanges at endpoints.
 * - `<HandwheelValve />`: cached merged cast gate valve, stem, and spoked handwheel (7 draw calls).
 * - `<SightGlass />`: cached armored industrial level gauge with live fluid column.
 * - `<PressureGauge />`: brass siphon stem + chrome bezel + canvas Bourdon dial.
 */

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeStaticParts } from './geometryMerge';
import { approach } from './motion';
import { createGaugeDialTexture, type IndustrialMaterialSet } from './pbr';

const NO_RAYCAST = () => null;

/** Builds a smooth filleted CurvePath TubeGeometry from 3D waypoints. */
export function buildFilletedPipeGeo(
  points: ReadonlyArray<[number, number, number]>,
  radius: number,
  bendRadius = radius * 2.6,
  tubularSegments = 18,
): THREE.TubeGeometry {
  const vecs = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const path = new THREE.CurvePath<THREE.Vector3>();

  if (vecs.length < 2) {
    path.add(new THREE.LineCurve3(new THREE.Vector3(), new THREE.Vector3(0, 0.01, 0)));
    return new THREE.TubeGeometry(path, 4, radius, 8, false);
  }

  let cursor = vecs[0].clone();
  for (let i = 1; i < vecs.length - 1; i++) {
    const prev = vecs[i - 1];
    const curr = vecs[i];
    const next = vecs[i + 1];

    const vIn = new THREE.Vector3().subVectors(curr, prev);
    const vOut = new THREE.Vector3().subVectors(next, curr);
    const lIn = vIn.length();
    const lOut = vOut.length();

    if (lIn < 1e-4 || lOut < 1e-4) continue;
    vIn.normalize();
    vOut.normalize();

    const d = Math.min(bendRadius, lIn * 0.42, lOut * 0.42);
    const pEnter = curr.clone().addScaledVector(vIn, -d);
    const pExit = curr.clone().addScaledVector(vOut, d);

    if (cursor.distanceTo(pEnter) > 1e-4) {
      path.add(new THREE.LineCurve3(cursor, pEnter));
    }
    path.add(new THREE.QuadraticBezierCurve3(pEnter, curr.clone(), pExit));
    cursor = pExit;
  }

  const end = vecs[vecs.length - 1];
  if (cursor.distanceTo(end) > 1e-4) {
    path.add(new THREE.LineCurve3(cursor, end));
  }

  return new THREE.TubeGeometry(path, tubularSegments, radius, 8, false);
}

/** Quaternion orienting local +Y axis along an arbitrary direction vector. */
export function quatFromY(dir: [number, number, number]): THREE.Quaternion {
  const v = new THREE.Vector3(dir[0], dir[1], dir[2]);
  if (v.lengthSq() < 1e-8) return new THREE.Quaternion();
  v.normalize();
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
}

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

/** Raised-face bolted flange ring with pre-merged weld neck, gasket & hex bolts. */
export function BoltedFlangeRing({
  position = [0, 0, 0],
  direction = [0, 1, 0],
  pipeRadius,
  boltCount = 8,
  mats,
}: {
  position?: [number, number, number];
  direction?: [number, number, number];
  pipeRadius: number;
  boltCount?: number;
  mats: IndustrialMaterialSet;
}) {
  const [dx, dy, dz] = direction;
  const quat = useMemo(() => quatFromY([dx, dy, dz]), [dx, dy, dz]);
  const geos = useMemo(() => getFlangeGeos(pipeRadius, boltCount), [pipeRadius, boltCount]);

  return (
    <group position={position} quaternion={quat}>
      <mesh geometry={geos.flangeSteel} material={mats.flangeSteel} receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={geos.gasket} material={mats.gasketDark} raycast={NO_RAYCAST} />
      <mesh geometry={geos.bolts} material={mats.boltSteel} raycast={NO_RAYCAST} />
    </group>
  );
}

/** Continuous filleted process pipe run with bolted flanges at ends. */
export function FlangedPipe({
  points,
  radius,
  material,
  mats,
  bendRadius,
  flangeStart = true,
  flangeEnd = true,
  tubularSegments = 18,
  xray = false,
}: {
  points: ReadonlyArray<[number, number, number]>;
  radius: number;
  material?: THREE.Material;
  mats: IndustrialMaterialSet;
  bendRadius?: number;
  flangeStart?: boolean;
  flangeEnd?: boolean;
  tubularSegments?: number;
  xray?: boolean;
}) {
  const ptsKey = points
    .map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)},${p[2].toFixed(4)}`)
    .join('|');

  const stablePoints = useMemo<Array<[number, number, number]>>(
    () =>
      ptsKey
        ? ptsKey.split('|').map((seg) => {
            const parts = seg.split(',');
            return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
          })
        : [],
    [ptsKey],
  );

  const geo = useMemo(
    () => buildFilletedPipeGeo(stablePoints, radius, bendRadius, tubularSegments),
    [stablePoints, radius, bendRadius, tubularSegments],
  );
  useEffect(() => () => geo.dispose(), [geo]);

  const startDir = useMemo<[number, number, number]>(() => {
    if (stablePoints.length < 2) return [0, 1, 0];
    return [
      stablePoints[1][0] - stablePoints[0][0],
      stablePoints[1][1] - stablePoints[0][1],
      stablePoints[1][2] - stablePoints[0][2],
    ];
  }, [stablePoints]);

  const endDir = useMemo<[number, number, number]>(() => {
    const n = stablePoints.length;
    if (n < 2) return [0, 1, 0];
    return [
      stablePoints[n - 1][0] - stablePoints[n - 2][0],
      stablePoints[n - 1][1] - stablePoints[n - 2][1],
      stablePoints[n - 1][2] - stablePoints[n - 2][2],
    ];
  }, [stablePoints]);

  const pipeMat = xray ? mats.xrayPipeGlass : (material ?? mats.stainlessShell);

  return (
    <group>
      <mesh
        geometry={geo}
        material={pipeMat}
        receiveShadow={!xray}
        renderOrder={xray ? 6 : 0}
        raycast={NO_RAYCAST}
      />
      {flangeStart && stablePoints.length >= 2 && (
        <BoltedFlangeRing position={stablePoints[0]} direction={startDir} pipeRadius={radius} mats={mats} />
      )}
      {flangeEnd && stablePoints.length >= 2 && (
        <BoltedFlangeRing
          position={stablePoints[stablePoints.length - 1]}
          direction={endDir}
          pipeRadius={radius}
          mats={mats}
        />
      )}
    </group>
  );
}

interface ValveGeometryBundle {
  castIron: THREE.BufferGeometry;
  flangeSteel: THREE.BufferGeometry;
  gasket: THREE.BufferGeometry;
  bolts: THREE.BufferGeometry;
  brass: THREE.BufferGeometry;
  stem: THREE.BufferGeometry;
  valveRed: THREE.BufferGeometry;
}

const _valveCache = new Map<string, ValveGeometryBundle>();

function getValveGeos(pipeRadius: number): ValveGeometryBundle {
  const key = pipeRadius.toFixed(4);
  const cached = _valveCache.get(key);
  if (cached) return cached;

  const bodyLen = pipeRadius * 4.4;
  const wheelR = Math.max(0.068, pipeRadius * 2.3);
  const stemH = pipeRadius * 3.8;
  const wheelY = pipeRadius * 1.8 + stemH;
  const endQuat = quatFromY([1, 0, 0]);
  const flangeGeos = getFlangeGeos(pipeRadius, 6);

  const castIron = mergeStaticParts([
    {
      geometry: new THREE.CylinderGeometry(pipeRadius * 1.3, pipeRadius * 1.3, bodyLen, 12),
      rotation: [0, 0, Math.PI / 2],
    },
    {
      geometry: new THREE.BoxGeometry(pipeRadius * 2.4, pipeRadius * 2.7, pipeRadius * 2.3),
    },
  ]);

  const bonnetGeo = new THREE.CylinderGeometry(pipeRadius * 1.1, pipeRadius * 1.25, pipeRadius * 1.1, 12);
  const flangeSteel = mergeStaticParts(
    [
      { geometry: bonnetGeo, position: [0, pipeRadius * 1.85, 0] },
      { geometry: flangeGeos.flangeSteel, position: [-bodyLen / 2, 0, 0], quaternion: endQuat },
      { geometry: flangeGeos.flangeSteel, position: [bodyLen / 2, 0, 0], quaternion: endQuat },
    ],
    false,
    false,
  );
  bonnetGeo.dispose();

  const gasket = mergeStaticParts(
    [
      { geometry: flangeGeos.gasket, position: [-bodyLen / 2, 0, 0], quaternion: endQuat },
      { geometry: flangeGeos.gasket, position: [bodyLen / 2, 0, 0], quaternion: endQuat },
    ],
    false,
    false,
  );

  const bolts = mergeStaticParts(
    [
      { geometry: flangeGeos.bolts, position: [-bodyLen / 2, 0, 0], quaternion: endQuat },
      { geometry: flangeGeos.bolts, position: [bodyLen / 2, 0, 0], quaternion: endQuat },
    ],
    false,
    false,
  );

  const brass = mergeStaticParts([
    {
      geometry: new THREE.CylinderGeometry(pipeRadius * 0.55, pipeRadius * 0.55, pipeRadius * 0.45, 6),
      position: [0, pipeRadius * 2.5, 0],
    },
    {
      geometry: new THREE.CylinderGeometry(pipeRadius * 0.42, pipeRadius * 0.42, pipeRadius * 0.4, 10),
      position: [0, wheelY, 0],
    },
  ]);

  const stem = mergeStaticParts([
    {
      geometry: new THREE.CylinderGeometry(pipeRadius * 0.22, pipeRadius * 0.22, stemH, 8),
      position: [0, pipeRadius * 1.8 + stemH * 0.5, 0],
    },
  ]);

  const spokeGeo = new THREE.CylinderGeometry(pipeRadius * 0.14, pipeRadius * 0.14, wheelR * 1.9, 6);
  const valveRed = mergeStaticParts([
    {
      geometry: new THREE.TorusGeometry(wheelR, pipeRadius * 0.22, 8, 16),
      position: [0, wheelY, 0],
      rotation: [Math.PI / 2, 0, 0],
    },
    { geometry: spokeGeo, position: [0, wheelY, 0], rotation: [0, 0, Math.PI / 2] },
    { geometry: spokeGeo, position: [0, wheelY, 0], rotation: [0, Math.PI / 2, Math.PI / 2] },
  ]);

  const bundle = { castIron, flangeSteel, gasket, bolts, brass, stem, valveRed };
  _valveCache.set(key, bundle);
  return bundle;
}

/** Cast flanged industrial gate valve with cached merged hardware & spoked handwheel. */
export function HandwheelValve({
  position,
  flowDir = [1, 0, 0],
  stemDir = [0, 1, 0],
  pipeRadius = 0.032,
  mats,
}: {
  position: [number, number, number];
  flowDir?: [number, number, number];
  stemDir?: [number, number, number];
  pipeRadius?: number;
  mats: IndustrialMaterialSet;
}) {
  const [fx, fy, fz] = flowDir;
  const [sx, sy, sz] = stemDir;
  const basisQuat = useMemo(() => {
    const x = new THREE.Vector3(fx, fy, fz);
    if (x.lengthSq() < 1e-8) x.set(1, 0, 0);
    else x.normalize();

    const yGuess = new THREE.Vector3(sx, sy, sz);
    if (yGuess.lengthSq() < 1e-8) yGuess.set(0, 1, 0);
    else yGuess.normalize();

    const z = new THREE.Vector3().crossVectors(x, yGuess);
    if (z.lengthSq() < 1e-6) {
      const alt = Math.abs(x.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
      z.crossVectors(x, alt);
    }
    z.normalize();
    const y = new THREE.Vector3().crossVectors(z, x).normalize();
    const m = new THREE.Matrix4().makeBasis(x, y, z);
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }, [fx, fy, fz, sx, sy, sz]);

  const geos = useMemo(() => getValveGeos(pipeRadius), [pipeRadius]);

  return (
    <group position={position} quaternion={basisQuat}>
      <mesh geometry={geos.castIron} material={mats.castIron} receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={geos.flangeSteel} material={mats.flangeSteel} raycast={NO_RAYCAST} />
      <mesh geometry={geos.gasket} material={mats.gasketDark} raycast={NO_RAYCAST} />
      <mesh geometry={geos.bolts} material={mats.boltSteel} raycast={NO_RAYCAST} />
      <mesh geometry={geos.brass} material={mats.brass} raycast={NO_RAYCAST} />
      <mesh geometry={geos.stem} material={mats.stainlessMachinedRim} raycast={NO_RAYCAST} />
      <mesh geometry={geos.valveRed} material={mats.valveRed} raycast={NO_RAYCAST} />
    </group>
  );
}

interface SightGlassBundle {
  castIron: THREE.BufferGeometry;
  flangeSteel: THREE.BufferGeometry;
  rods: THREE.BufferGeometry;
  liquidUnit: THREE.BufferGeometry;
  outerTube: THREE.BufferGeometry;
}

const _sightGlassCache = new Map<string, SightGlassBundle>();

function getSightGlassGeos(height: number): SightGlassBundle {
  const key = height.toFixed(3);
  const cached = _sightGlassCache.get(key);
  if (cached) return cached;

  const tubeH = height - 0.06;
  const blockGeo = new THREE.BoxGeometry(0.044, 0.036, 0.056);
  const castIron = mergeStaticParts([
    { geometry: blockGeo, position: [0, -height / 2, 0] },
    { geometry: blockGeo, position: [0, height / 2, 0] },
  ]);

  const stubGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.06, 8);
  const flangeSteel = mergeStaticParts([
    { geometry: stubGeo, position: [-0.042, -height / 2, 0], rotation: [0, 0, Math.PI / 2] },
    { geometry: stubGeo, position: [-0.042, height / 2, 0], rotation: [0, 0, Math.PI / 2] },
  ]);

  const rodGeo = new THREE.CylinderGeometry(0.004, 0.004, height, 6);
  const rods = mergeStaticParts([
    { geometry: rodGeo, position: [0.014, 0, -0.022] },
    { geometry: rodGeo, position: [0.014, 0, 0.022] },
  ]);

  const liquidUnit = new THREE.CylinderGeometry(0.012, 0.012, 1, 10);
  const outerTube = new THREE.CylinderGeometry(0.018, 0.018, tubeH, 12);

  const bundle = { castIron, flangeSteel, rods, liquidUnit, outerTube };
  _sightGlassCache.set(key, bundle);
  return bundle;
}

/** Armored industrial tubular level sight-glass with cached merged body & live liquid column. */
export function SightGlass({
  position,
  height = 0.42,
  level = 0.55,
  liquidColor = '#3282b8',
  ghosted = false,
  mats,
}: {
  position: [number, number, number];
  height?: number;
  level?: number;
  liquidColor?: string;
  ghosted?: boolean;
  mats: IndustrialMaterialSet;
}) {
  const clamped = Math.max(0.08, Math.min(0.94, level));
  const tubeH = height - 0.06;
  const liqH = tubeH * clamped;

  const geos = useMemo(() => getSightGlassGeos(height), [height]);
  const liqMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#3282b8', roughness: 0.18, metalness: 0.05 }),
    [],
  );
  useEffect(() => () => liqMat.dispose(), [liqMat]);
  useEffect(() => {
    liqMat.color.set(liquidColor);
  }, [liqMat, liquidColor]);

  return (
    <group position={position}>
      <mesh geometry={geos.castIron} material={mats.castIron} raycast={NO_RAYCAST} />
      <mesh geometry={geos.flangeSteel} material={mats.flangeSteel} raycast={NO_RAYCAST} />
      <mesh geometry={geos.rods} material={mats.stainlessMachinedRim} raycast={NO_RAYCAST} />
      <mesh
        position={[0, -tubeH / 2 + liqH / 2, 0]}
        scale={[1, liqH, 1]}
        geometry={geos.liquidUnit}
        material={ghosted ? mats.ghostAccent : liqMat}
        raycast={NO_RAYCAST}
      />
      <mesh geometry={geos.outerTube} material={mats.sightGlass} renderOrder={4} raycast={NO_RAYCAST} />
    </group>
  );
}

interface PressureGaugeBundle {
  brass: THREE.BufferGeometry;
  bezel: THREE.BufferGeometry;
  dial: THREE.BufferGeometry;
}

const _gaugeCache = new Map<string, PressureGaugeBundle>();

function getGaugeGeos(radius: number): PressureGaugeBundle {
  const key = radius.toFixed(4);
  const cached = _gaugeCache.get(key);
  if (cached) return cached;

  const brass = mergeStaticParts([
    {
      geometry: new THREE.CylinderGeometry(0.009, 0.009, 0.07, 8),
      position: [0, -radius - 0.03, 0],
    },
    {
      geometry: new THREE.CylinderGeometry(0.016, 0.016, 0.018, 6),
      position: [0, -radius - 0.015, 0],
    },
  ]);

  const bezel = mergeStaticParts([
    {
      geometry: new THREE.CylinderGeometry(radius, radius, 0.036, 16),
      rotation: [Math.PI / 2, 0, 0],
    },
  ]);

  const dial = new THREE.CircleGeometry(radius * 0.9, 16);

  const bundle = { brass, bezel, dial };
  _gaugeCache.set(key, bundle);
  return bundle;
}

const GAUGE_START_A = Math.PI * 0.75;
const GAUGE_SPAN_A = Math.PI * 1.5;
const _needleCache = new Map<string, THREE.BufferGeometry>();

function getNeedleGeo(radius: number): THREE.BufferGeometry {
  const key = radius.toFixed(4);
  const hit = _needleCache.get(key);
  if (hit) return hit;
  // Pointer along +X from just behind the pivot to the tick ring.
  const len = radius * 0.9 * 0.74;
  const g = new THREE.BoxGeometry(len, radius * 0.05, 0.002);
  g.translate(len / 2 - radius * 0.12, 0, 0);
  _needleCache.set(key, g);
  return g;
}

let _needleMat: THREE.MeshBasicMaterial | null = null;
function needleMaterial(): THREE.MeshBasicMaterial {
  if (!_needleMat) _needleMat = new THREE.MeshBasicMaterial({ color: '#dc2626', toneMapped: false });
  return _needleMat;
}

/**
 * Bourdon pressure/temperature dial gauge with cached housing & brass stem. The dial face is drawn
 * once; the pointer is its own mesh and swings to each new reading with the damping of a
 * liquid-filled gauge (about half a second), so a changing value costs no canvas redraws.
 */
export function PressureGauge({
  position,
  rotation = [0, 0, 0],
  label,
  unit,
  fraction = 0.55,
  radius = 0.065,
  ghosted = false,
  mats,
}: {
  position: [number, number, number];
  rotation?: [number, number, number];
  label: string;
  /** Kept for callers; the dial reads the value with its pointer. */
  valueText?: string;
  unit: string;
  fraction?: number;
  radius?: number;
  ghosted?: boolean;
  mats: IndustrialMaterialSet;
}) {
  const geos = useMemo(() => getGaugeGeos(radius), [radius]);
  const dialTex = useMemo(() => createGaugeDialTexture(label, '', unit, 0, false), [label, unit]);
  const needleGeo = useMemo(() => getNeedleGeo(radius), [radius]);
  const needleRef = useRef<THREE.Mesh>(null);
  const live = useRef(Math.max(0.03, Math.min(0.97, fraction)));
  const target = Math.max(0.03, Math.min(0.97, fraction));
  useFrame((_, rawDt) => {
    const m = needleRef.current;
    if (!m) return;
    const next = approach(live.current, target, 0.5, Math.min(rawDt, 0.05));
    if (next === live.current && m.userData.placed) return;
    live.current = next;
    // Canvas angles run clockwise with y down; on the dial they run the other way.
    m.rotation.z = -(GAUGE_START_A + next * GAUGE_SPAN_A);
    m.userData.placed = true;
  });

  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={geos.brass} material={mats.brass} raycast={NO_RAYCAST} />
      <mesh geometry={geos.bezel} material={mats.chromeBezel} raycast={NO_RAYCAST} />
      {ghosted ? (
        <mesh position={[0, 0, 0.019]} geometry={geos.dial} material={mats.ghostAccent} raycast={NO_RAYCAST} />
      ) : (
        <>
          <mesh position={[0, 0, 0.019]} geometry={geos.dial} raycast={NO_RAYCAST}>
            <meshStandardMaterial map={dialTex} roughness={0.22} metalness={0.04} />
          </mesh>
          <mesh
            ref={needleRef}
            position={[0, 0, 0.0205]}
            geometry={needleGeo}
            material={needleMaterial()}
            userData={{ noBatch: true }}
            raycast={NO_RAYCAST}
          />
        </>
      )}
    </group>
  );
}
