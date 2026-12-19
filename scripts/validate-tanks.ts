/**
 * Checks for the tank farm (src/lib/plant/tanks.ts): volumes balance, the level loops hold their
 * set points within 5 % through real upsets, manual moves fill and drain the tanks at the rate
 * the flows say, alarms trip and clear like ISA-18.2 alarms, and mode changes are bumpless.
 *
 *   bun scripts/validate-tanks.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BASELINE_PLANT_INPUT } from '../src/lib/plant/schema';
import { solvePlant } from '../src/lib/plant/solver';
import { E104, e104UaKWK, liquidCpKJkgK, rateE104, solveProductCooler } from '../src/lib/plant/productCooler';
import { coolerFeedFromPlant, TankSimRunner } from '../src/lib/plant/tankRunner';
import {
  ackAlarms,
  ALARM_LIMITS,
  balancingValvePct,
  createTankSim,
  DEFAULT_DRIVERS,
  liquidDensityKgM3,
  loopGains,
  OVERFLOW_PCT,
  setDrivers,
  setLoop,
  standingAlarms,
  stepTankSim,
  TANK_SPECS,
  TEMP_HIGH_C,
  tankAreaM2,
  tankFlowsFromPlant,
  tankVolumeM3,
  type TankId,
  type TankSimState,
} from '../src/lib/plant/tanks';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}
const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(4)} vs ${b.toFixed(4)} (±${tol})`);

/** Runs for `seconds` in 1 s ticks and returns the largest deviation from set point. */
function run(s: TankSimState, id: TankId, seconds: number): number {
  let maxDev = 0;
  for (let i = 0; i < seconds; i++) {
    stepTankSim(s, 1);
    maxDev = Math.max(maxDev, Math.abs(s.tanks[id].levelPct - s.loops[id].setPointPct));
  }
  return maxDev;
}

console.log('Tank farm checks');

check('tanks are sized like real day tanks', () => {
  for (const id of ['t100', 't102'] as const) {
    const v = tankVolumeM3(TANK_SPECS[id]);
    assert.ok(v > 4 && v < 8, `${id} volume ${v.toFixed(2)} m³`);
  }
  // At the design feed T-100 holds about 20 minutes of S-1 at set point.
  const minutes = ((tankVolumeM3(TANK_SPECS.t100) * 0.6) / DEFAULT_DRIVERS.t100OutM3h) * 60;
  assert.ok(minutes > 10 && minutes < 30, `T-100 hold-up ${minutes.toFixed(1)} min`);
});

check('the plant sets the tank flows: S-1 out of T-100, S-5 into T-102', () => {
  const res = solvePlant(BASELINE_PLANT_INPUT);
  const f = tankFlowsFromPlant(res);
  near(f.t100OutM3h, BASELINE_PLANT_INPUT.r100.feedFlowM3s * 3600, 1e-9, 'S-1 m³/h');
  const rho = liquidDensityKgM3(res.streams.s5);
  assert.ok(rho > 990 && rho < 1036, `S-5 density ${rho.toFixed(1)}`);
  near(f.t102InM3h * rho, res.streams.s5.massFlowKgH, 1e-6, 'S-5 mass flow');
  near(liquidDensityKgM3({ moleFrac: { po: 0, meoh: 0, h2o: 1, pg: 0 } }), 997, 1e-9, 'pure water');
});

check('level valves are sized for the whole feed range (10-92 % open)', () => {
  for (const feed of [0.0015, 0.004, 0.008]) {
    const input = structuredClone(BASELINE_PLANT_INPUT);
    input.r100.feedFlowM3s = feed;
    const d = { ...DEFAULT_DRIVERS, ...tankFlowsFromPlant(solvePlant(input)) };
    for (const id of ['t100', 't102'] as const) {
      const u = balancingValvePct(id, d);
      assert.ok(u > 10 && u < 92, `${id} at feed ${feed}: ${u.toFixed(1)} % open`);
    }
  }
});

check('a lined-out farm stays lined out for two hours', () => {
  const s = createTankSim();
  run(s, 't100', 7200);
  near(s.tanks.t100.levelPct, 60, 0.01, 'T-100 level');
  near(s.tanks.t102.levelPct, 50, 0.01, 'T-102 level');
  assert.equal(standingAlarms(s).length, 0);
});

