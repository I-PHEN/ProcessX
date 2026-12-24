/**
 * Physics checks for the B-101 boiler (src/lib/boiler): steam properties against the tables, flue losses
 * against the US DOE tip sheet, closed mass and energy books, and every fault moving the way a boiler
 * engineer would expect. Also: the block, the 3D targets and the camera views name the same things.
 *
 *   bun scripts/validate-boiler.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import componentsJson from '../src/data/boiler/components.json';
import { BOILER_FAULT_CASES } from '../src/data/boiler/faultCases';
import { BOILER_GUIDE } from '../src/data/boiler/guide';
import provenanceJson from '../src/data/boiler/provenance.json';
import { READ } from '../src/data/boiler/readings';
import { plainNameProblem } from '../src/lib/arena/partNotes';
import { splitIntoNetflixCues } from '../src/lib/audio/subtitleCues';
import { burn, flueEnthalpyKW } from '../src/lib/boiler/combustion';
import { getBoilerComponent } from '../src/lib/boiler/knowledge';
import { getBoilerPresets } from '../src/lib/boiler/presets';
import { BASELINE_BOILER_INPUT, BOILER_INPUT_LIMITS, type BoilerInput, type BoilerResult } from '../src/lib/boiler/schema';
import { B101, reliefCapacityKgH, solveBoiler } from '../src/lib/boiler/solver';
import { resultToBoiler3dState } from '../src/lib/boiler/state3d';
import { satProps, tSatC } from '../src/lib/boiler/steam';
import { BoilerBlockInputSchema, BOILER_MACHINE_BLOCK } from '../src/lib/machine/blocks/boilerBlock';
import { getMachineBlock, getUniversalGibbsHandler } from '../src/lib/machine/registry';
import { BOILER_MISSIONS } from '../src/lib/missions/boiler';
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
    assert.ok(getBoilerComponent(c.id, base)!.live.length > 0, `${c.id}: live values`);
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

// ---------------------------------------------------------------- what the lab teaches

const PARTS = new Set(BOILER_MACHINE_BLOCK.partIds);
const SOURCES = new Set(provenanceJson.entries.map((e) => e.id));
const VIEWS = new Map(getBoilerPresets().map((p) => [p.id, p]));
const digitsOf = (...results: BoilerResult[]) => results.flatMap((r) => Object.values(READ).map((read) => read(r)));
const pct = (now: number, was: number, digits = 0) => Math.abs((100 * (now - was)) / was).toFixed(digits);
const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

/** Words a person would say: no drawing tag, no abbreviation, nothing broken, no long dash. */
function plain(text: string, where: string) {
  assert.ok(text.trim().length > 0, `${where}: empty`);
  assert.equal(plainNameProblem(text), null, `${where}: ${plainNameProblem(text)} in "${text}"`);
  assert.doesNotMatch(text, /NaN|undefined|Infinity|null|—/, `${where}: "${text}"`);
}
/** Every number in the text is one the solver gives, matched whole: "0 kg/h" does not excuse "500 kg/h". */
function typedNumbers(text: string, allowed: string[]): string[] {
  const known = [...new Set(allowed)].filter((t) => /\d/.test(t)).sort((a, b) => b.length - a.length);
  const whole = known.map((t) => `(?<![\\d.,])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d]|[.,]\\d)`);
  return text.replace(new RegExp(whole.join('|') || '(?!)', 'g'), ' ').match(/\d[\d,.]*/g) ?? [];
}
function onlyRealNumbers(text: string, allowed: string[], where: string) {
  assert.deepEqual(typedNumbers(text, allowed), [], `${where}: numbers the solver does not give, in "${text}"`);
}
const inRange = (patch: Partial<BoilerInput>, where: string) =>
  assert.ok(BoilerBlockInputSchema.safeParse({ ...BASELINE_BOILER_INPUT, ...patch }).success, `${where}: control out of range`);

