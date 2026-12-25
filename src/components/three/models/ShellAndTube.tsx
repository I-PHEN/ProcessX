'use client';

/**
 * ShellAndTube — Physically accurate 1:1 metric TEMA-AES Shell & Tube Cooler (E-100).
 *
 * Geometry guarantees:
 * - Single continuous closed cylindrical shell (`assembled`), single continuous thick-walled
 *   front-facing C-shell cutaway (`cutaway`), and single continuous X-ray borosilicate cylinder (`glass`).
 * - Both ends use flush bolted ASME/TEMA sandwiches: Shell Flange -> Gasket -> Thick Tubesheet ->
 *   Gasket -> Channel/Return Head Flange with instanced M24 stud bolts on both ends.
 * - Fixed outward normals on both dished heads and `DoubleSide` interior-visible materials.
 * - Multi-depth circular 30° triangular-pitch copper bundle (~70 tubes with 2-pass lane),
 *   alternating top/bottom segmental baffles, tie rods, grounded cradle saddles,
 *   and counter-current nozzles (N-1 top-front, N-2 bottom-rear, N-3/N-4 on front head for 2-pass).
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { FLOW_COLORS, flowLine } from '@/lib/three/flowLines';
import { FlowArrows } from './FlowArrows';
import * as THREE from 'three';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { approach, easeState } from '@/lib/three/motion';
import {
  createGhostMaterialSet,
  createGaugeDialTexture,
  createIndustrialMaterialSet,
} from '@/lib/three/pbr';
import {
  computeHeatExchangerLiveAnchor,
  computeTeardownFactors,
} from '@/lib/three/spatialRegistry';
import {
  DEFAULT_OVERLAYS_3D,
  type ColorMode3D,
  type HeatExchanger3dState,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import type { StageProbeHit } from '@/lib/three/probe';
import { LitMaterials } from '@/lib/three/litMaterials';
import { partFocus } from '@/lib/three/partFocus';
import { useSafeDispose } from '@/lib/three/useDispose';

const NO_RAYCAST: THREE.Object3D['raycast'] = () => null;

/** Tube colours warm or cool through over about a second after a change. */
const TUBE_EASE = { hot: 0.45, cold: 0.45, foul: 0.6 };

// ---- Physical geometry constants (metres, Y-up, Z-axis; synced with spatialRegistry.ts) ----
const AXIS_Y = 0.64;
const SHELL_R_OUT = 0.305;
const SHELL_R_IN = 0.290; // 15 mm shell wall
const SHELL_HALF = 1.200; // Barrel + shell flanges span [-1.200, +1.200]
const CHANNEL_R_OUT = 0.305;
const CHANNEL_R_IN = 0.290;
const FLANGE_R = 0.395;
const FLANGE_T = 0.036;
const SHELL_BARREL_LEN = (SHELL_HALF - FLANGE_T) * 2; // Barrel between inner flange faces (2.328 m)
const SHEET_R = 0.392;
const SHEET_T = 0.048;
const GASKET_T = 0.006;

// Axial sandwich positions from center (front +Z symmetric with rear -Z)
const SHELL_FLANGE_Z = SHELL_HALF - FLANGE_T / 2; // 1.182 (ends at 1.200)
const GASKET1_Z = SHELL_HALF + GASKET_T / 2; // 1.203
const SHEET_Z = SHELL_HALF + GASKET_T + SHEET_T / 2; // 1.230 (1.206..1.254)
const GASKET2_Z = SHELL_HALF + GASKET_T + SHEET_T + GASKET_T / 2; // 1.257
const HEAD_FLANGE_Z = SHELL_HALF + 2 * GASKET_T + SHEET_T + FLANGE_T / 2; // 1.278 (ends at 1.296)
const HEAD_FLANGE_OUTER_Z = HEAD_FLANGE_Z + FLANGE_T / 2; // 1.296
const FRONT_HEAD_LEN = 0.270; // Front channel barrel: 1.296..1.566
const FRONT_HEAD_Z = FRONT_HEAD_LEN / 2; // Relative to head group at z = HEAD_FLANGE_OUTER_Z
const REAR_HEAD_LEN = 0.184; // Rear return barrel: -1.480..-1.296
const REAR_HEAD_Z = -REAR_HEAD_LEN / 2;

// Front-facing cutaway window in XY plane (opens camera-side +X arc [-32 deg .. +56 deg])
const CUT_START_DEG = 56;
const CUT_END_DEG = 328;

// Tube bundle & baffles
const TUBE_R = 0.0115;
const TUBE_PITCH = 0.041;
const TUBE_FIELD_R = 0.252;
const BAFFLE_R = 0.285;
const BAFFLE_Z_HALF = 0.74; // Keeps N-1 (+0.92) & N-2 (-0.92) end zones clear for cross-flow entry/exit
const MAX_BAFFLES = 14;
const BOLT_N = 18;
const BOLT_RING_R = 0.352;
const MAX_FLOW_COUNT = 28;
const MAX_BYPASS_COUNT = 12;
const HEAT_RING_COUNT = 8;
const Z_PLUS = new THREE.Vector3(0, 0, 1);
const Z_MINUS = new THREE.Vector3(0, 0, -1);

const DEFAULT_HX_STATE: HeatExchanger3dState = {
  tHotInC: 130,
  tHotOutC: 60,
  tColdInC: 25,
  tColdOutC: 45,
  dutyMW: 0.99,
  uOverall: 622,
  foulingFactor: 0.00015,
  foulingSharePct: 9.3,
  baffleCount: 10,
  baffleCutPct: 25,
  pluggedTubePct: 0,
  flowArrangement: 'counter-current',
  tubePasses: 2,
  vShellMs: 0.45,
  vTubeMs: 1.05,
  deltaPShellKPa: 12.1,
  deltaPTubeKPa: 9.8,
  bypassFraction: 0.16,
  axialTempsHot: Array.from({ length: 25 }, (_, i) => 130 - (70 * i) / 24),
  axialTempsCold: Array.from({ length: 25 }, (_, i) => 45 - (20 * i) / 24),
  axialFluxNorm: Array.from({ length: 25 }, (_, i) => 1 - 0.45 * (i / 24)),
  warnings: [],
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function zCylinder(rTop: number, rBottom: number, length: number, seg = 44, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBottom, length, seg, 1, open);
  g.rotateX(Math.PI / 2);
  return g;
}

/**
 * Smooth-normal indexed thick-walled cylindrical arc extruded along Z in [-length/2, +length/2].
 * Builds radial smooth vertex normals on curved walls and crisp flat normals on cap/cutaway faces.
 */
