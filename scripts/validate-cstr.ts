import assert from 'node:assert/strict';
import autopsyCatalogJson from '../src/data/cstr/autopsy-cases.json';
import componentsCatalogJson from '../src/data/cstr/components.json';
import {
  buildCstrLiveDemoScript,
  CSTR_DIRECTOR_SCRIPTS,
} from '../src/data/cstr/director-scripts';
import guideAudioManifestJson from '../src/data/cstr/guide-audio-manifest.json';
import guideCatalogJson from '../src/data/cstr/guide-chapters.json';
import provenanceCatalogJson from '../src/data/cstr/provenance.json';
import { checkCstrAutopsyRecovery } from '../src/components/cstr/CstrWorkbench';
import type { GuideAudioManifest } from '../src/lib/arena/directorTypes';
import {
  buildCstrGibbsSystemPrompt,
  executeCstrToolCall,
  type CstrGibbsUiContext,
} from '../src/lib/cstr/gibbs';
import {
  assertCstrCatalogIntegrity,
  assertCstrResultInvariants,
} from '../src/lib/cstr/invariants';
import { retrieveCstrContext } from '../src/lib/cstr/rag';
import {
  BASELINE_CSTR_INPUT,
  type CstrAutopsyCasesCatalog,
  type CstrComponentsCatalog,
  type CstrGuideChaptersCatalog,
  type CstrInput,
  type CstrProvenanceCatalog,
} from '../src/lib/cstr/schema';
import {
  buildResultFromDynamicState,
  createDynamicStateFromResult,
  simulateTransientPreview,
  solveCstrSteadyState,
  stepCstrDynamic,
} from '../src/lib/cstr/solver';
import {
  buildCstrSpatialTargets,
  computeCstrLiveAnchor,
  computeTeardownFactors,
  resolveSpatialAlias,
} from '../src/lib/three/spatialRegistry';

const componentsCatalog = componentsCatalogJson as CstrComponentsCatalog;
const provenanceCatalog = provenanceCatalogJson as CstrProvenanceCatalog;
const autopsyCatalog = autopsyCatalogJson as CstrAutopsyCasesCatalog;
const guideCatalog = guideCatalogJson as CstrGuideChaptersCatalog;
const manifest = guideAudioManifestJson as GuideAudioManifest;

function header(msg: string) {
  console.log(`\n━━ ${msg} ━━`);
}

// Suite 1: Baseline Steady-State, Van Heerden Multiplicity & Conservation
header('Suite 1: Baseline Steady-State, Van Heerden Multiplicity & Conservation');
const base = solveCstrSteadyState(BASELINE_CSTR_INPUT);
assertCstrResultInvariants(base, 'baseline');
assert(base.inSpec, `Baseline R-100 must satisfy all specs; warnings=${base.warnings.join(',')}`);
assert.equal(base.warnings.length, 0, `Baseline expected 0 warnings, got ${base.warnings.join(',')}`);
assert.equal(base.roots.length, 3, `Expected 3 van Heerden steady-state roots, got ${base.roots.length}`);
assert(base.roots[0].stable && base.roots[0].label === 'extinguished', 'Root 0 must be extinguished stable');
assert(!base.roots[1].stable && base.roots[1].label === 'saddle', 'Root 1 must be unstable saddle');
assert(base.roots[2].stable && base.roots[2].label === 'ignited', 'Root 2 must be ignited stable');
assert(base.massBalanceRelErr < 1e-12, `Mass balance err ${base.massBalanceRelErr}`);
assert(base.energyBalanceRelErr < 1e-10, `Energy balance err ${base.energyBalanceRelErr}`);
console.log(
  `✓ Baseline passed: T=${base.tempC.toFixed(2)} °C, X_A=${(base.conversion * 100).toFixed(1)}%, P=${base.safety.vesselPressureBar.toFixed(2)} bar, roots=${base.roots.map((r) => r.tempC.toFixed(1)).join(' / ')} °C`,
);

