/** The power station: steady balances, the cooling tower, and an evening that can be won, lost and replayed. */
import assert from 'node:assert/strict';
import { wetBulbC, solveTower } from '../src/lib/power/air';
import {
  advanceEvening, canMakeKW, carefulOperator, cityDemandKW, DISTRICTS, DT, type Evening, EVENING_MIN, EVENING_S, LIMITS, litShare, planEvening,
  setFire, startEvening, startSparePump, stepEvening, tableCondC, tableWork, toggleDistrict, waterPct,
} from '../src/lib/power/evening';
import { eveningForDay, lightText, litStrips, parseEvening, scoreEvening, shareText } from '../src/lib/power/share';
import { baselineStation, POWER_STOPS, POWER_STORY, SAY, vacuumShare } from '../src/data/power/story';
import { strayNumbers } from '../src/lib/arena/narrationNumbers';
import * as THREE from 'three';
import { partsAskedFor } from '../src/lib/gibbs/showParts';
import { POWER_GIBBS, POWER_STATION_BLOCK } from '../src/lib/power/gibbs';
import { INSIDE_VIEWS, POWER_MACHINES, POWER_VIEWS } from '../src/lib/power/layout';
import { POWER_ASKABLE, POWER_PLACES } from '../src/lib/power/readouts';
import { condensingC, expansion, solveStation, STATION, STATION_BASELINE, STATION_RANGE } from '../src/lib/power/station';