function createSmoothThickArcGeo(
  rOut: number,
  rIn: number,
  length: number,
  startDeg = 0,
  endDeg = 360,
  seg = 64,
): THREE.BufferGeometry {
  const full = endDeg - startDeg >= 359.99;
  const a0 = THREE.MathUtils.degToRad(full ? 0 : startDeg);
  const a1 = THREE.MathUtils.degToRad(full ? 360 : endDeg);
  const half = length / 2;

  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vCount = 0;

  const pushV = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
  ): number => {
    pos.push(x, y, z);
    nrm.push(nx, ny, nz);
    uv.push(u, v);
    return vCount++;
  };

  const pushQuad = (a: number, b: number, c: number, d: number) => {
    idx.push(a, b, c, a, c, d);
  };

  // 1) Outer curved wall: outward radial normal (+cos, +sin, 0)
  const outerBase = vCount;
  for (let i = 0; i <= seg; i++) {
    const f = i / seg;
    const th = a0 + (a1 - a0) * f;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const u = th / (Math.PI * 2);
    pushV(rOut * c, rOut * s, -half, c, s, 0, u, 0);
    pushV(rOut * c, rOut * s, half, c, s, 0, u, 1);
  }
  for (let i = 0; i < seg; i++) {
    const i0 = outerBase + i * 2;
    pushQuad(i0, i0 + 2, i0 + 3, i0 + 1);
  }

  // 2) Inner curved wall: inward radial normal (-cos, -sin, 0)
  const innerBase = vCount;
  for (let i = 0; i <= seg; i++) {
    const f = i / seg;
    const th = a0 + (a1 - a0) * f;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const u = th / (Math.PI * 2);
    pushV(rIn * c, rIn * s, -half, -c, -s, 0, u, 0);
    pushV(rIn * c, rIn * s, half, -c, -s, 0, u, 1);
  }
  for (let i = 0; i < seg; i++) {
    const i0 = innerBase + i * 2;
    pushQuad(i0, i0 + 1, i0 + 3, i0 + 2);
  }

  // 3) Front annular cap (z = +half): normal (0, 0, +1)
  const frontBase = vCount;
  for (let i = 0; i <= seg; i++) {
    const f = i / seg;
    const th = a0 + (a1 - a0) * f;
    const c = Math.cos(th);
    const s = Math.sin(th);
    pushV(rIn * c, rIn * s, half, 0, 0, 1, 0.5 + 0.5 * (rIn / rOut) * c, 0.5 + 0.5 * (rIn / rOut) * s);
    pushV(rOut * c, rOut * s, half, 0, 0, 1, 0.5 + 0.5 * c, 0.5 + 0.5 * s);
  }
  for (let i = 0; i < seg; i++) {
    const i0 = frontBase + i * 2;
    pushQuad(i0, i0 + 1, i0 + 3, i0 + 2);
  }

  // 4) Rear annular cap (z = -half): normal (0, 0, -1)
  const rearBase = vCount;
  for (let i = 0; i <= seg; i++) {
    const f = i / seg;
    const th = a0 + (a1 - a0) * f;
    const c = Math.cos(th);
    const s = Math.sin(th);
    pushV(rIn * c, rIn * s, -half, 0, 0, -1, 0.5 + 0.5 * (rIn / rOut) * c, 0.5 + 0.5 * (rIn / rOut) * s);
    pushV(rOut * c, rOut * s, -half, 0, 0, -1, 0.5 + 0.5 * c, 0.5 + 0.5 * s);
  }
  for (let i = 0; i < seg; i++) {
    const i0 = rearBase + i * 2;
    pushQuad(i0, i0 + 2, i0 + 3, i0 + 1);
  }

  // 5) Cutaway longitudinal faces (only when arc < 360)
  if (!full) {
    {
      const c = Math.cos(a0);
      const s = Math.sin(a0);
      const a = pushV(rIn * c, rIn * s, -half, s, -c, 0, 0, 0);
      const b = pushV(rOut * c, rOut * s, -half, s, -c, 0, 1, 0);
      const d = pushV(rIn * c, rIn * s, half, s, -c, 0, 0, 1);
      const e = pushV(rOut * c, rOut * s, half, s, -c, 0, 1, 1);
      pushQuad(a, b, e, d);
    }
    {
      const c = Math.cos(a1);
      const s = Math.sin(a1);
      const a = pushV(rIn * c, rIn * s, -half, -s, c, 0, 0, 0);
      const b = pushV(rOut * c, rOut * s, -half, -s, c, 0, 1, 0);
      const d = pushV(rIn * c, rIn * s, half, -s, c, 0, 0, 1);
      const e = pushV(rOut * c, rOut * s, half, -s, c, 0, 1, 1);
      pushQuad(a, d, e, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * Dished ellipsoidal head cap always generated with strictly outward normals.
 * Bulges toward +Z by default, or -Z when `rear` is true (via rigid rotateY(PI)).
 */
function createDishedHeadGeo(r: number, depth: number, rear = false) {
  const pts: THREE.Vector2[] = [];
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push(new THREE.Vector2(r * Math.cos((t * Math.PI) / 2), depth * Math.sin((t * Math.PI) / 2)));
  }
  const g = new THREE.LatheGeometry(pts, 44);
  g.rotateX(Math.PI / 2);
  if (rear) {
    g.rotateY(Math.PI);
  }
  return g;
}

/** Sample cold cyan -> warm copper/amber -> hot crimson ramp (sRGB bytes). */
function sampleTempColor(tC: number, out: [number, number, number]): void {
  const f = clamp01((tC - 22) / 112);
  if (f < 0.35) {
    const u = f / 0.35;
    out[0] = Math.round((0.12 + 0.25 * u) * 255);
    out[1] = Math.round((0.55 + 0.23 * u) * 255);
    out[2] = Math.round((0.92 - 0.14 * u) * 255);
  } else if (f < 0.68) {
    const u = (f - 0.35) / 0.33;
    out[0] = Math.round((0.37 + 0.58 * u) * 255);
    out[1] = Math.round((0.78 - 0.16 * u) * 255);
    out[2] = Math.round((0.78 - 0.58 * u) * 255);
  } else {
    const u = (f - 0.68) / 0.32;
    out[0] = Math.round((0.95 + 0.03 * u) * 255);
    out[1] = Math.round((0.62 - 0.38 * u) * 255);
    out[2] = Math.round((0.20 - 0.10 * u) * 255);
  }
}

function NozzleAssembly({
  mat,
  flangeMat,
  z,
  baseY,
  up,
  body = 0.17,
}: {
  mat: THREE.Material;
  flangeMat: THREE.Material;
  z: number;
  baseY: number;
  up: boolean;
  body?: number;
}) {
  const dir = up ? 1 : -1;
  const bodyR = 0.052;
  const flangeR = 0.095;
  const cy = baseY + (dir * body) / 2;
  const fy = baseY + dir * body;
  return (
    <group position={[0, 0, z]}>
      {/* Welded reinforcement saddle pad embedded cleanly into shell/channel */}
      <mesh position={[0, baseY - dir * 0.008, 0]} material={flangeMat} castShadow>
        <cylinderGeometry args={[bodyR * 1.62, bodyR * 1.72, 0.032, 24]} />
      </mesh>
      <mesh position={[0, cy, 0]} material={mat} castShadow>
        <cylinderGeometry args={[bodyR, bodyR, body, 24]} />
      </mesh>
      <mesh position={[0, fy + dir * 0.015, 0]} material={flangeMat} castShadow>
        <cylinderGeometry args={[flangeR, flangeR, 0.03, 28]} />
      </mesh>
      <mesh position={[0, fy + dir * 0.033, 0]} material={flangeMat}>
        <cylinderGeometry args={[0.068, 0.068, 0.01, 24]} />
      </mesh>
    </group>
  );
}

function SaddleAssembly({ mat, z }: { mat: THREE.Material; z: number }) {
  const geo = useMemo(() => {
    const cradleR = SHELL_R_OUT + 0.002;
    const halfW = 0.255;
    const yTop = AXIS_Y - Math.sqrt(cradleR * cradleR - halfW * halfW);
    const aStart = Math.atan2(yTop - AXIS_Y, -halfW);
    const aEnd = Math.atan2(yTop - AXIS_Y, halfW);
    const s = new THREE.Shape();
    s.moveTo(-halfW, 0);
    s.lineTo(-halfW, yTop);
    s.absarc(0, AXIS_Y, cradleR, aStart, aEnd, false);
    s.lineTo(halfW, 0);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.11, bevelEnabled: false });
    g.translate(0, 0, -0.055);
    return g;
  }, []);
  useSafeDispose(geo, (g) => g.dispose());

  return (
    <group position={[0, 0, z]}>
      <mesh geometry={geo} material={mat} castShadow receiveShadow />
      <mesh position={[0, 0.016, 0]} material={mat} receiveShadow>
        <boxGeometry args={[0.58, 0.032, 0.20]} />
      </mesh>
    </group>
  );
}

function GaugeIndicator({
  pos,
  stemMat,
  bezelMat,
  dialTex,
}: {
  pos: [number, number, number];
  stemMat: THREE.Material;
  bezelMat: THREE.Material;
  dialTex: THREE.Texture;
}) {
  return (
    <group position={pos}>
      {/* Vertical standoff stem anchored into upper intact shell arc */}
      <mesh position={[0, -0.055, 0]} material={stemMat} castShadow>
        <cylinderGeometry args={[0.01, 0.012, 0.11, 12]} />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]} material={bezelMat} castShadow>
        <cylinderGeometry args={[0.056, 0.056, 0.024, 24]} />
      </mesh>
      <mesh position={[0.013, 0, 0]} rotation={[0, Math.PI / 2, 0]} raycast={NO_RAYCAST}>
        <circleGeometry args={[0.048, 24]} />
        <meshBasicMaterial map={dialTex} toneMapped={false} />
      </mesh>
    </group>
  );
}

function LiveHxSelectionRing({
  activeId,
  smoothExplodeRef,
  tubePasses,
}: {
  activeId: string | null | undefined;
  smoothExplodeRef: React.MutableRefObject<number>;
  tubePasses: 1 | 2;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const ringMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        emissive: '#f59e0b',
        emissiveIntensity: 0.9,
        roughness: 0.25,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    [],
  );
  useSafeDispose(ringMat, (m) => m.dispose());

  useFrame((state) => {
    const m = ringRef.current;
    if (!m) return;
    if (!activeId) {
      m.visible = false;
      return;
    }
    const { u1, u2, u3 } = computeTeardownFactors(smoothExplodeRef.current);
    const pose = computeHeatExchangerLiveAnchor(activeId, { u1, u2, u3, tubePasses });
    if (!pose) {
      m.visible = false;
      return;
    }
    m.visible = true;
    m.position.set(pose.anchor[0], pose.anchor[1], pose.anchor[2]);
    m.rotation.set(pose.ringRotation[0], pose.ringRotation[1], pose.ringRotation[2]);
    const pulse =
      (pose.ringRadius / 0.34) * (1 + 0.035 * Math.sin(state.clock.getElapsedTime() * 4.2));
    m.scale.set(pulse, pulse, 1);
  });

  return (
    <mesh ref={ringRef} raycast={NO_RAYCAST} material={ringMat} visible={false}>
      <torusGeometry args={[0.34, 0.012, 10, 44]} />
    </mesh>
  );
}

