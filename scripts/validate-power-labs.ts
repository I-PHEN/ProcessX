/**
 * The turbine, generator and cooling tower labs: their physics against textbooks and conservation laws, their experiments
 * against the solver, and no typed number in any lesson.
 */
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { COOLING_TOWER_GUIDE } from '../src/data/cooling-tower/guide';
import coolingProvenance from '../src/data/cooling-tower/provenance.json';
import { GENERATOR_GUIDE } from '../src/data/generator/guide';
import generatorProvenance from '../src/data/generator/provenance.json';
import { TURBINE_GUIDE } from '../src/data/turbine/guide';
import turbineProvenance from '../src/data/turbine/provenance.json';
import type { LabGuideCatalog } from '../src/lib/arena/labGuide';
import { strayNumbers } from '../src/lib/arena/narrationNumbers';
import { COOLING_TOWER_PARTS, READ as TOWER_READ } from '../src/lib/coolingTower/parts';
import { getCoolingTowerPresets } from '../src/lib/coolingTower/presets';
import { BASELINE_COOLING_TOWER_INPUT, COOLING_TOWER_INPUT_LIMITS, type CoolingTowerInput } from '../src/lib/coolingTower/schema';
import { airDensity, CT101, solveCoolingTower } from '../src/lib/coolingTower/solver';
import { WATER } from '../src/lib/fluids/water';
import { GENERATOR_PARTS, READ as GEN_READ } from '../src/lib/generator/parts';
import { getGeneratorPresets } from '../src/lib/generator/presets';
import { BASELINE_GENERATOR_INPUT, GENERATOR_INPUT_LIMITS, type GeneratorInput } from '../src/lib/generator/schema';
import { G101, leanCurve, ratedKA, solveGenerator } from '../src/lib/generator/solver';
import { COOLING_TOWER_MACHINE_BLOCK } from '../src/lib/machine/blocks/coolingTowerBlock';
import { GENERATOR_MACHINE_BLOCK } from '../src/lib/machine/blocks/generatorBlock';
import { TURBINE_MACHINE_BLOCK } from '../src/lib/machine/blocks/turbineBlock';
import type { PartCatalog } from '../src/lib/machine/partCatalog';
import { COOLING_TOWER_MISSIONS } from '../src/lib/missions/coolingTower';
import { GENERATOR_MISSIONS } from '../src/lib/missions/generator';
import { TURBINE_MISSIONS } from '../src/lib/missions/turbine';
import type { MissionDef } from '../src/lib/missions/types';
import { humidity, saturatedHumidity } from '../src/lib/power/air';
import { rng } from '../src/lib/power/evening';
import type { CameraPreset } from '../src/lib/three/types';
import { READ as TURBINE_READ, TURBINE_PARTS } from '../src/lib/turbine/parts';
import { getTurbinePresets } from '../src/lib/turbine/presets';
import { BASELINE_TURBINE_INPUT, TURBINE_INPUT_LIMITS, type TurbineInput } from '../src/lib/turbine/schema';
import { letGo, solveTurbine, ST101 } from '../src/lib/turbine/solver';

