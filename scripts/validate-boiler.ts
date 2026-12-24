/**
 * Physics checks for the B-101 boiler (src/lib/boiler): steam properties against the tables, flue losses
 * against the US DOE tip sheet, closed mass and energy books, and every fault moving the way a boiler
 * engineer would expect. Also: the block, the 3D targets and the camera views name the same things.
 *
 *   bun scripts/validate-boiler.ts
 */
import assert from 'node:assert/strict';
import componentsJson from '../src/data/boiler/components.json';
import provenanceJson from '../src/data/boiler/provenance.json';
import { burn, flueEnthalpyKW } from '../src/lib/boiler/combustion';
import { boilerCalloutTelemetry, getBoilerComponent } from '../src/lib/boiler/knowledge';
import { getBoilerPresets } from '../src/lib/boiler/presets';
import { BASELINE_BOILER_INPUT, BOILER_INPUT_LIMITS, type BoilerInput, type BoilerResult } from '../src/lib/boiler/schema';
import { B101, reliefCapacityKgH, solveBoiler } from '../src/lib/boiler/solver';
import { resultToBoiler3dState } from '../src/lib/boiler/state3d';
import { satProps, tSatC } from '../src/lib/boiler/steam';
import { BOILER_MACHINE_BLOCK } from '../src/lib/machine/blocks/boilerBlock';
import { getMachineBlock, getUniversalGibbsHandler } from '../src/lib/machine/registry';
import { buildBoilerSpatialTargets } from '../src/lib/three/boilerSpatial';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}
const solve = (patch: Partial<BoilerInput> = {}) => solveBoiler({ ...BASELINE_BOILER_INPUT, ...patch });
const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(4)} vs ${b.toFixed(4)} (±${tol})`);
const codes = (r: BoilerResult) => r.warnings.map((w) => w.code);
const base = solve();

console.log('Steam and combustion');
check('saturated steam matches the steam tables', () => {
  // T, p (bar), h', h'' (kJ/kg), rho', rho'' (kg/m3): IAPWS-95 table values.
  for (const [t, p, hf, hg, rf, rg] of [
    [100, 1.0142, 419.2, 2675.6, 958.35, 0.5982],
    [180, 10.028, 763.1, 2777.2, 887.0, 5.1588],
    [250, 39.762, 1085.8, 2801.0, 798.9, 19.967],
  ] as const) {
    const s = satProps(t);
    near(s.pBar, p, 0.001 * p, `p at ${t} °C`);
    near(s.hf, hf, 0.6, `h' at ${t} °C`);
    near(s.hg, hg, 1.5, `h" at ${t} °C`);
    near(s.rhoF, rf, 0.5, `rho' at ${t} °C`);
    near(s.rhoG, rg, 0.005 * rg, `rho" at ${t} °C`);
    near(tSatC(s.pBar), t, 0.01, `Tsat inverts at ${t} °C`);
  }
});
check('burning keeps every atom, lean and rich', () => {
  for (const e of [-20, -5, 0, 2, 15, 60]) {
    const f = burn(0.2, e);
    const n = f.nCH4;
    near(f.co2 + f.co, n, 1e-9, `C at ${e} %`);
    near(f.h2o * 2, 4 * n, 1e-9, `H at ${e} %`);
    near(2 * f.co2 + f.co + f.h2o + 2 * f.o2, 2 * f.o2In, 1e-9, `O at ${e} %`);
    assert.ok(f.o2 >= -1e-12, `O2 never negative at ${e} %`);
    near(f.fluekgS, 0.2 + f.airKgS, 1e-3, `mass at ${e} %`);
  }
});
check('15 % excess air leaves about 3 % oxygen in the dry flue gas', () => near(burn(0.2, 15).o2DryPct, 3.0, 0.15, 'O2'));
check('combustion efficiency matches the DOE natural-gas table', () => {
  // DOE Steam Tip Sheet 4: excess air %, flue minus air temperature (°F), efficiency % (HHV).
  for (const [e, dF, eff] of [[15, 300, 82.8], [15, 400, 80.4], [44.9, 400, 78.2], [81.6, 400, 75.6]] as const) {
    const f = burn(1, e);
    const loss = flueEnthalpyKW(f, 25 + dF / 1.8) + f.h2o * 44010 + f.coLossKW;
    near(100 * (1 - loss / B101.hhvKJkg), eff, 1.0, `${e} % air, ${dF} °F`);
  }
});

