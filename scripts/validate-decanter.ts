/**
 * Physics checks for the D-101 gravity decanter (src/lib/decanter/solver.ts): Stokes settling and the
 * cut size agree with hand sums, every kilogram that enters leaves, the unit answers the way an
 * operator expects, and the lab's parts, sources, quiz and Break-It faults are real.
 *
 *   bun scripts/validate-decanter.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import componentsJson from '../src/data/decanter/components.json';
import provenanceJson from '../src/data/decanter/provenance.json';
import { DECANTER_QUIZ } from '../src/data/decanter/quiz';
import { getDecanterComponentRecord, resultToDecanter3dState } from '../src/lib/decanter/knowledge';
import { getDecanterPresets } from '../src/lib/decanter/presets';
import { sampleDecanterProbe } from '../src/lib/decanter/probe';
import { BASELINE_DECANTER_INPUT, DECANTER_INPUT_LIMITS, type DecanterInput } from '../src/lib/decanter/schema';
import {
  D101,
  DECANTER_SPEC,
  decanterInSpec,
  liquidProperties,
  lognormalUndersize,
  segmentAreaM2,
  solveDecanter,
  stokesVelocityMs,
} from '../src/lib/decanter/solver';
import { DECANTER_MACHINE_BLOCK } from '../src/lib/machine/blocks/decanterBlock';
import { buildDecanterSpatialTargets } from '../src/lib/three/decanterSpatial';

let passed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}
const B = BASELINE_DECANTER_INPUT;
const solve = (patch: Partial<DecanterInput> = {}) => solveDecanter({ ...B, ...patch });
const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);
const base = solve();
const codes = (r: ReturnType<typeof solve>) => r.warnings.map((w) => w.code);

console.log('Settling');
check("Stokes' law matches the hand sum: 100 µm, Δρ 200, 3 mPa·s settles at 0.363 mm/s", () => {
  near(stokesVelocityMs(100, 200, 0.003) * 1000, (9.81 * 200 * 1e-8) / (18 * 0.003) * 1000, 1e-9, 'mm/s');
  near(stokesVelocityMs(100, 200, 0.003) * 1000, 0.3633, 0.0005, 'mm/s');
});
check('a drop twice as wide settles four times as fast', () => {
  near(stokesVelocityMs(200, 200, 0.003) / stokesVelocityMs(100, 200, 0.003), 4, 1e-9, 'ratio');
});
check('Stokes holds: the cut-size drops creep (Re below 0.1)', () => assert.ok(base.cutReynolds < 0.1, `${base.cutReynolds}`));
check('biodiesel viscosity sits in the EN 14214 band at 40 °C (3.5 to 5.0 mm²/s)', () => {
  const p = liquidProperties(40);
  const nu = (p.muLightPaS / p.rhoLightKgM3) * 1e6;
  assert.ok(nu > 3.5 && nu < 5, `${nu}`);
});
check('warm oil is thinner, and glycerol is always the heavier layer', () => {
  assert.ok(liquidProperties(60).muLightPaS < liquidProperties(25).muLightPaS);
  for (const t of [20, 40, 62]) assert.ok(liquidProperties(t).rhoHeavyKgM3 > liquidProperties(t).rhoLightKgM3 + 150);
});
check('half the drops by volume are smaller than the median', () => {
  near(lognormalUndersize(180, 180), 0.5, 1e-6, 'undersize');
  assert.ok(lognormalUndersize(40, 180) < 0.02 && lognormalUndersize(900, 180) > 0.98);
});

console.log('\nTime and space');
check('a half-full vessel has half the circle, and a full one all of it', () => {
  const full = (Math.PI * D101.idM ** 2) / 4;
  near(segmentAreaM2(D101.idM / 2), full / 2, 1e-9, 'half');
  near(segmentAreaM2(D101.idM), full, 1e-9, 'full');
});
check('residence time is the liquid held over its flow', () => {
  near(base.residenceLightMin, (base.clearLightVolM3 / base.lightFeedM3h) * 60, 1e-9, 'min');
  assert.ok(base.residenceLightMin > 20 && base.residenceLightMin < 60, `${base.residenceLightMin}`);
});
check('the cut-size drop needs exactly the time it has', () => {
  const r = solve({ plateFoulingPct: 100 });
  const v = stokesVelocityMs(r.cutMicron, r.props.rhoHeavyKgM3 - r.props.rhoLightKgM3, r.props.muLightPaS);
  near(r.clearLightM / v / 60, r.residenceLightMin, 1e-6, 'fall time');
});
check('clean plates catch far finer drops than the open vessel', () => {
  assert.ok(base.cutMicron < 0.6 * solve({ plateFoulingPct: 100 }).cutMicron);
});
check('the interface stands at its set point and the gauge reads it', () => {
  near(base.interfacePct, B.interfaceSetPct, 1e-9, 'pct');
  near(base.interfaceM, (B.interfaceSetPct / 100) * D101.idM, 1e-9, 'm');
});
check('the equivalent heavy leg balances the two layers', () => {
  const p = base.props;
  near(base.heavyLegM * p.rhoHeavyKgM3, base.interfaceM * p.rhoHeavyKgM3 + (D101.weirM - base.interfaceM) * p.rhoLightKgM3, 1e-6, 'kg/m²');
});

console.log('\nMass balance');
check('both liquids close over the whole operating range, with nothing negative', () => {
  const L = DECANTER_INPUT_LIMITS;
  let n = 0;
  for (const feedFlowM3h of L.feedFlowM3h) for (const glycerolVolPct of L.glycerolVolPct) for (const tempC of L.tempC)
    for (const soapPpm of [0, 600, 6000, 10000]) for (const interfaceSetPct of L.interfaceSetPct)
      for (const levelValve of ['auto', 'stuck_shut', 'stuck_open'] as const) for (const plateFoulingPct of L.plateFoulingPct) {
        const r = solve({ feedFlowM3h, glycerolVolPct, tempC, soapPpm, interfaceSetPct, levelValve, plateFoulingPct });
        const s = r.streams;
        near(s.light.oilKgH + s.heavy.oilKgH, s.feed.oilKgH, 1e-6, 'biodiesel');
        near(s.light.glycerolKgH + s.heavy.glycerolKgH, s.feed.glycerolKgH, 1e-6, 'glycerol');
        for (const v of [s.light.oilKgH, s.light.glycerolKgH, s.heavy.oilKgH, s.heavy.glycerolKgH]) assert.ok(v >= -1e-9 && Number.isFinite(v), JSON.stringify(r.inputs));
        n += 1;
      }
  assert.ok(n >= 384, `${n} states`);
});

console.log('\nHow it answers');
check('the baseline makes on-spec product with no alarm', () => {
  assert.ok(decanterInSpec(base), JSON.stringify([base.glycerolInBiodieselPct, base.biodieselInGlycerolPct, codes(base)]));
  assert.deepEqual(codes(base), []);
  assert.equal(base.regime, 'separating');
});
check('more flow, colder feed, finer drops and blocked plates each let more glycerol through', () => {
  const g = base.glycerolInBiodieselPct;
  for (const p of [{ feedFlowM3h: 9 }, { tempC: 25 }, { dropletMicron: 90 }, { plateFoulingPct: 100 }]) {
    assert.ok(solve(p).glycerolInBiodieselPct > g, JSON.stringify(p));
  }
});
check('soap thickens the emulsion band until it goes over the weir', () => {
  let last = 0;
  for (const soapPpm of [0, 1500, 3000, 6000, 9000]) {
    const r = solve({ soapPpm });
    assert.ok(r.bandM > last, `${soapPpm}`);
    last = r.bandM;
  }
  const bad = solve({ soapPpm: 6000 });
  assert.equal(bad.regime, 'emulsion_carryover');
  assert.ok(codes(bad).includes('EMULSION_OVERFLOW') && bad.glycerolInBiodieselPct > 5 * DECANTER_SPEC.maxGlycerolInBiodieselPct);
  assert.equal(solve({ soapPpm: 2000 }).regime, 'separating', 'a little soap is survivable');
});
check('warmth shrinks the band', () => assert.ok(solve({ soapPpm: 3000, tempC: 60 }).bandM < solve({ soapPpm: 3000, tempC: 35 }).bandM));
check('a glycerol valve stuck shut sends all the glycerol over the weir', () => {
  const r = solve({ levelValve: 'stuck_shut' });
  near(r.interfaceM, D101.weirM, 1e-9, 'interface');
  near(r.streams.light.glycerolKgH, r.streams.feed.glycerolKgH, 1e-6, 'glycerol');
  assert.equal(r.streams.heavy.oilKgH, 0);
  near(base.minutesToWeir, ((segmentAreaM2(D101.weirM) - segmentAreaM2(base.interfaceM)) * D101.settlingLengthM * 60) / base.heavyFeedM3h, 1e-6, 'time to weir');
});
check('a glycerol valve stuck open drains biodiesel out of the bottom', () => {
  const r = solve({ levelValve: 'stuck_open' });
  assert.equal(r.regime, 'interface_lost');
  assert.ok(r.interfaceM < 0.05 && r.streams.heavy.oilKgH > 0.3 * r.streams.feed.oilKgH);
});
check('more glycerol than the valve can pass backs up over the weir', () => {
  const r = solve({ feedFlowM3h: 14, glycerolVolPct: 25 });
  near(r.valveOpeningPct, 100, 1e-9, 'valve');
  assert.equal(r.regime, 'glycerol_over_weir');
});
check('spec, not a warning list, decides what is in spec', () => {
  for (const p of DECANTER_MACHINE_BLOCK.stressPresets) assert.ok(!decanterInSpec(solve(p.patch as Partial<DecanterInput>)), p.id);
});

console.log('\nThe lab');
const parts = buildDecanterSpatialTargets();
const partIds = new Set(parts.map((p) => p.id));
const views = new Set(getDecanterPresets().map((v) => v.id));
const sources = new Set(provenanceJson.entries.map((e) => e.id));
check('every part has a record, a real view and a real source, and live values', () => {
  assert.deepEqual(componentsJson.components.map((c) => c.id).sort(), [...partIds].sort());
  for (const c of componentsJson.components) {
    assert.ok(views.has(c.cameraPreset), `${c.id}: ${c.cameraPreset}`);
    assert.ok(c.provenanceIds.length > 0 && c.provenanceIds.every((p) => sources.has(p)), c.id);
    assert.ok(Object.keys(getDecanterComponentRecord(c.id, base)!.liveValues).length >= 2, c.id);
  }
  assert.equal(new Set(parts.flatMap((p) => p.aliases)).size, parts.flatMap((p) => p.aliases).length, 'an alias names one part');
});
check('taking it apart moves the parts, and closing it puts them back', () => {
  const open = buildDecanterSpatialTargets({ explode: 1 });
  const moved = open.filter((p, i) => p.anchor.some((v, k) => Math.abs(v - parts[i].anchor[k]) > 0.1)).map((p) => p.id);
  for (const id of ['inlet_diverter', 'plate_pack', 'weir']) assert.ok(moved.includes(id), id);
  assert.deepEqual(buildDecanterSpatialTargets({ explode: 0 }), parts);
});
check('every source is cited in full', () => {
  for (const e of provenanceJson.entries) assert.ok(/\((1[89]|20)\d\d\)/.test(e.citation) && e.equation && e.scope, e.id);
  assert.ok(provenanceJson.modelBoundaries.length >= 4);
});
check('a probe reads the liquid it is standing in', () => {
  const at = (y: number) => sampleDecanterProbe({ partId: 'shell', point: [0.6, D101.bottomY + y, 0] }, base).title;
  assert.equal(new Set([at(0.05), at(base.interfaceM), at(0.9), at(1.12)]).size, 4, 'glycerol, emulsion, biodiesel and blanket gas');
});
check('every quiz answer is what the solver does', () => {
  for (const q of DECANTER_QUIZ.quiz) {
    const truth = DECANTER_QUIZ.answers[q.id];
    assert.ok(truth, `${q.id} has no solver check`);
    assert.ok(truth(base, solve(q.setupInput)), q.id);
    assert.ok(q.options.some((o) => o.id === q.correctOptionId) && partIds.has(q.focusPartId), q.id);
    assert.ok(q.provenanceIds.every((p) => sources.has(p)), q.id);
  }
});
check('the 3D state is finite and follows the solver', () => {
  const s = resultToDecanter3dState(solve({ soapPpm: 6000 }));
  for (const [k, v] of Object.entries(s)) if (typeof v === 'number') assert.ok(Number.isFinite(v), k);
  assert.ok(s.bandTopM > resultToDecanter3dState(base).bandTopM);
});
check('the solver, layout and block stay free of React, R3F and the DOM', () => {
  const files = [...fs.readdirSync('src/lib/decanter').map((f) => `src/lib/decanter/${f}`), 'src/lib/machine/blocks/decanterBlock.ts', 'src/lib/three/decanterSpatial.ts'];
  for (const f of files) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /from '(react|@react-three|three)|\bdocument\.|\bwindow\./, f);
});

console.log(`\n${passed} decanter checks passed.`);
