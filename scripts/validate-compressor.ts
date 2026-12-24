/**
 * Physics checks for the K-101 gas compressor (src/lib/compressor): gas properties against NIST and the
 * Standing-Katz chart, the squeeze against NIST enthalpies, the affinity laws, closed mass and energy
 * books, and surge against the published theory it is built on.
 *
 *   bun scripts/validate-compressor.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import componentsJson from '../src/data/compressor/components.json';
import { COMPRESSOR_FAULT_CASES } from '../src/data/compressor/faultCases';
import { COMPRESSOR_GUIDE } from '../src/data/compressor/guide';
import provenanceJson from '../src/data/compressor/provenance.json';
import { READ } from '../src/data/compressor/readings';
import { plainNameProblem } from '../src/lib/arena/partNotes';
import { splitIntoNetflixCues } from '../src/lib/audio/subtitleCues';
import { GAS_RANGE, mixture, naturalGas, stateAt, type Gas } from '../src/lib/compressor/gas';
import { characteristic, chokeFlowM3s, SURGE_X } from '../src/lib/compressor/map';
import { BASELINE_COMPRESSOR_INPUT, COMPRESSOR_INPUT_LIMITS, type CompressorInput, type CompressorResult } from '../src/lib/compressor/schema';
import { getCompressorComponent } from '../src/lib/compressor/knowledge';
import { getCompressorPresets } from '../src/lib/compressor/presets';
import { K101, pressureCurve, solveCompressor, squeeze } from '../src/lib/compressor/solver';
import { resultToCompressor3dState } from '../src/lib/compressor/state3d';
import { universalChannelsToPhysicsAudio } from '../src/lib/machine/acousticChannels';
import { COMPRESSOR_MACHINE_BLOCK, CompressorBlockInputSchema } from '../src/lib/machine/blocks/compressorBlock';
import { validatePlantPackGraph } from '../src/lib/machine/blockSpec';
import { getMachineBlock, getUniversalGibbsHandler } from '../src/lib/machine/registry';
import { COMPRESSOR_MISSIONS } from '../src/lib/missions/compressor';
import { buildCompressorSpatialTargets } from '../src/lib/three/compressorSpatial';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}
const solve = (patch: Partial<CompressorInput> = {}) => solveCompressor({ ...BASELINE_COMPRESSOR_INPUT, ...patch });
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(4)} vs ${b.toFixed(4)} (±${tol})`);
const within = (a: number, b: number, share: number, what: string) => near(a, b, Math.abs(b) * share, what);
const codes = (r: CompressorResult) => r.warnings.map((w) => w.code);
const pure = (id: string): Gas => mixture({ [id]: 1 });
const base = solve();

console.log('The gas');
check('density, heat capacity and speed of sound match NIST for the pure gases', () => {
  // T (K), p (bar), density (kg/m3), cp (kJ/kg K), sound (m/s): NIST Chemistry WebBook, SRD 69.
  const NIST: Array<[string, number, number, number, number, number]> = [
    ['CH4', 300, 10, 6.5415, 2.2889, 447.04],
    ['CH4', 300, 50, 34.972, 2.5703, 439.25],
    ['CH4', 300, 90, 66.819, 2.9136, 441.74],
    ['CH4', 360, 70, 39.365, 2.6717, 488.72],
    ['C2H6', 320, 17.5, 22.295, 2.0653, 297.4],
    ['CO2', 320, 30, 56.89, 1.0878, 258.56],
    ['H2', 320, 50, 3.6841, 14.481, 1402.1],
  ];
  for (const [id, t, p, rho, cp, c] of NIST) {
    const s = stateAt(pure(id), t, p);
    within(s.rho, rho, 0.015, `${id} density at ${t} K, ${p} bar`);
    within(s.cp, cp, 0.04, `${id} cp at ${t} K, ${p} bar`);
    within(s.sound, c, 0.04, `${id} sound at ${t} K, ${p} bar`);
  }
});
check('enthalpy and entropy change with pressure as NIST says', () => {
  const m = pure('CH4');
  const [a, b, c] = [stateAt(m, 300, 10), stateAt(m, 300, 90), stateAt(m, 360, 70)];
  within(b.h - a.h, 824.98 - 905.35, 0.04, 'isothermal enthalpy, 10 to 90 bar');
  within(b.s - a.s, 4.1402 - 5.4805, 0.01, 'isothermal entropy, 10 to 90 bar');
  within(c.h - a.h, 1006.0 - 905.35, 0.03, 'enthalpy, 300 K 10 bar to 360 K 70 bar');
});
check('the stated range holds at its own corners', () => {
  // The same NIST source at 0 and 127 °C, from 1 to 91 bar where the gas stays a gas.
  const EDGE: Array<[string, number, number, number, number, number]> = [
    ['CH4', 273.15, 1, 0.70805, 2.1809, 430.67], ['CH4', 273.15, 46, 36.405, 2.6047, 413.85], ['CH4', 273.15, 91, 80.404, 3.2349, 413.79],
    ['CH4', 400, 1, 0.4826, 2.534, 510.56], ['CH4', 400, 91, 45.204, 2.7932, 520.33],
    ['H2', 273.15, 91, 7.636, 14.464, 1341.5], ['H2', 400, 91, 5.2856, 14.593, 1587.3],
    ['C2H6', 273.15, 16, 25.932, 2.1126, 262.75], ['C2H6', 400, 61, 67.336, 2.6652, 316.58],
  ];
  assert.deepEqual([GAS_RANGE.tempC, GAS_RANGE.pBar], [[0, 127], [1, 91]]);
  for (const [id, t, p, rho, cp, c] of EDGE) {
    const s = stateAt(pure(id), t, p);
    within(s.rho, rho, 0.025, `${id} density at ${t} K, ${p} bar`);
    // Pure ethane at 0 °C and 16 bar is close to condensing, where a cubic equation is at its weakest.
    within(s.cp, cp, id === 'C2H6' ? 0.065 : 0.045, `${id} cp at ${t} K, ${p} bar`);
    within(s.sound, c, 0.06, `${id} sound at ${t} K, ${p} bar`);
  }
});
/** Dranchuk and Abou-Kassem (1975), a fit of the Standing-Katz chart: a separate road to Z for a mixture. */
function zChart(tr: number, pr: number): number {
  const A = [0.3265, -1.07, -0.5339, 0.01569, -0.05165, 0.5475, -0.7361, 0.1844, 0.1056, 0.6134, 0.721];
  let z = 0.9;
  for (let i = 0; i < 100; i++) {
    const r = (0.27 * pr) / (z * tr);
    const f = 1 + (A[0] + A[1] / tr + A[2] / tr ** 3 + A[3] / tr ** 4 + A[4] / tr ** 5) * r + (A[5] + A[6] / tr + A[7] / tr ** 2) * r ** 2 -
      A[8] * (A[6] / tr + A[7] / tr ** 2) * r ** 5 + A[9] * (1 + A[10] * r * r) * (r * r / tr ** 3) * Math.exp(-A[10] * r * r);
    z += 0.5 * (f - z);
  }
  return z;
}
check('the natural gas mixture follows the Standing-Katz chart', () => {
  for (const [heavies, t, p] of [[10, 303, 35], [10, 355, 72], [25, 303, 35], [4, 320, 60]] as const) {
    const g = naturalGas(heavies, 0);
    within(stateAt(g, t, p).z, zChart(t / g.pseudoTc, p / g.pseudoPc), 0.025, `Z of ${heavies} % heavies at ${t} K, ${p} bar`);
  }
});
check('more ethane and propane makes it heavier, hydrogen makes it lighter', () => {
  near(naturalGas(10, 0).mw, 18.27, 0.1, 'molar mass');
  assert.ok(naturalGas(25, 0).mw > naturalGas(10, 0).mw + 1.5);
  assert.ok(naturalGas(10, 20).mw < naturalGas(10, 0).mw - 2.5);
  for (const g of [naturalGas(0, 0), naturalGas(25, 0), naturalGas(10, 30)]) near(Object.values(g.y).reduce((a, b) => a + b, 0), 1, 1e-9, 'shares add up');
});

