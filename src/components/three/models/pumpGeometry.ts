/**
 * Procedural geometry for the P-100 pump skid: volute casing, closed impeller, finned motor
 * frame, and piping runs with bent corners. Every builder returns geometry in skid coordinates
 * (metres) so the model only places and colours it.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CASING_R_BASE, CASING_R_MAX } from '@/lib/pump/layout';

const DEG = Math.PI / 180;
/** Where the volute spiral starts (the cutwater), measured in the casing plane from local +x. */
const TONGUE_DEG = 72;

function voluteRadius(thetaDeg: number): number {
  const phi = (((thetaDeg - TONGUE_DEG) % 360) + 360) % 360;
  return CASING_R_BASE + (CASING_R_MAX - CASING_R_BASE) * (phi / 360);
}

/**
 * Volute casing slice in the plane perpendicular to the shaft, extruded along +X.
 * `startDeg..endDeg` is the kept arc (the cutaway leaves the camera-facing side open);
 * `holeR` is the inner chamber (or the eye, for the front wall).
 */
export function createVoluteGeometry(
  depth: number,
  holeR: number,
  startDeg = 0,
  endDeg = 360,
  bevel = 0.008,
): THREE.BufferGeometry {
  const full = endDeg - startDeg >= 359.9;
  const shape = new THREE.Shape();
  const steps = 96;
  if (full) {
    for (let i = 0; i <= steps; i++) {
      const th = TONGUE_DEG + (360 * i) / steps - 0.01;
      const r = voluteRadius(th);
      const x = r * Math.cos(th * DEG);
      const y = r * Math.sin(th * DEG);
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, 0, holeR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  } else {
    const n = Math.max(8, Math.round((steps * (endDeg - startDeg)) / 360));
    for (let i = 0; i <= n; i++) {
      const th = startDeg + ((endDeg - startDeg) * i) / n;
      const r = voluteRadius(th);
      const x = r * Math.cos(th * DEG);
      const y = r * Math.sin(th * DEG);
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    for (let i = n; i >= 0; i--) {
      const th = startDeg + ((endDeg - startDeg) * i) / n;
      shape.lineTo(holeR * Math.cos(th * DEG), holeR * Math.sin(th * DEG));
    }
    shape.closePath();
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 40,
  });
  // Shape plane → the YZ plane, extrusion → +X. Local x maps to world -z.
  geo.rotateY(Math.PI / 2);
  return geo;
}

/** Annulus (or disc when rIn = 0) of thickness t centred on the X axis. */
export function createAxialRing(rOut: number, rIn: number, t: number, seg = 48): THREE.BufferGeometry {
  const pts =
    rIn > 0
      ? [
          new THREE.Vector2(rIn, -t / 2),
          new THREE.Vector2(rOut, -t / 2),
          new THREE.Vector2(rOut, t / 2),
          new THREE.Vector2(rIn, t / 2),
          new THREE.Vector2(rIn, -t / 2),
        ]
      : [
          new THREE.Vector2(0.0001, -t / 2),
          new THREE.Vector2(rOut, -t / 2),
          new THREE.Vector2(rOut, t / 2),
          new THREE.Vector2(0.0001, t / 2),
        ];
  const g = new THREE.LatheGeometry(pts, seg);
  g.rotateZ(-Math.PI / 2);
  return g;
}

/** Cylinder along X from x0 to x1. */
export function createXCylinder(r0: number, r1: number, x0: number, x1: number, seg = 32, open = false) {
  const g = new THREE.CylinderGeometry(r1, r0, Math.abs(x1 - x0), seg, 1, open);
  g.rotateZ(-Math.PI / 2);
  g.translate((x0 + x1) / 2, 0, 0);
  return g;
}

/**
 * Closed radial impeller centred at the origin, axis along X, suction eye facing -X.
 * Six backswept vanes between a full back shroud and a front shroud with the eye.
 */
export function createImpellerGeometry(radius: number, eyeR: number, bladeHeight: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shroudT = 0.0045;
  const back = createAxialRing(radius, 0, shroudT, 56);
  back.translate(bladeHeight / 2 + shroudT / 2, 0, 0);
  parts.push(back);
  const front = createAxialRing(radius * 0.985, eyeR, shroudT, 56);
  front.translate(-bladeHeight / 2 - shroudT / 2, 0, 0);
  parts.push(front);
  // Eye lip (the impeller wear-ring land).
  const lip = createXCylinder(eyeR + 0.004, eyeR + 0.004, -bladeHeight / 2 - 0.02, -bladeHeight / 2, 40, true);
  parts.push(lip);
  const hub = createXCylinder(0.026, 0.03, -bladeHeight / 2, bladeHeight / 2 + 0.02, 24);
  parts.push(hub);
  const nut = createXCylinder(0.017, 0.017, -bladeHeight / 2 - 0.018, -bladeHeight / 2, 6);
  parts.push(nut);

  // One backswept vane: a log spiral from the eye to the tip, about 4 mm thick.
  const r1 = eyeR * 0.95;
  const wrap = 105 * DEG;
  const k = wrap / Math.log(radius / r1);
  const vane = new THREE.Shape();
  const n = 18;
  const thick = 0.0042;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const r = r1 + ((radius * 0.995 - r1) * i) / n;
    const th = -k * Math.log(r / r1);
    pts.push([r * Math.cos(th), r * Math.sin(th)]);
  }
  pts.forEach(([x, y], i) => (i === 0 ? vane.moveTo(x, y) : vane.lineTo(x, y)));
  for (let i = n; i >= 0; i--) {
    const r = r1 + ((radius * 0.995 - r1) * i) / n;
    const th = -k * Math.log(r / r1) + thick / r;
    vane.lineTo(r * Math.cos(th), r * Math.sin(th));
  }
  vane.closePath();
  const vaneGeo = new THREE.ExtrudeGeometry(vane, { depth: bladeHeight, bevelEnabled: false, curveSegments: 4 });
  vaneGeo.translate(0, 0, -bladeHeight / 2);
  vaneGeo.rotateY(Math.PI / 2);
  for (let b = 0; b < 6; b++) {
    const g = vaneGeo.clone();
    g.rotateX((b * Math.PI * 2) / 6);
    parts.push(g);
  }
  vaneGeo.dispose();
  return mergeAll(parts);
}

