'use client';

/**
 * K-101, a three-wheel centrifugal gas compressor with its motor, gearbox, cooler and anti-surge recycle.
 * Still parts are merged per material and cached, so the static batcher folds them into a few draw calls.
 * What moves reads the solver: wheel speed, the gas and its temperature, the valves and, in surge, the
 * beat of the flow model: the gas turns back, the gauge swings and the shaft shuttles along its bearing.
 */
import { memo, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import {
  ANALYSER, AXIS_Y, BEARING_X, CASING, CHECK_VALVE, COOLER, DIFFUSER_R, DISCHARGE_R, DISCHARGE_VALVE, DISCHARGE_X, EYE_R, FLOW_METER,
  GAS_INSIDE, GAUGE, GEARBOX, HOT_LINE, MOTOR, OUT_LINE, RECYCLE_LINE, RECYCLE_R, RECYCLE_VALVE, SEAL_X, SHAFT, STRAINER, SUCTION_LINE,
  SUCTION_R, SUCTION_X, TEARDOWN, VOLUTE, WHEEL_R, WHEELS,
} from '@/lib/compressor/layout';
import { baselineCompressor3dState, type Compressor3dState } from '@/lib/compressor/state3d';
import { mergeStaticParts, type MergePart } from '@/lib/three/geometryMerge';
import { LitMaterials } from '@/lib/three/litMaterials';
import { partFocus } from '@/lib/three/partFocus';
import { createGhostMaterialSet, createIndustrialMaterialSet } from '@/lib/three/pbr';
import { PressureGauge } from '@/lib/three/pipeBuilder';
import { controlValveLength, getPipingMaterials, lineDistanceAt, type V3 } from '@/lib/three/pipingKit';
import type { StageProbeHit } from '@/lib/three/probe';
import { computeTeardownFactors } from '@/lib/three/spatialRegistry';
import { type ColorMode3D, DEFAULT_OVERLAYS_3D, type ShellMode, type StageOverlays3D } from '@/lib/three/types';
import { useSafeDispose } from '@/lib/three/useDispose';
import { FLOW_COLORS, flowLine } from '@/lib/three/flowLines';
import { FlowArrows } from './FlowArrows';
import { ControlValve, PipeLine } from './Piping';

const NO_RAYCAST = () => null;
type P3 = [number, number, number];
type XR = readonly [number, number];
const ALONG_X: P3 = [0, 0, Math.PI / 2];
const ALONG_Z: P3 = [Math.PI / 2, 0, 0];
/** The window the cutaway opens: centred a little above straight-on. Angle 0 faces +Z, negative is up. */
const CUT_MID = -0.28;
const CUT_HALF = 1.32;
/** A wheel at 12,000 rpm is a blur, so it is drawn at two turns a second. */
const SPIN = 2 * Math.PI * 2;
/** The shaft really moves a fraction of a millimetre in surge. Drawn about thirty times larger. */
const SHUTTLE_M = 0.014;

// ---------------------------------------------------------------- materials (cached per theme)

function makeMaterials(dark: boolean) {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  return {
    casing: std({ color: dark ? '#6f9cb8' : '#6a97b4', roughness: 0.46, metalness: 0.4 }),
    cut: std({ color: '#b4503c', roughness: 0.72, metalness: 0.05, side: THREE.DoubleSide }),
    still: std({ color: dark ? '#9aa4ad' : '#b3bcc4', roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide }),
    volute: std({ color: dark ? '#7f8d99' : '#98a6b2', roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide }),
    wheel: std({ color: '#d5a052', roughness: 0.3, metalness: 0.7, side: THREE.DoubleSide }),
    shaft: std({ color: '#d8dee4', roughness: 0.22, metalness: 0.85 }),
    bronze: std({ color: '#c98b3c', roughness: 0.38, metalness: 0.65, side: THREE.DoubleSide }),
    seal: std({ color: '#33a08d', roughness: 0.4, metalness: 0.45, side: THREE.DoubleSide }),
    motor: std({ color: dark ? '#5d7f9e' : '#52738f', roughness: 0.5, metalness: 0.35 }),
    gear: std({ color: dark ? '#8493a1' : '#75869a', roughness: 0.5, metalness: 0.4 }),
    guard: std({ color: '#e2b311', roughness: 0.5, metalness: 0.15 }),
    basket: std({ color: '#c9ced3', roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide }),
    dirt: std({ color: '#5a4327', roughness: 1, metalness: 0, side: THREE.DoubleSide }),
    box: std({ color: dark ? '#cfd6dc' : '#e6eaee', roughness: 0.5, metalness: 0.1 }),
    screen: std({ color: '#0d2430', roughness: 0.3, emissive: '#1aa3c4', emissiveIntensity: 0.55 }),
    gas: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
  };
}
type Mats = ReturnType<typeof makeMaterials>;
const _mats: Partial<Record<'dark' | 'light', Mats>> = {};
function getMats(dark: boolean): Mats {
  return (_mats[dark ? 'dark' : 'light'] ??= makeMaterials(dark));
}

// ---------------------------------------------------------------- geometry (cached)

const box = (size: P3, position: P3): MergePart => ({ geometry: new THREE.BoxGeometry(...size), position });
const cyl = (r: number, len: number, position: P3, rotation?: P3, seg = 28): MergePart => ({ geometry: new THREE.CylinderGeometry(r, r, len, seg), position, rotation });
const inWindow = (phi: number) => Math.abs(Math.atan2(Math.sin(phi - CUT_MID), Math.cos(phi - CUT_MID))) < CUT_HALF;
/** A point at distance x along the shaft, r from it, turned by phi. */
const around = (x: number, r: number, phi: number): P3 => [x, AXIS_Y - r * Math.sin(phi), r * Math.cos(phi)];

/** A solid turned about the shaft from a closed outline of [x, radius]; the cut leaves the window open. */
function turned(outline: readonly XR[], cut: boolean, seg = 48): { skin: MergePart[]; faces: MergePart[] } {
  let area = 0;
  outline.forEach(([x, r], i) => {
    const [x2, r2] = outline[(i + 1) % outline.length];
    area += r * x2 - r2 * x;
  });
  // Lathe normals point outwards when the outline runs this way round.
  const pts = area > 0 ? outline : [...outline].reverse();
  const [start, sweep] = cut ? [CUT_MID + CUT_HALF, 2 * Math.PI - 2 * CUT_HALF] : [0, 2 * Math.PI];
  // One lathe per edge keeps the corners crisp.
  const skin = pts.map(([x, r], i): MergePart => {
    const [x2, r2] = pts[(i + 1) % pts.length];
    return {
      geometry: new THREE.LatheGeometry([new THREE.Vector2(r, x), new THREE.Vector2(r2, x2)], cut ? Math.round(seg * 0.6) : seg, start, sweep),
      position: [0, AXIS_Y, 0], rotation: [0, 0, -Math.PI / 2],
    };
  });
  if (!cut) return { skin, faces: [] };
  const shape = new THREE.Shape(pts.map(([x, r]) => new THREE.Vector2(r, x)));
  const faces = [start, start + sweep].map((phi): MergePart => {
    const [s, c] = [Math.sin(phi), Math.cos(phi)];
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -s, c), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, c, s));
    return { geometry: new THREE.ShapeGeometry(shape).applyMatrix4(m), position: [0, AXIS_Y, 0] };
  });
  return { skin, faces };
}
const ring = (x0: number, x1: number, r0: number, r1: number): XR[] => [[x0, r0], [x0, r1], [x1, r1], [x1, r0]];

