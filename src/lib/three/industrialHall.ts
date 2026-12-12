/**
 * The process hall around every unit: portal-frame steel, a background pipe rack, a cable tray,
 * high-bay lamps, safety bollards and painted walkway lines.
 *
 * Everything that shares a look is merged into one mesh with per-vertex colour, so the whole hall
 * costs three draw calls (solids, lamp glow, floor paint) however much steel is in it. Nothing in
 * the hall casts shadows, so the shadow pass is unchanged.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface HallLayout {
  /** z of the back wall face. */
  wallZ: number;
  /** x of the side column lines (the hall is symmetric about x = 0). */
  halfWidth: number;
  /** Underside of the roof beams (m). */
  eaveY: number;
  /** z of the front-most portal frame. */
  frontZ: number;
  /** Equipment pad: centre x, half width and half depth, for bollards and walkway lines. */
  pad: { cx: number; halfW: number; halfD: number };
  /** Bollards at the pad corners (off for the long plant pad, where they crowd the home page). */
  bollards?: boolean;
  /** Centre z of the background pipe rack. */
  rackZ: number;
}

export interface HallPalette {
  steel: string;
  steelDark: string;
  safety: string;
  tray: string;
  pipes: [string, string, string, string, string, string];
}

export interface HallGeometry {
  solids: THREE.BufferGeometry;
  glow: THREE.BufferGeometry;
  paint: THREE.BufferGeometry;
  /** Counts, for the validation script. */
  stats: { solidTriangles: number; columns: number; lamps: number; pipes: number };
}

const _color = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _p = new THREE.Vector3();
const X_AXIS_ROT = new THREE.Euler(0, 0, Math.PI / 2);

function paint(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  _color.set(hex);
  const n = geo.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) {
    colors[i * 3] = _color.r;
    colors[i * 3 + 1] = _color.g;
    colors[i * 3 + 2] = _color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function place(geo: THREE.BufferGeometry, x: number, y: number, z: number, rot?: THREE.Euler) {
  _q.setFromEuler(rot ?? new THREE.Euler());
  _p.set(x, y, z);
  _m.compose(_p, _q, _s);
  geo.applyMatrix4(_m);
  return geo;
}

/** A box given by its centre and size. */
function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: string) {
  return paint(place(new THREE.BoxGeometry(w, h, d), x, y, z), hex);
}

/** A cylinder lying along x. */
function pipeX(radius: number, length: number, x: number, y: number, z: number, hex: string, segments = 14) {
  return paint(
    place(new THREE.CylinderGeometry(radius, radius, length, segments, 1, true), x, y, z, X_AXIS_ROT),
    hex,
  );
}

function uprightCylinder(r: number, h: number, x: number, y: number, z: number, hex: string, segments = 12) {
  return paint(place(new THREE.CylinderGeometry(r, r, h, segments), x, y, z), hex);
}

/** An H-section column: two flanges and a web, standing on a base plate. */
function column(x: number, z: number, height: number, p: HallPalette, out: THREE.BufferGeometry[]) {
  const fw = 0.34;
  const ft = 0.05;
  const depth = 0.36;
  out.push(box(fw, height, ft, x, height / 2, z - depth / 2 + ft / 2, p.steel));
  out.push(box(fw, height, ft, x, height / 2, z + depth / 2 - ft / 2, p.steel));
  out.push(box(0.04, height, depth - 2 * ft, x, height / 2, z, p.steel));
  out.push(box(0.62, 0.04, 0.62, x, 0.02 - 0.052, z, p.steelDark));
}