check('volume balances: level change equals the integral of in - out', () => {
  const s = createTankSim();
  setLoop(s, 't102', { mode: 'manual', manualOutPct: 20 });
  setDrivers(s, { t100OutM3h: 22 });
  const v0 = { t100: s.tanks.t100.levelPct, t102: s.tanks.t102.levelPct };
  const net = { t100: 0, t102: 0 };
  for (let i = 0; i < 3000; i++) {
    const before = { t100: { ...s.tanks.t100 }, t102: { ...s.tanks.t102 } };
    stepTankSim(s, 0.5);
    for (const id of ['t100', 't102'] as const) {
      // Trapezoid of the flows over the step; exact to the solver's own explicit step within tolerance.
      net[id] += ((before[id].inM3h - before[id].outM3h + s.tanks[id].inM3h - s.tanks[id].outM3h) / 2 / 3600) * 0.5;
    }
  }
  for (const id of ['t100', 't102'] as const) {
    const spec = TANK_SPECS[id];
    const dv = ((s.tanks[id].levelPct - v0[id]) / 100) * tankVolumeM3(spec) + s.tanks[id].spilledM3;
    near(dv, net[id], 0.02, `${id} ΔV (m³)`);
  }
});

for (const tuning of ['tight', 'standard'] as const) {
  check(`LIC-100 (${tuning}) holds T-100 within 5 % through a feed jump of +40 % and -40 %`, () => {
    for (const feed of [20.2, 8.6]) {
      const s = createTankSim();
      setLoop(s, 't100', { tuning });
      setDrivers(s, { t100OutM3h: feed });
      const dev = run(s, 't100', 4 * 3600);
      assert.ok(dev < 5, `peak deviation ${dev.toFixed(2)} %`);
      near(s.tanks.t100.levelPct, 60, 0.05, 'back at set point');
      near(s.tanks.t100.inM3h, feed, 0.01, 'fill matches the draw');
    }
  });
  check(`LIC-102 (${tuning}) holds T-102 within 5 % when the column's bottoms jump ±60 %`, () => {
    for (const inflow of [14.9, 3.7]) {
      const s = createTankSim();
      setLoop(s, 't102', { tuning });
      setDrivers(s, { t102InM3h: inflow });
      const dev = run(s, 't102', 4 * 3600);
      assert.ok(dev < 5, `peak deviation ${dev.toFixed(2)} %`);
      near(s.tanks.t102.levelPct, 50, 0.05, 'back at set point');
    }
  });
}

check('tight tuning rides tighter but works the valve harder than averaging', () => {
  const peak = (tuning: 'tight' | 'averaging') => {
    const s = createTankSim();
    setLoop(s, 't100', { tuning });
    setDrivers(s, { t100OutM3h: 20.2 });
    let prev = s.tanks.t100.valvePct;
    let rate = 0;
    let dev = 0;
    for (let i = 0; i < 4 * 3600; i++) {
      stepTankSim(s, 1);
      rate = Math.max(rate, Math.abs(s.tanks.t100.valvePct - prev));
      prev = s.tanks.t100.valvePct;
      dev = Math.max(dev, Math.abs(s.tanks.t100.levelPct - 60));
    }
    return { dev, rate };
  };
  const tight = peak('tight');
  const avg = peak('averaging');
  assert.ok(tight.dev < avg.dev / 3, `deviation tight ${tight.dev.toFixed(2)} vs averaging ${avg.dev.toFixed(2)}`);
  assert.ok(avg.rate < tight.rate / 3, `valve rate averaging ${avg.rate.toFixed(3)} vs tight ${tight.rate.toFixed(3)}`);
  // Averaging still keeps the level clear of the alarm band.
  assert.ok(60 + avg.dev < ALARM_LIMITS.LAH && 60 - avg.dev > ALARM_LIMITS.LAL);
});

check('set point change: no overshoot beyond 1 %, settles within 0.1 %', () => {
  const s = createTankSim();
  setLoop(s, 't100', { setPointPct: 72 });
  let max = 0;
  for (let i = 0; i < 3 * 3600; i++) {
    stepTankSim(s, 1);
    max = Math.max(max, s.tanks.t100.levelPct);
  }
  assert.ok(max < 73, `overshoot to ${max.toFixed(2)}`);
  near(s.tanks.t100.levelPct, 72, 0.1, 'at new set point');
});

