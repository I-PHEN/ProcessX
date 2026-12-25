/** Shapes of the power station and its city, built once and kept. Still parts are merged per material. */
import * as THREE from 'three';
import {
  AXIS, BANK_Z, CITY_DEPTH, CITY_PLOTS, CONDENSER, COOLING_PUMPS, DECK, FEED_PUMP, GENERATOR, PYLONS, SHORE_Z, STAGES, TOWER, TRANSFORMER, TURBINE, WATER_Y,
} from '@/lib/power/layout';
import { rng } from '@/lib/power/evening';
import { mergeStaticParts, type MergePart } from '@/lib/three/geometryMerge';

export type P3 = [number, number, number];
export const ALONG_X: P3 = [0, 0, Math.PI / 2];
export const ALONG_Z: P3 = [Math.PI / 2, 0, 0];
export const box = (size: P3, position: P3, rotation?: P3): MergePart => ({ geometry: new THREE.BoxGeometry(...size), position, rotation });
export const cyl = (r: number, len: number, position: P3, rotation?: P3, seg = 20): MergePart => ({ geometry: new THREE.CylinderGeometry(r, r, len, seg), position, rotation });
/** A straight bar between two points. */
export function bar(a: P3, b: P3, r: number, seg = 5): MergePart {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const mid = from.clone().add(to).multiplyScalar(0.5);
  return {
    geometry: new THREE.CylinderGeometry(r, r, from.distanceTo(to), seg, 1, true),
    position: [mid.x, mid.y, mid.z],
    quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize()),
  };
}

// ---------------------------------------------------------------- the turbine and its generator

/** Turned about the shaft from [x, radius] pairs. `open` leaves a window facing the front and up. Angle 0 faces +Z, positive goes down. */
export const OPEN_FROM = -1.75;
export const OPEN_TO = 0.95;
export function turned(line: ReadonlyArray<readonly [number, number]>, open: boolean, seg = 48, y: number = AXIS.y, z: number = AXIS.z): MergePart[] {
  const [start, sweep] = open ? [OPEN_TO, 2 * Math.PI - (OPEN_TO - OPEN_FROM)] : [0, 2 * Math.PI];
  // One lathe per edge keeps corners crisp.
  return line.slice(0, -1).map(([x, r], i): MergePart => {
    const [x2, r2] = line[i + 1];
    return { geometry: new THREE.LatheGeometry([new THREE.Vector2(r, x), new THREE.Vector2(r2, x2)], seg, start, sweep), position: [0, y, z], rotation: [0, 0, -Math.PI / 2] };
  });
}
/** The cut face where the casing was opened: a flat ribbon between the inner and outer outline. */
export function cutFaces(inner: ReadonlyArray<readonly [number, number]>, outer: ReadonlyArray<readonly [number, number]>, y: number = AXIS.y, z: number = AXIS.z): MergePart[] {
  const shape = new THREE.Shape([...outer.map(([x, r]) => new THREE.Vector2(r, x)), ...[...inner].reverse().map(([x, r]) => new THREE.Vector2(r, x))]);
  return [OPEN_FROM, OPEN_TO].map((phi) => {
    const s = Math.sin(phi), c = Math.cos(phi);
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -s, c), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, c, s));
    return { geometry: new THREE.ShapeGeometry(shape).applyMatrix4(m), position: [0, y, z] as P3 };
  });
}

