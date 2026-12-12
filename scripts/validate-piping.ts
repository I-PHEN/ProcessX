/**
 * Piping checks: the plant's lines are routed the way site piping is, and the kit builds them
 * without holes or kinks.
 *
 *   bun scripts/validate-piping.ts
 */

import * as THREE from 'three';
import {
  CWR_HEADER,
  CWS_HEADER,
  E100_CWS,
  R100_PLANT_ROUTES,
  RACK,
  S1_SPEC,
  S2_SPEC,
  S3_BASE,
  S3_BLOCK_A,
  S3_BLOCK_B,
  S3_CV,
  e100CwrSpec,
} from '../src/lib/plant/piping';
import { buildPipeLine, buildPipePath, lineDistanceAt, pipePointAt, type PipeLineSpec, type V3 } from '../src/lib/three/pipingKit';

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) passed += 1;
  else {
    failed += 1;
    console.error(`✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const R100_X = -5.4;
const toPlant = (p: V3): V3 => [p[0] + R100_X, p[1], p[2]];

const lines: Array<[string, PipeLineSpec]> = [
  ['S-1', S1_SPEC],
  ['S-2', S2_SPEC],
  ['S-3', S3_BASE],
  ['CWS header', CWS_HEADER],
  ['CWR header', CWR_HEADER],
  ['E-100 CWS', E100_CWS],
  ['E-100 CWR (2-pass)', e100CwrSpec(2)],
  ['E-100 CWR (1-pass)', e100CwrSpec(1)],
  ['R-100 CWS', { radius: 0.0365, points: R100_PLANT_ROUTES.cwSupply.map(toPlant) }],
  ['R-100 CWR', { radius: 0.0365, points: R100_PLANT_ROUTES.cwReturn.map(toPlant) }],
];

// 1. Every run is horizontal or vertical (site piping is routed on the plant grid).
for (const [name, spec] of lines) {
  const bad = spec.points.slice(1).filter((p, i) => {
    const q = spec.points[i];
    const moved = [p[0] - q[0], p[1] - q[1], p[2] - q[2]].filter((d) => Math.abs(d) > 1e-6).length;
    return moved !== 1;
  });
  check(`${name}: every run is square to the plant grid`, bad.length === 0, `${bad.length} skew run(s)`);
}

// 2. The swept path is continuous, elbows are tangent, and its length matches the polyline less the
// corners each long-radius elbow cuts.
for (const [name, spec] of lines) {
  const R = spec.radius * 3;
  const path = buildPipePath(spec.points, R);
  let gaps = 0;
  let kinks = 0;
  for (let i = 1; i < path.pieces.length; i++) {
    const a = path.pieces[i - 1];
    const b = path.pieces[i];
    if (a.b.distanceTo(b.a) > 1e-6) gaps += 1;
    const ta = pipePointAt(path, a.s1 - 1e-5).dir;
    const tb = pipePointAt(path, b.s0 + 1e-5).dir;
    if (ta.dot(tb) < 0.999) kinks += 1;
  }
  check(`${name}: no gaps between pipe and elbows`, gaps === 0, `${gaps} gap(s)`);
  check(`${name}: elbows are tangent to the pipe`, kinks === 0, `${kinks} kink(s)`);
  check(`${name}: no skew elbows`, path.skewCorners === 0);
  let poly = 0;
  for (let i = 1; i < spec.points.length; i++) poly += new THREE.Vector3(...spec.points[i]).distanceTo(new THREE.Vector3(...spec.points[i - 1]));
  check(`${name}: swept length is the polyline less the elbow cut-offs`, path.length < poly + 1e-6 && path.length > poly - (2 - Math.PI / 2) * (spec.points.length - 2) * R - 1e-6);
}

// 3. The kit builds every line without NaN vertices.
for (const [name, spec] of lines) {
  const built = buildPipeLine(spec);
  let nan = 0;
  let verts = 0;
  for (const g of Object.values(built.parts)) {
    const pos = g!.getAttribute('position');
    verts += pos.count;
    for (let i = 0; i < pos.array.length; i++) if (!Number.isFinite(pos.array[i])) nan += 1;
  }
  check(`${name}: builds clean geometry`, nan === 0 && verts > 0, `${nan} NaN of ${verts}`);
  check(`${name}: has its pipe`, Boolean(built.parts.pipe));
  if (spec.finish === 'insulated') check(`${name}: insulated line has its jacket`, Boolean(built.parts.clad));
  if (spec.supports?.length) check(`${name}: supports are built`, Boolean(built.parts.support));
}

// 4. Lines that run on the rack sit on its beams, not through them.
for (const [name, spec, rOut] of [
  ['CWS header', CWS_HEADER, CWS_HEADER.radius],
  ['CWR header', CWR_HEADER, CWR_HEADER.radius],
  ['S-2', S2_SPEC, S2_SPEC.radius + (S2_SPEC.insulation ?? 0)],
] as const) {
  const onRack = spec.points.filter((p) => p[2] <= RACK.zA && p[2] >= RACK.zB && p[1] > RACK.topY - 0.2);
  const clear = onRack.every((p) => p[1] - rOut >= RACK.topY - 1e-6);
  check(`${name}: rides on top of the rack beams`, onRack.length > 0 && clear);
}

// 5. Lines do not run through each other: sample the centrelines and keep them apart by more than
// the sum of their outside radii, except where a branch ties into a header.
const sampled = lines.map(([name, spec]) => {
  const path = buildPipePath(spec.points, spec.radius * 3);
  const rOut = spec.radius + (spec.finish === 'insulated' ? (spec.insulation ?? 0) : 0);
  const pts: THREE.Vector3[] = [];
  for (let s = 0; s <= path.length; s += 0.03) pts.push(pipePointAt(path, s).pos);
  return { name, rOut, pts, ends: [new THREE.Vector3(...spec.points[0]), new THREE.Vector3(...spec.points[spec.points.length - 1])] };
});
for (let i = 0; i < sampled.length; i++) {
  for (let j = i + 1; j < sampled.length; j++) {
    const A = sampled[i];
    const B = sampled[j];
    if (A.name.startsWith('E-100 CWR') && B.name.startsWith('E-100 CWR')) continue;
    let clashes = 0;
    for (const p of A.pts) {
      // A branch tees into a header at its own end: ignore points near either line's ends.
      if (A.ends.some((e) => e.distanceTo(p) < 0.25) || B.ends.some((e) => e.distanceTo(p) < 0.25)) continue;
      for (const q of B.pts) if (p.distanceTo(q) < A.rOut + B.rOut + 0.01) clashes += 1;
    }
    check(`${A.name} and ${B.name} keep apart`, clashes === 0, `${clashes} close sample pair(s)`);
  }
}

// 6. Inline valves on S-3 sit on its straight run, in flow order, without overlapping.
const s3Path = buildPipePath(S3_BASE.points, S3_BASE.radius * 3);
const s3Straight = (s: number) => s3Path.pieces.some((p) => p.kind === 'straight' && s > p.s0 + 0.1 && s < p.s1 - 0.1);
check('S-3: block, control, block valves are in flow order', S3_BLOCK_A < S3_CV && S3_CV < S3_BLOCK_B);
check('S-3: every valve sits on straight pipe', [S3_BLOCK_A, S3_CV, S3_BLOCK_B].every(s3Straight));
check('S-3: valves do not overlap', S3_CV - S3_BLOCK_A > 0.2 && S3_BLOCK_B - S3_CV > 0.2);

// 7. lineDistanceAt finds a point on the line again.
{
  const s = lineDistanceAt(S3_BASE.points, S3_BASE.radius, [1.3, 0.22, 0.56]);
  const p = pipePointAt(s3Path, s).pos;
  check('lineDistanceAt round-trips a point on the line', p.distanceTo(new THREE.Vector3(1.3, 0.22, 0.56)) < 1e-6);
}

if (failed) {
  console.error(`${failed} piping check(s) failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} piping checks passed`);
