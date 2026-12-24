/**
 * The plant engine (src/lib/plantEngine): it joins machines from data, settles loops, says plainly when it
 * cannot, rebuilds the propylene glycol plant with today's numbers, and runs a textbook steam cycle.
 *
 *   bun scripts/validate-engine.ts            tolerances are justified in docs/superpowers/plans/2026-12-24-plant-engine.md
 */
import assert from 'node:assert/strict';
import { conversionOf } from '../src/lib/fluids/poMixture';
import { getFluid } from '../src/lib/fluids/registry';
import type { PlantPackSpec } from '../src/lib/machine/blockSpec';
import { getMachineBlock } from '../src/lib/machine/registry';
import { assertPlantResultInvariants } from '../src/lib/plant/invariants';
import { BASELINE_PLANT_INPUT, BASELINE_V102_INPUT, type PlantInput, type PlantResult } from '../src/lib/plant/schema';
import { judgePlant, plantFeedStream, solveCoupledColumn, solvePlant, solvePlantCooler, solvePlantDrum, solvePlantReactor } from '../src/lib/plant/solver';
import { pgPlantPack, solvePgPlant } from '../src/lib/plantEngine/packs/pgPlant';
import { boilerHousePack, cycleFigures, rankinePack } from '../src/lib/plantEngine/packs/steam';
import { solvePack, type PlantSolution } from '../src/lib/plantEngine/solve';
import { massKgH } from '../src/lib/plantEngine/stream';
import type { AnyUnitModel, UnitOutput } from '../src/lib/plantEngine/unit';
import { getUnitModel, UNIT_MODELS } from '../src/lib/plantEngine/units/registry';
import { namedPgCases, randomPgCases, rng } from './lib/pgCases';

let passed = 0;
function check(name: string, fn: () => string | void) {
  const note = fn();
  passed += 1;
  console.log(`  ✓ ${name}${note ? ` (${note})` : ''}`);
}
const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);
const rel = (a: number, b: number, tol: number, what: string) => near(a, b, tol * Math.max(1e-12, Math.abs(b)), what);
const solved = (s: PlantSolution): PlantSolution => {
  assert.equal(s.problem, null, s.problem ?? '');
  assert.equal(s.status, 'solved');
  return s;
};

/** Every number, word and flag in two results, deep. Returns the worst relative gap and where it is. */
function deepGap(a: unknown, b: unknown, path = ''): { gap: number; at: string } {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Object.is(a, b)) return { gap: 0, at: path };
    // Below this size a number is a rounding residue, not a quantity.
    const gap = Math.abs(a - b) / Math.max(1e-3, Math.abs(a), Math.abs(b));
    return { gap: Number.isFinite(gap) ? gap : Infinity, at: path };
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    let worst = { gap: 0, at: path };
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      if (k === 'solveTimeMs' || k.endsWith('ErrRel') || k.endsWith('RelErr')) continue;
      const g = deepGap((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
      if (g.gap > worst.gap) worst = g;
    }
    return worst;
  }
  if (typeof a === 'string' && typeof b === 'string') return { gap: a === b ? 0 : textGap(a, b), at: path };
  return { gap: a === b ? 0 : Infinity, at: path };
}
/** Sentences may differ in the last printed digit of a number, never in their words. */
function textGap(a: string, b: string): number {
  const words = (s: string) => s.replace(/-?\d+(\.\d+)?/g, '#');
  return words(a) === words(b) ? 0 : Infinity;
}

const water = getFluid('water');
const kmolH = (kgH: number) => ({ H2O: kgH / water.species.H2O.mw });
const tap = (kgH: number, tempC = 20, pressureBar = 3) => ({ fluid: 'water', kmolH: kmolH(kgH), tempC, pressureBar });