/** One twisted blade standing on its root, pointing along +y. */
export function bladeSheet(hub: number, tip: number, chord: number): THREE.BufferGeometry {
  const rows = 4, cols = 4;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const u = i / rows;
    const y = hub + (tip - hub) * u;
    const twist = 0.55 + 0.75 * u;
    const w = chord * (1 - 0.28 * u);
    for (let j = 0; j <= cols; j++) {
      const v = j / cols - 0.5;
      const camber = 0.22 * w * (1 - 4 * v * v) * (1 - 0.6 * u);
      pos.push(w * v * Math.cos(twist) - camber * Math.sin(twist), y, w * v * Math.sin(twist) + camber * Math.cos(twist));
    }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j;
    idx.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const spun = (g: THREE.BufferGeometry, x: number, phi: number): MergePart => ({ geometry: g, position: [x, 0, 0], rotation: [phi, 0, 0] });

function rotor() {
  const blades: MergePart[] = [];
  const discs: MergePart[] = [];
  STAGES.forEach((s, i) => {
    const sheet = bladeSheet(s.hub, s.tip, 0.12 + 0.012 * i);
    for (let b = 0; b < s.blades; b++) blades.push(spun(sheet, s.x, (b * 2 * Math.PI) / s.blades));
    discs.push(cyl(s.hub, 0.14, [s.x, 0, 0], ALONG_X, 40));
    // A shroud band ties the tips of the early rows together.
    if (i < 6) discs.push({ geometry: new THREE.TorusGeometry(s.tip, 0.012, 5, 48), position: [s.x, 0, 0], rotation: [0, Math.PI / 2, 0] });
  });
  const shaft = [
    cyl(0.17, TURBINE.x1 - TURBINE.x0 + 0.3, [(TURBINE.x0 + TURBINE.x1) / 2, 0, 0], ALONG_X, 28),
    cyl(0.12, 2.1, [TURBINE.hoodX1 - 0.4, 0, 0], ALONG_X, 24),
    // The coupling, with bolts that show it turning.
    cyl(0.27, 0.07, [2.66, 0, 0], ALONG_X, 32),
    cyl(0.27, 0.07, [2.75, 0, 0], ALONG_X, 32),
    ...Array.from({ length: 8 }, (_, k): MergePart => cyl(0.024, 0.22, [2.705, 0.21 * Math.cos((k * Math.PI) / 4), 0.21 * Math.sin((k * Math.PI) / 4)], ALONG_X, 8)),
    cyl(0.11, 1.1, [GENERATOR.x1 + 0.35, 0, 0], ALONG_X, 20),
  ];
  // The generator's rotor: a steel body with slots of copper let into it.
  const gx = (GENERATOR.x0 + GENERATOR.x1) / 2;
  const gl = GENERATOR.x1 - GENERATOR.x0 - 0.5;
  const core = [cyl(0.36, gl, [gx, 0, 0], ALONG_X, 40), cyl(0.39, 0.12, [gx - gl / 2 - 0.02, 0, 0], ALONG_X, 40), cyl(0.39, 0.12, [gx + gl / 2 + 0.02, 0, 0], ALONG_X, 40)];
  const slots = Array.from({ length: 16 }, (_, k): MergePart => {
    const a = (k * Math.PI) / 8 + (k % 8 < 1 ? 0.12 : 0);
    return { geometry: new THREE.BoxGeometry(gl - 0.1, 0.035, 0.05), position: [gx, 0.36 * Math.cos(a), 0.36 * Math.sin(a)], rotation: [a, 0, 0] };
  });
  const out = { blades: mergeStaticParts(blades), steel: mergeStaticParts([...discs, ...shaft, ...core]), copper: mergeStaticParts(slots) };
  return out;
}

const CASING_IN = [[-1.5, 0.36], [-1.15, 0.42], [-0.6, 0.5], [0.1, 0.72], [0.75, 1.0], [1.24, 1.13]] as const;
const CASING_OUT = [[-1.62, 0.52], [-1.15, 0.58], [-0.6, 0.66], [0.1, 0.86], [0.75, 1.12], [1.24, 1.25]] as const;

function turbineCasing() {
  const { hoodX1, hoodR } = TURBINE;
  const shell: MergePart[] = [...turned(CASING_OUT, true), ...turned(CASING_IN, true)];
  const cut = cutFaces(CASING_IN, CASING_OUT);
  // Rings between the turning rows: the still blades that aim the steam. Only the back half is left in.
  const still: MergePart[] = [];
  STAGES.forEach((s, i) => {
    if (i === 0) return;
    const x = (s.x + STAGES[i - 1].x) / 2;
    const sheet = bladeSheet(s.hub + 0.02, s.tip + 0.03, 0.09 + 0.01 * i);
    const n = 26 + 2 * i;
    for (let b = 0; b < n; b++) {
      const phi = (b * 2 * Math.PI) / n;
      // Blade along +y turned by phi about x: its angle from +Z, downwards, is phi − 90°.
      const a = Math.atan2(Math.sin(phi - Math.PI / 2), Math.cos(phi - Math.PI / 2));
      if (a > OPEN_FROM - 0.02 && a < OPEN_TO + 0.02) continue;
      still.push({ geometry: sheet, position: [x, AXIS.y, AXIS.z], rotation: [phi, 0, 0], scale: [-1, 1, 1] });
    }
  });
  // The exhaust hood: a tall arch with an open front, down to the condenser below the floor.
  const hood: MergePart[] = [
    { geometry: new THREE.CylinderGeometry(hoodR, hoodR, hoodX1 - 1.24, 40, 1, true, Math.PI - 0.35, Math.PI * 0.72), position: [(hoodX1 + 1.24) / 2, AXIS.y, AXIS.z], rotation: ALONG_X },
    { geometry: new THREE.RingGeometry(0.2, hoodR, 40, 1), position: [hoodX1, AXIS.y, AXIS.z], rotation: [0, Math.PI / 2, 0] },
    box([hoodX1 - 1.24, AXIS.y - DECK.top, 0.05], [(hoodX1 + 1.24) / 2, (AXIS.y + DECK.top) / 2, AXIS.z - hoodR + 0.02]),
    box([0.05, AXIS.y - DECK.top, 2 * hoodR], [hoodX1, (AXIS.y + DECK.top) / 2, AXIS.z]),
  ];
  const [fx, fy] = [-1.4, AXIS.y];
  const chest: MergePart[] = [
    // Steam chest with its row of control valves, over the inlet.
    box([0.52, 0.3, 0.74], [fx, fy + 0.72, AXIS.z]),
    ...[-0.24, 0, 0.24].map((d): MergePart => cyl(0.07, 0.34, [fx - 0.12, fy + 1.0, AXIS.z + d], undefined, 14)),
    cyl(0.2, 0.2, [fx, fy + 0.52, AXIS.z], undefined, 24),
  ];
  const bearings: MergePart[] = [-2.12, 2.52, GENERATOR.x1 + 0.38].flatMap((x): MergePart[] => [
    box([0.36, AXIS.y - DECK.top, 0.72], [x, (AXIS.y + DECK.top) / 2 - 0.08, AXIS.z]),
    { geometry: new THREE.CylinderGeometry(0.33, 0.33, 0.36, 28, 1, false, 0, Math.PI), position: [x, AXIS.y - 0.08, AXIS.z], rotation: [0, 0, Math.PI / 2] },
  ]);
  const feet: MergePart[] = [box([0.5, AXIS.y - DECK.top - 0.4, 0.9], [-1.1, DECK.top + (AXIS.y - DECK.top - 0.4) / 2, AXIS.z]), box([0.24, 0.7, 1.7], [0.7, DECK.top + 0.2, AXIS.z])];
  return { shell: mergeStaticParts(shell), cut: mergeStaticParts(cut), still: mergeStaticParts(still), hood: mergeStaticParts(hood), chest: mergeStaticParts(chest), bearings: mergeStaticParts([...bearings, ...feet]) };
}

function generatorParts() {
  const { x0, x1, r } = GENERATOR;
  const mid = (x0 + x1) / 2;
  const frameOut = [[x0, 0.3], [x0, r], [x1, r], [x1, 0.3]] as const;
  const frame: MergePart[] = [...turned(frameOut, true), ...turned([[x0 + 0.07, r - 0.07], [x1 - 0.07, r - 0.07]], true)];
  // Cooling ribs, and feet.
  for (let i = 0; i < 9; i++) frame.push(...turned([[x0 + 0.2 + i * 0.2, r + 0.045], [x0 + 0.24 + i * 0.2, r + 0.045]], true, 40));
  frame.push(box([x1 - x0 - 0.2, AXIS.y - r - DECK.top + 0.12, 1.1], [mid, DECK.top + (AXIS.y - r - DECK.top + 0.12) / 2, AXIS.z]));
  // The stator: dark iron with bars of copper in it, and the end windings looped at both ends.
  const iron = turned([[x0 + 0.3, 0.46], [x0 + 0.3, r - 0.08], [x1 - 0.3, r - 0.08], [x1 - 0.3, 0.46], [x0 + 0.3, 0.46]], true, 40);
  const copper: MergePart[] = [];
  const N = 30;
  for (let k = 0; k < N; k++) {
    const phi = OPEN_TO + 0.06 + ((2 * Math.PI - (OPEN_TO - OPEN_FROM) - 0.12) * k) / (N - 1);
    const at = (x: number, rad: number, p: number): P3 => [x, AXIS.y - rad * Math.sin(p), AXIS.z + rad * Math.cos(p)];
    copper.push(bar(at(x0 + 0.22, 0.5, phi), at(x1 - 0.22, 0.5, phi), 0.022, 5));
    for (const [x, s] of [[x0 + 0.22, -1], [x1 - 0.22, 1]] as const) {
      if (k === N - 1) continue;
      const next = phi + 0.16;
      copper.push(bar(at(x, 0.5, phi), at(x + s * 0.13, 0.58, (phi + next) / 2), 0.022, 5), bar(at(x + s * 0.13, 0.58, (phi + next) / 2), at(x, 0.64, next), 0.022, 5));
    }
  }
  const exciter = [cyl(0.34, 0.42, [x1 + 0.82, AXIS.y, AXIS.z], ALONG_X, 28), box([0.42, AXIS.y - DECK.top - 0.2, 0.5], [x1 + 0.82, DECK.top + (AXIS.y - DECK.top - 0.2) / 2, AXIS.z])];
  return {
    frame: mergeStaticParts([...frame, ...exciter]), iron: mergeStaticParts(iron), copper: mergeStaticParts(copper),
    faces: mergeStaticParts(cutFaces([[x0 + 0.3, 0.46], [x1 - 0.3, 0.46]], [[x0 + 0.3, r - 0.08], [x1 - 0.3, r - 0.08]])),
  };
}

// ---------------------------------------------------------------- floor, condenser, pumps, transformer

function deckParts() {
  const { x0, x1, z0, z1, top, thick } = DECK;
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const slab: MergePart[] = [
    // The slab stops round the exhaust, which drops through it.
    box([1.24 - x0 - 0.02, thick, d], [(x0 + 1.22) / 2, top - thick / 2, cz]),
    box([x1 - 2.42, thick, d], [(x1 + 2.42) / 2, top - thick / 2, cz]),
    box([1.24, thick, 0.32], [1.83, top - thick / 2, z0 + 0.16]),
    box([1.24, thick, 0.34], [1.83, top - thick / 2, z1 - 0.17]),
  ];
  const cols: MergePart[] = [];
  for (const x of [x0 + 0.18, -0.55, 3.75, x1 - 0.18]) for (const z of [z0 + 0.18, z1 - 0.18]) cols.push(box([0.26, top - thick, 0.26], [x, (top - thick) / 2, z]));
  const steel: MergePart[] = [];
  const rail = (a: P3, b: P3) => {
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.8));
    for (const h of [0.27, 0.52]) steel.push(bar([a[0], top + h, a[2]], [b[0], top + h, b[2]], 0.014));
    for (let i = 0; i <= n; i++) {
      const x = a[0] + ((b[0] - a[0]) * i) / n, z = a[2] + ((b[2] - a[2]) * i) / n;
      steel.push(bar([x, top, z], [x, top + 0.52, z], 0.014));
    }
  };
  const e = 0.06;
  rail([x0 + e, 0, z1 - e], [x1 - e, 0, z1 - e]);
  rail([x1 - e, 0, z1 - e], [x1 - e, 0, z0 + e]);
  rail([x1 - e, 0, z0 + e], [x0 + e, 0, z0 + e]);
  rail([x0 + e, 0, z0 + e], [x0 + e, 0, z0 + 1.1]);
  // Stairs down the left end.
  const steps: MergePart[] = [];
  for (let i = 0; i < 10; i++) steps.push(box([0.2, 0.035, 0.6], [x0 - 0.12 - i * 0.17, top - 0.1 - i * 0.19, z1 - 0.6]));
  for (const z of [z1 - 0.9, z1 - 0.3]) steps.push(bar([x0, top - 0.03, z], [x0 - 1.75, 0.05, z], 0.03), bar([x0, top + 0.5, z], [x0 - 1.75, 0.58, z], 0.014));
  return { slab: mergeStaticParts([...slab, ...cols]), edge: mergeStaticParts([box([w + 0.02, 0.07, 0.03], [cx, top - 0.035, z1 + 0.01])]), rails: mergeStaticParts([...steel, ...steps]) };
}