let passed = 0;
function check(name: string, f: () => string | void): void {
  const note = f();
  passed += 1;
  console.log(`  ✓ ${name}${note ? ` (${note})` : ''}`);
}
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b} ± ${tol}`);
const T = (p: Partial<TurbineInput> = {}) => solveTurbine({ ...BASELINE_TURBINE_INPUT, ...p });
const G = (p: Partial<GeneratorInput> = {}) => solveGenerator({ ...BASELINE_GENERATOR_INPUT, ...p });
const C = (p: Partial<CoolingTowerInput> = {}) => solveCoolingTower({ ...BASELINE_COOLING_TOWER_INPUT, ...p });

console.log('The turbine');
check('the work of the rows is the enthalpy the steam lost, and no row beats a perfect one', () => {
  for (const p of [{}, { steamC: 420 }, { valvePct: 40 }, { exhaustBar: 0.2 }, { saltPct: 70 }]) {
    const r = T(p);
    const main = WATER.at({ H2O: 1 }, r.inputs.steamC, r.inputs.steamBar);
    const last = r.rows[8];
    const out = last.wetPct > 0 ? WATER.atBoiling!({ H2O: 1 }, last.bar, 1 - last.wetPct / 100) : WATER.at({ H2O: 1 }, last.tempC, last.bar);
    near(r.rows.reduce((a, x) => a + x.workKJkg, 0), main.hKJkg - out.hKJkg, 1.5, 'work');
    assert.ok(out.sKJkgK! > main.sKJkgK! - 1e-6, 'entropy never falls');
    assert.ok(r.efficiencyPct > 55 && r.efficiencyPct < 90, `${r.efficiencyPct}`);
  }
  return `${(T().powerKW / 1000).toFixed(1)} MW at ${T().efficiencyPct.toFixed(0)} %`;
});
check('flow follows Stodola: with the vacuum far below, it goes with the inlet pressure', () => {
  near(T({ steamBar: 60 }).steamKgS / T().steamKgS, 60 / 80, 0.01, 'flow');
  near(T({ exhaustBar: 0.2 }).steamKgS, T().steamKgS, 0.05, 'vacuum does not change the flow');
});
check('losing the grid: the swing equation by hand, for the time the steam still pushes', () => {
  const kw = 40_000;
  const r = letGo(kw, 'stuck');
  // Until the trip nothing changes, so the time to 110 % follows from the energy alone.
  const stored = ST101.inertiaS * ST101.ratedMVA * 1000;
  const toTrip = (stored * (1.1 ** 2 - 1)) / (kw - ST101.frictionKW * 1.15);
  assert.ok(r.peakAtS > toTrip && r.peakAtS < toTrip + 1.2, `${r.peakAtS} after ${toTrip}`);
  assert.ok(r.peakRpm > 3300 && r.peakRpm < 3500);
  assert.ok(letGo(kw, 'working').peakRpm < 3150);
  return `trip at ${toTrip.toFixed(2)} s, ${r.peakRpm.toFixed(0)} rpm`;
});
check('an unloaded turbine never runs away, and less steam means a slower run-up', () => {
  assert.equal(letGo(100, 'stuck').tripped, false);
  // The run-up to the trip goes with the spare push; the valve then takes the same moment to close whatever the load.
  const stored = ST101.inertiaS * ST101.ratedMVA * 1000;
  for (const kw of [8_000, 15_000, 25_000]) {
    const toTrip = (stored * (1.1 ** 2 - 1)) / (kw - ST101.frictionKW * 1.15);
    const tail = letGo(kw, 'stuck').peakAtS - toTrip;
    assert.ok(tail > 0.2 && tail < 1.3, `${kw} kW: ${tail} s after the trip`);
  }
});

console.log('\nThe generator');
check('power and lean obey P = EV/X sin δ at every setting, and the current closes the triangle', () => {
  const r = rng(5);
  for (let i = 0; i < 200; i++) {
    const x = G({ shaftMW: 5 + 40 * r(), fieldPct: 45 + 80 * r() });
    if (x.trip) continue;
    const mech = x.inputs.shaftMW - G101.fixedKW / 1000;
    near(x.gripMW * Math.sin((x.leanDeg * Math.PI) / 180), mech, 1e-6 * mech, 'P');
    near(Math.hypot(mech, x.supportMVAr) / G101.ratedMVA, x.currentKA / ratedKA, 1e-9, 'S');
    near(x.inputs.shaftMW - x.lossKW / 1000, x.powerMW, 1e-9, 'energy');
  }
});
check('at its nameplate it carries its nameplate', () => {
  near(G().currentKA / ratedKA, 1, 0.01, 'current');
  near(G().leanDeg, 37, 1, 'lean');
  assert.ok(G().efficiencyPct > 97.5 && G().efficiencyPct < 98.5);
  near(Math.max(...leanCurve(BASELINE_GENERATOR_INPUT, 180).map((p) => p.mw)), G().gripMW, 0.01, 'top of the hill');
});
check('the V-curve: the least current is where it neither helps nor asks for help', () => {
  let best = { field: 0, kA: 9 }, zero = { field: 0, q: 99 };
  for (let f = 62; f <= 130; f += 0.5) {
    const x = G({ fieldPct: f });
    if (x.currentKA < best.kA) best = { field: f, kA: x.currentKA };
    if (Math.abs(x.supportMVAr) < Math.abs(zero.q)) zero = { field: f, q: x.supportMVAr };
  }
  near(best.field, zero.field, 0.6, 'field');
  return `at ${best.field} % field`;
});
check('it lets go exactly when the push passes the grip', () => {
  let lo = 40, hi = 100;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (G({ fieldPct: m }).trip === 'slip') lo = m; else hi = m; }
  near(G({ fieldPct: hi }).gripMW, 40 - 0.33, 0.01, 'grip');
  near(G({ fieldPct: hi }).leanDeg, 90, 0.5, 'lean');
  return `at ${hi.toFixed(1)} % field`;
});

console.log('\nThe cooling tower');
check('damp air is lighter than dry, and warm air lighter than cold', () => {
  near(airDensity(20, 0), 1.204, 0.003, 'dry air at 20 °C');
  assert.ok(airDensity(30, saturatedHumidity(30)) < airDensity(30, 0));
  near(airDensity(30, saturatedHumidity(30)), 1.146, 0.004, 'saturated air at 30 °C');
});
check('heat, water and salt balance at every weather', () => {
  const r = rng(9);
  for (let i = 0; i < 60; i++) {
    const x = C({ airC: 5 + 33 * r(), humidityPct: 20 + 75 * r(), heatMW: 30 + 70 * r(), waterKgS: 1000 + 1500 * r(), drainKgS: 1 + 12 * r() });
    const { inputs: n } = x;
    near((x.hotC - x.coldC) * n.waterKgS * 4.18, n.heatMW * 1000, 1, 'heat in the water');
    const w0 = humidity(n.airC, n.humidityPct);
    const gain = x.airKgS * (1.006 * (x.airOutC - n.airC) + saturatedHumidity(x.airOutC) * (2501 + 1.86 * x.airOutC) - w0 * (2501 + 1.86 * n.airC));
    near(gain, n.heatMW * 1000, 0.002 * n.heatMW * 1000, 'heat in the air');
    near(x.topUpKgS, x.cloudKgS + x.driftKgS + n.drainKgS, 1e-9, 'water');
    near(CT101.riverPpm * x.topUpKgS, x.saltPpm * (n.drainKgS + x.driftKgS), 1e-6 * x.saltPpm * 20, 'salt');
    assert.ok(x.coldC > x.wetBulbC, 'never below the wet thermometer');
  }
});
check('the draught is a believable wind, and grows with the heat', () => {
  assert.ok(C().airMs > 1 && C().airMs < 3, `${C().airMs}`);
  let last = 0;
  for (let q = 30; q <= 110; q += 10) { const a = C({ heatMW: q }).airKgS; assert.ok(a > last); last = a; }
});
check('damp hurts more than heat', () => {
  assert.ok(C({ airC: 38, humidityPct: 20 }).coldC < C({ airC: 33, humidityPct: 85 }).coldC);
});

console.log('\nEvery setting');
check('no slider can make a number that is not a number, and each answer is quick', () => {
  const sweep = <I extends object, R extends object>(base: I, lim: Record<string, readonly [number, number]>, solve: (i: I) => R, flags: Array<Partial<I>>) => {
    const r = rng(3);
    let worst = 0;
    for (let i = 0; i < 160; i++) {
      const input = { ...base, ...flags[i % flags.length] } as Record<string, unknown>;
      for (const [k, [lo, hi]] of Object.entries(lim)) input[k] = i < 2 ? [lo, hi][i] : lo + (hi - lo) * r();
      const t0 = performance.now();
      const out = solve(input as I);
      worst = Math.max(worst, performance.now() - t0);
for (const [k, v] of Object.entries(out)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} at ${JSON.stringify(input)}`);
    }
    return worst;
  };
  const a = sweep(BASELINE_TURBINE_INPUT, TURBINE_INPUT_LIMITS, solveTurbine, [{}, { load: 'lost' }, { load: 'lost', governor: 'stuck' }]);
  const b = sweep(BASELINE_GENERATOR_INPUT, GENERATOR_INPUT_LIMITS, solveGenerator, [{}, { breaker: 'open' }]);
  const c = sweep(BASELINE_COOLING_TOWER_INPUT, COOLING_TOWER_INPUT_LIMITS, solveCoolingTower, [{}, { catcher: 'missing' }]);
  assert.ok(Math.max(a, b, c) < 60);
  return `slowest ${Math.max(a, b, c).toFixed(0)} ms`;
});