console.log('Joining machines');
const line: PlantPackSpec = {
  id: 'line', name: 'Two taps into a pump', industry: 'test', description: '',
  // Listed backwards on purpose: the engine finds the order.
  units: [
    { id: 'P', blockSlug: 'feed-pump', label: 'Pump', initialPatch: { dischargeBar: 40, isentropicPct: 80 } },
    { id: 'M', blockSlug: 'mixer', label: 'Tee' },
  ],
  feeds: [
    { id: 'cold', toUnit: 'M', toPort: 'in_a', stream: tap(3000, 10) },
    { id: 'hot', toUnit: 'M', toPort: 'in_b', stream: tap(1000, 90) },
  ],
  connections: [{ id: 'mixed', fromUnit: 'M', fromPort: 'out', toUnit: 'P', toPort: 'water_in', kind: 'material' }],
};
check('it finds the order, and hot and cold water mix to the temperature their heat gives', () => {
  const s = solved(solvePack(line));
  assert.deepEqual(s.order, ['M', 'P']);
  near(massKgH(s.streams.mixed), 4000, 1e-9, 'flow');
  near(s.streams.mixed.enthalpyKW, s.streams.cold.enthalpyKW + s.streams.hot.enthalpyKW, 1e-9, 'heat');
  near(s.streams.mixed.tempC, 30, 0.3, 'temperature');
  // 4 t/h by 37 bar at 80 %: volume flow times pressure over efficiency.
  const byHand = ((4000 / 3600) * (1 / 995.8) * 3700) / 0.8;
  rel(s.units.P.powerKW, byHand, 0.005, 'pump power');
  assert.ok('P.water_out' in s.streams, 'an outlet with no pipe is a product');
});
const broken = (patch: Partial<PlantPackSpec>, words: RegExp, what: string) => {
  const s = solvePack({ ...line, ...patch });
  assert.equal(s.status, 'invalid', what);
  assert.match(s.problem ?? '', words, what);
};
check('a plant that is drawn wrong is refused in words', () => {
  broken({ feeds: line.feeds!.slice(1) }, /M.*in_a/, 'an inlet nobody feeds');
  broken({ feeds: [...line.feeds!, { id: 'extra', toUnit: 'P', toPort: 'water_in', stream: tap(1) }] }, /water_in.*(two|more than one)/, 'two pipes into one inlet');
  broken({ units: [{ ...line.units[0], blockSlug: 'warp-drive' }, line.units[1]] }, /warp-drive/, 'a machine nobody has');
  broken({ units: [{ ...line.units[0], initialPatch: { dischargBar: 40 } }, line.units[1]] }, /dischargBar/, 'a misspelt setting');
  broken({ feeds: [{ ...line.feeds![0], id: 'mixed' }, line.feeds![1]] }, /mixed/, 'two pipes with one name');
  broken({ connections: [{ ...line.connections[0], toPort: 'shaft' }] }, /kind/, 'water piped into a shaft');
  broken({ loopStarts: { nowhere: tap(1) } }, /nowhere/, 'a start for a pipe that is not there');
  broken({ loopStarts: { mixed: tap(1) } }, /mixed is not part of a loop/, 'a start where there is no loop');
});
check('a fluid a machine cannot take is refused by name, and so is water outside its range', () => {
  const oily = solvePack({ ...line, feeds: line.feeds!.map((f) => ({ ...f, stream: { fluid: 'benzene-toluene', kmolH: { C7H8: 1 }, tempC: 20, pressureBar: 3 } })) });
  assert.equal(oily.status, 'refused');
  assert.match(oily.problem ?? '', /P.*entropy|P.*benzene/i);
  const hot = solvePack({ ...line, feeds: [line.feeds![0], { ...line.feeds![1], stream: tap(1000, 900) }] });
  assert.equal(hot.status, 'refused');
  assert.match(hot.problem ?? '', /hot.*800/);
  const twoFluids = solvePack({ ...line, feeds: [line.feeds![0], { ...line.feeds![1], stream: { fluid: 'benzene-toluene', kmolH: { C7H8: 1 }, tempC: 20, pressureBar: 3 } }] });
  assert.equal(twoFluids.status, 'refused');
});

