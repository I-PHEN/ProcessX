'use client';

/**
 * React wrappers for the plant piping kit (src/lib/three/pipingKit.ts): pipe lines, the pipe rack
 * and pneumatic control valves. Lines and racks are static merged meshes; a control valve's stem
 * and travel pointer are the only moving parts, and they follow the live opening through the same
 * first-order lag a real actuator shows.
 */

import { useFrame } from '@react-three/fiber';
import { memo, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { mergeStaticParts } from '@/lib/three/geometryMerge';
import { approach } from '@/lib/three/motion';
import type { IndustrialMaterialSet } from '@/lib/three/pbr';
import { getFlangeGeos } from '@/lib/three/pipeBuilder';
import {
  buildPipeLine,
  buildPipeRack,
  controlValveLength,
  getPipingMaterials,
  pipePartMaterial,
  pipePointAt,
  type PipeLineSpec,
  type PipePartKey,
  type PipeRackSpec,
} from '@/lib/three/pipingKit';
import { useSafeDispose } from '@/lib/three/useDispose';

const NO_RAYCAST = () => null;

export interface InlineItem {
  /** Distance along the line of the item's centre. */
  at: number;
  /** Face-to-face length; the line leaves a flanged gap this long. */
  length: number;
  render: (position: [number, number, number], flowDir: [number, number, number]) => ReactNode;
}

export const PipeLine = memo(function PipeLine({
  spec,
  mats,
  dark = false,
  inline = [],
  xray = false,
  ghost,
}: {
  spec: PipeLineSpec;
  mats: IndustrialMaterialSet;
  dark?: boolean;
  inline?: InlineItem[];
  xray?: boolean;
  /** Draw every part in this material (x-ray ghosting in the unit labs). */
  ghost?: THREE.Material;
}) {
  const gapsKey = inline.map((i) => `${i.at.toFixed(3)}:${i.length.toFixed(3)}`).join(',');
  const specKey = JSON.stringify(spec) + gapsKey;
  const built = useMemo(
    () => buildPipeLine({ ...spec, gaps: [...(spec.gaps ?? []), ...inline.map((i) => ({ at: i.at, length: i.length }))] }),
    // specKey captures every field of spec and the inline gaps.
    [specKey],
  );
  useSafeDispose(built, (b) => Object.values(b.parts).forEach((g) => g?.dispose()));
  const kit = getPipingMaterials(dark);
  const finish = spec.finish ?? 'painted';

  // Positions only: the render callbacks are called fresh every render so live props reach them.
  const placed = useMemo(
    () =>
      built.path.length > 0
        ? gapsKey.split(',').filter(Boolean).map((entry) => {
            const { pos, dir } = pipePointAt(built.path, Number(entry.split(':')[0]));
            return { pos: [pos.x, pos.y, pos.z] as [number, number, number], dir: [dir.x, dir.y, dir.z] as [number, number, number] };
          })
        : [],
    [built, gapsKey],
  );

  return (
    <group>
      {(Object.keys(built.parts) as PipePartKey[]).map((key) => {
        const geometry = built.parts[key]!;
        let material = pipePartMaterial(key, finish, spec.service, mats, kit);
        if (xray && (key === 'pipe' || key === 'clad' || key === 'cladLap' || key === 'band' || key === 'legend')) {
          if (key !== 'pipe' && key !== 'clad') return null;
          material = mats.xrayPipeGlass;
        } else if (ghost) {
          if (key === 'legend' || key === 'band' || key === 'cladLap' || key === 'weld') return null;
          material = ghost;
        }
        return (
          <mesh
            key={key}
            geometry={geometry}
            material={material}
            receiveShadow={!xray && (key === 'pipe' || key === 'clad')}
            renderOrder={xray && (key === 'pipe' || key === 'clad') ? 6 : 0}
            raycast={NO_RAYCAST}
          />
        );
      })}
      {inline.map((item, i) => (placed[i] ? <group key={i}>{item.render(placed[i].pos, placed[i].dir)}</group> : null))}
    </group>
  );
});

export const PipeRack = memo(function PipeRack({ spec, mats, dark = false }: { spec: PipeRackSpec; mats: IndustrialMaterialSet; dark?: boolean }) {
  const key = JSON.stringify(spec);
  const geo = useMemo(() => buildPipeRack(JSON.parse(key) as PipeRackSpec), [key]);
  useSafeDispose(geo, (g) => {
    g.structure.dispose();
    g.concrete.dispose();
    g.bolts.dispose();
  });
  const kit = getPipingMaterials(dark);
  return (
    <group>
      <mesh geometry={geo.structure} material={kit.structure} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={geo.concrete} material={kit.concrete} receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={geo.bolts} material={mats.boltSteel} raycast={NO_RAYCAST} />
    </group>
  );
});

// ---------------------------------------------------------------------------------------------
// Pneumatic globe control valve
// ---------------------------------------------------------------------------------------------

export { controlValveLength, gateValveLength } from '@/lib/three/pipingKit';

interface ControlValveGeos {
  body: THREE.BufferGeometry;
  steel: THREE.BufferGeometry;
  gasket: THREE.BufferGeometry;
  bolts: THREE.BufferGeometry;
  actuator: THREE.BufferGeometry;
  positioner: THREE.BufferGeometry;
  stem: THREE.BufferGeometry;
  travel: number;
}

const _cvCache = new Map<string, ControlValveGeos>();

function getControlValveGeos(r: number): ControlValveGeos {
  const key = r.toFixed(4);
  const hit = _cvCache.get(key);
  if (hit) return hit;
  const half = controlValveLength(r) / 2;
  const flange = getFlangeGeos(r, r > 0.04 ? 8 : 4);
  const flangeT = Math.max(0.018, r * 0.55);
  const toX = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0));
  const toNegX = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0));

  // Cast globe body: bulb, end necks, bonnet.
  const bulbR = r * 1.75;
  const bonnetH = r * 1.5;
  const bonnetTop = bulbR * 0.8 + bonnetH;
  const body = mergeStaticParts([
    { geometry: new THREE.SphereGeometry(bulbR, 18, 12), scale: [1.25, 1, 1] },
    {
      geometry: new THREE.CylinderGeometry(r * 1.12, r * 1.12, (half - flangeT * 0.5) * 2, 14),
      rotation: [0, 0, Math.PI / 2],
    },
    { geometry: new THREE.CylinderGeometry(r * 0.95, r * 1.15, bonnetH, 14), position: [0, bulbR * 0.8 + bonnetH / 2, 0] },
  ]);

  // Flanges, bonnet flange, yoke posts and yoke plates in machined steel.
  const yokeH = r * 3.6;
  const yokeBase = bonnetTop;
  const yokeTop = yokeBase + yokeH;
  const post = new THREE.CylinderGeometry(r * 0.2, r * 0.2, yokeH, 8);
  const steel = mergeStaticParts(
    [
      { geometry: flange.flangeSteel, position: [half - flangeT * 0.5, 0, 0], quaternion: toX },
      { geometry: flange.flangeSteel, position: [-half + flangeT * 0.5, 0, 0], quaternion: toNegX },
      { geometry: new THREE.CylinderGeometry(r * 1.45, r * 1.45, r * 0.3, 16), position: [0, bulbR * 0.8 + r * 0.15, 0] },
      { geometry: post, position: [0, yokeBase + yokeH / 2, r * 0.95] },
      { geometry: post, position: [0, yokeBase + yokeH / 2, -r * 0.95] },
      { geometry: new THREE.BoxGeometry(r * 0.7, r * 0.28, r * 2.4), position: [0, yokeBase + r * 0.14, 0] },
      { geometry: new THREE.BoxGeometry(r * 0.7, r * 0.28, r * 2.4), position: [0, yokeTop - r * 0.14, 0] },
      // Travel scale plate on one yoke post.
      { geometry: new THREE.BoxGeometry(r * 0.06, r * 1.2, r * 0.45), position: [r * 0.36, yokeBase + yokeH * 0.42, r * 0.95] },
    ],
    false,
    false,
  );
  post.dispose();
  const gasket = mergeStaticParts(
    [
      { geometry: flange.gasket, position: [half - flangeT * 0.5, 0, 0], quaternion: toX },
      { geometry: flange.gasket, position: [-half + flangeT * 0.5, 0, 0], quaternion: toNegX },
    ],
    false,
    false,
  );
  const studs = new THREE.CylinderGeometry(r * 0.08, r * 0.08, r * 0.5, 6);
  const caseR = r * 3.1;
  const caseY = yokeTop + r * 0.55;
  const bolts = mergeStaticParts(
    [
      { geometry: flange.bolts, position: [half - flangeT * 0.5, 0, 0], quaternion: toX },
      { geometry: flange.bolts, position: [-half + flangeT * 0.5, 0, 0], quaternion: toNegX },
      ...Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return {
          geometry: studs,
          position: [Math.cos(a) * caseR * 1.03, caseY, Math.sin(a) * caseR * 1.03] as [number, number, number],
        };
      }),
    ],
    false,
    false,
  );
  studs.dispose();

  // Spring-and-diaphragm actuator: lower and upper casings, flange ring, air connection.
  const actuator = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(caseR * 0.98, caseR * 0.62, r * 0.55, 24), position: [0, caseY - r * 0.27, 0] },
    { geometry: new THREE.CylinderGeometry(caseR * 1.07, caseR * 1.07, r * 0.14, 24), position: [0, caseY, 0] },
    { geometry: new THREE.CylinderGeometry(caseR * 0.55, caseR * 0.98, r * 0.75, 24), position: [0, caseY + r * 0.44, 0] },
    { geometry: new THREE.CylinderGeometry(caseR * 0.22, caseR * 0.22, r * 0.3, 12), position: [0, caseY + r * 0.95, 0] },
  ]);

  // Valve positioner on the yoke with its two gauges and the instrument-air tube to the casing.
  const tube = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(r * 1.9, yokeBase + yokeH * 0.62, r * 0.4),
      new THREE.Vector3(r * 2.4, yokeBase + yokeH * 0.95, r * 0.4),
      new THREE.Vector3(r * 1.8, caseY + r * 0.9, 0),
      new THREE.Vector3(r * 0.4, caseY + r * 1.05, 0),
    ]),
    16,
    r * 0.06,
    5,
    false,
  );
  const positioner = mergeStaticParts([
    { geometry: new THREE.BoxGeometry(r * 1.5, r * 1.9, r * 1.2), position: [r * 1.4, yokeBase + yokeH * 0.5, 0] },
    { geometry: tube },
  ]);
  // Gauge bezels go with the stem steel (chrome look comes from the stem material).
  const stem = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(r * 0.14, r * 0.14, yokeH + r * 0.6, 8), position: [0, yokeBase + yokeH / 2, 0] },
    // Stem connector and travel pointer.
    { geometry: new THREE.BoxGeometry(r * 0.5, r * 0.35, r * 0.5), position: [0, yokeBase + yokeH * 0.42, 0] },
    { geometry: new THREE.BoxGeometry(r * 0.4, r * 0.06, r * 0.08), position: [r * 0.3, yokeBase + yokeH * 0.42, r * 0.95] },
  ]);

  const out = { body, steel, gasket, bolts, actuator, positioner, stem, travel: r * 0.7 };
  _cvCache.set(key, out);
  return out;
}