function condenserParts() {
  const { x0, x1, y0, y1, z0, z1 } = CONDENSER;
  const w = x1 - x0, h = y1 - y0, d = z1 - z0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  const T = 0.05;
  const shell: MergePart[] = [
    box([w, h, T], [cx, cy, z0]), box([w, T, d], [cx, y0, cz]),
    box([T, h, d], [x0, cy, cz]), box([T, h, d], [x1, cy, cz]),
    // A frame round the opened front.
    box([w + 0.12, 0.09, 0.09], [cx, y1 - 0.02, z1]), box([w + 0.12, 0.09, 0.09], [cx, y0, z1]), box([0.09, h, 0.09], [x0, cy, z1]), box([0.09, h, 0.09], [x1, cy, z1]),
    box([0.36, 0.25, 0.3], [x0 + 0.3, 0.13, cz]), box([0.36, 0.25, 0.3], [x1 - 0.3, 0.13, cz]),
    // The neck up through the floor.
    box([1.18, DECK.top - y1 + 0.1, 0.04], [1.83, (DECK.top + y1) / 2, z0 + 0.32]), box([0.04, DECK.top - y1 + 0.1, 1.9], [1.25, (DECK.top + y1) / 2, cz]), box([0.04, DECK.top - y1 + 0.1, 1.9], [2.41, (DECK.top + y1) / 2, cz]),
  ];
  // Water boxes at both ends, bolted on.
  const boxes: MergePart[] = [];
  for (const [x, s] of [[x0, -1], [x1, 1]] as const) {
    boxes.push(box([0.05, h * 0.92, d * 0.94], [x + s * 0.05, cy, cz]), box([0.26, h * 0.8, d * 0.84], [x + s * 0.2, cy, cz]));
    for (let i = 0; i < 5; i++) for (const y of [cy - h * 0.43, cy + h * 0.43]) boxes.push(cyl(0.025, 0.07, [x + s * 0.09, y, cz - d * 0.4 + i * d * 0.2], ALONG_X, 6));
  }
  const tubes: MergePart[] = [];
  for (let r = 0; r < 9; r++) for (let c = 0; c < 15; c++) {
    if (r > 4 && c === 7) continue;
    tubes.push({ geometry: new THREE.CylinderGeometry(0.036, 0.036, w - 0.04, 7, 1, true), position: [cx, y0 + 0.4 + r * 0.108, z0 + 0.2 + c * 0.148 + (r % 2) * 0.06], rotation: ALONG_X });
  }
  const plates = [0.32, 0.68].map((u): MergePart => box([0.02, h * 0.6, d * 0.88], [x0 + w * u, y0 + 0.82, cz]));
  return {
    shell: mergeStaticParts(shell), boxes: mergeStaticParts(boxes), tubes: mergeStaticParts(tubes), plates: mergeStaticParts(plates),
    well: new THREE.BoxGeometry(w - 0.08, 0.2, d - 0.06).translate(cx, y0 + 0.13, cz),
  };
}