check('a machine that leaks, heats for nothing or keeps back power is caught', () => {
  const cheat = (slug: string, spoil: (o: UnitOutput) => UnitOutput) => (s: string): AnyUnitModel | null => {
    const m = getUnitModel(s);
    return m && s === slug ? { ...m, solve: (i) => spoil(m.solve(i)) } : m;
  };
  const cycle = rankinePack({ kgH: 1e5, boilerBar: 80, steamTempC: 500, condenserBar: 0.08, turbinePct: 85, pumpPct: 80 });
  const leak = solvePack(line, cheat('mixer', (o) => ({ ...o, out: { out: { ...o.out.out, kmolH: kmolH(3999) } } })));
  assert.equal(leak.status, 'unbalanced');
  assert.match(leak.problem ?? '', /M loses or makes mass/);
  const hot = solvePack(cycle, cheat('condenser', (o) => ({ ...o, energyKW: { cooling: 0.999 * o.energyKW.cooling } })));
  assert.equal(hot.status, 'unbalanced');
  assert.match(hot.problem ?? '', /COND loses or makes energy/);
  const lazy = solvePack(cycle, cheat('generator', () => ({ out: {}, energyKW: { shaft: 100, electricity: -100 }, warnings: [], result: null })));
  assert.equal(lazy.status, 'unbalanced');
  assert.match(lazy.problem ?? '', /TURB sends .* GEN takes/);
});

console.log('\nLoops');
/** Feed joins what comes back; a share goes round again. Exact answer: loop flow = feed / (1 - share). */
const recycle = (sharePct: number, start = tap(1000)): PlantPackSpec => ({
  id: 'recycle', name: 'Recycle', industry: 'test', description: '',
  units: [
    { id: 'M', blockSlug: 'mixer', label: 'Tee' },
    { id: 'S', blockSlug: 'splitter', label: 'Split', initialPatch: { toAPct: sharePct } },
  ],
  feeds: [{ id: 'feed', toUnit: 'M', toPort: 'in_a', stream: tap(1000, 40) }],
  connections: [
    { id: 'round', fromUnit: 'M', fromPort: 'out', toUnit: 'S', toPort: 'in', kind: 'material' },
    { id: 'back', fromUnit: 'S', fromPort: 'out_a', toUnit: 'M', toPort: 'in_b', kind: 'material' },
  ],
  loopStarts: { back: start },
});
check('a loop settles on the exact answer, from any start, even when 99 % goes round again', () => {
  const notes: string[] = [];
  for (const share of [0, 30, 90, 99]) {
    for (const start of [tap(1), tap(1000), tap(300000, 5, 2)]) {
      const s = solved(solvePack(recycle(share, start)));
      rel(massKgH(s.streams.round), 1000 / (1 - share / 100), 1e-7, `loop flow at ${share} %`);
      rel(massKgH(s.streams['S.out_b']), 1000, 1e-7, 'what goes in comes out');
      if (start.pressureBar === 3 && massOf(start) < 500) notes.push(`${share} %: ${s.rounds} rounds`);
    }
  }
  return notes.join(', ');
});
function massOf(s: { kmolH: Readonly<Record<string, number>> }) { return s.kmolH.H2O * water.species.H2O.mw; }
check('a loop with no steady state is called that, not solved', () => {
  const s = solvePack(recycle(100));
  assert.equal(s.status, 'not-converged');
  assert.match(s.problem ?? '', /back/);
  assert.match(s.problem ?? '', /did not settle after \d+ rounds/);
  assert.ok(s.streams.round, 'the last attempt is still there to look at');
});
check('a loop with no first guess is refused, and names its machines', () => {
  const s = solvePack({ ...recycle(50), loopStarts: undefined });
  assert.equal(s.status, 'invalid');
  assert.match(s.problem ?? '', /M.*S|S.*M/);
  assert.match(s.problem ?? '', /loopStarts/);
});