/**
 * Air-to-open globe control valve with a spring-and-diaphragm actuator, positioner and travel
 * pointer. `openingPct` is the live controller output; the stem follows it with the actuator's
 * stroking lag (`strokeTau`, seconds), so a step reads as a valve moving, not a jump.
 */
export const ControlValve = memo(function ControlValve({
  position,
  flowDir = [1, 0, 0],
  upDir = [0, 1, 0],
  pipeRadius,
  openingPct,
  readOpening,
  strokeTau = 0.9,
  mats,
  dark = false,
  ghost,
}: {
  position: [number, number, number];
  flowDir?: [number, number, number];
  upDir?: [number, number, number];
  pipeRadius: number;
  openingPct: number;
  /**
   * Live opening read every frame (for a valve driven by a running simulation, which already
   * carries the actuator lag); when given it wins over `openingPct` and costs no re-render.
   */
  readOpening?: () => number;
  strokeTau?: number;
  mats: IndustrialMaterialSet;
  dark?: boolean;
  /** Draw every part in this material (x-ray ghosting in the unit labs). */
  ghost?: THREE.Material;
}) {
  const geos = useMemo(() => getControlValveGeos(pipeRadius), [pipeRadius]);
  const kit = getPipingMaterials(dark);
  const [fx, fy, fz] = flowDir;
  const [ux, uy, uz] = upDir;
  const quat = useMemo(() => {
    const x = new THREE.Vector3(fx, fy, fz).normalize();
    const yGuess = new THREE.Vector3(ux, uy, uz).normalize();
    const z = new THREE.Vector3().crossVectors(x, yGuess).normalize();
    const y = new THREE.Vector3().crossVectors(z, x).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  }, [fx, fy, fz, ux, uy, uz]);

  const stemRef = useRef<THREE.Mesh>(null);
  const live = useRef(Math.max(0, Math.min(100, openingPct)));
  const target = Math.max(0, Math.min(100, openingPct));
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const goal = readOpening ? Math.max(0, Math.min(100, readOpening())) : target;
    const next = approach(live.current, goal, readOpening ? 0.15 : strokeTau, dt);
    if (next === live.current && stemRef.current?.userData.placed) return;
    live.current = next;
    const m = stemRef.current;
    if (m) {
      // Air to open: the stem lifts the plug off its seat as the opening grows.
      m.position.y = (next / 100) * geos.travel;
      m.userData.placed = true;
    }
  });

  const m = (mat: THREE.Material) => ghost ?? mat;
  return (
    <group position={position} quaternion={quat}>
      <mesh geometry={geos.body} material={m(mats.castIron)} castShadow raycast={NO_RAYCAST} />
      <mesh geometry={geos.steel} material={m(mats.flangeSteel)} raycast={NO_RAYCAST} />
      <mesh geometry={geos.gasket} material={m(mats.gasketDark)} raycast={NO_RAYCAST} />
      <mesh geometry={geos.bolts} material={m(mats.boltSteel)} raycast={NO_RAYCAST} />
      <mesh geometry={geos.actuator} material={m(kit.actuator)} castShadow raycast={NO_RAYCAST} />
      <mesh geometry={geos.positioner} material={m(mats.flangeSteel)} raycast={NO_RAYCAST} />
      <mesh
        ref={stemRef}
        geometry={geos.stem}
        material={m(mats.stainlessMachinedRim)}
        userData={{ noBatch: true }}
        raycast={NO_RAYCAST}
      />
    </group>
  );
});
