'use client';

/**
 * V-102 vacuum flash drum: a vertical drum on a fire-proofed skirt, built the way a fabricator
 * would: 2:1 ellipsoidal heads, an 8" feed nozzle onto a vane inlet device, a 150 mm knitted
 * mesh pad under the vapour nozzle, a vortex breaker over the liquid outlet, a level bridle with
 * a magnetic gauge, a manway with davit, a top platform with caged ladder, PSV-105 and PT-105 on
 * the top head, and the E-106 / VP-106 vacuum package that PIC-105 throttles to.
 *
 * Still parts are merged per material and cached, so the static batcher folds them into a few
 * draw calls. The moving parts read the solved state: the liquid and froth heights, the gauge
 * flags, the valve stems, and (inside the cutaway) droplets lifted towards the mesh pad, the
 * spray off the inlet vanes and the vapour rising to the outlet, all at speeds that follow the
 * solver's vapour velocity and entrainment.
 */

import { memo, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import {
  BRIDLE_HI_Y,
  BRIDLE_LO_Y,
  BRIDLE_RADIUS,
  BRIDLE_YAW,
  BTL_Y,
  E106_INLET_Y,
  E106_R,
  E106_Y,
  HEAD_BOTTOM_Y,
  HEAD_D,
  HEAD_TOP_Y,
  INLET_FLANGE_X,
  INLET_NECK_R,
  INLET_Y,
  LAB_FV300_AT,
  LAB_FV300_BLOCK_A,
  LAB_FV300_BLOCK_B,
  LAB_LV105_AT,
  LAB_LV105_BLOCK_A,
  LAB_LV105_BLOCK_B,
  LAB_P101_ORIGIN,
  LAB_S3_POINTS,
  LAB_S7D_POINTS,
  LAB_S7D_R,
  LAB_S7_POINTS,
  LADDER_YAW,
  LIQUID_FLANGE_Y,
  LIQUID_R,
  MANWAY_Y,
  MANWAY_YAW,
  MESH_BOTTOM_Y,
  MESH_TOP_Y,
  PAD_R,
  PAD_TOP_Y,
  PI_Y,
  PI_YAW,
  PKG_X,
  PLATFORM_R,
  PLATFORM_Y,
  PLATFORM_YAW,
  polar,
  PSV_AT,
  PT_AT,
  PV105_LOCAL_AT,
  S3_R,
  s6Spec,
  SHELL_R,
  SHELL_RO,
  TI_Y,
  TI_YAW,
  topHeadY,
  TTL_Y,
  FLASH_TEARDOWN,
  VAPOUR_FLANGE_Y,
  VAPOUR_R,
} from '@/lib/flash/layout';
import { V102 } from '@/lib/flash/solver';
import { bypassedFlash3dState } from '@/lib/flash/state3d';
import { mergeStaticParts, type MergePart } from '@/lib/three/geometryMerge';
import { createGhostMaterialSet, createIndustrialMaterialSet, type IndustrialMaterialSet } from '@/lib/three/pbr';
import { HandwheelValve, PressureGauge } from '@/lib/three/pipeBuilder';
import { controlValveLength, gateValveLength, getPipingMaterials, type V3 } from '@/lib/three/pipingKit';
import type { StageProbeHit } from '@/lib/three/probe';
import { computeTeardownFactors } from '@/lib/three/spatialRegistry';
import {
  type ColorMode3D,
  DEFAULT_OVERLAYS_3D,
  type Flash3dState,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import { LitMaterials } from '@/lib/three/litMaterials';
import { partFocus } from '@/lib/three/partFocus';
import { createFrothMaterial, createVapourMaterial, trayActiveGeometry, vapourGeometry } from '@/lib/three/trayShaders';
import { useSafeDispose } from '@/lib/three/useDispose';
import { FLOW_COLORS, flowLine, heatColor, shownSpeed } from '@/lib/three/flowLines';
import { FlowArrows } from './FlowArrows';
import { ControlValve, PipeLine } from './Piping';
import { getEndSuctionPumpGeos } from './TankFarm';

const NO_RAYCAST = () => null;
const UP = new THREE.Vector3(0, 1, 0);
const SEG = 40;
/** Cutaway window: 110° centred on +Z (the camera side). */
const CUT_HALF = (55 * Math.PI) / 180;


function radialQuat(yaw: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)));
}

class ArcCurve extends THREE.Curve<THREE.Vector3> {
  constructor(
    private r: number,
    private y: number,
    private yaw0: number,
    private yaw1: number,
  ) {
    super();
  }
  getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const a = this.yaw0 + (this.yaw1 - this.yaw0) * t;
    return target.set(this.r * Math.sin(a), this.y, this.r * Math.cos(a));
  }
}

function arcTube(r: number, tube: number, y: number, yaw0: number, yaw1: number, segs = 32): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new ArcCurve(r, y, yaw0, yaw1), segs, tube, 5, false);
}

/**
 * Half of a 2:1 ellipsoidal head as a lathe, optionally with the cutaway window left out.
 * `up` = the top head (dome up), otherwise the bottom head (dome down).
 */
function headGeometry(up: boolean, cut: boolean): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * (Math.PI / 2);
    pts.push(new THREE.Vector2(SHELL_RO * Math.cos(t), HEAD_D * Math.sin(t)));
  }
  if (!up) pts.forEach((p) => (p.y = -p.y));
  if (!up) pts.reverse();
  const phi0 = cut ? CUT_HALF : 0;
  const phiLen = cut ? Math.PI * 2 - 2 * CUT_HALF : Math.PI * 2;
  // Lathe sweeps from +Z toward +X with phiStart measured the same way as our compass yaw.
  const g = new THREE.LatheGeometry(pts, SEG, phi0, phiLen);
  return g;
}

/** A unit-height column (y 0 to 1) with a top disc and no bottom, for liquids scaled to a level. */
function openBottomColumn(r: number): THREE.BufferGeometry {
  return mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(r, r, 1, SEG, 1, true), position: [0, 0.5, 0] },
    { geometry: new THREE.CircleGeometry(r, SEG), position: [0, 1, 0], rotation: [-Math.PI / 2, 0, 0] },
  ]);
}

function cylinderOpen(r: number, y0: number, y1: number, cut: boolean): MergePart {
  return {
    geometry: cut
      ? new THREE.CylinderGeometry(r, r, y1 - y0, SEG, 1, true, CUT_HALF, Math.PI * 2 - 2 * CUT_HALF)
      : new THREE.CylinderGeometry(r, r, y1 - y0, SEG, 1, true),
    position: [0, (y0 + y1) / 2, 0],
  };
}

// ---------------------------------------------------------------------------------------------
// Materials owned by the drum (module cached per theme so the plant and the lab share them)
// ---------------------------------------------------------------------------------------------

interface DrumMaterials {
  paint: THREE.MeshStandardMaterial;
  paintCut: THREE.MeshStandardMaterial;
  fireproof: THREE.MeshStandardMaterial;
  mesh: THREE.MeshStandardMaterial;
  liquid: THREE.MeshStandardMaterial;
  droplet: THREE.MeshStandardMaterial;
  vapourSpace: THREE.MeshStandardMaterial;
  flagOn: THREE.MeshStandardMaterial;
  flagOff: THREE.MeshStandardMaterial;
  inner: THREE.MeshStandardMaterial;
}

const _drumMats: Partial<Record<'dark' | 'light', DrumMaterials>> = {};

