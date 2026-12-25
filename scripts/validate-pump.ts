/**
 * Physics checks for the P-100 pump solver (src/lib/pump/solver.ts): the operating point balances,
 * the affinity laws hold, the energy books close, and every fault moves the pump the way a pump
 * engineer would expect.
 *
 *   bun scripts/validate-pump.ts
 */

import assert from 'node:assert/strict';
import { getPumpFluidProps, waterSaturationTempC, waterVapourPressureKPa } from '../src/lib/pump/properties';
import autopsyJson from '../src/data/pump/autopsy-cases.json';
import componentsJson from '../src/data/pump/components.json';
import provenanceJson from '../src/data/pump/provenance.json';
import { checkPumpRecovery } from '../src/lib/pump/compare';
import {
  BASELINE_PUMP_INPUT,
  type PumpAutopsyCatalog,
  type PumpComponentsCatalog,
  type PumpInput,
  type PumpProvenanceCatalog,
} from '../src/lib/pump/schema';
import {
  darcyFriction,
  equalPercentage,
  PUMP_FEED_TARGET_M3H,
  solvePump,
  solvePumpFlow,
} from '../src/lib/pump/solver';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const solve = (patch: Partial<PumpInput> = {}) => solvePump({ ...BASELINE_PUMP_INPUT, ...patch });
const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(4)} vs ${b.toFixed(4)} (±${tol})`);
const G = 9.80665;

check('water properties match steam tables', () => {
  near(getPumpFluidProps(20).rhoKgM3, 998.2, 0.3, 'ρ at 20 °C');
  near(getPumpFluidProps(80).rhoKgM3, 971.8, 0.5, 'ρ at 80 °C');
  near(getPumpFluidProps(20).muPaS * 1000, 1.002, 0.02, 'μ at 20 °C (mPa·s)');
  near(waterVapourPressureKPa(20), 2.339, 0.03, 'Pv at 20 °C');
  near(waterVapourPressureKPa(80), 47.39, 0.4, 'Pv at 80 °C');
  near(waterSaturationTempC(101.325), 100, 0.15, 'boiling point at 1 atm');
});

check('friction factor and valve trim behave', () => {
  near(darcyFriction(1000, 1e-4), 0.064, 1e-6, 'laminar 64/Re');
  // Swamee–Jain against a converged Colebrook–White solution.
  const rel = 4.5e-5 / 0.0525;
  let f = 0.02;
  for (let k = 0; k < 50; k++) f = (-2 * Math.log10(rel / 3.7 + 2.51 / (1e5 * Math.sqrt(f)))) ** -2;
  near(darcyFriction(1e5, rel), f, 0.01 * f, 'Swamee–Jain within 1 % of Colebrook');
  assert.equal(equalPercentage(0), 0);
  near(equalPercentage(1), 1, 1e-12, 'full open');
  assert.ok(equalPercentage(0.5) < 0.2, 'equal percentage gives little flow at half travel');
});

check('design point: 4 L/s to R-100, inside the preferred operating region, no warnings', () => {
  const r = solve();
  near(r.flowM3h, PUMP_FEED_TARGET_M3H, 0.5, 'feed flow');
  assert.equal(r.region, 'por');
  assert.equal(r.cavitation, 'none');
  assert.equal(r.warnings.length, 0, r.warnings.map((w) => w.code).join(','));
  assert.equal(r.vibrationZone, 'A');
});

check('operating point sits where the pump curve meets the system curve', () => {
  for (const patch of [{}, { valveOpeningPct: 100 }, { pumpsRunning: 2 as const }, { speedRpm: 2400 }]) {
    const r = solve(patch);
    // Interpolate both curves at the solved flow.
    const pts = r.curves;
    let k = 1;
    while (k < pts.length - 1 && pts[k].q < r.flowM3h) k++;
    const a = pts[k - 1];
    const b = pts[k];
    const t = (r.flowM3h - a.q) / (b.q - a.q);
    const pumpH = a.head + (b.head - a.head) * t;
    const sysH = a.system + (b.system - a.system) * t;
    near(pumpH, sysH, 0.6, `curves cross at the operating point (${JSON.stringify(patch)})`);
  }
});

check('energy books close: hydraulic power = ρ·g·Q·H and efficiency = hydraulic / shaft', () => {
  const r = solve();
  near(r.hydraulicPowerKW, (r.rhoKgM3 * G * (r.flowM3h / 3600) * r.headM) / 1000, 1e-9, 'P_hyd');
  near(r.efficiencyPct, (100 * r.hydraulicPowerKW) / r.shaftPowerKW, 1e-9, 'η');
  assert.ok(r.electricalPowerKW > r.shaftPowerKW, 'the motor and VFD add losses');
});

check('efficiency peaks at the best efficiency point', () => {
  const r = solve({ valveOpeningPct: 100 });
  let best = r.curves[0];
  for (const p of r.curves) if (p.efficiencyPct > best.efficiencyPct) best = p;
  near(best.q, r.bepFlowM3h, 1.2, 'flow at peak efficiency');
  near(best.efficiencyPct, 64, 1.0, 'peak efficiency');
});

check('affinity laws: shut-off head scales with N² and D², BEP flow with N·D', () => {
  const base = solve({ valveOpeningPct: 0 });
  const slow = solve({ valveOpeningPct: 0, speedRpm: 2360 });
  near(slow.shutoffHeadM / base.shutoffHeadM, (2360 / 2950) ** 2, 0.002, 'H ∝ N²');
  near(slow.bepFlowM3h / base.bepFlowM3h, 2360 / 2950, 1e-6, 'Q ∝ N');
  const trimmed = solve({ valveOpeningPct: 0, impellerDiaMm: 180 });
  near(trimmed.shutoffHeadM / base.shutoffHeadM, (180 / 209) ** 2, 0.002, 'H ∝ D²');
  assert.ok(trimmed.bepHeadM < base.bepHeadM);
});

check('closing FV-100 walks the pump back up its curve and finally deadheads it', () => {
  let last = Infinity;
  for (const open of [100, 80, 63, 45, 30, 15]) {
    const q = solve({ valveOpeningPct: open }).flowM3h;
    assert.ok(q < last, `flow falls as FV-100 closes (${open} %)`);
    last = q;
  }
  const shut = solve({ valveOpeningPct: 0 });
  assert.equal(shut.flowM3h, 0);
  assert.equal(shut.region, 'deadhead');
  assert.ok(shut.warnings.some((w) => w.code === 'DEADHEAD'));
  assert.ok(shut.deadheadHeatingCPerMin > 1 && shut.deadheadHeatingCPerMin < 15, 'heats a few °C a minute');
  assert.ok(shut.deadheadMinutesToFlash !== null && shut.deadheadMinutesToFlash > 5);
  assert.ok(solve({ valveOpeningPct: 20 }).warnings.some((w) => w.code === 'BELOW_MCSF'));
});

check('NPSH available: P/ρg + level − friction − Pv/ρg', () => {
  const r = solve();
  const props = getPumpFluidProps(20);
  const expected = ((101.3 - props.vapourPressureKPa) * 1000) / (props.rhoKgM3 * G) + 2.5 - r.suctionFrictionM;
  near(r.npshaM, expected, 1e-9, 'NPSHa');
});

check('hot liquid on a suction lift cavitates, and loses head and flow', () => {
  const cold = solve({ tankLevelM: -4 });
  const hot = solve({ tankLevelM: -4, liquidTempC: 80 });
  assert.ok(hot.npshaM < cold.npshaM - 4, 'vapour pressure eats NPSHa');
  assert.ok(hot.cavitation === 'cavitating' || hot.cavitation === 'breakdown', hot.cavitation);
  assert.ok(hot.flowM3h < cold.flowM3h);
  assert.ok(hot.warnings.some((w) => w.code === 'CAVITATION'));
  assert.ok(hot.vibrationMmS > cold.vibrationMmS + 1.5, 'cavitation shakes the pump');
  const boiling = solve({ tankLevelM: -3, liquidTempC: 90 });
  assert.equal(boiling.flowM3h, 0, 'near-boiling water cannot be lifted at all');
});

check('a blocked strainer or a throttled suction valve only robs NPSH; FV-100 sets flow', () => {
  const clean = solve();
  const blocked = solve({ strainerBlockagePct: 90 });
  const throttled = solve({ suctionValveOpeningPct: 15 });
  assert.ok(blocked.npshaM < clean.npshaM - 2 && throttled.npshaM < clean.npshaM - 1);
  assert.ok(Math.abs(blocked.flowM3h - clean.flowM3h) < 1.5, 'little flow change while NPSH holds');
  const hotBlocked = solve({ strainerBlockagePct: 95, liquidTempC: 70 });
  assert.ok(hotBlocked.cavitation !== 'none', 'but with warm liquid it tips into cavitation');
});

check('worn wear rings leak: same speed, less head, lower efficiency, more power', () => {
  const healthy = solve();
  const worn = solve({ wearRingClearanceMm: 1.2 });
  assert.ok(worn.extraLeakageM3h > 1.5 && worn.extraLeakageM3h < 5);
  assert.ok(worn.efficiencyPct < healthy.efficiencyPct - 5);
  assert.ok(worn.shaftPowerKW > healthy.shaftPowerKW);
  assert.ok(worn.efficiencyLossPts > 5);
});

check('entrained gas degrades head, and past ~8 % the pump gas-locks', () => {
  const g5 = solve({ gasVolPct: 5 });
  assert.ok(g5.gasHeadDrop > 0.15 && g5.gasHeadDrop < 0.4);
  assert.ok(g5.flowM3h < solve().flowM3h - 2);
  const g9 = solve({ gasVolPct: 9 });
  assert.ok(g9.warnings.some((w) => w.code === 'GAS_LOCK'));
  assert.equal(g9.flowM3h, 0);
});

check('reverse rotation: still pumps a little, at well under half the flow and efficiency', () => {
  const fwd = solve();
  const rev = solve({ reverseRotation: true });
  assert.ok(rev.flowM3h > 0 && rev.flowM3h < 0.6 * fwd.flowM3h);
  assert.ok(rev.efficiencyPct < 0.6 * fwd.efficiencyPct);
  assert.ok(rev.warnings.some((w) => w.code === 'REVERSE_ROTATION'));
});

check('two pumps in parallel on a throttled line: same flow, much more power', () => {
  const one = solve();
  const two = solve({ pumpsRunning: 2 });
  assert.ok(Math.abs(two.flowM3h - one.flowM3h) < 1.5, 'the control valve still sets the flow');
  assert.ok(two.electricalPowerKW > 1.3 * one.electricalPowerKW);
  assert.ok(two.bepRatio < 0.5, 'each pump runs far back on its curve');
  const twoOpen = solve({ pumpsRunning: 2, valveOpeningPct: 100 });
  const oneOpen = solve({ valveOpeningPct: 100 });
  assert.ok(twoOpen.flowM3h > oneOpen.flowM3h && twoOpen.flowM3h < 2 * oneOpen.flowM3h, 'parallel never doubles flow');
});

check('the VFD alternative gives the same flow with FV-100 open, for less power', () => {
  const r = solve();
  assert.ok(r.vfdAlternative?.feasible);
  const alt = r.vfdAlternative!;
  const q = solvePumpFlow({ ...BASELINE_PUMP_INPUT, valveOpeningPct: 100, speedRpm: alt.speedRpm });
  near(q, r.flowM3h, 0.05, 'same flow');
  assert.ok(alt.savingKW > 0.5 && alt.speedRpm < 2950);
  const slowed = solve({ valveOpeningPct: 100, speedRpm: alt.speedRpm });
  near(slowed.electricalPowerKW, alt.electricalPowerKW, 0.05, 'alternative power matches a full solve');
});

check('more speed, more flow; too little speed and nothing gets over the static lift', () => {
  let last = -1;
  for (const rpm of [2000, 2400, 2800, 3200, 3550]) {
    const q = solve({ speedRpm: rpm }).flowM3h;
    assert.ok(q > last);
    last = q;
  }
  const crawl = solve({ speedRpm: 1500 });
  assert.equal(crawl.region, 'no_flow');
  assert.ok(crawl.shutoffHeadM < crawl.staticHeadM);
});

check('run-out at full speed with the valve open overloads the motor', () => {
  const r = solve({ speedRpm: 3550, valveOpeningPct: 100 });
  assert.equal(r.region, 'runout');
  assert.ok(r.motorLoadPct > 100);
  assert.ok(r.warnings.some((w) => w.code === 'MOTOR_OVERLOAD'));
});

check('pump character numbers are those of a low specific speed radial pump', () => {
  const r = solve();
  assert.ok(r.specificSpeedNq > 8 && r.specificSpeedNq < 16, `nq ${r.specificSpeedNq}`);
  assert.ok(r.suctionSpecificSpeedUs > 5000 && r.suctionSpecificSpeedUs < 9000, `Nss ${r.suctionSpecificSpeedUs}`);
});

check('every input extreme solves to finite numbers', () => {
  const extremes: Array<Partial<PumpInput>> = [
    { speedRpm: 1200, impellerDiaMm: 170, valveOpeningPct: 5 },
    { speedRpm: 3550, impellerDiaMm: 219, valveOpeningPct: 100, pumpsRunning: 2, tankLevelM: 8 },
    { tankLevelM: -4, tankPressureKPa: 20, liquidTempC: 95, strainerBlockagePct: 95, suctionValveOpeningPct: 5 },
    { gasVolPct: 10, reverseRotation: true, wearRingClearanceMm: 1.5 },
    { destPressureBarG: 6, staticLiftM: 20 },
  ];
  for (const e of extremes) {
    const r = solve(e);
    for (const [k, v] of Object.entries(r)) {
      if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} is finite for ${JSON.stringify(e)}`);
    }
    for (const p of r.curves) for (const v of Object.values(p)) assert.ok(Number.isFinite(v));
  }
});

