/**
 * Plant piping as it is built on site, as cheap static geometry.
 *
 * A line is given as orthogonal waypoints (every run horizontal or vertical, the way pipe is
 * routed in a real plant) and comes back as a few merged meshes, one per material:
 *
 * - long-radius 90° elbows (centreline radius 1.5 × nominal size) on true circular arcs, with the
 *   butt-weld seams where each elbow meets straight pipe
 * - weld-neck flanges with gasket and stud bolts at equipment nozzles, spool breaks and on each
 *   side of an inline valve; a blind flange where a header stops
 * - aluminium-jacketed insulation on hot lines, stopped short of every flange so the bolts can be
 *   pulled, closed with bevelled end caps and lapped every 0.9 m
 * - identification markers in the style of ASME A13.1: a band in the service colour with the line
 *   number and a flow arrow
 * - supports: T-shoes on rack beams and sleepers, steel posts with base plates from the floor
 *
 * Nothing here moves, so the stage's static batcher folds each material into one draw call for the
 * whole plant. Only inline valves (separate components) carry anything that animates.
 */

import * as THREE from 'three';
import { mergeStaticParts, type MergePart } from './geometryMerge';
import type { IndustrialMaterialSet } from './pbr';
import { getFlangeGeos } from './pipeBuilder';

export type V3 = readonly [number, number, number];

/** Service groups of ASME A13.1, which set the band colour and the legend colour. */
export type PipeService = 'flammable' | 'water' | 'air' | 'toxic';
export type PipeFinish = 'painted' | 'insulated' | 'stainless';

export interface PipeSupportSpec {
  /** A point on (or next to) the pipe centreline; snapped onto the nearest straight run. */
  at: V3;
  /** Height of whatever carries the support: beam top, sleeper top or the floor. */
  baseY: number;
  /** shoe: a T-shoe sitting on a beam. post: a steel post up from baseY. sleeper: a concrete sleeper from the floor plus a shoe. */
  kind?: 'shoe' | 'post' | 'sleeper';
}

export interface PipeInlineGap {
  /** Distance along the line (m) of the centre of the inline item. */
  at: number;
  /** Face-to-face length of the item; the pipe stops and is flanged at both faces. */
  length: number;
}

export interface PipeLineSpec {
  points: ReadonlyArray<V3>;
  /** Outside radius of the bare pipe (2" = 0.0302, 2½" = 0.0365, 3" = 0.0445). */
  radius: number;
  finish?: PipeFinish;
  /** Insulation thickness for finish 'insulated'. */
  insulation?: number;
  service?: PipeService;
  /** Line number legend, e.g. 'S-2  2½"-P-1002'. */
  label?: string;
  /** Distances along the line of identification markers; by default the middle of the longest runs. */
  markers?: number[];
  /** Side the legend faces (projected square to the pipe). */
  labelSide?: V3;
  flangeStart?: boolean;
  flangeEnd?: boolean;
  /** Close the end with a blind flange (header ends). */
  blindEnd?: boolean;
  /** Close the start with a blind flange. */
  blindStart?: boolean;
  /** Distances along the line of spool-break flange pairs. */
  breaks?: number[];
  gaps?: PipeInlineGap[];
  supports?: PipeSupportSpec[];
  /** Elbow centreline radius; defaults to 1.5 × nominal size (3 × outside radius). */
  bendRadius?: number;
}

const RADIAL = 12;
const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------------------------
// Path: straight runs joined by circular elbows
// ---------------------------------------------------------------------------------------------

/** A quarter (or any) circular arc from pEnter to pExit about a centre, uniform in arc length. */
class ElbowArc extends THREE.Curve<THREE.Vector3> {
  constructor(
    private readonly c: THREE.Vector3,
    private readonly u: THREE.Vector3,
    private readonly w: THREE.Vector3,
    private readonly sweep: number,
  ) {
    super();
  }

  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const th = t * this.sweep;
    return target.copy(this.c).addScaledVector(this.u, Math.cos(th)).addScaledVector(this.w, Math.sin(th));
  }

  tangent(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const th = t * this.sweep;
    return target
      .copy(this.u)
      .multiplyScalar(-Math.sin(th))
      .addScaledVector(this.w, Math.cos(th))
      .normalize();
  }
}

/** Part of a curve between two parameters, re-parameterised to 0..1. */
class SubCurve extends THREE.Curve<THREE.Vector3> {
  constructor(
    private readonly base: THREE.Curve<THREE.Vector3>,
    private readonly t0: number,
    private readonly t1: number,
  ) {
    super();
  }

  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    return this.base.getPoint(this.t0 + (this.t1 - this.t0) * t, target);
  }
}

export interface PathPiece {
  kind: 'straight' | 'elbow';
  s0: number;
  s1: number;
  a: THREE.Vector3;
  b: THREE.Vector3;
  /** Run direction (straight pieces). */
  dir: THREE.Vector3;
  arc?: ElbowArc;
}