console.log('The squeeze');
check('a perfect squeeze follows the NIST isentrope; head is the area under v dP', () => {
  // Methane, 300 K and 30 bar, s = 4.8625: at 70 bar NIST interpolates to about 370.6 K (4.8107 at 360 K, cp 2.68).
  const g = pure('CH4');
  const t2 = 360 * Math.exp((4.8625 - 4.8107) / 2.69);
  const a = stateAt(g, 300, 30);
  const s2 = stateAt(g, t2, 70);
  const ideal = s2.h - a.h;
  const end = squeeze(g, 300, 30, ideal, 1).at(-1)!;
  near(end.tK, t2, 1.5, 'temperature');
  within(end.pBar, 70, 0.015, 'pressure');
});
check('Schultz (1962) and the step-by-step path give the same polytropic head', () => {
  const g = naturalGas(10, 0);
  const a = stateAt(g, base.suctionTempC + 273.15, base.suctionBar);
  const b = stateAt(g, base.dischargeTempC + 273.15, base.dischargeBar);
  const n = Math.log(b.pBar / a.pBar) / Math.log(b.rho / a.rho);
  const head = (n / (n - 1)) * 100 * (b.pBar / b.rho - a.pBar / a.rho);
  within(head, base.headKJkg, 0.005, 'polytropic head');
});

console.log('The map');
check('at the design point it is a real machine: 3 wheels of 0.40 m at 12,000 rpm', () => {
  const u = (Math.PI * K101.impellerM * K101.designRpm) / 60;
  const psi = (1000 * K101.designHeadKJkg) / K101.wheels / u ** 2;
  const phi = K101.designM3s / ((Math.PI / 4) * K101.impellerM ** 2 * u);
  assert.ok(u > 200 && u < 300, `tip speed ${u}`);
  assert.ok(psi > 0.45 && psi < 0.55, `head coefficient ${psi}`);
  assert.ok(phi > 0.03 && phi < 0.1, `flow coefficient ${phi}`);
});
check('the affinity laws: flow with speed, head with speed squared', () => {
  const [a, b] = [characteristic(1, 0), characteristic(1, 0)];
  assert.deepEqual(a, b);
  // Same x = same point of the curve: the solver scales flow by N and head by N^2.
  const slow = solve({ speedRpm: 11000 });
  const x = slow.inletM3h / 3600 / K101.designM3s / (11000 / K101.designRpm);
  const h = characteristic(x, x * (11000 / K101.designRpm) * K101.designM3s / chokeFlowM3s(slow.sound1, 11000, 0));
  within(slow.headKJkg, h.head * K101.designHeadKJkg * (11000 / K101.designRpm) ** 2, 1e-6, 'head at 11,000 rpm');
  within(slow.surgeM3h / base.surgeM3h, 11000 / 12000, 1e-9, 'surge flow moves with speed');
});
check('the curve is the Moore-Greitzer cubic: its top is the surge point, and it falls away on both sides', () => {
  const top = characteristic(SURGE_X, 0).head;
  for (const x of [0.1, 0.4, 0.6, 0.65, 0.75, 0.9, 1.1, 1.25]) assert.ok(characteristic(x, 0).head < top, `x = ${x}`);
  assert.ok(top > 1.08 && top < 1.2, `rise to surge ${top}`);
});
check('stonewall follows the speed of sound: light gas chokes later, heavy gas sooner', () => {
  assert.ok(solve({ hydrogenPct: 20 }).chokeM3h > base.chokeM3h * 1.03);
  assert.ok(solve({ heaviesPct: 25 }).chokeM3h < base.chokeM3h * 0.98);
});