check('every fault case fails its recovery checks, and its fix passes them', () => {
  const cases = (autopsyJson as PumpAutopsyCatalog).cases;
  assert.ok(cases.length >= 6);
  for (const c of cases) {
    const faulty = solve(c.faultyInput);
    const broken = checkPumpRecovery(c, faulty);
    assert.equal(broken.recovered, false, `${c.id} starts broken`);
    assert.ok(faulty.warnings.length > 0 || c.id === 'p100-rings', `${c.id} shows a symptom`);
    const fixed = checkPumpRecovery(c, solve(c.fixInput));
    assert.equal(fixed.recovered, true, `${c.id} fix recovers it: ${JSON.stringify(fixed.checks.filter((k) => !k.ok))}`);
    assert.equal(c.suspects.filter((x) => x.correct).length, 1, `${c.id} has one right answer`);
  }
});

check('the spare is the same pump in good order: it cures wear and dirt in A, and changes nothing when A is healthy', () => {
  const a = solvePump(BASELINE_PUMP_INPUT);
  const b = solvePump({ ...BASELINE_PUMP_INPUT, dutyPump: 'B' });
  assert.equal(b.flowM3h, a.flowM3h);
  assert.equal(b.inputs.dutyPump, 'B');
  const worn = { ...BASELINE_PUMP_INPUT, wearRingClearanceMm: 1.2, strainerBlockagePct: 90, suctionValveOpeningPct: 10 };
  assert.ok(solvePump(worn).flowM3h < a.flowM3h - 0.5);
  assert.equal(solvePump({ ...worn, dutyPump: 'B' }).flowM3h, a.flowM3h);
  // With both running there is no duty pump to choose.
  assert.equal(solvePump({ ...BASELINE_PUMP_INPUT, pumpsRunning: 2, dutyPump: 'B' }).flowM3h, solvePump({ ...BASELINE_PUMP_INPUT, pumpsRunning: 2 }).flowM3h);
});

check('catalogue references resolve: every provenance id cited exists', () => {
  const ids = new Set((provenanceJson as PumpProvenanceCatalog).entries.map((e) => e.id));
  for (const comp of (componentsJson as PumpComponentsCatalog).components) {
    for (const pid of comp.provenanceIds) assert.ok(ids.has(pid), `${comp.id} cites ${pid}`);
  }
  for (const c of (autopsyJson as PumpAutopsyCatalog).cases) {
    for (const pid of c.provenanceIds) assert.ok(ids.has(pid), `${c.id} cites ${pid}`);
  }
});

console.log(`\n${passed} pump physics checks passed`);