/** A surface through a grid of points, both sides drawn by its material. */
function sheet(rows: P3[][]): THREE.BufferGeometry {
  const w = rows[0].length;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  const idx: number[] = [];
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < w - 1; j++) {
      const a = i * w + j;
      idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  }
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** One wheel, centred on its rim at x = 0, eye facing -X, its front open so the blades show. */
function wheelGeo(): THREE.BufferGeometry {
  const hub = (a: number): XR => [-0.085 + 0.1 * Math.sin(a), WHEEL_R - 0.135 * Math.cos(a)];
  const tip = (a: number): XR => [-0.085 + 0.062 * Math.sin(a), WHEEL_R - (WHEEL_R - EYE_R) * Math.cos(a)];
  const N = 9;
  const angle = (i: number) => ((Math.PI / 2) * i) / N;
  const parts: MergePart[] = [
    { geometry: new THREE.LatheGeometry(Array.from({ length: N + 1 }, (_, i) => { const [x, r] = hub(angle(i)); return new THREE.Vector2(r, x); }), 40), rotation: [0, 0, -Math.PI / 2] },
    cyl(WHEEL_R, 0.014, [0.022, 0, 0], ALONG_X, 40),
    cyl(0.075, 0.04, [0.045, 0, 0], ALONG_X, 24),
  ];
  for (let b = 0; b < 17; b++) {
    const row = (edge: (a: number) => XR) => Array.from({ length: N + 1 }, (_, i): P3 => {
      const [x, r] = edge(angle(i));
      const phi = (b * 2 * Math.PI) / 17 - 1.05 * (i / N);
      return [x, -r * Math.sin(phi), r * Math.cos(phi)];
    });
    parts.push({ geometry: sheet([row(hub), row(tip)]) });
  }
  return mergeStaticParts(parts);
}

/** The scroll that gathers the gas: a tube wound once round the shaft, growing to the outlet at the top. */
function voluteGeo(cut: boolean): THREE.BufferGeometry {
  const N = 60;
  const top = -Math.PI / 2;
  const strips: P3[][][] = [[]];
  for (let i = 0; i <= N; i++) {
    const phi = top + 0.12 + ((2 * Math.PI - 0.12) * i) / N;
    const tube = VOLUTE.tube0 + (VOLUTE.tube1 - VOLUTE.tube0) * (i / N);
    if (cut && inWindow(phi)) {
      if (strips[strips.length - 1].length) strips.push([]);
      continue;
    }
    strips[strips.length - 1].push(Array.from({ length: 15 }, (_, k): P3 => {
      const a = (2 * Math.PI * k) / 14;
      return around(VOLUTE.x + tube * Math.sin(a), VOLUTE.r + 0.05 + tube * Math.cos(a), phi);
    }));
  }
  return mergeStaticParts(strips.filter((s) => s.length > 1).map((s) => ({ geometry: sheet(s) })));
}

function stillParts(cut: boolean) {
  const skin: MergePart[] = [];
  const faces: MergePart[] = [];
  const add = (o: readonly XR[]) => {
    const t = turned(o, cut);
    skin.push(...t.skin);
    faces.push(...t.faces);
  };
  WHEELS.forEach((w, i) => {
    // The wall in front of the wheel, following its blades, then the body that turns the gas back to the shaft.
    add([[w - 0.115, 0.115], [w - 0.115, 0.52], [w - 0.024, 0.52], [w - 0.024, 0.21], [w - 0.05, 0.165], [w - 0.085, 0.118]]);
    const last = i === WHEELS.length - 1;
    add(ring(w + 0.032, last ? w + 0.075 : w + 0.115, 0.082, last ? 0.31 : 0.36));
    if (last) return;
    for (let k = 0; k < 14; k++) {
      const phi = (k * 2 * Math.PI) / 14;
      if (cut && inWindow(phi)) continue;
      const g = new THREE.BoxGeometry(0.07, 0.17, 0.008).applyMatrix4(new THREE.Matrix4().makeRotationX(phi + Math.PI / 2));
      skin.push({ geometry: g, position: around(w + 0.16, 0.26, phi) });
    }
  });
  return { skin: mergeStaticParts(skin), faces: cut ? mergeStaticParts(faces) : null };
}