function getDrumMaterials(dark: boolean): DrumMaterials {
  const key = dark ? 'dark' : 'light';
  const hit = _drumMats[key];
  if (hit) return hit;
  const paint = new THREE.MeshStandardMaterial({ color: dark ? '#aeb5b9' : '#c4cacd', roughness: 0.52, metalness: 0.28 });
  const paintCut = paint.clone();
  paintCut.side = THREE.DoubleSide;
  const set: DrumMaterials = {
    paint,
    paintCut,
    // Skirt fireproofing: sprayed cementitious coating, rough and pale.
    fireproof: new THREE.MeshStandardMaterial({ color: dark ? '#8e908a' : '#a9aaa3', roughness: 0.96, metalness: 0 }),
    mesh: new THREE.MeshStandardMaterial({ color: '#9aa3ab', roughness: 0.75, metalness: 0.6 }),
    liquid: new THREE.MeshStandardMaterial({ color: '#6d9f86', roughness: 0.14, metalness: 0.05, transparent: true, opacity: 0.84 }),
    droplet: new THREE.MeshStandardMaterial({ color: '#9fd3be', roughness: 0.2, metalness: 0.05, emissive: '#2f6f55', emissiveIntensity: 0.35 }),
    vapourSpace: new THREE.MeshStandardMaterial({ color: '#22c55e', roughness: 0.6, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
    flagOn: new THREE.MeshStandardMaterial({ color: '#e8590c', roughness: 0.5, metalness: 0.05 }),
    flagOff: new THREE.MeshStandardMaterial({ color: '#eceeed', roughness: 0.55, metalness: 0.05 }),
    inner: new THREE.MeshStandardMaterial({ color: dark ? '#5d6468' : '#7d8589', roughness: 0.6, metalness: 0.35, side: THREE.BackSide }),
  };
  _drumMats[key] = set;
  return set;
}

// ---------------------------------------------------------------------------------------------
// Drum geometry (drum frame), cached
// ---------------------------------------------------------------------------------------------

interface DrumGeos {
  pad: THREE.BufferGeometry;
  skirt: THREE.BufferGeometry;
  baseRing: THREE.BufferGeometry;
  shell: THREE.BufferGeometry;
  shellCut: THREE.BufferGeometry;
  shellInner: THREE.BufferGeometry;
  topHead: THREE.BufferGeometry;
  topHeadCut: THREE.BufferGeometry;
  bottomHead: THREE.BufferGeometry;
  bottomHeadCut: THREE.BufferGeometry;
  nozzles: THREE.BufferGeometry;
  topNozzles: THREE.BufferGeometry;
  flanges: THREE.BufferGeometry;
  topFlanges: THREE.BufferGeometry;
  bolts: THREE.BufferGeometry;
  platform: THREE.BufferGeometry;
  ladder: THREE.BufferGeometry;
  bridle: THREE.BufferGeometry;
  flagBack: THREE.BufferGeometry;
  flagUnit: THREE.BufferGeometry;
  flagPos: [number, number, number];
  flagQuat: THREE.Quaternion;
  vaneDevice: THREE.BufferGeometry;
  meshPad: THREE.BufferGeometry;
  meshGrid: THREE.BufferGeometry;
  vortexBreaker: THREE.BufferGeometry;
  psv: THREE.BufferGeometry;
  pt: THREE.BufferGeometry;
  liquidHead: THREE.BufferGeometry;
  liquidUnit: THREE.BufferGeometry;
  vapourColumn: THREE.BufferGeometry;
}

let _drumGeos: DrumGeos | null = null;

function getDrumGeos(): DrumGeos {
  if (_drumGeos) return _drumGeos;

  // Octagonal concrete pedestal.
  const pad = mergeStaticParts([{ geometry: new THREE.CylinderGeometry(PAD_R, PAD_R + 0.04, PAD_TOP_Y, 8), position: [0, PAD_TOP_Y / 2, 0], rotation: [0, Math.PI / 8, 0] }]);

  // Skirt, fire-proofed outside, with an access opening and the liquid line's opening on +X.
  const skirtH = BTL_Y - PAD_TOP_Y;
  const skirt = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(SHELL_RO + 0.035, SHELL_RO + 0.05, skirtH, SEG, 1, true), position: [0, PAD_TOP_Y + skirtH / 2, 0] },
    // Access opening frame (18") at the back, the pipe opening sleeve on +X.
    { geometry: new THREE.TorusGeometry(0.24, 0.03, 8, 24), position: polar(Math.PI, SHELL_RO + 0.05, PAD_TOP_Y + 0.62) },
    { geometry: new THREE.CylinderGeometry(0.1, 0.1, 0.12, 16), position: polar(Math.PI / 2, SHELL_RO + 0.04, 0.5715), quaternion: radialQuat(Math.PI / 2) },
  ]);
  const baseRing = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(SHELL_RO + 0.16, SHELL_RO + 0.16, 0.03, SEG), position: [0, PAD_TOP_Y + 0.015, 0] },
    // Anchor chairs and bolts.
    ...Array.from({ length: 8 }, (_, i): MergePart[] => {
      const yaw = (i / 8) * Math.PI * 2 + Math.PI / 8;
      return [
        { geometry: new THREE.BoxGeometry(0.12, 0.16, 0.02), position: polar(yaw, SHELL_RO + 0.1, PAD_TOP_Y + 0.11), quaternion: new THREE.Quaternion().setFromAxisAngle(UP, yaw) },
        { geometry: new THREE.CylinderGeometry(0.016, 0.016, 0.12, 8), position: polar(yaw, SHELL_RO + 0.11, PAD_TOP_Y + 0.06) },
      ];
    }).flat(),
  ]);

  const shell = mergeStaticParts([
    cylinderOpen(SHELL_RO, BTL_Y, TTL_Y, false),
    // Girth seams and the tangent-line welds.
    { geometry: arcTube(SHELL_RO + 0.002, 0.006, BTL_Y + 1.5, 0, Math.PI * 2, 48) },
    { geometry: arcTube(SHELL_RO + 0.002, 0.006, BTL_Y, 0, Math.PI * 2, 48) },
    { geometry: arcTube(SHELL_RO + 0.002, 0.006, TTL_Y, 0, Math.PI * 2, 48) },
  ]);
  const shellCut = mergeStaticParts([
    cylinderOpen(SHELL_RO, BTL_Y, TTL_Y, true),
    { geometry: arcTube(SHELL_RO + 0.002, 0.006, BTL_Y + 1.5, CUT_HALF, Math.PI * 2 - CUT_HALF, 40) },
    { geometry: arcTube(SHELL_RO + 0.002, 0.006, BTL_Y, CUT_HALF, Math.PI * 2 - CUT_HALF, 40) },
    { geometry: arcTube(SHELL_RO + 0.002, 0.006, TTL_Y, CUT_HALF, Math.PI * 2 - CUT_HALF, 40) },
  ]);
  // Inside of the shell seen through the cutaway: a darker back face.
  const shellInner = mergeStaticParts([cylinderOpen(SHELL_R, BTL_Y, TTL_Y, false)]);

  const topHead = mergeStaticParts([{ geometry: headGeometry(true, false), position: [0, TTL_Y, 0] }]);
  const topHeadCut = mergeStaticParts([{ geometry: headGeometry(true, true), position: [0, TTL_Y, 0] }]);
  const bottomHead = mergeStaticParts([{ geometry: headGeometry(false, false), position: [0, BTL_Y, 0] }]);
  const bottomHeadCut = mergeStaticParts([{ geometry: headGeometry(false, true), position: [0, BTL_Y, 0] }]);

  // Nozzles (necks in paint) and flanges (machined steel).
  const necks: MergePart[] = [];
  const topNecks: MergePart[] = [];
  const flanges: MergePart[] = [];
  const topFlanges: MergePart[] = [];
  const bolts: MergePart[] = [];
  const boltCircle = (into: MergePart[], centre: [number, number, number], dir: THREE.Vector3, rBolt: number, n: number) => {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir);
    const u = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const w = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const p = new THREE.Vector3(...centre).addScaledVector(u, Math.cos(a) * rBolt).addScaledVector(w, Math.sin(a) * rBolt);
      into.push({ geometry: new THREE.CylinderGeometry(0.009, 0.009, 0.07, 6), position: [p.x, p.y, p.z], quaternion: q });
    }
  };

  // N1 feed: 8" neck, then a concentric reducer down to the 3" line flange.
  const n1Len = Math.abs(INLET_FLANGE_X) - SHELL_R - 0.1;
  const xNeckMid = -(SHELL_R + n1Len / 2 - 0.05);
  const alongX: [number, number, number] = [0, 0, Math.PI / 2];
  necks.push({ geometry: new THREE.CylinderGeometry(INLET_NECK_R, INLET_NECK_R, n1Len, 20), position: [xNeckMid, INLET_Y, 0], rotation: alongX });
  necks.push({ geometry: new THREE.CylinderGeometry(S3_R, INLET_NECK_R, 0.1, 20), position: [INLET_FLANGE_X + 0.05 + 0.011, INLET_Y, 0], rotation: alongX });
  flanges.push({ geometry: new THREE.CylinderGeometry(S3_R * 2.25, S3_R * 2.25, 0.022, 24), position: [INLET_FLANGE_X + 0.011, INLET_Y, 0], rotation: alongX });
  flanges.push({ geometry: new THREE.CylinderGeometry(INLET_NECK_R * 1.9, INLET_NECK_R * 1.9, 0.03, 28), position: [-(SHELL_RO + 0.07), INLET_Y, 0], rotation: alongX });
  boltCircle(bolts, [-(SHELL_RO + 0.07), INLET_Y, 0], new THREE.Vector3(1, 0, 0), INLET_NECK_R * 1.6, 12);

  // N2 vapour on the top head.
  topNecks.push({ geometry: new THREE.CylinderGeometry(VAPOUR_R, VAPOUR_R, VAPOUR_FLANGE_Y - HEAD_TOP_Y + 0.04, 20), position: [0, (VAPOUR_FLANGE_Y + HEAD_TOP_Y) / 2 - 0.02, 0] });
  topFlanges.push({ geometry: new THREE.CylinderGeometry(VAPOUR_R * 1.95, VAPOUR_R * 1.95, 0.03, 28), position: [0, VAPOUR_FLANGE_Y - 0.015, 0] });
  boltCircle(bolts, [0, VAPOUR_FLANGE_Y - 0.015, 0], new THREE.Vector3(0, 1, 0), VAPOUR_R * 1.65, 12);

  // N3 liquid out of the bottom head.
  necks.push({ geometry: new THREE.CylinderGeometry(LIQUID_R, LIQUID_R, HEAD_BOTTOM_Y - LIQUID_FLANGE_Y + 0.04, 16), position: [0, (HEAD_BOTTOM_Y + LIQUID_FLANGE_Y) / 2 + 0.02, 0] });
  flanges.push({ geometry: new THREE.CylinderGeometry(LIQUID_R * 2.25, LIQUID_R * 2.25, 0.022, 24), position: [0, LIQUID_FLANGE_Y + 0.011, 0] });

  // M1 manway (20") with a hinged blind and a davit.
  necks.push({ geometry: new THREE.CylinderGeometry(0.27, 0.27, 0.22, 28), position: polar(MANWAY_YAW, SHELL_RO + 0.07, MANWAY_Y), quaternion: radialQuat(MANWAY_YAW) });
  flanges.push({ geometry: new THREE.CylinderGeometry(0.33, 0.33, 0.04, 32), position: polar(MANWAY_YAW, SHELL_RO + 0.2, MANWAY_Y), quaternion: radialQuat(MANWAY_YAW) });
  boltCircle(bolts, polar(MANWAY_YAW, SHELL_RO + 0.2, MANWAY_Y), new THREE.Vector3(Math.sin(MANWAY_YAW), 0, Math.cos(MANWAY_YAW)), 0.3, 16);
  // Davit: a post clipped to the shell beside the manway, an arm out over the blind, and a hanger.
  const davitYaw = MANWAY_YAW + 0.5;
  const davitR = SHELL_RO + 0.07;
  const davitLo = MANWAY_Y - 0.2;
  const davitHi = MANWAY_Y + 0.6;
  necks.push({ geometry: new THREE.CylinderGeometry(0.022, 0.022, davitHi - davitLo, 10), position: polar(davitYaw, davitR, (davitLo + davitHi) / 2) });
  for (const y of [davitLo + 0.06, davitHi - 0.12]) {
    necks.push({ geometry: new THREE.CylinderGeometry(0.014, 0.014, 0.08, 8), position: polar(davitYaw, SHELL_RO + 0.035, y), quaternion: radialQuat(davitYaw) });
  }
  const armA = new THREE.Vector3(...polar(davitYaw, davitR, davitHi));
  const armB = new THREE.Vector3(...polar(MANWAY_YAW, SHELL_RO + 0.2, davitHi));
  const armDir = armB.clone().sub(armA);
  necks.push({
    geometry: new THREE.CylinderGeometry(0.018, 0.018, armDir.length() + 0.03, 10),
    position: armA.clone().add(armB).multiplyScalar(0.5).toArray() as [number, number, number],
    quaternion: new THREE.Quaternion().setFromUnitVectors(UP, armDir.clone().normalize()),
  });
  necks.push({ geometry: new THREE.SphereGeometry(0.026, 10, 8), position: armA.toArray() as [number, number, number] });
  const hangTop = davitHi - 0.02;
  const hangBot = MANWAY_Y + 0.33;
  necks.push({ geometry: new THREE.CylinderGeometry(0.007, 0.007, hangTop - hangBot, 6), position: polar(MANWAY_YAW, SHELL_RO + 0.2, (hangTop + hangBot) / 2) });

  // TI-105 thermowell boss.
  necks.push({ geometry: new THREE.CylinderGeometry(0.03, 0.03, 0.14, 10), position: polar(TI_YAW, SHELL_RO + 0.06, TI_Y), quaternion: radialQuat(TI_YAW) });
  // PI-105 tapping.
  necks.push({ geometry: new THREE.CylinderGeometry(0.018, 0.018, 0.1, 8), position: polar(PI_YAW, SHELL_RO + 0.05, PI_Y), quaternion: radialQuat(PI_YAW) });

  // PSV-105 and PT-105 nozzles on the top head.
  for (const [x, z] of [PSV_AT, PT_AT]) {
    const y0 = topHeadY(Math.hypot(x, z));
    topNecks.push({ geometry: new THREE.CylinderGeometry(0.045, 0.045, 0.2, 14), position: [x, y0 + 0.08, z] });
    topFlanges.push({ geometry: new THREE.CylinderGeometry(0.09, 0.09, 0.02, 18), position: [x, y0 + 0.18, z] });
  }

  // Platform: grating sector on brackets, toe plate and a two-rail handrail round the outside.
  const [yaw0, yaw1] = PLATFORM_YAW;
  const [ri, ro] = PLATFORM_R;
  const deck = new THREE.RingGeometry(ri, ro, 32, 1, 0, yaw1 - yaw0);
  deck.rotateX(-Math.PI / 2);
  // RingGeometry runs from +X toward -Z after the rotation; turn it to start at compass yaw0.
  deck.rotateY(yaw0 - Math.PI / 2);
  const platParts: MergePart[] = [
    { geometry: deck, position: [0, PLATFORM_Y, 0] },
    { geometry: arcTube(ro, 0.018, PLATFORM_Y + 0.5, yaw0, yaw1, 30) },
    { geometry: arcTube(ro, 0.018, PLATFORM_Y + 1.05, yaw0, yaw1, 30) },
    { geometry: arcTube(ro - 0.005, 0.006, PLATFORM_Y + 0.06, yaw0, yaw1, 30) },
  ];
  for (let a = yaw0; a <= yaw1 + 1e-6; a += (yaw1 - yaw0) / 6) {
    platParts.push({ geometry: new THREE.CylinderGeometry(0.018, 0.018, 1.05, 6), position: polar(a, ro, PLATFORM_Y + 0.525) });
    // Knee brace bracket under the deck back to the shell.
    platParts.push({ geometry: new THREE.BoxGeometry(0.05, 0.05, ro - ri), position: polar(a, (ri + ro) / 2, PLATFORM_Y - 0.04), quaternion: new THREE.Quaternion().setFromAxisAngle(UP, a) });
    const braceQ = new THREE.Quaternion().setFromAxisAngle(UP, a).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 4));
    platParts.push({ geometry: new THREE.BoxGeometry(0.04, 0.04, (ro - ri) * 1.3), position: polar(a, (ri + ro) / 2 - 0.08, PLATFORM_Y - 0.36), quaternion: braceQ });
  }
  const platform = mergeStaticParts(platParts);

  // Caged ladder from grade to the platform.
  const ly = LADDER_YAW;
  const tang = new THREE.Vector3(Math.cos(ly), 0, -Math.sin(ly));
  const radial = new THREE.Vector3(Math.sin(ly), 0, Math.cos(ly));
  const at = (r: number, t: number, y: number): [number, number, number] => [radial.x * r + tang.x * t, y, radial.z * r + tang.z * t];
  const ladderParts: MergePart[] = [];
  const railTop = PLATFORM_Y + 1.05;
  const ladR = PLATFORM_R[1] + 0.14;
  for (const t of [-0.22, 0.22]) {
    ladderParts.push({ geometry: new THREE.BoxGeometry(0.05, railTop, 0.012), position: at(ladR, t, railTop / 2), quaternion: new THREE.Quaternion().setFromAxisAngle(UP, ly) });
    for (const y of [1.2, 2.6, 4.0]) {
      ladderParts.push({ geometry: new THREE.BoxGeometry(0.03, 0.03, ladR - SHELL_RO), position: at((SHELL_RO + ladR) / 2, t, y), quaternion: new THREE.Quaternion().setFromAxisAngle(UP, ly) });
    }
  }
  for (let y = 0.3; y < PLATFORM_Y - 0.05; y += 0.3) {
    ladderParts.push({ geometry: new THREE.CylinderGeometry(0.011, 0.011, 0.44, 6), position: at(ladR, 0, y), quaternion: new THREE.Quaternion().setFromUnitVectors(UP, tang) });
  }
  const hoopR = 0.36;
  const hoopQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, ly, 0, 'YXZ'));
  for (let y = 2.2; y <= railTop - 0.1; y += 0.5) {
    ladderParts.push({ geometry: new THREE.TorusGeometry(hoopR, 0.011, 4, 14, Math.PI), position: at(ladR, 0, y), quaternion: hoopQuat });
  }
  for (const phi of [-0.9, 0, 0.9]) {
    ladderParts.push({
      geometry: new THREE.BoxGeometry(0.04, railTop - 2.2, 0.008),
      position: at(ladR + hoopR * Math.cos(phi), hoopR * Math.sin(phi), (2.2 + railTop) / 2),
      quaternion: new THREE.Quaternion().setFromAxisAngle(UP, ly + phi),
    });
  }
  // Landing between ladder and deck.
  ladderParts.push({ geometry: new THREE.BoxGeometry(0.62, 0.03, 0.4), position: at(ladR - 0.12, 0, PLATFORM_Y), quaternion: new THREE.Quaternion().setFromAxisAngle(UP, ly) });
  const ladder = mergeStaticParts(ladderParts);

  // Level bridle: a 2" standpipe on two side connections, LT-105 on top, LG-105 flag rail facing out.
  const by = BRIDLE_YAW;
  const chamberLen = BRIDLE_HI_Y - BRIDLE_LO_Y + 0.4;
  const chamberTop = (BRIDLE_LO_Y + BRIDLE_HI_Y) / 2 + chamberLen / 2;
  const chamberBottom = chamberTop - chamberLen;
  const bridle = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(0.03, 0.03, chamberLen, 12), position: polar(by, BRIDLE_RADIUS, (BRIDLE_LO_Y + BRIDLE_HI_Y) / 2) },
    { geometry: new THREE.CylinderGeometry(0.02, 0.02, BRIDLE_RADIUS - SHELL_RO + 0.02, 8), position: polar(by, (BRIDLE_RADIUS + SHELL_RO) / 2, BRIDLE_LO_Y), quaternion: radialQuat(by) },
    { geometry: new THREE.CylinderGeometry(0.02, 0.02, BRIDLE_RADIUS - SHELL_RO + 0.02, 8), position: polar(by, (BRIDLE_RADIUS + SHELL_RO) / 2, BRIDLE_HI_Y), quaternion: radialQuat(by) },
    { geometry: new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14), position: polar(by, (BRIDLE_RADIUS + SHELL_RO) / 2, BRIDLE_LO_Y), quaternion: radialQuat(by) },
    { geometry: new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14), position: polar(by, (BRIDLE_RADIUS + SHELL_RO) / 2, BRIDLE_HI_Y), quaternion: radialQuat(by) },
    // LT-105 guided-wave radar head on top of the standpipe.
    { geometry: new THREE.CylinderGeometry(0.05, 0.05, 0.1, 14), position: polar(by, BRIDLE_RADIUS, chamberTop + 0.05) },
    { geometry: new THREE.SphereGeometry(0.068, 14, 10), position: polar(by, BRIDLE_RADIUS, chamberTop + 0.14), scale: [1, 0.75, 1] },
    // Drain valve body at the bottom.
    { geometry: new THREE.BoxGeometry(0.06, 0.07, 0.06), position: polar(by, BRIDLE_RADIUS, chamberBottom - 0.035) },
  ]);
  const flagQuat = new THREE.Quaternion().setFromAxisAngle(UP, by);
  const backPos = polar(by, BRIDLE_RADIUS + 0.042, 0);
  const flagPos = polar(by, BRIDLE_RADIUS + 0.05, 0);
  const flagBack = mergeStaticParts([
    { geometry: new THREE.BoxGeometry(0.05, BRIDLE_HI_Y - BRIDLE_LO_Y, 0.012), position: [backPos[0], (BRIDLE_LO_Y + BRIDLE_HI_Y) / 2, backPos[2]], quaternion: flagQuat },
  ]);
  const flagUnit = new THREE.BoxGeometry(0.036, 1, 0.006);
  flagUnit.translate(0, 0.5, 0);

  // Vane inlet device: a central spine with banks of vanes turning the feed sideways and down.
  const vaneParts: MergePart[] = [
    { geometry: new THREE.BoxGeometry(0.88, 0.26, 0.012), position: [-0.12, INLET_Y, 0.11] },
    { geometry: new THREE.BoxGeometry(0.88, 0.26, 0.012), position: [-0.12, INLET_Y, -0.11] },
    { geometry: new THREE.BoxGeometry(0.88, 0.012, 0.23), position: [-0.12, INLET_Y + 0.13, 0] },
    { geometry: new THREE.BoxGeometry(0.012, 0.26, 0.23), position: [0.32, INLET_Y, 0] },
  ];
  for (let i = 0; i < 7; i++) {
    const x = -0.5 + i * 0.13;
    for (const side of [-1, 1]) {
      vaneParts.push({
        geometry: new THREE.BoxGeometry(0.08, 0.22, 0.006),
        position: [x, INLET_Y - 0.02, side * 0.15],
        rotation: [0, side * 0.75, 0],
      });
    }
  }
  vaneParts.push({ geometry: new THREE.BoxGeometry(0.06, 0.04, 0.3), position: [-0.12, INLET_Y + 0.15, 0] });
  const vaneDevice = mergeStaticParts(vaneParts);

  // Mesh pad: knitted pad in a support ring, a grid underneath and hold-down bars on top.
  const meshPad = mergeStaticParts([{ geometry: new THREE.CylinderGeometry(SHELL_R - 0.01, SHELL_R - 0.01, MESH_TOP_Y - MESH_BOTTOM_Y, SEG), position: [0, (MESH_BOTTOM_Y + MESH_TOP_Y) / 2, 0] }]);
  const grid: MergePart[] = [{ geometry: arcTube(SHELL_R - 0.03, 0.022, MESH_BOTTOM_Y - 0.03, 0, Math.PI * 2, 40) }];
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.16;
    const half = Math.sqrt(Math.max(0, (SHELL_R - 0.02) ** 2 - x * x));
    grid.push({ geometry: new THREE.BoxGeometry(0.02, 0.04, half * 2), position: [x, MESH_BOTTOM_Y - 0.02, 0] });
    grid.push({ geometry: new THREE.BoxGeometry(0.012, 0.02, half * 2), position: [x, MESH_TOP_Y + 0.01, 0] });
  }
  const meshGrid = mergeStaticParts(grid);

  // Vortex breaker: a cross of plates under a cap over the outlet.
  const vortexBreaker = mergeStaticParts([
    { geometry: new THREE.BoxGeometry(0.3, 0.12, 0.01), position: [0, HEAD_BOTTOM_Y + 0.1, 0] },
    { geometry: new THREE.BoxGeometry(0.01, 0.12, 0.3), position: [0, HEAD_BOTTOM_Y + 0.1, 0] },
    { geometry: new THREE.CylinderGeometry(0.17, 0.17, 0.01, 20), position: [0, HEAD_BOTTOM_Y + 0.165, 0] },
  ]);

  // PSV-105 body with its bonnet and the discharge elbow; PT-105 transmitter.
  const [sx, sz] = PSV_AT;
  const sy = topHeadY(Math.hypot(sx, sz)) + 0.19;
  const psv = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(0.06, 0.07, 0.14, 14), position: [sx, sy + 0.07, sz] },
    { geometry: new THREE.CylinderGeometry(0.035, 0.05, 0.26, 12), position: [sx, sy + 0.27, sz] },
    { geometry: new THREE.CylinderGeometry(0.02, 0.02, 0.08, 8), position: [sx, sy + 0.44, sz] },
    { geometry: new THREE.CylinderGeometry(0.04, 0.04, 0.34, 12), position: [sx - 0.17, sy + 0.08, sz], rotation: [0, 0, Math.PI / 2] },
    { geometry: new THREE.CylinderGeometry(0.04, 0.04, 0.5, 12), position: [sx - 0.34, sy + 0.33, sz] },
  ]);
  const [tx, tz] = PT_AT;
  const ty = topHeadY(Math.hypot(tx, tz)) + 0.19;
  const pt = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(0.02, 0.02, 0.12, 8), position: [tx, ty + 0.06, tz] },
    { geometry: new THREE.CylinderGeometry(0.055, 0.055, 0.07, 14), position: [tx, ty + 0.15, tz], rotation: [Math.PI / 2, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.06, 0.06, 0.06), position: [tx, ty + 0.21, tz] },
  ]);

  // Live: the liquid fills the bottom head and then a unit-height cylinder scaled to the level.
  const liquidHead = (() => {
    const pts: THREE.Vector2[] = [];
    const n = 12;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * (Math.PI / 2);
      pts.push(new THREE.Vector2((SHELL_R - 0.006) * Math.sin(t), -HEAD_D * Math.cos(t)));
    }
    // Open at the top: it meets the level cylinder's open bottom edge to edge, so the liquid is one
    // body with no inner disc to show through it or to flicker against the cylinder's wall.
    const g = new THREE.LatheGeometry(pts, SEG);
    g.translate(0, BTL_Y, 0);
    return g;
  })();
  // Level and froth columns have a top but no bottom: a bottom disc would sit exactly on the face
  // below it (the head's rim, the liquid surface) and the two would fight for the same pixels.
  const liquidUnit = openBottomColumn(SHELL_R - 0.006);
  const vapourColumn = new THREE.CylinderGeometry(SHELL_R - 0.02, SHELL_R - 0.02, 1, SEG, 1, true);
  vapourColumn.translate(0, 0.5, 0);

  _drumGeos = {
    pad,
    skirt,
    baseRing,
    shell,
    shellCut,
    shellInner,
    topHead,
    topHeadCut,
    bottomHead,
    bottomHeadCut,
    nozzles: mergeStaticParts(necks),
    topNozzles: mergeStaticParts(topNecks),
    flanges: mergeStaticParts(flanges),
    topFlanges: mergeStaticParts(topFlanges),
    bolts: mergeStaticParts(bolts),
    platform,
    ladder,
    bridle,
    flagBack,
    flagUnit,
    flagPos,
    flagQuat,
    vaneDevice,
    meshPad,
    meshGrid,
    vortexBreaker,
    psv,
    pt,
    liquidHead,
    liquidUnit,
    vapourColumn,
  };
  return _drumGeos;
}

