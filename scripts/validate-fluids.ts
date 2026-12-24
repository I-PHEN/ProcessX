/**
 * The shared fluids (src/lib/fluids) against published tables, and against the equations the labs already use.
 *
 *   bun scripts/validate-fluids.ts
 */
import assert from 'node:assert/strict';
import { satProps } from '../src/lib/boiler/steam';
import { getReactionMixtureProperties } from '../src/lib/cstr/properties';
import { SPECIES_DATA, bubbleTempC, fractions } from '../src/lib/flash/thermo';
import { FLUIDS, getFluid } from '../src/lib/fluids/registry';
import { OutOfRangeError, type FluidState } from '../src/lib/fluids/types';
import { boilingAt, region1, region2, saturationBar, saturationC, waterViscosityPaS } from '../src/lib/fluids/water';
import { getWaterProperties } from '../src/lib/heatExchanger/properties';
import { getPumpFluidProps } from '../src/lib/pump/properties';

let passed = 0;
function check(name: string, fn: () => string | void) {
  const note = fn();
  passed += 1;
  console.log(`  ✓ ${name}${note ? ` (${note})` : ''}`);
}
const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);
const rel = (a: number, b: number, tol: number, what: string) => near(a, b, tol * Math.abs(b), what);
const refuses = (fn: () => unknown, what: string) => assert.throws(fn, OutOfRangeError, `${what} must be refused`);
const water = getFluid('water');
const H2O = { H2O: 1 };

console.log('Water and steam: the equations are typed in correctly');
check('region 1 (water) reproduces IAPWS-IF97 table 5', () => {
  // K, MPa, v, h, s, cp
  for (const [t, p, v, h, s, cp] of [
    [300, 3, 0.100215168e-2, 0.115331273e3, 0.392294792, 0.417301218e1],
    [300, 80, 0.971180894e-3, 0.184142828e3, 0.368563852, 0.401008987e1],
    [500, 3, 0.1202418e-2, 0.975542239e3, 0.258041912e1, 0.465580682e1],
  ]) {
    const r = region1(t, p);
    rel(r.v, v, 1e-8, 'v'); rel(r.h, h, 1e-8, 'h'); rel(r.s, s, 1e-8, 's'); rel(r.cp, cp, 1e-8, 'cp');
  }
});
check('region 2 (steam) reproduces IAPWS-IF97 table 15', () => {
  for (const [t, p, v, h, s, cp] of [
    [300, 0.0035, 0.394913866e2, 0.254991145e4, 0.852238967e1, 0.191300162e1],
    [700, 0.0035, 0.923015898e2, 0.333568375e4, 0.101749996e2, 0.208141274e1],
    [700, 30, 0.542946619e-2, 0.263149474e4, 0.517540298e1, 0.103505092e2],
  ]) {
    const r = region2(t, p);
    rel(r.v, v, 1e-8, 'v'); rel(r.h, h, 1e-8, 'h'); rel(r.s, s, 1e-8, 's'); rel(r.cp, cp, 1e-8, 'cp');
  }
});
check('the boiling line reproduces IAPWS-IF97 tables 35 and 36', () => {
  for (const [k, mpa] of [[300, 0.353658941e-2], [500, 0.263889776e1], [600, 0.123443146e2]]) rel(saturationBar(k - 273.15) / 10, mpa, 1e-8, `p at ${k} K`);
  for (const [mpa, k] of [[0.1, 0.372755919e3], [1, 0.453035632e3], [10, 0.584149488e3]]) rel(saturationC(mpa * 10) + 273.15, k, 1e-8, `T at ${mpa} MPa`);
});
check('viscosity reproduces IAPWS 2008 table 4', () => {
  for (const [k, rho, mu] of [
    [298.15, 998, 889.7351], [298.15, 1200, 1437.649467], [373.15, 1000, 307.883622], [433.15, 1, 14.538324], [433.15, 1000, 217.685358],
    [873.15, 1, 32.619287], [873.15, 100, 35.802262], [873.15, 600, 77.430195], [1173.15, 1, 44.217245], [1173.15, 100, 47.640433], [1173.15, 400, 64.154608],
  ]) rel(waterViscosityPaS(k - 273.15, rho) * 1e6, mu, 1e-7, `viscosity at ${k} K, ${rho} kg/m3`);
});

