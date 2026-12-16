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
  /**
   * Open-air site instead of a shed: no portal frames, roof, crane rails or wall-hung cable tray.
   * Floodlight masts light the plant and the rest of the site stands as silhouettes in the haze.
   */
  openAir?: boolean;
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
  /** Lamp lenses and beacons, painted per vertex (white lenses, red aviation lights). */
  glow: THREE.BufferGeometry;
  paint: THREE.BufferGeometry;
  /** Open air only: soft pools of floodlight on the concrete (vertex colour falls to black). */
  pools: THREE.BufferGeometry | null;
  /** Counts, for the validation script. */
  stats: { solidTriangles: number; columns: number; lamps: number; pipes: number };
}

/** Colours of the open-air site's far silhouettes and lights. */
export interface SitePalette {
  /** Far shapes: `haze` at their foot, `silhouette` at the top. */
  haze: string;
  silhouette: string;
  plinth: string;
  lens: string;
  beacon: string;
  flare: string;
  pool: string;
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

export function buildIndustrialHall(layout: HallLayout, p: HallPalette, site?: SitePalette): HallGeometry {
  const { wallZ, halfWidth: hw, eaveY, frontZ, pad, rackZ } = layout;
  const openAir = Boolean(layout.openAir);
  const solids: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const marks: THREE.BufferGeometry[] = [];
  const pools: THREE.BufferGeometry[] = [];
  let columns = 0;
  let lamps = 0;
  let pipes = 0;

  // Portal frames every 6 m from the back wall forward: two columns, a roof beam, a crane rail.
  // The open-air site has none of the shed: no frames, roof, crane rails or wall columns.
  const frameZs: number[] = [];
  if (!openAir) {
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

  if (!openAir) {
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
          paint(
            place(new THREE.CircleGeometry(0.38, 18), x, lampY - 0.14, z, new THREE.Euler(Math.PI / 2, 0, 0)),
            '#FFFFFF',
          ),
        );
        lamps += 1;
      }
    }
  }
  if (openAir && site) {
    const yard = buildOpenAirSite(layout, p, site);
    solids.push(...yard.solids);
    glow.push(...yard.glow);
    pools.push(...yard.pools);
    lamps += yard.lamps;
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
  const poolGeo = pools.length > 0 ? mergeGeometries(pools, false) : null;
  for (const g of [...solids, ...glow, ...marks, ...pools]) g.dispose();
  if (!solidGeo || !glowGeo || !paintGeo || (pools.length > 0 && !poolGeo)) {
    throw new Error('industrial hall: geometry merge failed');
  }
  solidGeo.computeBoundingSphere();
  solidGeo.computeBoundingBox();
  return {
    solids: solidGeo,
    glow: glowGeo,
    paint: paintGeo,
    pools: poolGeo,
    stats: {
      solidTriangles: (solidGeo.index ? solidGeo.index.count : solidGeo.getAttribute('position').count) / 3,
      columns,
      lamps,
      pipes,
    },
  };
}

