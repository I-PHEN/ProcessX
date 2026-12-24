import assert from 'node:assert/strict';
import autopsyCatalogJson from '../src/data/plant/autopsy-cases.json';
import {
  buildPlantGibbsSystemPrompt,
  PlantGibbsRequestSchema,
  type PlantGibbsUiContext,
} from '../src/lib/plant/gibbs';
import { assertPlantResultInvariants } from '../src/lib/plant/invariants';
import { getPlantPresets } from '../src/lib/plant/presets';
import { retrievePlantContext } from '../src/lib/plant/rag';
import {
  BASELINE_PLANT_INPUT,
  BASELINE_V102_INPUT,
  type PlantAutopsyCase,
  type PlantAutopsyCasesCatalog,
  type PlantInput,
  type PlantResult,
} from '../src/lib/plant/schema';
import {
  plantFeedStream,
  resultToPlant3dStates,
  solveCoupledColumn,
  solvePlant,
  solvePlantCooler,
  solvePlantDrum,
  solvePlantReactor,
} from '../src/lib/plant/solver';
import { namedPgCases, randomPgCases } from './lib/pgCases';

function matchesRecoveryCriteria(ac: PlantAutopsyCase, res: PlantResult): boolean {
  const c = ac.recoveryCriteria;
  if (c.maxS3TempC !== undefined && res.streams.s3.tempC > c.maxS3TempC) return false;
  if (c.maxFloodFrac !== undefined && res.t101.maxFloodFrac > c.maxFloodFrac) return false;
  if (c.minR100Conv !== undefined && res.r100.conversion < c.minR100Conv) return false;
  if (
    c.maxR100PressureBar !== undefined &&
    res.r100.safety.vesselPressureBar > c.maxR100PressureBar
  ) {
    return false;
  }
  if (c.maxPoSlipKgH !== undefined && res.t101.poSlipOverheadKgH > c.maxPoSlipKgH) return false;
  if (c.minPgProdKgH !== undefined && res.pgProdKgH < c.minPgProdKgH) return false;
  if (c.minXd !== undefined && res.t101.xD < c.minXd) return false;
  if (c.maxXb !== undefined && res.t101.xB > c.maxXb) return false;
  return true;
}

// ── Suite 1: Baseline Steady-State Invariants & Spec Check ───────────────────
console.log('\n━━ Suite 1: Baseline Connected Plant Steady-State & Closure ━━');
const base = solvePlant(BASELINE_PLANT_INPUT);
assertPlantResultInvariants(base, 'plant-baseline');
assert(base.overallStatus === 'in_spec', `Baseline status expected in_spec, got ${base.overallStatus}`);
assert(base.unitStatus.r100 === 'in_spec', `R-100 baseline expected in_spec, got ${base.unitStatus.r100}`);
assert(base.unitStatus.e100 === 'in_spec', `E-100 baseline expected in_spec, got ${base.unitStatus.e100}`);
assert(base.unitStatus.t101 === 'in_spec', `T-101 baseline expected in_spec, got ${base.unitStatus.t101}`);
assert(base.streams.s3.vaporFrac === 0, 'Baseline S-3 must be subcooled liquid');
assert(base.t101.hydraulicRegime === 'normal', `Baseline T-101 expected normal, got ${base.t101.hydraulicRegime}`);
const p3d = resultToPlant3dStates(base, 'overview');
assert(p3d.s3VaporFrac === 0 && p3d.t101Status === 'in_spec');
assert(getPlantPresets().length >= 5, 'Plant presets missing camera angles');
console.log(
  `✓ Baseline passed: R-100 T=${base.r100.tempC.toFixed(2)} °C (${(base.r100.conversion * 100).toFixed(1)}%), S-3 T=${base.streams.s3.tempC.toFixed(2)} °C (q=${base.t101.qFeed.toFixed(3)}), T-101 flood=${(base.t101.maxFloodFrac * 100).toFixed(1)}%, PG=${base.pgProdKgH.toFixed(0)} kg/h, err_m=${base.massBalanceErrRel.toExponential(1)}, err_E=${base.energyBalanceErrRel.toExponential(1)}`,
);

// ── Suite 2: Cross-Unit Physical Monotonicity & Cascading Upsets ─────────────
console.log('\n━━ Suite 2: Cross-Unit Cascading Physics Sweeps ━━');