check('LV-102 shut in manual: T-102 fills at exactly S-5 / area and trips LAH, LAHH, then overflows', () => {
  const s = createTankSim();
  setLoop(s, 't102', { mode: 'manual', manualOutPct: 0 });
  const spec = TANK_SPECS.t102;
  const inflow = s.drivers.t102InM3h;
  stepTankSim(s, 60); // valve strokes shut (4 s lag)
  const l0 = s.tanks.t102.levelPct;
  stepTankSim(s, 600);
  const rate = ((s.tanks.t102.levelPct - l0) / 100) * spec.heightM / 600; // m/s
  near(rate, inflow / 3600 / tankAreaM2(spec), 1e-6, 'rise rate (m/s)');
  const raised: string[] = [];
  for (let i = 0; i < 3600; i++) {
    stepTankSim(s, 1);
    for (const e of s.events) if (e.what === 'raised' && !raised.includes(e.tag)) raised.push(e.tag);
  }
  assert.deepEqual(raised, ['LAH-102', 'LAHH-102']);
  near(s.tanks.t102.levelPct, OVERFLOW_PCT, 1e-9, 'held at the overflow');
  assert.ok(s.tanks.t102.overflowing && s.tanks.t102.spilledM3 > 0.5, 'spilling');
});

check('LV-100 shut in manual: T-100 drains, trips LAL then LALL, and P-100 loses suction at the heel', () => {
  const s = createTankSim();
  setLoop(s, 't100', { mode: 'manual', manualOutPct: 0 });
  const order: string[] = [];
  for (let i = 0; i < 3600; i++) {
    stepTankSim(s, 1);
    for (const e of [...s.events].reverse()) if (e.what === 'raised' && !order.includes(e.tag)) order.push(e.tag);
  }
  assert.deepEqual(order, ['LAL-100', 'LALL-100']);
  assert.ok(s.tanks.t100.starved, 'starved');
  assert.equal(s.tanks.t100.outM3h, 0);
  assert.ok(s.tanks.t100.levelPct <= TANK_SPECS.t100.heelPct + 0.1 && s.tanks.t100.levelPct >= 0);
});

check('auto ↔ manual and retuning are bumpless', () => {
  const s = createTankSim();
  setDrivers(s, { t100OutM3h: 18 });
  run(s, 't100', 300);
  const out0 = s.tanks.t100.outPct;
  setLoop(s, 't100', { mode: 'manual' });
  stepTankSim(s, 0.5);
  near(s.tanks.t100.outPct, Math.round(out0), 0.51, 'manual holds the last output');
  run(s, 't100', 120);
  const out1 = s.tanks.t100.outPct;
  setLoop(s, 't100', { mode: 'auto' });
  stepTankSim(s, 0.5);
  assert.ok(Math.abs(s.tanks.t100.outPct - out1) < 0.5, `auto resumes without a kick (${out1} → ${s.tanks.t100.outPct})`);
  const out2 = s.tanks.t100.outPct;
  setLoop(s, 't100', { tuning: 'tight' });
  stepTankSim(s, 0.5);
  assert.ok(Math.abs(s.tanks.t100.outPct - out2) < 0.5, 'retune without a kick');
});

check('anti-windup: after a 10 min supply cut the level recovers with under 3 % overshoot', () => {
  const s = createTankSim();
  setDrivers(s, { fillSupply: 0 });
  stepTankSim(s, 600);
  assert.equal(s.tanks.t100.outPct, 100);
  setDrivers(s, { fillSupply: 1 });
  let max = 0;
  for (let i = 0; i < 2 * 3600; i++) {
    stepTankSim(s, 1);
    max = Math.max(max, s.tanks.t100.levelPct);
  }
  assert.ok(max < 63, `overshoot to ${max.toFixed(2)}`);
  near(s.tanks.t100.levelPct, 60, 0.05, 'back at set point');
});

check('alarms have a deadband: a level dithering at the trip point raises once', () => {
  const s = createTankSim();
  setLoop(s, 't102', { mode: 'manual', manualOutPct: 0 });
  while (s.tanks.t102.levelPct < 80.5) stepTankSim(s, 1);
  for (let k = 0; k < 10; k++) {
    setLoop(s, 't102', { manualOutPct: k % 2 ? 0 : 80 });
    for (let i = 0; i < 20; i++) stepTankSim(s, 1);
  }
  const raises = s.events.filter((e) => e.tag === 'LAH-102' && e.what === 'raised').length;
  assert.equal(raises, 1);
});