// ---------------------------------------------------------------------------------------------
// Vacuum package: E-106 vertical condenser and VP-106 liquid-ring pump (drum frame)
// ---------------------------------------------------------------------------------------------

interface PackageGeos {
  skid: THREE.BufferGeometry;
  condenser: THREE.BufferGeometry;
  condenserFlanges: THREE.BufferGeometry;
  cwStubs: THREE.BufferGeometry;
  separator: THREE.BufferGeometry;
}

let _pkgGeos: PackageGeos | null = null;

function getPackageGeos(): PackageGeos {
  if (_pkgGeos) return _pkgGeos;
  const x = PKG_X;
  const [y0, y1] = E106_Y;
  const headD = E106_R / 2;
  const legs: MergePart[] = [];
  for (const [dx, dz] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]] as const) {
    legs.push({ geometry: new THREE.BoxGeometry(0.05, y0 - 0.1, 0.05), position: [x + dx, 0.1 + (y0 - 0.1) / 2, dz] });
  }
  _pkgGeos = {
    skid: mergeStaticParts([
      { geometry: new THREE.BoxGeometry(1.45, 0.1, 0.95), position: [x + 0.42, 0.05, 0] },
      { geometry: new THREE.BoxGeometry(1.4, 0.06, 0.08), position: [x + 0.42, 0.13, 0.42] },
      { geometry: new THREE.BoxGeometry(1.4, 0.06, 0.08), position: [x + 0.42, 0.13, -0.42] },
      ...legs,
    ]),
    condenser: mergeStaticParts([
      { geometry: new THREE.CylinderGeometry(E106_R, E106_R, y1 - y0, 28), position: [x, (y0 + y1) / 2, 0] },
      { geometry: new THREE.SphereGeometry(E106_R, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), position: [x, y1, 0], scale: [1, headD / E106_R, 1] },
      { geometry: new THREE.SphereGeometry(E106_R, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), position: [x, y0, 0], scale: [1, headD / E106_R, 1] },
      { geometry: new THREE.CylinderGeometry(VAPOUR_R, VAPOUR_R, E106_INLET_Y - y1 - headD + 0.06, 18), position: [x, (E106_INLET_Y + y1 + headD) / 2 - 0.03, 0] },
      // Condensate leg down to the pump suction and the non-condensables line to the separator.
      { geometry: new THREE.CylinderGeometry(0.03, 0.03, y0 - headD - 0.25, 10), position: [x, (y0 - headD + 0.25) / 2 + 0.12, 0] },
      { geometry: new THREE.CylinderGeometry(0.03, 0.03, 0.42, 10), position: [x + 0.21, 0.42, 0], rotation: [0, 0, Math.PI / 2] },
    ]),
    condenserFlanges: mergeStaticParts([
      { geometry: new THREE.CylinderGeometry(VAPOUR_R * 1.95, VAPOUR_R * 1.95, 0.03, 26), position: [x, E106_INLET_Y - 0.015, 0] },
      { geometry: new THREE.CylinderGeometry(E106_R + 0.04, E106_R + 0.04, 0.04, 28), position: [x, y1 - 0.08, 0] },
      { geometry: new THREE.CylinderGeometry(E106_R + 0.04, E106_R + 0.04, 0.04, 28), position: [x, y0 + 0.08, 0] },
    ]),
    // Cooling-water nozzles on the condenser shell, dropping to floor sleeves.
    cwStubs: mergeStaticParts([
      { geometry: new THREE.CylinderGeometry(0.026, 0.026, 0.3, 10), position: [x - 0.3, y0 + 0.15, 0], rotation: [0, 0, Math.PI / 2] },
      { geometry: new THREE.CylinderGeometry(0.026, 0.026, y0 + 0.15, 10), position: [x - 0.45, (y0 + 0.15) / 2, 0] },
      { geometry: new THREE.CylinderGeometry(0.026, 0.026, 0.3, 10), position: [x - 0.3, y1 - 0.15, -0.12], rotation: [0, 0, Math.PI / 2] },
      { geometry: new THREE.CylinderGeometry(0.026, 0.026, y1 - 0.15, 10), position: [x - 0.45, (y1 - 0.15) / 2, -0.12] },
    ]),
    // Service-liquid separator of the liquid-ring pump.
    separator: mergeStaticParts([
      { geometry: new THREE.CylinderGeometry(0.16, 0.16, 0.62, 20), position: [x + 0.62, 0.88, -0.26], rotation: [0, 0, Math.PI / 2] },
      { geometry: new THREE.SphereGeometry(0.16, 16, 8), position: [x + 0.31, 0.88, -0.26], scale: [0.4, 1, 1] },
      { geometry: new THREE.SphereGeometry(0.16, 16, 8), position: [x + 0.93, 0.88, -0.26], scale: [0.4, 1, 1] },
      { geometry: new THREE.BoxGeometry(0.06, 0.62, 0.06), position: [x + 0.4, 0.44, -0.26] },
      { geometry: new THREE.BoxGeometry(0.06, 0.62, 0.06), position: [x + 0.84, 0.44, -0.26] },
      { geometry: new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), position: [x + 0.62, 1.29, -0.26] },
    ]),
  };
  return _pkgGeos;
}

