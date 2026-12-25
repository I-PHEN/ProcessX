'use client';

/**
 * B-101, a D-type water-tube package boiler. The steam drum lies over the mud drum at the back, the
 * generating bank joins them, and the furnace tubes wrap the flame in a D. Still parts are merged per
 * material and cached, so the static batcher folds them into a few draw calls. What moves reads the
 * solver: flame length and colour, drum water, the glass, tube heat, scale, steam and relief plume.
 */
import { memo, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BANK, BLOWDOWN_LINE, BLOWDOWN_VALVE, BURNER, CASING, FAN, FEED_LINE, FEED_VALVE, FURNACE, GAUGE, GLASS, GLASS_HALF, HALF_L,
  MUD_DRUM, RELIEF, STACK, STEAM_DRUM, STEAM_LINE, TEARDOWN, TUBE_R, WALL_TUBES, WALL_TUBE_PATH,
} from '@/lib/boiler/layout';
import { baselineBoiler3dState, type Boiler3dState } from '@/lib/boiler/state3d';
import { mergeStaticParts, type MergePart } from '@/lib/three/geometryMerge';
import { LitMaterials } from '@/lib/three/litMaterials';
import { partFocus } from '@/lib/three/partFocus';
import { createGhostMaterialSet, createIndustrialMaterialSet } from '@/lib/three/pbr';
import { HandwheelValve, PressureGauge } from '@/lib/three/pipeBuilder';
import { controlValveLength, gateValveLength, getPipingMaterials, lineDistanceAt, type V3 } from '@/lib/three/pipingKit';
import type { StageProbeHit } from '@/lib/three/probe';
import { computeTeardownFactors } from '@/lib/three/spatialRegistry';
import { type ColorMode3D, DEFAULT_OVERLAYS_3D, type ShellMode, type StageOverlays3D } from '@/lib/three/types';
import { useSafeDispose } from '@/lib/three/useDispose';
import { FLOW_COLORS, flowLine, shownSpeed } from '@/lib/three/flowLines';
import { FlowArrows } from './FlowArrows';
import { ControlValve, PipeLine } from './Piping';

const NO_RAYCAST = () => null;
type P3 = [number, number, number];
const ALONG_X: P3 = [0, 0, Math.PI / 2];
const ALONG_Z: P3 = [Math.PI / 2, 0, 0];
const STEAM_R = 0.084;
const SMALL_R = 0.0302;
/** Front tubes between these x are cut open in the cutaway. */
const CUT_X = 1.35;

// ---------------------------------------------------------------- materials (cached per theme)

function makeMaterials(dark: boolean) {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const glow = (color: string, opacity: number) =>
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, vertexColors: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  return {
    clad: std({ color: dark ? '#7f93a3' : '#9db1c0', roughness: 0.5, metalness: 0.35 }),
    drum: std({ color: dark ? '#868e95' : '#a3abb1', roughness: 0.5, metalness: 0.45, side: THREE.DoubleSide }),
    tube: std({ color: '#7d8288', roughness: 0.48, metalness: 0.55 }),
    bank: std({ color: '#747a80', roughness: 0.52, metalness: 0.5 }),
    refractory: std({ color: dark ? '#a58a6c' : '#c2a582', roughness: 0.96, metalness: 0 }),
    burner: std({ color: dark ? '#35536e' : '#3d6485', roughness: 0.45, metalness: 0.35 }),
    gasPipe: std({ color: '#e2b311', roughness: 0.48, metalness: 0.12 }),
    water: std({ color: '#3f9bd1', roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.78, side: THREE.DoubleSide }),
    glassWater: std({ color: '#2f9ee0', roughness: 0.3, emissive: '#0f5c8c', emissiveIntensity: 0.5 }),
    foam: std({ color: '#f1f4f2', roughness: 0.9, transparent: true, opacity: 0.85, depthWrite: false }),
    bore: std({ color: '#12171c', roughness: 0.9, metalness: 0 }),
    scale: std({ color: '#efe6d2', roughness: 0.95, metalness: 0 }),
    bubble: std({ color: '#e8f6ff', roughness: 0.2, transparent: true, opacity: 0.75, depthWrite: false }),
    waterDot: std({ color: '#38bdf8', roughness: 0.3, emissive: '#0ea5e9', emissiveIntensity: 0.7 }),
    gasDot: std({ color: '#fb923c', roughness: 0.4, emissive: '#ea580c', emissiveIntensity: 0.9 }),
    flameOuter: glow('#ff7a1a', 0.32),
    flameMid: glow('#ffb347', 0.36),
    flameCore: glow('#5aa9ff', 0.5),
    plume: new THREE.MeshBasicMaterial({ color: '#f4f8fb', transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }),
  };
}
type Mats = ReturnType<typeof makeMaterials>;
const _mats: Partial<Record<'dark' | 'light', Mats>> = {};
function getMats(dark: boolean): Mats {
  return (_mats[dark ? 'dark' : 'light'] ??= makeMaterials(dark));
}

// ---------------------------------------------------------------- geometry (cached)

const box = (size: P3, position: P3): MergePart => ({ geometry: new THREE.BoxGeometry(...size), position });
const cyl = (r: number, len: number, position: P3, rotation?: P3, seg = 24): MergePart => ({ geometry: new THREE.CylinderGeometry(r, r, len, seg), position, rotation });