console.log('\nThe propylene glycol plant, from data');
const cases = namedPgCases();
const random = randomPgCases(400);
/** Today's plant, called machine by machine, but reading the mixture from each pipe as the engine must. */
function byHand(input: PlantInput): PlantResult {
  const s1 = plantFeedStream(input.r100);
  const r = solvePlantReactor(input.r100, s1);
  const pipe = (s: { speciesKmolH: { po: number; pg: number } }) => conversionOf({ PO: s.speciesKmolH.po, PG: s.speciesKmolH.pg });
  const e = solvePlantCooler(input.e100, r.s2, pipe(r.s2));
  const d = solvePlantDrum(input.v102 ?? BASELINE_V102_INPUT, e.s3Pre);
  const t = solveCoupledColumn(input.t101, d.columnFeedRaw, pipe(d.columnFeedRaw));
  return judgePlant(input, { s1, ...r, ...e, ...d, columnFeed: t.s3, s4: t.s4, s5: t.s5, t101Res: t.col }, 0);
}
check('the comparison can see a change of one part in ten million', () => {
  const nudged = { ...BASELINE_PLANT_INPUT, t101: { ...BASELINE_PLANT_INPUT.t101, boilupKmolH: 240 * (1 + 1e-7) } };
  const { gap } = deepGap(byHand(BASELINE_PLANT_INPUT), byHand(nudged));
  assert.ok(gap > 1e-9 && gap < 1e-3, `${gap}`);
  assert.equal(deepGap({ a: 'OK' }, { a: 'TRIP' }).gap, Infinity);
});
check('the engine adds nothing but rounding: 1 part in 10⁹, every number, every setting', () => {
  let worst = { gap: 0, at: '' };
  for (const c of [...cases, ...random]) {
    const engine = solvePgPlant(c.input);
    // R-100 remembers its answers, so also check that the pipe gave it back the settings the feed was made from.
    const settings = deepGap(engine.r100.inputs, c.input.r100);
    const answer = deepGap(engine, byHand(c.input));
    const g = settings.gap > answer.gap ? settings : answer;
    if (g.gap > worst.gap) worst = { gap: g.gap, at: `${c.name}${g.at}` };
  }
  assert.ok(worst.gap < 1e-9, `worst ${worst.gap.toExponential(1)} at ${worst.at}`);
  return `${cases.length + random.length} plants, worst ${worst.gap.toExponential(1)}`;
});
/**
 * T-101's tray-by-tray answer meets its own overall balance. Where it does not, whatever is read off the
 * trays (top temperature, reboiler heat, flooding) is noise in today's plant, and there is nothing to match.
 */