function casingParts(cut: boolean) {
  const { x0, x1, r, wall } = CASING;
  const skin: MergePart[] = [];
  const faces: MergePart[] = [];
  for (const o of [ring(x0, x1, r - wall, r), ring(x0 - 0.02, x0 + 0.06, 0.135, r - wall), ring(x1 - 0.06, x1 + 0.02, 0.135, r - wall), ring(x0 - 0.03, x0 + 0.05, r, r + 0.05), ring(x1 - 0.05, x1 + 0.03, r, r + 0.05)]) {
    const t = turned(o, cut, 60);
    skin.push(...t.skin);
    faces.push(...t.faces);
  }
  for (const x of [SUCTION_X, DISCHARGE_X]) skin.push(cyl((x === SUCTION_X ? SUCTION_R : DISCHARGE_R) + 0.03, 0.1, [x, AXIS_Y + r - 0.02, 0]));
  for (const x of [x0 + 0.2, x1 - 0.2]) skin.push(box([0.16, 0.42, 0.9], [x, AXIS_Y - r - 0.12, 0]));
  return { skin: mergeStaticParts(skin), faces: cut ? mergeStaticParts(faces) : null };
}

const STRAINER_LEN = 0.62;
const METER_LEN = 0.34;

function buildGeos() {
  const collarX = BEARING_X[1] + 0.13;
  /** The seal and bearing at one end of the shaft: 0 beside the gearbox, 1 at the thrust end. */
  const end = (i: 0 | 1) => {
    const sealAt = (cut: boolean) => mergeStaticParts([-0.032, 0, 0.032].flatMap((d) => turned(ring(SEAL_X[i] + d - 0.01, SEAL_X[i] + d + 0.01, 0.06, 0.13), cut, 32).skin));
    const x = BEARING_X[i];
    const housing = ring(x - 0.07, x + 0.07, 0.085, 0.2);
    const bearingAt = (cut: boolean) => mergeStaticParts([...turned(housing, cut, 32).skin, box([0.2, 0.62, 0.34], [x, AXIS_Y - 0.5, 0])]);
    return {
      seal: sealAt(false), sealCut: sealAt(true), bearing: bearingAt(false), bearingCut: bearingAt(true),
      faces: mergeStaticParts(turned(housing, true, 32).faces),
      pads: mergeStaticParts([
        ...turned(ring(x - 0.06, x + 0.06, 0.058, 0.084), true, 32).skin,
        // Thrust pads either side of the collar: the shaft leans on one ring of them, and in surge slams on both.
        ...(i === 1 ? [-0.034, 0.034] : []).flatMap((d) => Array.from({ length: 8 }, (_, k): MergePart => cyl(0.03, 0.02, around(collarX + d, 0.105, (k * Math.PI) / 4), ALONG_X, 14))),
      ]),
    };
  };
  const shaft = mergeStaticParts([
    cyl(SHAFT.r, SHAFT.x1 - SHAFT.x0, [(SHAFT.x0 + SHAFT.x1) / 2, 0, 0], ALONG_X, 28),
    cyl(0.14, 0.03, [collarX, 0, 0], ALONG_X, 32),
    cyl(0.11, 0.05, [SHAFT.x0 + 0.03, 0, 0], ALONG_X, 24),
    // A key and bolts, so the turning shows.
    ...[0, 1, 2, 3].map((k): MergePart => cyl(0.012, 0.07, [SHAFT.x0 + 0.03, 0.08 * Math.cos((k * Math.PI) / 2), 0.08 * Math.sin((k * Math.PI) / 2)], ALONG_X, 8)),
    box([0.16, 0.02, 0.02], [SHAFT.x1 - 0.1, SHAFT.r, 0]),
  ]);

  const mx = (MOTOR.x0 + MOTOR.x1) / 2;
  const ml = MOTOR.x1 - MOTOR.x0;
  const motor = mergeStaticParts([
    cyl(MOTOR.r, ml, [mx, AXIS_Y, 0], ALONG_X, 40),
    cyl(MOTOR.r * 0.9, ml + 0.12, [mx, AXIS_Y, 0], ALONG_X, 40),
    box([ml * 0.86, 0.34, 0.74], [mx, AXIS_Y + MOTOR.r + 0.08, 0]),
    ...Array.from({ length: 11 }, (_, i) => box([0.02, 0.3, 0.8], [MOTOR.x0 + 0.2 + (i * (ml - 0.4)) / 10, AXIS_Y + MOTOR.r + 0.08, 0])),
    box([ml * 0.9, 0.5, 0.2], [mx, AXIS_Y - MOTOR.r - 0.05, 0.32]), box([ml * 0.9, 0.5, 0.2], [mx, AXIS_Y - MOTOR.r - 0.05, -0.32]),
    box([0.42, 0.3, 0.2], [mx + 0.3, AXIS_Y, MOTOR.r + 0.06]),
  ]);
  const gx = (GEARBOX.x0 + GEARBOX.x1) / 2;
  const gl = GEARBOX.x1 - GEARBOX.x0;
  const gearbox = mergeStaticParts([
    box([gl, 0.52, 0.62], [gx, AXIS_Y - 0.22, 0]), box([gl + 0.08, 0.05, 0.72], [gx, AXIS_Y, 0]),
    { geometry: new THREE.CylinderGeometry(0.3, 0.3, gl - 0.06, 28, 1, false, 0, Math.PI), position: [gx, AXIS_Y, 0], rotation: [0, 0, Math.PI / 2], scale: [1.15, 1, 1] },
    box([gl, 0.5, 0.5], [gx, AXIS_Y - 0.7, 0]),
  ]);
  const guards = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(0.17, 0.17, GEARBOX.x0 - MOTOR.x1 + 0.02, 24), position: [(GEARBOX.x0 + MOTOR.x1) / 2, AXIS_Y, 0], rotation: ALONG_X },
    { geometry: new THREE.CylinderGeometry(0.15, 0.15, SHAFT.x0 - GEARBOX.x1, 24), position: [(SHAFT.x0 + GEARBOX.x1) / 2, AXIS_Y, 0], rotation: ALONG_X },
  ]);

  const [sx, sy, sz] = STRAINER;
  // The strainer body opens towards the viewer, so the basket shows.
  const strainer = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(0.23, 0.23, STRAINER_LEN - 0.12, 32, 1, true, 0.75, 2 * Math.PI - 1.5), position: [sx, sy, sz], rotation: ALONG_X },
    ...[-1, 1].map((s): MergePart => ({ geometry: new THREE.CylinderGeometry(s > 0 ? SUCTION_R : 0.23, s > 0 ? 0.23 : SUCTION_R, 0.08, 32, 1, true), position: [sx + s * (STRAINER_LEN / 2 - 0.03), sy, sz], rotation: [0, 0, -Math.PI / 2] })),
    cyl(0.13, 0.12, [sx, sy - 0.27, sz]), cyl(0.18, 0.04, [sx, sy - 0.34, sz]),
  ]);
  const basket = new THREE.ConeGeometry(0.17, STRAINER_LEN - 0.16, 28, 6, true).rotateZ(-Math.PI / 2).translate(sx, sy, sz);
  const [fx, fy, fz] = FLOW_METER;
  const meter = mergeStaticParts([
    cyl(SUCTION_R + 0.02, METER_LEN - 0.08, [fx, fy, fz], ALONG_X), ...[-1, 1].map((s) => cyl(SUCTION_R + 0.09, 0.03, [fx + s * (METER_LEN / 2 - 0.02), fy, fz], ALONG_X)),
    cyl(0.03, 0.2, [fx, fy + 0.24, fz]),
  ]);
  const meterHead = mergeStaticParts([box([0.24, 0.17, 0.14], [fx, fy + 0.4, fz])]);
  const meterScreen = mergeStaticParts([box([0.16, 0.08, 0.01], [fx, fy + 0.41, fz + 0.075])]);
  const cabinet = mergeStaticParts([box([0.3, 0.42, 0.16], [ANALYSER[0], ANALYSER[1], ANALYSER[2]])]);
  const cabinetScreen = mergeStaticParts([box([0.2, 0.12, 0.01], [ANALYSER[0], ANALYSER[1] + 0.08, ANALYSER[2] + 0.085])]);
  const tubing = mergeStaticParts([cyl(0.012, 0.3, [ANALYSER[0], ANALYSER[1] + 0.32, ANALYSER[2]], undefined, 8)]);

  const { x: cx, z: cz, r: cr, y0, y1 } = COOLER;
  const coolerShell = (cut: boolean) => mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(cr, cr, y1 - y0 - 0.3, 36, 1, true, cut ? 0.95 : 0, cut ? 2 * Math.PI - 1.9 : 2 * Math.PI), position: [cx, (y0 + y1) / 2, cz] },
    ...[[y1 - 0.1, 1], [y0 + 0.1, -1]].flatMap(([y, s]): MergePart[] => [
      cyl(cr + 0.05, 0.05, [cx, y - s * 0.04, cz], undefined, 36),
      { geometry: new THREE.SphereGeometry(cr, 32, 8, 0, Math.PI * 2, 0, Math.PI / 2), position: [cx, y - s * 0.02, cz], rotation: s > 0 ? undefined : [Math.PI, 0, 0], scale: [1, 0.4, 1] },
    ]),
    ...[0, 1, 2].map((k) => box([0.07, y0, 0.07], [cx + 0.22 * Math.cos(k * 2.1 + 0.5), y0 / 2, cz + 0.22 * Math.sin(k * 2.1 + 0.5)])),
    ...[0.8, 2.0].map((y) => cyl(0.05, 0.22, [cx - 0.2, y, cz - 0.36], ALONG_Z, 16)),
  ]);
  const tubes = mergeStaticParts(Array.from({ length: 37 }, (_, k): MergePart => {
    const rr = 0.27 * Math.sqrt((k + 0.3) / 37);
    const a = k * 2.39996;
    return cyl(0.016, y1 - y0 - 0.36, [cx + rr * Math.cos(a), (y0 + y1) / 2, cz + rr * Math.sin(a)], undefined, 7);
  }));

  const [kx, ky, kz] = CHECK_VALVE;
  const check = mergeStaticParts([
    { geometry: new THREE.SphereGeometry(0.17, 24, 14), position: [kx, ky, kz], scale: [1.15, 1, 1] }, cyl(0.12, 0.12, [kx, ky + 0.17, kz]), cyl(0.15, 0.03, [kx, ky + 0.24, kz]),
    ...[-1, 1].map((s) => cyl(DISCHARGE_R + 0.07, 0.035, [kx + s * 0.2, ky, kz], ALONG_X)), cyl(0.02, 0.2, [kx - 0.05, ky + 0.1, kz + 0.18], ALONG_Z, 10),
  ]);
  const arm = mergeStaticParts([box([0.2, 0.025, 0.02], [0.1, 0, 0]), cyl(0.045, 0.04, [0.2, 0, 0], ALONG_Z, 16)]);

  const base = mergeStaticParts([box([5.2, 0.14, 1.7], [-0.3, 0.07, 0]), box([2.9, 0.1, 1.3], [4.1, 0.05, -0.75])]);
  const skid = mergeStaticParts([
    ...[-0.42, 0.42].map((z) => box([4.9, 0.16, 0.14], [-0.3, 0.22, z])),
    // Frames that carry the overhead lines.
    ...[-2.35, 0.02, 2.35].flatMap((x): MergePart[] => [box([0.1, 3.2, 0.1], [x, 1.6, -1.15]), box([0.08, 0.08, 0.62], [x, 2.55, -0.86]), box([0.08, 0.08, 0.62], [x, 3.22, -0.86])]),
    box([0.12, 0.62, 0.12], [4.3, 0.4, -0.75]),
  ]);

  return {
    casing: casingParts(false), casingCut: casingParts(true), still: stillParts(false), stillCut: stillParts(true),
    volute: voluteGeo(false), voluteCut: voluteGeo(true), wheel: wheelGeo(), shaft,
    ends: [end(0), end(1)] as const,
    motor, gearbox, guards, strainer, basket, meter, meterHead, meterScreen, cabinet, cabinetScreen, tubing, cooler: coolerShell(false), coolerCut: coolerShell(true), tubes,
    check, arm, base, skid, dot: new THREE.SphereGeometry(1, 7, 5),
  };
}
let _geos: ReturnType<typeof buildGeos> | null = null;
const getGeos = () => (_geos ??= buildGeos());