// ---------------------------------------------------------------------------------------------
// Stencil
// ---------------------------------------------------------------------------------------------

let _stencilMat: THREE.MeshStandardMaterial | null = null;
function stencilMaterial(): THREE.MeshStandardMaterial | null {
  if (_stencilMat) return _stencilMat;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 512, 256);
  ctx.fillStyle = '#1b1f24';
  ctx.textAlign = 'center';
  ctx.font = 'bold 132px "Arial Narrow", Arial, sans-serif';
  ctx.fillText('V-102', 256, 136);
  ctx.font = 'bold 44px "Arial Narrow", Arial, sans-serif';
  ctx.fillText('PO FLASH DRUM', 256, 210);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _stencilMat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.6, metalness: 0.1 });
  return _stencilMat;
}

let _stencilGeo: THREE.BufferGeometry | null = null;
function stencilGeometry(): THREE.BufferGeometry {
  if (_stencilGeo) return _stencilGeo;
  const R = SHELL_RO + 0.003;
  const width = 0.62;
  const theta = width / R;
  // On the +X flank: clear of the cutaway window (centred on +Z, ±0.96 rad) and facing the
  // overview camera.
  const yaw = 1.52;
  const g = new THREE.CylinderGeometry(R, R, width / 2, 24, 1, true, yaw - theta / 2, theta);
  g.translate(0, BTL_Y + 2.15, 0);
  _stencilGeo = g;
  return g;
}