check('a cleared alarm stays standing until acknowledged (return-to-normal unacked)', () => {
  const s = createTankSim();
  setLoop(s, 't102', { mode: 'manual', manualOutPct: 0 });
  while (!s.tanks.t102.alarms.LAH.active) stepTankSim(s, 1);
  setLoop(s, 't102', { mode: 'auto' });
  run(s, 't102', 3 * 3600);
  assert.equal(s.tanks.t102.alarms.LAH.active, false);
  assert.ok(standingAlarms(s).some((a) => a.tag === 'LAH-102' && !a.acked));
  ackAlarms(s, 't102');
  assert.equal(standingAlarms(s).length, 0);
  assert.ok(s.events.some((e) => e.what === 'acked' && e.tag === 'LAH-102'));
});

check('one long step equals many short ones (time speed-up is exact)', () => {
  const a = createTankSim();
  const b = createTankSim();
  for (const s of [a, b]) setDrivers(s, { t100OutM3h: 19, t102InM3h: 12 });
  stepTankSim(a, 1800);
  for (let i = 0; i < 18000; i++) stepTankSim(b, 0.1);
  near(a.tanks.t100.levelPct, b.tanks.t100.levelPct, 0.05, 'T-100');
  near(a.tanks.t102.levelPct, b.tanks.t102.levelPct, 0.05, 'T-102');
});

check('the loop gains follow SIMC for an integrating process', () => {
  const spec = TANK_SPECS.t100;
  const g = loopGains(spec, 'standard');
  const k = spec.valveMaxM3h / 3600 / tankVolumeM3(spec);
  near(g.kc, 1 / (k * (120 + spec.valveTauS)), 1e-9, 'Kc');
  near(g.tiS, 4 * (120 + spec.valveTauS), 1e-9, 'Ti');
});

check('fast enough for a browser tick: 24 h of plant time in under 400 ms', () => {
  const s = createTankSim();
  const t0 = performance.now();
  stepTankSim(s, 24 * 3600);
  const ms = performance.now() - t0;
  assert.ok(ms < 400, `${ms.toFixed(0)} ms`);
});

// ---------------------------------------------------------------------------------------------
// E-104 product cooler and tank temperatures
// ---------------------------------------------------------------------------------------------

const coolerAt = (feedM3s: number, cwInC: number, setPointC = 40, cwAvailable = true) => {
  const input = structuredClone(BASELINE_PLANT_INPUT);
  input.r100.feedFlowM3s = feedM3s;
  input.e100.tColdInC = cwInC;
  const res = solvePlant(input);
  const feed = coolerFeedFromPlant(res);
  return { feed, c: solveProductCooler({ ...feed, setPointC, cwAvailable }) };
};

check('E-104 closes its energy balance: product loses what the water gains', () => {
  for (const f of [0, 0.4, 0.77, 1]) {
    const { feed } = coolerAt(0.004, 18);
    const r = rateE104({ ...feed, cwAvailable: true }, f);
    const hot = (feed.hotKgH / 3600) * feed.cpHotKJkgK * (feed.hotInC - r.hotOutC);
    const cold = E104.cwDesignKgS * E104.cpWaterKJkgK * (r.cwOutC - feed.cwInC);
    near(hot, r.dutyKW, 1e-6 * Math.max(1, r.dutyKW), `product side at f = ${f}`);
    near(cold, r.dutyKW, 1e-6 * Math.max(1, r.dutyKW), `water side at f = ${f}`);
  }
});

check('E-104 ε-NTU agrees with UA·LMTD for counter-current flow', () => {
  const { feed } = coolerAt(0.004, 18);
  const r = rateE104({ ...feed, cwAvailable: true }, 1);
  const d1 = feed.hotInC - r.cwOutC;
  const d2 = r.exchangerOutC - feed.cwInC;
  const lmtd = (d1 - d2) / Math.log(d1 / d2);
  near(r.dutyKW, e104UaKWK() * lmtd, 0.002 * r.dutyKW, 'Q = UA·LMTD');
  near(liquidCpKJkgK({ moleFrac: { po: 0, meoh: 0, h2o: 1, pg: 0 } }), 4.18, 1e-9, 'water cp');
});

check('TIC-104 holds 40 °C from turndown to full feed on design cooling water (18 °C)', () => {
  for (const feed of [0.0015, 0.004, 0.008]) {
    const { c } = coolerAt(feed, 18);
    assert.equal(c.saturated, false, `feed ${feed} saturated`);
    near(c.hotOutC, 40, 0.05, `outlet at feed ${feed}`);
    assert.ok(c.cwOutC < 45, `CW return ${c.cwOutC.toFixed(1)} °C`);
  }
  const base = coolerAt(0.004, 18).c;
  assert.ok(base.valvePct > 10 && base.valvePct < 50, `base bypass ${base.valvePct.toFixed(0)} %`);
});