check('the number check catches a typed number, even one that ends like a real one', () => {
  assert.deepEqual(typedNumbers('It makes 500 kg/h.', ['0 kg/h', '10,000 kg/h']), ['500']);
  assert.deepEqual(typedNumbers('It makes 10,000 kg/h, not 0 kg/h.', ['0 kg/h', '10,000 kg/h']), []);
});

console.log('Episodes');
interface Seen { r: BoilerResult; input: BoilerInput }
/** What each step says, checked. A step without a line here fails. */
const SAYS: Record<string, (s: Seen) => boolean> = {
  'ep1_drain/beat_01_money': ({ r }) => r.blowdownKgH > 300 && r.steamTempC > 180,
  'ep1_drain/beat_02_shut_it': ({ r }) => r.blowdownKgH === 0 && r.fuelKgH < base.fuelKgH - 5 && Math.abs(r.steamKgH - base.steamKgH) < 1 && Math.abs(r.pressureBarG - base.pressureBarG) < 1e-6,
  'ep1_drain/beat_03_left_behind': ({ r, input }) => r.drumTdsPpm > 2.5 * base.drumTdsPpm && input.feedTdsPpm === BASELINE_BOILER_INPUT.feedTdsPpm,
  'ep1_drain/beat_04_foam': ({ r }) => codes(r).includes('FOAMING') && (r.moisturePct / 100) * r.steamKgH > 100,
  'ep1_drain/beat_05_worth_it': ({ r }) => r.drumTdsPpm < B101.tdsLimitPpm && r.warnings.length === 0,
  'ep2_air/beat_01_generous': ({ r }) => r.o2DryPct > 1 && r.warnings.length === 0,
  'ep2_air/beat_02_colder': ({ r }) => r.furnaceExitC < base.furnaceExitC - 50 && r.airKgH > base.airKgH * 1.3 && r.coPpm < 1,
  'ep2_air/beat_03_sky': ({ r }) => r.stackTempC > base.stackTempC + 5 && r.fuelKgH > base.fuelKgH + 20 && Math.abs(r.steamKgH - base.steamKgH) < 1,
  'ep2_air/beat_04_choke': ({ r }) => r.trip === 'combustibles' && r.firingPct === 0 && r.coPpm > B101.coTripPpm,
  // Unburned gas and no oxygen left beside it: the one thing missing is air.
  'ep2_air/beat_05_never': ({ input }) => {
    const still = solveBoiler({ ...input, tripsBypassed: true });
    return still.heat.unburned > 500 && still.o2DryPct < 0.1;
  },
  'ep3_burst/beat_01_can': ({ r }) => r.pressureBarG < B101.mawpBarG && r.warnings.length === 0 && B101.drumLengthM >= 3.8 && B101.drumLengthM <= 4.8,
  'ep3_burst/beat_02_switch': ({ r, input }) => r.trip === 'high_pressure' && r.firingPct === 0 && input.burnerMode === 'manual' && BOILER_MACHINE_BLOCK.evaluateFailures(r).severity === 'trip',
  'ep3_burst/beat_03_spring': ({ r }) => r.reliefKgH > 1000 && r.pressureBarG > B101.highPressureTripBarG && r.pressureBarG < 1.06 * B101.mawpBarG,
  'ep3_burst/beat_04_bomb': ({ r }) => r.pressureBarG > 2 * B101.mawpBarG && r.reliefKgH === 0 && r.firingPct > 0,
  // Each guard alone, on the same quiet night, is enough.
  'ep3_burst/beat_05_guards': ({ r, input }) => {
    const night = { steamDemandKgH: 3000 };
    const manual = { ...night, burnerMode: 'manual' as const };
    return (
      input.burnerMode === 'auto' && r.warnings.length === 0 &&
      solve({ ...night, tripsBypassed: true, reliefBlockedPct: 100 }).pressureBarG < 10.01 &&
      solve({ ...manual, reliefBlockedPct: 100 }).trip === 'high_pressure' &&
      solve({ ...manual, tripsBypassed: true }).pressureBarG < 1.06 * B101.mawpBarG
    );
  },
  'ep4_water/beat_01_window': ({ r }) => r.levelPct === 50 && r.tubeMetalC - r.steamTempC < 40,
  'ep4_water/beat_02_good_day': ({ r }) => r.trip === 'low_water' && r.dryTubePct === 0 && r.firingPct === 0,
  // Steel starts to glow in a dark room near 550 °C, and must not sit on the model's melting cap.
  'ep4_water/beat_03_bad_day': ({ r }) => r.firingPct > 0 && r.levelPct === 0 && r.dryTubePct > 50 && r.tubeMetalC > 900 && r.tubeMetalC < B101.steelMeltC,
  // More steam at once than the boiler makes in five minutes.
  'ep4_water/beat_04_dont': ({ r }) => r.quenchSteamKg > (base.steamKgH / 60) * 5,
  'ep4_water/beat_05_walk_away': ({ r }) => BOILER_MACHINE_BLOCK.evaluateFailures(r).consequences.some((c) => c.code === 'TUBES_DRY' && /Do not put feedwater back/.test(c.operatorAction)),
};
check('four episodes, each titled as a question, with real parts, views and sources', () => {
  assert.equal(BOILER_GUIDE.chapters.length, 4);
  assert.deepEqual(BOILER_GUIDE.scripts.map((s) => s.id), BOILER_GUIDE.chapters.map((c) => c.id));
  BOILER_GUIDE.chapters.forEach((ch, i) => {
    assert.equal(ch.number, i + 1);
    assert.equal(BOILER_GUIDE.scripts[i].chapterIndex, i);
    assert.match(ch.title, /^(Why|What|How) .+\?$/, ch.id);
    assert.equal(BOILER_GUIDE.scripts[i].title, ch.title);
    assert.ok(PARTS.has(ch.targetPartId) && VIEWS.has(ch.cameraPreset), ch.id);
    assert.ok(ch.provenanceIds.length > 0 && ch.provenanceIds.every((p) => SOURCES.has(p)), `${ch.id}: sources`);
    // The Guide tab opens on a healthy machine, whichever episode was last picked.
    assert.deepEqual(ch.suggestedInput, {});
    assert.ok(ch.keyTakeaways.length >= 2);
    for (const t of [ch.title, ch.tagline, ch.narrative, ...ch.keyTakeaways]) {
      plain(t, ch.id);
      onlyRealNumbers(t, [], ch.id);
    }
  });
});
const spoken = new Set<string>();
for (const script of BOILER_GUIDE.scripts) {
  check(`"${script.title}" says only what the solver does`, () => {
    let input = { ...BASELINE_BOILER_INPUT };
    let prev: BoilerResult | null = null;
    let seconds = 0;
    assert.deepEqual(script.beats[0].inputPatch, BASELINE_BOILER_INPUT, 'the first step must reset every control');
    for (const beat of script.beats) {
      const at = `${script.id}/${beat.id}`;
      input = { ...input, ...beat.inputPatch };
      inRange(input, at);
      const r = solveBoiler(input);
      const text = beat.buildNarration({ result: r, prevResult: prev });
      plain(text, at);
      onlyRealNumbers(text, [...digitsOf(r, base, ...(prev ? [prev] : [])), READ.gas({ ...r, fuelKgH: r.fuelKgH - base.fuelKgH })], at);
      assert.ok(text.length > 80 && text.length <= 320, `${at}: ${text.length} characters`);
      assert.ok(SAYS[at], `${at}: nothing proves this step`);
      assert.ok(SAYS[at]({ r, input }), `${at}: not true of the solver`);
      spoken.add(at);
      // The part it talks about is on screen, and every step sets the whole picture.
      assert.ok(beat.shellMode && beat.colorMode && beat.overlays?.explode !== undefined, `${at}: set shell, colour and explode`);
      const target = buildBoilerSpatialTargets({ explode: beat.overlays!.explode }).find((t) => t.id === beat.targetPartId);
      assert.ok(target, `${at}: no part "${beat.targetPartId}"`);
      // Without a named view the camera goes to the part itself.
      if (beat.cameraPreset) {
        const view = VIEWS.get(beat.cameraPreset);
        assert.ok(view, `${at}: no view "${beat.cameraPreset}"`);
        const cam = new THREE.PerspectiveCamera(view!.fov ?? 40, 1.3, 0.05, 200);
        cam.position.set(...view!.position);
        cam.lookAt(...view!.target);
        cam.updateMatrixWorld();
        const p = new THREE.Vector3(...target!.anchor).project(cam);
        assert.ok(Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95 && p.z < 1, `${at}: ${beat.targetPartId} is out of sight (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
      }
      seconds += splitIntoNetflixCues(text).at(-1)!.endSec;
      prev = r;
    }
    const chapter = BOILER_GUIDE.chapters.find((c) => c.id === script.id)!;
    const [, sec, steps] = chapter.durationHint.match(/^~(\d+) sec · (\d+) steps$/)!;
    assert.equal(Number(steps), script.beats.length);
    assert.ok(Math.abs(Number(sec) - seconds) < 12, `${script.id}: the card says ${sec} s, the captions take ${seconds.toFixed(0)} s`);
  });
}
check('no proof is left over from a step that has gone', () => assert.deepEqual(Object.keys(SAYS).sort(), [...spoken].sort()));

console.log('Fault cases');
/** What each slider is called on the workbench. */
const bench = fs.readFileSync('src/components/boiler/BoilerWorkbench.tsx', 'utf8');
const sliderName = new Map([...bench.matchAll(/slider\('(\w+)', '([^']+)'/g)].map((m) => [m[1], m[2]]));
check('six cases, each with one culprit among three suspects', () => {
  assert.equal(BOILER_FAULT_CASES.length, 6);
  assert.equal(new Set(BOILER_FAULT_CASES.map((c) => c.id)).size, 6);
  for (const c of BOILER_FAULT_CASES) {
    assert.equal(c.suspects.length, 3, c.id);
    assert.equal(c.suspects.filter((s) => s.correct).length, 1, c.id);
    assert.equal(c.clues.length, 3, c.id);
    assert.ok(c.provenanceIds.length > 0 && c.provenanceIds.every((p) => SOURCES.has(p)), `${c.id}: sources`);
    for (const id of [c.focusPartId, ...c.clues.map((k) => k.targetPartId)]) assert.ok(PARTS.has(id), `${c.id}: no part "${id}"`);
    inRange(c.faultyInput, c.id);
  }
  // The culprit is not always in the same place.
  assert.equal(new Set(BOILER_FAULT_CASES.map((c) => c.suspects.findIndex((s) => s.correct))).size, 3);
});
for (const c of BOILER_FAULT_CASES) {
  check(`"${c.title}": the words, the way out of each wrong suspect, and the repair`, () => {
    const seen = solve(c.faultyInput);
    assert.deepEqual(c.recovery.filter((k) => !k.ok(seen)).length > 0, true, 'already recovered before any repair');
    const texts: Array<[string, string]> = [
      ['title', c.title], ['headline', c.headline], ['summary', c.summary(seen, base)], ['culprit', c.culprit],
      ['diagnosis', c.diagnosis(seen, base)], ['fix', c.fix(seen, base)],
      ...c.clues.flatMap((k): Array<[string, string]> => [[k.id, k.title], [k.id, k.detail(seen, base)]]),
      ...c.suspects.flatMap((s): Array<[string, string]> => [[s.id, s.label], ...(s.correct ? [] : [[s.id, s.ruledOut.says(seen, base)] as [string, string]])]),
    ];
    for (const [where, text] of texts) {
      plain(text, `${c.id}/${where}`);
      onlyRealNumbers(text, digitsOf(seen, base), `${c.id}/${where}`);
    }
    for (const s of c.suspects) {
      if (s.correct) continue;
      assert.ok(s.ruledOut.holds(seen, base), `${s.id}: the readings do not rule it out`);
      // Had this suspect done it, the same readings would say so.
      if (s.ruledOut.ifGuilty) assert.ok(!s.ruledOut.holds(solve(s.ruledOut.ifGuilty), base), `${s.id}: the reading looks the same if it is guilty`);
    }
    const mended = solve({ ...c.faultyInput, ...c.fixInput });
    for (const k of c.recovery) assert.ok(k.ok(mended), `after the repair, "${k.label}" reads ${k.value(mended)}`);
    assert.equal(BOILER_MACHINE_BLOCK.evaluateFailures(mended).severity, 'normal', 'the repair leaves the boiler healthy');
    // Wiring round the switches, or asking for less steam, never counts as a repair.
    for (const cheat of [{ tripsBypassed: true }, { steamDemandKgH: 2000 }] as Array<Partial<BoilerInput>>) {
      const r = solve({ ...c.faultyInput, ...cheat });
      assert.ok(c.recovery.some((k) => !k.ok(r)), `${JSON.stringify(cheat)} passes as a repair`);
    }
  });
}
check('every repair names the control it needs', () => {
  const labels = new Map([...sliderName, ['burnerMode', 'Burner control']]);
  for (const c of BOILER_FAULT_CASES) {
    const fix = c.fix(solve(c.faultyInput), base);
    for (const key of Object.keys(c.fixInput)) assert.ok(fix.includes(labels.get(key)!), `${c.id}: "${fix}" does not name "${labels.get(key)}"`);
  }
});
check('two cases share a clue and not a culprit: the chimney is as hot, the oxygen is not', () => {
  const [air, scale] = ['b101-gas-bill', 'b101-same-clue'].map((id) => solve(BOILER_FAULT_CASES.find((c) => c.id === id)!.faultyInput));
  near(air.stackTempC, scale.stackTempC, 3, 'stack');
  assert.ok(air.o2DryPct - scale.o2DryPct > 4);
});

console.log('Quiz');
/** The right answer, proved; and any number in the words that is worked out rather than read. */
const ANSWERS: Record<string, { right: (r: BoilerResult) => boolean; worked?: (r: BoilerResult) => string[] }> = {
  b101_q1_hotter: { right: (r) => r.steamTempC > base.steamTempC + 5 && r.tubeMetalC > base.tubeMetalC + 5 },
  b101_q2_less_air: { right: (r) => r.fuelKgH > base.fuelKgH * 1.1 && r.stackTempC < base.stackTempC && Math.abs(r.steamKgH - base.steamKgH) < 1, worked: (r) => [pct(r.fuelKgH, base.fuelKgH), String(-r.inputs.excessAirPct)] },
  b101_q3_no_needle: { right: (r) => (['pressureBarG', 'steamKgH', 'fuelKgH', 'levelPct', 'stackTempC', 'tubeMetalC', 'o2DryPct', 'reliefKgH'] as const).every((k) => r[k] === base[k]) && r.reliefCapacityKgH === 0 },
  b101_q4_after_trip: { right: (r) => r.trip === 'low_water' && r.dryTubePct === 0 && r.levelPct > 0 && r.firingPct === 0 && r.pressureBarG < base.pressureBarG },
  b101_q5_first_move: { right: (r) => r.dryTubePct > 50 && r.quenchSteamKg > 1000 && /Do not put feedwater back/.test(BOILER_MACHINE_BLOCK.evaluateFailures(r).consequences[0].operatorAction) },
  b101_q6_drain: {
    right: (r) => Math.abs(r.drumTdsPpm / base.drumTdsPpm - 0.5) < 0.05 && r.fuelKgH > base.fuelKgH && r.fuelKgH < base.fuelKgH * 1.015,
    worked: (r) => [pct(r.fuelKgH, base.fuelKgH)],
  },
};
check('six questions, four options each, plain words, answers not all one letter', () => {
  assert.deepEqual(BOILER_GUIDE.quiz.map((q) => q.id).sort(), Object.keys(ANSWERS).sort());
  assert.ok(new Set(BOILER_GUIDE.quiz.map((q) => q.correctOptionId)).size >= 3);
  for (const q of BOILER_GUIDE.quiz) {
    assert.deepEqual(q.options.map((o) => o.id), ['a', 'b', 'c', 'd'], q.id);
    assert.ok(PARTS.has(q.focusPartId), q.id);
    assert.ok(q.provenanceIds.length > 0 && q.provenanceIds.every((p) => SOURCES.has(p)), `${q.id}: sources`);
    inRange(q.setupInput, q.id);
    for (const t of [q.topic, q.question, q.setupLabel, q.explanation, ...q.options.map((o) => o.label)]) plain(t, q.id);
  }
});
for (const q of BOILER_GUIDE.quiz) {
  check(`answer is true: ${q.question}`, () => {
    const r = solve(q.setupInput);
    assert.ok(ANSWERS[q.id].right(r), 'the solver disagrees');
    const allowed = [...digitsOf(r, base), ...(ANSWERS[q.id].worked?.(r) ?? [])];
    for (const t of [q.question, q.setupLabel, q.explanation, q.options.find((o) => o.id === q.correctOptionId)!.label]) onlyRealNumbers(t, allowed, q.id);
  });
}

console.log('Missions');
const MISSION_NUMBERS: Record<string, (before: BoilerResult, after: BoilerResult) => string[]> = {
  'b101-pressure': (a, b) => [pct(b.fuelKgH, a.fuelKgH)],
  'b101-cold-feed': (a, b) => [pct(b.fuelKgH, a.fuelKgH)],
  'b101-scaled-half': () => [],
  'b101-too-much': (_, b) => [n0(Math.round(b.steamKgH / 100) * 100)],
};
check('four missions', () => assert.deepEqual(BOILER_MISSIONS.map((m) => m.id), Object.keys(MISSION_NUMBERS)));
for (const m of BOILER_MISSIONS) {
  check(`"${m.title}" works out as it says`, () => {
    const start = { ...BASELINE_BOILER_INPUT, ...m.setup };
    const end = { ...start, ...m.run.target };
    inRange(start, m.id);
    inRange(end, m.id);
    assert.ok(m.verify((p) => solve({ ...m.setup, ...p })), 'the right answer is not what the solver does');
    assert.ok(!m.run.isDone(start), 'done before it starts');
    assert.ok(m.run.isDone(end), '"Do it for me" does not finish it');
    for (const key of Object.keys(m.run.target)) {
      assert.ok(sliderName.has(key) && m.run.instruction.includes(sliderName.get(key)!), `the instruction must name the "${sliderName.get(key)}" slider`);
    }
    const [before, after] = [solveBoiler(start), solveBoiler(end)];
    assert.ok(m.metrics.some((k) => k.read(before).toFixed(k.digits) !== k.read(after).toFixed(k.digits)), 'no number on the card moves');
    const allowed = [...digitsOf(before, after, base), ...MISSION_NUMBERS[m.id](before, after)];
    const right = m.predict.options.find((o) => o.id === m.predict.correct)!.label;
    for (const t of [m.goal, m.predict.question, right, m.run.instruction, m.explain, m.takeaway]) onlyRealNumbers(t, allowed, m.id);
    for (const t of [m.title, m.goal, m.predict.question, m.run.instruction, m.explain, m.takeaway, ...m.predict.options.map((o) => o.label), ...m.metrics.map((k) => k.label)]) plain(t, m.id);
  });
}
check('mission answers are not all one letter', () => assert.ok(new Set(BOILER_MISSIONS.map((m) => m.predict.correct)).size === 3));

console.log(`\n${passed} boiler checks passed.`);