/** A drum along X with 2:1 heads. `cut` leaves a window facing the front, between the end rings. */
function drumParts(d: { y: number; z: number; r: number; halfL: number }, cut: boolean): MergePart[] {
  const parts: MergePart[] = [];
  const barrel = (x0: number, x1: number, window: boolean) => {
    // After lying along X, angle 0 faces +Z and grows upwards.
    const [mid, half] = [0.3, 0.95];
    parts.push({
      geometry: new THREE.CylinderGeometry(d.r, d.r, x1 - x0, 44, 1, true, window ? mid + half : 0, window ? Math.PI * 2 - 2 * half : Math.PI * 2),
      position: [(x0 + x1) / 2, d.y, d.z], rotation: ALONG_X,
    });
  };
  const edge = d.halfL - 0.35;
  if (cut) {
    barrel(-d.halfL, -edge, false);
    barrel(-edge, edge, true);
    barrel(edge, d.halfL, false);
  } else barrel(-d.halfL, d.halfL, false);
  for (const s of [-1, 1]) {
    parts.push({
      geometry: new THREE.SphereGeometry(d.r, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      position: [s * d.halfL, d.y, d.z], rotation: [0, 0, (-s * Math.PI) / 2], scale: [1, 0.5, 1],
    });
    // Manway in each head.
    parts.push(cyl(0.2, 0.05, [s * (d.halfL + d.r * 0.5), d.y, d.z], ALONG_X, 24));
  }
  return parts;
}

const BOILER_LINES = [flowLine('steam', STEAM_LINE, STEAM_R, 0.04), flowLine('feed', FEED_LINE, SMALL_R), flowLine('blowdown', BLOWDOWN_LINE, SMALL_R)];
const tubeX = (i: number) => -HALF_L + (2 * HALF_L * (i + 0.5)) / WALL_TUBES;
const wallCurve = () => new THREE.CatmullRomCurve3(WALL_TUBE_PATH.map(([y, z]) => new THREE.Vector3(0, y, z)), false, 'catmullrom', 0.25);
const CUT_LOW_Y = FURNACE.y0 + 0.22;
const CUT_HIGH_Y = FURNACE.y1 - 0.3;

/** Every furnace tube; in the cutaway the middle ones lose their front leg, leaving two stubs. */
function wallTubes(cut: boolean): THREE.BufferGeometry {
  const pts = wallCurve().getSpacedPoints(72);
  const onFront = (p: THREE.Vector3) => p.z > FURNACE.z1 - 0.12 && p.y > CUT_LOW_Y && p.y < CUT_HIGH_Y;
  const first = pts.findIndex(onFront);
  const last = pts.length - 1 - [...pts].reverse().findIndex(onFront);
  const tube = (p: THREE.Vector3[]) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), Math.max(6, Math.round(p.length / 2)), TUBE_R, 7, false);
  const parts: MergePart[] = [];
  for (let i = 0; i < WALL_TUBES; i++) {
    const position: P3 = [tubeX(i), 0, 0];
    if (cut && Math.abs(tubeX(i)) < CUT_X) {
      parts.push({ geometry: tube(pts.slice(0, first)), position }, { geometry: tube(pts.slice(last + 1)), position });
    } else parts.push({ geometry: tube(pts), position });
  }
  return mergeStaticParts(parts);
}

/** Where the lower stubs end: centre y and z of the open tube mouths. */
function mouth(): { y: number; z: number } {
  const pts = wallCurve().getSpacedPoints(72);
  const p = pts.find((q, i) => i > 36 && q.z > FURNACE.z1 - 0.12 && q.y <= CUT_LOW_Y) ?? pts[60];
  return { y: p.y, z: p.z };
}

/** Shells per flame layer; light adds up through them, so the edge fades instead of cutting off. */
const FLAME_SHELLS = 6;
function flameGeo(): THREE.BufferGeometry {
  // Nested teardrops of unit length along +X. Vertex colour dims to black at the tip, which an additive
  // material draws as nothing.
  const outline = [0.25, 0.55, 0.82, 0.97, 1, 0.95, 0.84, 0.68, 0.49, 0.28, 0];
  const shells = Array.from({ length: FLAME_SHELLS }, (_, k) => {
    const size = (k + 1) / FLAME_SHELLS;
    const g = new THREE.LatheGeometry(outline.map((r, i) => new THREE.Vector2(r * size, (i / 10) * (0.55 + 0.45 * size))), 20).rotateZ(-Math.PI / 2);
    const pos = g.getAttribute('position');
    const color = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) color.fill(Math.max(0, 1 - pos.getX(i)) ** 1.3 / FLAME_SHELLS * 1.5, i * 3, i * 3 + 3);
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    return g;
  });
  const merged = mergeGeometries(shells)!;
  shells.forEach((g) => g.dispose());
  return merged;
}

