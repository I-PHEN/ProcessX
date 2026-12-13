/**
 * Physics checks for the V-102 flash drum solver (src/lib/flash/solver.ts): the vapour-liquid
 * equilibrium is self-consistent, the adiabatic flash closes its mass and energy books, the drum
 * responds the way a process engineer expects, and every fault case in the lab is real physics
 * that its fix recovers.
 *
 *   bun scripts/validate-flash.ts
 */

import assert from 'node:assert/strict';
import autopsyJson from '../src/data/flash/autopsy-cases.json';
import componentsJson from '../src/data/flash/components.json';
import provenanceJson from '../src/data/flash/provenance.json';
import { checkFlashRecovery } from '../src/lib/flash/compare';
import { FLASH_CAMERA_PRESETS, FLASH_PART_IDS } from '../src/lib/flash/gibbs';
import { getFlashPresets } from '../src/lib/flash/presets';
import {
  BASELINE_FLASH_INPUT,
  type FlashAutopsyCatalog,
  type FlashComponentsCatalog,
  type FlashInput,
  type FlashProvenanceCatalog,
} from '../src/lib/flash/schema';
import {
  adiabaticFlash,
  feedSpecies,
  FLASH_SPEC,
  flashInSpec,
  rachfordRiceTrace,
  solveBeta,
  solveFlash,
} from '../src/lib/flash/solver';
import {
  bubblePressureBar,
  bubbleTempC,
  dewTempC,
  FLASH_SPECIES,
  fractions,
  kValue,
  latentKJkmol,
  psatBar,
  SPECIES_DATA,
  sumVec,
} from '../src/lib/flash/thermo';
import { buildFlashSpatialTargets } from '../src/lib/three/flashSpatial';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const solve = (patch: Partial<FlashInput> = {}) => solveFlash({ ...BASELINE_FLASH_INPUT, ...patch });
const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(5)} vs ${b.toFixed(5)} (±${tol})`);
const rr = (z: Record<string, number>, k: Record<string, number>, beta: number) =>
  FLASH_SPECIES.reduce((s, sp) => s + (z[sp] * (k[sp] - 1)) / (1 + beta * (k[sp] - 1)), 0);

check('Antoine vapour pressures hit the normal boiling points', () => {
  near(psatBar('h2o', 100), 1.01325, 0.02, 'water at 100 °C (bar)');
  near(psatBar('meoh', 64.7), 1.01325, 0.03, 'methanol at 64.7 °C (bar)');
  near(psatBar('po', 34.2), 1.01325, 0.04, 'propylene oxide at 34.2 °C (bar)');
  assert.ok(psatBar('pg', 60) < 0.005, 'propylene glycol is nearly involatile at 60 °C');
  for (const sp of FLASH_SPECIES) {
    assert.ok(psatBar(sp, 50) > psatBar(sp, 40), `${sp} vapour pressure rises with temperature`);
    assert.ok(latentKJkmol(sp, 80) < latentKJkmol(sp, 20), `${sp} latent heat falls with temperature (Watson)`);
  }
});

check('bubble and dew points are consistent with the K-values', () => {
  const z = fractions(feedSpecies(BASELINE_FLASH_INPUT));
  const p = 0.15;
  const tb = bubbleTempC(z, p);
  const td = dewTempC(z, p);
  assert.ok(td > tb, 'dew point above bubble point');
  near(bubblePressureBar(z, tb), p, 1e-4, 'bubble pressure at T_bub equals drum pressure');
  near(FLASH_SPECIES.reduce((s, sp) => s + kValue(sp, tb, p) * z[sp], 0), 1, 1e-3, 'Σ K·z = 1 at the bubble point');
});

check('Rachford–Rice root is exact and the Newton trace converges to it', () => {
  const r = solve();
  const { z, k, beta } = r.core;
  assert.ok(beta > 0 && beta < 1, `two-phase β in (0,1), got ${beta}`);
  near(rr(z, k, beta), 0, 1e-9, 'RR residual at β');
  near(solveBeta(z, k), beta, 1e-9, 'solveBeta reproduces the drum β');
  const trace = rachfordRiceTrace(z, k);
  assert.ok(trace.length >= 2 && trace.length <= 30, `trace length ${trace.length}`);
  const last = trace[trace.length - 1];
  near(last.beta, beta, 1e-6, 'Newton trace ends at β');
  assert.ok(Math.abs(last.f) < 1e-8, `final residual ${last.f}`);
  assert.ok(Math.abs(trace[0].f) > Math.abs(last.f), 'residual shrinks');
});

check('equilibrium phases: y = K·x, Σx = Σy = 1, T between bubble and dew', () => {
  const c = solve().core;
  near(sumVec(c.x), 1, 1e-9, 'Σx');
  near(sumVec(c.y), 1, 1e-9, 'Σy');
  for (const sp of FLASH_SPECIES) near(c.y[sp], c.k[sp] * c.x[sp], 1e-9, `y = K·x for ${sp}`);
  assert.ok(c.tempC >= c.bubbleTempC - 1e-6 && c.tempC <= c.dewTempC + 1e-6, 'drum T inside the two-phase window');
  assert.ok(c.y.po > c.x.po, 'PO concentrates in the vapour');
  assert.ok(c.y.pg < c.x.pg, 'PG stays in the liquid');
});

check('adiabatic flash closes mass per species and energy', () => {
  const c = solve().core;
  for (const sp of FLASH_SPECIES) near(c.vapour[sp] + c.liquid[sp], c.feed[sp], 1e-9, `${sp} balance (kmol/h)`);
  // Sensible heat given up by the feed equals the latent heat taken by the vapour.
  const sensibleKW =
    (FLASH_SPECIES.reduce((s, sp) => s + c.feed[sp] * SPECIES_DATA[sp].cpLKJkmolK, 0) *
      (BASELINE_FLASH_INPUT.feedTempC - c.tempC)) /
    3600;
  near(sensibleKW, c.latentDutyKW, 1e-6 * Math.max(1, sensibleKW), 'sensible = latent (kW)');
  assert.ok(c.tempC < BASELINE_FLASH_INPUT.feedTempC, 'the flash cools the liquid');
});

check('design point: in spec, about 37.6 °C, 246 kg/h PO to T-101, 15 % vapour load', () => {
  const r = solve();
  assert.ok(flashInSpec(r), `baseline out of spec: ${r.warnings.map((w) => w.code).join(', ')}`);
  near(r.core.tempC, 37.6, 0.5, 'drum T (°C)');
  near(r.poToColumnKgH, 246, 8, 'PO to T-101 (kg/h)');
  near(r.loadFrac, 0.15, 0.03, 'vapour load');
  assert.ok(r.residenceMin >= FLASH_SPEC.minResidenceMin, 'residence time');
  assert.ok(r.npshMarginRatio >= FLASH_SPEC.minNpshMarginRatio, 'P-101 NPSH margin');
  assert.ok(r.carryOverKgH <= FLASH_SPEC.maxCarryOverKgH, 'carry-over');
  near(r.vapourKgH + r.liquidKgH, r.feedKgH, 1e-6 * r.feedKgH, 'mass in = vapour + liquid (kg/h)');
  assert.ok(r.actualPressureBar === BASELINE_FLASH_INPUT.drumPressureBar, 'drum holds its set point');
});

check('a subcooled feed does not flash', () => {
  const r = solve({ drumPressureBar: 1.0, feedTempC: 35 });
  assert.equal(r.core.regime, 'subcooled');
  assert.equal(r.vapourKgH, 0);
  near(r.core.tempC, 35, 1e-9, 'drum T equals feed T');
  assert.equal(r.core.rrTrace.length, 0);
});

check('deeper vacuum flashes more PO, runs colder and loads the drum harder', () => {
  const pts = [1.0, 0.6, 0.4, 0.25, 0.15, 0.1].map((p) => solve({ drumPressureBar: p }));
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    assert.ok(b.poRecoveryPct >= a.poRecoveryPct - 1e-9, `PO recovery at ${b.inputs.drumPressureBar} bar`);
    assert.ok(b.core.tempC <= a.core.tempC + 1e-9, `drum T at ${b.inputs.drumPressureBar} bar`);
    assert.ok(b.loadFrac >= a.loadFrac - 1e-9, `vapour load at ${b.inputs.drumPressureBar} bar`);
  }
});

check('the chart curve matches point solves and is monotonic', () => {
  const r = solve();
  assert.ok(r.curve.length >= 10, 'curve has points');
  for (let i = 1; i < r.curve.length; i++) {
    const a = r.curve[i - 1];
    const b = r.curve[i];
    assert.ok(b.pressureBar > a.pressureBar, 'pressures ascend');
    assert.ok(b.poRecoveryPct <= a.poRecoveryPct + 1e-9, 'PO recovery falls with pressure');
    assert.ok(b.tempC >= a.tempC - 1e-9, 'drum T rises with pressure');
  }
  const mid = r.curve[Math.floor(r.curve.length / 2)];
  const pt = solve({ drumPressureBar: mid.pressureBar });
  near(mid.poRecoveryPct, pt.poRecoveryPct, 1e-6, 'curve PO recovery vs point solve');
  near(mid.tempC, pt.core.tempC, 1e-6, 'curve T vs point solve');
});

check('a hotter feed flashes more and lifts more methanol', () => {
  const a = solve();
  const b = solve({ feedTempC: 80 });
  assert.ok(b.vapourKgH > a.vapourKgH * 2, 'much more vapour');
  assert.ok(b.meohToVapourPct > a.meohToVapourPct, 'more methanol overhead');
  assert.ok(b.loadFrac > a.loadFrac, 'higher vapour load');
});

check('losing vacuum floats the drum to the feed bubble pressure and stops the flash', () => {
  const a = solve();
  const r = solve({ vacuumOn: false });
  near(r.actualPressureBar, r.feedBubblePressureBar, 0.01, 'drum pressure (bar)');
  near(r.actualPressureBar, 0.307, 0.02, 'about 0.31 bar for the design feed');
  assert.ok(r.vapourKgH < 0.1 * a.vapourKgH, 'almost no vapour');
  assert.ok(r.poToColumnKgH > FLASH_SPEC.maxPoToColumnKgH, 'PO slips to T-101');
  assert.ok(r.warnings.some((w) => w.code === 'VACUUM_LOST'), 'VACUUM_LOST raised');
});

check('mist eliminator ranks: none > torn > clean for carry-over; plugged raises local velocity', () => {
  const hot = { feedTempC: 80 } as const;
  const mesh = solve(hot);
  const torn = solve({ ...hot, demister: 'damaged' });
  const none = solve({ ...hot, demister: 'none' });
  const plugged = solve({ ...hot, demister: 'plugged' });
  assert.ok(none.carryOverKgH > torn.carryOverKgH, 'no pad carries over more than a torn pad');
  assert.ok(torn.carryOverKgH > mesh.carryOverKgH, 'torn pad carries over more than a clean pad');
  assert.ok(plugged.loadFrac > mesh.loadFrac, 'plugged pad loads the open area harder');
  assert.ok(plugged.meshDpMbar > mesh.meshDpMbar, 'plugged pad has a higher pressure drop');
  near(none.meshDpMbar, 0, 1e-9, 'no pad, no pad pressure drop');
});

check('foam raises the froth and the carry-over', () => {
  const a = solve();
  const b = solve({ foamingPct: 90 });
  assert.ok(b.foamHeightM > a.foamHeightM, 'taller foam layer');
  assert.ok(b.frothTopM > a.frothTopM, 'froth climbs');
  assert.ok(b.carryOverKgH > a.carryOverKgH, 'more carry-over');
});

check('level: more liquid gives more residence time and more NPSH', () => {
  const lo = solve({ levelSetPct: 15 });
  const hi = solve({ levelSetPct: 80 });
  assert.ok(hi.residenceMin > lo.residenceMin, 'residence rises with level');
  assert.ok(hi.npshaM > lo.npshaM, 'NPSHa rises with level');
  assert.ok(hi.liquidHoldupM3 > lo.liquidHoldupM3, 'holdup rises with level');
  // Saturated liquid: NPSHa is static head minus line losses, never more than the static head.
  const rhoG = hi.rhoLKgM3 * 9.80665;
  assert.ok(hi.npshaM > 0 && hi.npshaM * rhoG < 1e6, 'NPSHa is a sensible head');
});

check('a wider drum carries the same vapour at lower load', () => {
  const a = solve({ feedTempC: 80, drumDiameterM: 1.0 });
  const b = solve({ feedTempC: 80, drumDiameterM: 1.6 });
  near(a.vapourKgH, b.vapourKgH, 1e-6 * a.vapourKgH, 'same flash');
  near(a.loadFrac / b.loadFrac, (1.6 / 1.0) ** 2, 0.05 * (1.6 / 1.0) ** 2, 'load scales with 1/D²');
  assert.ok(a.minDiameterM > 0 && Math.abs(a.minDiameterM - b.minDiameterM) < 1e-9, 'minimum diameter depends on the flow only');
});

check('the drum solves cleanly across the whole input range', () => {
  for (const p of [0.1, 0.3, 1.0])
    for (const t of [30, 60, 90])
      for (const f of [4000, 24000])
        for (const po of [0, 8]) {
          const r = solve({ drumPressureBar: p, feedTempC: t, feedFlowKgH: f, feedPoMolPct: po });
          for (const v of [r.core.tempC, r.vapourKgH, r.liquidKgH, r.loadFrac, r.carryOverKgH, r.npshaM, r.residenceMin])
            assert.ok(Number.isFinite(v), `finite at P ${p} T ${t} F ${f} PO ${po}`);
          near(r.vapourKgH + r.liquidKgH, r.feedKgH, 1e-6 * r.feedKgH, `mass at P ${p} T ${t} F ${f} PO ${po}`);
        }
});

check('hand calc reproduces the solver: one flash from the feed vector', () => {
  const r = solve();
  const c = adiabaticFlash(feedSpecies(BASELINE_FLASH_INPUT), BASELINE_FLASH_INPUT.feedTempC, 0.15);
  near(c.tempC, r.core.tempC, 1e-9, 'T');
  near(c.beta, r.core.beta, 1e-12, 'β');
});

const PHYSICS_LABELS = ['PO to T-101', 'Carry-over', 'Vapour load', 'Residence', 'P-101 NPSH'];

check('every autopsy fault is real physics, and its fix recovers it', () => {
  const cases = (autopsyJson as FlashAutopsyCatalog).cases;
  assert.ok(cases.length >= 6, 'six fault cases');
  const ids = new Set<string>();
  for (const c of cases) {
    assert.ok(!ids.has(c.id), `duplicate case ${c.id}`);
    ids.add(c.id);
    const faulty = solve(c.faultyInput);
    const fixed = solve({ ...c.faultyInput, ...c.fixInput });
    const f = checkFlashRecovery(c, faulty);
    const g = checkFlashRecovery(c, fixed);
    assert.ok(!f.recovered, `${c.id}: faulty state already passes`);
    assert.ok(
      f.checks.some((k) => !k.ok && PHYSICS_LABELS.some((l) => k.label.startsWith(l))),
      `${c.id}: no physical symptom fails (only operator settings): ${f.checks.map((k) => `${k.label}=${k.ok}`).join('; ')}`,
    );
    assert.ok(g.recovered, `${c.id}: fix does not recover: ${g.checks.filter((k) => !k.ok).map((k) => `${k.label} ${k.value}`).join('; ')}`);
    assert.equal(c.suspects.filter((s) => s.correct).length, 1, `${c.id}: exactly one correct suspect`);
    assert.ok(c.clues.length >= 2, `${c.id}: at least two clues`);
  }
});

check('catalogue references resolve: provenance, parts, presets and 3D targets', () => {
  const prov = new Set((provenanceJson as FlashProvenanceCatalog).entries.map((e) => e.id));
  const parts = new Set<string>(FLASH_PART_IDS);
  const presets = new Set(getFlashPresets().map((p) => p.id));
  for (const id of FLASH_CAMERA_PRESETS) assert.ok(presets.has(id), `camera preset ${id} exists`);
  const targets = new Set(buildFlashSpatialTargets().map((t) => t.id));
  for (const id of FLASH_PART_IDS) assert.ok(targets.has(id), `3D target for part ${id}`);
  const comps = (componentsJson as FlashComponentsCatalog).components;
  for (const comp of comps) {
    assert.ok(parts.has(comp.id), `component ${comp.id} is a known part`);
    assert.ok(presets.has(comp.cameraPreset), `${comp.id} camera preset ${comp.cameraPreset}`);
    for (const pid of comp.provenanceIds) assert.ok(prov.has(pid), `${comp.id} cites ${pid}`);
  }
  for (const id of FLASH_PART_IDS) assert.ok(comps.some((c) => c.id === id), `part ${id} has a component record`);
  for (const c of (autopsyJson as FlashAutopsyCatalog).cases) {
    assert.ok(parts.has(c.focusPartId), `${c.id} focus part ${c.focusPartId}`);
    for (const pid of c.provenanceIds) assert.ok(prov.has(pid), `${c.id} cites ${pid}`);
    for (const cl of c.clues) assert.ok(parts.has(cl.targetPartId), `${c.id} clue ${cl.id} part ${cl.targetPartId}`);
  }
});

console.log(`\nV-102 flash drum: ${passed} checks passed.`);