// ---------------------------------------------------------------- the gas

/** Points along a pipe with rounded corners. */
function pipePoints(line: ReadonlyArray<V3>, bend: number): THREE.Vector3[] {
  const v = line.map((p) => new THREE.Vector3(...p));
  const out = [v[0]];
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i].clone().lerp(v[i - 1], Math.min(0.5, bend / v[i].distanceTo(v[i - 1])));
    const b = v[i].clone().lerp(v[i + 1], Math.min(0.5, bend / v[i].distanceTo(v[i + 1])));
    const c = new THREE.QuadraticBezierCurve3(a, v[i], b);
    for (let k = 0; k <= 6; k++) out.push(c.getPoint(k / 6));
  }
  out.push(v[v.length - 1]);
  return out;
}

interface Track {
  /** Evenly spaced; `inside` marks points given as [x, radius] that each dot places at its own angle. */
  p: Array<{ x: number; y: number; z: number; inside: boolean; heat: number }>;
  length: number;
}
/** Even steps along a path, so every dot moves at the same speed. */
function track(pieces: Array<{ pts: THREE.Vector3[]; inside?: boolean; heat: [number, number] }>, steps: number): Track {
  const all = pieces.flatMap(({ pts, inside = false, heat }) => pts.map((q, i) => ({ q, inside, heat: heat[0] + ((heat[1] - heat[0]) * i) / Math.max(1, pts.length - 1) })));
  const at = [0];
  // The jump from a pipe (x, y, z) to the wheels (x, radius) is no distance at all.
  for (let i = 1; i < all.length; i++) at.push(at[i - 1] + (all[i].inside === all[i - 1].inside ? all[i].q.distanceTo(all[i - 1].q) : 0));
  const length = at[at.length - 1];
  let k = 0;
  const p = Array.from({ length: steps + 1 }, (_, i) => {
    const s = (length * i) / steps;
    while (k < all.length - 2 && at[k + 1] < s) k++;
    const [a, b] = [all[k], all[k + 1]];
    const u = at[k + 1] > at[k] ? Math.min(1, Math.max(0, (s - at[k]) / (at[k + 1] - at[k]))) : 0;
    const same = a.inside === b.inside;
    const q = same ? a.q.clone().lerp(b.q, u) : a.q;
    return { x: q.x, y: q.y, z: q.z, inside: a.inside, heat: same ? a.heat + (b.heat - a.heat) * u : a.heat };
  });
  return { p, length };
}
let _tracks: { main: Track; out: Track; back: Track } | null = null;
function getTracks() {
  if (_tracks) return _tracks;
  const inside = GAS_INSIDE.map(([x, r]) => new THREE.Vector3(x, r, 0));
  const smooth = new THREE.CatmullRomCurve3(inside, false, 'catmullrom', 0.2).getSpacedPoints(110);
  const { x, z, y0, y1 } = COOLER;
  _tracks = {
    main: track([
      { pts: pipePoints(SUCTION_LINE, 0.3), heat: [0, 0] },
      { pts: smooth, inside: true, heat: [0, 1] },
      { pts: pipePoints(HOT_LINE, 0.25), heat: [1, 1] },
      { pts: [new THREE.Vector3(x, y1 - 0.2, z), new THREE.Vector3(x, y0 + 0.4, z), new THREE.Vector3(...OUT_LINE[0])], heat: [1, 0.1] },
      { pts: [new THREE.Vector3(...OUT_LINE[0]), new THREE.Vector3(...RECYCLE_LINE[0])], heat: [0.1, 0.1] },
    ], 420),
    out: track([{ pts: [new THREE.Vector3(...RECYCLE_LINE[0]), new THREE.Vector3(...OUT_LINE[1])], heat: [0.1, 0.1] }], 40),
    back: track([{ pts: pipePoints(RECYCLE_LINE, 0.2), heat: [0.1, 0] }], 200),
  };
  return _tracks;
}