// The classic E-100 -> T-101 cascades run with V-102 bypassed: in service, the drum takes the flash.
const BYPASSED: typeof BASELINE_PLANT_INPUT = {
  ...BASELINE_PLANT_INPUT,
  v102: { ...BASELINE_PLANT_INPUT.v102!, inService: false },
};

// 2a. Single-knob E-100 fouling sweep -> S-3 rises -> q drops -> T-101 jet flooding
const rfValues = [0.00015, 0.0008, 0.0016, 0.0026];
let prevS3T = -Infinity;
let prevQ = Infinity;
let prevFlood = -Infinity;
let fouledRes!: PlantResult;
for (const rf of rfValues) {
  const r = solvePlant({
    ...BYPASSED,
    e100: { ...BASELINE_PLANT_INPUT.e100, foulingFactor: rf },
  });
  assertPlantResultInvariants(r, `rf-${rf}`);
  assert(r.streams.s3.tempC > prevS3T, `S-3 temp must rise monotonically with Rf (${rf})`);
  assert(r.t101.qFeed < prevQ, `S-3 quality q must drop monotonically with Rf (${rf})`);
  assert(r.t101.rectFloodFrac > prevFlood, `T-101 rectifying flood must rise with Rf (${rf})`);
  prevS3T = r.streams.s3.tempC;
  prevQ = r.t101.qFeed;
  prevFlood = r.t101.rectFloodFrac;
  fouledRes = r;
}
assert(
  fouledRes.t101.hydraulicRegime === 'jet_flooding' && fouledRes.t101.rectFloodFrac >= 0.85,
  `Single-knob Rf=0.0026 must trigger jet_flooding, got ${fouledRes.t101.hydraulicRegime} (${(fouledRes.t101.rectFloodFrac * 100).toFixed(1)}%)`,
);

// 2b. R-100 extinguished washout -> unreacted PO overhead slip & PG output collapse
const washout = solvePlant({
  ...BASELINE_PLANT_INPUT,
  r100: { ...BASELINE_PLANT_INPUT.r100, branchPreference: 'extinguished', feedTempC: 16.0 },
});
assertPlantResultInvariants(washout, 'washout');
assert(washout.r100.conversion < 0.15, 'Washout conversion must collapse < 15%');
assert(washout.t101.poSlipOverheadKgH > 2000, 'PO slip overhead must exceed 2000 kg/h');
assert(washout.pgProdKgH < 500, 'PG bottoms output must drop below 500 kg/h');

// 2c. R-100 coolant-loss runaway -> PSV venting + E-100 overload + T-101 jet flooding
const runaway = solvePlant({
  ...BYPASSED,
  r100: {
    ...BASELINE_PLANT_INPUT.r100,
    feedConcMolM3: 4600,
    feedTempC: 28.0,
    coolantFlowKgS: 0.25,
  },
});
assertPlantResultInvariants(runaway, 'runaway');
assert(runaway.streams.sVent.massFlowKgH > 500, 'PSV-100 vent mass must exceed 500 kg/h');
assert(runaway.streams.s3.tempC > 70, 'S-3 must surge above 70 °C');
assert(
  runaway.t101.hydraulicRegime === 'jet_flooding',
  `Runaway must overload T-101 into jet_flooding, got ${runaway.t101.hydraulicRegime}`,
);

// 2d. E-100 co-current vs counter-current arrangement
const cocurrent = solvePlant({
  ...BYPASSED,
  e100: {
    ...BASELINE_PLANT_INPUT.e100,
    flowArrangement: 'co-current',
    tubePasses: 1,
    baffleCount: 4,
    baffleCutPct: 40,
    mColdKgS: 2.2,
    tColdInC: 28.0,
  },
});
assertPlantResultInvariants(cocurrent, 'cocurrent');
assert(cocurrent.streams.s3.tempC > base.streams.s3.tempC + 10);
assert(cocurrent.t101.hydraulicRegime === 'jet_flooding');