console.log('\nWater and steam: against printed steam tables (Çengel & Boles, tables A-4 to A-7)');
check('water and steam on the boiling line, 50 to 350 °C', () => {
  // °C, kPa, hf, hg, sf, sg, vf, vg
  for (const [t, p, hf, hg, sf, sg] of [
    [50, 12.352, 209.34, 2591.3, 0.7038, 8.0748], [100, 101.42, 419.17, 2675.6, 1.3072, 7.3542], [200, 1554.9, 852.26, 2792.0, 2.3305, 6.4302],
    [300, 8587.9, 1344.8, 2749.6, 3.2548, 5.7059], [350, 16529, 1670.9, 2563.9, 3.7788, 5.2114],
  ]) {
    const f = boilingAt(p / 100, 0);
    const g = boilingAt(p / 100, 1);
    near(f.tempC, t, 0.02, `boiling point at ${p} kPa`);
    near(f.hKJkg, hf, 0.6, `hf at ${t}`); near(g.hKJkg, hg, 0.6, `hg at ${t}`);
    near(f.sKJkgK!, sf, 0.002, `sf at ${t}`); near(g.sKJkgK!, sg, 0.002, `sg at ${t}`);
  }
});
check('superheated steam, 0.1 to 300 bar and up to 600 °C', () => {
  // bar, °C, v, h, s
  for (const [p, t, v, h, s] of [
    [0.1, 100, 17.196, 2687.5, 8.4489], [10, 300, 0.25799, 3051.6, 7.1246], [30, 350, 0.09056, 3116.1, 6.745],
    [100, 500, 0.032811, 3375.1, 6.5995], [250, 600, 0.01414, 3493.5, 6.3637], [300, 600, 0.011444, 3446.7, 6.2373],
  ]) {
    const w = water.at(H2O, t, p);
    assert.equal(w.phase, 'vapour');
    rel(1 / w.rhoKgM3, v, 0.001, `v at ${p} bar ${t} °C`); near(w.hKJkg, h, 0.6, `h at ${p} bar ${t} °C`); near(w.sKJkgK!, s, 0.001, `s at ${p} bar ${t} °C`);
  }
});
check('compressed water at 100 bar and 100 °C', () => {
  const w = water.at(H2O, 100, 100);
  assert.equal(w.phase, 'liquid');
  near(w.hKJkg, 426.62, 0.6, 'h'); near(w.sKJkgK!, 1.2996, 0.001, 's'); rel(1 / w.rhoKgM3, 0.0010385, 0.001, 'v');
});