console.log('The boiler');
check('healthy baseline: 10 t/h at 10 bar gauge, no warnings', () => {
  near(base.steamKgH, 10000, 1, 'steam');
  near(base.pressureBarG, 10, 1e-6, 'pressure');
  near(base.levelPct, 50, 1e-6, 'level');
  assert.deepEqual(base.warnings, []);
  assert.ok(base.efficiencyPct > 78 && base.efficiencyPct < 83, `efficiency ${base.efficiencyPct}`);
  assert.ok(base.stackTempC > base.steamTempC + 20 && base.stackTempC < base.steamTempC + 100, `stack ${base.stackTempC}`);
  assert.ok(base.tubeMetalC > base.steamTempC && base.tubeMetalC < 260, `metal ${base.tubeMetalC}`);
  assert.ok(base.firingPct > 60 && base.firingPct < 95, `firing ${base.firingPct}`);
});
const CASES: Array<[string, Partial<BoilerInput>]> = [
  ['baseline', {}],
  ['low load', { steamDemandKgH: 2500 }],
  ['overload', { steamDemandKgH: 13000 }],
  ['lots of air', { excessAirPct: 70 }],
  ['short of air', { excessAirPct: -10, tripsBypassed: true }],
  ['scale', { scaleMm: 2 }],
  ['blowdown shut', { blowdownPct: 0 }],
  ['running dry', { feedwaterAvailPct: 35, tripsBypassed: true }],
  ['no feed at all', { feedwaterAvailPct: 0, tripsBypassed: true }],
  ['relief blowing', { burnerMode: 'manual', steamDemandKgH: 3000, tripsBypassed: true }],
  ['relief blocked', { burnerMode: 'manual', steamDemandKgH: 3000, tripsBypassed: true, reliefBlockedPct: 100 }],
];
for (const [name, patch] of CASES) {
  check(`books close: ${name}`, () => {
    const r = solve(patch);
    const tol = 1e-3 * Math.max(1, r.fuelKW);
    near(r.fuelKW, Object.values(r.heat).reduce((s, v) => s + v, 0), tol, 'fuel heat = where it goes');
    near(r.feedKgH, r.steamKgH + r.reliefKgH + r.blowdownKgH, 0.01, 'water in = water out');
    near(r.fuelKgH + r.airKgH, r.flueKgH, 1, 'fuel + air = flue gas');
    near(r.feedKgH * r.inputs.feedTdsPpm, r.solidsOutPpmKgH, 1e-3 * Math.max(1, r.feedKgH * r.inputs.feedTdsPpm), 'dissolved solids');
    for (const [k, v] of Object.entries(r)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} is ${v}`);
  });
}
check('more excess air wastes fuel; the best air is just above enough', () => {
  assert.ok(solve({ excessAirPct: 60 }).efficiencyPct < base.efficiencyPct - 1.5);
  assert.ok(solve({ excessAirPct: -8, tripsBypassed: true }).efficiencyPct < base.efficiencyPct - 3);
});
check('too little air makes carbon monoxide and trips the burner', () => {
  assert.ok(base.coPpm < 50, `CO ${base.coPpm}`);
  const r = solve({ excessAirPct: -8 });
  assert.equal(r.trip, 'combustibles');
  assert.ok(r.coPpm > 2000);
  assert.equal(r.firingPct, 0);
});
check('hot feedwater saves fuel', () => assert.ok(solve({ feedwaterTempC: 60 }).fuelKgH > base.fuelKgH * 1.05));
check('asked for more than it can make, pressure sags', () => {
  const r = solve({ steamDemandKgH: 13000 });
  assert.ok(r.pressureBarG < 10 && r.pressureBarG > 5, `${r.pressureBarG}`);
  near(r.firingPct, 100, 1e-6, 'firing');
  assert.ok(codes(r).includes('OVERLOAD'));
});

console.log('Faults');
check('scale: tube metal climbs past its limit, pressure and steam do not move', () => {
  const r = solve({ scaleMm: 1.5 });
  near(r.pressureBarG, base.pressureBarG, 1e-6, 'pressure');
  near(r.steamKgH, base.steamKgH, 1, 'steam');
  assert.ok(r.tubeMetalC > B101.metalLimitC, `${r.tubeMetalC}`);
  assert.ok(r.stackTempC > base.stackTempC + 1);
  assert.ok(r.fuelKgH > base.fuelKgH && r.fuelKgH < base.fuelKgH * 1.05);
  let last = 0;
  for (const mm of [0, 0.5, 1, 1.5, 2, 3]) {
    const t = solve({ scaleMm: mm }).tubeMetalC;
    assert.ok(t > last, `rises at ${mm} mm`);
    last = t;
  }
  // The published rule: scale drop = heat flux x thickness / conductivity.
  near(r.scaleDropC, (r.peakFluxKWm2 * 1.5e-3 * 1e3) / B101.scaleK, 0.01, 'Fourier');
});
check('feed fails, cutout healthy: burner trips before a tube is bare', () => {
  const r = solve({ feedwaterAvailPct: 35 });
  assert.equal(r.trip, 'low_water');
  assert.equal(r.fuelKW, 0);
  near(r.levelPct, B101.lowWaterTripPct, 1e-9, 'level');
  assert.equal(r.dryTubePct, 0);
  assert.ok(r.minutesToLowWater! > 1 && r.minutesToLowWater! < 30, `${r.minutesToLowWater}`);
  assert.ok(r.minutesToBareTubes! > r.minutesToLowWater!);
});
check('feed fails, cutout jumpered: tubes run dry and red hot', () => {
  const r = solve({ feedwaterAvailPct: 35, tripsBypassed: true });
  assert.ok(r.dryTubePct > 20 && r.tubeMetalC > 700, `${r.dryTubePct} % dry, ${r.tubeMetalC} °C`);
  assert.equal(r.levelPct, 0);
  assert.ok(r.quenchSteamKg > 100, `quench ${r.quenchSteamKg}`);
  assert.equal(solve().quenchSteamKg, 0);
});
check('relief valve can pass everything the burner can boil', () => {
  assert.ok(reliefCapacityKgH(B101.reliefSetBarG * 1.06, 0) > solve({ steamDemandKgH: 13000 }).steamKgH);
  assert.equal(reliefCapacityKgH(20, 100), 0);
});
check('burner stuck on: limit trips it; limit jumpered, the relief valve holds; blocked, it does not', () => {
  const stuck: Partial<BoilerInput> = { burnerMode: 'manual', steamDemandKgH: 3000 };
  assert.equal(solve(stuck).trip, 'high_pressure');
  const held = solve({ ...stuck, tripsBypassed: true });
  assert.ok(held.reliefKgH > 1000 && held.pressureBarG <= B101.mawpBarG * 1.06, `${held.pressureBarG}`);
  const burst = solve({ ...stuck, tripsBypassed: true, reliefBlockedPct: 100 });
  assert.ok(burst.pressureBarG > 1.5 * B101.mawpBarG, `${burst.pressureBarG}`);
});
check('no blowdown: solids climb until the drum foams', () => {
  near(base.drumTdsPpm, 100 / 0.04, 60, 'cycles of concentration');
  const r = solve({ blowdownPct: 0 });
  assert.ok(r.drumTdsPpm > B101.tdsLimitPpm && r.moisturePct > 5 * base.moisturePct);
  assert.ok(codes(r).includes('FOAMING'));
  assert.ok(solve({ blowdownPct: 10 }).heat.blowdown > base.heat.blowdown);
});
check('no jump anywhere inside the control ranges', () => {
  for (const [key, [lo, hi]] of Object.entries(BOILER_INPUT_LIMITS)) {
    for (let i = 0; i <= 12; i++) {
      for (const tripsBypassed of [false, true]) {
        const r = solve({ [key]: lo + ((hi - lo) * i) / 12, tripsBypassed });
        for (const [k, v] of Object.entries(r)) if (typeof v === 'number') assert.ok(Number.isFinite(v) && (v >= 0 || k === 'pressureBarG'), `${key}: ${k}=${v}`);
      }
    }
  }
});
check('fast enough for a slider', () => {
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) solve({ scaleMm: i / 50 });
  const ms = (performance.now() - t0) / 100;
  assert.ok(ms < 8, `${ms.toFixed(2)} ms per solve`);
});

console.log('Block, 3D and words agree');
check('registered, and every preset really trips or damages', () => {
  assert.equal(getMachineBlock('boiler'), BOILER_MACHINE_BLOCK);
  assert.equal(BOILER_MACHINE_BLOCK.evaluateFailures(base).severity, 'normal');
  const severity = Object.fromEntries(
    BOILER_MACHINE_BLOCK.stressPresets.map((p) => [p.id, BOILER_MACHINE_BLOCK.evaluateFailures(solve(p.patch as Partial<BoilerInput>)).severity]),
  );
  assert.deepEqual(severity, { low_water: 'damage', scaled_tubes: 'damage', blocked_relief: 'damage', starved_burner: 'trip' });
});
check('block parts and views are exactly the lab parts and views', () => {
  assert.deepEqual([...BOILER_MACHINE_BLOCK.partIds].sort(), buildBoilerSpatialTargets().map((t) => t.id).sort());
  assert.deepEqual([...BOILER_MACHINE_BLOCK.cameraPresets], getBoilerPresets().map((p) => p.id));
  assert.ok(BOILER_MACHINE_BLOCK.cameraPresets.includes('teardown'));
});
check('every part has a record with a real view, real sources and live values', () => {
  const sources = new Set(provenanceJson.entries.map((e) => e.id));
  const views = new Set(getBoilerPresets().map((p) => p.id));
  assert.deepEqual(componentsJson.components.map((c) => c.id).sort(), [...BOILER_MACHINE_BLOCK.partIds].sort());
  for (const c of componentsJson.components) {
    assert.ok(views.has(c.cameraPreset), `${c.id}: ${c.cameraPreset}`);
    assert.ok(c.provenanceIds.length > 0 && c.provenanceIds.every((p) => sources.has(p)), `${c.id}: sources`);
    assert.ok(getBoilerComponent(c.id, base)!.live.length > 0 && boilerCalloutTelemetry(c.id, base), `${c.id}: live values`);
  }
});
check('Gibbs can point at boiler parts, play its stops, and holds still while the story is paused', () => {
  const gibbs = getUniversalGibbsHandler('boiler')!;
  const run = (name: string, args: Record<string, unknown>, paused = false) => {
    const actions: unknown[] = [];
    const input = { ...BOILER_MACHINE_BLOCK.baselineInput };
    const out = gibbs.executeTool(name, args, { workingInput: input, baselineInput: input, allowTryTools: true, autopsyLocked: false, paused }, (e) => actions.push(e));
    return { out, actions };
  };
  assert.equal(run('point_and_pin', { partId: 'furnace_tubes', readouts: ['metal'] }).actions.length, 1);
  assert.equal(run('play_overview_stop', { stopId: 'stop_03_tubes' }).actions.length, 1);
  assert.equal(run('run_stress_test', { presetId: 'low_water' }, true).out.refused, true);
  assert.equal(run('point_and_pin', { partId: 'furnace_tubes' }, true).actions.length, 1);
});
check('teardown moves the parts it takes off', () => {
  const at = (e: number) => new Map(buildBoilerSpatialTargets({ explode: e }).map((t) => [t.id, t.anchor]));
  const [a, b] = [at(0), at(1)];
  for (const id of ['casing', 'furnace_tubes', 'steam_drum', 'burner']) assert.notDeepEqual(a.get(id), b.get(id), id);
  assert.deepEqual(a.get('mud_drum'), b.get('mud_drum'));
});
check('the 3D reads the solver', () => {
  const s = resultToBoiler3dState(solve({ feedwaterAvailPct: 35, tripsBypassed: true }));
  assert.ok(s.dryFrac > 0.2 && s.tubeMetalC > 700 && s.levelPct === 0);
});

console.log(`\n${passed} boiler checks passed.`);