export interface PipePath {
  pieces: PathPiece[];
  length: number;
  /** Corners that are not square; routing should avoid them. */
  skewCorners: number;
}

export function buildPipePath(points: ReadonlyArray<V3>, bendRadius: number): PipePath {
  const v = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const pieces: PathPiece[] = [];
  let s = 0;
  let skew = 0;
  const pushStraight = (a: THREE.Vector3, b: THREE.Vector3) => {
    const len = a.distanceTo(b);
    if (len < 1e-5) return;
    const dir = new THREE.Vector3().subVectors(b, a).normalize();
    pieces.push({ kind: 'straight', s0: s, s1: s + len, a: a.clone(), b: b.clone(), dir });
    s += len;
  };

  if (v.length < 2) return { pieces, length: 0, skewCorners: 0 };
  let cursor = v[0].clone();
  for (let i = 1; i < v.length - 1; i++) {
    const prev = v[i - 1];
    const curr = v[i];
    const next = v[i + 1];
    const vin = new THREE.Vector3().subVectors(curr, prev);
    const vout = new THREE.Vector3().subVectors(next, curr);
    const lin = vin.length();
    const lout = vout.length();
    if (lin < 1e-5 || lout < 1e-5) continue;
    vin.divideScalar(lin);
    vout.divideScalar(lout);
    const cos = vin.dot(vout);
    if (cos > 0.9995) continue; // straight through
    if (Math.abs(cos) > 0.02) skew += 1;
    const theta = Math.acos(THREE.MathUtils.clamp(cos, -1, 1));
    // Tangent length of a circular fillet of radius R turning through theta.
    const tanLen = (r: number) => r * Math.tan(theta / 2);
    let R = bendRadius;
    const maxTan = Math.min(lin, lout) * 0.48;
    if (tanLen(R) > maxTan) R = maxTan / Math.tan(theta / 2);
    const d = tanLen(R);
    const pEnter = curr.clone().addScaledVector(vin, -d);
    const pExit = curr.clone().addScaledVector(vout, d);
    pushStraight(cursor, pEnter);
    // Centre sits R along the inward normal (the part of vout square to vin).
    const n = vout.clone().addScaledVector(vin, -cos).normalize();
    const c = pEnter.clone().addScaledVector(n, R);
    const arc = new ElbowArc(c, n.clone().multiplyScalar(-R), vin.clone().multiplyScalar(R), theta);
    const len = R * theta;
    pieces.push({ kind: 'elbow', s0: s, s1: s + len, a: pEnter, b: pExit, dir: vin.clone(), arc });
    s += len;
    cursor = pExit;
  }
  pushStraight(cursor, v[v.length - 1]);
  return { pieces, length: s, skewCorners: skew };
}

function pieceAt(path: PipePath, s: number): PathPiece | undefined {
  for (const p of path.pieces) if (s >= p.s0 - 1e-6 && s <= p.s1 + 1e-6) return p;
  return path.pieces[path.pieces.length - 1];
}

/** Point and run direction at a distance along the line. */
export function pipePointAt(path: PipePath, s: number): { pos: THREE.Vector3; dir: THREE.Vector3 } {
  const p = pieceAt(path, s);
  if (!p) return { pos: new THREE.Vector3(), dir: new THREE.Vector3(1, 0, 0) };
  const t = p.s1 > p.s0 ? THREE.MathUtils.clamp((s - p.s0) / (p.s1 - p.s0), 0, 1) : 0;
  if (p.kind === 'elbow' && p.arc) return { pos: p.arc.getPoint(t), dir: p.arc.tangent(t) };
  return { pos: p.a.clone().lerp(p.b, t), dir: p.dir.clone() };
}