const columnSolves = (r: PlantResult) => Math.abs(r.t101.stageProfiles[0].yLight - r.t101.xD) < 1e-3;
const OFF_THE_TRAYS = new Set(['reboiler heat', 'flooding']);
const HEADLINES: ReadonlyArray<readonly [string, (r: PlantResult) => number]> = [
  ['PG made', (r) => r.pgProdKgH], ['PG purity', (r) => r.pgPurityMassFrac], ['conversion', (r) => r.r100.conversion],
  ['cooler heat', (r) => r.e100.dutyKW], ['reboiler heat', (r) => r.t101.qrKW], ['condenser heat', (r) => r.t101.qcKW],
  ['flooding', (r) => r.t101.maxFloodFrac], ['overhead purity', (r) => r.t101.xD], ['bottoms light', (r) => 1 + r.t101.xB],
];
function sameAsToday(name: string, a: PlantResult, b: PlantResult, tempC: number): number {
  const trays = columnSolves(b);
  let worst = 0;
  for (const [what, read] of HEADLINES) {
    if (!trays && OFF_THE_TRAYS.has(what)) continue;
    rel(read(a), read(b), 1e-3, `${name}: ${what}`);
    worst = Math.max(worst, Math.abs(read(a) - read(b)) / Math.max(1e-12, Math.abs(read(b))));
  }
  for (const id of ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 'sVent'] as const) {
    if (trays || (id !== 's4' && id !== 's5')) near(a.streams[id].tempC, b.streams[id].tempC, tempC, `${name}: ${id} temperature`);
  }
  // A nearly empty pipe is judged against the plant's feed: 0.01 % of it, or 0.1 % of the pipe's own flow.
  const flows = (r: PlantResult) => [...Object.values(r.streams).flatMap((s) => [s.massFlowKgH, ...Object.values(s.speciesKmolH)]), r.t101.poSlipOverheadKgH];
  const today = flows(b);
  flows(a).forEach((f, i) => near(f, today[i], Math.max(1e-3 * today[i], 1e-4 * b.streams.s1.massFlowKgH), `${name}: flow ${i}`));
  assert.deepEqual(a.warnings, b.warnings, `${name}: alarms`);
  assert.deepEqual(a.unitStatus, b.unitStatus, `${name}: machine status`);
  assert.equal(a.overallStatus, b.overallStatus, `${name}: plant status`);
  assert.equal(a.t101.hydraulicRegime, b.t101.hydraulicRegime, `${name}: column regime`);
  return worst;
}
check('every setting the app uses gives today\'s numbers to 0.1 % and 0.05 °C, with the same alarms', () => {
  let worst = 0;
  for (const c of cases) {
    const today = solvePlant(c.input);
    assert.ok(columnSolves(today), `${c.name}: today's column does not close`);
    worst = Math.max(worst, sameAsToday(c.name, solvePgPlant(c.input), today, 0.05));
  }
  return `${cases.length} settings, worst ${(100 * worst).toFixed(3)} %`;
});
check('random settings match too, to 0.1 % and 0.25 °C, with the same alarms', () => {
  let worst = 0; let open = 0;
  for (const c of random) {
    const today = solvePlant(c.input);
    if (!columnSolves(today)) open += 1;
    worst = Math.max(worst, sameAsToday(c.name, solvePgPlant(c.input), today, 0.25));
  }
  return `${random.length} settings, worst ${(100 * worst).toFixed(3)} %; at ${open} of them today's column does not close, so its tray readings were not compared`;
});
check('the engine says so when the column does not close', () => {
  for (const c of random) {
    const today = byHand(c.input);
    const warned = solved(solvePack(pgPlantPack(c.input))).units['T-101'].warnings.some((w) => w.code === 'TRAYS_NOT_CLOSED');
    assert.equal(warned, !columnSolves(today), c.name);
  }
});
check('it passes every law today\'s plant passes, and fails none that today\'s plant does not', () => {
  const verdict = (r: PlantResult) => {
    try { assertPlantResultInvariants(r, 'x'); return 'passes'; } catch (e) { return (e as Error).message.replace(/[-\d.e+]+/g, '#'); }
  };
  let short = 0;
  for (const c of [...cases, ...random]) {
    const today = verdict(solvePlant(c.input));
    assert.equal(verdict(solvePgPlant(c.input)), today, c.name);
    if (today !== 'passes') short += 1;
  }
  assert.equal(verdict(solvePgPlant(BASELINE_PLANT_INPUT)), 'passes');
  return `${cases.length + random.length} settings; at ${short} of them today's plant caps its overhead at 99.99 % and misses its own light balance, and so does this`;
});
check('mass and energy close round every machine and round the plant', () => {
  let worst = 0;
  for (const c of [...cases, ...random]) {
    const s = solved(solvePack(pgPlantPack(c.input)));
    for (const u of Object.values(s.units)) worst = Math.max(worst, u.massErrRel, u.energyErrRel);
    worst = Math.max(worst, s.balance.massErrRel, s.balance.energyErrRel);
  }
  assert.ok(worst < 1e-9, `worst ${worst}`);
  return `worst ${worst.toExponential(1)}`;
});
check('R-100 refuses a feed its data does not cover', () => {
  const pack = pgPlantPack(BASELINE_PLANT_INPUT);
  const feed = pack.feeds![0];
  const s = solvePack({ ...pack, feeds: [{ ...feed, stream: { ...feed.stream, kmolH: { ...feed.stream.kmolH, PG: 5 } } }] });
  assert.equal(s.status, 'refused');
  assert.match(s.problem ?? '', /R-100/);
});