console.log('The whole machine');
check('healthy baseline: about 70 bar, no warnings, nothing recycled', () => {
  assert.equal(base.regime, 'stable');
  assert.deepEqual(base.warnings, []);
  assert.ok(base.dischargeBar > 68 && base.dischargeBar < 73, `${base.dischargeBar}`);
  assert.ok(base.dischargeTempC > 75 && base.dischargeTempC < 105, `${base.dischargeTempC}`);
  assert.ok(base.efficiencyPct > 77 && base.efficiencyPct < 82, `${base.efficiencyPct}`);
  assert.ok(base.motorKW > 4500 && base.motorKW < 6800, `${base.motorKW}`);
  assert.ok(base.roomPct > 22 && base.roomPct < 35, `${base.roomPct}`);
  near(base.recycleTph, 0, 1e-9, 'recycle');
});
const CASES: Array<[string, Partial<CompressorInput>]> = [
  ['baseline', {}],
  ['slow', { speedRpm: 11200 }],
  ['fast', { speedRpm: 12600 }],
  ['valve nearly shut, saved by the recycle', { valvePct: 12 }],
  ['valve shut, all recycled', { valvePct: 0 }],
  ['recycle held half open', { recycleMode: 'manual', recycleManualPct: 40 }],
  ['blocked strainer', { strainerPct: 80 }],
  ['dirty blades', { foulingPct: 80 }],
  ['hot gas', { suctionTempC: 50 }],
  ['heavy gas', { heaviesPct: 18 }],
  ['light gas', { hydrogenPct: 5 }],
  ['stonewall', { linePressureBar: 48, valvePct: 100 }],
];
for (const [name, patch] of CASES) {
  check(`books close: ${name}`, () => {
    const r = solve(patch);
    assert.equal(r.surge, null, 'steady');
    near(r.throughTph, r.deliveredTph + r.recycleTph, 1e-3 * r.throughTph, 'gas in = gas out');
    // Shaft work into the gas = what the cooler takes + what the gas carries away.
    const { gas, suctionH, dischargeH, headerH, cooledH } = r.books;
    within(gas, (r.throughTph / 3.6) * (dischargeH - suctionH), 2e-3, 'shaft work = enthalpy gained');
    const suctionTph = r.throughTph - r.recycleTph;
    within(gas, r.coolerKW + (suctionTph / 3.6) * cooledH - (suctionTph / 3.6) * headerH, 4e-3, 'whole loop');
    near(r.shaftKW, gas + r.lossKW, 1e-6 * r.shaftKW, 'shaft');
    within(r.motorKW * K101.driveEfficiency, r.shaftKW, 1e-9, 'motor');
    for (const [k, v] of Object.entries(r)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} is ${v}`);
  });
}
check('the automatic valve never lets the flow fall below its line', () => {
  for (const valvePct of [0, 5, 10, 15, 20]) {
    const r = solve({ valvePct });
    assert.equal(r.regime, 'recycling', `${valvePct} %: ${r.regime}`);
    near(r.roomPct, K101.controlRoomPct, 0.2, 'room');
    assert.ok(r.recycleOpenPct > 0 && r.recycleOpenPct <= 100);
  }
  assert.ok(solve({ valvePct: 0 }).deliveredTph < 1e-6);
});
check('recycling costs power that delivers nothing', () => {
  const r = solve({ valvePct: 12 });
  assert.ok(r.motorKW / r.deliveredTph > 1.2 * (base.motorKW / base.deliveredTph));
});
check('closing the valve raises the pressure all the way to the edge', () => {
  let last = 0;
  for (const valvePct of [60, 50, 40, 30, 26]) {
    const r = solve({ valvePct, recycleMode: 'manual', recycleManualPct: 0 });
    assert.equal(r.surge, null, `${valvePct} %`);
    assert.ok(r.dischargeBar > last, `${valvePct} %`);
    last = r.dischargeBar;
  }
});
check('dirt, hot gas, light gas and a blocked strainer each take pressure or flow away', () => {
  for (const [name, patch] of [['dirt', { foulingPct: 60 }], ['hot', { suctionTempC: 45 }], ['light', { hydrogenPct: 6 }], ['strainer', { strainerPct: 65 }]] as const) {
    const r = solve(patch);
    assert.ok(r.deliveredTph < base.deliveredTph - 2, `${name}: ${r.deliveredTph} vs ${base.deliveredTph}`);
    assert.ok(r.roomPct < base.roomPct - 1, `${name}: closer to surge, ${r.roomPct}`);
  }
  assert.ok(solve({ foulingPct: 60 }).efficiencyPct < base.efficiencyPct - 3);
});
check('heavy cold gas overloads the motor, which trips and stops', () => {
  const r = solve({ heaviesPct: 25, suctionTempC: 5, speedRpm: 12600 });
  assert.equal(r.trip, 'overload');
  assert.equal(r.regime, 'stopped');
  assert.equal(r.speedRpm, 0);
  assert.equal(r.motorKW, 0);
});

console.log('Surge');
const EDGE: Partial<CompressorInput> = { valvePct: 12, recycleMode: 'manual', recycleManualPct: 0 };
const s = solve(EDGE);
check('with the recycle shut there is no steady point: the solver says so instead of inventing one', () => {
  assert.equal(s.regime, 'surge');
  assert.ok(s.surge && codes(s).includes('SURGE'));
  assert.equal(solve({ valvePct: 12 }).surge, null, 'the automatic valve prevents it');
});
check('the gas really turns round, and the pressure swings with it', () => {
  const c = s.surge!;
  assert.ok(c.minTph < -5 && c.maxTph > base.throughTph * 0.7, `${c.minTph} to ${c.maxTph} t/h`);
  assert.ok(c.maxBar - c.minBar > 3, `${c.minBar} to ${c.maxBar} bar`);
});
check('over one cycle the books still close: what goes forward minus what comes back is what is delivered', () => {
  within(s.throughTph, s.deliveredTph, 0.02, 'mean flow');
});
check('it beats at the rate the published theory allows', () => {
  const c = s.surge!;
  // Deep surge: 0.3 to 3 times a second in service, and slower than the duct's own note.
  assert.ok(c.hz >= 0.3 && c.hz <= 3, `${c.hz} Hz`);
  assert.ok(c.hz < c.helmholtzHz, `${c.hz} vs ${c.helmholtzHz} Hz`);
  assert.ok(c.greitzerB > 0.8, `B = ${c.greitzerB}`);
});
check('half the time step gives the same cycle', () => {
  const fine = solveCompressor({ ...BASELINE_COMPRESSOR_INPUT, ...EDGE }, { surgeSteps: 2 });
  within(fine.surge!.periodS, s.surge!.periodS, 0.01, 'period');
  within(fine.surge!.minTph, s.surge!.minTph, 0.02, 'deepest reverse flow');
});
check('a smaller volume behind the machine beats faster and is less fierce by Greitzer’s number', () => {
  const small = solveCompressor({ ...BASELINE_COMPRESSOR_INPUT, ...EDGE }, { plenumM3: K101.plenumM3 * 0.6 });
  assert.ok(small.surge!.hz > s.surge!.hz * 1.1);
  assert.ok(small.surge!.greitzerB < s.surge!.greitzerB);
});
check('a high pipeline, a slow shaft and light gas each cause surge with nobody touching the valve', () => {
  const armed = { recycleMode: 'manual', recycleManualPct: 0 } as const;
  for (const patch of [{ linePressureBar: 79 }, { speedRpm: 10800 }, { hydrogenPct: 20 }]) assert.equal(solve({ ...armed, ...patch }).regime, 'surge', JSON.stringify(patch));
});
check('every setting of every control gives a finite answer, and surge always has a cycle', () => {
  for (const [key, [lo, hi]] of Object.entries(COMPRESSOR_INPUT_LIMITS)) {
    for (let i = 0; i <= 12; i++) {
      for (const recycleMode of ['auto', 'manual'] as const) {
        for (const valvePct of [8, 60]) {
          const r = solve({ recycleMode, valvePct, [key]: lo + ((hi - lo) * i) / 12 });
          for (const [k, v] of Object.entries(r)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${key}: ${k}=${v}`);
          assert.equal(r.regime === 'surge', r.surge !== null);
          if (r.surge) assert.ok(r.surge.minTph < 0 && r.surge.hz > 0.2 && r.surge.hz < 5, `${key} at ${i}: ${r.surge.minTph} t/h, ${r.surge.hz} Hz`);
        }
      }
    }
  }
});
check('fast enough for a slider', () => {
  const t0 = performance.now();
  for (let i = 0; i < 60; i++) solve({ ...EDGE, valvePct: i });
  const ms = (performance.now() - t0) / 60;
  assert.ok(ms < 8, `${ms.toFixed(2)} ms per solve`);
});