export function buildIndustrialHall(layout: HallLayout, p: HallPalette): HallGeometry {
  const { wallZ, halfWidth: hw, eaveY, frontZ, pad, rackZ } = layout;
  const solids: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const marks: THREE.BufferGeometry[] = [];
  let columns = 0;
  let lamps = 0;
  let pipes = 0;

  // Portal frames every 6 m from the back wall forward: two columns, a roof beam, a crane rail.
  const frameZs: number[] = [];
  for (let z = wallZ + 0.3; z <= frontZ + 1e-6; z += 6) frameZs.push(z);
  for (const z of frameZs) {
    column(-hw, z, eaveY, p, solids);
    column(hw, z, eaveY, p, solids);
    columns += 2;
    solids.push(box(2 * hw + 0.4, 0.55, 0.26, 0, eaveY + 0.27, z, p.steel));
    // Haunches where the roof beam meets each column.
    solids.push(box(0.9, 0.3, 0.2, -hw + 0.5, eaveY - 0.1, z, p.steel));
    solids.push(box(0.9, 0.3, 0.2, hw - 0.5, eaveY - 0.1, z, p.steel));
  }
  const runZ0 = frameZs[0];
  const runZ1 = frameZs[frameZs.length - 1];
  const runLen = runZ1 - runZ0;
  const runMid = (runZ0 + runZ1) / 2;
  // Crane rails and roof purlins along the hall.
  for (const sx of [-1, 1]) {
    solids.push(box(0.32, 0.45, runLen + 0.4, sx * (hw - 0.34), eaveY - 1.7, runMid, p.safety));
    solids.push(box(0.5, 0.2, 0.3, sx * (hw - 0.22), eaveY - 1.95, runZ0, p.steelDark));
  }
  for (let x = -hw + 3; x <= hw - 3 + 1e-6; x += 3) {
    solids.push(box(0.14, 0.22, runLen, x, eaveY + 0.66, runMid, p.steelDark));
  }

  // Wall columns between the frames on the back wall, so the wall reads as clad steel.
  for (let x = -hw + 6; x <= hw - 6 + 1e-6; x += 6) {
    column(x, wallZ + 0.2, eaveY, p, solids);
    columns += 1;
  }

  // Background pipe rack: bents every 4 m, two tiers, six lines of pipe.
  const rackHalf = hw - 2.5;
  const tierA = 3.0;
  const tierB = 4.1;
  for (let x = -rackHalf; x <= rackHalf + 1e-6; x += 4) {
    for (const dz of [-0.55, 0.55]) solids.push(box(0.18, tierB + 0.1, 0.18, x, (tierB + 0.1) / 2 - 0.05, rackZ + dz, p.steelDark));
    solids.push(box(0.16, 0.18, 1.3, x, tierA, rackZ, p.steelDark));
    solids.push(box(0.16, 0.18, 1.3, x, tierB, rackZ, p.steelDark));
  }
  for (const dz of [-0.55, 0.55]) {
    solids.push(box(2 * rackHalf, 0.14, 0.12, 0, tierA, rackZ + dz, p.steelDark));
    solids.push(box(2 * rackHalf, 0.14, 0.12, 0, tierB, rackZ + dz, p.steelDark));
  }
  const pipeLen = 2 * rackHalf + 2;
  const tierAPipes: Array<[number, number, string]> = [
    [-0.36, 0.11, p.pipes[0]],
    [-0.08, 0.075, p.pipes[1]],
    [0.17, 0.09, p.pipes[2]],
    [0.4, 0.06, p.pipes[3]],
  ];
  for (const [dz, r, hex] of tierAPipes) {
    solids.push(pipeX(r, pipeLen, 0, tierA + 0.09 + r, rackZ + dz, hex));
    pipes += 1;
  }
  const tierBPipes: Array<[number, number, string]> = [
    [-0.25, 0.14, p.pipes[4]],
    [0.22, 0.08, p.pipes[5]],
  ];
  for (const [dz, r, hex] of tierBPipes) {
    solids.push(pipeX(r, pipeLen, 0, tierB + 0.09 + r, rackZ + dz, hex));
    pipes += 1;
  }

  // Ladder cable tray along the back wall.
  const trayY = 5.2;
  const trayZ = wallZ + 0.55;
  const trayLen = 2 * hw - 1;
  solids.push(box(trayLen, 0.1, 0.03, 0, trayY, trayZ - 0.2, p.tray));
  solids.push(box(trayLen, 0.1, 0.03, 0, trayY, trayZ + 0.2, p.tray));
  for (let x = -trayLen / 2 + 0.2; x <= trayLen / 2; x += 0.45) {
    solids.push(box(0.04, 0.025, 0.4, x, trayY - 0.04, trayZ, p.tray));
  }

  // High-bay lamps under every frame except the one on the wall: housing, drop rod, glowing lens.
  for (const z of frameZs.slice(1)) {
    for (const x of [-hw / 2, 0, hw / 2]) {
      const lampY = eaveY - 1.1;
      solids.push(box(0.04, 1.0, 0.04, x, lampY + 0.6, z, p.steelDark));
      solids.push(
        paint(place(new THREE.CylinderGeometry(0.2, 0.42, 0.3, 18, 1, true), x, lampY, z), p.steelDark),
      );
      glow.push(
        place(new THREE.CircleGeometry(0.38, 18), x, lampY - 0.14, z, new THREE.Euler(Math.PI / 2, 0, 0)),
      );
      lamps += 1;
    }
  }

  // Yellow bollards guarding the pad corners.
  const bx = pad.halfW + 0.45;
  const bz = pad.halfD + 0.45;
  for (const sx of layout.bollards === false ? [] : [-1, 1]) {
    for (const sz of [-1, 1]) {
      solids.push(uprightCylinder(0.075, 0.95, pad.cx + sx * bx, 0.475 - 0.052, sz * bz, p.safety));
      solids.push(uprightCylinder(0.08, 0.06, pad.cx + sx * bx, 0.75, sz * bz, p.steelDark));
    }
  }

  // Painted walkway in front of the pad and a keep-clear line in front of the rack.
  const lineLen = 2 * hw - 2;
  for (const z of [pad.halfD + 1.3, pad.halfD + 2.8]) {
    marks.push(place(new THREE.PlaneGeometry(lineLen, 0.07), 0, -0.05, z, new THREE.Euler(-Math.PI / 2, 0, 0)));
  }
  marks.push(place(new THREE.PlaneGeometry(2 * rackHalf + 1, 0.07), 0, -0.05, rackZ + 1.2, new THREE.Euler(-Math.PI / 2, 0, 0)));
  // Chevron hatching at the walkway ends.
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 5; i += 1) {
      const x = sx * (hw - 3 - i * 0.5);
      marks.push(
        place(
          new THREE.PlaneGeometry(0.07, 1.6),
          x,
          -0.05,
          pad.halfD + 2.05,
          new THREE.Euler(-Math.PI / 2, 0, sx * 0.6),
        ),
      );
    }
  }

  const solidGeo = mergeGeometries(solids, false);
  const glowGeo = mergeGeometries(glow, false);
  const paintGeo = mergeGeometries(marks, false);
  for (const g of [...solids, ...glow, ...marks]) g.dispose();
  if (!solidGeo || !glowGeo || !paintGeo) throw new Error('industrial hall: geometry merge failed');
  solidGeo.computeBoundingSphere();
  solidGeo.computeBoundingBox();
  return {
    solids: solidGeo,
    glow: glowGeo,
    paint: paintGeo,
    stats: {
      solidTriangles: (solidGeo.index ? solidGeo.index.count : solidGeo.getAttribute('position').count) / 3,
      columns,
      lamps,
      pipes,
    },
  };
}