function pumpParts() {
  const [x, y, z] = FEED_PUMP;
  const body: MergePart[] = [
    // Barrel casing with its stages, suction on the right, delivery on top.
    cyl(0.24, 0.62, [x, y, z], ALONG_X, 28), cyl(0.29, 0.06, [x - 0.31, y, z], ALONG_X, 28), cyl(0.29, 0.06, [x + 0.31, y, z], ALONG_X, 28),
    cyl(0.13, 0.12, [x + 0.38, y, z], ALONG_X, 20), cyl(0.12, 0.18, [x, y + 0.31, z], undefined, 20), cyl(0.17, 0.05, [x, y + 0.4, z], undefined, 20),
    ...[-0.16, 0, 0.16].map((d): MergePart => cyl(0.265, 0.05, [x + d, y, z], ALONG_X, 28)),
    box([0.5, 0.3, 0.34], [x, y - 0.32, z]),
  ];
  const motor: MergePart[] = [cyl(0.27, 0.72, [x - 1.05, y, z], ALONG_X, 28), cyl(0.22, 0.1, [x - 1.45, y, z], ALONG_X, 24), box([0.3, 0.2, 0.2], [x - 1.05, y + 0.3, z]), box([0.6, 0.3, 0.42], [x - 1.05, y - 0.36, z])];
  for (let i = 0; i < 9; i++) motor.push(cyl(0.3, 0.018, [x - 1.33 + i * 0.07, y, z], ALONG_X, 24));
  const base: MergePart[] = [box([1.9, 0.14, 0.72], [x - 0.55, 0.07, z])];
  for (const [cx, , cz] of COOLING_PUMPS) {
    body.push(cyl(0.34, 0.42, [cx, 0.7, cz], undefined, 28), cyl(0.4, 0.06, [cx, 0.92, cz], undefined, 28), cyl(0.12, 0.3, [cx, 1.08, cz], undefined, 16));
    motor.push(cyl(0.26, 0.72, [cx, 1.56, cz], undefined, 26), cyl(0.2, 0.1, [cx, 1.96, cz], undefined, 20), cyl(0.32, 0.05, [cx, 1.22, cz], undefined, 24));
    for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; motor.push(box([0.03, 0.6, 0.02], [cx + 0.27 * Math.cos(a), 1.56, cz + 0.27 * Math.sin(a)], [0, -a, 0])); }
    base.push(box([0.95, 0.36, 0.95], [cx, 0.18, cz]));
  }
  const spinner = mergeStaticParts([cyl(0.045, 0.42, [0, 0, 0], ALONG_X, 12), cyl(0.12, 0.05, [-0.05, 0, 0], ALONG_X, 18), cyl(0.12, 0.05, [0.05, 0, 0], ALONG_X, 18), ...[0, 1, 2, 3].map((k): MergePart => cyl(0.018, 0.14, [0, 0.085 * Math.cos((k * Math.PI) / 2), 0.085 * Math.sin((k * Math.PI) / 2)], ALONG_X, 6))]);
  return { body: mergeStaticParts(body), motor: mergeStaticParts(motor), base: mergeStaticParts(base), spinner };
}

function transformerParts() {
  const [x, , z] = TRANSFORMER;
  const tank: MergePart[] = [box([2.1, 1.35, 1.1], [x, 0.95, z]), box([2.25, 0.07, 1.25], [x, 1.65, z]), cyl(0.22, 1.5, [x, 2.15, z - 0.35], ALONG_X, 22), box([0.08, 0.3, 0.1], [x - 0.5, 1.83, z - 0.35]), box([0.08, 0.3, 0.1], [x + 0.5, 1.83, z - 0.35]), box([2.5, 0.25, 1.5], [x, 0.13, z])];
  const fins: MergePart[] = [];
  for (const s of [-1, 1]) for (let i = 0; i < 12; i++) fins.push(box([0.035, 1.05, 0.3], [x - 0.9 + i * 0.164, 0.95, z + s * 0.72]));
  const porcelain: MergePart[] = [];
  for (const d of [-0.65, 0, 0.65]) {
    for (let i = 0; i < 6; i++) porcelain.push({ geometry: new THREE.ConeGeometry(0.13 - i * 0.008, 0.09, 14), position: [x + d, 1.76 + i * 0.1, z + 0.2] });
    porcelain.push(cyl(0.035, 0.86, [x + d, 2.1, z + 0.2], undefined, 8));
  }
  const duct: MergePart[] = [];
  // Three bars from the generator, down behind the floor, to the transformer.
  for (const d of [-0.28, 0, 0.28]) duct.push(bar([4.1 + d, AXIS.y - 0.35, AXIS.z - 0.6], [4.1 + d, AXIS.y - 0.35, -1.6], 0.075, 10), bar([4.1 + d, AXIS.y - 0.35, -1.6], [x + d * 2.3, 2.5, z + 0.2], 0.075, 10));
  return { tank: mergeStaticParts(tank), fins: mergeStaticParts(fins), porcelain: mergeStaticParts(porcelain), duct: mergeStaticParts(duct) };
}

// ---------------------------------------------------------------- the cooling tower

/** Radius of the shell at a height: the waisted shape that pulls air up. */
export function towerRadius(y: number): number {
  const { h, r0, throat, legs } = TOWER;
  const yt = 0.76 * h;
  const b = (yt - legs) / Math.sqrt((r0 / throat) ** 2 - 1);
  return throat * Math.sqrt(1 + ((y - yt) / b) ** 2);
}
/** Warm from the lamps at the foot, cool from the moon at the top. */
function litFromBelow(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const low = new THREE.Color('#ffdcae'), mid = new THREE.Color('#8f959e'), high = new THREE.Color('#6d7c9c');
  const c = new THREE.Color();
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = Math.min(1, Math.max(0, pos.getY(i) / TOWER.h));
    if (v < 0.45) c.copy(low).lerp(mid, (v / 0.45) ** 0.7);
    else c.copy(mid).lerp(high, (v - 0.45) / 0.55);
    out.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}
/** The part of the shell left open, facing the camera, up to this height: angle about y from +z. */
const TOWER_OPEN = { from: -0.95, to: 0.5, top: 3.35 } as const;

