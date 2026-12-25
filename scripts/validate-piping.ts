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
  S3_RISER_SPEC,
  S6_PLANT_SPEC,
  S7_SPEC,
  e100CwrSpec,
} from '../src/lib/plant/piping';
import {
  BTL_Y as V102_BTL_Y,
  HEAD_BOTTOM_Y as V102_HEAD_BOTTOM_Y,
  HEAD_TOP_Y as V102_HEAD_TOP_Y,
  INLET_FLANGE_X as V102_INLET_FLANGE_X,
  INLET_Y as V102_INLET_Y,
  LIQUID_FLANGE_Y as V102_LIQUID_FLANGE_Y,
  SHELL_RO as V102_SHELL_RO,
  TTL_Y as V102_TTL_Y,
  V102_PLANT_ORIGIN,
  VAPOUR_FLANGE_Y as V102_VAPOUR_FLANGE_Y,
} from '../src/lib/flash/layout';
import {
  FILL_R,
  LV100_AT,
  LV100_BLOCK_A,
  LV100_BLOCK_B,
  LV102_AT,
  LV102_BLOCK_A,
  LV102_BLOCK_B,
  NOZZLE_PROJECTION,
  P100_SUCTION_STUB,
  P104_BLOCK_AT,
  PUMP_SUCTION_R,
  S5_R,
  SENDOUT_SPEC,
  T100_FILL_SPEC,
  T102_GATE_AT,
  T102_SUCTION_SPEC,
  E104_CWR_GATE_AT,
  E104_CWR_SPEC,
  E104_CW_R,
  S5_BYPASS_SPEC,
  TV104_AT,
  E104_AXIS_Y,
  E104_CHANNEL_X,
  E104_CW_IN,
  E104_CW_OUT,
  E104_HOT_IN,
  E104_HOT_OUT,
  E104_SHELL_R,
  E104_SHELL_X,
  E104_Z,
  TANK_BASE_Y,
  TANK_LINES,
  TANK_PLACEMENTS,
  TANK_RADIUS,
} from '../src/lib/plant/tankLayout';
import { columnFlows, columnInside } from '../src/lib/distillation/lines';
import { EQUIPMENT_REGISTRY } from '../src/lib/arena/equipmentRegistry';
import { plantFlowRoutes } from '../src/lib/plant/flowRoutes';
import { shownSpeed } from '../src/lib/three/flowLines';
import { plantFlows } from '../src/lib/plant/flows';
import { PLANT_MACHINES, plantMachineCard } from '../src/lib/plant/machineCards';
import { getPlantPresets } from '../src/lib/plant/presets';
import { BASELINE_PLANT_INPUT } from '../src/lib/plant/schema';
import { solvePlant } from '../src/lib/plant/solver';
import { TANK_SPECS } from '../src/lib/plant/tanks';
import {
  buildPipeLine,
  buildPipePath,
  controlValveLength,
  gateValveLength,
  lineDistanceAt,
  pipePointAt,
  type PipeLineSpec,
  type V3,
} from '../src/lib/three/pipingKit';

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
  ['S-3 riser', S3_RISER_SPEC],
  ['S-6', S6_PLANT_SPEC],
  ['S-7', S7_SPEC],
  ['CWS header', CWS_HEADER],
  ['CWR header', CWR_HEADER],
  ['E-100 CWS', E100_CWS],
  ['E-100 CWR (2-pass)', e100CwrSpec(2)],
  ['E-100 CWR (1-pass)', e100CwrSpec(1)],
  ['R-100 CWS', { radius: 0.0365, points: R100_PLANT_ROUTES.cwSupply.map(toPlant) }],
  ['R-100 CWR', { radius: 0.0365, points: R100_PLANT_ROUTES.cwReturn.map(toPlant) }],
  ...TANK_LINES,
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