console.log('Block, 3D, sound and words agree');
const severity = (r: CompressorResult) => COMPRESSOR_MACHINE_BLOCK.evaluateFailures(r).severity;
check('registered, and every preset really trips or damages', () => {
  assert.equal(getMachineBlock('compressor'), COMPRESSOR_MACHINE_BLOCK);
  assert.equal(severity(base), 'normal');
  assert.deepEqual(
    Object.fromEntries(COMPRESSOR_MACHINE_BLOCK.stressPresets.map((p) => [p.id, severity(solve(p.patch as Partial<CompressorInput>))])),
    { surge: 'damage', blocked_strainer: 'damage', stonewall: 'damage', overload: 'trip' },
  );
});
check('its ports carry a whole gas stream and join a machine on either side', () => {
  const { suction, discharge } = base.streams;
  near(suction.kgH, discharge.kgH, 1, 'what goes in comes out');
  assert.deepEqual(suction.molFractions, discharge.molFractions);
  assert.ok(discharge.bar > 1.9 * suction.bar && discharge.tempC === K101.coolerOutC);
  // Two in a row: a second one takes the gas of the first through its ports, by type and by content.
  const pack = { id: 'two', name: 'Two in a row', industry: 'natural gas', description: '', units: [{ id: 'A', blockSlug: 'compressor', label: 'A' }, { id: 'B', blockSlug: 'compressor', label: 'B' }], connections: [{ id: 'S', fromUnit: 'A', fromPort: 'discharge_gas_out', toUnit: 'B', toPort: 'suction_gas_in', kind: 'material' as const }] };
  assert.deepEqual(validatePlantPackGraph(pack, getMachineBlock), { ok: true, errors: [] });
  // Gas straight from another machine: pure hydrogen is hardly squeezed at all by these wheels.
  const h2 = solveCompressor({ ...BASELINE_COMPRESSOR_INPUT, linePressureBar: 48 }, { gas: mixture({ H2: 1 }) });
  near(h2.gasMw, 2.016, 1e-9, 'the gas it was given');
  assert.ok(h2.edgeBar / h2.suctionBar < 1.12, `${h2.edgeBar / h2.suctionBar}`);
});
check('sound: a whine that follows speed, one blow per beat in surge, silence after a trip', () => {
  const heard = (r: CompressorResult) => universalChannelsToPhysicsAudio(COMPRESSOR_MACHINE_BLOCK.toAcousticChannels(r));
  const [a, slow, bang, dead] = [heard(base), heard(solve({ speedRpm: 9600 })), heard(s), heard(solve({ heaviesPct: 25, suctionTempC: 5, speedRpm: 12600 }))];
  near(slow.whineHz / a.whineHz, 0.8, 1e-6, 'pitch');
  assert.ok(a.thumpGain === 0 && a.whineGain > 0.05 && a.alertLevel === 'calm');
  near(bang.thumpRateHz, s.surge!.hz, 1e-9, 'one blow per beat');
  assert.ok(bang.thumpGain > 0.25 && bang.thumpGain <= 0.34 && bang.alertLevel === 'alarm');
  assert.ok(dead.whineGain === 0 && dead.motorHumGain === 0 && dead.thumpGain === 0);
});
check('block parts and views are exactly the lab parts and views', () => {
  assert.deepEqual([...COMPRESSOR_MACHINE_BLOCK.partIds].sort(), buildCompressorSpatialTargets().map((t) => t.id).sort());
  assert.deepEqual([...COMPRESSOR_MACHINE_BLOCK.cameraPresets], getCompressorPresets().map((p) => p.id));
});
const PARTS = new Set(COMPRESSOR_MACHINE_BLOCK.partIds);
const SOURCES = new Set(provenanceJson.entries.map((e) => e.id));
const VIEWS = new Map(getCompressorPresets().map((p) => [p.id, p]));
check('every part has a record with a real view, real sources and live values', () => {
  assert.deepEqual(componentsJson.components.map((c) => c.id).sort(), [...PARTS].sort());
  for (const c of componentsJson.components) {
    assert.ok(VIEWS.has(c.cameraPreset), `${c.id}: ${c.cameraPreset}`);
    assert.ok(c.provenanceIds.length > 0 && c.provenanceIds.every((p) => SOURCES.has(p)), `${c.id}: sources`);
    for (const r of [base, s]) for (const v of getCompressorComponent(c.id, r)!.live) assert.doesNotMatch(v.value, /NaN|undefined|Infinity/, `${c.id}: ${v.label}`);
  }
});
check('Gibbs can point at its parts, play its stops, and holds still while the story is paused', () => {
  const gibbs = getUniversalGibbsHandler('compressor')!;
  const run = (name: string, args: Record<string, unknown>, paused = false) => {
    const actions: unknown[] = [];
    const input = { ...COMPRESSOR_MACHINE_BLOCK.baselineInput };
    const out = gibbs.executeTool(name, args, { workingInput: input, baselineInput: input, allowTryTools: true, autopsyLocked: false, paused }, (e) => actions.push(e));
    return { out, actions };
  };
  assert.equal(run('point_and_pin', { partId: 'recycle_valve', readouts: ['recycle'] }).actions.length, 1);
  assert.equal(run('play_overview_stop', { stopId: 'stop_03_wheels' }).actions.length, 1);
  assert.equal(run('run_stress_test', { presetId: 'surge' }).actions.length, 1);
  assert.equal(run('run_stress_test', { presetId: 'surge' }, true).out.refused, true);
});
check('teardown moves the parts it takes off and leaves the rest', () => {
  const at = (e: number) => new Map(buildCompressorSpatialTargets({ explode: e }).map((t) => [t.id, t.anchor]));
  const [a, b] = [at(0), at(1)];
  for (const id of ['casing', 'impellers', 'shaft', 'diffusers', 'volute', 'seals', 'bearings']) assert.notDeepEqual(a.get(id), b.get(id), id);
  assert.deepEqual(a.get('motor'), b.get('motor'));
});
check('the 3D reads the solver, surge beat and all', () => {
  const x = resultToCompressor3dState(s);
  assert.ok(x.beat && Math.min(...x.beat.flow) < -0.2 && Math.max(...x.beat.flow) > 0.95 && x.beat.periodS === s.surge!.periodS);
  assert.equal(resultToCompressor3dState(base).beat, null);
});
check('the chart’s curve goes through the machine’s own point and peaks at the edge', () => {
  const curve = pressureCurve(BASELINE_COMPRESSOR_INPUT, 60);
  const peak = curve.reduce((a, b) => (b.bar > a.bar ? b : a));
  within(peak.m3h, base.surgeM3h, 0.03, 'peak flow');
  within(peak.bar, base.edgeBar, 0.01, 'peak pressure');
  const nearest = curve.reduce((a, b) => (Math.abs(b.m3h - base.inletM3h) < Math.abs(a.m3h - base.inletM3h) ? b : a));
  within(nearest.bar, base.dischargeBar, 0.02, 'pressure at today’s flow');
});