function towerParts() {
  const { h, legs, r0 } = TOWER;
  const { from, to, top } = TOWER_OPEN;
  const line = (y0: number, y1: number, n: number, inset = 0) => Array.from({ length: n + 1 }, (_, i) => { const y = y0 + ((y1 - y0) * i) / n; return new THREE.Vector2(towerRadius(y) - inset, y); });
  const shell: MergePart[] = [
    { geometry: new THREE.LatheGeometry(line(top, h, 30), 72) },
    { geometry: new THREE.LatheGeometry(line(legs, top, 10), 56, to, 2 * Math.PI - (to - from)) },
    { geometry: new THREE.TorusGeometry(towerRadius(h), 0.07, 8, 72), position: [0, h, 0], rotation: ALONG_Z },
    { geometry: new THREE.TorusGeometry(towerRadius(legs), 0.09, 8, 72, 2 * Math.PI), position: [0, legs, 0], rotation: ALONG_Z },
  ];
  // Raised ribs up the shell catch the light and give it scale.
  const ribs: MergePart[] = [];
  for (let k = 0; k < 40; k++) {
    const a = (k * 2 * Math.PI) / 40;
    const inOpen = Math.atan2(Math.sin(a - (from + to) / 2), Math.cos(a - (from + to) / 2));
    const y0 = Math.abs(inOpen) < (to - from) / 2 + 0.02 ? top : legs;
    const pts = Array.from({ length: 9 }, (_, i) => { const y = y0 + ((h - y0) * i) / 8; const r = towerRadius(y) + 0.012; return new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a)); });
    ribs.push({ geometry: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.022, 4, false) });
  }
  const legsG: MergePart[] = [];
  for (let k = 0; k < 24; k++) {
    const a = (k * 2 * Math.PI) / 24, b = a + Math.PI / 24, c = a - Math.PI / 24;
    const foot: P3 = [(r0 + 0.12) * Math.sin(a), 0.1, (r0 + 0.12) * Math.cos(a)];
    for (const q of [b, c]) legsG.push(bar(foot, [towerRadius(legs) * Math.sin(q), legs, towerRadius(legs) * Math.cos(q)], 0.055, 6));
  }
  legsG.push({ geometry: new THREE.TorusGeometry(r0 + 0.3, 0.12, 8, 64), position: [0, 0.12, 0], rotation: ALONG_Z });
  // The packing: stacked wavy sheets the water films over, and the pipes that spray it.
  const fill: MergePart[] = [];
  for (let i = -8; i <= 8; i++) {
    const x = i * 0.32;
    const half = Math.sqrt(Math.max(0, 2.75 ** 2 - x * x));
    for (const y of [1.55, 1.9, 2.25]) fill.push(box([0.05, 0.3, 2 * half], [x, y, 0], [0, 0, (i % 2 ? 1 : -1) * 0.22]));
  }
  const spray: MergePart[] = [cyl(0.14, 5.3, [0, 2.78, 0], ALONG_X, 14)];
  for (let i = -6; i <= 6; i++) {
    const x = i * 0.4;
    const half = Math.sqrt(Math.max(0, 2.6 ** 2 - x * x));
    spray.push(bar([x, 2.72, -half], [x, 2.72, half], 0.04, 7));
  }
  return { shell: litFromBelow(mergeStaticParts(shell)), ribs: litFromBelow(mergeStaticParts(ribs)), legs: mergeStaticParts(legsG), fill: mergeStaticParts(fill), spray: mergeStaticParts(spray), basin: new THREE.CircleGeometry(r0 + 0.25, 48).rotateX(-Math.PI / 2) };
}

// ---------------------------------------------------------------- the ground and the lines

function groundParts() {
  const bank = mergeStaticParts([box([150, 1.6, 60], [0, -0.8, BANK_Z + 30]), box([150, 0.16, 0.5], [0, 0.03, BANK_Z + 0.25])]);
  const far = mergeStaticParts([box([150, 1.6, 40], [0, -0.8, SHORE_Z - 20]), box([150, 0.12, 0.4], [0, 0.03, SHORE_Z - 0.2])]);
  const pads = mergeStaticParts([
    box([10.4, 0.1, 6.2], [-7.6, 0.04, -0.3]), box([13.2, 0.1, 4.9], [3.7, 0.04, 1.2]), box([4.2, 0.1, 3.2], [4.4, 0.04, -4.1]),
    { geometry: new THREE.CylinderGeometry(TOWER.r0 + 0.9, TOWER.r0 + 0.9, 0.1, 56), position: [TOWER.x, 0.04, TOWER.z] },
    box([1.5, 0.9, 1.5], [PYLONS[2].at[0], -0.6, PYLONS[2].at[2]]),
  ]);
  const paint = mergeStaticParts([
    ...[4.35, 6.15].map((z): MergePart => box([44, 0.006, 0.07], [0, 0.006, z])),
    ...Array.from({ length: 21 }, (_, i): MergePart => box([1.0, 0.006, 0.06], [-21 + i * 2.1, 0.006, 5.25])),
  ]);
  return { bank, far, pads, paint };
}

/** Lamp light on the ground: soft discs that fade to nothing at the rim. */
function poolGeometry(fire: boolean): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const c = new THREE.Color();
  const pool = (x: number, z: number, rx: number, rz: number, color: string, a: number, y = 0.115) => {
    const at = pos.length / 3;
    c.set(color).multiplyScalar(a);
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    const rings = [[0.35, 0.62], [0.7, 0.2], [1, 0]];
    rings.forEach(([u, k]) => { for (let i = 0; i < 28; i++) { const t = (i * Math.PI) / 14; pos.push(x + rx * u * Math.cos(t), y, z + rz * u * Math.sin(t)); col.push(c.r * k, c.g * k, c.b * k); } });
    for (let i = 0; i < 28; i++) {
      const j = (i + 1) % 28;
      idx.push(at, at + 1 + j, at + 1 + i);
      for (let q = 0; q < 2; q++) { const o = at + 1 + q * 28; idx.push(o + i, o + j, o + 28 + i, o + j, o + 28 + j, o + 28 + i); }
    }
  };
  if (fire) pool(-7.2, 3.6, 5.2, 2.6, '#ff7a26', 0.5);
  else {
  pool(-12.6, 3.9, 3.4, 2.4, '#ffcf96', 0.26);
  pool(-3.6, -3.6, 4.4, 3, '#ffcf96', 0.26);
  pool(7.2, 4.0, 4.6, 2.6, '#ffcf96', 0.24);
  pool(7.2, -5.6, 3.6, 2.4, '#ffcf96', 0.3);
  pool(1.6, 4.3, 5.4, 2.2, '#ffcf96', 0.28);
  pool(TOWER.x, TOWER.z + 3.2, 5.2, 3.4, '#8fd6e8', 0.16);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

const ARM = 0.95;
/** Where the three wires hang on a pylon. */
export function wireAt(i: number, k: number): P3 {
  const { at, h } = PYLONS[i];
  const gantry = i === 0;
  return [at[0] + (k - 1) * (gantry ? 0.75 : ARM), at[1] + h - (gantry ? 0.25 : k === 1 ? 0.12 : 0.75), at[2]];
}
export const wireSag = (i: number): number => (i === 0 ? 0.12 : 0.85);

function pylonParts() {
  const steel: MergePart[] = [];
  const wires: number[] = [];
  PYLONS.forEach(({ at: [x, y, z], h }, i) => {
    if (i === 0) {
      for (const s of [-1.15, 1.15]) steel.push(bar([x + s, 0, z], [x + s, h, z], 0.06, 6));
      steel.push(bar([x - 1.3, h, z], [x + 1.3, h, z], 0.06, 6));
    } else {
      const r = 0.024;
      const at = (sx: number, sz: number, u: number): P3 => { const w = 0.62 * (1 - u) + 0.1 * u; return [x + sx * w, y + h * u, z + sz * w]; };
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) steel.push(bar(at(sx, sz, 0), at(sx, sz, 1), 0.035, 5));
      const levels = [0, 0.2, 0.37, 0.52, 0.65, 0.76, 0.86, 0.95];
      for (let k = 0; k < levels.length - 1; k++) {
        const c: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        c.forEach(([sx, sz], j) => {
          const [tx, tz] = c[(j + 1) % 4];
          steel.push(bar(at(sx, sz, levels[k]), at(tx, tz, levels[k + 1]), r, 4), bar(at(tx, tz, levels[k]), at(sx, sz, levels[k + 1]), r, 4));
        });
      }
      steel.push(bar([x - ARM - 0.1, y + h - 0.55, z], [x + ARM + 0.1, y + h - 0.55, z], 0.04, 5), bar([x - ARM, y + h - 0.55, z], [x, y + h - 0.1, z], r, 4), bar([x + ARM, y + h - 0.55, z], [x, y + h - 0.1, z], r, 4));
    }
    if (i === PYLONS.length - 1) return;
    for (let k = 0; k < 3; k++) {
      const a = wireAt(i, k), b = wireAt(i + 1, k);
      let last: P3 | null = null;
      for (let j = 0; j <= 18; j++) {
        const s = j / 18;
        const p: P3 = [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s - wireSag(i) * 4 * s * (1 - s), a[2] + (b[2] - a[2]) * s];
        if (last) wires.push(...last, ...p);
        last = p;
      }
    }
  });
  const wire = new THREE.BufferGeometry();
  wire.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  return { steel: mergeStaticParts(steel), wire };
}