let passed = 0;
function check(name: string, f: () => string | void): void {
  const note = f();
  passed += 1;
  console.log(`  ok  ${name}${note ? ` (${note})` : ''}`);
}
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b} ± ${tol}`);
const base = solveStation(STATION_BASELINE);

console.log('The station, running steadily');
check('every kilowatt of gas is accounted for', () => {
  for (const firePct of [40, 70, 100, 110]) for (const airC of [8, 27, 40]) {
    const r = solveStation({ firePct, airC });
    const generatorLoss = r.shaftKW - r.generatorKW;
    const coolingPumps = r.ownUseKW - r.loop.units.PUMP.powerKW;
    // Gas in = city + stack + cooling tower + generator heat + what the cooling-water pumps turn into heat.
    near(r.cityKW + r.stackKW + r.rejectedKW + generatorLoss + coolingPumps, r.fuelKW, 1e-6 * r.fuelKW, 'energy');
    assert.ok(r.loop.balance.energyErrRel < 1e-8 && r.loop.balance.massErrRel < 1e-8);
    near(r.loop.units.BOIL.heatKW, r.heatKW, 1e-6 * r.heatKW, 'the fire heats the water');
  }
});
check('a believable station of tens of megawatts', () => {
  assert.ok(base.cityKW > 35_000 && base.cityKW < 42_000, `${base.cityKW}`);
  assert.ok(base.efficiencyPct > 26 && base.efficiencyPct < 33, `${base.efficiencyPct}`);
  assert.ok(base.exhaustBar > 0.05 && base.exhaustBar < 0.12, `${base.exhaustBar}`);
  assert.ok(base.exhaustWetPct < 12, 'dry enough for the last blades');
  assert.ok(base.efficiencyPct < 100 * (1 - (base.exhaustC + 273.15) / (STATION.steamC + 273.15)), 'below Carnot');
  return `${(base.cityKW / 1000).toFixed(1)} MW, ${base.efficiencyPct.toFixed(1)} %, ${base.steamKgS.toFixed(1)} kg/s of steam`;
});
check('hotter air costs power, more fire makes more', () => {
  let last = Infinity;
  for (let a = STATION_RANGE.airC[0]; a <= STATION_RANGE.airC[1]; a += 4) {
    const kw = solveStation({ firePct: 100, airC: a }).cityKW;
    assert.ok(kw < last, `${a} °C`);
    last = kw;
  }
  last = 0;
  for (let f = 40; f <= 110; f += 10) {
    const kw = solveStation({ firePct: f, airC: 27 }).cityKW;
    assert.ok(kw > last, `${f} %`);
    last = kw;
  }
  return `27 to 40 °C costs ${((base.cityKW - solveStation({ firePct: 100, airC: 40 }).cityKW) / 1000).toFixed(1)} MW`;
});

console.log('\nAir and the cooling tower');
check('wet-bulb temperatures against the psychrometric chart', () => {
  near(wetBulbC(30, 50), 22.0, 0.25, '30 °C and 50 %');
  near(wetBulbC(20, 60), 15.2, 0.25, '20 °C and 60 %');
  near(wetBulbC(35, 40), 23.9, 0.2, '35 °C and 40 %');
  near(wetBulbC(25, 100), 25, 0.01, 'saturated air');
});
check('water never leaves colder than the wet bulb, and evaporation carries most of the heat', () => {
  for (const airC of [8, 20, 32, 40]) for (const q of [20_000, 60_000, 95_000]) {
    const t = solveTower(STATION.tower, q, airC, 70);
    assert.ok(t.coldWaterC > t.wetBulbC && t.hotWaterC > t.coldWaterC, `${airC} ${q}`);
    // Heat leaves as vapour and as warmer air. On a hot day the air leaves cooler, and evaporation carries it all.
    const vapour = t.evaporatedKgS * 2555;
    const warmAir = STATION.tower.airKgS * 1.03 * (t.airOutC - airC);
    near(vapour + warmAir, q, 0.02 * q, `heat at ${airC} °C`);
    assert.ok(vapour > 0.5 * q, 'mostly by evaporation');
  }
  return `${base.tower.evaporatedKgS.toFixed(0)} kg/s rises as cloud, water back at ${base.tower.coldWaterC.toFixed(1)} °C`;
});
check('the game reads the same steam as the solver', () => {
  let worst = 0;
  for (let p = 43; p < 96; p += 3.7) for (let c = 22; c < 55; c += 3.1) worst = Math.max(worst, Math.abs(tableWork(p, c) / expansion(p, c).workKJkg - 1));
  let deg = 0;
  for (let q = 12_000; q < 95_000; q += 7300) for (let a = 10; a < 42; a += 2.9) deg = Math.max(deg, Math.abs(tableCondC(q, a) - condensingC(q, a).tempC));
  assert.ok(worst < 1e-3 && deg < 0.15, `${worst} ${deg}`);
  return `work within ${(100 * worst).toFixed(3)} %, condenser within ${deg.toFixed(3)} °C`;
});

console.log('\nThe evening');
const play = (seed: number, move: (s: Evening) => void = () => {}, each: (s: Evening) => void = () => {}): Evening => {
  const s = startEvening(seed);
  for (let k = 0; !s.done; k++) {
    if (k % 5 === 0) move(s);
    stepEvening(s);
    each(s);
  }
  return s;
};
check('it opens settled: with nothing changing, nothing drifts', () => {
  const s = startEvening(3);
  near(s.madeKW, s.takenKW, 1, 'balance');
  for (let i = 0; i < 25; i++) stepEvening(s);
  near(s.bar, STATION.steamBar, 0.15, 'pressure');
  near(s.hz, 50, 0.05, 'frequency');
});
check('at full fire the game and the steady station agree', () => {
  const s = startEvening(3);
  const st = solveStation({ firePct: 100, airC: 27 });
  near(((st.steamKgS * tableWork(80, st.exhaustC) * STATION.generatorPct) / 100 - s.ownUseKW) / st.cityKW, 1, 2e-3, 'power');
});
check('heat is conserved through every step', () => {
  for (const seed of [1, 2, 3]) {
    const { audit } = play(seed, carefulOperator);
    near(audit.inKJ - audit.outKJ, audit.storedKJ, 1e-9 * audit.inKJ, 'drum');
  }
});
check('more demand than steam slows the grid; protection then drops a district and it recovers', () => {
  const s = startEvening(1);
  while (s.hz > LIMITS.shedHz[0]) stepEvening(s);
  assert.ok(s.takenKW > s.madeKW && s.valve > 0.97, 'valve wide open and still short');
  const low = s.hz;
  while (s.losses.length === 0) stepEvening(s);
  assert.equal(DISTRICTS[s.losses[0].district].id, 'stadium');
  for (let i = 0; i < 4 / DT; i++) stepEvening(s);
  assert.ok(s.hz > low, 'recovers');
});
check('too much fire lifts the pressure to the relief valve, and past it to a shutdown', () => {
  let opened = 0;
  const s = play(1, (e) => setFire(e, 1.15), (e) => { if (e.reliefOpen && !opened) opened = e.bar; });
  assert.ok(opened >= LIMITS.reliefOpenBar, 'relief first');
  assert.equal(s.trip, 'overpressure');
  assert.ok(s.steamBlownKg > 0 && s.t < 40);
  assert.equal(litShare(s), 0);
  return `after ${s.t.toFixed(0)} s`;
});
check('a stopped feed pump empties the boiler unless the spare is started', () => {
  const at = planEvening(1).events.find((e) => e.kind === 'pump')!.atS;
  const s = play(1, (e) => { const spare = e.sparePump; carefulOperator(e); if (!spare) { e.sparePump = false; e.spareInS = 0; } });
  assert.equal(s.trip, 'low-water');
  const slack = s.t - at;
  assert.ok(slack > 8 && slack < 40, `${slack} s to react`);
  const late = play(1, (e) => { const spare = e.sparePump; carefulOperator(e); if (!spare && e.t < at + 6) { e.sparePump = false; e.spareInS = 0; } });
  assert.equal(late.trip, null, 'six seconds is soon enough');
  assert.ok(waterPct(late) > 45);
  return `${slack.toFixed(0)} s to react`;
});
check('a hot spell takes power from the same steam', () => {
  const s = startEvening(1);
  const cool = canMakeKW(s);
  s.condC = tableCondC(70_000, 40);
  assert.ok(canMakeKW(s) < cool - 500);
});
check('a careful operator keeps every light on, on 400 different evenings', () => {
  let lowest = 50, most = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const s = play(seed, carefulOperator);
    assert.equal(s.trip, null, `evening ${seed}`);
    near(s.litMin, EVENING_MIN, 0.01, `evening ${seed}`);
    lowest = Math.min(lowest, s.lowestHz);
    most = Math.max(most, s.steamBlownKg);
  }
  assert.equal(most, 0, 'gold is possible every time');
  return `grid never below ${lowest.toFixed(2)} Hz`;
});
check('a player who does nothing loses the lights, every evening', () => {
  let best = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const s = play(seed);
    assert.ok(s.trip !== null && s.t < 70, `evening ${seed}`);
    best = Math.max(best, s.litMin);
  }
  assert.ok(best < 0.6 * EVENING_MIN);
  return `at best ${best.toFixed(0)} of ${EVENING_MIN} minutes`;
});
check('switching a district off saves the rest, and it can come back', () => {
  const s = startEvening(2);
  assert.ok(toggleDistrict(s, 1));
  near(litShare(s), 1 - DISTRICTS[1].share, 1e-9, 'share');
  assert.ok(!toggleDistrict(s, 1), 'not at once');
  for (let i = 0; i < 3.5 / DT; i++) stepEvening(s);
  assert.ok(toggleDistrict(s, 1));
  near(litShare(s), 1, 1e-9, 'back');
});
check('the same evening and moves give the same result at any frame rate, and evenings differ', () => {
  const at = (fps: number) => {
    const s = startEvening(5);
    const carry = { s: 0 };
    setFire(s, 0.8);
    while (!s.done) advanceEvening(s, 1 / fps, carry);
    return s;
  };
  const a = at(60), b = at(17);
  assert.equal(a.litMin, b.litMin);
  assert.equal(a.t, b.t);
  assert.notEqual(cityDemandKW(planEvening(5), 50), cityDemandKW(planEvening(6), 50));
});
check('an evening simulates in a blink', () => {
  play(8, carefulOperator);
  const t0 = performance.now();
  play(9, carefulOperator);
  const ms = performance.now() - t0;
  assert.ok(ms < 250, `${ms} ms`);
  return `${ms.toFixed(1)} ms for ${EVENING_S} s`;
});

console.log('\nThe story');
check('every claim holds, every number is live, every stop has a view and a path', () => {
  const r = baselineStation();
  const views = new Set([...POWER_VIEWS, ...INSIDE_VIEWS].map((v) => v.id));
  assert.deepEqual(Object.keys(POWER_STOPS), POWER_STORY.beats.map((b) => b.id));
  for (const b of POWER_STORY.beats) {
    const text = b.buildNarration({ result: r, prevResult: null });
    assert.deepEqual(strayNumbers(text, Object.values(SAY).map((f) => f(r))), [], `${b.id}: a typed number in "${text}"`);
    assert.ok(text.length < 340 && !/NaN|undefined|—/.test(text), `${b.id}: ${text.length} letters`);
    assert.ok(views.has(b.cameraPreset!), `${b.id}: no view ${b.cameraPreset}`);
    const stop = POWER_STOPS[b.id];
    assert.ok(stop.drop.path.length >= 2 && stop.claims.length > 0);
    for (const c of stop.claims) assert.ok(c.holds(r), `${b.id}: "${c.says}" is false`);
  }
  if (process.argv.includes('--print')) for (const b of POWER_STORY.beats) console.log(`      ${b.title}: ${b.buildNarration({ result: r, prevResult: null })}`);
  return `${(100 * vacuumShare(r)).toFixed(0)} % of the work below atmospheric pressure`;
});

console.log('\nScore and sharing');
check('the end card says what happened', () => {
  const gold = scoreEvening(play(4, carefulOperator));
  assert.equal(gold.medal, 'gold');
  assert.match(shareText(gold), /whole city lit all evening/);
  const lost = scoreEvening(play(4));
  assert.equal(lost.medal, null);
  assert.match(shareText(lost), /^I kept the city lit for .+\. Can you beat it\?$/);
  assert.ok(lost.why.length > 30 && lost.why.length < 170, lost.why);
  const over = scoreEvening(play(4, (e) => setFire(e, 1.15)));
  assert.match(over.why, /pressure reached 9\d bar/);
  return lost.why;
});
check('Gibbs reads the real station, changes only what the screen can, and leaves the evening alone', () => {
  const ctx = { mode: 'lab' as const, input: { ...STATION_BASELINE } };
  const ask = (content: string) => [{ role: 'user' as const, content }];
  const prompt = POWER_GIBBS.buildSystemPrompt(ctx, ask('hello'));
  for (const n of [`${(base.cityKW / 1000).toFixed(1)} MW`, `${Math.round(base.steamC)} °C`]) assert.ok(prompt.includes(n), `he is not told ${n}`);
  // His notes carry no figures: a number there would be one nobody computed.
  for (const n of POWER_STATION_BLOCK.gibbsDomainNotes!) assert.doesNotMatch(n, /\d/, n);
  const view = POWER_GIBBS.functionDeclarations.find((f) => f.name === 'focus_machine_view') as { parameters: { properties: object } };
  assert.deepEqual(Object.keys(view.parameters.properties).sort(), ['cameraPreset', 'flowPath', 'narration', 'selectPartId']);
  const run = (name: string, args: Record<string, unknown>, allowTryTools: boolean, paused = false) => {
    const did: Array<Record<string, unknown>> = [];
    const out = POWER_GIBBS.executeTool(name, args, { workingInput: { ...STATION_BASELINE }, baselineInput: { ...STATION_BASELINE }, allowTryTools, autopsyLocked: false, paused }, (e) => { if (e.type === 'action') did.push(e.action); });
    return { did, out };
  };
  const hot = run('run_stress_test', { presetId: 'hot_day' }, true);
  assert.deepEqual(hot.did[0].nextInput, { firePct: 100, airC: 38 });
  assert.equal((hot.out.readouts as Record<string, string>).city, `${(solveStation({ firePct: 100, airC: 38 }).cityKW / 1000).toFixed(1)} MW`);
  assert.equal(run('run_stress_test', { presetId: 'hot_day' }, false).did.length, 0, 'changes only when asked');
  assert.equal(run('set_machine_controls', { patch: { firePct: 60 } }, true, true).did.length, 0, 'changes nothing while the story waits');
  assert.ok(run('set_machine_controls', { patch: { firePct: 400 } }, true).out.error, 'no fire past its range');
  assert.equal(run('focus_machine_view', { cameraPreset: 'tower-inside', explode: 1 }, false).did[0].explode, undefined);
  for (const p of POWER_STATION_BLOCK.stressPresets) assert.ok(POWER_STATION_BLOCK.inputSchema.safeParse({ ...STATION_BASELINE, ...p.patch }).success, p.id);
});
check('ask to see a machine and that machine is shown, its label in the picture', () => {
  for (const id of POWER_MACHINES) {
    assert.deepEqual(partsAskedFor(`show me the ${POWER_PLACES[id].name}`, POWER_ASKABLE).map((p) => p.id), [id]);
    const v = POWER_VIEWS.find((x) => x.id === id)!;
    for (const aspect of [16 / 9, 390 / 844]) {
      const cam = new THREE.PerspectiveCamera(v.fov, aspect, 0.1, 200);
      const to = new THREE.Vector3(...v.target);
      // A tall screen stands further back, as the stage does.
      cam.position.set(...v.position).sub(to).multiplyScalar(aspect < 1 ? 2.3 : 1).add(to);
      cam.lookAt(to);
      cam.updateMatrixWorld();
      const at = new THREE.Vector3(...POWER_PLACES[id].at).project(cam);
      assert.ok(Math.abs(at.x) < 0.85 && at.y > -0.5 && at.y < 0.85, `${id} at ${aspect.toFixed(2)}: ${at.x.toFixed(2)}, ${at.y.toFixed(2)}`);
    }
  }
});
check('strips, names, links and days', () => {
  const s = play(4);
  const strips = litStrips(s);
  assert.equal(strips.length, DISTRICTS.length);
  assert.ok(strips[0][0] === 1 && strips[0][59] === 0);
  near(DISTRICTS.reduce((a, d) => a + d.share, 0), 1, 1e-12, 'shares');
  assert.equal(lightText(47.3), '47 minutes');
  assert.equal(lightText(200), '3 h 20 min');
  assert.equal(lightText(240), '4 hours');
  assert.equal(parseEvening('12'), 12);
  for (const bad of [null, '', '0', 'x', '1e3', '123456']) assert.equal(parseEvening(bad), null);
  assert.equal(eveningForDay(Date.UTC(2026, 11, 25, 9)), 1);
  assert.equal(eveningForDay(Date.UTC(2026, 11, 26)), 2);
});

console.log(`\nPower station: ${passed} checks passed.`);