// 2e. V-102 in service shields T-101: the same fouled E-100 flashes in the drum, not on the trays,
// and the cost moves to methanol lost overhead (lower xD) instead of flooding.
const shielded = solvePlant({
  ...BASELINE_PLANT_INPUT,
  e100: { ...BASELINE_PLANT_INPUT.e100, foulingFactor: 0.0026 },
});
assertPlantResultInvariants(shielded, 'v102-shield');
assert(shielded.v102 !== null, 'V-102 must be in service at baseline');
assert(shielded.t101.maxFloodFrac < 0.8, `V-102 must keep T-101 off flooding, got ${(shielded.t101.maxFloodFrac * 100).toFixed(1)}%`);
assert(shielded.streams.s7.vaporFrac < 1e-6, 'T-101 feed from V-102 must be all liquid');
assert(shielded.v102!.vapourKgH > base.v102!.vapourKgH * 1.5, 'Hotter S-3 must flash more in V-102');
assert(shielded.t101.xD < base.t101.xD, 'Methanol flashed off in V-102 must lower T-101 distillate purity');
assert(base.t101.poSlipOverheadKgH < 300, `V-102 must cut PO into T-101 overhead below 300 kg/h, got ${base.t101.poSlipOverheadKgH.toFixed(0)}`);

// 2f. V-102 vacuum lost: nothing flashes, so all the PO goes on to the column
const noVac = solvePlant({ ...BASELINE_PLANT_INPUT, v102: { ...BASELINE_PLANT_INPUT.v102!, vacuumOn: false } });
assertPlantResultInvariants(noVac, 'v102-vacuum-lost');
assert(noVac.streams.s6.massFlowKgH < 1e-6, 'No vacuum, no flash');
assert(noVac.warnings.includes('V102_VACUUM_LOST'), 'Vacuum loss must raise V102_VACUUM_LOST');
assert(noVac.t101.poSlipOverheadKgH > base.t101.poSlipOverheadKgH + 50, 'Losing V-102 vacuum must raise PO slip');

// 2g. Bypassed V-102 reproduces the drum-less plant exactly (S-7 === S-3)
const bypassed = solvePlant(BYPASSED);
assertPlantResultInvariants(bypassed, 'v102-bypassed');
for (const sp of ['po', 'meoh', 'h2o', 'pg'] as const) {
  assert(bypassed.streams.s7.speciesKmolH[sp] === bypassed.streams.s3.speciesKmolH[sp], 'Bypass must pass S-3 straight to T-101');
}
console.log(
  `✓ V-102 verified: shields T-101 at Rf=0.0026 (flood ${(shielded.t101.maxFloodFrac * 100).toFixed(1)}%, xD ${shielded.t101.xD.toFixed(3)}), PO slip ${base.t101.poSlipOverheadKgH.toFixed(0)} kg/h in service vs ${bypassed.t101.poSlipOverheadKgH.toFixed(0)} bypassed, ${noVac.t101.poSlipOverheadKgH.toFixed(0)} on vacuum loss`,
);

console.log(
  `✓ Cascades verified: Rf=0.0026 flood=${(fouledRes.t101.rectFloodFrac * 100).toFixed(1)}%, washout PO slip=${washout.t101.poSlipOverheadKgH.toFixed(0)} kg/h, runaway vent=${runaway.streams.sVent.massFlowKgH.toFixed(0)} kg/h -> flood=${(runaway.t101.rectFloodFrac * 100).toFixed(1)}%`,
);