// 6b. Every valve station in the tank farm: each valve on straight pipe, clear of the bends by its
// whole half-length, in flow order, without overlapping its neighbour.
for (const [name, spec, items] of [
  ['LV-100 station', T100_FILL_SPEC, [[LV100_BLOCK_A, gateValveLength(FILL_R)], [LV100_AT, controlValveLength(FILL_R)], [LV100_BLOCK_B, gateValveLength(FILL_R)]]],
  ['T-102 outlet block', T102_SUCTION_SPEC, [[T102_GATE_AT, gateValveLength(PUMP_SUCTION_R)]]],
  ['TV-104 on the E-104 bypass', S5_BYPASS_SPEC, [[TV104_AT, controlValveLength(S5_R)]]],
  ['E-104 cooling water balancing valve', E104_CWR_SPEC, [[E104_CWR_GATE_AT, gateValveLength(E104_CW_R)]]],
  [
    'P-104 discharge and LV-102 station',
    SENDOUT_SPEC,
    [[P104_BLOCK_AT, gateValveLength(S5_R)], [LV102_BLOCK_A, gateValveLength(S5_R)], [LV102_AT, controlValveLength(S5_R)], [LV102_BLOCK_B, gateValveLength(S5_R)]],
  ],
] as Array<[string, PipeLineSpec, Array<[number, number]>]>) {
  const path = buildPipePath(spec.points, spec.radius * 3);
  const onStraight = items.every(([at, len]) =>
    path.pieces.some((p) => p.kind === 'straight' && at - len / 2 >= p.s0 + 0.02 && at + len / 2 <= p.s1 - 0.02),
  );
  check(`${name}: every valve sits wholly on straight pipe`, onStraight);
  const ordered = items.every(([at, len], i) => i === 0 || at - len / 2 > items[i - 1][0] + items[i - 1][1] / 2 + 0.04);
  check(`${name}: valves in flow order with room between them`, ordered);
}

// 6c. The tanks: lines keep out of the shells except at their own nozzles, T-100's outlet meets
// P-100's suction stub face to face, and every nozzle sits on its shell.
{
  const t100 = TANK_PLACEMENTS.t100;
  const outletFace: V3 = [
    t100.center[0] + t100.outletDir[0] * (TANK_RADIUS.t100 + NOZZLE_PROJECTION),
    P100_SUCTION_STUB[1],
    t100.center[1] + t100.outletDir[1] * (TANK_RADIUS.t100 + NOZZLE_PROJECTION),
  ];
  const gap = Math.hypot(outletFace[0] - P100_SUCTION_STUB[0], outletFace[1] - P100_SUCTION_STUB[1], outletFace[2] - P100_SUCTION_STUB[2]);
  check('T-100 outlet flange meets the P-100 suction stub', gap < 1e-6, `${gap.toFixed(4)} m apart`);
  for (const id of ['t100', 't102'] as const) {
    const pl = TANK_PLACEMENTS[id];
    const top = TANK_BASE_Y + TANK_SPECS[id].heightM;
    check(`${TANK_SPECS[id].tag}: inlet nozzle is below the roof eaves`, pl.inletY < top - 0.12);
    for (const { name, pts, rOut } of sampled) {
      let inside = 0;
      for (const p of pts) {
        const d = Math.hypot(p.x - pl.center[0], p.z - pl.center[1]);
        const nearNozzle = d > TANK_RADIUS[id] - 1e-3 && d < TANK_RADIUS[id] + NOZZLE_PROJECTION + 0.05;
        if (p.y < top + 0.3 && d < TANK_RADIUS[id] + rOut + 0.02 && !nearNozzle) inside += 1;
      }
      check(`${name} keeps out of ${TANK_SPECS[id].tag}`, inside === 0, `${inside} sample(s) inside the shell`);
    }
  }
}

// 6d. Lines keep out of E-104's shell and channel except at its four nozzles.
{
  const faces = [E104_HOT_IN, E104_HOT_OUT, E104_CW_IN, E104_CW_OUT].map((f) => new THREE.Vector3(...f));
  for (const { name, pts, rOut } of sampled) {
    let inside = 0;
    for (const p of pts) {
      if (p.x < E104_SHELL_X[0] - 0.2 || p.x > E104_CHANNEL_X[1] + 0.05) continue;
      if (faces.some((f) => f.distanceTo(p) < 0.17)) continue;
      if (Math.hypot(p.y - E104_AXIS_Y, p.z - E104_Z) < E104_SHELL_R + 0.03 + rOut) inside += 1;
    }
    check(`${name} keeps out of E-104`, inside === 0, `${inside} sample(s) inside`);
  }
}