function pulseGeometry(): THREE.InstancedBufferGeometry {
  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  const A: number[] = [], B: number[] = [], R: number[] = [];
  for (let i = 0; i < PYLONS.length - 1; i++) for (let k = 0; k < 3; k++) {
    const a = wireAt(i, k), b = wireAt(i + 1, k);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const n = Math.max(1, Math.round(len / 2.4));
    for (let j = 0; j < n; j++) { A.push(...a); B.push(...b); R.push(j / n + k * 0.31, wireSag(i), 1 / len); }
  }
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 3));
  g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 3));
  g.setAttribute('aRun', new THREE.InstancedBufferAttribute(new Float32Array(R), 3));
  g.instanceCount = R.length / 3;
  return g;
}

// ---------------------------------------------------------------- the city

export interface CityBuild {
  matrices: Float32Array;
  house: Float32Array;
  count: number;
}
/** Ground under a district: only the hillside rises. */
const groundAt = (plot: number, z: number): number => CITY_PLOTS[plot].hill * Math.max(0, (SHORE_Z - 2 - z) / (SHORE_Z - CITY_DEPTH.z1)) ** 1.15;

const FERRIS: P3 = [-24.6, 3.05, -26.4];
const STADIUM: P3 = [8.6, 0, -29.2];

function cityParts(): { city: CityBuild; neon: THREE.BufferGeometry; glows: THREE.InstancedBufferGeometry; hills: THREE.BufferGeometry } {
  const r = rng(20261225);
  const M: number[] = [];
  const H: number[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const put = (d: number, x: number, z: number, w: number, h: number, dp: number, style: number, turn = 0) => {
    const y = groundAt(d, z);
    m.compose(new THREE.Vector3(x, y + h / 2, z), q.setFromAxisAngle(up, turn), new THREE.Vector3(w, h, dp));
    M.push(...m.elements);
    H.push(d, r(), style, 0);
    return y + h;
  };
  type Lamp = { at: P3; size: [number, number]; color: string; a: number; kind: number; wheel?: [number, number, number] };
  const lamps: Lamp[] = [];
  const lamp = (l: Lamp, reflect = true) => {
    lamps.push(l);
    // Its reflection: the same lamp under the water, drawn out by the ripples.
    if (reflect && l.at[2] < BANK_Z) lamps.push({ ...l, at: [l.at[0], 2 * WATER_Y - l.at[1], l.at[2]], size: [l.size[0] * 0.8, l.size[1] * 2.6], a: l.a * 0.42, wheel: l.wheel ? [l.wheel[0], l.wheel[1], -1] : undefined });
  };

  CITY_PLOTS.forEach((p, d) => {
    const tall: Array<{ x: number; z: number; top: number }> = [];
    let tries = 0, made = 0;
    const taken: Array<[number, number, number]> = [];
    while (made < p.count && tries < p.count * 14) {
      tries += 1;
      const depth = r() ** 0.8;
      const x = p.x0 + (p.x1 - p.x0) * r();
      const z = CITY_DEPTH.z0 + (CITY_DEPTH.z1 - CITY_DEPTH.z0) * depth;
      if (d === 0 && Math.hypot(x - STADIUM[0], (z - STADIUM[2]) * 1.2) < 3.6) continue;
      const mid = 1 - Math.abs((x - (p.x0 + p.x1) / 2) / ((p.x1 - p.x0) / 2));
      // Taller toward the middle of the district and away from the water.
      const h = p.hill ? p.low + (p.high - p.low) * r() : p.low + (p.high - p.low) * (0.12 + 0.88 * r() ** 1.7) * (0.45 + 0.55 * mid) * (0.6 + 0.4 * Math.min(1, depth * 2.2));
      const w = p.hill ? 0.7 + 0.6 * r() : 0.95 + 0.95 * r();
      if (taken.some(([a, b, c]) => Math.abs(a - x) < (c + w) * 0.52 && Math.abs(b - z) < 1.15)) continue;
      taken.push([x, z, w]);
      const dp = w * (0.75 + 0.4 * r());
      const style = h > 6.6 ? 2 : r() < 0.3 ? 1 : 0;
      const top = put(d, x, z, w, h, dp, style, p.hill || d === 4 ? (r() - 0.5) * 0.5 : 0);
      made += 1;
      // Set-backs make towers of the tall ones.
      if (h > 5.4) {
        const h2 = h * (0.16 + 0.16 * r());
        m.compose(new THREE.Vector3(x, top + h2 / 2, z), q.identity(), new THREE.Vector3(w * 0.62, h2, dp * 0.62));
        M.push(...m.elements);
        H.push(d, r(), 0, 0);
        tall.push({ x, z, top: top + h2 });
      }
    }
    tall.sort((a, b) => b.top - a.top).slice(0, 3).forEach((t) => lamp({ at: [t.x, t.top + 0.25, t.z], size: [0.75, 0.75], color: '#ff2a1c', a: 1.1, kind: 7 }, false));
    // Street lamps along the front, and a scatter between the houses.
    const n = Math.round((p.x1 - p.x0) / 0.85);
    for (let i = 0; i <= n; i++) lamp({ at: [p.x0 + ((p.x1 - p.x0) * i) / n, 0.42, SHORE_Z - 0.35], size: [0.52, 0.52], color: '#ffb35c', a: 0.85, kind: d });
    for (let i = 0; i < n * 1.6; i++) {
      const z = CITY_DEPTH.z0 - r() * 14;
      lamp({ at: [p.x0 + (p.x1 - p.x0) * r(), groundAt(d, z) + 0.35, z], size: [0.6, 0.6], color: r() < 0.7 ? '#ff9a45' : '#ffd9a0', a: 0.55, kind: d }, false);
    }
    // The district's own light on the haze.
    const cx = (p.x0 + p.x1) / 2;
    lamp({ at: [cx, 1.4 + p.hill * 0.4 + p.high * 0.12, SHORE_Z - 6], size: [(p.x1 - p.x0) * 1.35, 7 + p.high * 0.7], color: d === 2 ? '#ff8f3e' : d === 5 ? '#7fb0ff' : '#ff9a4a', a: 0.105, kind: d }, false);
  });

  // The ferris wheel on the harbour front.
  const [fx, fy, fz] = FERRIS;
  const R = 2.55;
  for (let k = 0; k < 28; k++) lamp({ at: [fx, fy, fz], size: [0.4, 0.4], color: ['#ff5fa2', '#ffd24a', '#5fd8ff', '#a77bff'][k % 4], a: 1.25, kind: 1, wheel: [R, (k * 2 * Math.PI) / 28, 1] });
  for (let k = 0; k < 14; k++) for (const u of [0.35, 0.68]) lamp({ at: [fx, fy, fz], size: [0.2, 0.2], color: '#fff2d6', a: 0.8, kind: 1, wheel: [R * u, (k * 2 * Math.PI) / 14, 1] }, false);
  lamp({ at: [fx, fy, fz], size: [1.0, 1.0], color: '#ff9ad0', a: 0.9, kind: 1 });
  // Stadium floodlights.
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const at: P3 = [STADIUM[0] + sx * 2.5, 3.5, STADIUM[2] + sz * 1.5];
    lamp({ at, size: [1.5, 1.5], color: '#cfe6ff', a: 0.6, kind: 0 }, sz > 0);
    lamp({ at, size: [0.5, 0.5], color: '#ffffff', a: 1.0, kind: 0 }, false);
  }
  lamp({ at: [STADIUM[0], 0.9, STADIUM[2]], size: [6.2, 3.0], color: '#bfe6d0', a: 0.22, kind: 0 }, false);

  // On our side: station lamps, always on, and the fire's glow in front of the furnace.
  for (const [x, y, z] of [[-12.6, 6.4, 3.6], [-3.6, 7.2, -3.2], [7.4, 6.6, -5.9]] as P3[]) {
    lamps.push({ at: [x, y, z], size: [1.5, 1.5], color: '#ffe3b8', a: 0.8, kind: 6 }, { at: [x, y, z], size: [0.4, 0.4], color: '#ffffff', a: 1.6, kind: 6 });
  }
  for (const [x, z] of [[-1.5, DECK.z1 + 0.05], [1.0, DECK.z1 + 0.05], [3.6, DECK.z1 + 0.05], [5.9, DECK.z1 + 0.05]]) lamps.push({ at: [x, DECK.top + 0.62, z], size: [0.5, 0.5], color: '#ffd9a0', a: 0.75, kind: 6 });
  for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3 + 0.3; lamps.push({ at: [TOWER.x + towerRadius(TOWER.h) * Math.sin(a), TOWER.h + 0.15, TOWER.z + towerRadius(TOWER.h) * Math.cos(a)], size: [0.62, 0.62], color: '#ff2a1c', a: 1.1, kind: 7 }); }
  for (let i = 1; i < PYLONS.length; i++) lamps.push({ at: [PYLONS[i].at[0], PYLONS[i].at[1] + PYLONS[i].h + 0.1, PYLONS[i].at[2]], size: [0.5, 0.5], color: '#ff2a1c', a: 1.0, kind: 7 });
  lamps.push({ at: [-7.2, 2.0, 2.15], size: [7.5, 4.2], color: '#ff7a1f', a: 0.2, kind: 8 });

  // One instanced quad for all of it.
  const quad = new THREE.PlaneGeometry(1, 1);
  const glows = new THREE.InstancedBufferGeometry();
  glows.index = quad.index;
  glows.setAttribute('position', quad.getAttribute('position'));
  const c = new THREE.Color();
  const attr = (n: number, f: (l: Lamp) => number[]) => new THREE.InstancedBufferAttribute(new Float32Array(lamps.flatMap(f)), n);
  glows.setAttribute('aAt', attr(3, (l) => l.at));
  glows.setAttribute('aSize', attr(2, (l) => l.size));
  glows.setAttribute('aColor', attr(4, (l) => { c.set(l.color); return [c.r, c.g, c.b, l.a]; }));
  glows.setAttribute('aKind', attr(1, (l) => [l.kind]));
  glows.setAttribute('aWheel', attr(3, (l) => l.wheel ?? [0, 0, 0]));
  glows.instanceCount = lamps.length;

  // ---- landmarks drawn as light
  const neon: THREE.BufferGeometry[] = [];
  const sign = (parts: MergePart[], color: string, power: number, d: number) => {
    const g = mergeStaticParts(parts);
    const n = g.getAttribute('position').count;
    c.set(color).multiplyScalar(power);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('aGlow', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aDistrict', new THREE.BufferAttribute(new Float32Array(n).fill(d), 1));
    g.deleteAttribute('normal');
    neon.push(g);
  };
  // Hospital: a wide block with a cross you can find from anywhere.
  put(5, 0.3, -28.2, 4.2, 4.4, 1.6, 1);
  sign([box([0.34, 1.25, 0.1], [0.3, 5.35, -27.4]), box([1.25, 0.34, 0.1], [0.3, 5.35, -27.4])], '#ff1626', 1.35, 5);
  sign([box([1.75, 0.05, 0.08], [0.3, 6.15, -27.45]), box([1.75, 0.05, 0.08], [0.3, 4.55, -27.45]), box([0.05, 1.65, 0.08], [-0.55, 5.35, -27.45]), box([0.05, 1.65, 0.08], [1.15, 5.35, -27.45])], '#dfe9ff', 0.7, 5);
  // Stadium: a glowing bowl, with masts.
  const [sx, , sz] = STADIUM;
  sign([{ geometry: new THREE.CylinderGeometry(2.5, 2.2, 0.9, 40, 1, true), position: [sx, 0.75, sz], scale: [1, 1, 0.62] }], '#35506e', 0.45, 0);
  sign([{ geometry: new THREE.CircleGeometry(2.2, 40).rotateX(-Math.PI / 2), position: [sx, 0.5, sz], scale: [1, 1, 0.62] }], '#2faa4a', 0.75, 0);
  sign([box([0.05, 0.02, 2.2], [sx, 0.53, sz]), { geometry: new THREE.TorusGeometry(0.42, 0.025, 4, 28), position: [sx, 0.53, sz], rotation: ALONG_Z }], '#eafff0', 0.9, 0);
  sign([{ geometry: new THREE.TorusGeometry(2.55, 0.07, 5, 48), position: [sx, 1.24, sz], rotation: ALONG_Z, scale: [1, 0.62, 1] }, { geometry: new THREE.TorusGeometry(2.3, 0.04, 5, 48), position: [sx, 0.45, sz], rotation: ALONG_Z, scale: [1, 0.62, 1] }], '#6cc4ff', 1.3, 0);
  sign([-1, 1].flatMap((a) => [-1, 1].map((b): MergePart => box([0.6, 0.3, 0.08], [sx + a * 2.5, 3.5, sz + b * 1.5]))), '#ffffff', 1.2, 0);
  sign([-1, 1].flatMap((a) => [-1, 1].map((b): MergePart => bar([sx + a * 2.5, 0, sz + b * 1.5], [sx + a * 2.5, 3.4, sz + b * 1.5], 0.045))), '#5b6a80', 0.5, 0);
  // Market: signs down the fronts of the towers, and awnings along the street.
  sign([box([0.16, 2.6, 0.08], [-9.7, 4.6, -26.75])], '#ff1f7e', 1.5, 2);
  sign([box([0.16, 1.9, 0.08], [-6.2, 3.6, -26.75])], '#12b9ff', 1.3, 2);
  sign(Array.from({ length: 9 }, (_, i): MergePart => box([0.72, 0.09, 0.06], [-12 + i * 0.98, 0.72, -26.6])), '#ffc24a', 1.5, 2);
  sign([box([1.7, 0.42, 0.08], [-7.9, 2.35, -26.75])], '#ff8a10', 1.1, 2);
  // Old town: a clock tower and a church spire.
  put(4, -17.8, -27.4, 0.95, 5.0, 0.95, 0);
  sign([{ geometry: new THREE.CircleGeometry(0.34, 24), position: [-17.8, 4.45, -26.9] }], '#fff0c4', 1.6, 4);
  sign([{ geometry: new THREE.ConeGeometry(0.75, 1.3, 4), position: [-17.8, 5.65, -27.4], rotation: [0, Math.PI / 4, 0] }], '#4d3a20', 0.6, 4);
  sign(Array.from({ length: 8 }, (_, i): MergePart => { const a = (i * Math.PI) / 7; return cyl(0.05, 0.05, [-22.4 + i * 1.25, 0.95 + 0.28 * Math.sin(a * 3), -26.4], undefined, 6); }), '#ffd9a0', 2, 4);
  // Harbour: the wheel's legs, and cranes with lit jibs.
  sign([bar([fx - 1.1, 0, fz - 0.2], [fx, fy, fz - 0.2], 0.05), bar([fx + 1.1, 0, fz - 0.2], [fx, fy, fz - 0.2], 0.05), { geometry: new THREE.TorusGeometry(R, 0.035, 5, 48), position: [fx, fy, fz] }, { geometry: new THREE.TorusGeometry(R * 0.68, 0.02, 4, 40), position: [fx, fy, fz] }], '#b05cff', 0.75, 1);
  for (const x of [-33.2, -30.4]) sign([bar([x, 0, -26.6], [x, 3.7, -26.6], 0.07), bar([x + 0.7, 0, -26.6], [x + 0.7, 3.7, -26.6], 0.07), bar([x - 1.5, 3.8, -26.6], [x + 1.6, 3.8, -26.6], 0.07), bar([x + 0.35, 4.8, -26.6], [x - 1.5, 3.8, -26.6], 0.03), bar([x + 0.35, 4.8, -26.6], [x + 1.6, 3.8, -26.6], 0.03)], '#ff9b3d', 0.75, 1);
  // Hillside: a string of lights up the winding road.
  sign(Array.from({ length: 26 }, (_, i): MergePart => { const u = i / 25; const z = -28 - u * 14; return cyl(0.05, 0.05, [20 + 9 * Math.sin(u * 7.5) + u * 4, groundAt(3, z) + 0.55, z], undefined, 5); }), '#ffcf8a', 2, 3);
  const neonGeo = mergeNeon(neon);

  // The hill itself.
  const hill: MergePart[] = [];
  const p = CITY_PLOTS[3];
  const cols = 16, rows = 8;
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const z = SHORE_Z - 1 - (j / rows) * 26;
    const x = p.x0 - 6 + ((p.x1 + 26 - p.x0) * i) / cols;
    const side = Math.min(1, Math.max(0, (x - p.x0 + 6) / 15));
    pos.push(x, groundAt(3, Math.max(z, CITY_DEPTH.z1 - 6)) * (0.15 + 0.85 * side * side * (3 - 2 * side)) * (j === 0 ? 0 : 1) - 0.02, z);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i; idx.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1); }
  const hg = new THREE.BufferGeometry();
  hg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hg.setIndex(idx);
  hg.computeVertexNormals();
  hill.push({ geometry: hg });
  return { city: { matrices: new Float32Array(M), house: new Float32Array(H), count: H.length / 4 }, neon: neonGeo, glows, hills: mergeStaticParts(hill) };
}

