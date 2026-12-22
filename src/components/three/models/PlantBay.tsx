'use client';

/**
 * PlantBay — Smart-LOD 3D Connected Propylene Glycol Plant (1:1 metric).
 *
 * Mounts R-100, E-100, and T-101 persistently on one shared high-bay containment pad
 * joined by structural H-frame pipe racks, flanged S-2 / S-3 inter-unit transfer piping,
 * animated directional stream chevrons, and floor bay status strips.
 *
 * Smart-LOD invariant:
 * - Never unmounts or swaps geometry trees across focus changes (zero WebGL shader churn).
 * - Only `plantState.focusedUnit` runs full cutaway / glass / overlays / high-detail shaders;
 *   neighboring units stay in `assembled` + `lowPower={true}` silhouette mode and clicking
 *   any neighbor smoothly focuses it.
 */

import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useFrame } from '@react-three/fiber';
import { OPEN_LAB_EVENT } from '@/lib/arena/events';
import { V102_PLANT_ORIGIN } from '@/lib/flash/layout';
import { PLANT_UNIT_PLACEMENT } from '@/lib/plant/stageAnchors';
import { approach } from '@/lib/three/motion';
import { createIndustrialMaterialSet } from '@/lib/three/pbr';
import { HandwheelValve, PressureGauge } from '@/lib/three/pipeBuilder';
import { getPipingMaterials } from '@/lib/three/pipingKit';
import {
  CWR_HEADER,
  CWR_Z,
  CWS_HEADER,
  CWS_Z,
  E100_CWS,
  E100_LIFT,
  P100_ORIGIN,
  P100_PLANT_SCALE,
  P100_YAW,
  p100ToPlant,
  R100_PLANT_ROUTES,
  RACK,
  S1_SPEC,
  S2_POINTS,
  S2_SPEC,
  S3_BASE,
  S3_BLOCK_A,
  S3_BLOCK_B,
  S3_CV,
  S3_POINTS,
  S3_RISER_POINTS,
  S3_RISER_SPEC,
  S3_TI300_AT,
  S7_SPEC,
  e100CwrSpec,
} from '@/lib/plant/piping';
import { BUND_WALL_H, BUND_WALL_T, TANK_FARM_BUND } from '@/lib/plant/tankLayout';
import {
  DEFAULT_OVERLAYS_3D,
  type ColorMode3D,
  type PlantBay3dState,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import type { StageProbeHit } from '@/lib/three/probe';
import { useSafeDispose } from '@/lib/three/useDispose';
import { CentrifugalPumpModel } from './CentrifugalPump';
import { CstrReactorModel } from './CstrReactor';
import { FlashDrumModel } from './FlashDrum';
import { ControlValve, PipeLine, PipeRack, controlValveLength, gateValveLength } from './Piping';
import { DistillationColumnModel } from './DistillationColumn';
import { TankFarm } from './TankFarm';
import { ShellAndTubeModel } from './ShellAndTube';

const NO_RAYCAST = () => null;
const CHEVRON_COUNT = 20;

function buildFilletedCurvePath(
  points: ReadonlyArray<[number, number, number]>,
  bendRadius = 0.09,
): THREE.CurvePath<THREE.Vector3> {
  const vecs = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const path = new THREE.CurvePath<THREE.Vector3>();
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
  return path;
}

const PUMP_ALARMS = new Set(['DEADHEAD', 'NO_FLOW', 'CAVITATION', 'GAS_LOCK', 'REVERSE_ROTATION', 'MOTOR_OVERLOAD']);

function pumpStatus(warnings: string[] | undefined): 'in_spec' | 'warning' | 'alarm' {
  const real = (warnings ?? []).filter((w) => w !== 'VALVE_WASTE');
  if (real.length === 0) return 'in_spec';
  return real.some((w) => PUMP_ALARMS.has(w)) ? 'alarm' : 'warning';
}

function statusToHex(status: 'in_spec' | 'warning' | 'alarm'): string {
  if (status === 'alarm') return '#ef4444';
  if (status === 'warning') return '#f59e0b';
  return '#10b981';
}

function tempToStreamHex(tempC: number, vaporFrac = 0): string {
  if (vaporFrac > 0.005) return '#fbbf24';
  const t = Math.max(0, Math.min(1, (tempC - 25) / 85));
  if (t < 0.45) return '#38bdf8';
  if (t < 0.75) return '#f59e0b';
  return '#ef4444';
}

export interface PlantBayModelProps {
  plantState?: PlantBay3dState;
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  overlays?: StageOverlays3D;
  lowPower?: boolean;
  preview?: boolean;
  dark?: boolean;
  selectedPartId?: string | null;
  highlightedPartId?: string | null;
  onPartSelect?: (partId: string | null, hit?: StageProbeHit) => void;
  onPartHover?: (part: { id: string; label: string } | null) => void;
  onFocusUnit?: (unit: 'overview' | 'r100' | 'e100' | 't101') => void;
}

function BayStatusPad({
  x,
  z = 0,
  width,
  depth,
  status,
  focused,
  onClick,
  onHover,
  label,
}: {
  x: number;
  z?: number;
  width: number;
  depth: number;
  status: 'in_spec' | 'warning' | 'alarm';
  focused: boolean;
  onClick?: () => void;
  onHover?: (hovering: boolean) => void;
  label: string;
}) {
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#10b981',
        emissive: '#10b981',
        emissiveIntensity: 0.45,
        roughness: 0.35,
        metalness: 0.1,
        transparent: true,
        opacity: 0.72,
      }),
    [],
  );
  useSafeDispose(mat, (m) => m.dispose());

  useEffect(() => {
    const hex = statusToHex(status);
    mat.color.set(hex);
    mat.emissive.set(hex);
    mat.emissiveIntensity = focused ? 0.95 : status === 'alarm' ? 0.75 : 0.42;
    mat.opacity = focused ? 0.92 : 0.56;
  }, [mat, status, focused]);

  const stripW = 0.055;
  // The four sides in one geometry: one draw call per pad instead of four (they are see-through,
  // so the static batcher leaves them alone).
  const geo = useMemo(() => {
    const sides = [
      new THREE.BoxGeometry(width, 0.006, stripW).translate(0, 0, depth / 2),
      new THREE.BoxGeometry(width, 0.006, stripW).translate(0, 0, -depth / 2),
      new THREE.BoxGeometry(stripW, 0.006, depth + stripW).translate(-width / 2, 0, 0),
      new THREE.BoxGeometry(stripW, 0.006, depth + stripW).translate(width / 2, 0, 0),
    ];
    const merged = mergeGeometries(sides, false);
    sides.forEach((g) => g.dispose());
    return merged;
  }, [width, depth]);
  useSafeDispose(geo, (g) => g.dispose());
  return (
    <group
      position={[x, 0.005, z]}
      onClick={(e) => {
        if (!onClick) return;
        e.stopPropagation();
        onClick();
      }}
      onPointerOver={(e) => {
        if (!onHover) return;
        e.stopPropagation();
        onHover(true);
      }}
      onPointerOut={() => onHover?.(false)}
    >
      {/* Front, back, left, right emissive status perimeter strips */}
      <mesh geometry={geo} material={mat} name={`bay_${label}`} />
    </group>
  );
}