console.log('\nThe lessons');
function lessons<I extends object, R>(name: string, guide: LabGuideCatalog<I, R>, base: I, solve: (i: I) => R, read: Record<string, (r: R) => string>, parts: PartCatalog<R>, views: CameraPreset[], sources: string[], missions: Array<MissionDef<I, R>>) {
  check(`${name}: four episodes with real parts, views and sources, and no typed number`, () => {
    assert.equal(guide.chapters.length, 4);
    const ids = new Set(parts.ids), seen = new Set(views.map((v) => v.id)), src = new Set(sources);
    const well = solve(base);
    for (const c of guide.chapters) {
      assert.ok(ids.has(c.targetPartId) && seen.has(c.cameraPreset), c.id);
      for (const s of c.provenanceIds) assert.ok(src.has(s), `${c.id}: no source ${s}`);
    }
    for (const s of guide.scripts) {
      let input = { ...base };
      for (const b of s.beats) {
        input = { ...input, ...b.inputPatch };
        const r = solve(input);
        const text = b.buildNarration({ result: r, prevResult: null });
        assert.ok(ids.has(b.targetPartId!), `${s.id}/${b.id}: part ${b.targetPartId}`);
        assert.ok(!b.cameraPreset || seen.has(b.cameraPreset), `${s.id}/${b.id}: view ${b.cameraPreset}`);
        assert.deepEqual(strayNumbers(text, Object.values(read).flatMap((f) => [f(r), f(well)])), [], `${s.id}/${b.id}: a typed number in "${text}"`);
        assert.ok(text.length > 80 && text.length < 360, `${s.id}/${b.id}: ${text.length} letters`);
        assert.doesNotMatch(text, /NaN|undefined|—|\b[A-Z]{1,3}-\d{3}\b/, `${s.id}/${b.id}`);
      }
    }
    for (const id of parts.ids) for (const s of parts.record(id, well)!.provenanceIds) assert.ok(src.has(s), `${id}: no source ${s}`);
  });
  check(`${name}: four experiments, each answer proved, not always the same letter`, () => {
    assert.equal(missions.length, 4);
    for (const m of missions) {
      assert.ok(m.verify((p) => solve({ ...base, ...m.setup, ...p })), m.id);
      assert.ok(m.run.isDone({ ...base, ...m.setup, ...m.run.target }) && !m.run.isDone({ ...base, ...m.setup }), `${m.id}: done`);
    }
    assert.ok(new Set(missions.map((m) => m.predict.correct)).size >= 2);
  });
}
lessons('turbine', TURBINE_GUIDE, BASELINE_TURBINE_INPUT, solveTurbine, TURBINE_READ, TURBINE_PARTS, getTurbinePresets(), turbineProvenance.entries.map((e) => e.id), TURBINE_MISSIONS);
lessons('generator', GENERATOR_GUIDE, BASELINE_GENERATOR_INPUT, solveGenerator, GEN_READ, GENERATOR_PARTS, getGeneratorPresets(), generatorProvenance.entries.map((e) => e.id), GENERATOR_MISSIONS);
lessons('cooling tower', COOLING_TOWER_GUIDE, BASELINE_COOLING_TOWER_INPUT, solveCoolingTower, TOWER_READ, COOLING_TOWER_PARTS, getCoolingTowerPresets(), coolingProvenance.entries.map((e) => e.id), COOLING_TOWER_MISSIONS);
check('sizes and shares said in words are true', () => {
  // Turbine: "a leak ... just switched off a small town", "a tenth faster is a fifth more pull".
  assert.ok(T().powerKW - T({ exhaustBar: 0.2 }).powerKW > 2000, 'a town’s worth lost with the vacuum');
  near(1.1 ** 2, 1.2, 0.02, 'pull');
  // Generator: "a few hundred kettles", at two kilowatts each.
  assert.ok(G().lossKW / 2 > 200 && G().lossKW / 2 < 600, 'kettles');
  // Tower: "three times the heat and more", "it has hardly noticed", desert water colder than its air.
  near(C({ heatMW: 105 }).coldC, C({ heatMW: 30 }).coldC, 1.6, 'cold water at three times the heat');
  assert.ok(C({ airC: 39, humidityPct: 15 }).coldC < 39 - 5 && C({ airC: 1 }).turbineMW > C().turbineMW + 2);
});

console.log('\nThe labs');
check('taking apart moves what it says, and every view and part is in the block', () => {
  for (const [parts, block, views] of [[TURBINE_PARTS, TURBINE_MACHINE_BLOCK, getTurbinePresets()], [GENERATOR_PARTS, GENERATOR_MACHINE_BLOCK, getGeneratorPresets()], [COOLING_TOWER_PARTS, COOLING_TOWER_MACHINE_BLOCK, getCoolingTowerPresets()]] as const) {
    assert.deepEqual([...block.partIds].sort(), [...parts.ids].sort());
    assert.deepEqual([...block.cameraPresets].sort(), views.map((v) => v.id).sort());
    const [a, b] = [parts.targets(0), parts.targets(1)];
    assert.ok(a.filter((t, i) => new THREE.Vector3(...t.anchor).distanceTo(new THREE.Vector3(...b[i].anchor)) > 0.3).length >= 3, 'parts that move');
  }
});

console.log(`\n${passed} checks on the power station's machines passed.`);