// 6e. V-102: its three lines land on its nozzles, S-7 falls all the way to P-101 (no pocket for
// vapour on a boiling-liquid suction), and every line keeps out of the drum and its skirt except
// at its own nozzle.
{
  const [ox, , oz] = V102_PLANT_ORIGIN;
  const near = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6;
  const s3End = S3_BASE.points[S3_BASE.points.length - 1];
  check('S-3 meets its riser at the reducing flanges', near(s3End, S3_RISER_SPEC.points[0]));
  check('S-3 riser lands on V-102 N1', near(S3_RISER_SPEC.points[S3_RISER_SPEC.points.length - 1], [ox + V102_INLET_FLANGE_X, V102_INLET_Y, oz]));
  check('S-7 leaves from V-102 N3', near(S7_SPEC.points[0], [ox, V102_LIQUID_FLANGE_Y, oz]));
  check('S-6 leaves from V-102 N2', near(S6_PLANT_SPEC.points[0], [ox, V102_VAPOUR_FLANGE_Y, oz]));
  check('S-7 ends where S-3 used to: at P-101 suction', near(S7_SPEC.points[S7_SPEC.points.length - 1], [2.58, 0.22, 0.06]));
  const rises = S7_SPEC.points.slice(1).filter((p, i) => p[1] > S7_SPEC.points[i][1] + 1e-9).length;
  check('S-7 never rises on its way to P-101', rises === 0, `${rises} rising run(s)`);
  const own: Record<string, V3> = {
    'S-3 riser': [ox + V102_INLET_FLANGE_X, V102_INLET_Y, oz],
    'S-6': [ox, V102_VAPOUR_FLANGE_Y, oz],
    'S-7': [ox, V102_LIQUID_FLANGE_Y, oz],
  };
  for (const { name, pts, rOut } of sampled) {
    const nozzle = own[name];
    let inside = 0;
    for (const p of pts) {
      if (nozzle) {
        // A line may pass through its own nozzle, and S-7 through the skirt opening below N3.
        const dn = Math.hypot(p.x - nozzle[0], p.y - nozzle[1], p.z - nozzle[2]);
        if (dn < 0.45) continue;
        if (name === 'S-7' && p.y < V102_BTL_Y) continue;
        if (name === 'S-6' && p.y > V102_HEAD_TOP_Y) continue;
      }
      if (p.y < 0 || p.y > V102_HEAD_TOP_Y + 0.05) continue;
      const r = Math.hypot(p.x - ox, p.z - oz);
      const shellR = p.y > V102_TTL_Y || p.y < V102_HEAD_BOTTOM_Y ? V102_SHELL_RO * 0.9 : V102_SHELL_RO;
      if (r < shellR + rOut + 0.02) inside += 1;
    }
    check(`${name} keeps out of V-102`, inside === 0, `${inside} sample(s) inside`);
  }
}

// 7. lineDistanceAt finds a point on the line again.
{
  const s = lineDistanceAt(S3_BASE.points, S3_BASE.radius, [0.42, 0.22, 1.0]);
  const p = pipePointAt(s3Path, s).pos;
  check('lineDistanceAt round-trips a point on the line', p.distanceTo(new THREE.Vector3(0.42, 0.22, 1.0)) < 1e-6);
}