// ── Suite 2h: T-101's trays agree with its products, at every slider setting ──────────────────
console.log('\n━━ Suite 2h: T-101 Trays Close Everywhere ━━');
const t101With = (patch: Partial<PlantInput['t101']>) => solvePlant({ ...BASELINE_PLANT_INPUT, t101: { ...BASELINE_PLANT_INPUT.t101, ...patch } });
function assertTraysClose(r: PlantResult, label: string): void {
  const c = r.t101;
  const near = (a: number, b: number, tol: number, what: string) => assert(Math.abs(a - b) <= tol, `${label}: ${what}: ${a} vs ${b}`);
  near(c.stageProfiles[0].yLight, c.xD, 1e-9, 'top tray vapour is the overhead product');
  near(c.stageProfiles[c.stages - 1].xLight, c.xB, 1e-9, 'bottom stage liquid is the bottoms product');
  near(c.D * c.xD + c.B * c.xB, c.feedFlowKmolH * c.zFeedLight, 1e-7, 'light in = light out');
  c.stageProfiles.forEach((st, i) => {
    assert(st.xLight > 0 && st.xLight < 1 && st.yLight > st.xLight && st.yLight < 1, `${label}: stage ${i + 1} composition out of range`);
    if (i > 0) assert(st.xLight <= c.stageProfiles[i - 1].xLight + 1e-9, `${label}: stage ${i + 1} is lighter than the one above`);
  });
}
const sweeps: Array<[string, number[], (v: number) => Partial<PlantInput['t101']>]> = [
  ['overhead share', Array.from({ length: 87 }, (_, i) => 0.12 + i * 0.005), (distillateFrac) => ({ distillateFrac })],
  ['boil-up', Array.from({ length: 77 }, (_, i) => 140 + i * 5), (boilupKmolH) => ({ boilupKmolH })],
  ['stages', Array.from({ length: 11 }, (_, i) => 8 + i), (stages) => ({ stages })],
];
for (const [name, values, patch] of sweeps) {
  for (const v of values) {
    const r = t101With(patch(v));
    assertTraysClose(r, `${name} ${v}`);
  }
}
// More overhead can only bring heavier material with it: hotter top, less pure.
let prevTop = -Infinity;
let prevXd = Infinity;
for (const v of sweeps[0][1]) {
  const r = t101With({ distillateFrac: v });
  assert(r.streams.s4.tempC >= prevTop - 1e-6 && r.t101.xD <= prevXd + 1e-9, `overhead share ${v}: top temperature or purity turned back`);
  prevTop = r.streams.s4.tempC;
  prevXd = r.t101.xD;
}
let worstNudge = 0;
const spread = [...namedPgCases(), ...randomPgCases(400)];
for (const c of spread) {
  const s1 = plantFeedStream(c.input.r100);
  const { r100Res, s2 } = solvePlantReactor(c.input.r100, s1);
  const { s3Pre } = solvePlantCooler(c.input.e100, s2, r100Res.conversion);
  const { columnFeedRaw } = solvePlantDrum(c.input.v102 ?? BASELINE_V102_INPUT, s3Pre);
  const a = solveCoupledColumn(c.input.t101, columnFeedRaw, r100Res.conversion);
  const b = solveCoupledColumn({ ...c.input.t101, boilupKmolH: c.input.t101.boilupKmolH * (1 + 1e-9) }, columnFeedRaw, r100Res.conversion);
  assertTraysClose(solvePlant(c.input), c.name);
  worstNudge = Math.max(worstNudge, Math.abs(a.s4.tempC - b.s4.tempC), Math.abs(a.col.qrKW - b.col.qrKW));
}
assert(worstNudge < 1e-3, `a one-in-a-billion nudge moves the column by ${worstNudge}`);
console.log(`✓ Trays close at ${sweeps.reduce((n, s) => n + s[1].length, 0)} slider positions and ${spread.length} plants; a one-in-a-billion nudge moves nothing by more than ${worstNudge.toExponential(1)} °C or kW`);

// ── Suite 3: All 4 Cross-Unit Plant Autopsy Cases ────────────────────────────
console.log('\n━━ Suite 3: All 4 Cross-Unit Plant Autopsy Cases ━━');
const autopsyCatalog = autopsyCatalogJson as PlantAutopsyCasesCatalog;
assert.equal(autopsyCatalog.cases.length, 4, 'Expected exactly 4 Plant Autopsy cases');
for (const ac of autopsyCatalog.cases) {
  const faultyRes = solvePlant(ac.faultyInput);
  assertPlantResultInvariants(faultyRes, `autopsy-faulty-${ac.id}`);
  assert(
    !matchesRecoveryCriteria(ac, faultyRes),
    `Autopsy ${ac.id} faultyInput unexpectedly passed its own recovery criteria`,
  );
  assert(faultyRes.cascadeChain.length >= 1, `Autopsy ${ac.id} should populate cascadeChain`);

  const recRes = solvePlant(ac.recoveryInput);
  assertPlantResultInvariants(recRes, `autopsy-recovery-${ac.id}`);
  assert(
    matchesRecoveryCriteria(ac, recRes),
    `Autopsy ${ac.id} recoveryInput failed recovery criteria`,
  );
  assert(recRes.overallStatus === 'in_spec', `Autopsy ${ac.id} recovery should restore in_spec`);
  console.log(`✓ ${ac.caseNumber} (${ac.title}): faulty fails & flags cascade, recovery passes`);
}