/** Distance along a routed line to the point on it nearest `target` (to place inline valves). */
export function lineDistanceAt(points: ReadonlyArray<V3>, radius: number, target: V3, bendRadius = radius * 3): number {
  const path = buildPipePath(points, bendRadius);
  const P = new THREE.Vector3(...target);
  let best = 0;
  let bestD = Infinity;
  for (const p of path.pieces) {
    if (p.kind !== 'straight') continue;
    const ab = new THREE.Vector3().subVectors(p.b, p.a);
    const t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(P, p.a).dot(ab) / ab.lengthSq(), 0, 1);
    const d = p.a.clone().addScaledVector(ab, t).distanceTo(P);
    if (d < bestD) {
      bestD = d;
      best = p.s0 + t * (p.s1 - p.s0);
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Materials shared by every line in a scene (shared materials batch into one draw call each)
// ---------------------------------------------------------------------------------------------

export interface PipingMaterials {
  paint: THREE.MeshStandardMaterial;
  band: Record<PipeService, THREE.MeshStandardMaterial>;
  legend: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  structure: THREE.MeshStandardMaterial;
  actuator: THREE.MeshStandardMaterial;
}

const _pipingMats: Partial<Record<'dark' | 'light', PipingMaterials>> = {};

/** Face-to-face length of a control valve for a pipe of this radius. */
export function controlValveLength(pipeRadius: number): number {
  return pipeRadius * 7.2;
}

/** Face-to-face length of a flanged gate (block) valve, matching HandwheelValve. */
export function gateValveLength(pipeRadius: number): number {
  return pipeRadius * 4.4;
}

export function getPipingMaterials(dark: boolean): PipingMaterials {
  const key = dark ? 'dark' : 'light';
  const hit = _pipingMats[key];
  if (hit) return hit;
  const std = (color: string, roughness: number, metalness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const set: PipingMaterials = {
    // Two-coat epoxy on carbon steel: light grey, satin.
    paint: std(dark ? '#8d96a1' : '#98a1ab', 0.5, 0.28),
    band: {
      flammable: std('#e2b311', 0.48, 0.12),
      water: std('#1d7f47', 0.5, 0.12),
      air: std('#2563a8', 0.5, 0.12),
      toxic: std('#d9631c', 0.5, 0.12),
    },
    legend: std('#ffffff', 0.5, 0.08, { map: getLegendAtlas().texture }),
    concrete: std(dark ? '#6f7274' : '#8b8e90', 0.92, 0.0),
    structure: std(dark ? '#3c4651' : '#46515d', 0.55, 0.42),
    actuator: std('#4f6273', 0.45, 0.3),
  };
  _pipingMats[key] = set;
  return set;
}

// ---------------------------------------------------------------------------------------------
// Legend atlas: one texture holds every line number, so all markers share one material
// ---------------------------------------------------------------------------------------------

const ATLAS_W = 1024;
const ATLAS_H = 1024;
const CELL_W = 512;
const CELL_H = 80;
const COLS = ATLAS_W / CELL_W;
const ROWS = Math.floor(ATLAS_H / CELL_H);
/** Legend aspect (length along the pipe ÷ arc height). */
export const LEGEND_ASPECT = CELL_W / CELL_H;

const LEGEND_COLORS: Record<PipeService, { bg: string; fg: string }> = {
  flammable: { bg: '#e2b311', fg: '#111111' },
  water: { bg: '#1d7f47', fg: '#ffffff' },
  air: { bg: '#2563a8', fg: '#ffffff' },
  toxic: { bg: '#d9631c', fg: '#111111' },
};

interface LegendAtlas {
  texture: THREE.Texture;
  cells: Map<string, number>;
  ctx: CanvasRenderingContext2D | null;
}

let _atlas: LegendAtlas | null = null;

function getLegendAtlas(): LegendAtlas {
  if (_atlas) return _atlas;
  let ctx: CanvasRenderingContext2D | null = null;
  let texture: THREE.Texture;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_W;
    canvas.height = ATLAS_H;
    ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, ATLAS_W, ATLAS_H);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    texture = tex;
  } else {
    texture = new THREE.Texture();
  }
  _atlas = { texture, cells: new Map(), ctx };
  return _atlas;
}

/** UV rectangle [u0, v0, u1, v1] of a legend, drawing it into the atlas the first time. */
function legendCell(text: string, service: PipeService, arrowRight: boolean): [number, number, number, number] {
  const atlas = getLegendAtlas();
  const key = `${service}|${arrowRight ? 'R' : 'L'}|${text}`;
  let idx = atlas.cells.get(key);
  if (idx === undefined) {
    idx = atlas.cells.size % (COLS * ROWS);
    atlas.cells.set(key, idx);
    const ctx = atlas.ctx;
    if (ctx) {
      const x = (idx % COLS) * CELL_W;
      const y = Math.floor(idx / COLS) * CELL_H;
      const { bg, fg } = LEGEND_COLORS[service];
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, CELL_W, CELL_H);
      ctx.fillStyle = fg;
      ctx.strokeStyle = fg;
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(CELL_H * 0.5)}px ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace`;
      const arrowW = CELL_H * 1.1;
      const pad = CELL_H * 0.3;
      const cy = y + CELL_H / 2;
      const ax0 = arrowRight ? x + CELL_W - pad - arrowW : x + pad;
      const tx0 = arrowRight ? x + pad : x + pad + arrowW + pad;
      const maxText = CELL_W - arrowW - pad * 3;
      ctx.save();
      const measured = ctx.measureText(text).width;
      const sx = measured > maxText ? maxText / measured : 1;
      ctx.translate(tx0, cy);
      ctx.scale(sx, 1);
      ctx.fillText(text, 0, 2);
      ctx.restore();
      // Flow arrow: shaft and head.
      const h = CELL_H * 0.2;
      ctx.beginPath();
      if (arrowRight) {
        ctx.moveTo(ax0, cy - h * 0.45);
        ctx.lineTo(ax0 + arrowW * 0.58, cy - h * 0.45);
        ctx.lineTo(ax0 + arrowW * 0.58, cy - h * 1.35);
        ctx.lineTo(ax0 + arrowW, cy);
        ctx.lineTo(ax0 + arrowW * 0.58, cy + h * 1.35);
        ctx.lineTo(ax0 + arrowW * 0.58, cy + h * 0.45);
        ctx.lineTo(ax0, cy + h * 0.45);
      } else {
        ctx.moveTo(ax0 + arrowW, cy - h * 0.45);
        ctx.lineTo(ax0 + arrowW * 0.42, cy - h * 0.45);
        ctx.lineTo(ax0 + arrowW * 0.42, cy - h * 1.35);
        ctx.lineTo(ax0, cy);
        ctx.lineTo(ax0 + arrowW * 0.42, cy + h * 1.35);
        ctx.lineTo(ax0 + arrowW * 0.42, cy + h * 0.45);
        ctx.lineTo(ax0 + arrowW, cy + h * 0.45);
      }
      ctx.closePath();
      ctx.fill();
      atlas.texture.needsUpdate = true;
    }
  }
  const col = idx % COLS;
  const row = Math.floor(idx / COLS);
  // CanvasTexture has flipY: canvas row 0 is v = 1.
  const inset = 1.5;
  const u0 = (col * CELL_W + inset) / ATLAS_W;
  const u1 = ((col + 1) * CELL_W - inset) / ATLAS_W;
  const v1 = 1 - (row * CELL_H + inset) / ATLAS_H;
  const v0 = 1 - ((row + 1) * CELL_H - inset) / ATLAS_H;
  return [u0, v0, u1, v1];
}

// ---------------------------------------------------------------------------------------------
// Building a line
// ---------------------------------------------------------------------------------------------

export type PipePartKey =
  | 'pipe'
  | 'clad'
  | 'cladLap'
  | 'weld'
  | 'flange'
  | 'gasket'
  | 'bolt'
  | 'band'
  | 'legend'
  | 'support'
  | 'concrete';

export interface PipeLineGeometry {
  path: PipePath;
  parts: Partial<Record<PipePartKey, THREE.BufferGeometry>>;
  /** Outside radius of the finished line (cladding when insulated). */
  outerRadius: number;
}

function basisQuat(x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** Quaternion turning local +Y onto dir. */
function alongY(dir: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());
}

function v3(p: THREE.Vector3): [number, number, number] {
  return [p.x, p.y, p.z];
}

/** Any horizontal unit vector square to dir, preferring `prefer`. */
function sideNormal(dir: THREE.Vector3, prefer: THREE.Vector3): THREE.Vector3 {
  const n = prefer.clone().addScaledVector(dir, -prefer.dot(dir));
  if (n.lengthSq() < 1e-6) {
    n.set(0, 0, 1).addScaledVector(dir, -dir.z);
    if (n.lengthSq() < 1e-6) n.set(1, 0, 0).addScaledVector(dir, -dir.x);
  }
  return n.normalize();
}

/** Tube over part of a piece. */
function tubeOver(piece: PathPiece, sa: number, sb: number, radius: number): THREE.BufferGeometry | null {
  const len = piece.s1 - piece.s0;
  if (sb - sa < 1e-4 || len < 1e-6) return null;
  const ta = (sa - piece.s0) / len;
  const tb = (sb - piece.s0) / len;
  if (piece.kind === 'straight') {
    const a = piece.a.clone().lerp(piece.b, ta);
    const b = piece.a.clone().lerp(piece.b, tb);
    const g = new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), RADIAL, 1, true);
    g.applyQuaternion(alongY(piece.dir));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    return g;
  }
  const arc = piece.arc!;
  const segs = Math.max(3, Math.ceil(8 * (tb - ta)));
  return new THREE.TubeGeometry(new SubCurve(arc, ta, tb), segs, radius, RADIAL, false);
}

/** Intervals of [0, L] left after cutting out the given windows. */
function subtractWindows(L: number, windows: Array<[number, number]>): Array<[number, number]> {
  const sorted = windows
    .map(([a, b]) => [Math.max(0, a), Math.min(L, b)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((p, q) => p[0] - q[0]);
  const out: Array<[number, number]> = [];
  let cur = 0;
  for (const [a, b] of sorted) {
    if (a > cur) out.push([cur, a]);
    cur = Math.max(cur, b);
  }
  if (cur < L) out.push([cur, L]);
  return out;
}

function forEachPieceSpan(
  path: PipePath,
  intervals: Array<[number, number]>,
  fn: (piece: PathPiece, sa: number, sb: number) => void,
) {
  for (const piece of path.pieces) {
    for (const [a, b] of intervals) {
      const sa = Math.max(a, piece.s0);
      const sb = Math.min(b, piece.s1);
      if (sb - sa > 1e-4) fn(piece, sa, sb);
    }
  }
}

export function buildPipeLine(spec: PipeLineSpec): PipeLineGeometry {
  const r = spec.radius;
  const finish = spec.finish ?? 'painted';
  const insulated = finish === 'insulated';
  const ins = insulated ? (spec.insulation ?? Math.max(0.025, r * 0.85)) : 0;
  const rOut = r + ins;
  const path = buildPipePath(spec.points, spec.bendRadius ?? r * 3);
  const L = path.length;

  const buckets: Record<PipePartKey, MergePart[]> = {
    pipe: [],
    clad: [],
    cladLap: [],
    weld: [],
    flange: [],
    gasket: [],
    bolt: [],
    band: [],
    legend: [],
    support: [],
    concrete: [],
  };
  const temps: THREE.BufferGeometry[] = [];
  const add = (key: PipePartKey, geometry: THREE.BufferGeometry, part: Omit<MergePart, 'geometry'> = {}) =>
    buckets[key].push({ geometry, ...part });
  const tmp = <G extends THREE.BufferGeometry>(g: G): G => {
    temps.push(g);
    return g;
  };

  const flange = getFlangeGeos(r, r > 0.04 ? 8 : 4);
  const flangeT = Math.max(0.018, r * 0.55);
  /** A weld-neck flange whose face (gasket side) points along `face`. */
  const addFlange = (pos: THREE.Vector3, face: THREE.Vector3) => {
    const q = alongY(face);
    add('flange', flange.flangeSteel, { position: v3(pos), quaternion: q });
    add('gasket', flange.gasket, { position: v3(pos), quaternion: q });
    add('bolt', flange.bolts, { position: v3(pos), quaternion: q });
  };

  // --- Windows where there is no pipe (inline items) and where insulation stops (flanges).
  const gapWindows: Array<[number, number]> = (spec.gaps ?? []).map((g) => [g.at - g.length / 2, g.at + g.length / 2]);
  const flangeFaces: Array<{ s: number; face: 1 | -1 }> = [];
  if (spec.flangeStart !== false || spec.blindStart) flangeFaces.push({ s: 0, face: -1 });
  if (spec.flangeEnd !== false || spec.blindEnd) flangeFaces.push({ s: L, face: 1 });
  for (const b of spec.breaks ?? []) {
    flangeFaces.push({ s: b - flangeT * 0.55, face: 1 }, { s: b + flangeT * 0.55, face: -1 });
  }
  for (const [a, b] of gapWindows) {
    flangeFaces.push({ s: a - flangeT * 0.55, face: 1 }, { s: b + flangeT * 0.55, face: -1 });
  }

  const pipeIntervals = subtractWindows(L, gapWindows);
  forEachPieceSpan(path, pipeIntervals, (piece, sa, sb) => {
    const g = tubeOver(piece, sa, sb, r);
    if (g) add('pipe', tmp(g));
  });

  // Flanges.
  for (const f of flangeFaces) {
    const { pos, dir } = pipePointAt(path, THREE.MathUtils.clamp(f.s, 0, L));
    addFlange(pos, dir.clone().multiplyScalar(f.face));
  }
  for (const [blind, s, sign] of [
    [spec.blindStart, 0, -1],
    [spec.blindEnd, L, 1],
  ] as const) {
    if (!blind) continue;
    const { pos, dir } = pipePointAt(path, s);
    const d = dir.clone().multiplyScalar(sign);
    const disc = tmp(new THREE.CylinderGeometry(r * 1.95, r * 1.95, flangeT, 18));
    add('flange', disc, { position: v3(pos.clone().addScaledVector(d, flangeT * 1.1)), quaternion: alongY(d) });
  }

  // Butt welds where elbows meet pipe (hidden under insulation).
  if (!insulated) {
    const weldRing = tmp(new THREE.TorusGeometry(r * 1.004, r * 0.075, 4, RADIAL));
    for (const piece of path.pieces) {
      if (piece.kind !== 'elbow') continue;
      for (const s of [piece.s0, piece.s1]) {
        if (gapWindows.some(([a, b]) => s > a - 0.01 && s < b + 0.01)) continue;
        const { pos, dir } = pipePointAt(path, s);
        // Torus lies in XY; turn its axis (local Z) onto the run.
        add('weld', weldRing, { position: v3(pos), quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir) });
      }
    }
  }

  // Insulation: stopped clear of every flange, bevelled end caps, lap joints.
  if (insulated) {
    const clear = flangeT * 1.2 + r * 1.6;
    const cladWindows: Array<[number, number]> = [...gapWindows];
    for (const f of flangeFaces) cladWindows.push([f.s - clear, f.s + clear]);
    const cladIntervals = subtractWindows(L, cladWindows).filter(([a, b]) => b - a > 0.04);
    forEachPieceSpan(path, cladIntervals, (piece, sa, sb) => {
      const g = tubeOver(piece, sa, sb, rOut);
      if (g) add('clad', tmp(g));
    });
    const capLen = ins * 0.9;
    for (const [a, b] of cladIntervals) {
      for (const [s, sign] of [
        [a, -1],
        [b, 1],
      ] as const) {
        const { pos, dir } = pipePointAt(path, s);
        // Cone from cladding radius down to the pipe, pointing away from the insulation.
        const cap = tmp(new THREE.CylinderGeometry(r * 1.02, rOut, capLen, RADIAL, 1, true));
        const d = dir.clone().multiplyScalar(sign);
        add('clad', cap, { position: v3(pos.clone().addScaledVector(d, capLen / 2)), quaternion: alongY(d) });
      }
      // Lap joints every 0.9 m along straight pipe.
      for (let s = a + 0.45; s < b - 0.2; s += 0.9) {
        const p = pieceAt(path, s);
        if (!p || p.kind !== 'straight') continue;
        const { pos, dir } = pipePointAt(path, s);
        const lap = tmp(new THREE.CylinderGeometry(rOut * 1.012, rOut * 1.012, 0.014, RADIAL, 1, true));
        add('cladLap', lap, { position: v3(pos), quaternion: alongY(dir) });
      }
    }
  }

  // Identification markers.
  if (spec.label && spec.service) {
    const arcRad = 1.7;
    const legendH = arcRad * rOut;
    const legendL = legendH * LEGEND_ASPECT;
    const markerLen = legendL + rOut * 0.8;
    const blocked: Array<[number, number]> = [...gapWindows];
    for (const f of flangeFaces) blocked.push([f.s - flangeT * 2 - rOut * 2, f.s + flangeT * 2 + rOut * 2]);
    const fits = (s: number) => {
      const p = pieceAt(path, s);
      if (!p || p.kind !== 'straight') return false;
      if (s - markerLen / 2 < p.s0 + rOut * 0.5 || s + markerLen / 2 > p.s1 - rOut * 0.5) return false;
      return !blocked.some(([a, b]) => s + markerLen / 2 > a && s - markerLen / 2 < b);
    };
    let at = spec.markers ?? [];
    if (!spec.markers) {
      const straights = path.pieces
        .filter((p) => p.kind === 'straight')
        .sort((p, q) => q.s1 - q.s0 - (p.s1 - p.s0));
      const picks: number[] = [];
      for (const p of straights) {
        if (picks.length >= (L > 4 ? 2 : 1)) break;
        const mid = (p.s0 + p.s1) / 2;
        if (fits(mid) && picks.every((m) => Math.abs(m - mid) > 1.2)) picks.push(mid);
      }
      at = picks;
    }
    const prefer = new THREE.Vector3(...(spec.labelSide ?? [0, 0, 1]));
    for (const s of at) {
      if (!fits(s)) continue;
      const { pos, dir } = pipePointAt(path, s);
      // Full band round the pipe.
      const band = tmp(new THREE.CylinderGeometry(rOut * 1.014, rOut * 1.014, markerLen, RADIAL, 1, true));
      add('band', band, { position: v3(pos), quaternion: alongY(dir) });

      // Legend on the side facing `prefer`, reading left to right or bottom to top.
      const vertical = Math.abs(dir.y) > 0.7;
      const n = sideNormal(dir, prefer);
      let read: THREE.Vector3;
      if (vertical) read = UP.clone();
      else {
        read = new THREE.Vector3().crossVectors(UP, n).normalize();
        if (read.lengthSq() < 1e-6) read = dir.clone();
      }
      const arrowRight = read.dot(dir) >= 0;
      const [u0, v0, u1, v1] = legendCell(spec.label, spec.service, arrowRight);
      const g = new THREE.CylinderGeometry(rOut * 1.024, rOut * 1.024, legendL, 12, 1, true, -arcRad / 2, arcRad);
      // Cylinder uv: x = around (0..1 left to right seen from +Z), y = along (0 bottom .. 1 top).
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        const around = uv.getX(i);
        const along = uv.getY(i);
        // Text runs along +Y (reading); its up is toward local -X (smaller "around").
        uv.setXY(i, u0 + (u1 - u0) * along, v0 + (v1 - v0) * (1 - around));
      }
      uv.needsUpdate = true;
      // Local Y -> read, local Z -> n, local X -> Y × Z.
      const x = new THREE.Vector3().crossVectors(read, n).normalize();
      add('legend', tmp(g), { position: v3(pos), quaternion: basisQuat(x, read, n) });
    }
  }

  // Supports.
  for (const sup of spec.supports ?? []) {
    const P = new THREE.Vector3(...sup.at);
    // Snap to the nearest straight run.
    let best: { pos: THREE.Vector3; dir: THREE.Vector3; d: number } | null = null;
    for (const p of path.pieces) {
      if (p.kind !== 'straight') continue;
      const ab = new THREE.Vector3().subVectors(p.b, p.a);
      const t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(P, p.a).dot(ab) / ab.lengthSq(), 0, 1);
      const q = p.a.clone().addScaledVector(ab, t);
      const d = q.distanceTo(P);
      if (!best || d < best.d) best = { pos: q, dir: p.dir.clone(), d };
    }
    if (!best) continue;
    const { pos, dir } = best;
    const horiz = new THREE.Vector3(dir.x, 0, dir.z);
    if (horiz.lengthSq() < 1e-6) continue; // vertical runs are guided by their branch, not supported here
    horiz.normalize();
    const side = new THREE.Vector3().crossVectors(UP, horiz).normalize();
    const q = basisQuat(horiz, UP, new THREE.Vector3().crossVectors(horiz, UP).normalize());
    const kind = sup.kind ?? 'shoe';
    const bottom = pos.y - rOut;
    if (kind === 'post') {
      const postTop = bottom - 0.012;
      const h = postTop - sup.baseY;
      if (h > 0.02) {
        // Wide-flange post: two flanges and a web.
        const fw = Math.min(0.09, Math.max(0.06, r * 2.2));
        for (const off of [-fw / 2 + 0.006, fw / 2 - 0.006]) {
          const g = tmp(new THREE.BoxGeometry(fw, h, 0.012));
          add('support', g, { position: v3(new THREE.Vector3(pos.x, sup.baseY + h / 2, pos.z).addScaledVector(side, off)), quaternion: q });
        }
        add('support', tmp(new THREE.BoxGeometry(0.01, h, fw - 0.012)), {
          position: [pos.x, sup.baseY + h / 2, pos.z],
          quaternion: q,
        });
        // Base plate and anchor bolts.
        add('support', tmp(new THREE.BoxGeometry(fw + 0.07, 0.014, fw + 0.07)), {
          position: [pos.x, sup.baseY + 0.007, pos.z],
          quaternion: q,
        });
        const anchor = tmp(new THREE.CylinderGeometry(0.006, 0.006, 0.03, 6));
        for (const ax of [-1, 1])
          for (const az of [-1, 1]) {
            const o = new THREE.Vector3().addScaledVector(horiz, ax * (fw / 2 + 0.022)).addScaledVector(side, az * (fw / 2 + 0.022));
            add('bolt', anchor, { position: [pos.x + o.x, sup.baseY + 0.02, pos.z + o.z] });
          }
        // Top cap plate.
        add('support', tmp(new THREE.BoxGeometry(fw + 0.03, 0.012, fw + 0.03)), {
          position: [pos.x, postTop + 0.006, pos.z],
          quaternion: q,
        });
      }
    } else {
      let shoeBase = sup.baseY;
      if (kind === 'sleeper') {
        const h = sup.baseY;
        add('concrete', tmp(new THREE.BoxGeometry(0.2, h, Math.max(0.36, rOut * 6))), {
          position: [pos.x, h / 2, pos.z],
          quaternion: q,
        });
        shoeBase = h;
      }
      const webH = bottom - shoeBase - 0.012;
      if (webH > 0.004) {
        add('support', tmp(new THREE.BoxGeometry(0.2, webH, 0.012)), {
          position: [pos.x, shoeBase + 0.012 + webH / 2, pos.z],
          quaternion: q,
        });
      }
      add('support', tmp(new THREE.BoxGeometry(0.22, 0.012, Math.max(0.08, rOut * 1.6))), {
        position: [pos.x, shoeBase + 0.006, pos.z],
        quaternion: q,
      });
    }
    // Clamp strap over the top of bare pipe.
    if (!insulated) {
      const strap = tmp(new THREE.TorusGeometry(r * 1.06, r * 0.1, 4, 12, Math.PI));
      // Torus arc lies in XY from +X round through +Y; turn its axis (Z) onto the run.
      add('support', strap, { position: v3(pos), quaternion: basisQuat(side, UP, horiz) });
    }
  }

  const parts: Partial<Record<PipePartKey, THREE.BufferGeometry>> = {};
  for (const key of Object.keys(buckets) as PipePartKey[]) {
    const list = buckets[key];
    if (list.length) parts[key] = mergeStaticParts(list, key === 'legend', false);
  }
  for (const g of temps) g.dispose();
  return { path, parts, outerRadius: rOut };
}

// ---------------------------------------------------------------------------------------------
// Pipe rack
// ---------------------------------------------------------------------------------------------

export interface PipeRackSpec {
  /** Frame positions along X. */
  xs: number[];
  /** Column lines (Z) of each frame. */
  zA: number;
  zB: number;
  /** Top of steel of the transverse beams. */
  topY: number;
}

export interface PipeRackGeometry {
  structure: THREE.BufferGeometry;
  concrete: THREE.BufferGeometry;
  bolts: THREE.BufferGeometry;
}

/** Wide-flange member along +Y of the given length, flanges square to `flangeNormal` (X or Z). */
function wideFlange(len: number, depth: number, width: number, t: number, flangeNormal: 'x' | 'z'): THREE.BufferGeometry {
  const parts: MergePart[] = [];
  if (flangeNormal === 'z') {
    parts.push({ geometry: new THREE.BoxGeometry(width, len, t), position: [0, 0, depth / 2 - t / 2] });
    parts.push({ geometry: new THREE.BoxGeometry(width, len, t), position: [0, 0, -depth / 2 + t / 2] });
    parts.push({ geometry: new THREE.BoxGeometry(t * 0.8, len, depth - 2 * t) });
  } else {
    parts.push({ geometry: new THREE.BoxGeometry(t, len, width), position: [depth / 2 - t / 2, 0, 0] });
    parts.push({ geometry: new THREE.BoxGeometry(t, len, width), position: [-depth / 2 + t / 2, 0, 0] });
    parts.push({ geometry: new THREE.BoxGeometry(depth - 2 * t, len, t * 0.8) });
  }
  return mergeStaticParts(parts);
}

export function buildPipeRack(spec: PipeRackSpec): PipeRackGeometry {
  const steel: MergePart[] = [];
  const concrete: MergePart[] = [];
  const bolts: MergePart[] = [];
  const temps: THREE.BufferGeometry[] = [];
  const tmp = <G extends THREE.BufferGeometry>(g: G): G => {
    temps.push(g);
    return g;
  };
  const colD = 0.1;
  const pedH = 0.12;
  const beamD = 0.12;
  const colTop = spec.topY - beamD;
  const colLen = colTop - pedH;
  const zMid = (spec.zA + spec.zB) / 2;
  const span = Math.abs(spec.zB - spec.zA);
  const xMin = Math.min(...spec.xs);
  const xMax = Math.max(...spec.xs);

  const column = tmp(wideFlange(colLen, colD, colD, 0.01, 'x'));
  const beamZ = tmp(wideFlange(span + colD, beamD, 0.1, 0.012, 'z'));
  const ped = tmp(new THREE.BoxGeometry(0.26, pedH, 0.26));
  const plate = tmp(new THREE.BoxGeometry(0.18, 0.016, 0.18));
  const anchor = tmp(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 6));
  const brace = tmp(new THREE.BoxGeometry(0.045, 0.42, 0.045));

  for (const x of spec.xs) {
    for (const z of [spec.zA, spec.zB]) {
      concrete.push({ geometry: ped, position: [x, pedH / 2, z] });
      steel.push({ geometry: plate, position: [x, pedH + 0.008, z] });
      for (const ax of [-0.065, 0.065]) for (const az of [-0.065, 0.065]) bolts.push({ geometry: anchor, position: [x + ax, pedH + 0.02, z + az] });
      steel.push({ geometry: column, position: [x, pedH + colLen / 2, z] });
      // Knee brace from column into the beam.
      const inward = Math.sign(zMid - z);
      steel.push({
        geometry: brace,
        position: [x, colTop - 0.15, z + inward * 0.15],
        rotation: [inward * Math.PI * 0.25, 0, 0],
      });
    }
    // Transverse beam (runs along Z): build along Y then lay it down.
    steel.push({ geometry: beamZ, position: [x, spec.topY - beamD / 2, zMid], rotation: [Math.PI / 2, 0, 0] });
  }
  // Longitudinal struts tying the frames, just under the beams on both column lines.
  const strutLen = xMax - xMin;
  if (strutLen > 0.1) {
    const strut = tmp(wideFlange(strutLen, 0.08, 0.07, 0.008, 'x'));
    for (const z of [spec.zA, spec.zB]) {
      steel.push({ geometry: strut, position: [(xMin + xMax) / 2, colTop - 0.06, z], rotation: [0, 0, Math.PI / 2] });
    }
  }
  const out = {
    structure: mergeStaticParts(steel, false, false),
    concrete: mergeStaticParts(concrete, false, false),
    bolts: mergeStaticParts(bolts, false, false),
  };
  for (const g of temps) g.dispose();
  return out;
}

/** Bolted-flange material keys map onto the equipment material set. */
export function pipePartMaterial(
  key: PipePartKey,
  finish: PipeFinish,
  service: PipeService | undefined,
  mats: IndustrialMaterialSet,
  kit: PipingMaterials,
): THREE.Material {
  switch (key) {
    case 'pipe':
      return finish === 'stainless' ? mats.stainlessShell : kit.paint;
    case 'clad':
      return mats.insulatedJacket;
    case 'cladLap':
      // Same sheet as the jacket: the raised lap reads by its shading, and costs no extra draw call.
      return mats.insulatedJacket;
    case 'weld':
      return finish === 'stainless' ? mats.stainlessShell : kit.paint;
    case 'flange':
      return finish === 'stainless' ? mats.stainlessMachinedRim : kit.paint;
    case 'gasket':
      return mats.gasketDark;
    case 'bolt':
      return mats.boltSteel;
    case 'band':
      return kit.band[service ?? 'flammable'];
    case 'legend':
      return kit.legend;
    case 'support':
      return kit.structure;
    case 'concrete':
      return kit.concrete;
  }
}