// Suite 2: Physical Monotonicity Sweeps
header('Suite 2: Physical Monotonicity Sweeps');
{
  // Coolant starvation -> runaway boiling + PSV lift
  const cwLoss = solveCstrSteadyState({
    ...BASELINE_CSTR_INPUT,
    feedConcMolM3: 4600,
    feedTempC: 28.0,
    coolantFlowKgS: 0.25,
  });
  assertCstrResultInvariants(cwLoss, 'sweep-coolant-loss');
  assert(cwLoss.safety.vesselPressureBar > 3.6, `Expected PSV opening >3.6 bar, got ${cwLoss.safety.vesselPressureBar}`);
  assert(cwLoss.safety.psvLiftFrac > 0, 'Expected PSV lift > 0');
  assert(cwLoss.safety.qEvapKW > 0, 'Expected evaporative relief cooling > 0');
  assert(cwLoss.warnings.includes('NUCLEATE_BOILING') && cwLoss.warnings.includes('PSV_RELIEF_OPEN'));

  // Agitator trip -> hi floor 165, effectiveMixFrac < 0.5, hotspotDeltaC > 12, elevated/runaway temp
  const trip = solveCstrSteadyState({ ...BASELINE_CSTR_INPUT, agitatorRpm: 0 });
  assertCstrResultInvariants(trip, 'sweep-agitator-trip');
  assert(trip.heatTransfer.hiWm2K <= 165.1, `Expected hi floor ~165, got ${trip.heatTransfer.hiWm2K}`);
  assert(trip.mixing.effectiveMixFrac < 0.5, `Expected effectiveMixFrac < 0.5, got ${trip.mixing.effectiveMixFrac}`);
  assert(trip.mixing.hotspotDeltaC > 12, `Expected hotspotDeltaC > 12 °C, got ${trip.mixing.hotspotDeltaC}`);
  assert(trip.tempC > base.tempC + 10, 'Agitator trip must raise reactor temperature sharply');

  // Unbaffled operation -> >50% Np drop, deep Rankine vortex, >2x blend time
  const unbaffled = solveCstrSteadyState({
    ...BASELINE_CSTR_INPUT,
    bafflesInstalled: false,
    agitatorRpm: 205,
  });
  const baffled205 = solveCstrSteadyState({
    ...BASELINE_CSTR_INPUT,
    bafflesInstalled: true,
    agitatorRpm: 205,
  });
  assertCstrResultInvariants(unbaffled, 'sweep-unbaffled');
  assert(unbaffled.mixing.powerNumber < baffled205.mixing.powerNumber * 0.5, 'Unbaffled Np must drop >50%');
  assert(unbaffled.mixing.vortexDepthNorm > 0.55, `Expected vortexDepthNorm > 0.55, got ${unbaffled.mixing.vortexDepthNorm}`);
  assert(
    unbaffled.mixing.blendTime95Sec > baffled205.mixing.blendTime95Sec * 2.0,
    'Unbaffled blend time must more than double',
  );

  // Heavy fouling -> lower U and >55% fouling share
  const fouled = solveCstrSteadyState({ ...BASELINE_CSTR_INPUT, jacketFouling: 0.00175 });
  assertCstrResultInvariants(fouled, 'sweep-fouling');
  assert(fouled.heatTransfer.uOverallWm2K < base.heatTransfer.uOverallWm2K * 0.6, 'Fouling must slash U');
  assert(fouled.heatTransfer.resistances.foulingPct > 55, `Expected fouling >55%, got ${fouled.heatTransfer.resistances.foulingPct}`);

  // Extinguished branch -> cold < 35 °C and conversion < 25%
  const cold = solveCstrSteadyState({
    ...BASELINE_CSTR_INPUT,
    branchPreference: 'extinguished',
    coolantFlowKgS: 10.5,
    feedTempC: 14.0,
  });
  assertCstrResultInvariants(cold, 'sweep-extinguished');
  assert(cold.tempC < 35 && cold.conversion < 0.25, `Expected cold washout, got T=${cold.tempC}, X=${cold.conversion}`);

  console.log('✓ All coolant-loss, agitator-trip, unbaffled vortex, fouling & cold-washout sweeps validated');
}