console.log('\nWater and steam: one library, no contradictions');
check('temperature comes back from enthalpy and from entropy, everywhere allowed', () => {
  let n = 0;
  for (const p of [0.01, 0.08, 1, 10, 40, 80, 150, 165, 200, 300, 600]) {
    for (let t = 5; t <= 800; t += 15) {
      let a: FluidState;
      try { a = water.at(H2O, t, p); } catch { continue; }
      const b = water.atEnthalpy(H2O, a.hKJkg, p);
      const c = water.atEntropy!(H2O, a.sKJkgK!, p);
      near(b.tempC, t, 1e-6, `T from h at ${p} bar`); near(c.tempC, t, 1e-6, `T from s at ${p} bar`);
      assert.equal(b.phase, a.phase); assert.equal(c.phase, a.phase);
      n += 1;
    }
  }
  assert.ok(n > 400);
  return `${n} states`;
});
check('half-boiled water knows it is half boiled', () => {
  for (const p of [0.08, 1, 40, 160]) {
    for (const x of [0.02, 0.5, 0.98]) {
      const a = boilingAt(p, x);
      near(water.atEnthalpy(H2O, a.hKJkg, p).vapourFrac, x, 1e-10, 'x from h');
      near(water.atEntropy!(H2O, a.sKJkgK!, p).vapourFrac, x, 1e-10, 'x from s');
      assert.equal(a.phase, 'two-phase');
    }
  }
});
check('heat, entropy and volume agree with each other (Maxwell and Gibbs)', () => {
  for (const [t, p] of [[60, 5], [250, 100], [340, 200], [150, 1], [400, 100], [600, 250]]) {
    const at = (dT: number, dP: number) => water.at(H2O, t + dT, p + dP);
    const dT = 0.01; const dP = 0.001 * p;
    const cp = (at(dT, 0).hKJkg - at(-dT, 0).hKJkg) / (2 * dT);
    rel(cp, water.at(H2O, t, p).cpKJkgK!, 1e-5, 'cp is the slope of h');
    const dhdp = (at(0, dP).hKJkg - at(0, -dP).hKJkg) / (2 * dP);
    const dsdp = (at(0, dP).sKJkgK! - at(0, -dP).sKJkgK!) / (2 * dP);
    // dh = T ds + v dp, with 1 bar m3 = 100 kJ
    near(dhdp - (t + 273.15) * dsdp, 100 / at(0, 0).rhoKgM3, 2e-4 * (100 / at(0, 0).rhoKgM3) + 1e-6, 'dh = T ds + v dp');
  }
});
check('the boiler lab\'s own steam equations agree, though they are a different formulation', () => {
  let worstH = 0; let worstP = 0; let worstRho = 0;
  for (let t = 5; t <= 350; t += 5) {
    const lab = satProps(t);
    const f = boilingAt(saturationBar(t), 0); const g = boilingAt(saturationBar(t), 1);
    worstP = Math.max(worstP, Math.abs(lab.pBar / saturationBar(t) - 1));
    worstH = Math.max(worstH, Math.abs(lab.hf - f.hKJkg), Math.abs(lab.hg - g.hKJkg));
    worstRho = Math.max(worstRho, Math.abs(lab.rhoF / f.rhoKgM3 - 1), Math.abs(lab.rhoG / g.rhoKgM3 - 1));
  }
  assert.ok(worstP < 1e-3 && worstH < 2 && worstRho < 5e-3, `p ${worstP}, h ${worstH} kJ/kg, density ${worstRho}`);
  return `pressure within ${(100 * worstP).toFixed(3)} %, enthalpy ${worstH.toFixed(2)} kJ/kg, density ${(100 * worstRho).toFixed(2)} %`;
});
check('the water fits inside the cooler and pump labs agree with it', () => {
  let cp = 0; let rho = 0; let mu = 0; let hotPumpCp = 0;
  for (let t = 5; t <= 95; t += 5) {
    const w = water.at(H2O, t, 3.5);
    const cooler = getWaterProperties(t); const pump = getPumpFluidProps(t);
    const cpErr = (lab: { cpJKgK: number }) => Math.abs(lab.cpJKgK / 1000 / w.cpKJkgK! - 1);
    cp = Math.max(cp, cpErr(cooler), t <= 50 ? cpErr(pump) : 0);
    if (t > 50) hotPumpCp = Math.max(hotPumpCp, cpErr(pump));
    for (const lab of [cooler, pump]) {
      rho = Math.max(rho, Math.abs(lab.rhoKgM3 / w.rhoKgM3 - 1));
      mu = Math.max(mu, Math.abs(lab.muPaS / w.muPaS! - 1));
    }
  }
  assert.ok(cp < 0.005 && rho < 0.005 && mu < 0.02, `cp ${cp}, density ${rho}, viscosity ${mu}`);
  return `heat capacity within ${(100 * cp).toFixed(2)} %, density ${(100 * rho).toFixed(2)} %, viscosity ${(100 * mu).toFixed(1)} %; known fault, not ours to change: the pump lab's heat capacity is ${(100 * hotPumpCp).toFixed(1)} % high near boiling`;
});
check('it refuses what it cannot know, in words', () => {
  refuses(() => water.at(H2O, -5, 1), 'ice');
  refuses(() => water.at(H2O, 900, 10), '900 °C');
  refuses(() => water.at(H2O, 20, 1200), '1200 bar');
  refuses(() => water.at(H2O, 380, 250), 'dense steam near the critical point');
  refuses(() => water.atEnthalpy(H2O, 2000, 250), 'an enthalpy inside that region');
  refuses(() => water.at({ H2O: 1, PO: 0.1 }, 20, 1), 'water with something else in it');
  refuses(() => water.at(H2O, Number.NaN, 1), 'a temperature that is not a number');
  assert.throws(() => water.at(H2O, 380, 250), /critical/);
});