const WATER_N = 28;
/** Drum water: a curved underside and a flat top, rewritten in place as the level moves. */
function waterGeo(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const n = (WATER_N + 1) * 2 + 4;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const idx: number[] = [];
  for (let i = 0; i < WATER_N; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  const t = (WATER_N + 1) * 2;
  idx.push(t, t + 1, t + 2, t + 1, t + 3, t + 2);
  g.setIndex(idx);
  writeWater(g, STEAM_DRUM.r);
  return g;
}
function writeWater(g: THREE.BufferGeometry, depth: number): void {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const r = STEAM_DRUM.r - 0.012;
  const L = STEAM_DRUM.halfL + 0.04;
  const h = Math.max(0.004, Math.min(2 * r - 0.004, depth));
  const half = Math.acos((r - h) / r);
  for (let i = 0; i <= WATER_N; i++) {
    const a = -half + (2 * half * i) / WATER_N;
    for (const [k, x] of [[0, -L], [1, L]] as const) {
      pos.setXYZ(2 * i + k, x, STEAM_DRUM.y - r * Math.cos(a), STEAM_DRUM.z + r * Math.sin(a));
      nor.setXYZ(2 * i + k, 0, -Math.cos(a), Math.sin(a));
    }
  }
  const y = STEAM_DRUM.y - r + h;
  const w = r * Math.sin(half);
  const t = (WATER_N + 1) * 2;
  [[-L, -w], [L, -w], [-L, w], [L, w]].forEach(([x, z], i) => {
    pos.setXYZ(t + i, x, y, STEAM_DRUM.z + z);
    nor.setXYZ(t + i, 0, 1, 0);
  });
  pos.needsUpdate = true;
  nor.needsUpdate = true;
}

function buildGeos() {
  const { x: cx, y0, y1, z0, z1 } = CASING;
  const h = y1 - y0;
  const d = z1 - z0;
  const T = 0.06;
  const zm = (z0 + z1) / 2;
  const ym = (y0 + y1) / 2;
  const drumFront = STEAM_DRUM.z + STEAM_DRUM.r;

  // Casing: back, both ends, floor, and corner trims that also frame the cutaway.
  const casing: MergePart[] = [
    box([2 * cx, h, T], [0, ym, z0]),
    box([T, h, d], [cx, ym, zm]),
    box([T, h, d], [-cx, ym, zm]),
    box([2 * cx, T, d], [0, y0, zm]),
    box([2 * cx + 0.1, 0.09, 0.09], [0, y0, z1]),
    box([2 * cx + 0.1, 0.09, 0.09], [0, y1, z1]),
  ];
  for (const s of [-1, 1]) {
    casing.push(box([0.09, h, 0.09], [s * cx, ym, z1]));
    for (let i = 1; i < 4; i++) casing.push(box([0.02, 0.03, d - 0.1], [s * (cx + T / 2), y0 + (h * i) / 4, zm]));
  }
  const front: MergePart[] = [box([2 * cx - 0.08, h - 0.08, T], [0, ym, z1]), box([2 * cx, T, z1 - drumFront], [0, y1, (z1 + drumFront) / 2])];
  for (let i = -2; i <= 2; i++) front.push(box([0.03, h - 0.12, 0.02], [i * 0.72, ym, z1 + T / 2]));
  const lining: MergePart[] = [
    box([0.05, h - 0.12, d - 0.12], [cx - 0.055, ym, zm]),
    box([0.05, h - 0.12, d - 0.12], [-cx + 0.055, ym, zm]),
    box([2 * cx - 0.12, 0.05, d - 0.12], [0, y0 + 0.055, zm]),
    { geometry: new THREE.TorusGeometry(0.36, 0.09, 10, 28), position: [-cx + 0.1, BURNER[1], BURNER[2]], rotation: [0, Math.PI / 2, 0] },
  ];

  const bank: MergePart[] = [];
  for (let k = 0; k < BANK.rowsZ; k++) {
    const z = STEAM_DRUM.z + (k - (BANK.rowsZ - 1) / 2) * BANK.pitchZ;
    const top = STEAM_DRUM.y - Math.sqrt(STEAM_DRUM.r ** 2 - (z - STEAM_DRUM.z) ** 2) + 0.03;
    const bottom = MUD_DRUM.y + Math.sqrt(MUD_DRUM.r ** 2 - (z - MUD_DRUM.z) ** 2) - 0.03;
    for (let i = 0; i < BANK.colsX; i++) {
      const x = -HALF_L + 0.06 + ((2 * HALF_L - 0.12) * i) / (BANK.colsX - 1);
      bank.push({ geometry: new THREE.CylinderGeometry(BANK.r, BANK.r, top - bottom, 7, 1, true), position: [x, (top + bottom) / 2, z] });
    }
  }

  // Separators: a row of slanted baffles and the dry pipe under the crown of the drum.
  const seps: MergePart[] = [cyl(0.045, 3.4, [0, STEAM_DRUM.y + 0.44, STEAM_DRUM.z], ALONG_X, 12)];
  for (let i = 0; i < 17; i++) {
    for (const s of [-1, 1]) {
      seps.push({ geometry: new THREE.BoxGeometry(0.012, 0.16, 0.24), position: [-1.6 + i * 0.2, STEAM_DRUM.y + 0.31, STEAM_DRUM.z + s * 0.13], rotation: [0, s * 0.6, 0.25] });
    }
  }
  seps.push(box([3.4, 0.012, 0.56], [0, STEAM_DRUM.y + 0.225, STEAM_DRUM.z]));

  const [bx, by, bz] = BURNER;
  const windbox = mergeStaticParts([
    box([0.62, 1.1, 1.05], [bx - 0.34, by, bz]),
    cyl(0.4, 0.1, [bx - 0.7, by, bz], ALONG_X, 28),
    cyl(0.2, 0.3, [bx - 0.85, by, bz], ALONG_X, 20),
    box([0.2, 0.26, 0.2], [bx - 0.9, by + 0.27, bz]),
  ]);
  const gasTrain = mergeStaticParts([
    cyl(0.04, 1.28, [bx - 0.86, by - 0.72, bz + 0.42], undefined, 12),
    cyl(0.04, 0.42, [bx - 0.86, by - 0.08, bz + 0.21], ALONG_Z, 12),
    box([0.14, 0.18, 0.14], [bx - 0.86, 0.9, bz + 0.42]),
    box([0.14, 0.18, 0.14], [bx - 0.86, 0.55, bz + 0.42]),
  ]);
  const [fx, fy, fz] = FAN;
  const fan = mergeStaticParts([
    cyl(0.4, 0.34, [fx, fy + 0.02, fz], ALONG_Z, 32),
    cyl(0.2, 0.1, [fx, fy + 0.02, fz + 0.21], ALONG_Z, 24),
    box([0.7, 0.16, 0.7], [fx, 0.12, fz - 0.1]),
    cyl(0.15, 0.4, [fx, fy + 0.02, fz - 0.42], ALONG_Z, 20),
  ]);
  const duct = mergeStaticParts([box([0.34, 0.62, 0.34], [fx + 0.2, fy + 0.6, fz]), box([bx - 0.65 - fx - 0.03, 0.34, 0.34], [(bx - 0.65 + fx + 0.03) / 2, by - 0.2, fz])]);

  const stack = mergeStaticParts([
    box([0.7, 1.0, 0.36], [STACK.x, 1.8, (CASING.z0 + STACK.z) / 2]),
    cyl(STACK.r, STACK.top - 0.3, [STACK.x, (STACK.top + 0.3) / 2, STACK.z], undefined, 32),
    cyl(STACK.r + 0.03, 0.05, [STACK.x, STACK.top, STACK.z], undefined, 32),
    cyl(STACK.r + 0.03, 0.05, [STACK.x, 3.4, STACK.z], undefined, 32),
    box([0.8, 0.3, 0.8], [STACK.x, 0.15, STACK.z]),
  ]);

  const [gx, gy, gz] = GLASS;
  const glassBody = mergeStaticParts([
    ...[-1, 1].flatMap((s): MergePart[] => [
      cyl(0.022, 0.42, [gx + 0.16, gy + s * (GLASS_HALF + 0.06), gz], ALONG_X, 10),
      box([0.09, 0.09, 0.09], [gx, gy + s * (GLASS_HALF + 0.06), gz]),
    ]),
    box([0.02, 2 * GLASS_HALF + 0.06, 0.12], [gx + 0.05, gy, gz]),
    // Low-water cutout chamber.
    cyl(0.07, 0.34, [gx + 0.06, gy - 0.02, gz + 0.24], undefined, 16),
    cyl(0.02, 0.24, [gx + 0.03, gy - 0.12, gz + 0.12], ALONG_Z, 8),
  ]);
  const glassColumn = new THREE.CylinderGeometry(0.026, 0.026, 1, 14).translate(0, 0.5, 0);

  const [rx, ry, rz] = RELIEF;
  const relief = mergeStaticParts([
    cyl(0.07, 0.3, [rx, ry - 0.24, rz], undefined, 16),
    cyl(0.13, 0.03, [rx, ry - 0.08, rz], undefined, 20),
    { geometry: new THREE.CylinderGeometry(0.1, 0.12, 0.2, 18), position: [rx, ry + 0.03, rz] },
    { geometry: new THREE.CylinderGeometry(0.055, 0.075, 0.32, 14), position: [rx, ry + 0.28, rz] },
    cyl(0.02, 0.1, [rx, ry + 0.48, rz], undefined, 8),
    cyl(0.065, 0.26, [rx - 0.19, ry + 0.03, rz], ALONG_X, 16),
    cyl(0.065, 1.1, [rx - 0.32, ry + 0.56, rz], undefined, 16),
  ]);
  const drumFittings = mergeStaticParts([cyl(0.03, 0.4, [GAUGE[0], GAUGE[1] - 0.24, GAUGE[2]], undefined, 10)]);

  const base = mergeStaticParts([box([4.5, 0.12, 3.4], [0, 0.06, 0])]);
  const skid = mergeStaticParts([
    ...[-1, 1].flatMap((s): MergePart[] => [box([4.1, 0.2, 0.14], [0, 0.22, s * 1.25 + 0.06])]),
    ...[-1.6, 0, 1.6].map((x): MergePart => box([0.12, 0.2, 2.6], [x, 0.22, 0.06])),
    ...[-1.5, 1.5].map((x): MergePart => box([0.14, 0.2, 0.5], [x, MUD_DRUM.y - MUD_DRUM.r - 0.04, MUD_DRUM.z])),
  ]);

  return {
    casing: mergeStaticParts(casing), front: mergeStaticParts(front), lining: mergeStaticParts(lining),
    steamDrum: mergeStaticParts(drumParts(STEAM_DRUM, false)), steamDrumCut: mergeStaticParts(drumParts(STEAM_DRUM, true)),
    mudDrum: mergeStaticParts(drumParts(MUD_DRUM, false)),
    tubes: wallTubes(false), tubesCut: wallTubes(true), bank: mergeStaticParts(bank), separators: mergeStaticParts(seps),
    windbox, gasTrain, fan, duct, stack, glassBody, glassColumn, relief, drumFittings, base, skid,
    flame: flameGeo(), disc: new THREE.CircleGeometry(TUBE_R, 12).rotateX(-Math.PI / 2), dot: new THREE.SphereGeometry(1, 7, 5),
    plume: new THREE.CylinderGeometry(0.42, 0.06, 1, 16, 1, true).translate(0, 0.5, 0),
    foam: new THREE.BoxGeometry(2 * STEAM_DRUM.halfL, 1, 1),
    mouth: mouth(),
  };
}
let _geos: ReturnType<typeof buildGeos> | null = null;
const getGeos = () => (_geos ??= buildGeos());

// ---------------------------------------------------------------- colours and paths

const COLD = new THREE.Color('#2563eb');
const MIDC = new THREE.Color('#22c55e');
const WARM = new THREE.Color('#f59e0b');
const HOT = new THREE.Color('#ef4444');
const TUBE_STEEL = new THREE.Color('#7d8288');
const EMBER = new THREE.Color('#d92b08');
const YELLOW_HOT = new THREE.Color('#ffc14d');

/** Metal temperature as colour: blue near 150 °C, red at the tube limit and beyond. */
function tempColor(t: number, limit: number, out: THREE.Color): THREE.Color {
  const u = THREE.MathUtils.clamp((t - 150) / (limit - 150), 0, 1);
  if (u < 0.33) return out.copy(COLD).lerp(MIDC, u / 0.33);
  if (u < 0.7) return out.copy(MIDC).lerp(WARM, (u - 0.33) / 0.37);
  return out.copy(WARM).lerp(HOT, (u - 0.7) / 0.3);
}

function hash(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Flue gas: down the furnace, round the far end, back through the bank and up the stack. */
const GAS_PATH = new THREE.CatmullRomCurve3(
  ([[-1.8, 1.65, 0.62], [0.6, 1.7, 0.62], [1.6, 1.75, 0.35], [1.65, 1.8, -0.5], [0.6, 1.8, -0.7], [-1.0, 1.8, -0.75], [-1.45, 1.8, -1.35], [STACK.x, 2.4, STACK.z], [STACK.x, 5.9, STACK.z]] as const).map((p) => new THREE.Vector3(...p)),
);
const BUBBLES = 60;
const WATER_DOTS = 180;
const GAS_DOTS = 60;

export interface SteamBoilerModelProps {
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  boilerState?: Boiler3dState;
  overlays?: StageOverlays3D;
  dark?: boolean;
  lowPower?: boolean;
  preview?: boolean;
  /** Without its steam, feed and blowdown lines: the power station brings its own. */
  bare?: boolean;
  selectedPartId?: string | null;
  highlightedPartId?: string | null;
  /** The set a bar button lights together; counts while its part is the one selected. */
  litPartIds?: readonly string[] | null;
  onPartSelect?: (partId: string | null, hit?: StageProbeHit) => void;
  onPartHover?: (part: { id: string; label: string } | null) => void;
}

export const SteamBoilerModel = memo(function SteamBoilerModel({
  shellMode = 'assembled',
  colorMode = 'realistic',
  boilerState,
  overlays = DEFAULT_OVERLAYS_3D,
  dark = false,
  lowPower = false,
  preview = false,
  bare = false,
  selectedPartId = null,
  highlightedPartId = null,
  litPartIds = null,
  onPartSelect,
  onPartHover,
}: SteamBoilerModelProps) {
  const s = boilerState ?? baselineBoiler3dState();
  const own = useMemo(() => ({ set: createIndustrialMaterialSet(dark) }), [dark]);
  useSafeDispose(own, (o) => o.set.dispose());
  const mats = own.set;
  const ghostMats = useMemo(() => createGhostMaterialSet(mats), [mats]);
  const lit = useMemo(() => new LitMaterials(), []);
  useSafeDispose(lit, (l) => l.dispose());
  const g = getGeos();
  const m = getMats(dark);
  const kit = getPipingMaterials(dark);

  const cut = shellMode === 'cutaway';
  const glass = shellMode === 'glass';
  const inside = cut || glass;

  /* ------------------------------------------------------------ selection */
  const focus = partFocus(highlightedPartId, selectedPartId, litPartIds);
  const ghosted = (id: string) => Boolean(overlays.ghost && focus.id && !focus.has(id));
  const isLit = (id: string) => Boolean(overlays.ghost && focus.has(id));
  const shown = (id: string) => !overlays.isolate || !focus.id || focus.has(id);
  const pick = (id: string, mat: THREE.Material): THREE.Material => (ghosted(id) ? ghostMats.ghostSteel : isLit(id) ? lit.of(mat) : mat);
  /** The kit's valves and gauges take a whole material set. */
  const litSet = useMemo(() => lit.setOf(mats), [lit, mats]);
  const setFor = (id: string) => (ghosted(id) ? ghostMats : isLit(id) ? litSet : mats);
  const lineGhost = (id: string) => (ghosted(id) ? ghostMats.ghostSteel : isLit(id) ? lit.of(kit.paint) : undefined);
  const bind = (id: string, label: string) => {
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
  const shell = (id: string, mat: THREE.Material) => (glass ? (ghosted(id) ? mats.ghostAccent : mats.glassShell) : pick(id, mat));
  const tubeMat = pick('furnace_tubes', m.tube);
  const drumsFade = ghosted('steam_drum');
  const bankFades = ghosted('generating_bank');

  /* ------------------------------------------------------------ live parts */
  const drumRef = useRef<THREE.Group>(null);
  const tubesRef = useRef<THREE.Group>(null);
  const casingRef = useRef<THREE.Group>(null);
  const burnerRef = useRef<THREE.Group>(null);
  const flameRef = useRef<THREE.Group>(null);
  const glassRef = useRef<THREE.Mesh>(null);
  const foamRef = useRef<THREE.Mesh>(null);
  const plumeRef = useRef<THREE.Mesh>(null);
  const bubblesRef = useRef<THREE.InstancedMesh>(null);
  const waterDotsRef = useRef<THREE.InstancedMesh>(null);
  const gasDotsRef = useRef<THREE.InstancedMesh>(null);
  const boreRef = useRef<THREE.InstancedMesh>(null);
  const water = useMemo(() => waterGeo(), []);
  useSafeDispose(water, (w) => w.dispose());
  const cutTubes = useMemo(() => Array.from({ length: WALL_TUBES }, (_, i) => tubeX(i)).filter((x) => Math.abs(x) < CUT_X), []);
  const loop = useMemo(() => wallCurve(), []);
  const scratch = useMemo(() => ({ o: new THREE.Object3D(), p: new THREE.Vector3(), c: new THREE.Color() }), []);
  const live = useRef<Record<'t' | 'fire' | 'soot' | 'depth' | 'written' | 'level' | 'metal' | 'scale' | 'steam' | 'relief' | 'explode', number>>({ t: 0, fire: s.firingFrac, soot: s.sootFrac, depth: STEAM_DRUM.r, written: -1, level: s.levelPct, metal: s.tubeMetalC, scale: -1, steam: s.steamFrac, relief: 0, explode: overlays.explode });

  const nBubbles = lowPower ? 24 : BUBBLES;
  const nWater = lowPower ? 80 : WATER_DOTS;
  const nGas = lowPower ? 26 : GAS_DOTS;

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const L = live.current;
    const { o, p } = scratch;
    L.t += dt;
    const toward = (from: number, to: number, tau: number) => from + (to - from) * (1 - Math.exp(-dt / tau));
    L.fire = toward(L.fire, s.firingFrac, 0.5);
    L.soot = toward(L.soot, s.sootFrac, 0.6);
    L.level = toward(L.level, s.levelPct, 1.4);
    L.metal = toward(L.metal, s.tubeMetalC, 1.8);
    L.steam = toward(L.steam, s.steamFrac, 0.8);
    L.relief = toward(L.relief, s.reliefFrac, 0.25);
    L.depth = toward(L.depth, s.dryFrac > 0 ? 0.004 : STEAM_DRUM.r + GLASS_HALF * (s.levelPct / 50 - 1), 1.4);
    L.explode = THREE.MathUtils.damp(L.explode, overlays.explode, 8, dt);

    const { u1, u2, u3 } = computeTeardownFactors(L.explode);
    if (casingRef.current) casingRef.current.position.z = TEARDOWN.casingZ * u1;
    if (tubesRef.current) tubesRef.current.position.z = TEARDOWN.tubesZ * u2;
    if (drumRef.current) drumRef.current.position.y = TEARDOWN.drumY * u3;
    if (burnerRef.current) burnerRef.current.position.x = TEARDOWN.burnerX * u3;

    // Flame: longer with more fire, blue at the root, sooty orange when it is short of air.
    if (flameRef.current) {
      const on = inside && L.fire > 0.02 && L.explode < 0.05;
      flameRef.current.visible = on;
      if (on) {
        const flick = 1 + 0.05 * Math.sin(L.t * 17) + 0.035 * Math.sin(L.t * 29.3);
        const len = (0.7 + 2.3 * L.fire) * flick;
        const rad = (0.22 + 0.26 * L.fire) * (1 + 0.25 * L.soot);
        const [outer, mid, core] = flameRef.current.children as THREE.Mesh[];
        outer.scale.set(len, rad, rad);
        mid.scale.set(len * 0.74, rad * 0.68, rad * 0.68);
        core.scale.set(len * 0.34, rad * 0.5, rad * 0.5);
        m.flameCore.opacity = 0.5 * (1 - 0.8 * L.soot);
        m.flameOuter.opacity = 0.32 + 0.25 * L.soot;
      }
    }

    // Tube steel: its temperature as colour, or real incandescence (steel shows red from about 500 °C).
    if (colorMode === 'temperature') {
      tempColor(L.metal, s.metalLimitC, m.tube.color);
      m.tube.emissive.setScalar(0);
      tempColor(s.steamTempC, s.metalLimitC, m.bank.color);
    } else {
      const heat = THREE.MathUtils.clamp((L.metal - 500) / 700, 0, 1);
      m.tube.color.copy(TUBE_STEEL);
      m.tube.emissive.copy(EMBER).lerp(YELLOW_HOT, heat * heat);
      m.tube.emissiveIntensity = heat > 0 ? 0.25 + 1.3 * heat : 0;
      m.bank.color.set('#747a80');
    }
    // The glowing copy used while Gibbs points at the tubes follows the same steel colour.
    if (tubeMat !== m.tube && tubeMat !== ghostMats.ghostSteel) (tubeMat as THREE.MeshStandardMaterial).color.copy(m.tube.color);

    if (Math.abs(L.depth - L.written) > 0.002) {
      writeWater(water, L.depth);
      L.written = L.depth;
    }
    if (glassRef.current) glassRef.current.scale.y = Math.max(0.001, 2 * GLASS_HALF * (L.level / 100));
    const surface = STEAM_DRUM.y - STEAM_DRUM.r + L.depth;
    if (foamRef.current) {
      foamRef.current.visible = inside && s.foaming;
      foamRef.current.position.set(0, surface + 0.07, STEAM_DRUM.z);
      foamRef.current.scale.set(0.98, 0.15 + 0.012 * Math.sin(L.t * 4), 2 * STEAM_DRUM.r * 0.9);
    }
    if (plumeRef.current) {
      plumeRef.current.visible = L.relief > 0.02;
      const f = 1 + 0.06 * Math.sin(L.t * 23);
      plumeRef.current.scale.set(0.5 + L.relief * f, (0.5 + 1.3 * L.relief) * f, 0.5 + L.relief * f);
    }

    const bubbles = bubblesRef.current;
    if (bubbles) {
      bubbles.visible = inside && L.steam > 0.02 && !drumsFade;
      if (bubbles.visible) {
        const active = nBubbles * Math.min(1, 0.2 + L.steam);
        for (let i = 0; i < nBubbles; i++) {
          const ph = (hash(i, 1) + L.t * (0.35 + 0.3 * hash(i, 2))) % 1;
          const top = surface + 0.34 * ph;
          // The lower half of its life is a bubble in the water, the upper half a wisp above it.
          const y = ph < 0.5 ? surface - L.depth * 0.6 * (1 - 2 * ph) : top;
          o.position.set(-1.6 + 3.2 * hash(i, 3), y, STEAM_DRUM.z + (hash(i, 4) - 0.35) * 0.55);
          o.scale.setScalar(i < active ? (ph < 0.5 ? 0.012 : 0.02 * (1.6 - ph)) : 0);
          o.updateMatrix();
          bubbles.setMatrixAt(i, o.matrix);
        }
        bubbles.instanceMatrix.needsUpdate = true;
      }
    }

    // Water circulating: up the D-shaped furnace tubes, down the back of the bank.
    const dots = waterDotsRef.current;
    if (dots) {
      dots.visible = overlays.flowPath && inside && L.steam > 0.02 && L.explode < 0.05 && s.dryFrac < 0.99;
      if (dots.visible) {
        for (let i = 0; i < nWater; i++) {
          const ph = (hash(i, 5) + L.t * (0.1 + 0.14 * L.steam)) % 1;
          if (i % 3 === 0) {
            const x = -HALF_L + 0.06 + 2 * (HALF_L - 0.06) * hash(i, 6);
            o.position.set(x, bankFades ? -10 : THREE.MathUtils.lerp(STEAM_DRUM.y - 0.4, MUD_DRUM.y + 0.3, ph), STEAM_DRUM.z + 2 * BANK.pitchZ + BANK.r + 0.015);
          } else {
            loop.getPoint(1 - ph, p);
            const x = tubeX(Math.floor(hash(i, 7) * WALL_TUBES));
            const open = cut && Math.abs(x) < CUT_X && p.z > FURNACE.z1 - 0.12 && p.y > CUT_LOW_Y && p.y < CUT_HIGH_Y;
            // Drawn just outside the tube, on the side that faces the viewer.
            o.position.set(x, open ? -10 : p.y + (p.y > 2.6 ? TUBE_R : 0), p.z + (p.y < 2.6 ? TUBE_R : 0));
          }
          o.scale.setScalar(0.034);
          o.updateMatrix();
          dots.setMatrixAt(i, o.matrix);
        }
        dots.instanceMatrix.needsUpdate = true;
      }
    }
    const gas = gasDotsRef.current;
    if (gas) {
      gas.visible = overlays.heatPath && inside && L.fire > 0.02 && L.explode < 0.05;
      if (gas.visible) {
        for (let i = 0; i < nGas; i++) {
          GAS_PATH.getPoint((hash(i, 8) + L.t * (0.05 + 0.1 * L.fire)) % 1, p);
          o.position.set(p.x + (hash(i, 9) - 0.5) * 0.25, p.y + (hash(i, 10) - 0.5) * (p.y < 2.2 ? 0.9 : 0.2), p.z + (hash(i, 11) - 0.5) * 0.25);
          o.scale.setScalar(0.024);
          o.updateMatrix();
          gas.setMatrixAt(i, o.matrix);
        }
        gas.instanceMatrix.needsUpdate = true;
      }
    }
    // Scale narrows the open bore of each cut tube. Drawn about seven times thicker than life.
    const bore = boreRef.current;
    if (bore && L.scale !== s.scaleMm) {
      L.scale = s.scaleMm;
      const open = 0.86 * Math.max(0.2, 1 - (7 * s.scaleMm) / (TUBE_R * 1000));
      cutTubes.forEach((x, i) => {
        o.position.set(x, g.mouth.y + 0.006, g.mouth.z);
        o.scale.set(open, 1, open);
        o.updateMatrix();
        bore.setMatrixAt(i, o.matrix);
      });
      o.scale.setScalar(1);
      bore.instanceMatrix.needsUpdate = true;
    }
  });

  const setScaleDiscs = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    const o = new THREE.Object3D();
    cutTubes.forEach((x, i) => {
      o.position.set(x, g.mouth.y + 0.003, g.mouth.z);
      o.scale.set(0.9, 1, 0.9);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };

  // Steam and feed lines are fixed to the drum, so they leave the picture once it lifts.
  const piped = overlays.explode < 0.02 && !bare;
  const readFeed = useMemo(() => () => s.feedOpenPct, [s.feedOpenPct]);
  const line = (points: ReadonlyArray<V3>, radius: number, label: string) => ({ points, radius, service: 'water' as const, label, labelSide: [0, 0, 1] as V3 });

  return (
    <group name="b101">
      <mesh geometry={g.base} material={kit.concrete} receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={g.skid} material={kit.structure} raycast={NO_RAYCAST} visible={!overlays.isolate} />

      <group ref={casingRef}>
        <group visible={shown('casing')} {...bind('casing', 'Insulated casing')}>
          <mesh geometry={g.casing} material={shell('casing', m.clad)} castShadow={!glass} receiveShadow />
          <mesh geometry={g.front} material={shell('casing', m.clad)} castShadow={!glass} visible={!cut} />
          <mesh geometry={g.lining} material={pick('casing', m.refractory)} visible={inside} raycast={NO_RAYCAST} />
        </group>
        <group visible={shown('stack')} {...bind('stack', 'Flue stack')}>
          <mesh geometry={g.stack} material={pick('stack', mats.stainlessShell)} castShadow />
        </group>
      </group>

      <group visible={shown('mud_drum')} {...bind('mud_drum', 'Mud drum')}>
        <mesh geometry={g.mudDrum} material={pick('mud_drum', m.drum)} castShadow />
      </group>
      <group visible={shown('generating_bank')} {...bind('generating_bank', 'Generating bank')}>
        <mesh geometry={g.bank} material={pick('generating_bank', m.bank)} />
      </group>

      <group ref={tubesRef} visible={shown('furnace_tubes')} {...bind('furnace_tubes', 'Furnace tubes')}>
        <mesh geometry={cut ? g.tubesCut : g.tubes} material={tubeMat} castShadow userData={{ noBatch: true }} />
        <group visible={cut && !ghosted('furnace_tubes')}>
          <instancedMesh ref={setScaleDiscs} args={[g.disc, m.scale, cutTubes.length]} frustumCulled={false} raycast={NO_RAYCAST} />
          <instancedMesh ref={boreRef} args={[g.disc, m.bore, cutTubes.length]} frustumCulled={false} raycast={NO_RAYCAST} />
        </group>
      </group>

      <group ref={drumRef}>
        <group visible={shown('steam_drum')} {...bind('steam_drum', 'Steam drum')}>
          <mesh geometry={cut ? g.steamDrumCut : g.steamDrum} material={shell('steam_drum', m.drum)} castShadow={!glass} />
          <mesh geometry={g.drumFittings} material={pick('steam_drum', mats.stainlessShell)} raycast={NO_RAYCAST} />
          <mesh geometry={water} material={ghosted('steam_drum') ? ghostMats.ghostSteel : m.water} visible={inside} renderOrder={1} frustumCulled={false} userData={{ noBatch: true }} raycast={NO_RAYCAST} />
          <mesh ref={foamRef} geometry={g.foam} material={m.foam} renderOrder={2} userData={{ noBatch: true }} raycast={NO_RAYCAST} />
          <instancedMesh ref={bubblesRef} args={[g.dot, m.bubble, nBubbles]} renderOrder={3} frustumCulled={false} raycast={NO_RAYCAST} />
        </group>
        <group visible={inside && shown('separators')} {...bind('separators', 'Steam separators')}>
          <mesh geometry={g.separators} material={pick('separators', mats.stainlessShell)} />
        </group>
        <group visible={shown('gauge_glass')} {...bind('gauge_glass', 'LG-110 · Gauge glass and low-water cutout')}>
          <mesh geometry={g.glassBody} material={pick('gauge_glass', mats.castIron)} />
          <mesh ref={glassRef} geometry={g.glassColumn} material={pick('gauge_glass', m.glassWater)} position={[GLASS[0], GLASS[1] - GLASS_HALF, GLASS[2]]} userData={{ noBatch: true }} />
        </group>
        <group visible={shown('pressure_gauge')} {...bind('pressure_gauge', 'PI-110 · Drum pressure')}>
          <PressureGauge position={[GAUGE[0], GAUGE[1], GAUGE[2] + 0.05]} label="PI-110" unit="bar g" fraction={Math.min(0.97, Math.max(0.03, s.pressureBarG / 20))} radius={0.12} ghosted={ghosted('pressure_gauge')} mats={setFor('pressure_gauge')} />
        </group>
        <group visible={shown('relief_valve')} {...bind('relief_valve', 'PSV-110 · Relief valve')}>
          <mesh geometry={g.relief} material={pick('relief_valve', mats.valveRed)} castShadow />
          <mesh ref={plumeRef} geometry={g.plume} material={m.plume} position={[RELIEF[0] - 0.32, RELIEF[1] + 1.11, RELIEF[2]]} renderOrder={5} userData={{ noBatch: true }} raycast={NO_RAYCAST} />
        </group>
      </group>

      <group ref={burnerRef} visible={shown('burner')} {...bind('burner', 'BR-110 · Gas burner')}>
        <mesh geometry={g.windbox} material={pick('burner', m.burner)} castShadow />
        <mesh geometry={g.gasTrain} material={pick('burner', m.gasPipe)} />
      </group>
      <group ref={flameRef} position={[BURNER[0] + 0.1, BURNER[1], BURNER[2]]}>
        <mesh geometry={g.flame} material={m.flameOuter} renderOrder={4} raycast={NO_RAYCAST} />
        <mesh geometry={g.flame} material={m.flameMid} renderOrder={5} raycast={NO_RAYCAST} />
        <mesh geometry={g.flame} material={m.flameCore} renderOrder={6} raycast={NO_RAYCAST} />
      </group>
      <group visible={shown('fan')} {...bind('fan', 'FD-110 · Forced-draught fan')}>
        <mesh geometry={g.fan} material={pick('fan', m.burner)} castShadow />
        <mesh geometry={g.duct} material={pick('fan', mats.stainlessShell)} visible={overlays.explode < 0.02} />
      </group>

      <group visible={piped && shown('steam_line')} {...bind('steam_line', 'Main steam line')}>
        <PipeLine
          spec={{ ...line(STEAM_LINE, STEAM_R, 'S-110  6"-HS'), finish: 'insulated', insulation: 0.04 }}
          mats={mats} dark={dark} ghost={lineGhost('steam_line')}
          inline={[{ at: lineDistanceAt(STEAM_LINE, STEAM_R, [2.2, 4.35, -0.75]), length: gateValveLength(STEAM_R), render: (pos, dir) => <HandwheelValve position={pos} flowDir={dir} pipeRadius={STEAM_R} mats={setFor('steam_line')} /> }]}
        />
      </group>
      <group visible={piped && shown('feed_valve')} {...bind('feed_valve', 'FV-110 · Feedwater valve')}>
        <PipeLine
          spec={line(FEED_LINE, SMALL_R, 'BFW-110  2"')}
          mats={mats} dark={dark} ghost={lineGhost('feed_valve')}
          inline={[{
            at: lineDistanceAt(FEED_LINE, SMALL_R, FEED_VALVE), length: controlValveLength(SMALL_R),
            render: (pos, dir) => (
              <ControlValve position={pos} flowDir={dir} upDir={[0, 0, 1]} pipeRadius={SMALL_R} openingPct={s.feedOpenPct} readOpening={readFeed} mats={setFor('feed_valve')} dark={dark} ghost={ghosted('feed_valve') ? ghostMats.ghostSteel : undefined} />
            ),
          }]}
        />
      </group>
      <group visible={!bare && shown('blowdown_valve')} {...bind('blowdown_valve', 'BD-110 · Blowdown valve')}>
        <PipeLine
          spec={line(BLOWDOWN_LINE, SMALL_R, 'BD-110  2"')}
          mats={mats} dark={dark} ghost={lineGhost('blowdown_valve')}
          inline={[{ at: lineDistanceAt(BLOWDOWN_LINE, SMALL_R, BLOWDOWN_VALVE), length: gateValveLength(SMALL_R), render: (pos, dir) => <HandwheelValve position={pos} flowDir={dir} stemDir={[0, 0, 1]} pipeRadius={SMALL_R} mats={setFor('blowdown_valve')} /> }]}
        />
      </group>

      <instancedMesh ref={waterDotsRef} args={[g.dot, m.waterDot, nWater]} frustumCulled={false} raycast={NO_RAYCAST} />
      <instancedMesh ref={gasDotsRef} args={[g.dot, m.gasDot, nGas]} frustumCulled={false} raycast={NO_RAYCAST} />
      <FlowArrows
        lines={BOILER_LINES}
        on={overlays.flowPath && piped && !overlays.isolate && !(overlays.ghost && focus.id)}
        read={(n, out) => {
          const { id, radius } = BOILER_LINES[n];
          out.speed = shownSpeed(id === 'steam' ? s.steamM3s : id === 'feed' ? s.feedM3s : s.blowdownM3s, radius);
          out.color = id === 'steam' ? FLOW_COLORS.vapour : id === 'feed' ? FLOW_COLORS.liquid : FLOW_COLORS.waterOut;
        }}
      />
    </group>
  );
});