/** In and out at the four nozzles, just outside each flange. */
function nozzleLines(tubePasses: number) {
  const headZ = HEAD_FLANGE_OUTER_Z + FRONT_HEAD_Z;
  const top = AXIS_Y + SHELL_R_OUT;
  const low = AXIS_Y - SHELL_R_OUT;
  const outZ = tubePasses === 1 ? -(HEAD_FLANGE_OUTER_Z + REAR_HEAD_LEN * 0.5) : headZ;
  return [
    flowLine('hot_in', [[0, top + 0.95, 0.92], [0, top + 0.2, 0.92]], 0.04),
    flowLine('hot_out', [[0, low - 0.12, -0.92], [0, Math.max(0.04, low - 0.45), -0.92]], 0.04),
    flowLine('water_in', [[0, Math.max(0.04, low - 0.45), headZ], [0, low - 0.12, headZ]], 0.04),
    flowLine('water_out', [[0, top + 0.15, outZ], [0, top + 0.9, outZ]], 0.04),
  ];
}

export interface ShellAndTubeModelProps {
  shellMode?: ShellMode;
  cutaway?: boolean;
  colorMode?: ColorMode3D;
  hxState?: HeatExchanger3dState;
  overlays?: StageOverlays3D;
  dark?: boolean;
  lowPower?: boolean;
  preview?: boolean;
  /** One of the plant's machines: the plant draws the arrows in its pipes. */
  inPlant?: boolean;
  selectedPartId?: string | null;
  highlightedPartId?: string | null;
  /** The set a bar button lights together; counts while its part is the one selected. */
  litPartIds?: readonly string[] | null;
  onPartSelect?: (partId: string | null, hit?: StageProbeHit) => void;
  onPartHover?: (part: { id: string; label: string } | null) => void;
}