console.log('\nThe propylene glycol mixture (what R-100, V-102 and T-101 use today)');
const po = getFluid('po-hydrolysis');
const S2 = { PO: 10, CH3OH: 80, H2O: 250, PG: 72 };
check('boiling points are the drum\'s, and density and viscosity the reactor\'s', () => {
  const z = fractions({ po: 10, meoh: 80, h2o: 250, pg: 72 });
  for (const p of [0.15, 0.32, 1, 2]) near(po.bubbleTempC!(S2, p), bubbleTempC(z, p), 1e-9, `bubble point at ${p} bar`);
  const s = po.at(S2, 50, 2);
  const lab = getReactionMixtureProperties(50, 72 / 82);
  near(s.rhoKgM3, lab.rhoKgM3, 1e-9, 'density'); near(s.muPaS!, lab.muPaS, 1e-15, 'viscosity');
});
check('temperature comes back from enthalpy, through boiling', () => {
  for (const p of [0.15, 1]) for (const t of [20, 40, 60, 75, 85, 95, 120, 150]) {
    const a = po.at(S2, t, p);
    near(po.atEnthalpy(S2, a.hKJkg, p).tempC, t, 1e-6, `T from h at ${p} bar`);
  }
});
check('methanol in water boils where Perry\'s Handbook says, within 5 °C', () => {
  let worst = 0;
  // mole fraction methanol, bubble point at 1.013 bar
  for (const [x, t] of [[0.1, 87.7], [0.2, 81.7], [0.3, 78], [0.5, 73.1], [0.7, 69.3]]) worst = Math.max(worst, Math.abs(po.bubbleTempC!({ CH3OH: x, H2O: 1 - x }, 1.01325) - t));
  assert.ok(worst < 5, `off by ${worst}`);
  return `worst ${worst.toFixed(1)} °C: teaching grade`;
});
check('it refuses 200 °C and 20 bar', () => { refuses(() => po.at(S2, 200, 1), '200 °C'); refuses(() => po.at(S2, 50, 20), '20 bar'); });

console.log('\nBenzene and toluene (what the column lab uses today)');
const bt = getFluid('benzene-toluene');
check('boiling points and heat of boiling match published values', () => {
  // NIST WebBook: 80.1 °C and 30.72 kJ/mol; 110.6 °C and 33.18 kJ/mol
  for (const [n, mw, t, l] of [[{ C6H6: 1 }, 78.114, 80.1, 30.72], [{ C7H8: 1 }, 92.141, 110.6, 33.18]] as const) {
    near(bt.bubbleTempC!(n, 1.01325), t, 1, 'boiling point');
    const lam = ((bt.atBoiling!(n, 1.01325, 1).hKJkg - bt.atBoiling!(n, 1.01325, 0).hKJkg) * mw) / 1000;
    rel(lam, l, 0.03, 'heat of boiling');
  }
});
check('a half and half mixture boils at 92 °C and stops at 98 to 99 °C', () => {
  near(bt.bubbleTempC!({ C6H6: 1, C7H8: 1 }, 1.01325), 92.1, 0.8, 'bubble point');
  near(bt.dewTempC!({ C6H6: 1, C7H8: 1 }, 1.01325), 98.6, 0.8, 'dew point');
});
check('temperature comes back from enthalpy, through boiling', () => {
  for (const t of [30, 80, 94, 97, 120, 180]) {
    const a = bt.at({ C6H6: 1, C7H8: 1 }, t, 1.01325);
    near(bt.atEnthalpy({ C6H6: 1, C7H8: 1 }, a.hKJkg, 1.01325).tempC, t, 1e-5, 'T from h');
  }
});

console.log('\nThe registry');
check('every fluid says its range, its sources and its zero', () => {
  for (const f of FLUIDS) assert.ok(f.sources.length > 0 && f.range.note.length > 10 && f.zero.length > 5 && Object.keys(f.species).length > 0, f.id);
  assert.throws(() => getFluid('mercury'), /mercury/);
});
check('fluids that share a species agree on its molar mass', () => {
  const seen = new Map<string, number>();
  for (const f of FLUIDS) for (const [id, sp] of Object.entries(f.species)) {
    if (seen.has(id)) rel(sp.mw, seen.get(id)!, 1e-4, `${id} in ${f.id}`);
    seen.set(id, sp.mw);
  }
  near(SPECIES_DATA.po.mw + SPECIES_DATA.h2o.mw, SPECIES_DATA.pg.mw, 1e-9, 'PO + water = PG');
});
check('water is fast enough for a live slider', () => {
  for (let i = 0; i < 3000; i++) water.atEnthalpy(H2O, 100 + i, 40);
  const t0 = performance.now();
  for (let i = 0; i < 3000; i++) water.atEnthalpy(H2O, 100 + i, 40);
  const us = (1000 * (performance.now() - t0)) / 3000;
  assert.ok(us < 250, `${us.toFixed(1)} µs each`);
  return `${us.toFixed(1)} µs each`;
});

console.log(`\nFluids: ${passed} checks passed.`);