// Suite 3: Dynamic RK4 Continuity, Runaway & PID Control
header('Suite 3: Dynamic RK4 Continuity, Runaway & PID Control');
{
  // Zero-jump steady -> dynamic handoff
  let dyn = createDynamicStateFromResult(base);
  for (let i = 0; i < 60; i++) {
    dyn = stepCstrDynamic(dyn, BASELINE_CSTR_INPUT, 1.0);
  }
  const drift = Math.abs(dyn.tempC - base.tempC);
  assert(drift < 0.05, `Steady-to-dynamic handoff drifted ${drift.toFixed(4)} °C >= 0.05`);

  // Step coolant failure in Dynamic mode -> crosses boiling & PSV relief without NaN
  const cwFaultInput: CstrInput = {
    ...BASELINE_CSTR_INPUT,
    feedConcMolM3: 4600,
    feedTempC: 28.0,
    coolantFlowKgS: 0.25,
  };
  let dynRunaway = createDynamicStateFromResult(base);
  for (let i = 0; i < 900; i += 5) {
    dynRunaway = stepCstrDynamic(dynRunaway, cwFaultInput, 5.0);
  }
  const runawaySnap = buildResultFromDynamicState(dynRunaway, cwFaultInput);
  assertCstrResultInvariants(runawaySnap, 'dynamic-runaway');
  assert(runawaySnap.safety.vesselPressureBar > 3.6, 'Dynamic coolant loss must cross PSV 3.6 bar');

  // Aggressive PID hunting vs well-tuned tracking
  const aggPidInput: CstrInput = {
    ...BASELINE_CSTR_INPUT,
    controlMode: 'auto_pid',
    tempSetpointC: 75.0,
    pidKc: 1.65,
    pidTauISec: 10.0,
  };
  let dynAgg = createDynamicStateFromResult(solveCstrSteadyState(aggPidInput));
  dynAgg = { ...dynAgg, tempC: dynAgg.tempC + 2.5, recentTempsC: [dynAgg.tempC + 2.5] };
  for (let i = 0; i < 900; i += 5) {
    dynAgg = stepCstrDynamic(dynAgg, aggPidInput, 5.0);
  }
  const aggSnap = buildResultFromDynamicState(dynAgg, aggPidInput);
  assert(aggSnap.oscillationAmpC > 1.0, `Expected aggressive PID oscillation >1.0 °C, got ${aggSnap.oscillationAmpC.toFixed(2)}`);

  const smoothPidInput: CstrInput = {
    ...BASELINE_CSTR_INPUT,
    controlMode: 'auto_pid',
    tempSetpointC: 75.0,
    pidKc: 0.22,
    pidTauISec: 70.0,
  };
  let dynSmooth = createDynamicStateFromResult(solveCstrSteadyState(smoothPidInput));
  dynSmooth = { ...dynSmooth, tempC: dynSmooth.tempC + 2.5, recentTempsC: [dynSmooth.tempC + 2.5] };
  for (let i = 0; i < 1200; i += 5) {
    dynSmooth = stepCstrDynamic(dynSmooth, smoothPidInput, 5.0);
  }
  const smoothSnap = buildResultFromDynamicState(dynSmooth, smoothPidInput);
  assert(
    Math.abs(smoothSnap.tempC - 75.0) < 0.8 && smoothSnap.oscillationAmpC < 1.0,
    `Well-tuned PID failed to damp: T=${smoothSnap.tempC.toFixed(2)}, amp=${smoothSnap.oscillationAmpC.toFixed(2)}`,
  );

  const previewPts = simulateTransientPreview(BASELINE_CSTR_INPUT, 1200, 20);
  assert(previewPts.length >= 60, 'Expected 20-min preview trajectory points');

  console.log(
    `✓ Dynamic continuity drift=${drift.toFixed(5)} °C, runaway P=${runawaySnap.safety.vesselPressureBar.toFixed(2)} bar, aggressive PID swing=${aggSnap.oscillationAmpC.toFixed(2)} °C vs smooth=${smoothSnap.oscillationAmpC.toFixed(2)} °C`,
  );
}

