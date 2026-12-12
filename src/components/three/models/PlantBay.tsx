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

import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { OPEN_LAB_EVENT } from '@/lib/arena/events';
import { approach } from '@/lib/three/motion';
import { createIndustrialMaterialSet } from '@/lib/three/pbr';
import { FlangedPipe, HandwheelValve, PressureGauge } from '@/lib/three/pipeBuilder';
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
import { DistillationColumnModel } from './DistillationColumn';
import { ShellAndTubeModel } from './ShellAndTube';

const NO_RAYCAST = () => null;
const CHEVRON_COUNT = 20;

const S2_POINTS: ReadonlyArray<[number, number, number]> = [
  [-3.98, 0.72, 1.08],
  [-3.38, 0.72, 1.08],
  [-3.38, 1.78, -0.65],
  [-1.42, 1.78, -0.65],
  [-1.42, 1.78, 0.0],
  [-1.42, 1.145, 0.0],
];

/** S-1 from the P-100 discharge header round to R-100's feed skid inlet. */
const S1_POINTS: ReadonlyArray<[number, number, number]> = [
  [-7.06, 1.62, 2.15],
  [-7.62, 1.62, 2.15],
  [-7.62, 1.62, 0.02],
  [-7.62, 0.42, 0.02],
  [-7.18, 0.42, 0.02],
];

/** P-100 skid origin in the plant; turned half round so its discharge faces R-100's feed side. */
const P100_ORIGIN: [number, number, number] = [-6.6, 0, 2.15];

const S3_POINTS: ReadonlyArray<[number, number, number]> = [
  [0.42, 0.18, 0.0],
  [0.42, 0.215, 0.56],
  [1.52, 0.215, 0.56],
  [1.52, 0.22, 0.06],
  [2.62, 0.22, 0.06],
];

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
      <mesh position={[0, 0, depth / 2]} material={mat} name={`bay_${label}`}>
        <boxGeometry args={[width, 0.006, stripW]} />
      </mesh>
      <mesh position={[0, 0, -depth / 2]} material={mat}>
        <boxGeometry args={[width, 0.006, stripW]} />
      </mesh>
      <mesh position={[-width / 2, 0, 0]} material={mat}>
        <boxGeometry args={[stripW, 0.006, depth + stripW]} />
      </mesh>
      <mesh position={[width / 2, 0, 0]} material={mat}>
        <boxGeometry args={[stripW, 0.006, depth + stripW]} />
      </mesh>
    </group>
  );
}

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
  const s3Path = useMemo(() => buildFilletedCurvePath(S3_POINTS, 0.09), []);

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

    updateMesh(s2ChevronsRef.current, s2Path, mo.s2Phase, overlays.flowPath ? 1.15 : 0.9);
    updateMesh(
      s3ChevronsRef.current,
      s3Path,
      mo.s3Phase,
      s3VaporFrac > 0.005 ? 1.25 : overlays.flowPath ? 1.15 : 0.9,
    );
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
      <group position={[-5.4, 0, 0]}>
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
        />
      </group>

      <group position={[-0.5, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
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

      <group position={[4.8, 0, 0]}>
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

      {/* P-100 feed pump skid: always a neighbour here; clicking it opens the pump's own lab. */}
      <group position={P100_ORIGIN} rotation={[0, Math.PI, 0]}>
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

      {/* 2. Structural H-Frame Pipe Rack Supports */}
      {[-3.4, -1.4, 1.5].map((rx) => (
        <group key={rx} position={[rx, 0, -0.65]}>
          <mesh position={[-0.22, 0.92, 0]} material={mats.carbonSteelDark} castShadow raycast={NO_RAYCAST}>
            <boxGeometry args={[0.065, 1.84, 0.065]} />
          </mesh>
          <mesh position={[0.22, 0.92, 0]} material={mats.carbonSteelDark} castShadow raycast={NO_RAYCAST}>
            <boxGeometry args={[0.065, 1.84, 0.065]} />
          </mesh>
          <mesh position={[0, 1.72, 0]} material={mats.carbonSteelDark} raycast={NO_RAYCAST}>
            <boxGeometry args={[0.56, 0.06, 0.075]} />
          </mesh>
          <mesh position={[-0.22, 0.02, 0]} material={mats.flangeSteel} raycast={NO_RAYCAST}>
            <boxGeometry args={[0.14, 0.04, 0.14]} />
          </mesh>
          <mesh position={[0.22, 0.02, 0]} material={mats.flangeSteel} raycast={NO_RAYCAST}>
            <boxGeometry args={[0.14, 0.04, 0.14]} />
          </mesh>
        </group>
      ))}

      {/* Skid Stanchions under S-3 */}
      {[0.82, 1.52].map((sx) => (
        <mesh key={sx} position={[sx, 0.10, 0.56]} material={mats.carbonSteelDark} raycast={NO_RAYCAST}>
          <cylinderGeometry args={[0.025, 0.032, 0.20, 10]} />
        </mesh>
      ))}

      {/* 3. Connecting Flanged Process Pipe Runs (S-1, S-2 & S-3) */}
      <FlangedPipe
        points={S1_POINTS}
        radius={0.0302}
        material={s1PipeMat}
        mats={mats}
        xray={false}
        bendRadius={0.09}
      />
      {[2.15, 1.1].map((zz) => (
        <mesh key={zz} position={[-7.62, 0.8, zz]} material={mats.carbonSteelDark} raycast={NO_RAYCAST}>
          <boxGeometry args={[0.06, 1.6, 0.06]} />
        </mesh>
      ))}
      <FlangedPipe
        points={S2_POINTS}
        radius={0.036}
        material={s2PipeMat}
        mats={mats}
        xray={overlays.flowPath || s3VaporFrac > 0.005}
        bendRadius={0.09}
      />

      <FlangedPipe
        points={S3_POINTS}
        radius={0.034}
        material={s3PipeMat}
        mats={mats}
        xray={overlays.flowPath || s3VaporFrac > 0.005}
        bendRadius={0.09}
      />

      {/* S-3 Inline Control Valve FV-300 & Dial Gauge TI-300 */}
      <HandwheelValve
        position={[1.05, 0.215, 0.56]}
        flowDir={[1, 0, 0]}
        stemDir={[0, 1, 0]}
        pipeRadius={0.034}
        mats={mats}
      />
      <PressureGauge
        position={[1.32, 0.34, 0.56]}
        label="TI-300"
        valueText={`${s3TempC.toFixed(0)}`}
        unit="°C"
        fraction={Math.max(0.05, Math.min(0.95, (s3TempC - 20) / 70))}
        radius={0.068}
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
        x={-6.05}
        z={2.85}
        width={3.3}
        depth={2.0}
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