function hash(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
/** Gas temperature as colour: blue as it arrives, amber on the way, red when it has been squeezed twice. */
const HEAT: ReadonlyArray<readonly [tempC: number, color: THREE.Color]> = [
  [0, new THREE.Color('#2f6df0')], [32, new THREE.Color('#2fa8ff')], [50, new THREE.Color('#5fd6c0')], [68, new THREE.Color('#ffc53a')], [95, new THREE.Color('#ff7a1f')], [140, new THREE.Color('#ff2a1a')],
];
function gasColor(tempC: number, out: THREE.Color): THREE.Color {
  let k = 1;
  while (k < HEAT.length - 1 && tempC > HEAT[k][0]) k++;
  const [[t0, a], [t1, b]] = [HEAT[k - 1], HEAT[k]];
  return out.copy(a).lerp(b, THREE.MathUtils.clamp((tempC - t0) / (t1 - t0), 0, 1));
}
const CLEAN_WHEEL = new THREE.Color('#d5a052');
const CAKED_WHEEL = new THREE.Color('#4d3a26');
const STILL = { light: new THREE.Color('#b3bcc4'), dark: new THREE.Color('#9aa4ad') };

/** Value of one beat at a phase from 0 to 1. */
function sample(trace: readonly number[], phase: number): number {
  const f = phase * trace.length;
  const i = Math.floor(f) % trace.length;
  return trace[i] + (trace[(i + 1) % trace.length] - trace[i]) * (f - Math.floor(f));
}

const MAIN_DOTS = 190;
const OUT_DOTS = 18;
const BACK_DOTS = 60;

export interface GasCompressorModelProps {
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  compressorState?: Compressor3dState;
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
}

const GAS_LINES = [
  flowLine('suction', SUCTION_LINE, SUCTION_R),
  flowLine('hot', HOT_LINE, DISCHARGE_R, 0.035),
  flowLine('out', OUT_LINE, DISCHARGE_R),
  flowLine('recycle', RECYCLE_LINE, RECYCLE_R),
];

export const GasCompressorModel = memo(function GasCompressorModel({
  shellMode = 'assembled',
  colorMode = 'realistic',
  compressorState,
  overlays = DEFAULT_OVERLAYS_3D,
  dark = false,
  lowPower = false,
  preview = false,
  selectedPartId = null,
  highlightedPartId = null,
  litPartIds = null,
  onPartSelect,
  onPartHover,
}: GasCompressorModelProps) {
  const s = compressorState ?? baselineCompressor3dState();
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
  const litSet = useMemo(() => lit.setOf(mats), [lit, mats]);
  const setFor = (id: string) => (ghosted(id) ? ghostMats : isLit(id) ? litSet : mats);
  /** A line fades with the ghosted machine; the parts on it light by themselves. */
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
  const wheelMat = pick('impellers', m.wheel);
  const stillMat = shell('diffusers', m.still);
  const faded = Boolean(overlays.ghost && focus.id);
  /** The shaft stays solid beside anything mounted on it: seeing it move is the point. */
  const shaftMat = ['bearings', 'seals', 'impellers'].some(focus.has) && !focus.has('shaft') ? m.shaft : pick('shaft', m.shaft);

  /* ------------------------------------------------------------ live parts */
  const casingRef = useRef<THREE.Group>(null);
  const stillRef = useRef<THREE.Group>(null);
  const rotorRef = useRef<THREE.Group>(null);
  const spinRef = useRef<THREE.Group>(null);
  const endRefs = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const wheelRefs = [useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null)];
  const armRef = useRef<THREE.Mesh>(null);
  const dirtRef = useRef<THREE.Mesh>(null);
  const dotsRef = useRef<THREE.InstancedMesh>(null);
  const tracks = getTracks();
  const scratch = useMemo(() => ({ o: new THREE.Object3D(), c: new THREE.Color() }), []);
  const live = useRef({ t: 0, beat: 0, speed: s.speedFrac, main: 0, out: 0, back: 0, flow: s.flowFrac, recycle: s.recycleFrac, press: 0, shift: 0, arm: 0, t1: s.suctionTempC, t2: s.dischargeTempC, dirt: -1, explode: overlays.explode });

  const thin = lowPower ? 0.5 : 1;
  const nMain = Math.round(MAIN_DOTS * thin);
  const nOut = Math.round(OUT_DOTS * thin);
  const nBack = Math.round(BACK_DOTS * thin);
  const total = nMain + nOut + nBack;

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const L = live.current;
    const { o, c } = scratch;
    L.t += dt;
    const toward = (from: number, to: number, tau: number) => from + (to - from) * (1 - Math.exp(-dt / tau));
    L.speed = toward(L.speed, s.speedFrac, 0.7);
    L.recycle = toward(L.recycle, s.recycleFrac, 0.6);
    L.t1 = toward(L.t1, s.suctionTempC, 1);
    L.t2 = toward(L.t2, s.dischargeTempC, 1);
    L.explode = THREE.MathUtils.damp(L.explode, overlays.explode, 8, dt);

    // Surge plays the beat of the flow model at its own speed.
    let flow = s.flowFrac;
    if (s.beat) {
      L.beat = (L.beat + dt / s.beat.periodS) % 1;
      flow = s.flowFrac * sample(s.beat.flow, L.beat);
      L.press = sample(s.beat.pressure, L.beat);
      L.shift = toward(L.shift, flow > 0 ? SHUTTLE_M : -SHUTTLE_M, 0.03);
    } else {
      L.shift = toward(L.shift, 0, 0.2);
    }
    L.flow = s.beat ? flow : toward(L.flow, flow, 0.6);

    const { u1, u2, u3 } = computeTeardownFactors(L.explode);
    if (casingRef.current) casingRef.current.position.z = TEARDOWN.casingZ * u1;
    if (stillRef.current) stillRef.current.position.y = TEARDOWN.stillY * u2;
    if (rotorRef.current) rotorRef.current.position.set(0, 0, TEARDOWN.rotorZ * u3);
    if (spinRef.current) {
      spinRef.current.position.x = L.shift;
      spinRef.current.rotation.x += SPIN * L.speed * dt;
    }
    for (const [i, side] of [[0, -1], [1, 1]] as const) if (endRefs[i].current) endRefs[i].current!.position.x = side * TEARDOWN.endX * u3;
    wheelRefs.forEach((w, i) => {
      if (w.current) w.current.position.x = WHEELS[i] + (i - 1) * TEARDOWN.wheelX * u3;
    });
    // The check valve's arm lifts while gas passes and drops when it turns back.
    L.arm = toward(L.arm, s.beat ? (L.flow > 0.3 && s.delivering ? 0.5 : -0.35) : s.delivering ? 0.5 : -0.35, 0.08);
    if (armRef.current) armRef.current.rotation.z = L.arm;

    if (dirtRef.current && Math.abs(L.dirt - s.strainerPct) > 0.5) {
      L.dirt = s.strainerPct;
      dirtRef.current.visible = s.strainerPct > 2;
      // Caked from the wide end of the cone towards its tip.
      dirtRef.current.geometry.setDrawRange(0, Math.floor((dirtRef.current.geometry.index!.count / 3) * (s.strainerPct / 100)) * 3);
    }
    const caked = s.foulingPct / 100;
    c.copy(CLEAN_WHEEL).lerp(CAKED_WHEEL, 0.9 * caked);
    m.wheel.color.copy(c);
    if (wheelMat !== m.wheel && wheelMat !== ghostMats.ghostSteel) (wheelMat as THREE.MeshStandardMaterial).color.copy(c);
    if (colorMode === 'temperature') {
      gasColor((L.t1 + L.t2) / 2, m.still.color);
      gasColor(L.t2, m.volute.color);
    } else {
      m.still.color.copy(dark ? STILL.dark : STILL.light);
      m.volute.color.set(dark ? '#7f8d99' : '#98a6b2');
    }

    const dots = dotsRef.current;
    if (!dots) return;
    dots.visible = overlays.flowPath && inside && L.explode < 0.05;
    if (!dots.visible) return;
    // Metres a second along the path: about a tenth of life, so the eye can follow.
    const step = (v: number, len: number) => (v * dt) / len;
    L.main = (L.main + step((s.beat ? 3.4 : 2) * L.flow, tracks.main.length) + 1) % 1;
    const outFlow = s.beat ? (s.delivering ? Math.max(0, L.flow) * 0.5 : 0) : Math.max(0, L.flow - L.recycle);
    L.out = (L.out + step(2 * outFlow, tracks.out.length)) % 1;
    L.back = (L.back + step(2.6 * Math.min(1, L.recycle * 1.6 + 0.15), tracks.back.length)) % 1;
    const put = (i: number, tr: Track, phase: number, size: number) => {
      const n = tr.p.length - 1;
      const q = tr.p[Math.min(n, Math.floor(phase * n))];
      if (q.inside) {
        // Each dot keeps to its own side of the shaft, swirling a little with the wheels.
        const phi = CUT_MID + (hash(i, 2) - 0.5) * (cut ? 2.3 * CUT_HALF : 2 * Math.PI) + 0.5 * Math.sin(phase * 40);
        const [x, y, z] = around(q.x, q.y, phi);
        o.position.set(x + (hash(i, 3) - 0.5) * 0.03, y, z);
      } else {
        // In the pipes the arrows show it.
        o.position.set(0, -10, 0);
      }
      o.scale.setScalar(size);
      o.updateMatrix();
      dots.setMatrixAt(i, o.matrix);
      dots.setColorAt(i, gasColor(L.t1 + (L.t2 - L.t1) * q.heat, c));
    };
    const moving = L.speed > 0.02;
    for (let i = 0; i < nMain; i++) put(i, tracks.main, (hash(i, 1) + L.main) % 1, moving ? 0.03 : 0);
    for (let i = 0; i < nOut; i++) put(nMain + i, tracks.out, (hash(i, 6) + L.out) % 1, 0);
    for (let i = 0; i < nBack; i++) put(nMain + nOut + i, tracks.back, (hash(i, 7) + L.back) % 1, 0);
    dots.instanceMatrix.needsUpdate = true;
    if (dots.instanceColor) dots.instanceColor.needsUpdate = true;
  });

  // The lines are bolted to the casing, so they leave the picture once it comes apart.
  const piped = overlays.explode < 0.02;
  /** While the gas is shown, the pipes turn to glass so it can be followed all the way round. A lit line does too. */
  const line = (points: ReadonlyArray<V3>, radius: number, label: string, more: object = {}) => ({ points, radius, service: 'flammable' as const, label, labelSide: [0, 0, 1] as V3, ...more });
  const dialMax = 110;
  const readGauge = useMemo(() => {
    const b = s.beat;
    return b ? () => (b.minBar + (b.maxBar - b.minBar) * live.current.press) / dialMax : undefined;
  }, [s.beat]);
  const dirtGeo = useMemo(() => g.basket.clone(), [g]);
  useSafeDispose(dirtGeo, (d) => d.dispose());
  const suctionLine = line(SUCTION_LINE, SUCTION_R, 'NG-101  12"', { gaps: [
    { at: lineDistanceAt(SUCTION_LINE, SUCTION_R, STRAINER), length: STRAINER_LEN },
    { at: lineDistanceAt(SUCTION_LINE, SUCTION_R, FLOW_METER), length: METER_LEN },
  ] });
  const outLine = line(OUT_LINE, DISCHARGE_R, 'NG-103  8"', { gaps: [{ at: lineDistanceAt(OUT_LINE, DISCHARGE_R, CHECK_VALVE), length: 0.44 }] });

  return (
    <group name="k101">
      <mesh geometry={g.base} material={kit.concrete} receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={g.skid} material={faded ? ghostMats.ghostSteel : kit.structure} raycast={NO_RAYCAST} visible={!overlays.isolate} />

      <group ref={casingRef}>
        <group visible={shown('casing')} {...bind('casing', 'Compressor casing')}>
          <mesh geometry={cut ? g.casingCut.skin : g.casing.skin} material={shell('casing', m.casing)} castShadow={!glass} receiveShadow />
          {cut && <mesh geometry={g.casingCut.faces!} material={pick('casing', m.cut)} raycast={NO_RAYCAST} />}
        </group>
      </group>

      <group ref={stillRef}>
        <group visible={inside && shown('diffusers')} {...bind('diffusers', 'Diffusers')}>
          <mesh geometry={cut ? g.stillCut.skin : g.still.skin} material={stillMat} castShadow={cut} />
          {cut && <mesh geometry={g.stillCut.faces!} material={pick('diffusers', m.cut)} raycast={NO_RAYCAST} />}
        </group>
        <group visible={inside && shown('volute')} {...bind('volute', 'Volute')}>
          <mesh geometry={cut ? g.voluteCut : g.volute} material={shell('volute', m.volute)} castShadow={cut} />
        </group>
      </group>

      <group ref={rotorRef}>
        <group ref={spinRef} position={[0, AXIS_Y, 0]} userData={{ noBatch: true }}>
          <group visible={shown('shaft')} {...bind('shaft', 'Shaft')}>
            <mesh geometry={g.shaft} material={shaftMat} castShadow />
          </group>
          <group visible={inside && shown('impellers')} {...bind('impellers', 'Wheels')}>
            {WHEELS.map((x, i) => (
              <mesh key={x} ref={wheelRefs[i]} geometry={g.wheel} material={wheelMat} position={[x, 0, 0]} castShadow />
            ))}
          </group>
        </group>
        {g.ends.map((e, i) => (
          <group key={i} ref={endRefs[i]}>
            <group visible={shown('seals')} {...bind('seals', 'Shaft seals')}>
              <mesh geometry={inside ? e.sealCut : e.seal} material={pick('seals', m.seal)} />
            </group>
            <group visible={shown('bearings')} {...bind('bearings', 'Bearings')}>
              <mesh geometry={inside ? e.bearingCut : e.bearing} material={pick('bearings', m.gear)} castShadow />
              {inside && <mesh geometry={e.faces} material={pick('bearings', m.cut)} raycast={NO_RAYCAST} />}
              <mesh geometry={e.pads} material={pick('bearings', m.bronze)} />
            </group>
          </group>
        ))}
      </group>

      <group visible={shown('motor')} {...bind('motor', 'Electric motor')}>
        <mesh geometry={g.motor} material={pick('motor', m.motor)} castShadow receiveShadow />
      </group>
      <group visible={shown('gearbox')} {...bind('gearbox', 'Gearbox')}>
        <mesh geometry={g.gearbox} material={pick('gearbox', m.gear)} castShadow />
        <mesh geometry={g.guards} material={pick('gearbox', m.guard)} />
      </group>

      <group visible={piped}>
        <group visible={!overlays.isolate}>
          <PipeLine spec={suctionLine} mats={mats} dark={dark} ghost={faded ? ghostMats.ghostSteel : undefined} />
          <PipeLine spec={{ ...line(HOT_LINE, DISCHARGE_R, 'NG-102  8"'), finish: 'insulated', insulation: 0.035 }} mats={mats} dark={dark} ghost={faded ? ghostMats.ghostSteel : undefined} />
        </group>
        <group visible={shown('strainer')} {...bind('strainer', 'Suction strainer')}>
          <mesh geometry={g.strainer} material={pick('strainer', kit.paint)} castShadow />
          <mesh geometry={g.basket} material={pick('strainer', m.basket)} raycast={NO_RAYCAST} />
          <mesh ref={dirtRef} geometry={dirtGeo} material={ghosted('strainer') ? ghostMats.ghostSteel : m.dirt} visible={false} scale={1.0} userData={{ noBatch: true }} raycast={NO_RAYCAST} renderOrder={1} />
        </group>
        <group visible={shown('flow_meter')} {...bind('flow_meter', 'Flow meter')}>
          <mesh geometry={g.meter} material={pick('flow_meter', mats.stainlessShell)} />
          <mesh geometry={g.meterHead} material={pick('flow_meter', m.box)} />
          <mesh geometry={g.meterScreen} material={ghosted('flow_meter') ? ghostMats.ghostSteel : m.screen} raycast={NO_RAYCAST} />
        </group>
        <group visible={shown('gas_analyser')} {...bind('gas_analyser', 'Gas analyser')}>
          <mesh geometry={g.tubing} material={pick('gas_analyser', mats.stainlessShell)} />
          <mesh geometry={g.cabinet} material={pick('gas_analyser', m.box)} castShadow />
          <mesh geometry={g.cabinetScreen} material={ghosted('gas_analyser') ? ghostMats.ghostSteel : m.screen} raycast={NO_RAYCAST} />
        </group>
        <group visible={shown('pressure_gauge')} {...bind('pressure_gauge', 'Discharge pressure')}>
          <PressureGauge position={[...GAUGE]} label="PI-101" unit="bar" fraction={s.dischargeBar / dialMax} readFraction={readGauge} radius={0.12} ghosted={ghosted('pressure_gauge')} mats={setFor('pressure_gauge')} />
        </group>
        <group visible={shown('check_valve')} {...bind('check_valve', 'Check valve')}>
          <mesh geometry={g.check} material={pick('check_valve', mats.castIron)} castShadow />
          <mesh ref={armRef} geometry={g.arm} material={pick('check_valve', m.guard)} position={[CHECK_VALVE[0] - 0.05, CHECK_VALVE[1] + 0.1, CHECK_VALVE[2] + 0.28]} userData={{ noBatch: true }} />
        </group>
        <group visible={shown('discharge_valve')} {...bind('discharge_valve', 'Discharge valve')}>
          <PipeLine
            spec={outLine} mats={mats} dark={dark} ghost={lineGhost('discharge_valve')}
            inline={[{
              at: lineDistanceAt(OUT_LINE, DISCHARGE_R, DISCHARGE_VALVE), length: controlValveLength(0.075),
              render: (pos, dir) => <ControlValve position={pos} flowDir={dir} pipeRadius={0.075} openingPct={s.valvePct} mats={setFor('discharge_valve')} dark={dark} ghost={ghosted('discharge_valve') ? ghostMats.ghostSteel : undefined} />,
            }]}
          />
        </group>
        <group visible={shown('recycle_valve')} {...bind('recycle_valve', 'Recycle valve')}>
          <PipeLine
            spec={line(RECYCLE_LINE, RECYCLE_R, 'NG-104  6"')} mats={mats} dark={dark} ghost={lineGhost('recycle_valve')}
            inline={[{
              at: lineDistanceAt(RECYCLE_LINE, RECYCLE_R, RECYCLE_VALVE), length: controlValveLength(RECYCLE_R),
              render: (pos, dir) => <ControlValve position={pos} flowDir={dir} pipeRadius={RECYCLE_R} openingPct={s.recycleOpenPct} mats={setFor('recycle_valve')} dark={dark} ghost={ghosted('recycle_valve') ? ghostMats.ghostSteel : undefined} />,
            }]}
          />
        </group>
      </group>
      <group visible={shown('cooler')} {...bind('cooler', 'Gas cooler')}>
        <mesh geometry={cut ? g.coolerCut : g.cooler} material={shell('cooler', mats.stainlessShell)} castShadow={!glass} />
        <mesh geometry={g.tubes} material={pick('cooler', mats.copperTube)} visible={inside} raycast={NO_RAYCAST} />
      </group>

      <instancedMesh ref={dotsRef} key={total} args={[g.dot, m.gas, total]} frustumCulled={false} raycast={NO_RAYCAST} />
      {/* In surge the gas turns back on every beat, and so do its arrows. */}
      <FlowArrows
        lines={GAS_LINES}
        spacing={0.85}
        settleS={s.beat ? 0.05 : 0.6}
        on={overlays.flowPath && piped && !faded && !overlays.isolate}
        read={(n, out) => {
          const { id } = GAS_LINES[n];
          const L = live.current;
          const through = L.speed > 0.02 ? (s.beat ? 1.7 : 1) * L.flow : 0;
          const outFlow = L.speed > 0.02 ? (s.beat ? (s.delivering ? Math.max(0, L.flow) * 0.5 : 0) : Math.max(0, L.flow - L.recycle)) : 0;
          out.speed = id === 'out' ? outFlow : id === 'recycle' ? (L.recycle > 0.01 ? 1.3 * Math.min(1, L.recycle * 1.6 + 0.15) : 0) : through;
          out.color = id === 'hot' ? FLOW_COLORS.warm : FLOW_COLORS.liquid;
        }}
      />
    </group>
  );
});