// 8. The Flow view runs from the feed tank to the product tank: every line picks up where the last
//    left off, give or take the machine between them, and moves with the solved flow.
{
  const t101 = BASELINE_PLANT_INPUT.t101;
  const routes = new Map(plantFlowRoutes({ stages: t101.stages, feedStage: t101.feedStage, tubePasses: 2 }).map((r) => [r.id, r]));
  const get = (id: string) => {
    const r = routes.get(id);
    if (!r) throw new Error(`no flow route ${id}`);
    return r;
  };
  // [from, to, the most that may lie between them (m): the machine the liquid goes through]
  const train: Array<[string, string, number]> = [
    ['fill', 'suction', 3.4], ['suction', 'discharge', 1], ['discharge', 's1', 0.12], ['s1', 'reactor_out', 3.1], ['reactor_out', 's2', 0.2],
    ['s2', 's3', 2.2], ['s3', 's7', 3.6], ['s7', 'column_feed', 0.6], ['column_feed', 'column_bottoms', 4], ['column_bottoms', 's5_hot', 0.1],
    ['s5_hot', 's5_cooled', 2.6], ['s5_cooled', 'product_out', 3.2], ['product_out', 'sendout', 0.6],
    ['column_feed', 'column_overhead', 4], ['column_overhead', 'column_distillate', 1.6], ['s3', 's6', 3],
  ];
  for (const [a, b, most] of train) {
    const end = new THREE.Vector3(...get(a).points[get(a).points.length - 1]);
    const start = new THREE.Vector3(...get(b).points[0]);
    check(`flow goes on from ${a} to ${b}`, end.distanceTo(start) <= most, `${end.distanceTo(start).toFixed(2)} m apart`);
  }
  const design = plantFlows(solvePlant(BASELINE_PLANT_INPUT));
  for (const [kind, now] of Object.entries(design)) check(`${kind} flows at the design point`, now.m3s > 0 && Number.isFinite(now.tempC));
  const slow = structuredClone(BASELINE_PLANT_INPUT);
  slow.r100.feedFlowM3s *= 0.7;
  slow.e100.mColdKgS *= 0.5;
  const less = plantFlows(solvePlant(slow));
  const speed = (f: typeof design, k: 's1' | 'cw_e100', id: string) => shownSpeed(f[k].m3s, get(id).radius);
  check('less feed moves slower', speed(less, 's1', 's1') < speed(design, 's1', 's1'));
  check('half the cooling water moves half as fast', Math.abs(speed(less, 'cw_e100', 'cws_e100') / speed(design, 'cw_e100', 'cws_e100') - 0.5) < 0.01);
  check('nothing moves in an empty line', shownSpeed(0, 0.03) === 0);
  check('the vapour line is marked as vapour', design.s6.vapour && !design.s1.vapour);
}

// 9. A tap on any machine has somewhere to go: a camera view, a card with a number, and a real lab.
{
  const views = new Set(getPlantPresets().map((v) => v.id));
  const r = solvePlant(BASELINE_PLANT_INPUT);
  for (const id of PLANT_MACHINES) {
    const card = plantMachineCard(id, r, '60 % full');
    check(`${id} has a view`, views.has(id));
    check(`${id} card reads a number`, /\d/.test(card.reading.value), card.reading.value);
    const tank = id === 't100' || id === 't102';
    check(`${id} opens ${tank ? 'its controls' : 'a real lab'}`, tank ? card.lab === null : EQUIPMENT_REGISTRY.some((e) => `/lab/${e.slug}` === card.lab));
  }
}

// 10. The column's own arrows: what goes in comes out, and the path through the trays stays in the vessel.
{
  const f = columnFlows({ V: 796, L: 569, Vbar: 510, Lbar: 783, topC: 86, bottomC: 120, topBar: 1.3, bottomBar: 1.45 });
  check('column feed equals its two products', Math.abs(f.feed - f.distillate - f.bottoms) < 1e-9);
  check('condensate splits into reflux and distillate', Math.abs(f.condensate - f.reflux - f.distillate) < 1e-9);
  check('vapour fills far more pipe than the liquid it came from', f.overhead > 50 * f.condensate);
  for (const trays of [5, 12, 19]) {
    const [liquid, vapour] = columnInside(trays, 3.4 / (trays - 1), 0.1);
    check(`${trays} trays: the liquid keeps inside the shell`, liquid.points.every(([x, , z]) => Math.hypot(x, z) < 0.45));
    check(`${trays} trays: liquid goes down, vapour up`, liquid.points[0][1] > liquid.points[liquid.points.length - 1][1] && vapour.points[1][1] > vapour.points[0][1]);
  }
}

if (failed) {
  console.error(`${failed} piping check(s) failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} piping checks passed`);