export function ShellAndTubeModel({
  shellMode,
  cutaway = false,
  colorMode = 'temperature',
  hxState = DEFAULT_HX_STATE,
  overlays = DEFAULT_OVERLAYS_3D,
  dark = false,
  lowPower = false,
  preview = false,
  inPlant = false,
  selectedPartId = null,
  highlightedPartId = null,
  litPartIds = null,
  onPartSelect,
  onPartHover,
}: ShellAndTubeModelProps) {
  const mode: ShellMode = shellMode ?? (cutaway ? 'cutaway' : 'assembled');
  const mats = useMemo(() => {
    const base = createIndustrialMaterialSet(dark);
    // DoubleSide keeps interior shell & head walls crisp whenever cut open
    base.stainlessShell.side = THREE.DoubleSide;
    base.stainlessCutInner.side = THREE.DoubleSide;
    base.glassShell.side = THREE.DoubleSide;
    return base;
  }, [dark]);
  const ghostMats = useMemo(() => createGhostMaterialSet(mats), [mats]);
  const lit = useMemo(() => new LitMaterials(), []);
  useSafeDispose(lit, (l) => l.dispose());
  useSafeDispose(mats, (m) => m.dispose());

  const plugMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#1f2937',
        roughness: 0.55,
        metalness: 0.35,
      }),
    [],
  );
  useSafeDispose(plugMat, (m) => m.dispose());

  const shellFlowMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: '#ea580c',
        emissiveIntensity: 0.28,
        roughness: 0.28,
        metalness: 0.1,
        transparent: true,
        opacity: 0.94,
      }),
    [],
  );
  useSafeDispose(shellFlowMat, (m) => m.dispose());

  const bypassFlowMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#eab308',
        emissiveIntensity: 0.45,
        roughness: 0.35,
        transparent: true,
        opacity: 0.88,
      }),
    [],
  );
  useSafeDispose(bypassFlowMat, (m) => m.dispose());

  const tubeFlowMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: '#0284c7',
        emissiveIntensity: 0.28,
        roughness: 0.26,
        metalness: 0.1,
        transparent: true,
        opacity: 0.95,
      }),
    [],
  );
  useSafeDispose(tubeFlowMat, (m) => m.dispose());

  const shellGuideMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#f97316',
        emissive: '#ea580c',
        emissiveIntensity: 0.35,
        roughness: 0.35,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    [],
  );
  useSafeDispose(shellGuideMat, (m) => m.dispose());

  const tubeGuideMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.35,
        roughness: 0.3,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    [],
  );
  useSafeDispose(tubeGuideMat, (m) => m.dispose());

  const heatRingMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#fb7185',
        emissive: '#f97316',
        emissiveIntensity: 0.65,
        roughness: 0.3,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    [],
  );
  useSafeDispose(heatRingMat, (m) => m.dispose());

  // Core watertight geometries (all cleanly disposed via useSafeDispose)
  const shellClosedGeo = useMemo(
    () => createSmoothThickArcGeo(SHELL_R_OUT, SHELL_R_IN, SHELL_BARREL_LEN, 0, 360, 64),
    [],
  );
  const shellCutawayGeo = useMemo(
    () =>
      createSmoothThickArcGeo(
        SHELL_R_OUT,
        SHELL_R_IN,
        SHELL_BARREL_LEN,
        CUT_START_DEG,
        CUT_END_DEG,
        64,
      ),
    [],
  );
  const shellGlassGeo = useMemo(
    () => zCylinder(SHELL_R_OUT, SHELL_R_OUT, SHELL_BARREL_LEN, 56, true),
    [],
  );
  const flangeGeo = useMemo(
    () => createSmoothThickArcGeo(FLANGE_R, SHELL_R_IN, FLANGE_T, 0, 360, 48),
    [],
  );
  const gasketGeo = useMemo(
    () => createSmoothThickArcGeo(FLANGE_R * 0.87, SHELL_R_IN, GASKET_T, 0, 360, 48),
    [],
  );
  const sheetGeo = useMemo(() => zCylinder(SHEET_R, SHEET_R, SHEET_T, 48), []);
  const frontHeadClosedGeo = useMemo(
    () => createSmoothThickArcGeo(CHANNEL_R_OUT, CHANNEL_R_IN, FRONT_HEAD_LEN, 0, 360, 48),
    [],
  );
  const frontHeadCutGeo = useMemo(
    () =>
      createSmoothThickArcGeo(
        CHANNEL_R_OUT,
        CHANNEL_R_IN,
        FRONT_HEAD_LEN,
        CUT_START_DEG,
        CUT_END_DEG,
        48,
      ),
    [],
  );
  const frontHeadGlassGeo = useMemo(
    () => zCylinder(CHANNEL_R_OUT, CHANNEL_R_OUT, FRONT_HEAD_LEN, 48, true),
    [],
  );
  const rearHeadGeo = useMemo(
    () => createSmoothThickArcGeo(SHELL_R_OUT, SHELL_R_IN, REAR_HEAD_LEN, 0, 360, 48),
    [],
  );
  const frontDishGeo = useMemo(() => createDishedHeadGeo(CHANNEL_R_OUT, 0.19, false), []);
  const rearDishGeo = useMemo(() => createDishedHeadGeo(SHELL_R_OUT, 0.19, true), []);
  const boltGeo = useMemo(() => zCylinder(0.013, 0.013, 0.175, 6), []);

  // Internals: circular tube bundle spanning solidly through both thick tubesheets
  const bundleLen = SHEET_Z * 2 + SHEET_T + 0.008; // 2.516 m: shows 4 mm rolled stubs on both faces
  const tubeGeo = useMemo(() => zCylinder(TUBE_R, TUBE_R, bundleLen, 10), [bundleLen]);
  const scaleGeo = useMemo(
    () => zCylinder(TUBE_R * 1.32, TUBE_R * 1.32, SHELL_BARREL_LEN - 0.04, 10),
    [],
  );
  const plugGeo = useMemo(() => zCylinder(TUBE_R * 1.08, TUBE_R * 0.94, 0.036, 10), []);
  const tieRodGeo = useMemo(() => zCylinder(0.006, 0.006, SHEET_Z * 2 - SHEET_T, 8), []);
  // Sleek streamlined dart pointing strictly along +Z (rotateX(PI/2) maps Lathe +Y nose to +Z)
  const flowArrowGeo = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.001, -0.036),
      new THREE.Vector2(0.009, -0.022),
      new THREE.Vector2(0.015, 0.002),
      new THREE.Vector2(0.011, 0.024),
      new THREE.Vector2(0.001, 0.048),
    ];
    const g = new THREE.LatheGeometry(pts, 10);
    g.rotateX(Math.PI / 2);
    return g;
  }, []);
  const heatRingGeo = useMemo(
    () => new THREE.TorusGeometry(TUBE_FIELD_R + 0.022, 0.013, 10, 36),
    [],
  );
  const baffleGeo = useMemo(() => {
    const chord = 0.125;
    const a = Math.asin(chord / BAFFLE_R);
    const s = new THREE.Shape();
    s.absarc(0, 0, BAFFLE_R, a, -(Math.PI + a), true);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false });
    g.translate(0, 0, -0.006);
    return g;
  }, []);

  // Continuous serpentine shell streamline weaving cleanly through alternating baffle windows
  const shellCurve = useMemo(() => {
    const nb = Math.max(3, Math.min(MAX_BAFFLES, Math.round(hxState.baffleCount)));
    const zSpan = BAFFLE_Z_HALF * 2;
    const winY = 0.195 * (1 - Math.max(0, hxState.baffleCutPct - 25) * 0.004);
    const pts: THREE.Vector3[] = [
      new THREE.Vector3(0, AXIS_Y + SHELL_R_OUT + 0.16, 0.92),
      new THREE.Vector3(0.09, AXIS_Y + 0.22, 0.91),
    ];
    for (let i = 0; i < nb; i++) {
      const zBaf = BAFFLE_Z_HALF - (i * zSpan) / Math.max(1, nb - 1);
      // Even baffles open at bottom (-Y), odd baffles open at top (+Y)
      const yWin = i % 2 === 0 ? -winY : winY;
      pts.push(new THREE.Vector3(0.175, AXIS_Y + yWin, zBaf));
    }
    pts.push(new THREE.Vector3(0.09, AXIS_Y - 0.22, -0.91));
    pts.push(new THREE.Vector3(0, AXIS_Y - SHELL_R_OUT - 0.12, -0.92));
    return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.42);
  }, [hxState.baffleCount, hxState.baffleCutPct]);

  const shellPathGeo = useMemo(() => {
    const nb = Math.max(3, Math.min(MAX_BAFFLES, Math.round(hxState.baffleCount)));
    return new THREE.TubeGeometry(shellCurve, Math.max(80, nb * 14), 0.0065, 8, false);
  }, [shellCurve, hxState.baffleCount]);

  // Continuous 2-pass or 1-pass cooling water streamline from N-3 through head/tubes/bonnet to N-4
  const tubeCurve = useMemo(() => {
    if (hxState.tubePasses === 2) {
      const zHeadNozzle = HEAD_FLANGE_OUTER_Z + FRONT_HEAD_Z;
      return new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(0, AXIS_Y - CHANNEL_R_OUT - 0.11, zHeadNozzle),
          new THREE.Vector3(0.11, AXIS_Y - 0.13, zHeadNozzle - 0.02),
          new THREE.Vector3(0.19, AXIS_Y - 0.115, 1.12),
          new THREE.Vector3(0.19, AXIS_Y - 0.115, 0.0),
          new THREE.Vector3(0.19, AXIS_Y - 0.115, -1.12),
          new THREE.Vector3(0.13, AXIS_Y - 0.095, -1.35),
          new THREE.Vector3(0.13, AXIS_Y, -1.41),
          new THREE.Vector3(0.13, AXIS_Y + 0.095, -1.35),
          new THREE.Vector3(0.19, AXIS_Y + 0.115, -1.12),
          new THREE.Vector3(0.19, AXIS_Y + 0.115, 0.0),
          new THREE.Vector3(0.19, AXIS_Y + 0.115, 1.12),
          new THREE.Vector3(0.11, AXIS_Y + 0.13, zHeadNozzle - 0.02),
          new THREE.Vector3(0, AXIS_Y + CHANNEL_R_OUT + 0.11, zHeadNozzle),
        ],
        false,
        'catmullrom',
        0.35,
      );
    }

    const zFrontNozzle = HEAD_FLANGE_OUTER_Z + FRONT_HEAD_Z;
    const zRearNozzle = -(HEAD_FLANGE_OUTER_Z + REAR_HEAD_LEN * 0.5);
    const pts = [
      new THREE.Vector3(0, AXIS_Y - CHANNEL_R_OUT - 0.11, zFrontNozzle),
      new THREE.Vector3(0.11, AXIS_Y - 0.1, zFrontNozzle - 0.04),
      new THREE.Vector3(0.19, AXIS_Y, 1.1),
      new THREE.Vector3(0.19, AXIS_Y, 0.0),
      new THREE.Vector3(0.19, AXIS_Y, -1.1),
      new THREE.Vector3(0.11, AXIS_Y + 0.1, zRearNozzle + 0.04),
      new THREE.Vector3(0, AXIS_Y + SHELL_R_OUT + 0.11, zRearNozzle),
    ];
    if (hxState.flowArrangement === 'counter-current') {
      pts.reverse();
    }
    return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.35);
  }, [hxState.tubePasses, hxState.flowArrangement]);

  const tubePathGeo = useMemo(
    () => new THREE.TubeGeometry(tubeCurve, 110, 0.006, 8, false),
    [tubeCurve],
  );

  useSafeDispose(shellClosedGeo, (g) => g.dispose());
  useSafeDispose(shellCutawayGeo, (g) => g.dispose());
  useSafeDispose(shellGlassGeo, (g) => g.dispose());
  useSafeDispose(flangeGeo, (g) => g.dispose());
  useSafeDispose(gasketGeo, (g) => g.dispose());
  useSafeDispose(sheetGeo, (g) => g.dispose());
  useSafeDispose(frontHeadClosedGeo, (g) => g.dispose());
  useSafeDispose(frontHeadCutGeo, (g) => g.dispose());
  useSafeDispose(frontHeadGlassGeo, (g) => g.dispose());
  useSafeDispose(rearHeadGeo, (g) => g.dispose());
  useSafeDispose(frontDishGeo, (g) => g.dispose());
  useSafeDispose(rearDishGeo, (g) => g.dispose());
  useSafeDispose(boltGeo, (g) => g.dispose());
  useSafeDispose(tubeGeo, (g) => g.dispose());
  useSafeDispose(scaleGeo, (g) => g.dispose());
  useSafeDispose(plugGeo, (g) => g.dispose());
  useSafeDispose(tieRodGeo, (g) => g.dispose());
  useSafeDispose(flowArrowGeo, (g) => g.dispose());
  useSafeDispose(heatRingGeo, (g) => g.dispose());
  useSafeDispose(baffleGeo, (g) => g.dispose());
  useSafeDispose(shellPathGeo, (g) => g.dispose());
  useSafeDispose(tubePathGeo, (g) => g.dispose());

  // Gauge dial textures (TI-201 & PI-201)
  const tiDialTex = useMemo(
    () =>
      createGaugeDialTexture(
        'TI-201',
        hxState.tHotOutC.toFixed(1),
        '°C',
        clamp01((hxState.tHotOutC - 20) / 110),
      ),
    [hxState.tHotOutC],
  );
  const piDialTex = useMemo(
    () =>
      createGaugeDialTexture(
        'PI-201',
        hxState.deltaPShellKPa.toFixed(1),
        'kPa',
        clamp01(hxState.deltaPShellKPa / 80),
      ),
    [hxState.deltaPShellKPa],
  );

  // Circular 30-degree triangular-pitch tube layout with clean horizontal pass lane for 2-pass service
  const spots = useMemo(() => {
    const out: Array<[number, number]> = [];
    const rows = Math.ceil(TUBE_FIELD_R / (TUBE_PITCH * 0.866));
    for (let r = -rows; r <= rows; r++) {
      const y = r * TUBE_PITCH * 0.866;
      if (hxState.tubePasses === 2 && Math.abs(y) < 0.017) continue;
      const off = r % 2 === 0 ? 0 : TUBE_PITCH / 2;
      const cols = Math.ceil((TUBE_FIELD_R + 0.02) / TUBE_PITCH);
      for (let c = -cols; c <= cols; c++) {
        const x = c * TUBE_PITCH + off;
        if (x * x + y * y <= TUBE_FIELD_R * TUBE_FIELD_R) out.push([x, y]);
      }
    }
    out.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    return out;
  }, [hxState.tubePasses]);

  // Declare all refs BEFORE any useLayoutEffect
  const frontBoltRef = useRef<THREE.InstancedMesh>(null);
  const rearBoltRef = useRef<THREE.InstancedMesh>(null);
  const tubeRef = useRef<THREE.InstancedMesh>(null);
  const scaleRef = useRef<THREE.InstancedMesh>(null);
  const plugRef = useRef<THREE.InstancedMesh>(null);
  const baffleRef = useRef<THREE.InstancedMesh>(null);
  const shellFlowRef = useRef<THREE.InstancedMesh>(null);
  const bypassFlowRef = useRef<THREE.InstancedMesh>(null);
  const tubeFlowRef = useRef<THREE.InstancedMesh>(null);
  const heatRingRef = useRef<THREE.InstancedMesh>(null);

  const boltsGroupRef = useRef<THREE.Group>(null);
  const headGroupRef = useRef<THREE.Group>(null);
  const shellGroupRef = useRef<THREE.Group>(null);
  const bundleGroupRef = useRef<THREE.Group>(null);

  const smoothExplodeRef = useRef(overlays.explode);
  const frameCountRef = useRef(0);
  const scratchObj = useMemo(() => new THREE.Object3D(), []);
  const scratchPt = useMemo(() => new THREE.Vector3(), []);
  const scratchTan = useMemo(() => new THREE.Vector3(), []);
  const scratchQuat = useMemo(() => new THREE.Quaternion(), []);
  const scratchColor = useMemo(() => new THREE.Color(), []);
  const flowPhaseRef = useRef(0);
  const tubePhaseRef = useRef(0);
  // Flow speeds and tube colours follow the solver through a short lag, so a
  // step change (a mission, a preset) reads as the exchanger settling, not a cut.
  const liveFlowRef = useRef({ vShell: hxState.vShellMs, vTube: hxState.vTubeMs });
  const tubeTargetRef = useRef({
    hot: hxState.axialTempsHot,
    cold: hxState.axialTempsCold,
    foul: hxState.foulingFactor,
  });
  useEffect(() => {
    tubeTargetRef.current.hot = hxState.axialTempsHot;
    tubeTargetRef.current.cold = hxState.axialTempsCold;
    tubeTargetRef.current.foul = hxState.foulingFactor;
  }, [hxState.axialTempsHot, hxState.axialTempsCold, hxState.foulingFactor]);
  const tubeLiveRef = useRef({
    hot: hxState.axialTempsHot.slice(),
    cold: hxState.axialTempsCold.slice(),
    foul: hxState.foulingFactor,
  });
  const paintTubesRef = useRef<() => void>(() => {});

  const axialTexRef = useRef<THREE.DataTexture | null>(null);
  const tubeMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const scaleMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useEffect(() => {
    return () => {
      axialTexRef.current?.dispose();
      axialTexRef.current = null;
      tubeMatRef.current?.dispose();
      tubeMatRef.current = null;
    };
  }, []);

  const focus = partFocus(highlightedPartId, selectedPartId, litPartIds);
  const ghostBundle = Boolean(overlays.ghost && focus.id && !focus.has('bundle'));
  useLayoutEffect(() => {
    if (!axialTexRef.current) {
      const initData = new Uint8Array(64 * 4);
      const tex = new THREE.DataTexture(initData, 1, 64, THREE.RGBAFormat);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      axialTexRef.current = tex;
    }
    if (!tubeMatRef.current) {
      tubeMatRef.current = new THREE.MeshStandardMaterial({
        map: axialTexRef.current,
        color: '#ffffff',
        metalness: 0.72,
        roughness: 0.3,
        envMapIntensity: 1.35,
      });
    }

    const tex = axialTexRef.current;
    const mat = tubeMatRef.current;
    const data = tex.image.data as Uint8Array;
    const rgb: [number, number, number] = [200, 123, 78];
    const paint = () => {
      const live = tubeLiveRef.current;
      const tempsHot = live.hot;
      const tempsCold = live.cold;
      const foulNorm = clamp01((live.foul - 0.00015) / 0.00145);

      for (let y = 0; y < 64; y++) {
        const zNorm = 1 - y / 63;
        if (colorMode === 'realistic') {
          rgb[0] = 198;
          rgb[1] = 122;
          rgb[2] = 74;
        } else if (colorMode === 'fouling') {
          rgb[0] = Math.round(76 + (186 - 76) * foulNorm);
          rgb[1] = Math.round(178 + (104 - 178) * foulNorm);
          rgb[2] = Math.round(132 + (42 - 132) * foulNorm);
        } else {
          const fIdx = zNorm * Math.max(1, tempsHot.length - 1);
          const i0 = Math.min(tempsHot.length - 1, Math.floor(fIdx));
          const i1 = Math.min(tempsHot.length - 1, i0 + 1);
          const frac = fIdx - i0;
          const th = (tempsHot[i0] ?? 100) * (1 - frac) + (tempsHot[i1] ?? 100) * frac;
          const tc = (tempsCold[i0] ?? 35) * (1 - frac) + (tempsCold[i1] ?? 35) * frac;
          sampleTempColor(0.55 * th + 0.45 * tc, rgb);
        }
        data[y * 4] = rgb[0];
        data[y * 4 + 1] = rgb[1];
        data[y * 4 + 2] = rgb[2];
        data[y * 4 + 3] = 255;
      }
      tex.needsUpdate = true;
      mat.roughness = colorMode === 'fouling' ? 0.55 + 0.25 * foulNorm : 0.28;
    };
    paintTubesRef.current = paint;
    paint();
    mat.metalness = colorMode === 'realistic' ? 0.86 : colorMode === 'fouling' ? 0.35 : 0.42;

    if (tubeRef.current) {
      tubeRef.current.material = ghostBundle ? mats.ghostSteel : mat;
    }
  }, [colorMode, ghostBundle, mats.ghostSteel]);

  // Populate instanced studs & tubes
  useLayoutEffect(() => {
    const mat4 = new THREE.Matrix4();

    if (frontBoltRef.current) {
      for (let i = 0; i < BOLT_N; i++) {
        const a = (i / BOLT_N) * Math.PI * 2;
        mat4.makeTranslation(Math.cos(a) * BOLT_RING_R, Math.sin(a) * BOLT_RING_R, 0);
        frontBoltRef.current.setMatrixAt(i, mat4);
      }
      frontBoltRef.current.instanceMatrix.needsUpdate = true;
    }

    if (rearBoltRef.current) {
      for (let i = 0; i < BOLT_N; i++) {
        const a = (i / BOLT_N) * Math.PI * 2;
        mat4.makeTranslation(Math.cos(a) * BOLT_RING_R, Math.sin(a) * BOLT_RING_R, 0);
        rearBoltRef.current.setMatrixAt(i, mat4);
      }
      rearBoltRef.current.instanceMatrix.needsUpdate = true;
    }

    if (tubeRef.current) {
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i];
        mat4.makeTranslation(x, AXIS_Y + y, 0);
        tubeRef.current.setMatrixAt(i, mat4);
      }
      tubeRef.current.count = spots.length;
      tubeRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [spots]);

  // Populate dynamic baffles, fouling sleeves, plugged tube stoppers & heat flux rings
  useLayoutEffect(() => {
    const foulNorm = clamp01((hxState.foulingFactor - 0.00018) / 0.00145);
    if (scaleMatRef.current) {
      scaleMatRef.current.opacity = 0.16 + 0.72 * foulNorm;
    }

    if (scaleRef.current) {
      const radial = 0.8 + 0.24 * foulNorm;
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i];
        scratchObj.position.set(x, AXIS_Y + y, 0);
        scratchObj.rotation.set(0, 0, 0);
        scratchObj.scale.set(radial, radial, 1);
        scratchObj.updateMatrix();
        scaleRef.current.setMatrixAt(i, scratchObj.matrix);
      }
      scaleRef.current.instanceMatrix.needsUpdate = true;
    }

    if (plugRef.current) {
      const nPlug = Math.min(
        spots.length,
        Math.round((spots.length * hxState.pluggedTubePct) / 100),
      );
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i];
        scratchObj.position.set(x, AXIS_Y + y, SHEET_Z + SHEET_T / 2 + 0.006);
        scratchObj.rotation.set(0, 0, 0);
        if (i < nPlug) scratchObj.scale.set(1, 1, 1);
        else scratchObj.scale.set(0, 0, 0);
        scratchObj.updateMatrix();
        plugRef.current.setMatrixAt(i, scratchObj.matrix);
      }
      plugRef.current.instanceMatrix.needsUpdate = true;
    }

    if (baffleRef.current) {
      const nb = Math.max(3, Math.min(MAX_BAFFLES, Math.round(hxState.baffleCount)));
      const cutScale = 1 - Math.max(0, hxState.baffleCutPct - 25) * 0.0055;
      const zSpan = BAFFLE_Z_HALF * 2;
      for (let i = 0; i < MAX_BAFFLES; i++) {
        if (i < nb) {
          const z = BAFFLE_Z_HALF - (i * zSpan) / Math.max(1, nb - 1);
          scratchObj.position.set(0, AXIS_Y, z);
          // Baffle 0 (closest to top N-1 inlet) opens at bottom (-Y); alternates thereafter
          scratchObj.rotation.set(0, 0, i % 2 === 0 ? Math.PI : 0);
          scratchObj.scale.set(1, cutScale, 1);
        } else {
          scratchObj.position.set(0, AXIS_Y, 0);
          scratchObj.rotation.set(0, 0, 0);
          scratchObj.scale.set(0, 0, 0);
        }
        scratchObj.updateMatrix();
        baffleRef.current.setMatrixAt(i, scratchObj.matrix);
      }
      baffleRef.current.instanceMatrix.needsUpdate = true;
    }

    if (heatRingRef.current) {
      const fNorms = hxState.axialFluxNorm;
      const cTmp = new THREE.Color();
      for (let i = 0; i < HEAT_RING_COUNT; i++) {
        const zFrac = (i + 0.5) / HEAT_RING_COUNT;
        const z = 0.84 - zFrac * 1.68;
        const fIdx = Math.min(fNorms.length - 1, Math.round(zFrac * (fNorms.length - 1)));
        const flux = fNorms[fIdx] ?? 0.5;
        const scale = 0.92 + 0.14 * flux;
        scratchObj.position.set(0, AXIS_Y, z);
        scratchObj.rotation.set(0, 0, 0);
        scratchObj.scale.set(scale, scale, 0.7 + 0.8 * flux);
        scratchObj.updateMatrix();
        heatRingRef.current.setMatrixAt(i, scratchObj.matrix);
        cTmp.setHSL(0.08 - 0.07 * flux, 0.9, 0.48 + 0.12 * flux);
        heatRingRef.current.setColorAt(i, cTmp);
      }
      heatRingRef.current.instanceMatrix.needsUpdate = true;
      if (heatRingRef.current.instanceColor) heatRingRef.current.instanceColor.needsUpdate = true;
    }
  }, [hxState, spots, scratchObj]);

  const activeHighlight = focus.id;

  const foulActive = hxState.foulingFactor > 0.00022;
  const plugActive = hxState.pluggedTubePct > 1.5;
  const flowActive = Boolean(overlays.flowPath);
  const nozzles = useMemo(() => nozzleLines(hxState.tubePasses), [hxState.tubePasses]);
  const heatActive = Boolean(overlays.heatPath);
  // Keep healthy baseline clean (Fbp ~ 0.31); trigger bypass streaks on wide-baffle / Autopsy faults
  const bypassActive = flowActive && hxState.bypassFraction > 0.38;

  const activeFlowN = lowPower ? 18 : MAX_FLOW_COUNT;
  const activeBypassN = lowPower ? 8 : MAX_BYPASS_COUNT;

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    frameCountRef.current += 1;
    // Frame 1 draws one of each overlay so its shader is ready before a student turns it on. A
    // preview (the home page hero) never turns them on, so it skips the extra draw calls.
    const isWarmup = frameCountRef.current === 1 && !preview;

    smoothExplodeRef.current = THREE.MathUtils.damp(
      smoothExplodeRef.current,
      overlays.explode,
      8.5,
      dt,
    );
    const { u1, u2, u3 } = computeTeardownFactors(smoothExplodeRef.current);

    if (easeState(tubeLiveRef.current, tubeTargetRef.current, TUBE_EASE, dt)) {
      paintTubesRef.current();
    }
    const liveFlow = liveFlowRef.current;
    liveFlow.vShell = approach(liveFlow.vShell, hxState.vShellMs, 0.6, dt);
    liveFlow.vTube = approach(liveFlow.vTube, hxState.vTubeMs, 0.6, dt);

    if (headGroupRef.current) {
      headGroupRef.current.position.set(0, AXIS_Y, HEAD_FLANGE_OUTER_Z + 0.38 * u1);
    }
    if (boltsGroupRef.current) {
      boltsGroupRef.current.position.set(0, AXIS_Y, SHEET_Z + 0.56 * u1);
    }
    if (shellGroupRef.current) {
      shellGroupRef.current.position.set(0, 0.62 * u2, 0);
    }
    if (bundleGroupRef.current) {
      bundleGroupRef.current.position.set(0, 0, 0.78 * u3);
    }

    const bundleVis =
      !overlays.isolate ||
      !selectedPartId ||
      selectedPartId === 'bundle' ||
      selectedPartId === 'tubesheet_front';

    if (scaleRef.current) {
      scaleRef.current.visible = isWarmup || (foulActive && bundleVis);
      scaleRef.current.count = isWarmup && !foulActive ? 1 : spots.length;
    }
    if (plugRef.current) {
      plugRef.current.visible = isWarmup || (plugActive && bundleVis);
      plugRef.current.count = isWarmup && !plugActive ? 1 : spots.length;
    }
    if (heatRingRef.current) {
      heatRingRef.current.visible = isWarmup || heatActive;
      heatRingRef.current.count = isWarmup && !heatActive ? 1 : HEAT_RING_COUNT;
    }
    if (shellFlowRef.current) {
      shellFlowRef.current.visible = isWarmup || flowActive;
      shellFlowRef.current.count = isWarmup && !flowActive ? 1 : activeFlowN;
    }
    if (tubeFlowRef.current) {
      tubeFlowRef.current.visible = isWarmup || flowActive;
      tubeFlowRef.current.count = isWarmup && !flowActive ? 1 : activeFlowN;
    }
    if (bypassFlowRef.current) {
      bypassFlowRef.current.visible = isWarmup || bypassActive;
      bypassFlowRef.current.count = isWarmup && !bypassActive ? 1 : activeBypassN;
    }

    if (!flowActive && !isWarmup) return;

    // Each side integrates its own phase: shell darts move with v_shell, tube darts with v_tube
    flowPhaseRef.current =
      (flowPhaseRef.current + dt * Math.max(0.25, liveFlow.vShell * 0.72)) % 1000;
    tubePhaseRef.current =
      (tubePhaseRef.current +
        dt * Math.max(0.25, liveFlow.vShell * 0.72) * Math.max(0.55, Math.min(2.2, liveFlow.vTube * 0.95))) %
      1000;
    const shellPhase = flowPhaseRef.current;
    const tubePhase = tubePhaseRef.current;
    const zPull = bundleGroupRef.current ? bundleGroupRef.current.position.z : 0;

    // 1) Shell-side hot serpentine cross-flow darts riding shellCurve through baffle windows
    if (shellFlowRef.current) {
      const count = isWarmup && !flowActive ? 1 : activeFlowN;
      for (let i = 0; i < count; i++) {
        const u = (shellPhase * 0.18 + i / activeFlowN) % 1;
        shellCurve.getPointAt(u, scratchPt);
        shellCurve.getTangentAt(u, scratchTan).normalize();
        scratchQuat.setFromUnitVectors(Z_PLUS, scratchTan);

        scratchObj.position.set(scratchPt.x, scratchPt.y, scratchPt.z + zPull * 0.35);
        scratchObj.quaternion.copy(scratchQuat);
        if (isWarmup && !flowActive) {
          scratchObj.scale.set(0, 0, 0);
        } else {
          scratchObj.scale.setScalar(1.7);
        }
        scratchObj.updateMatrix();
        shellFlowRef.current.setMatrixAt(i, scratchObj.matrix);
        scratchColor.setHSL(0.03 + 0.08 * u, 0.94, 0.56);
        shellFlowRef.current.setColorAt(i, scratchColor);
      }
      shellFlowRef.current.instanceMatrix.needsUpdate = true;
      if (shellFlowRef.current.instanceColor) {
        shellFlowRef.current.instanceColor.needsUpdate = true;
      }
    }

    // 1b) Bypass leak darts along perimeter gap when excessive bypass fault occurs
    if (bypassFlowRef.current && (bypassActive || isWarmup)) {
      const count = isWarmup && !bypassActive ? 1 : activeBypassN;
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        const t = (shellPhase * 0.42 + i / activeBypassN) % 1;
        const z = 0.92 - t * 1.84;
        scratchObj.position.set(side * (SHELL_R_IN - 0.028), AXIS_Y + 0.025 * Math.sin(t * 6), z);
        scratchQuat.setFromUnitVectors(Z_PLUS, Z_MINUS);
        scratchObj.quaternion.copy(scratchQuat);
        if (isWarmup && !bypassActive) {
          scratchObj.scale.set(0, 0, 0);
        } else {
          scratchObj.scale.set(0.85, 0.85, 1.1);
        }
        scratchObj.updateMatrix();
        bypassFlowRef.current.setMatrixAt(i, scratchObj.matrix);
      }
      bypassFlowRef.current.instanceMatrix.needsUpdate = true;
    }

    // 2) Tube-side cooling water darts following exact 2-pass U-turn or 1-pass streamline
    if (tubeFlowRef.current) {
      const count = isWarmup && !flowActive ? 1 : activeFlowN;
      for (let i = 0; i < count; i++) {
        const u = (tubePhase * 0.2 + i / activeFlowN) % 1;
        tubeCurve.getPointAt(u, scratchPt);
        tubeCurve.getTangentAt(u, scratchTan).normalize();
        scratchQuat.setFromUnitVectors(Z_PLUS, scratchTan);

        scratchObj.position.set(scratchPt.x, scratchPt.y, scratchPt.z + zPull * 0.5);
        scratchObj.quaternion.copy(scratchQuat);
        if (isWarmup && !flowActive) {
          scratchObj.scale.set(0, 0, 0);
        } else {
          scratchObj.scale.setScalar(1.5);
        }
        scratchObj.updateMatrix();
        tubeFlowRef.current.setMatrixAt(i, scratchObj.matrix);
        scratchColor.setHSL(0.58 - 0.07 * u, 0.92, 0.54 + 0.08 * u);
        tubeFlowRef.current.setColorAt(i, scratchColor);
      }
      tubeFlowRef.current.instanceMatrix.needsUpdate = true;
      if (tubeFlowRef.current.instanceColor) {
        tubeFlowRef.current.instanceColor.needsUpdate = true;
      }
    }
  });

  // Contextual soft ghosting & solo isolation helpers
  const isPartGhosted = (partId: string): boolean => {
    if (!overlays.ghost || !focus.id) return false;
    return !focus.has(partId);
  };
  const isPartVisible = (partId: string): boolean => {
    if (!overlays.isolate || !focus.id) return true;
    return focus.has(partId);
  };
  const pickMat = <
    K extends keyof Omit<
      ReturnType<typeof createIndustrialMaterialSet>,
      'dispose' | 'flowStreakTex'
    >,
  >(
    partId: string,
    key: K,
  ): ReturnType<typeof createIndustrialMaterialSet>[K] =>
    (isPartGhosted(partId)
      ? ghostMats[key]
      : overlays.ghost && focus.has(partId)
        ? lit.of(mats[key])
        : mats[key]) as ReturnType<
      typeof createIndustrialMaterialSet
    >[K];

  const partBind = (id: string, label: string) => {
    if (preview) return {};
    return {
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
    };
  };

  const tieRodOffsets: Array<[number, number]> = [
    [0.19, 0.19],
    [-0.19, 0.19],
    [-0.19, -0.19],
    [0.19, -0.19],
  ];

  return (
    <group name="heat_exchanger_e100">
      {/* Two Grounded Cradle Saddles anchored at y = 0 */}
      <group
        name="saddles"
        visible={isPartVisible('saddles')}
        {...partBind('saddles', 'SUP-1 · Cradle Saddles')}
      >
        <SaddleAssembly mat={pickMat('saddles', 'castIron')} z={0.58} />
        <SaddleAssembly mat={pickMat('saddles', 'castIron')} z={-0.58} />
      </group>

      {/* Continuous Shell Barrel + Mating Flanges + Counter-Current Nozzles + Gauges (Stage 2 lifts +Y) */}
      <group ref={shellGroupRef}>
        <group
          name="shell"
          visible={isPartVisible('shell')}
          {...partBind('shell', 'E-100 · Carbon Steel Shell')}
        >
          {mode === 'assembled' && (
            <mesh
              name="shell_barrel_closed"
              geometry={shellClosedGeo}
              material={pickMat('shell', 'stainlessShell')}
              position={[0, AXIS_Y, 0]}
              castShadow
              receiveShadow
            />
          )}
          {mode === 'cutaway' && (
            <mesh
              name="shell_barrel_cutaway"
              geometry={shellCutawayGeo}
              material={pickMat('shell', 'stainlessCutInner')}
              position={[0, AXIS_Y, 0]}
              castShadow
              receiveShadow
            />
          )}
          {mode === 'glass' && (
            <mesh
              name="shell_barrel_glass"
              geometry={shellGlassGeo}
              material={mats.glassShell}
              position={[0, AXIS_Y, 0]}
              renderOrder={5}
            />
          )}

          {/* Front & rear welded shell flanges mating flush against tubesheet gaskets */}
          <mesh
            geometry={flangeGeo}
            material={pickMat('shell', 'flangeSteel')}
            position={[0, AXIS_Y, SHELL_FLANGE_Z]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={flangeGeo}
            material={pickMat('shell', 'flangeSteel')}
            position={[0, AXIS_Y, -SHELL_FLANGE_Z]}
            castShadow
            receiveShadow
          />

          {/* Circumferential reinforcing weld rings (clipped cleanly in cutaway view) */}
          {[-0.42, 0.42].map((z, idx) => (
            <mesh
              key={`${mode}-${idx}`}
              position={[0, AXIS_Y, z]}
              rotation={[
                0,
                0,
                mode === 'cutaway' ? THREE.MathUtils.degToRad(CUT_START_DEG) : 0,
              ]}
              material={pickMat('shell', 'flangeSteel')}
              castShadow
            >
              <torusGeometry
                args={[
                  SHELL_R_OUT + 0.006,
                  0.009,
                  10,
                  48,
                  mode === 'cutaway'
                    ? THREE.MathUtils.degToRad(CUT_END_DEG - CUT_START_DEG)
                    : Math.PI * 2,
                ]}
              />
            </mesh>
          ))}

          {/* Brass ASME Nameplate mounted on upper-back-left side */}
          <mesh
            material={pickMat('shell', 'brass')}
            position={[-SHELL_R_OUT - 0.005, AXIS_Y + 0.02, -0.1]}
            raycast={NO_RAYCAST}
          >
            <boxGeometry args={[0.008, 0.095, 0.16]} />
          </mesh>
        </group>

        {/* N-1 Hot Toluene Shell Inlet Nozzle (Top-Front for Counter-Current Service) */}
        <group
          name="shell_inlet"
          visible={isPartVisible('shell_inlet')}
          {...partBind('shell_inlet', 'N-1 · Hot Toluene Inlet')}
        >
          <NozzleAssembly
            mat={pickMat('shell_inlet', 'steamAmber')}
            flangeMat={pickMat('shell_inlet', 'flangeSteel')}
            z={0.92}
            baseY={AXIS_Y + SHELL_R_OUT}
            up
            body={0.17}
          />
        </group>

        {/* N-2 Cooled Toluene Shell Outlet Nozzle (Bottom-Rear for Counter-Current Service) */}
        <group
          name="shell_outlet"
          visible={isPartVisible('shell_outlet')}
          {...partBind('shell_outlet', 'N-2 · Cooled Toluene Outlet')}
        >
          <NozzleAssembly
            mat={pickMat('shell_outlet', 'feedGreen')}
            flangeMat={pickMat('shell_outlet', 'flangeSteel')}
            z={-0.92}
            baseY={AXIS_Y - SHELL_R_OUT}
            up={false}
            body={0.13}
          />
        </group>

        {/* TI-201 Shell Outlet Thermometer (mounted cleanly on intact top-back arc) */}
        <group
          name="ti_201"
          visible={isPartVisible('ti_201')}
          {...partBind('ti_201', 'TI-201 · Outlet Temp')}
        >
          <GaugeIndicator
            pos={[0.075, AXIS_Y + 0.39, -0.62]}
            stemMat={pickMat('ti_201', 'flangeSteel')}
            bezelMat={pickMat('ti_201', 'chromeBezel')}
            dialTex={tiDialTex}
          />
        </group>

        {/* PI-201 Shell ΔP Gauge */}
        <group
          name="pi_201"
          visible={isPartVisible('pi_201')}
          {...partBind('pi_201', 'PI-201 · Shell ΔP Gauge')}
        >
          <GaugeIndicator
            pos={[0.075, AXIS_Y + 0.39, 0.62]}
            stemMat={pickMat('pi_201', 'flangeSteel')}
            bezelMat={pickMat('pi_201', 'chromeBezel')}
            dialTex={piDialTex}
          />
        </group>
      </group>

      {/* Core Pull-Through Internals: Thick Sandwiched Tubesheets, Circular Bundle, Baffles & Tie Rods */}
      <group ref={bundleGroupRef}>
        {/* Thick Front Tubesheet sandwiched flush between Shell Flange and Channel Head Flange */}
        <group
          name="tubesheet_front"
          visible={isPartVisible('tubesheet_front')}
          {...partBind('tubesheet_front', 'TS-1 · Front Tubesheet')}
        >
          <mesh
            geometry={sheetGeo}
            material={pickMat('tubesheet_front', 'flangeSteel')}
            position={[0, AXIS_Y, SHEET_Z]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={gasketGeo}
            material={pickMat('tubesheet_front', 'gasketDark')}
            position={[0, AXIS_Y, GASKET1_Z]}
          />
        </group>

        {/* Thick Rear Tubesheet sandwiched flush between Shell Flange and Rear Bonnet Flange */}
        <group
          name="tubesheet_rear"
          visible={isPartVisible('tubesheet_rear')}
          {...partBind('tubesheet_rear', 'TS-2 · Floating Tubesheet')}
        >
          <mesh
            geometry={sheetGeo}
            material={pickMat('tubesheet_rear', 'flangeSteel')}
            position={[0, AXIS_Y, -SHEET_Z]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={gasketGeo}
            material={pickMat('tubesheet_rear', 'gasketDark')}
            position={[0, AXIS_Y, -GASKET1_Z]}
          />
        </group>

        {/* Circular 30° Triangular-Pitch Copper Tube Bundle */}
        <group
          name="tube_bundle"
          visible={isPartVisible('bundle')}
          {...partBind('bundle', 'C12200 · Copper Tube Bundle')}
        >
          <instancedMesh
            ref={tubeRef}
            args={[tubeGeo, undefined, spots.length]}
            frustumCulled={false}
            castShadow
            receiveShadow
          />
          {tieRodOffsets.map(([tx, ty], idx) => (
            <mesh
              key={idx}
              geometry={tieRodGeo}
              material={pickMat('bundle', 'flangeSteel')}
              position={[tx, AXIS_Y + ty, 0]}
              raycast={NO_RAYCAST}
            />
          ))}
        </group>

        {/* Pre-warmed Fouling Mineral Crust Sleeves */}
        <instancedMesh
          ref={scaleRef}
          args={[scaleGeo, undefined, spots.length]}
          frustumCulled={false}
          raycast={NO_RAYCAST}
          visible={false}
        >
          <meshStandardMaterial
            ref={scaleMatRef}
            color="#9e6b3b"
            roughness={0.92}
            metalness={0.05}
            transparent
            opacity={0.82}
          />
        </instancedMesh>

        {/* Pre-warmed Plugged Tube Stoppers on Front Tubesheet */}
        <instancedMesh
          ref={plugRef}
          args={[plugGeo, plugMat, spots.length]}
          frustumCulled={false}
          raycast={NO_RAYCAST}
          visible={false}
        />

        {/* Segmental Alternating Top/Bottom Baffles */}
        <group
          name="baffles"
          visible={isPartVisible('baffles')}
          {...partBind('baffles', 'Segmental Cross-Flow Baffles')}
        >
          <instancedMesh
            ref={baffleRef}
            // The material must stay out of args: a new one there rebuilds the mesh and loses every position.
            args={[baffleGeo, undefined, MAX_BAFFLES]}
            material={pickMat('baffles', 'flangeSteel')}
            frustumCulled={false}
            castShadow
            receiveShadow
          />
        </group>
      </group>

      {/* Rear Return / Floating Bonnet Sandwiched Flush Against Rear Tubesheet */}
      <group name="rear_head_assembly" position={[0, AXIS_Y, -HEAD_FLANGE_OUTER_Z]}>
        <group
          name="rear_head"
          visible={isPartVisible('rear_head')}
          {...partBind('rear_head', 'HEAD-S · Rear Floating Bonnet')}
        >
          <mesh
            geometry={gasketGeo}
            material={pickMat('rear_head', 'gasketDark')}
            position={[0, 0, HEAD_FLANGE_OUTER_Z - GASKET2_Z]}
          />
          <mesh
            geometry={flangeGeo}
            material={pickMat('rear_head', 'flangeSteel')}
            position={[0, 0, FLANGE_T / 2]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={rearHeadGeo}
            material={pickMat('rear_head', 'stainlessShell')}
            position={[0, 0, REAR_HEAD_Z]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={rearDishGeo}
            material={pickMat('rear_head', 'stainlessShell')}
            position={[0, 0, -REAR_HEAD_LEN]}
            castShadow
            receiveShadow
          />
        </group>

        {/* Rear M24 Flange Studs clamping rear flange sandwich */}
        <group
          name="rear_bolts"
          position={[0, 0, HEAD_FLANGE_OUTER_Z - SHEET_Z]}
          visible={isPartVisible('bolts')}
          {...partBind('bolts', 'STUD · Alloy Flange Studs')}
        >
          <instancedMesh
            ref={rearBoltRef}
            args={[boltGeo, undefined, BOLT_N]} material={pickMat('bolts', 'boltSteel')}
            frustumCulled={false}
            castShadow
          />
        </group>
      </group>

      {/* Optional 1-Pass Top-Rear Cooling Water Outlet */}
      {hxState.tubePasses === 1 && (
        <group
          name="tube_outlet"
          visible={isPartVisible('tube_outlet')}
          {...partBind('tube_outlet', 'N-4 · Cooling Water Outlet')}
        >
          <NozzleAssembly
            mat={pickMat('tube_outlet', 'cwBlue')}
            flangeMat={pickMat('tube_outlet', 'flangeSteel')}
            z={-(HEAD_FLANGE_OUTER_Z + REAR_HEAD_LEN * 0.5)}
            baseY={AXIS_Y + SHELL_R_OUT}
            up
            body={0.12}
          />
        </group>
      )}

      {/* Stage 1 Teardown Front Bolted Channel Head (Flange + Barrel + Partition Plate + Dished Cap + Nozzles) */}
      <group ref={headGroupRef} name="channel_head" position={[0, AXIS_Y, HEAD_FLANGE_OUTER_Z]}>
        <group
          name="bonnet"
          visible={isPartVisible('bonnet')}
          {...partBind('bonnet', 'HEAD-A · Front Channel Bonnet')}
        >
          <mesh
            geometry={gasketGeo}
            material={pickMat('bonnet', 'gasketDark')}
            position={[0, 0, -(HEAD_FLANGE_OUTER_Z - GASKET2_Z)]}
          />
          <mesh
            geometry={flangeGeo}
            material={pickMat('bonnet', 'flangeSteel')}
            position={[0, 0, -FLANGE_T / 2]}
            castShadow
            receiveShadow
          />
          {mode === 'cutaway' && (
            <mesh
              geometry={frontHeadCutGeo}
              material={pickMat('bonnet', 'stainlessCutInner')}
              position={[0, 0, FRONT_HEAD_Z]}
              castShadow
              receiveShadow
            />
          )}
          {mode === 'glass' && (
            <mesh
              geometry={frontHeadGlassGeo}
              material={mats.glassShell}
              position={[0, 0, FRONT_HEAD_Z]}
              renderOrder={5}
            />
          )}
          {mode === 'assembled' && (
            <mesh
              geometry={frontHeadClosedGeo}
              material={pickMat('bonnet', 'stainlessShell')}
              position={[0, 0, FRONT_HEAD_Z]}
              castShadow
              receiveShadow
            />
          )}
          <mesh
            geometry={frontDishGeo}
            material={pickMat('bonnet', 'stainlessShell')}
            position={[0, 0, FRONT_HEAD_LEN]}
            castShadow
            receiveShadow
          />

          {/* Horizontal pass-partition plate inside front channel head seated flush against tubesheet */}
          <mesh
            name="pass_partition_plate"
            visible={hxState.tubePasses === 2}
            material={pickMat('bonnet', 'stainlessMachinedRim')}
            position={[0, 0, (FRONT_HEAD_LEN - (HEAD_FLANGE_OUTER_Z - (SHEET_Z + SHEET_T / 2))) / 2]}
            raycast={NO_RAYCAST}
          >
            <boxGeometry
              args={[
                CHANNEL_R_IN * 1.96,
                0.018,
                FRONT_HEAD_LEN + (HEAD_FLANGE_OUTER_Z - (SHEET_Z + SHEET_T / 2)),
              ]}
            />
          </mesh>
        </group>

        {/* N-3 Cooling Water Bottom-Front Inlet Nozzle */}
        <group
          name="tube_inlet"
          visible={isPartVisible('tube_inlet')}
          {...partBind('tube_inlet', 'N-3 · Cooling Water Inlet')}
        >
          <NozzleAssembly
            mat={pickMat('tube_inlet', 'cwBlue')}
            flangeMat={pickMat('tube_inlet', 'flangeSteel')}
            z={FRONT_HEAD_Z}
            baseY={-CHANNEL_R_OUT}
            up={false}
            body={0.12}
          />
        </group>

        {/* N-4 Cooling Water Top-Front Outlet Nozzle (2-Pass Service) */}
        {hxState.tubePasses === 2 && (
          <group
            name="tube_outlet"
            visible={isPartVisible('tube_outlet')}
            {...partBind('tube_outlet', 'N-4 · Cooling Water Outlet')}
          >
            <NozzleAssembly
              mat={pickMat('tube_outlet', 'cwBlue')}
              flangeMat={pickMat('tube_outlet', 'flangeSteel')}
              z={FRONT_HEAD_Z}
              baseY={CHANNEL_R_OUT}
              up
              body={0.12}
            />
          </group>
        )}
      </group>

      {/* Stage 1 Front Fastener Studs Group (unthreads forward cleanly from sandwich) */}
      <group
        ref={boltsGroupRef}
        name="flange_bolts"
        position={[0, AXIS_Y, SHEET_Z]}
        visible={isPartVisible('bolts')}
        {...partBind('bolts', 'STUD · 18× M24 Flange Studs')}
      >
        <instancedMesh
          ref={frontBoltRef}
          args={[boltGeo, undefined, BOLT_N]} material={pickMat('bolts', 'boltSteel')}
          frustumCulled={false}
          castShadow
        />
      </group>

      {/* Guide streamline ribbons for serpentine shell cross-flow & 2-pass cooling water */}
      <mesh
        geometry={shellPathGeo}
        material={shellGuideMat}
        visible={flowActive}
        frustumCulled={false}
        raycast={NO_RAYCAST}
      />
      <mesh
        geometry={tubePathGeo}
        material={tubeGuideMat}
        visible={flowActive}
        frustumCulled={false}
        raycast={NO_RAYCAST}
      />

      {/* Pre-warmed Directional Spline FLOW Darts + HEAT Flux Rings (frustumCulled={false} prevents close-zoom vanishing) */}
      <instancedMesh
        ref={shellFlowRef}
        args={[flowArrowGeo, shellFlowMat, MAX_FLOW_COUNT]}
        frustumCulled={false}
        raycast={NO_RAYCAST}
        visible={false}
      />
      <instancedMesh
        ref={bypassFlowRef}
        args={[flowArrowGeo, bypassFlowMat, MAX_BYPASS_COUNT]}
        frustumCulled={false}
        raycast={NO_RAYCAST}
        visible={false}
      />
      <instancedMesh
        ref={tubeFlowRef}
        args={[flowArrowGeo, tubeFlowMat, MAX_FLOW_COUNT]}
        frustumCulled={false}
        raycast={NO_RAYCAST}
        visible={false}
      />
      <instancedMesh
        ref={heatRingRef}
        args={[heatRingGeo, heatRingMat, HEAT_RING_COUNT]}
        frustumCulled={false}
        raycast={NO_RAYCAST}
        visible={false}
      />

      {!inPlant && (
        <FlowArrows
          lines={nozzles}
          on={flowActive && overlays.explode < 0.02 && !overlays.isolate && !(overlays.ghost && focus.id)}
          spacing={0.36}
          read={(i, out) => {
            const { id } = nozzles[i];
            // Twice the shell's or the tubes' own speed: a nozzle is narrower than what it feeds.
            const v = id === 'hot_in' || id === 'hot_out' ? hxState.vShellMs * 0.8 : hxState.vTubeMs * 0.4;
            out.speed = v > 0.01 ? Math.min(1.4, Math.max(0.12, v)) : 0;
            out.color = id === 'hot_in' ? FLOW_COLORS.hot : id === 'hot_out' ? FLOW_COLORS.warm : id === 'water_in' ? FLOW_COLORS.waterIn : FLOW_COLORS.waterOut;
          }}
        />
      )}

      {/* Animated Spatial Selection Ring */}
      <LiveHxSelectionRing
        activeId={activeHighlight}
        smoothExplodeRef={smoothExplodeRef}
        tubePasses={hxState.tubePasses}
      />
    </group>
  );
}