// ---------------------------------------------------------------- what the lab teaches

const digitsOf = (...results: CompressorResult[]) => results.flatMap((r) => Object.values(READ).map((read) => read(r)));
/** Words a person would say: no drawing tag, no abbreviation but MW, nothing broken, no long dash. */
function plain(text: string, where: string) {
  assert.ok(text.trim().length > 0, `${where}: empty`);
  assert.equal(plainNameProblem(text.replace(/\bMW\b/g, 'megawatts')), null, `${where}: "${text}"`);
  assert.doesNotMatch(text, /NaN|undefined|Infinity|null|never times|—/, `${where}: "${text}"`);
}
/** Every number in the text is one the solver gives, matched whole. */
function typedNumbers(text: string, allowed: string[]): string[] {
  const known = [...new Set(allowed)].filter((t) => /\d/.test(t)).sort((a, b) => b.length - a.length);
  const whole = known.map((t) => `(?<![\\d.,])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d]|[.,]\\d)`);
  return text.replace(new RegExp(whole.join('|') || '(?!)', 'g'), ' ').match(/\d[\d,.]*/g) ?? [];
}
const onlyRealNumbers = (text: string, allowed: string[], where: string) => assert.deepEqual(typedNumbers(text, allowed), [], `${where}: numbers the solver does not give, in "${text}"`);
const inRange = (patch: Partial<CompressorInput>, where: string) => assert.ok(CompressorBlockInputSchema.safeParse({ ...BASELINE_COMPRESSOR_INPUT, ...patch }).success, `${where}: control out of range`);
check('the number check catches a typed number, even one that ends like a real one', () => {
  assert.deepEqual(typedNumbers('It passes 157 bar.', ['57 bar', '7 bar']), ['157']);
});