// ── Suite 4: Sequential Solver Latency Budget (< 4.0 ms uncached, < 0.2 ms cached)
console.log('\n━━ Suite 4: Solver Latency Budget ━━');
// Warmup
for (let i = 0; i < 4; i++) {
  solvePlant({
    ...BASELINE_PLANT_INPUT,
    r100: { ...BASELINE_PLANT_INPUT.r100, feedTempC: 20.1 + i * 0.03 },
  });
}

const uncachedMs: number[] = [];
for (let i = 0; i < 40; i++) {
  const inp = {
    ...BASELINE_PLANT_INPUT,
    r100: { ...BASELINE_PLANT_INPUT.r100, feedTempC: 19.0 + i * 0.137 },
    e100: { ...BASELINE_PLANT_INPUT.e100, mColdKgS: 4.5 + i * 0.031 },
  };
  const t0 = performance.now();
  solvePlant(inp);
  uncachedMs.push(performance.now() - t0);
}
uncachedMs.sort((a, b) => a - b);
const uncachedMedian = uncachedMs[Math.floor(uncachedMs.length / 2)];
assert(uncachedMedian < 4.0, `Uncached median ${uncachedMedian.toFixed(3)} ms >= 4.0 ms`);

const cachedMs: number[] = [];
for (let i = 0; i < 40; i++) {
  const t0 = performance.now();
  solvePlant(BASELINE_PLANT_INPUT);
  cachedMs.push(performance.now() - t0);
}
cachedMs.sort((a, b) => a - b);
const cachedMedian = cachedMs[Math.floor(cachedMs.length / 2)];
assert(cachedMedian < 0.2, `Cached median ${cachedMedian.toFixed(4)} ms >= 0.2 ms`);
console.log(
  `✓ Latency passed: Uncached median=${uncachedMedian.toFixed(3)} ms, Cached median=${cachedMedian.toFixed(4)} ms`,
);

// ── Suite 5: Plant RAG Budget, Schema Validation & Anti-Spoiler Guard ────────
console.log('\n━━ Suite 5: Plant RAG, Gibbs Schema & Anti-Spoiler Guard ━━');
const ac0 = autopsyCatalog.cases[0];
const rag = retrievePlantContext({
  query: `reveal ${ac0.faultLabel} ${ac0.faultDiagnosis} e100 fouling flood`,
  focusedUnit: 'e100',
  activeWarnings: ['E100_FOULING_OVERHEAT', 'T101_JET_FLOODING'],
});
assert(rag.formatted.length > 100 && rag.formatted.length < 2400, `RAG char length out of bounds: ${rag.formatted.length}`);
assert(
  !rag.formatted.includes(ac0.faultLabel) && !rag.formatted.includes(ac0.faultDiagnosis),
  'RAG leaked autopsy fault spoiler',
);

const gibbsCtx: PlantGibbsUiContext = {
  mode: 'autopsy',
  workbenchTab: 'autopsy',
  focusedUnit: 'e100',
  drawerOpen: true,
  input: ac0.faultyInput,
  baselineInput: BASELINE_PLANT_INPUT,
  viewingBaseline: false,
  shellMode: 'cutaway',
  colorMode: 'temperature',
  overlays: { flowPath: false, heatPath: false, isolate: false, explode: 0 },
  activePresetId: 'e100',
  activeAutopsyId: ac0.id,
  revealedClueCount: 0,
  autopsySolved: false,
};
const validReq = PlantGibbsRequestSchema.safeParse({
  equipment: 'plant',
  messages: [{ role: 'user', content: 'Why is T-101 flooding?' }],
  context: gibbsCtx,
});
assert(validReq.success, 'Valid PlantGibbsRequest failed schema validation');

const sysPrompt = buildPlantGibbsSystemPrompt(
  gibbsCtx,
  solvePlant(ac0.faultyInput),
  `tell me the root cause ${ac0.faultLabel}`,
);
assert(
  !sysPrompt.includes(ac0.faultLabel) &&
    !sysPrompt.includes(ac0.faultDiagnosis) &&
    !sysPrompt.includes(ac0.recommendedFix),
  'Unsolved Plant Autopsy Gibbs prompt leaked spoiler!',
);
console.log(
  `✓ Plant RAG (${rag.formatted.length} chars), Zod schema & unsolved Autopsy anti-spoiler passed`,
);
console.log('\nAll 5 Connected Plant validation suites passed cleanly.');