console.log('\nA steam cycle, against the textbooks');
check('Moran & Shapiro example 8.1: saturated steam at 80 bar, condenser at 0.08 bar', () => {
  const s = solved(solvePack(rankinePack({ kgH: 3.77e5, boilerBar: 80, steamTempC: null, condenserBar: 0.08, turbinePct: 100, pumpPct: 100 })));
  const f = cycleFigures(s);
  near(f.efficiencyPct, 37.1, 0.1, 'efficiency');
  near(f.backWorkPct, 0.84, 0.01, 'share of the turbine the pump takes');
  rel(f.netKW, 100_000, 0.003, 'net power');
  rel(f.heatInKW, 269_770, 0.003, 'heat in');
  rel(f.heatOutKW, 169_750, 0.003, 'heat out');
  near(s.streams.exhaust.vapourFrac, 0.6745, 0.001, 'exhaust dryness');
  return `${f.efficiencyPct.toFixed(2)} % efficient, ${(f.netKW / 1000).toFixed(1)} MW`;
});
check('Moran & Shapiro example 8.2: the same with an 85 % turbine and pump', () => {
  const f = cycleFigures(solved(solvePack(rankinePack({ kgH: 4.449e5, boilerBar: 80, steamTempC: null, condenserBar: 0.08, turbinePct: 85, pumpPct: 85 }))));
  near(f.efficiencyPct, 31.4, 0.1, 'efficiency');
  rel(f.netKW, 100_000, 0.004, 'net power');
});
check('Çengel & Boles example 10-1: 30 bar and 350 °C, condenser at 0.75 bar', () => {
  const s = solved(solvePack(rankinePack({ kgH: 3600, boilerBar: 30, steamTempC: 350, condenserBar: 0.75, turbinePct: 100, pumpPct: 100 })));
  const f = cycleFigures(s);
  near(f.efficiencyPct, 26.0, 0.05, 'efficiency');
  near(f.heatInKW, 2728.6, 1.5, 'heat in, kJ/kg');
  near(f.heatOutKW, 2018.6, 1.5, 'heat out, kJ/kg');
  near(s.units.PUMP.powerKW, 3.03, 0.02, 'pump, kJ/kg');
  near(s.streams.exhaust.vapourFrac, 0.886, 0.001, 'exhaust dryness');
});
check('no cycle beats Carnot, a hotter boiler or a colder condenser always helps, and every loop closes', () => {
  const r = rng(7);
  for (let i = 0; i < 60; i++) {
    const c = { kgH: 1e4 + 1e5 * r(), boilerBar: 10 + 140 * r(), steamTempC: 400 + 200 * r(), condenserBar: 0.05 + 0.5 * r(), turbinePct: 70 + 25 * r(), pumpPct: 60 + 30 * r() };
    const s = solved(solvePack(rankinePack(c)));
    const f = cycleFigures(s);
    assert.ok(f.efficiencyPct < 100 * (1 - (s.streams.condensate.tempC + 273.15) / (c.steamTempC + 273.15)), 'Carnot');
    assert.ok(cycleFigures(solved(solvePack(rankinePack({ ...c, steamTempC: c.steamTempC + 40 })))).efficiencyPct > f.efficiencyPct, 'hotter steam');
    assert.ok(cycleFigures(solved(solvePack(rankinePack({ ...c, condenserBar: c.condenserBar * 0.8 })))).efficiencyPct > f.efficiencyPct, 'colder condenser');
    near(f.heatInKW - f.heatOutKW, f.netKW, 1e-6 * f.heatInKW, 'heat in less heat out is the net power');
    assert.ok(s.balance.energyErrRel < 1e-8 && s.balance.massErrRel < 1e-8);
    for (const st of Object.values(s.streams)) rel(st.enthalpyKW, (water.atEnthalpy(st.kmolH, (3600 * st.enthalpyKW) / massKgH(st), st.pressureBar).hKJkg * massKgH(st)) / 3600, 1e-9, 'state');
  }
});
check('the shaft carries power from the turbine to the generator', () => {
  const s = solved(solvePack(rankinePack({ kgH: 1e5, boilerBar: 80, steamTempC: 500, condenserBar: 0.08, turbinePct: 85, pumpPct: 80, generatorPct: 98 })));
  near(s.units.GEN.powerKW, -s.units.TURB.powerKW - 0.98 * -s.units.TURB.powerKW, 1e-6, 'the generator keeps only its loss');
  rel(-s.units.GEN.energyKW.electricity, 0.98 * -s.units.TURB.powerKW, 1e-12, 'electricity');
});
check('a condenser above the boiler, or a wet pump, is refused or flagged', () => {
  const s = solvePack(rankinePack({ kgH: 1e5, boilerBar: 5, steamTempC: 300, condenserBar: 10, turbinePct: 85, pumpPct: 80 }));
  assert.equal(s.status, 'refused');
  assert.match(s.problem ?? '', /PUMP.*10 bar/);
  const wet = solved(solvePack(rankinePack({ kgH: 1e5, boilerBar: 80, steamTempC: null, condenserBar: 0.08, turbinePct: 85, pumpPct: 80 })));
  assert.ok(wet.warnings.some((w) => w.unit === 'TURB' && w.code === 'WET_EXHAUST'));
});
check('the boiler from the lab drives a turbine, with blowdown made up by fresh water', () => {
  const s = solved(solvePack(boilerHousePack({ makeUpKgH: 400, blowdownPct: 4 })));
  rel(massKgH(s.streams.feedwater), 10_000, 1e-6, '400 kg/h in and 4 % out settles at 10 t/h');
  const b = s.units['B-101'].result as import('../src/lib/boiler/schema').BoilerResult;
  rel(s.units['B-101'].heatKW, b.heat.steam + b.heat.blowdown, 0.002, 'heat into the water agrees with the lab');
  assert.ok(s.warnings.some((w) => w.code === 'WET_EXHAUST'), 'saturated steam makes a wet exhaust');
  const tooMuch = solvePack(boilerHousePack({ makeUpKgH: 700, blowdownPct: 4 }));
  assert.equal(tooMuch.status, 'refused');
  assert.match(tooMuch.problem ?? '', /B-101/);
  return `${s.rounds} rounds, ${(-s.units.TURB.powerKW).toFixed(0)} kW`;
});