function mergeNeon(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, n] of [['position', 3], ['aGlow', 3], ['aDistrict', 1]] as const) {
    const total = parts.reduce((a, p) => a + p.getAttribute(name).array.length, 0);
    const out = new Float32Array(total);
    let at = 0;
    for (const p of parts) { out.set(p.getAttribute(name).array as Float32Array, at); at += p.getAttribute(name).array.length; }
    g.setAttribute(name, new THREE.BufferAttribute(out, n));
  }
  parts.forEach((p) => p.dispose());
  return g;
}

/** Quads with a seed each: puffs, drops and streaks. */
export function seededQuads(n: number, disc = true): THREE.InstancedBufferGeometry {
  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  const s = new Float32Array(n * 4);
  const r = rng(77 + n);
  for (let i = 0; i < n; i++) {
    if (disc) {
      const rad = Math.sqrt((i + 0.5) / n) * 0.9;
      const a = i * 2.39996;
      s.set([Math.cos(a) * rad, Math.sin(a) * rad, (i * 0.618034) % 1, 0.75 + ((i * 0.377) % 0.5)], i * 4);
    } else s.set([r() * 2 - 1, r() * 2 - 1, r(), r()], i * 4);
  }
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4));
  g.instanceCount = n;
  return g;
}

function build() {
  return {
    rotor: rotor(), casing: turbineCasing(), generator: generatorParts(), deck: deckParts(), condenser: condenserParts(), pumps: pumpParts(), transformer: transformerParts(),
    tower: towerParts(), ground: groundParts(), pools: poolGeometry(false), firePool: poolGeometry(true), pylons: pylonParts(), pulses: pulseGeometry(), ...cityParts(),
    house: new THREE.BoxGeometry(1, 1, 1), river: new THREE.PlaneGeometry(150, BANK_Z - SHORE_Z).rotateX(-Math.PI / 2).translate(0, 0, (BANK_Z + SHORE_Z) / 2),
    masts: mergeStaticParts(([[-12.6, 6.4, 3.6], [-3.6, 7.2, -3.2], [7.4, 6.6, -5.9]] as P3[]).flatMap(([x, y, z]) => [bar([x, 0, z], [x, y, z], 0.05, 8), box([0.5, 0.07, 0.24], [x, y, z])])),
  };
}
export type PowerGeos = ReturnType<typeof build>;
let _geos: PowerGeos | null = null;
/** Built on first use and kept: about a tenth of a second on a laptop. */
export const getPowerGeos = (): PowerGeos => (_geos ??= build());