/** P-100's status outline, centred on its skid (the pumps and headers, not the tank). */
const P100_PAD_CENTER = p100ToPlant([-0.55, 0, -0.7]);

/** The four walls of the tank farm bund, as boxes. */
const BUND_WALLS: Array<{ pos: [number, number, number]; size: [number, number, number] }> = (() => {
  const { x0, x1, z0, z1 } = TANK_FARM_BUND;
  const y = BUND_WALL_H / 2;
  const w = x1 - x0 + BUND_WALL_T;
  const d = z1 - z0 - BUND_WALL_T;
  return [
    { pos: [(x0 + x1) / 2, y, z0], size: [w, BUND_WALL_H, BUND_WALL_T] },
    { pos: [(x0 + x1) / 2, y, z1], size: [w, BUND_WALL_H, BUND_WALL_T] },
    { pos: [x0, y, (z0 + z1) / 2], size: [BUND_WALL_T, BUND_WALL_H, d] },
    { pos: [x1, y, (z0 + z1) / 2], size: [BUND_WALL_T, BUND_WALL_H, d] },
  ];
})();

export const PlantBayModel = memo(function PlantBayModel({
  plantState,
  shellMode = 'cutaway',
  colorMode = 'temperature',
  overlays = DEFAULT_OVERLAYS_3D,
  lowPower = false,
  preview = false,
  dark = false,
  selectedPartId = null,
  highlightedPartId = null,
  onPartSelect,
  onPartHover,
  onFocusUnit,
}: PlantBayModelProps) {
  const mats = useMemo(() => createIndustrialMaterialSet(dark), [dark]);
  useSafeDispose(mats, (m) => m.dispose());

  const s2PipeMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#d97706',
        roughness: 0.34,
        metalness: 0.48,
      }),
    [],
  );
  const s3PipeMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#10b981',
        roughness: 0.34,
        metalness: 0.45,
      }),
    [],
  );
  const s1PipeMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#2f6fb3', roughness: 0.38, metalness: 0.45 }),
    [],
  );
  useSafeDispose(s1PipeMat, (m) => m.dispose());
  useSafeDispose(s2PipeMat, (m) => m.dispose());
  useSafeDispose(s3PipeMat, (m) => m.dispose());

  const chevronGeo = useMemo(() => new THREE.ConeGeometry(0.036, 0.095, 10), []);
  const s2ChevronMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        emissive: '#f59e0b',
        emissiveIntensity: 0.9,
        roughness: 0.25,
      }),
    [],
  );
  const s3ChevronMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#38bdf8',
        emissiveIntensity: 0.9,
        roughness: 0.25,
      }),
    [],
  );
  useSafeDispose(chevronGeo, (g) => g.dispose());
  useSafeDispose(s2ChevronMat, (m) => m.dispose());
  useSafeDispose(s3ChevronMat, (m) => m.dispose());

  const s2Path = useMemo(() => buildFilletedCurvePath(S2_POINTS, 0.09), []);
  const s3Path = useMemo(() => buildFilletedCurvePath([...S3_POINTS, ...S3_RISER_POINTS.slice(1)], 0.09), []);

  const s2ChevronsRef = useRef<THREE.InstancedMesh>(null);
  const s3ChevronsRef = useRef<THREE.InstancedMesh>(null);
  const clockRef = useRef(0);

  // Pre-allocated scratch math objects (zero allocations in useFrame)
  const scratch = useMemo(
    () => ({
      pos: new THREE.Vector3(),
      tan: new THREE.Vector3(),
      up: new THREE.Vector3(0, 1, 0),
      quat: new THREE.Quaternion(),
      dummy: new THREE.Object3D(),
    }),
    [],
  );

  const kit = getPipingMaterials(dark);
  const tubePasses = plantState?.hxState?.tubePasses ?? 2;
  const e100Cwr = useMemo(() => e100CwrSpec(tubePasses), [tubePasses]);
  // FV-300 is a flow controller on S-3: with a near-constant drop across it, its opening follows the flow.
  const fv300Opening = Math.max(5, Math.min(100, 18 + 42 * ((plantState?.s3MassFlowKgS ?? 3.75) / 3.75)));

  const focused = plantState?.focusedUnit ?? 'overview';
  const s2TempC = plantState?.s2TempC ?? 74.6;
  const s3TempC = plantState?.s3TempC ?? 52.0;
  const s3VaporFrac = plantState?.s3VaporFrac ?? 0;

  useEffect(() => {
    s2PipeMat.color.set(tempToStreamHex(s2TempC, 0));
    s2ChevronMat.color.set(tempToStreamHex(s2TempC, 0));
    s2ChevronMat.emissive.set(tempToStreamHex(s2TempC, 0));

    const s3Hex = tempToStreamHex(s3TempC, s3VaporFrac);
    s3PipeMat.color.set(s3VaporFrac > 0.005 ? '#f59e0b' : '#10b981');
    s3ChevronMat.color.set(s3Hex);
    s3ChevronMat.emissive.set(s3Hex);
  }, [s2TempC, s3TempC, s3VaporFrac, s2PipeMat, s3PipeMat, s2ChevronMat, s3ChevronMat]);

  const chevronMotionRef = useRef({ s2: 0.15, s3: 0.15, s2Phase: 0, s3Phase: 0 });
  const s2Speed = 0.08 + Math.min(0.22, (plantState?.s2MassFlowKgS ?? 3.75) * 0.025);
  const s3Speed = 0.08 + Math.min(0.24, (plantState?.s3MassFlowKgS ?? 3.75) * 0.025 + s3VaporFrac * 0.45);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    clockRef.current += dt;
    const t = clockRef.current;
    // Chevrons ride integrated phases at eased speeds, so a flow change never jumps them
    const mo = chevronMotionRef.current;
    mo.s2 = approach(mo.s2, s2Speed, 0.6, dt);
    mo.s3 = approach(mo.s3, s3Speed, 0.6, dt);
    mo.s2Phase = (mo.s2Phase + mo.s2 * dt) % 1;
    mo.s3Phase = (mo.s3Phase + mo.s3 * dt) % 1;

    if (s3VaporFrac > 0.005) {
      s3ChevronMat.emissiveIntensity = 1.15 + 0.55 * Math.sin(t * 7.5);
    } else {
      s3ChevronMat.emissiveIntensity = 0.85;
    }

    const updateMesh = (
      mesh: THREE.InstancedMesh | null,
      curve: THREE.CurvePath<THREE.Vector3>,
      phase: number,
      pulseScale: number,
    ) => {
      if (!mesh) return;
      for (let i = 0; i < CHEVRON_COUNT; i++) {
        const u = (i / CHEVRON_COUNT + phase) % 1;
        curve.getPointAt(u, scratch.pos);
        curve.getTangentAt(u, scratch.tan);
        if (scratch.tan.lengthSq() < 1e-8) scratch.tan.set(1, 0, 0);
        scratch.tan.normalize();
        scratch.quat.setFromUnitVectors(scratch.up, scratch.tan);
        scratch.dummy.position.copy(scratch.pos);
        scratch.dummy.quaternion.copy(scratch.quat);
        const s = pulseScale;
        scratch.dummy.scale.set(s, s, s);
        scratch.dummy.updateMatrix();
        mesh.setMatrixAt(i, scratch.dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    // Flow markers are a teaching overlay: real pipe shows nothing of its flow. They appear with
    // the Flow overlay (or a flashing S-3), and cost nothing while hidden.
    const showS2 = Boolean(overlays.flowPath);
    const showS3 = showS2 || s3VaporFrac > 0.005;
    if (s2ChevronsRef.current) s2ChevronsRef.current.visible = showS2;
    if (s3ChevronsRef.current) s3ChevronsRef.current.visible = showS3;
    if (showS2) updateMesh(s2ChevronsRef.current, s2Path, mo.s2Phase, 1.15);
    if (showS3) updateMesh(s3ChevronsRef.current, s3Path, mo.s3Phase, s3VaporFrac > 0.005 ? 1.25 : 1.15);
  });

  const handleNeighborSelect =
    (unit: 'r100' | 'e100' | 't101') => (partId: string | null) => {
      if (partId === null) {
        onPartSelect?.(null);
        return;
      }
      onFocusUnit?.(unit);
    };

  const handleNeighborHover =
    (unit: 'r100' | 'e100' | 't101', tag: string) =>
    (part: { id: string; label: string } | null) => {
      onPartHover?.(part ? { id: unit, label: `FOCUS ${tag} · Click to inspect` } : null);
    };

  const onTankHover = useCallback(
    (label: string | null) => onPartHover?.(label ? { id: 'tank_farm', label } : null),
    [onPartHover],
  );

  const r100Focused = focused === 'r100';
  const e100Focused = focused === 'e100';
  const t101Focused = focused === 't101';
  // On the home page tour every unit stays open, so a focus change only moves the camera.
  const revealAll = Boolean(plantState?.revealAll);
  const r100Open = r100Focused || revealAll;
  const e100Open = e100Focused || revealAll;
  const t101Open = t101Focused || revealAll;

  return (
    <group name="plant_bay_root">
      {/* 1. Persistently Mounted Big-3 Unit Rigs (Smart-LOD via Props Only) */}
      <group position={PLANT_UNIT_PLACEMENT.r100.position}>
        <CstrReactorModel
          shellMode={r100Open ? shellMode : 'assembled'}
          colorMode={r100Open ? colorMode : 'realistic'}
          cstrState={plantState?.cstrState}
          overlays={r100Open ? overlays : DEFAULT_OVERLAYS_3D}
          preview={preview}
          lowPower={r100Focused ? lowPower : true}
          dark={dark}
          selectedPartId={r100Focused ? selectedPartId : null}
          highlightedPartId={r100Focused ? highlightedPartId : null}
          onPartSelect={r100Focused ? onPartSelect : handleNeighborSelect('r100')}
          onPartHover={r100Focused ? onPartHover : handleNeighborHover('r100', 'R-100 Jacketed CSTR')}
          utilityRoutes={R100_PLANT_ROUTES}
        />
      </group>

      <group position={PLANT_UNIT_PLACEMENT.e100.position} rotation={[0, PLANT_UNIT_PLACEMENT.e100.yaw, 0]}>
        <ShellAndTubeModel
          shellMode={e100Open ? shellMode : 'assembled'}
          colorMode={e100Open ? colorMode : 'realistic'}
          hxState={plantState?.hxState}
          overlays={e100Open ? overlays : DEFAULT_OVERLAYS_3D}
          preview={preview}
          lowPower={e100Focused ? lowPower : true}
          dark={dark}
          selectedPartId={e100Focused ? selectedPartId : null}
          highlightedPartId={e100Focused ? highlightedPartId : null}
          onPartSelect={e100Focused ? onPartSelect : handleNeighborSelect('e100')}
          onPartHover={e100Focused ? onPartHover : handleNeighborHover('e100', 'E-100 Cooler')}
        />
      </group>

      <group position={PLANT_UNIT_PLACEMENT.t101.position}>
        <DistillationColumnModel
          shellMode={t101Open ? shellMode : 'assembled'}
          colorMode={t101Open ? colorMode : 'realistic'}
          distillState={plantState?.distillState}
          overlays={t101Open ? overlays : DEFAULT_OVERLAYS_3D}
          trayExtractEnabled={t101Focused}
          preview={preview}
          lowPower={t101Focused ? lowPower : true}
          dark={dark}
          selectedPartId={t101Focused ? selectedPartId : null}
          highlightedPartId={t101Focused ? highlightedPartId : null}
          onPartSelect={t101Focused ? onPartSelect : handleNeighborSelect('t101')}
          onPartHover={t101Focused ? onPartHover : handleNeighborHover('t101', 'T-101 Recovery Column')}
        />
      </group>

      {/* P-100 feed pump skid in the tank farm: always a neighbour here; clicking it opens the pump's own lab. */}
      <group position={P100_ORIGIN} rotation={[0, P100_YAW, 0]} scale={P100_PLANT_SCALE}>
        <CentrifugalPumpModel
          variant="plant"
          shellMode="assembled"
          colorMode="realistic"
          pumpState={plantState?.pumpState}
          preview={preview}
          lowPower
          dark={dark}
          onPartSelect={(partId) => {
            if (partId === null) {
              onPartSelect?.(null);
              return;
            }
            window.dispatchEvent(new CustomEvent(OPEN_LAB_EVENT, { detail: { slug: 'pump' } }));
          }}
          onPartHover={(part) =>
            onPartHover?.(part ? { id: 'p100', label: 'P-100 Feed Pump · Click to open its lab' } : null)
          }
        />
      </group>

      {/* V-102 vacuum flash drum between E-100 and T-101: always a neighbour here; clicking it opens its own lab. */}
      <FlashDrumModel
        variant="plant"
        origin={V102_PLANT_ORIGIN}
        mats={mats}
        dark={dark}
        flashState={plantState?.flashState}
        shellMode={plantState?.openV102 && shellMode !== 'assembled' ? shellMode : 'assembled'}
        preview={preview}
        lowPower
        onPartSelect={(partId) => {
          if (partId === null) {
            onPartSelect?.(null);
            return;
          }
          window.dispatchEvent(new CustomEvent(OPEN_LAB_EVENT, { detail: { slug: 'flash-drum' } }));
        }}
        onPartHover={(part) =>
          onPartHover?.(part ? { id: 'v102', label: 'V-102 Flash Drum · Click to open its lab' } : null)
        }
      />

      {/* Tank farm: T-100 feeding P-100, T-102 taking T-101 bottoms, P-104 sending out */}
      <TankFarm
        sim={plantState?.tankSim}
        cooler={plantState?.productCooler}
        openTank={shellMode === 'assembled' ? null : (plantState?.openTank ?? null)}
        mats={mats}
        dark={dark}
        onHover={onTankHover}
      />

      {/* 2. Pipe rack, E-100 piers and the floor sleeves where the CW mains come up from below grade */}
      <PipeRack spec={RACK} mats={mats} dark={dark} />
      {[-1.08, 0.08].map((px) => (
        <mesh key={px} position={[px, E100_LIFT / 2, 0]} material={kit.concrete} receiveShadow raycast={NO_RAYCAST}>
          <boxGeometry args={[0.34, E100_LIFT, 0.78]} />
        </mesh>
      ))}
      {/* The tank farm's bund wall round T-100 and P-100 */}
      {BUND_WALLS.map(({ pos, size }) => (
        <mesh key={pos.join(',')} position={pos} material={kit.concrete} castShadow receiveShadow raycast={NO_RAYCAST}>
          <boxGeometry args={size} />
        </mesh>
      ))}
      {[CWS_Z, CWR_Z].map((z) => (
        <mesh key={z} position={[2.3, 0.02, z]} material={kit.concrete} receiveShadow raycast={NO_RAYCAST}>
          <cylinderGeometry args={[0.1, 0.11, 0.04, 16]} />
        </mesh>
      ))}

      {/* 3. Process lines S-1, S-2, S-3 and the cooling-water mains, built like site piping */}
      <PipeLine spec={S1_SPEC} mats={mats} dark={dark} />
      <PipeLine spec={S2_SPEC} mats={mats} dark={dark} xray={overlays.flowPath || s3VaporFrac > 0.005} />
      <PipeLine
        spec={S3_BASE}
        mats={mats}
        dark={dark}
        xray={overlays.flowPath || s3VaporFrac > 0.005}
        inline={[
          {
            at: S3_BLOCK_A,
            length: gateValveLength(0.034),
            render: (pos, dir) => <HandwheelValve position={pos} flowDir={dir} pipeRadius={0.034} mats={mats} />,
          },
          {
            at: S3_CV,
            length: controlValveLength(0.034),
            render: (pos, dir) => (
              <ControlValve position={pos} flowDir={dir} pipeRadius={0.034} openingPct={fv300Opening} mats={mats} dark={dark} />
            ),
          },
          {
            at: S3_BLOCK_B,
            length: gateValveLength(0.034),
            render: (pos, dir) => <HandwheelValve position={pos} flowDir={dir} pipeRadius={0.034} mats={mats} />,
          },
        ]}
      />
      <PipeLine spec={S3_RISER_SPEC} mats={mats} dark={dark} xray={overlays.flowPath || s3VaporFrac > 0.005} />
      <PipeLine spec={S7_SPEC} mats={mats} dark={dark} xray={overlays.flowPath} />
      <PipeLine spec={CWS_HEADER} mats={mats} dark={dark} />
      <PipeLine spec={CWR_HEADER} mats={mats} dark={dark} />
      <PipeLine spec={E100_CWS} mats={mats} dark={dark} />
      <PipeLine spec={e100Cwr} mats={mats} dark={dark} />

      {/* TI-300 on S-3 leaving E-100, ahead of the FV-300 station */}
      <PressureGauge
        position={S3_TI300_AT}
        label="TI-300"
        valueText={`${s3TempC.toFixed(0)}`}
        unit="°C"
        fraction={Math.max(0.05, Math.min(0.95, (s3TempC - 20) / 70))}
        radius={0.06}
        mats={mats}
      />

      {/* 4. Allocation-Free Instanced Directional Stream Chevrons */}
      <instancedMesh
        ref={s2ChevronsRef}
        args={[chevronGeo, s2ChevronMat, CHEVRON_COUNT]}
        frustumCulled={false}
        raycast={NO_RAYCAST}
      />
      <instancedMesh
        ref={s3ChevronsRef}
        args={[chevronGeo, s3ChevronMat, CHEVRON_COUNT]}
        frustumCulled={false}
        raycast={NO_RAYCAST}
      />

      {/* 5. Floor Bay Health Status Perimeter Strips */}
      <BayStatusPad
        x={-5.4}
        width={3.8}
        depth={3.2}
        status={plantState?.r100Status ?? 'in_spec'}
        focused={r100Focused}
        label="R-100"
        onClick={() => onFocusUnit?.('r100')}
        onHover={(h) => onPartHover?.(h ? { id: 'r100', label: 'FOCUS R-100 · Exothermic CSTR' } : null)}
      />
      <BayStatusPad
        x={P100_PAD_CENTER[0]}
        z={P100_PAD_CENTER[2]}
        width={3.3 * P100_PLANT_SCALE}
        depth={2.0 * P100_PLANT_SCALE}
        status={pumpStatus(plantState?.pumpState?.warnings)}
        focused={false}
        label="P-100"
        onClick={() => window.dispatchEvent(new CustomEvent(OPEN_LAB_EVENT, { detail: { slug: 'pump' } }))}
        onHover={(h) => onPartHover?.(h ? { id: 'p100', label: 'P-100 Feed Pump · Click to open its lab' } : null)}
      />
      <BayStatusPad
        x={-0.5}
        width={3.6}
        depth={2.2}
        status={plantState?.e100Status ?? 'in_spec'}
        focused={e100Focused}
        label="E-100"
        onClick={() => onFocusUnit?.('e100')}
        onHover={(h) => onPartHover?.(h ? { id: 'e100', label: 'FOCUS E-100 · Effluent Cooler' } : null)}
      />
      <BayStatusPad
        x={V102_PLANT_ORIGIN[0]}
        z={V102_PLANT_ORIGIN[2]}
        width={2.0}
        depth={2.0}
        status={plantState?.v102Status ?? 'in_spec'}
        focused={false}
        label="V-102"
        onClick={() => window.dispatchEvent(new CustomEvent(OPEN_LAB_EVENT, { detail: { slug: 'flash-drum' } }))}
        onHover={(h) => onPartHover?.(h ? { id: 'v102', label: 'V-102 Flash Drum · Click to open its lab' } : null)}
      />
      <BayStatusPad
        x={5.2}
        width={5.4}
        depth={3.0}
        status={plantState?.t101Status ?? 'in_spec'}
        focused={t101Focused}
        label="T-101"
        onClick={() => onFocusUnit?.('t101')}
        onHover={(h) => onPartHover?.(h ? { id: 't101', label: 'FOCUS T-101 · Recovery Column' } : null)}
      />
    </group>
  );
});