/** Paints a geometry from `foot` at the ground to `top` at height `topY`: distant shapes in haze. */
function haze(geo: THREE.BufferGeometry, foot: string, top: string, topY: number): THREE.BufferGeometry {
  const a = new THREE.Color(foot);
  const b = new THREE.Color(top);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const t = Math.min(1, Math.max(0, pos.getY(i) / topY)) ** 0.6;
    _color.copy(a).lerp(b, t);
    colors[i * 3] = _color.r;
    colors[i * 3 + 1] = _color.g;
    colors[i * 3 + 2] = _color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Applies a matrix to a fresh geometry and returns it. */
function xform(geo: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry {
  geo.applyMatrix4(m);
  return geo;
}

/**
 * A soft disc of light on the ground: rings of vertices whose colour falls from `hex` at the centre
 * to black at the rim, drawn additively, so it needs no texture. Stretched by `sx`/`sz`.
 */
function lightPool(x: number, z: number, radius: number, sx: number, sz: number, hex: string, strength: number) {
  const rings = [0, 0.3, 0.55, 0.78, 1];
  const falloff = [1, 0.72, 0.38, 0.13, 0];
  const seg = 28;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  _color.set(hex).multiplyScalar(strength);
  pos.push(x, 0, z);
  col.push(_color.r, _color.g, _color.b);
  for (let ri = 1; ri < rings.length; ri += 1) {
    for (let i = 0; i < seg; i += 1) {
      const a = (i / seg) * Math.PI * 2;
      pos.push(x + Math.cos(a) * radius * rings[ri] * sx, 0, z + Math.sin(a) * radius * rings[ri] * sz);
      const f = falloff[ri];
      col.push(_color.r * f, _color.g * f, _color.b * f);
    }
  }
  for (let i = 0; i < seg; i += 1) idx.push(0, 1 + ((i + 1) % seg), 1 + i);
  for (let ri = 1; ri < rings.length - 1; ri += 1) {
    const a0 = 1 + (ri - 1) * seg;
    const b0 = 1 + ri * seg;
    for (let i = 0; i < seg; i += 1) {
      const j = (i + 1) % seg;
      idx.push(a0 + i, a0 + j, b0 + i, a0 + j, b0 + j, b0 + i);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

/**
 * The open-air yard around the plant pad: floodlight masts with their pools of light, and far off in
 * the haze the rest of the site (a tank farm, a column train, a flare stack) as low-poly silhouettes
 * with red aviation beacons. Everything here merges into the hall's existing draw calls; the pools
 * are one more.
 */
function buildOpenAirSite(layout: HallLayout, p: HallPalette, site: SitePalette) {
  const solids: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const pools: THREE.BufferGeometry[] = [];
  let lamps = 0;
  const { pad } = layout;
  const m = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const e = new THREE.Euler();

  // Floodlight masts: a tapered pole, a head frame and three lamps aimed down at the pad.
  const MAST_H = 15;
  const masts: Array<[number, number]> = [
    [pad.cx - pad.halfW - 5.5, -6.6],
    [pad.cx + pad.halfW + 5.5, -6.6],
    // Front pair well out past the storage at both ends of the plant, clear of the phone's
    // long-axis views and of the hero's front-right overview.
    [pad.cx - pad.halfW - 19, 13],
    [pad.cx + pad.halfW + 19, 13],
  ];
  for (const [mx, mz] of masts) {
    // Face the pad centre: local +z points at it.
    const yaw = Math.atan2(pad.cx - mx, 0 - mz);
    m.compose(_p.set(mx, 0, mz), _q.setFromEuler(e.set(0, yaw, 0)), _s);
    solids.push(xform(paint(new THREE.CylinderGeometry(0.11, 0.2, MAST_H, 8).translate(0, MAST_H / 2 - 0.05, 0), p.steelDark), m));
    solids.push(xform(paint(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 8).translate(0, 0.1, 0), site.plinth), m));
    solids.push(xform(paint(new THREE.BoxGeometry(2.6, 0.12, 0.12).translate(0, MAST_H - 0.2, 0.1), p.steelDark), m));
    solids.push(xform(paint(new THREE.BoxGeometry(2.6, 0.08, 0.08).translate(0, MAST_H + 0.55, 0.1), p.steelDark), m));
    for (const lx of [-0.9, 0, 0.9]) {
      // Lamp housing tilted ~40° down towards the pad, lens on its face.
      local.compose(_p.set(lx, MAST_H + 0.18, 0.32), _q.setFromEuler(e.set(0.7, 0, 0)), _s);
      solids.push(xform(xform(paint(new THREE.BoxGeometry(0.62, 0.42, 0.22), p.steelDark), local), m));
      glow.push(xform(xform(paint(new THREE.PlaneGeometry(0.5, 0.3).translate(0, 0, 0.115), site.lens), local), m));
      lamps += 1;
    }
    // Pool of light thrown forward of the mast.
    const reach = mz > 0 ? 12 : 7.5;
    pools.push(lightPool(mx + Math.sin(yaw) * reach, mz + Math.cos(yaw) * reach, 8, 1.2, 0.8, site.pool, mz > 0 ? 0.75 : 1));
  }
  // A broad, faint wash over the pad itself, where the beams overlap.
  pools.push(lightPool(pad.cx, 0.6, 13, 1.1, 0.55, site.pool, 0.4));

  // ── Far silhouettes ──────────────────────────────────────────────────────────────────────────
  // Unlit and unfogged, in the glow mesh: a dark skyline against the sky, its foot fading into the
  // ground haze. Costs no extra draw call.
  const sil = (geo: THREE.BufferGeometry, top = 30) => glow.push(haze(geo, site.haze, site.silhouette, top));
  const beacon = (x: number, y: number, z: number) => {
    glow.push(paint(place(new THREE.SphereGeometry(0.24, 8, 6), x, y, z), site.beacon));
  };
  // Tank farm: wide, low tanks with cone roofs, back left.
  for (const [tx, tz, r, h] of [
    [-30, -38, 6, 9],
    [-17, -43, 7, 10],
    [-43, -47, 6.5, 9],
    [-28, -55, 7, 11],
  ] as const) {
    sil(place(new THREE.CylinderGeometry(r, r, h, 20, 1, true), tx, h / 2 - 0.05, tz), 14);
    sil(place(new THREE.ConeGeometry(r * 1.01, 1.2, 20, 1, true), tx, h + 0.55, tz), 14);
    // Lit stair landing on each shell.
    glow.push(paint(place(new THREE.SphereGeometry(0.16, 6, 4), tx + r * 0.7, h * 0.8, tz + r * 0.72), site.lens));
  }
  // Column train with platforms, back right.
  for (const [cx, cz, r, h] of [
    [21, -36, 1.5, 30],
    [26, -39, 1.1, 24],
    [17, -42, 1.9, 22],
  ] as const) {
    sil(place(new THREE.CylinderGeometry(r, r, h, 14, 1, true), cx, h / 2 - 0.05, cz));
    sil(place(new THREE.SphereGeometry(r, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), cx, h - 0.05, cz));
    for (let y = 6; y < h - 2; y += 6) {
      sil(place(new THREE.CylinderGeometry(r + 0.9, r + 0.9, 0.18, 14, 1), cx, y, cz));
      // A light on every other platform.
      if (y % 12 === 0) glow.push(paint(place(new THREE.SphereGeometry(0.12, 6, 4), cx + r + 0.7, y + 0.5, cz + 0.6), site.lens));
    }
    beacon(cx, h + r + 0.3, cz);
  }
  // Process structure between them: a deck with fin-fan coolers on top, left of centre.
  sil(new THREE.BoxGeometry(26, 8, 7).translate(-2, 3.95, -48), 12);
  for (let x = -14; x <= 10; x += 4) sil(new THREE.BoxGeometry(0.5, 1.6, 7.2).translate(x, 8.75, -48), 12);
  for (let x = -13; x <= 9; x += 5.5) glow.push(paint(place(new THREE.SphereGeometry(0.14, 6, 4), x, 4.2, -44.4), site.lens));
  // Flare stack far right with its flame.
  sil(place(new THREE.CylinderGeometry(0.55, 0.9, 40, 10, 1, true), 40, 19.95, -58), 40);
  glow.push(paint(place(new THREE.SphereGeometry(1.0, 10, 8), 40, 40.8, -58), site.flare));
  glow.push(paint(place(new THREE.SphereGeometry(0.6, 8, 6), 40, 42.1, -58), site.flare));
  beacon(40, 28, -57.2);

  return { solids, glow, pools, lamps };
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

/** Night yard: navy haze, warm sodium-white floods, red beacons, an orange flare. */
export const SITE_PALETTE_DARK: SitePalette = {
  haze: '#1A2236',
  silhouette: '#070B13',
  plinth: '#3A414C',
  lens: '#FFF1D6',
  beacon: '#FF2A1C',
  flare: '#FF9A3C',
  pool: '#FFD9A0',
};

/** Overcast day: the far site in pale haze, lamps unlit, no pools. */
export const SITE_PALETTE_LIGHT: SitePalette = {
  haze: '#BCC8D6',
  silhouette: '#8D9BAE',
  plinth: '#A3ACB7',
  lens: '#AEB8C5',
  beacon: '#C0483E',
  flare: '#E8A060',
  pool: '#000000',
};