// Suite 4: All 6 Plant Autopsy Cases
header('Suite 4: All 6 R-100 Plant Autopsy Cases');
assert.equal(autopsyCatalog.cases.length, 6, 'Expected exactly 6 R-100 Autopsy cases');
for (const ac of autopsyCatalog.cases) {
  const faultyRes = solveCstrSteadyState(ac.faultInput);
  assertCstrResultInvariants(faultyRes, `autopsy-fault-${ac.id}`);
  const faultyCheck = checkCstrAutopsyRecovery(ac, faultyRes);
  assert(!faultyCheck.passed, `Faulty state for ${ac.id} must NOT pass recovery criteria!`);

  if (ac.recommendedDynamicMode) {
    let d = createDynamicStateFromResult(
      ac.id === 'case_06_pid_oscillation' ? faultyRes : base,
    );
    if (ac.id === 'case_06_pid_oscillation') {
      d = { ...d, tempC: d.tempC + 2.5, recentTempsC: [d.tempC + 2.5] };
    }
    for (let t = 0; t < 600; t += 5) {
      d = stepCstrDynamic(d, ac.faultInput, 5);
    }
    const dynFaultSnap = buildResultFromDynamicState(d, ac.faultInput);
    const dynCheck = checkCstrAutopsyRecovery(ac, dynFaultSnap);
    assert(!dynCheck.passed, `Dynamic faulty snapshot for ${ac.id} must NOT pass recovery criteria`);
  }

  const recRes = solveCstrSteadyState(ac.recoveryExampleInput);
  assertCstrResultInvariants(recRes, `autopsy-rec-${ac.id}`);
  const recCheck = checkCstrAutopsyRecovery(ac, recRes);
  assert(recCheck.passed, `Recovery example for ${ac.id} failed criteria: ${JSON.stringify(recCheck.checks)}`);
  console.log(`✓ ${ac.caseNumber} (${ac.title}): faulty fails, recovery passes`);
}

// Suite 5: Solver Performance Budget
header('Suite 5: Solver Performance Budget (< 2 ms uncached, < 0.2 ms cached)');
{
  const uncachedMs: number[] = [];
  for (let i = 0; i < 40; i++) {
    const inp: CstrInput = {
      ...BASELINE_CSTR_INPUT,
      feedFlowM3s: 0.002 + (i % 10) * 0.0005,
      coolantFlowKgS: 3.0 + (i % 9) * 0.9,
      agitatorRpm: 60 + (i % 7) * 20,
      jacketFouling: (i % 5) * 0.0002,
    };
    const t0 = performance.now();
    solveCstrSteadyState(inp);
    uncachedMs.push(performance.now() - t0);
  }
  uncachedMs.sort((a, b) => a - b);
  const uncachedMedian = uncachedMs[Math.floor(uncachedMs.length / 2)];
  assert(uncachedMedian < 2.0, `Uncached median ${uncachedMedian.toFixed(3)} ms >= 2.0 ms`);

  const cachedMs: number[] = [];
  for (let i = 0; i < 40; i++) {
    const t0 = performance.now();
    solveCstrSteadyState(BASELINE_CSTR_INPUT);
    cachedMs.push(performance.now() - t0);
  }
  cachedMs.sort((a, b) => a - b);
  const cachedMedian = cachedMs[Math.floor(cachedMs.length / 2)];
  assert(cachedMedian < 0.2, `Cached median ${cachedMedian.toFixed(4)} ms >= 0.2 ms`);

  console.log(
    `✓ Uncached median=${uncachedMedian.toFixed(3)} ms, Cached median=${cachedMedian.toFixed(4)} ms`,
  );
}