// ---------------------------------------------------------------------------------------------
// Particles
// ---------------------------------------------------------------------------------------------

const DROPS = 90;
const SPRAY = 48;
const VAPOUR_PUFFS = 26;
/** Least depth of boiling foam drawn while the drum flashes: below this it reads as still water. */
const BOIL_M = 0.05;

/** The lab's pipes round the drum; in the plant, the plant draws its own. */
const DRUM_LINES = [
  flowLine('feed', LAB_S3_POINTS, S3_R),
  flowLine('liquid', LAB_S7_POINTS, LIQUID_R),
  flowLine('pumped', LAB_S7D_POINTS, LAB_S7D_R),
  flowLine('vapour', s6Spec().points, VAPOUR_R),
];

function hash(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const AMBER = new THREE.Color('#f59e0b');
const RED = new THREE.Color('#ef4444');

function loadColor(load: number, out: THREE.Color): THREE.Color {
  if (load < 0.6) return out.set('#22c55e');
  if (load < 0.85) return out.set('#22c55e').lerp(AMBER, (load - 0.6) / 0.25);
  return out.set('#f59e0b').lerp(RED, Math.min(1, (load - 0.85) / 0.3));
}

// ---------------------------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------------------------

export interface FlashDrumModelProps {
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  flashState?: Flash3dState;
  overlays?: StageOverlays3D;
  dark?: boolean;
  lowPower?: boolean;
  preview?: boolean;
  selectedPartId?: string | null;
  highlightedPartId?: string | null;
  /** The set a bar button lights together; counts while its part is the one selected. */
  litPartIds?: readonly string[] | null;
  onPartSelect?: (partId: string | null, hit?: StageProbeHit) => void;
  onPartHover?: (part: { id: string; label: string } | null) => void;
  /** 'plant': V-102 in the connected plant (no lab feed line, P-101 or LV-105 of its own). */
  variant?: 'lab' | 'plant';
  /** Where the drum stands (plant coordinates); the S-6 line is laid in the same frame. */
  origin?: V3;
  /** Shared plant materials, so the drum batches with the rest of the plant. */
  mats?: IndustrialMaterialSet;
}

export const FlashDrumModel = memo(function FlashDrumModel({
  shellMode = 'assembled',
  colorMode = 'realistic',
  flashState,
  overlays = DEFAULT_OVERLAYS_3D,
  dark = false,
  lowPower = false,
  preview = false,
  selectedPartId = null,
  highlightedPartId = null,
  litPartIds = null,
  onPartSelect,
  onPartHover,
  variant = 'lab',
  origin = [0, 0, 0],
  mats: sharedMats,
}: FlashDrumModelProps) {
  const s = flashState ?? bypassedFlash3dState();
  const inPlant = variant === 'plant';
  const own = useMemo(() => ({ set: sharedMats ? null : createIndustrialMaterialSet(dark) }), [dark, sharedMats]);
  useSafeDispose(own, (o) => o.set?.dispose());
  const mats = (sharedMats ?? own.set) as IndustrialMaterialSet;
  const ghostMats = useMemo(() => createGhostMaterialSet(mats), [mats]);
  const lit = useMemo(() => new LitMaterials(), []);
  useSafeDispose(lit, (l) => l.dispose());
  const geos = getDrumGeos();
  const pkg = getPackageGeos();
  const dm = getDrumMaterials(dark);
  const kit = getPipingMaterials(dark);
  const stencil = stencilMaterial();
  const pumpGeos = getEndSuctionPumpGeos();

  const cut = shellMode === 'cutaway';
  const glass = shellMode === 'glass';
  const showInterior = cut || glass;

  /* ------------------------------------------------------------ selection helpers */
  const focus = partFocus(highlightedPartId, selectedPartId, litPartIds);
  const ghosted = (partId: string) => Boolean(overlays.ghost && focus.id && !focus.has(partId));
  const litIf = (partId: string, m: THREE.Material): THREE.Material => (overlays.ghost && focus.has(partId) ? lit.of(m) : m);
  // The pool has no part of its own; it stands on the vortex breaker, so it glows with it.
  const liquidMat = litIf('vortex_breaker', dm.liquid);
  const visibleFor = (partId: string) => !overlays.isolate || !focus.id || focus.has(partId);
  const pick = (partId: string, m: THREE.Material): THREE.Material => (ghosted(partId) ? ghostMats.ghostSteel : litIf(partId, m));
  const litMats = useMemo(() => lit.setOf(mats), [lit, mats]);
  const setFor = (partId: string) => (ghosted(partId) ? ghostMats : overlays.ghost && focus.has(partId) ? litMats : mats);
  /** Pipes, platform and block valves are not parts of their own: they fade behind whichever part is lit. */
  const beside = overlays.ghost && focus.id ? ghostMats : mats;
  const besideGhost = beside === ghostMats ? ghostMats.ghostSteel : undefined;
  const partBind = (id: string, label: string) => {
    if (preview) return {};
    return {
      onClick: (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onPartSelect?.(selectedPartId === id ? null : id, { partId: id, point: [e.point.x, e.point.y, e.point.z] });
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
  const shellMat = glass ? (ghosted('shell') ? mats.ghostAccent : mats.glassShell) : pick('shell', cut ? dm.paintCut : dm.paint);

  /* ------------------------------------------------------------ live refs */
  const liquidRef = useRef<THREE.Mesh>(null);
  const frothRef = useRef<THREE.Group>(null);
  const flagRef = useRef<THREE.Mesh>(null);
  const vapourSpaceRef = useRef<THREE.Mesh>(null);
  const dropsRef = useRef<THREE.InstancedMesh>(null);
  const sprayRef = useRef<THREE.InstancedMesh>(null);
  const vapourRef = useRef<THREE.InstancedMesh>(null);
  const boilPhase = useRef(0);
  const headRef = useRef<THREE.Group>(null);
  const meshPadRef = useRef<THREE.Group>(null);
  const vaneRef = useRef<THREE.Group>(null);
  const live = useRef({ level: s.levelM, froth: s.foamHeightM, v: s.vapourVelocityMs, ent: s.entrainedKgH, co: s.carryOverKgH, explode: overlays.explode, t: 0 });
  const scratch = useMemo(() => ({ obj: new THREE.Object3D(), c: new THREE.Color(), base: new THREE.Color(dark ? '#aeb5b9' : '#c4cacd') }), [dark]);

  // Plant neighbours draw without shadows so their still parts batch cheaply.
  const rootRef = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    if (!inPlant || !rootRef.current) return;
    rootRef.current.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.userData.keepShadow !== true) {
        o.receiveShadow = false;
      }
    });
  });

  const dropN = lowPower ? 30 : DROPS;
  const sprayN = lowPower ? 16 : SPRAY;
  const boil = useMemo(() => {
    const froth = createFrothMaterial();
    froth.uniforms.uScale.value = 20;
    const vapour = createVapourMaterial();
    vapour.uniforms.uSize.value = 0.3;
    return { froth, vapour, frothGeo: trayActiveGeometry(SHELL_R - 0.012, SHELL_R, 11, 56), vapourGeo: vapourGeometry(VAPOUR_PUFFS, 1) };
  }, []);
  useSafeDispose(boil, (b) => {
    b.froth.dispose();
    b.vapour.dispose();
    b.frothGeo.dispose();
    b.vapourGeo.dispose();
  });
  // One instance each, where the mesh puts it, tinted once.
  const single = useCallback((hex: string) => (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.setColorAt(0, new THREE.Color(hex));
    mesh.instanceMatrix.needsUpdate = true;
  }, []);
  const setFroth = useMemo(() => single('#7fd6c2'), [single]);
  const setVapour = useMemo(() => single('#ffe2ad'), [single]);
  const dropGeo = useMemo(() => new THREE.SphereGeometry(0.014, 6, 4), []);
  useSafeDispose(dropGeo, (g) => g.dispose());

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const L = live.current;
    L.t += dt;
    // The level follows LIC-105 with the drum's own lag (holdup over flow), shown at a visible pace.
    L.level += (s.levelM - L.level) * (1 - Math.exp(-dt / 0.6));
    L.froth += (s.foamHeightM - L.froth) * (1 - Math.exp(-dt / 0.8));
    L.v += (s.vapourVelocityMs - L.v) * (1 - Math.exp(-dt / 0.5));
    L.ent += (s.entrainedKgH - L.ent) * (1 - Math.exp(-dt / 0.5));
    L.co += (s.carryOverKgH - L.co) * (1 - Math.exp(-dt / 0.5));
    L.explode = THREE.MathUtils.damp(L.explode, inPlant ? 0 : overlays.explode, 8, dt);
    const { u1, u2, u3 } = computeTeardownFactors(L.explode);
    if (headRef.current) headRef.current.position.y = FLASH_TEARDOWN.headLiftY * u1;
    if (meshPadRef.current) meshPadRef.current.position.y = FLASH_TEARDOWN.headLiftY * u1 * 0.6 + FLASH_TEARDOWN.meshLiftY * u2;
    if (vaneRef.current) vaneRef.current.position.x = FLASH_TEARDOWN.vaneSlideX * u3;

    const surfaceY = BTL_Y + L.level;
    // A gentle slosh on the surface while flashing; still when nothing boils.
    const slosh = s.flashing ? 0.006 * Math.sin(L.t * 3.1) : 0;
    if (liquidRef.current) {
      liquidRef.current.position.y = BTL_Y;
      liquidRef.current.scale.y = Math.max(0.001, L.level + slosh);
    }
    if (frothRef.current) {
      frothRef.current.visible = showInterior && (L.froth > 0.01 || (s.flashing && s.inService));
      frothRef.current.position.y = surfaceY + slosh;
      frothRef.current.scale.y = Math.max(s.flashing ? BOIL_M : 0.001, L.froth);
    }
    if (flagRef.current) {
      const lvlY = Math.min(BRIDLE_HI_Y, Math.max(BRIDLE_LO_Y + 0.001, surfaceY));
      flagRef.current.scale.y = Math.max(0.001, lvlY - BRIDLE_LO_Y);
    }
    if (vapourSpaceRef.current) {
      const top = MESH_BOTTOM_Y;
      const bottom = surfaceY + L.froth;
      vapourSpaceRef.current.position.y = bottom;
      vapourSpaceRef.current.scale.y = Math.max(0.001, top - bottom);
      vapourSpaceRef.current.visible = showInterior && colorMode === 'load' && s.flashing;
      loadColor(s.loadFrac, dm.vapourSpace.color);
    }

    const obj = scratch.obj;
    // Droplets lifted off the surface and the inlet jet, towards the mesh pad. The share that
    // gets through (carry-over) keeps rising to the outlet; the rest is caught and drains.
    const drops = dropsRef.current;
    if (drops) {
      const on = showInterior && s.flashing && s.inService;
      drops.visible = on;
      if (on) {
        const active = Math.min(dropN, Math.round(dropN * Math.min(1, 0.12 + L.ent / 40)));
        const passFrac = L.ent > 1e-6 ? Math.min(1, L.co / Math.max(1e-6, L.ent)) : 0;
        const rise = 0.18 + Math.min(1.2, L.v * 0.55);
        const span = MESH_BOTTOM_Y - (surfaceY + L.froth);
        for (let i = 0; i < dropN; i++) {
          if (i >= active) {
            obj.scale.setScalar(0);
            obj.position.set(0, -10, 0);
            obj.updateMatrix();
            drops.setMatrixAt(i, obj.matrix);
            continue;
          }
          const passes = hash(i, 7) < passFrac;
          const total = passes ? span + (HEAD_TOP_Y - MESH_BOTTOM_Y) : span;
          const phase = (hash(i, 1) + (L.t * rise) / Math.max(0.3, total)) % 1;
          const r = (SHELL_R - 0.08) * Math.sqrt(hash(i, 2));
          const a = hash(i, 3) * Math.PI * 2 + L.t * 0.3;
          let y = surfaceY + L.froth + phase * total;
          // Caught droplets coalesce on the pad's underside and fall back as drops.
          if (!passes && phase > 0.92) y = MESH_BOTTOM_Y - (phase - 0.92) * 6 * span;
          const rr = y > MESH_TOP_Y ? r * Math.max(0.15, (HEAD_TOP_Y - y) / (HEAD_TOP_Y - MESH_TOP_Y)) : r;
          obj.position.set(rr * Math.sin(a), y, rr * Math.cos(a));
          obj.scale.setScalar(passes ? 1.2 : 0.8 + hash(i, 4) * 0.6);
          obj.updateMatrix();
          drops.setMatrixAt(i, obj.matrix);
        }
        drops.instanceMatrix.needsUpdate = true;
      }
    }

    // Spray off the vanes: liquid thrown sideways and down onto the surface.
    const spray = sprayRef.current;
    if (spray) {
      const on = showInterior && s.inService && s.liquidM3h > 0.1 && L.explode < 0.6;
      spray.visible = on;
      if (on) {
        const speed = 0.5 + Math.min(1.2, s.liquidM3h / 14);
        for (let i = 0; i < sprayN; i++) {
          const ph = (hash(i, 5) + L.t * speed * 0.7) % 1;
          const side = hash(i, 6) < 0.5 ? -1 : 1;
          const x0 = -0.5 + hash(i, 8) * 0.8;
          const vz = side * (0.25 + hash(i, 9) * 0.3);
          const t = ph * 0.9;
          const y = INLET_Y - 0.1 - 1.6 * t * t;
          if (y < surfaceY + L.froth) {
            obj.position.set(0, -10, 0);
            obj.scale.setScalar(0);
          } else {
            obj.position.set(x0 + FLASH_TEARDOWN.vaneSlideX * u3, y, Math.max(-SHELL_R + 0.05, Math.min(SHELL_R - 0.05, side * 0.15 + vz * t)));
            obj.scale.setScalar(1);
          }
          obj.updateMatrix();
          spray.setMatrixAt(i, obj.matrix);
        }
        spray.instanceMatrix.needsUpdate = true;
      }
    }

    // Vapour rising to the outlet, at a pace that follows the solved vapour velocity.
    const vapour = vapourRef.current;
    if (vapour) {
      vapour.visible = showInterior && s.inService && s.flashing;
      if (vapour.visible) {
        const y0 = surfaceY + Math.max(BOIL_M, L.froth) * 0.7;
        const span = TTL_Y + 0.12 - y0;
        boilPhase.current += (dt * 2.2 * (0.25 + Math.min(1.6, L.v * 0.8))) / Math.max(0.4, span);
        vapour.position.y = y0;
        vapour.scale.set(SHELL_R - 0.1, span, SHELL_R - 0.1);
        boil.vapour.uniforms.uVap.value = boilPhase.current;
        boil.froth.uniforms.uVap.value += dt * (0.35 + Math.min(1.4, L.v));
      }
    }

    // Shell colour: realistic paint, or the Souders–Brown loading.
    if (colorMode === 'load') {
      loadColor(s.loadFrac, scratch.c);
      dm.paint.color.copy(scratch.c).lerp(scratch.base, 0.35);
    } else {
      dm.paint.color.copy(scratch.base);
    }
    dm.paintCut.color.copy(dm.paint.color);
    void state;
  });

  const readPv = useMemo(() => () => s.pv105OpeningPct, [s.pv105OpeningPct]);
  const readLv = useMemo(() => () => s.lv105OpeningPct, [s.lv105OpeningPct]);
  const readFv = useMemo(() => () => s.fv300OpeningPct, [s.fv300OpeningPct]);
  const gate = (r: number) => (pos: [number, number, number], dir: [number, number, number]) => (
    <HandwheelValve position={pos} flowDir={dir} pipeRadius={r} mats={beside} />
  );
  const tornMesh = s.demister === 'damaged';
  const noMesh = s.demister === 'none';
  // S-6 is fixed to the top head, so it leaves the picture while the head is lifted.
  const showS6 = inPlant || overlays.explode < 0.02;
  const piFrac = Math.max(0.03, Math.min(0.97, s.pressureBar / 1.0));
  const tiFrac = Math.max(0.03, Math.min(0.97, s.tempC / 100));

  return (
    <group ref={rootRef} name="v102">
      <group position={[origin[0], origin[1], origin[2]]}>
        {/* Pedestal, skirt and base ring */}
        <group visible={visibleFor('skirt')} {...partBind('skirt', 'V-102 Skirt (fire-proofed)')}>
          <mesh geometry={geos.pad} material={pick('skirt', kit.concrete)} receiveShadow />
          <mesh geometry={geos.skirt} material={pick('skirt', dm.fireproof)} castShadow receiveShadow />
          <mesh geometry={geos.baseRing} material={pick('skirt', kit.structure)} />
        </group>

        {/* Shell and heads */}
        <group visible={visibleFor('shell')} {...partBind('shell', 'V-102 · PO Flash Drum')}>
          <mesh geometry={cut ? geos.shellCut : geos.shell} material={shellMat} castShadow={!glass} receiveShadow userData={{ keepShadow: true }} />
          <mesh geometry={cut ? geos.bottomHeadCut : geos.bottomHead} material={shellMat} castShadow={!glass} />
          {/* Mounted even when whole, so the home page can ready its shader before the tour opens the drum. */}
          <mesh geometry={geos.shellInner} material={pick('shell', dm.inner)} visible={cut} raycast={NO_RAYCAST} userData={{ precompile: true }} />
          <mesh geometry={geos.nozzles} material={pick('shell', dm.paint)} castShadow />
          <mesh geometry={geos.flanges} material={pick('shell', mats.flangeSteel)} />
          <mesh geometry={geos.bolts} material={pick('shell', mats.boltSteel)} raycast={NO_RAYCAST} />
          {stencil && !glass && !ghosted('shell') && <mesh geometry={stencilGeometry()} material={stencil} raycast={NO_RAYCAST} />}
        </group>

        {/* Top head with its nozzles, PSV-105 and PT-105: lifts off in the teardown */}
        <group ref={headRef}>
          <group visible={visibleFor('shell')} {...partBind('shell', 'V-102 · Top Head')}>
            <mesh geometry={cut ? geos.topHeadCut : geos.topHead} material={shellMat} castShadow={!glass} />
            <mesh geometry={geos.topNozzles} material={pick('shell', dm.paint)} castShadow />
            <mesh geometry={geos.topFlanges} material={pick('shell', mats.flangeSteel)} />
          </group>
          <group visible={visibleFor('psv105')} {...partBind('psv105', 'PSV-105 · Relief Valve')}>
            <mesh geometry={geos.psv} material={pick('psv105', mats.valveRed)} castShadow />
          </group>
          <group visible={visibleFor('pt105')} {...partBind('pt105', 'PT-105 · Drum Pressure')}>
            <mesh geometry={geos.pt} material={pick('pt105', mats.stainlessShell)} />
          </group>
        </group>

        {/* Platform and ladder */}
        <group visible={visibleFor('platform')}>
          <mesh geometry={geos.platform} material={beside.gratingMat} raycast={NO_RAYCAST} />
          <mesh geometry={geos.ladder} material={beside.safetyYellow} raycast={NO_RAYCAST} />
        </group>

        {/* Level bridle LT-105 and gauge LG-105 */}
        <group visible={visibleFor('lt105')} {...partBind('lt105', 'LT-105 / LG-105 · Level Bridle')}>
          <mesh geometry={geos.bridle} material={pick('lt105', mats.stainlessShell)} />
          <mesh geometry={geos.flagBack} material={pick('lt105', dm.flagOff)} />
          <mesh
            ref={flagRef}
            geometry={geos.flagUnit}
            material={dm.flagOn}
            position={[geos.flagPos[0], BRIDLE_LO_Y, geos.flagPos[2]]}
            quaternion={geos.flagQuat}
            scale={[1, 0.001, 1]}
            userData={{ noBatch: true }}
          />
        </group>

        {/* PI-105 and TI-105 dials */}
        <group visible={visibleFor('pi105')} {...partBind('pi105', 'PI-105 · Drum Vacuum')}>
          <PressureGauge
            position={polar(PI_YAW, SHELL_RO + 0.13, PI_Y)}
            rotation={[0, PI_YAW, 0]}
            label="PI-105"
            unit="bar a"
            fraction={piFrac}
            radius={0.07}
            ghosted={ghosted('pi105')}
            mats={setFor('pi105')}
          />
        </group>
        <group visible={visibleFor('ti105')} {...partBind('ti105', 'TI-105 · Drum Temperature')}>
          <PressureGauge
            position={polar(TI_YAW, SHELL_RO + 0.15, TI_Y)}
            rotation={[0, TI_YAW, 0]}
            label="TI-105"
            unit="°C"
            fraction={tiFrac}
            radius={0.07}
            ghosted={ghosted('ti105')}
            mats={setFor('ti105')}
          />
        </group>

        {/* Internals, seen in the cutaway or through glass */}
        <group visible={showInterior}>
          <group ref={vaneRef} visible={visibleFor('inlet_device') && s.inletDevice === 'vane'} {...partBind('inlet_device', 'Vane Inlet Device')}>
            <mesh geometry={geos.vaneDevice} material={pick('inlet_device', mats.stainlessShell)} userData={{ noBatch: true }} />
          </group>
          <group ref={meshPadRef} visible={visibleFor('mesh_pad') && !noMesh} {...partBind('mesh_pad', 'Mesh Pad Demister')}>
            <mesh
              geometry={geos.meshPad}
              material={pick('mesh_pad', tornMesh ? mats.ghostSteel : dm.mesh)}
              scale={[1, s.demister === 'plugged' ? 1.0 : 1, 1]}
              userData={{ noBatch: true }}
            />
            <mesh geometry={geos.meshGrid} material={pick('mesh_pad', mats.stainlessShell)} userData={{ noBatch: true }} />
          </group>
          <group visible={visibleFor('vortex_breaker')} {...partBind('vortex_breaker', 'Vortex Breaker')}>
            <mesh geometry={geos.vortexBreaker} material={pick('vortex_breaker', mats.stainlessShell)} />
          </group>
          {/* See-through layers draw in a fixed order (liquid, froth, spray, vapour tint) instead of
              being re-sorted by distance every frame, which made them swap and flicker as the
              camera orbited. */}
          <mesh ref={liquidRef} geometry={geos.liquidUnit} material={liquidMat} renderOrder={1} userData={{ noBatch: true }} raycast={NO_RAYCAST} />
          <mesh geometry={geos.liquidHead} material={liquidMat} renderOrder={1} raycast={NO_RAYCAST} />
          <group ref={frothRef}>
            <instancedMesh ref={setFroth} args={[boil.frothGeo, boil.froth, 1]} renderOrder={2} userData={{ noBatch: true }} frustumCulled={false} raycast={NO_RAYCAST} />
          </group>
          <mesh ref={vapourSpaceRef} geometry={geos.vapourColumn} material={dm.vapourSpace} renderOrder={4} userData={{ noBatch: true }} raycast={NO_RAYCAST} />
          <instancedMesh ref={dropsRef} args={[dropGeo, dm.droplet, dropN]} frustumCulled={false} raycast={NO_RAYCAST} />
          <instancedMesh ref={sprayRef} args={[dropGeo, dm.liquid, sprayN]} renderOrder={3} frustumCulled={false} raycast={NO_RAYCAST} />
        </group>
        <instancedMesh
          ref={(mesh) => {
            vapourRef.current = mesh;
            setVapour(mesh);
          }}
          args={[boil.vapourGeo, boil.vapour, 1]}
          renderOrder={5}
          userData={{ noBatch: true, precompile: true }}
          frustumCulled={false}
          raycast={NO_RAYCAST}
        />

        {/* E-106 vacuum condenser and VP-106 liquid-ring pump */}
        <group visible={visibleFor('e106')} {...partBind('e106', 'E-106 / VP-106 · Vacuum Package')}>
          <mesh geometry={pkg.skid} material={pick('e106', kit.structure)} receiveShadow />
          <mesh geometry={pkg.condenser} material={pick('e106', dm.paint)} castShadow />
          <mesh geometry={pkg.condenserFlanges} material={pick('e106', mats.flangeSteel)} />
          <mesh geometry={pkg.cwStubs} material={pick('e106', mats.cwBlue)} />
          <mesh geometry={pkg.separator} material={pick('e106', dm.paint)} />
          <group position={[PKG_X + 0.62, 0.05, 0.22]}>
            <mesh geometry={pumpGeos.base} material={pick('e106', kit.structure)} scale={[0.75, 0.75, 0.75]} />
            <mesh geometry={pumpGeos.casing} material={pick('e106', mats.castIron)} scale={[0.75, 0.75, 0.75]} />
            <mesh geometry={pumpGeos.motor} material={pick('e106', mats.cwBlue)} scale={[0.75, 0.75, 0.75]} />
            <mesh geometry={pumpGeos.guard} material={pick('e106', mats.safetyYellow)} scale={[0.75, 0.75, 0.75]} />
          </group>
        </group>

        {/* Lab only: S-3 feed with FV-300, P-101 and its discharge through LV-105 */}
        {!inPlant && (
          <>
            <group visible={visibleFor('fv300')}>
              <PipeLine
                spec={{ points: LAB_S3_POINTS, radius: S3_R, service: 'flammable', label: 'S-3  3"-P-1003', labelSide: [0, 0, 1], flangeStart: false }}
                mats={beside}
                ghost={besideGhost}
                dark={dark}
                xray={glass}
                inline={[
                  { at: LAB_FV300_BLOCK_A, length: gateValveLength(S3_R), render: gate(S3_R) },
                  {
                    at: LAB_FV300_AT,
                    length: controlValveLength(S3_R),
                    render: (pos, dir) => (
                      <group {...partBind('fv300', 'FV-300 · Feed Let-down Valve')}>
                        <ControlValve position={pos} flowDir={dir} pipeRadius={S3_R} openingPct={s.fv300OpeningPct} readOpening={readFv} strokeTau={0.15} mats={setFor('fv300')} ghost={ghosted('fv300') ? ghostMats.ghostSteel : undefined} dark={dark} />
                      </group>
                    ),
                  },
                  { at: LAB_FV300_BLOCK_B, length: gateValveLength(S3_R), render: gate(S3_R) },
                ]}
              />
            </group>
            <group visible={visibleFor('p101')}>
              <PipeLine spec={{ points: LAB_S7_POINTS, radius: LIQUID_R, service: 'flammable', label: 'S-7  3"-P-1007', labelSide: [0, 0, 1] }} mats={beside} ghost={besideGhost} dark={dark} xray={glass} />
              <group position={[LAB_P101_ORIGIN[0], 0, LAB_P101_ORIGIN[2]]} {...partBind('p101', 'P-101 · Column Feed Pump')}>
                <mesh geometry={pumpGeos.concrete} material={kit.concrete} receiveShadow />
                <mesh geometry={pumpGeos.base} material={pick('p101', kit.structure)} />
                <mesh geometry={pumpGeos.casing} material={pick('p101', mats.castIron)} castShadow />
                <mesh geometry={pumpGeos.flanges} material={pick('p101', mats.flangeSteel)} />
                <mesh geometry={pumpGeos.motor} material={pick('p101', mats.cwBlue)} castShadow />
                <mesh geometry={pumpGeos.guard} material={pick('p101', mats.safetyYellow)} />
              </group>
            </group>
            <group visible={visibleFor('lv105')}>
              <PipeLine
                spec={{ points: LAB_S7D_POINTS, radius: LAB_S7D_R, service: 'flammable', label: 'S-7  2"-P-1008', labelSide: [0, 0, 1], flangeEnd: false }}
                mats={beside}
                ghost={besideGhost}
                dark={dark}
                xray={glass}
                inline={[
                  { at: LAB_LV105_BLOCK_A, length: gateValveLength(LAB_S7D_R), render: gate(LAB_S7D_R) },
                  {
                    at: LAB_LV105_AT,
                    length: controlValveLength(LAB_S7D_R),
                    render: (pos, dir) => (
                      <group {...partBind('lv105', 'LV-105 · Level Control Valve')}>
                        <ControlValve position={pos} flowDir={dir} pipeRadius={LAB_S7D_R} openingPct={s.lv105OpeningPct} readOpening={readLv} strokeTau={0.15} mats={setFor('lv105')} ghost={ghosted('lv105') ? ghostMats.ghostSteel : undefined} dark={dark} />
                      </group>
                    ),
                  },
                  { at: LAB_LV105_BLOCK_B, length: gateValveLength(LAB_S7D_R), render: gate(LAB_S7D_R) },
                ]}
              />
              {[LAB_S3_POINTS[0], LAB_S7D_POINTS[LAB_S7D_POINTS.length - 1]].map(([x, , z]) => (
                <mesh key={`${x},${z}`} position={[x, 0.02, z]} material={kit.concrete} receiveShadow raycast={NO_RAYCAST}>
                  <cylinderGeometry args={[0.1, 0.11, 0.04, 16]} />
                </mesh>
              ))}
            </group>
          </>
        )}
      </group>

      {/* S-6 vapour to E-106 through PV-105, laid in the same frame as the drum */}
      <group visible={showS6 && visibleFor('pv105')}>
        <PipeLine
          spec={s6Spec(origin)}
          mats={beside}
          ghost={besideGhost}
          dark={dark}
          xray={glass}
          inline={[
            {
              at: PV105_LOCAL_AT,
              length: controlValveLength(VAPOUR_R),
              render: (pos, dir) => (
                <group {...partBind('pv105', 'PV-105 · Vacuum Control Valve')}>
                  <ControlValve
                    position={pos}
                    flowDir={dir}
                    upDir={[-1, 0, 0]}
                    pipeRadius={VAPOUR_R}
                    openingPct={s.pv105OpeningPct}
                    readOpening={readPv}
                    strokeTau={0.15}
                    mats={setFor('pv105')}
                    ghost={ghosted('pv105') ? ghostMats.ghostSteel : undefined}
                    dark={dark}
                  />
                </group>
              ),
            },
          ]}
        />
      </group>
      {!inPlant && (
        <FlowArrows
          lines={DRUM_LINES}
          on={overlays.flowPath && showS6 && !overlays.isolate && !(overlays.ghost && focus.id)}
          read={(i, out) => {
            const { id, radius } = DRUM_LINES[i];
            out.speed = s.inService ? shownSpeed(id === 'vapour' ? (s.vapourM3s ?? 0) : id === 'feed' ? (s.feedM3s ?? 0) : s.liquidM3h / 3600, radius) : 0;
            out.color = id === 'vapour' ? FLOW_COLORS.vapour : id === 'feed' ? heatColor(s.feedTempC) : FLOW_COLORS.liquid;
          }}
        />
      )}
    </group>
  );
});

/** Height of the liquid surface above grade for a level reading, for callers outside the model. */
export function flashSurfaceY(levelPct: number): number {
  return BTL_Y + V102.levelZeroM + (V102.levelSpanM * levelPct) / 100;
}