console.log('Episodes');
interface Seen { r: CompressorResult; input: CompressorInput }
/** What each step says, checked. A step without a line here fails. */
const SAYS: Record<string, (x: Seen) => boolean> = {
  'ep1_slower/beat_01_idea': ({ r }) => r.motorKW > 5000 && r.warnings.length === 0,
  'ep1_slower/beat_02_nothing': ({ r, input }) => Math.abs(input.speedRpm / 12000 - 0.9) < 1e-9 && r.deliveredTph === 0 && 1 - 0.9 ** 2 > 0.18 && r.edgeBar < input.linePressureBar + 1.5,
  'ep1_slower/beat_03_circle': ({ r }) => r.recycleTph > 100 && r.recycleOpenPct > 50 && r.motorKW > 0.6 * base.motorKW,
  'ep1_slower/beat_04_half': ({ r, input }) => input.speedRpm === 11400 && r.deliveredTph > 0.8 * base.deliveredTph && r.motorKW < 0.85 * base.motorKW && r.recycleTph === 0,
  'ep1_slower/beat_05_beat_it': ({ r, input }) => r.dischargeBar - input.linePressureBar > 0 && r.dischargeBar - input.linePressureBar < 6,
  'ep2_circle/beat_01_night': ({ r }) => r.deliveredTph < 0.45 * base.deliveredTph && r.deliveredTph * (1000 / 3600) < 0.7 * (r.surgeM3h / 3600) * r.suctionRho,
  'ep2_circle/beat_02_opens': ({ r }) => r.regime === 'recycling' && Math.abs(r.roomPct - K101.controlRoomPct) < 0.5,
  // Squeezed again without the cooler, the same gas would come out hotter.
  'ep2_circle/beat_03_cool': ({ r, input }) => r.dischargeTempC > K101.coolerOutC + 30 && solveCompressor({ ...input, suctionTempC: 60 }).dischargeTempC > r.dischargeTempC + 10,
  'ep2_circle/beat_04_bill': ({ r }) => r.motorKW > 0.9 * base.motorKW && r.motorKW < base.motorKW,
  'ep2_circle/beat_05_distance': ({ r, input }) => Math.round(r.roomPct) === 10 && solveCompressor({ ...input, speedRpm: 11300, valvePct: 20 }).motorKW < 0.88 * r.motorKW && Math.abs(solveCompressor({ ...input, speedRpm: 11300, valvePct: 20 }).deliveredTph / r.deliveredTph - 1) < 0.1,
  'ep3_feather/beat_01_throw': ({ r }) => r.gasMw / 28.96 > 0.6 && r.gasMw / 28.96 < 0.66,
  'ep3_feather/beat_02_blend': ({ r, input }) => r.deliveredTph < base.deliveredTph - 20 && input.speedRpm === 12000 && severity(r) === 'normal',
  // Thrown just as hard: the push per kilo has not dropped. The pressure has.
  'ep3_feather/beat_03_gone': ({ r, input }) => r.deliveredTph === 0 && r.headKJkg >= base.headKJkg && r.dischargeBar < input.linePressureBar,
  'ep3_feather/beat_04_flat_out': ({ r, input }) => input.speedRpm === COMPRESSOR_INPUT_LIMITS.speedRpm[1] && r.deliveredTph > 80 && solveCompressor({ ...input, hydrogenPct: 30 }).deliveredTph === 0,
  'ep3_feather/beat_05_ask': ({ r, input }) => input.foulingPct === 0 && r.warnings.length === 0,
  'ep4_wall/beat_01_open': ({ r }) => r.roomPct > 20,
  'ep4_wall/beat_02_wall': ({ r, input }) => r.regime === 'stonewall' && r.deliveredTph / solveCompressor({ ...input, valvePct: 60 }).deliveredTph < 1.03 && r.motorLoadPct < 95 && r.throughTph > base.throughTph + 20,
  'ep4_wall/beat_03_sound': ({ r }) => r.inletM3h > 0.9 * r.chokeM3h,
  'ep4_wall/beat_04_price': ({ r }) => r.dischargeBar < base.dischargeBar - 15 && r.motorKW > 0.95 * base.motorKW && r.efficiencyPct < 60 && severity(r) === 'damage',
  'ep4_wall/beat_05_between': ({ r }) => r.regime === 'stable' && severity(r) === 'normal' && r.dischargeBar > 58,
};
check('four episodes, each titled as a question, with real parts, views and sources', () => {
  assert.equal(COMPRESSOR_GUIDE.chapters.length, 4);
  COMPRESSOR_GUIDE.chapters.forEach((ch, i) => {
    assert.equal(ch.id, COMPRESSOR_GUIDE.scripts[i].id);
    assert.match(ch.title, /^(Why|What|How) .+\?$/, ch.id);
    assert.ok(PARTS.has(ch.targetPartId) && VIEWS.has(ch.cameraPreset), ch.id);
    assert.ok(ch.provenanceIds.length > 0 && ch.provenanceIds.every((p) => SOURCES.has(p)), `${ch.id}: sources`);
    assert.deepEqual(ch.suggestedInput, {});
    for (const t of [ch.title, ch.tagline, ch.narrative, ...ch.keyTakeaways]) {
      plain(t, ch.id);
      onlyRealNumbers(t, [], ch.id);
    }
  });
});
const spoken = new Set<string>();
for (const script of COMPRESSOR_GUIDE.scripts) {
  check(`"${script.title}" says only what the solver does`, () => {
    let input = { ...BASELINE_COMPRESSOR_INPUT };
    let prev: CompressorResult | null = null;
    let seconds = 0;
    assert.deepEqual({ ...BASELINE_COMPRESSOR_INPUT, ...script.beats[0].inputPatch, valvePct: 60 }, BASELINE_COMPRESSOR_INPUT);
    assert.deepEqual(Object.keys(script.beats[0].inputPatch!).sort(), Object.keys(BASELINE_COMPRESSOR_INPUT).sort(), 'the first step must reset every control');
    for (const beat of script.beats) {
      const at = `${script.id}/${beat.id}`;
      input = { ...input, ...beat.inputPatch };
      inRange(input, at);
      const r = solveCompressor(input);
      const text = beat.buildNarration({ result: r, prevResult: prev });
      plain(text, at);
      onlyRealNumbers(text, digitsOf(r, base), at);
      assert.ok(text.length > 80 && text.length <= 330, `${at}: ${text.length} characters`);
      assert.ok(SAYS[at], `${at}: nothing proves this step`);
      assert.ok(SAYS[at]({ r, input }), `${at}: not true of the solver`);
      spoken.add(at);
      assert.ok(beat.shellMode && beat.colorMode && beat.overlays?.explode !== undefined, `${at}: set shell, colour and explode`);
      const target = buildCompressorSpatialTargets({ explode: beat.overlays!.explode }).find((t) => t.id === beat.targetPartId);
      assert.ok(target, `${at}: no part "${beat.targetPartId}"`);
      if (beat.cameraPreset) {
        const view = VIEWS.get(beat.cameraPreset)!;
        const cam = new THREE.PerspectiveCamera(view.fov ?? 40, 1.3, 0.05, 200);
        cam.position.set(...view.position);
        cam.lookAt(...view.target);
        cam.updateMatrixWorld();
        const p = new THREE.Vector3(...target!.anchor).project(cam);
        assert.ok(Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95 && p.z < 1, `${at}: ${beat.targetPartId} is out of sight (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
      }
      seconds += splitIntoNetflixCues(text).at(-1)!.endSec;
      prev = r;
    }
    const chapter = COMPRESSOR_GUIDE.chapters.find((c) => c.id === script.id)!;
    const [, sec, steps] = chapter.durationHint.match(/^~(\d+) sec · (\d+) steps$/)!;
    assert.equal(Number(steps), script.beats.length);
    assert.ok(Math.abs(Number(sec) - seconds) < 12, `${script.id}: the card says ${sec} s, the captions take ${seconds.toFixed(0)} s`);
  });
}
check('no proof is left over from a step that has gone', () => assert.deepEqual(Object.keys(SAYS).sort(), [...spoken].sort()));

console.log('Fault cases');
/** What each slider is called on the workbench. */
const bench = fs.readFileSync('src/components/compressor/CompressorWorkbench.tsx', 'utf8');
const sliderName = new Map([...bench.matchAll(/slider\('(\w+)', '([^']+)'/g)].map((m) => [m[1], m[2]]));
check('six cases, one culprit each, and not always in the same place', () => {
  assert.equal(COMPRESSOR_FAULT_CASES.length, 6);
  for (const c of COMPRESSOR_FAULT_CASES) {
    assert.equal(c.suspects.filter((x) => x.correct).length, 1, c.id);
    assert.ok(c.provenanceIds.length > 0 && c.provenanceIds.every((p) => SOURCES.has(p)), `${c.id}: sources`);
  }
  assert.equal(new Set(COMPRESSOR_FAULT_CASES.map((c) => c.suspects.findIndex((x) => x.correct))).size, 3);
});
for (const c of COMPRESSOR_FAULT_CASES) {
  check(`"${c.title}": the words, the way out of each wrong suspect, and the repair`, () => {
    const seen = solve(c.faultyInput);
    const texts = [
      c.title, c.headline, c.summary(seen, base), c.diagnosis(seen, base), c.fix(seen, base), ...Object.values(c.finds).map((f) => f(seen, base)),
      ...c.suspects.flatMap((x) => (x.correct ? [x.label] : [x.label, x.says(seen, base)])),
    ];
    for (const t of texts) {
      plain(t, c.id);
      onlyRealNumbers(t, digitsOf(seen, base), c.id);
    }
    for (const x of c.suspects) {
      if (x.correct) continue;
      assert.ok(x.holds(seen, base), `${x.id}: the readings do not rule it out`);
      assert.ok(!x.holds(solve(x.ifGuilty), base), `${x.id}: the reading looks the same if it is guilty`);
    }
    const mended = solve({ ...c.faultyInput, ...c.fixInput });
    for (const k of c.recovery) assert.ok(k.ok(mended), `after the repair, "${k.label}" reads ${k.value(mended)}`);
    assert.equal(severity(mended), 'normal', 'the repair leaves the machine healthy');
    // Speeding it up, or holding the recycle open, covers a fault and never repairs it.
    for (const cheat of [{ speedRpm: 12600 }, { recycleMode: 'manual', recycleManualPct: 50 }, { valvePct: 100 }] as Array<Partial<CompressorInput>>) {
      const r = solve({ ...c.faultyInput, ...cheat });
      assert.ok(c.recovery.some((k) => !k.ok(r)), `${JSON.stringify(cheat)} passes as a repair`);
    }
  });
}
check('every repair names the control it needs', () => {
  const labels = new Map([...sliderName, ['recycleMode', 'Recycle valve']]);
  for (const c of COMPRESSOR_FAULT_CASES) {
    const fix = c.fix(solve(c.faultyInput), base);
    for (const key of Object.keys(c.fixInput)) assert.ok(fix.includes(labels.get(key)!), `${c.id}: "${fix}" does not name "${labels.get(key)}"`);
  }
});

check('shares and sizes said in words are true too', () => {
  const night = solve({ valvePct: 12 });
  const thief = solve({ recycleMode: 'manual', recycleManualPct: 45 });
  const job = solve({ linePressureBar: 70, hydrogenPct: 5 });
  const cold = solve({ suctionTempC: 5 });
  for (const [says, holds] of [
    ['nearly the whole bill', night.motorKW > 0.88 * base.motorKW],
    ['more than half the gas goes nowhere', night.recycleTph > 0.5 * night.throughTph],
    ['the motor works as hard as ever, far too little arrives', thief.motorLoadPct >= base.motorLoadPct && thief.deliveredTph < 0.7 * base.deliveredTph],
    ['some gas only goes round before the job is done', job.recycleTph > 5 && job.deliveredTph < 0.8 * base.deliveredTph],
    ['cold gas: about the same volume', Math.abs(cold.inletM3h / base.inletM3h - 1) < 0.05],
    ['turning two hundred times a second', Math.abs(base.speedRpm / 60 - 200) < 1],
    ['surge is about once a second', Math.abs(s.surge!.hz - 1) < 0.1],
  ] as const) assert.ok(holds, says);
});

console.log('Missions');
const pct = (now: number, was: number) => Math.abs((100 * (now - was)) / was).toFixed(0);
const MISSION_NUMBERS: Record<string, (before: CompressorResult, after: CompressorResult) => string[]> = {
  'k101-cold': (a, b) => [pct(b.deliveredTph, a.deliveredTph)],
  'k101-edge': () => [],
  'k101-wash': (a, b) => [pct(b.motorKW, a.motorKW), '12,600'],
  'k101-rescue': (_, b) => [`${b.inputs.recycleManualPct} %`],
};
check('four missions, and the right answer is not always the same letter', () => {
  assert.deepEqual(COMPRESSOR_MISSIONS.map((m) => m.id), Object.keys(MISSION_NUMBERS));
  assert.equal(new Set(COMPRESSOR_MISSIONS.map((m) => m.predict.correct)).size, 3);
});
for (const m of COMPRESSOR_MISSIONS) {
  check(`"${m.title}" works out as it says`, () => {
    const start = { ...BASELINE_COMPRESSOR_INPUT, ...m.setup };
    const end = { ...start, ...m.run.target };
    inRange(start, m.id);
    inRange(end, m.id);
    assert.ok(m.verify((p) => solve({ ...m.setup, ...p })), 'the right answer is not what the solver does');
    assert.ok(!m.run.isDone(start) && m.run.isDone(end), 'done at the wrong time');
    for (const key of Object.keys(m.run.target)) assert.ok(sliderName.has(key) && m.run.instruction.includes(sliderName.get(key)!), `the instruction must name the "${sliderName.get(key)}" slider`);
    const [before, after] = [solveCompressor(start), solveCompressor(end)];
    assert.ok(m.metrics.some((k) => k.read(before).toFixed(k.digits) !== k.read(after).toFixed(k.digits)), 'no number on the card moves');
    const allowed = [...digitsOf(before, after, base), ...MISSION_NUMBERS[m.id](before, after)];
    const right = m.predict.options.find((o) => o.id === m.predict.correct)!.label;
    for (const t of [m.goal, m.predict.question, right, m.run.instruction, m.explain, m.takeaway]) onlyRealNumbers(t, allowed, m.id);
    for (const t of [m.title, m.goal, m.predict.question, m.run.instruction, m.explain, m.takeaway, ...m.predict.options.map((o) => o.label), ...m.metrics.map((k) => k.label)]) plain(t, m.id);
  });
}

console.log(`\n${passed} compressor checks passed.`);