// Suite 6: Spatial Registry, Catalogs, Director Scripts, RAG & Gibbs Tools
header('Suite 6: Spatial Registry, Director Scripts, RAG & Gibbs Tools');
{
  assertCstrCatalogIntegrity({
    provenance: provenanceCatalog,
    components: componentsCatalog,
    autopsy: autopsyCatalog,
    guide: guideCatalog,
  });

  const targets = buildCstrSpatialTargets({ explode: 0, bafflesInstalled: true, shellMode: 'cutaway' });
  assert.equal(targets.length, 21, `Expected 21 CSTR spatial targets, got ${targets.length}`);
  const { u1, u2, u3 } = computeTeardownFactors(1.0);
  assert.equal(u1, 1);
  assert.equal(u2, 1);
  assert.equal(u3, 1);

  for (const comp of componentsCatalog.components) {
    const found = resolveSpatialAlias(comp.id, targets);
    assert(found, `Missing spatial target for ${comp.id}`);
    const p0 = computeCstrLiveAnchor(comp.id, { u1: 0, u2: 0, u3: 0 });
    const p1 = computeCstrLiveAnchor(comp.id, { u1: 1, u2: 1, u3: 1 });
    assert(p0 && p1, `Missing live teardown anchor for ${comp.id}`);
  }

  const aliasChecks: Array<[string, string]> = [
    ['relief valve', 'psv_relief'],
    ['coolant valve', 'coolant_valve'],
    ['seal pot', 'seal_pot'],
    ['rushton', 'impellers'],
    ['baffles', 'wall_baffles'],
    ['dip tube', 'feed_diptube'],
    ['manway', 'manway'],
  ];
  for (const [phrase, expected] of aliasChecks) {
    assert.equal(resolveSpatialAlias(phrase, targets)?.id, expected, `Alias failed for "${phrase}"`);
  }

  let beatCount = 0;
  for (const sc of CSTR_DIRECTOR_SCRIPTS) {
    let runInp = { ...BASELINE_CSTR_INPUT };
    for (const b of sc.beats) {
      if (b.inputPatch) runInp = { ...runInp, ...b.inputPatch };
      const solved = solveCstrSteadyState(runInp);
      const nar = b.buildNarration({ result: solved, prevResult: null });
      assert(nar.length > 20, `Empty narration in ${sc.id}/${b.id}`);
      beatCount++;
    }
  }
  const liveDemo = buildCstrLiveDemoScript(
    'Vortex Check',
    [{ title: 'Remove Baffles', narration: 'Removing wall baffles.', inputPatch: { bafflesInstalled: false } }],
    BASELINE_CSTR_INPUT,
  );
  assert.equal(liveDemo.beats.length, 1);
  assert(manifest.voice === 'Kore');

  const ctx: CstrGibbsUiContext = {
    mode: 'lab',
    workbenchTab: 'van_heerden',
    drawerOpen: true,
    inspectorOpen: false,
    dynamicMode: false,
    input: BASELINE_CSTR_INPUT,
    baselineInput: null,
    viewingBaseline: false,
    shellMode: 'cutaway',
    colorMode: 'realistic',
    overlays: { flowPath: true, heatPath: false, isolate: false, explode: 0 },
    activePresetId: 'overview',
    selectedPartId: 'impellers',
    chapterIndex: 0,
    activeAutopsyId: null,
    revealedClueCount: 0,
    autopsySolved: false,
  };
  const sysPrompt = buildCstrGibbsSystemPrompt(
    ctx,
    base,
    'Explain van Heerden multiplicity and Rushton turbine mixing',
  );
  assert(sysPrompt.length <= 7200, `R-100 Gibbs prompt bloated: ${sysPrompt.length}`);
  const rag = retrieveCstrContext({
    query: 'van Heerden multiplicity Rushton turbine spiral jacket',
    selectedPartId: 'impellers',
  });
  assert(rag.totalChars <= 1800 && rag.chunks.length >= 2);

  // Anti-spoiler check on Autopsy
  for (const ac of autopsyCatalog.cases) {
    const acPrompt = buildCstrGibbsSystemPrompt(
      { ...ctx, mode: 'autopsy', input: ac.faultInput, activeAutopsyId: ac.id, autopsySolved: false },
      solveCstrSteadyState(ac.faultInput),
      `tell me ${ac.faultLabel}`,
    );
    assert(!acPrompt.includes(ac.faultLabel) && !acPrompt.includes(ac.faultDiagnosis), `Anti-spoiler leaked for ${ac.id}`);
  }

  const toolState = {
    workingInput: { ...BASELINE_CSTR_INPUT },
    workingContext: ctx,
    touchedParts: [],
    touchedProvenance: [],
  };
  const res1 = executeCstrToolCall(
    'updateReactorInputs',
    { narration: 'Testing baffles off', bafflesInstalled: false, agitatorRpm: 205 },
    toolState,
  );
  assert.equal(res1.applied, true);
  const res2 = executeCstrToolCall(
    'focusSubComponent',
    { narration: 'Zoom PSV-100', targetQuery: 'relief valve' },
    toolState,
  );
  assert.equal(res2.applied, true);

  console.log(
    `✓ Verified 21 SpatialTargets, 7 aliases, ${CSTR_DIRECTOR_SCRIPTS.length} scripts (${beatCount} beats), RAG (${rag.totalChars} chars) & Gibbs anti-spoiler`,
  );
}

console.log('\nAll 6 R-100 CSTR validation suites passed cleanly.');