check('hot cooling water or none: E-104 runs out of capacity and says so', () => {
  const hot = coolerAt(0.008, 30).c;
  assert.ok(hot.saturated && hot.valvePct === 0 && hot.hotOutC > 40, `30 °C CW at full feed: ${hot.hotOutC.toFixed(1)} °C`);
  const lost = coolerAt(0.004, 18, 40, false);
  assert.ok(lost.c.saturated && lost.c.dutyKW === 0);
  near(lost.c.hotOutC, lost.feed.hotInC, 1e-9, 'no water, no cooling');
});

check('T-102 heats up when E-104 loses its water, trips TAH-102, and recovers once it is back', () => {
  const res = solvePlant(BASELINE_PLANT_INPUT);
  const r = new TankSimRunner(DEFAULT_DRIVERS, res);
  near(r.state.tanks.t102.tempC, 40, 0.05, 'lined out at the cooler outlet');
  r.setCooler({ cwAvailable: false });
  let tripAtS = -1;
  for (let i = 0; i < 4 * 3600 && tripAtS < 0; i++) {
    stepTankSim(r.state, 1);
    if (r.state.tanks.t102.alarms.TAH.active) tripAtS = r.state.timeS;
  }
  // 2.6 m³ at 40 °C mixed with 9 m³/h at 99 °C passes 50 °C in about 3 minutes.
  assert.ok(tripAtS > 60 && tripAtS < 600, `TAH-102 after ${tripAtS.toFixed(0)} s`);
  r.setCooler({ cwAvailable: true });
  for (let i = 0; i < 4 * 3600; i++) stepTankSim(r.state, 1);
  assert.equal(r.state.tanks.t102.alarms.TAH.active, false);
  assert.ok(r.state.tanks.t102.tempC < TEMP_HIGH_C - 5, `back to ${r.state.tanks.t102.tempC.toFixed(1)} °C`);
});

check('tank temperature mixes exactly: a full tank cools by shell loss alone when nothing flows', () => {
  const s = createTankSim({ ...DEFAULT_DRIVERS, t102InTempC: 60 });
  setLoop(s, 't102', { mode: 'manual', manualOutPct: 0 });
  setDrivers(s, { t102InM3h: 0 });
  stepTankSim(s, 8 * 3600);
  // One loss time constant: 20 + (60 - 20)/e.
  near(s.tanks.t102.tempC, 20 + 40 / Math.E, 0.01, 'after 8 h');
});

const { plantTanksForGibbs } = await import('../src/lib/plant/tanksForGibbs');
const { PlantGibbsUiContextSchema } = await import('../src/lib/plant/gibbs');

check('Gibbs reads the tank farm when a question is sent, in the shape its context accepts', () => {
  const runner = new TankSimRunner(DEFAULT_DRIVERS, solvePlant(BASELINE_PLANT_INPUT));
  runner.advance(1);
  const tanks = plantTanksForGibbs(runner);
  const ctx = PlantGibbsUiContextSchema.parse({
    mode: 'lab',
    workbenchTab: 'tanks',
    focusedUnit: 'overview',
    drawerOpen: true,
    input: BASELINE_PLANT_INPUT,
    baselineInput: BASELINE_PLANT_INPUT,
    viewingBaseline: false,
    shellMode: 'assembled',
    colorMode: 'temperature',
    overlays: { flowPath: false, heatPath: false, isolate: false, explode: 0 },
    activePresetId: 'overview',
    activeAutopsyId: null,
    revealedClueCount: 0,
    autopsySolved: false,
    tanks,
  });
  assert.equal(ctx.tanks?.t100.levelPct, Math.round(runner.state.tanks.t100.levelPct));
});

check('the plant page does not re-render on tank ticks (no tank subscription in PlantArena)', () => {
  const src = fs.readFileSync('src/components/plant/PlantArena.tsx', 'utf8');
  assert.doesNotMatch(src, /useSyncExternalStore\(\s*runner\.subscribe/);
  assert.match(src, /resolveContext=\{resolveGibbsContext\}/);
});

console.log(`\nAll ${passed} tank checks passed.`);