console.log('\nThe contract');
check('a machine that has a lab uses the same port names in a plant', () => {
  for (const m of UNIT_MODELS) {
    const block = getMachineBlock(m.slug);
    if (!block) continue;
    for (const p of m.ports) {
      const b = block.ports.find((x) => x.id === p.id);
      if (b) assert.ok(b.kind === p.kind, `${m.slug}.${p.id}`);
    }
    for (const p of block.ports) if (p.kind === 'material' && p.direction === 'in' && p.id === 'feed_in') assert.ok(m.ports.some((x) => x.id === p.id), `${m.slug} lost ${p.id}`);
  }
  assert.equal(new Set(UNIT_MODELS.map((m) => m.slug)).size, UNIT_MODELS.length);
});
check('fast enough for a live slider: the budget validate:plant sets', () => {
  const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const at = (i: number): PlantInput => ({
    ...BASELINE_PLANT_INPUT,
    r100: { ...BASELINE_PLANT_INPUT.r100, feedTempC: 19.013 + i * 0.137 },
    e100: { ...BASELINE_PLANT_INPUT.e100, mColdKgS: 4.507 + i * 0.031 },
  });
  const time = (f: () => unknown) => { const t0 = performance.now(); f(); return performance.now() - t0; };
  const fresh = median(Array.from({ length: 40 }, (_, i) => time(() => solvePgPlant(at(i)))));
  const again = median(Array.from({ length: 40 }, () => time(() => solvePgPlant(at(0)))));
  const steam = median(Array.from({ length: 40 }, (_, i) => time(() => solvePack(rankinePack({ kgH: 1e5, boilerBar: 80 + i, steamTempC: 500, condenserBar: 0.08, turbinePct: 85, pumpPct: 80 })))));
  assert.ok(fresh < 4 && again < 0.2 && steam < 4, `fresh ${fresh.toFixed(2)} ms, repeated ${again.toFixed(3)} ms, steam ${steam.toFixed(2)} ms`);
  return `PG plant ${fresh.toFixed(2)} ms, repeated ${again.toFixed(3)} ms; steam cycle ${steam.toFixed(2)} ms`;
});

console.log(`\nPlant engine: ${passed} checks passed.`);