/** Cooling fins round a TEFC motor frame (merged), skipping the feet at the bottom. */
export function createMotorFinsGeometry(r: number, x0: number, x1: number, count = 22): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const finH = 0.016;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    // A fin starts on top (+Y) and is turned by a about X: leave the feet and terminal box clear.
    if (Math.cos(a) < -0.8 || Math.cos(a) > 0.97) continue;
    const g = new THREE.BoxGeometry(x1 - x0, finH, 0.0035);
    g.translate((x0 + x1) / 2, r + finH / 2 - 0.002, 0);
    g.rotateX(a);
    parts.push(g);
  }
  return mergeAll(parts);
}

/**
 * A pipe along a polyline with rounded corners (bend radius `bend`), as one tube geometry.
 * Returns the centreline curve too, for flow particles.
 */
export function createPipeRun(
  points: Array<[number, number, number]>,
  radius: number,
  bend = radius * 3,
  radial = 14,
): { geometry: THREE.BufferGeometry; curve: THREE.CurvePath<THREE.Vector3> } {
  const v = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const path = new THREE.CurvePath<THREE.Vector3>();
  let cursor = v[0].clone();
  for (let i = 1; i < v.length; i++) {
    const p = v[i];
    if (i < v.length - 1) {
      const inDir = p.clone().sub(v[i - 1]).normalize();
      const outDir = v[i + 1].clone().sub(p).normalize();
      const lenIn = p.distanceTo(v[i - 1]);
      const lenOut = v[i + 1].distanceTo(p);
      const b = Math.min(bend, lenIn * 0.45, lenOut * 0.45);
      const a = p.clone().addScaledVector(inDir, -b);
      const c = p.clone().addScaledVector(outDir, b);
      if (a.distanceTo(cursor) > 1e-5) path.add(new THREE.LineCurve3(cursor.clone(), a));
      path.add(new THREE.QuadraticBezierCurve3(a, p.clone(), c));
      cursor = c;
    } else {
      path.add(new THREE.LineCurve3(cursor.clone(), p.clone()));
    }
  }
  const len = path.getLength();
  const geometry = new THREE.TubeGeometry(path, Math.max(8, Math.round(len / 0.04)), radius, radial, false);
  return { geometry, curve: path };
}

export function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Extrude/Lathe/Cylinder outputs differ in index and attribute sets; normalise before merging.
  const norm = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    for (const name of Object.keys(n.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') n.deleteAttribute(name);
    }
    if (!n.attributes.uv) {
      n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((n.attributes.position.count) * 2), 2));
    }
    n.clearGroups();
    return n;
  });
  const merged = mergeGeometries(norm, false) ?? new THREE.BufferGeometry();
  norm.forEach((g) => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}

/** Small canvas text plate (nameplates, the VFD display), cached by its text. */
const _labelCache = new Map<string, THREE.CanvasTexture>();
export function createLabelTexture(
  lines: string[],
  opts: { bg?: string; fg?: string; accent?: string; w?: number; h?: number } = {},
): THREE.CanvasTexture {
  const key = `${lines.join('|')}|${opts.bg}|${opts.fg}|${opts.accent}|${opts.w}|${opts.h}`;
  const cached = _labelCache.get(key);
  if (cached) return cached;
  const w = opts.w ?? 256;
  const h = opts.h ?? 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = opts.bg ?? '#0b1220';
  ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = 'middle';
  const lineH = h / (lines.length + 0.6);
  lines.forEach((line, i) => {
    ctx.fillStyle = i === 0 ? (opts.accent ?? '#38bdf8') : (opts.fg ?? '#e2e8f0');
    ctx.font = `${i === 0 ? 700 : 600} ${Math.round(lineH * (i === 0 ? 0.62 : 0.56))}px ui-monospace, Menlo, monospace`;
    ctx.fillText(line, w * 0.07, lineH * (i + 0.8));
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (_labelCache.size > 64) {
    const first = _labelCache.keys().next().value;
    if (first !== undefined) {
      _labelCache.get(first)?.dispose();
      _labelCache.delete(first);
    }
  }
  _labelCache.set(key, tex);
  return tex;
}