/** Vertical ribs of profiled wall cladding, tiled along the back wall. */
let _claddingCache: { dark: THREE.CanvasTexture | null; light: THREE.CanvasTexture | null } = {
  dark: null,
  light: null,
};

export function createCladdingTexture(dark: boolean, wallWidth: number): THREE.CanvasTexture {
  const slot = dark ? 'dark' : 'light';
  let tex = _claddingCache[slot];
  if (!tex) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 4;
    const ctx = canvas.getContext('2d')!;
    const hi = dark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.55)';
    const lo = dark ? 'rgba(0,0,0,0.35)' : 'rgba(15,23,42,0.22)';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 64, 4);
    // Trapezoidal rib: a lit face and a shadowed face every 64 px.
    ctx.fillStyle = hi;
    ctx.fillRect(4, 0, 6, 4);
    ctx.fillStyle = lo;
    ctx.fillRect(14, 0, 6, 4);
    ctx.fillStyle = dark ? 'rgba(0,0,0,0.12)' : 'rgba(15,23,42,0.06)';
    ctx.fillRect(10, 0, 4, 4);
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    _claddingCache = { ..._claddingCache, [slot]: tex };
  }
  // Ribs every 0.6 m.
  tex.repeat.set(wallWidth / 0.6, 1);
  return tex;
}

export const HALL_PALETTE_DARK: HallPalette = {
  steel: '#3B4757',
  steelDark: '#2A333F',
  safety: '#C79A12',
  tray: '#59636F',
  pipes: ['#9AA3AD', '#3D7A5C', '#B48E2A', '#8C3A33', '#A7B0BA', '#56708E'],
};

export const HALL_PALETTE_LIGHT: HallPalette = {
  steel: '#7D8DA2',
  steelDark: '#5F6E82',
  safety: '#E0B21C',
  tray: '#8995A5',
  pipes: ['#C9D0D8', '#4E9473', '#D1A83A', '#A64A41', '#D5DBE1', '#6B88A8'],
};
