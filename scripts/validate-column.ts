import assert from 'node:assert/strict';
import { toSpoken } from '../src/lib/audio/spoken';
import {
  extractCompletedSentences,
  findActiveCueIndex,
  splitIntoNetflixCues,
} from '../src/lib/audio/subtitleCues';
import {
  buildLiveDemoScript,
  DISTILLATION_DIRECTOR_SCRIPTS,
  getDirectorScriptForChapter,
} from '../src/data/distillation/director-scripts';
import guideAudioManifestJson from '../src/data/distillation/guide-audio-manifest.json';
import provenanceJson from '../src/data/distillation/provenance.json';
import componentsJson from '../src/data/distillation/components.json';
import autopsyJson from '../src/data/distillation/autopsy-cases.json';
import guideJson from '../src/data/distillation/guide-chapters.json';
import type { GuideAudioManifest } from '../src/lib/arena/directorTypes';
import {
  retrieveDistillationContext,
  selectRelevantStages,
  trimConversationHistory,
} from '../src/lib/distillation/rag';
import {
  BASELINE_INPUT,
  DistillationInputSchema,
  type AutopsyCasesCatalog,
  type ComponentsCatalog,
  type DistillationInput,
  type GuideChaptersCatalog,
  type ProvenanceCatalog,
} from '../src/lib/distillation/schema';
import { solveDistillation } from '../src/lib/distillation/solver';
import { compareDistillationRuns } from '../src/lib/distillation/compare';
import { buildHydraulicWindowCurves } from '../src/lib/distillation/hydraulics';
import {
  buildGibbsSystemPrompt,
  executeGibbsToolCall,
  type GibbsStreamEvent,
  type GibbsUiContext,
} from '../src/lib/distillation/gibbs';
import {
  assertCatalogIntegrity,
  assertDistillationResultInvariants,
} from '../src/lib/distillation/invariants';
import { getComponentRecord } from '../src/lib/distillation/knowledge';
import {
  buildDistillationSpatialTargets,
  computeCameraPoseFromTarget,
  resolveSpatialAlias,
} from '../src/lib/three/spatialRegistry';
import {
  computeFeedSplitVisuals,
  computeHydraulicVisuals,
} from '../src/lib/three/flowShaders';

const provenance = provenanceJson as ProvenanceCatalog;
const components = componentsJson as ComponentsCatalog;
const autopsy = autopsyJson as AutopsyCasesCatalog;
const guide = guideJson as GuideChaptersCatalog;

// 1. Validate JSON catalog schemas & cross-references
assertCatalogIntegrity({ provenance, components, autopsy, guide });
console.log('✓ Data catalogs & provenance cross-references verified');

// 2. Validate Baseline Design Point
const base = solveDistillation(BASELINE_INPUT);
assertDistillationResultInvariants(base, 'baseline');
assert(base.feasible, 'Baseline must be feasible');
assert(base.xD >= 0.95, `Baseline xD=${base.xD} must be >= 0.95`);
assert(base.xB <= 0.05, `Baseline xB=${base.xB} must be <= 0.05`);
assert.equal(base.optimalFeedStage, 7, 'Baseline optimalFeedStage should be 7');
assert(base.alpha > 2.1 && base.alpha < 2.6, `Unexpected alpha=${base.alpha}`);
assert.equal(base.hydraulics.regime, 'normal', 'Baseline must sit in safe hydraulic window');
assert(
  base.hydraulics.maxJetFloodFrac > 0.45 && base.hydraulics.maxJetFloodFrac < 0.78,
  `Baseline maxJetFloodFrac=${base.hydraulics.maxJetFloodFrac} out of [0.45, 0.78]`,
);
assert(
  base.hydraulics.maxDowncomerBackupFrac < 0.65,
  `Baseline downcomer backup ${base.hydraulics.maxDowncomerBackupFrac} should be < 0.65`,
);
assert(
  base.hydraulics.maxWeepRatio < 0.85,
  `Baseline weep ratio ${base.hydraulics.maxWeepRatio} should be < 0.85`,
);
assert.equal(base.hydraulics.effectiveEfficiency, 1.0, 'Baseline efficiency Ea must equal 1.0');
assert(
  base.hydraulics.columnDeltaPBar > 0.05 && base.hydraulics.columnDeltaPBar < 0.16,
  `Baseline hydraulic ΔP=${base.hydraulics.columnDeltaPBar} bar out of expected range`,
);
console.log(
  `✓ Baseline passed: xD=${(base.xD * 100).toFixed(2)}%, xB=${(base.xB * 100).toFixed(2)}%, α=${base.alpha.toFixed(3)}, q=${base.q.toFixed(3)}, flood=${(base.hydraulics.maxJetFloodFrac * 100).toFixed(1)}%, ΔP=${base.hydraulics.columnDeltaPBar.toFixed(3)} bar, Qc=${base.QcMW.toFixed(2)} MW, Qr=${base.QrMW.toFixed(2)} MW`,
);

// 3. Swept Operating Grid (540 states)
let swept = 0;
let feasibleCount = 0;
let maxOverallErr = 0;
let maxCompErr = 0;
let maxEnergyErr = 0;
let maxStageErr = 0;

const zFeeds = [0.25, 0.45, 0.65];
const dFracs = [0.25, 0.45, 0.65];
const refluxes = [0.7, 1.5, 2.5, 5.0];
const feedTemps = [30, 103, 145];
const stageConfigs: Array<[number, number]> = [
  [8, 4],
  [14, 7],
  [20, 10],
];
const pressures = [1.1, 1.5];

for (const zFeed of zFeeds) {
  for (const distillateFrac of dFracs) {
    for (const refluxRatio of refluxes) {
      for (const feedTempC of feedTemps) {
        for (const [stages, feedStage] of stageConfigs) {
          for (const feedPressureBar of pressures) {
            const candidate: DistillationInput = {
              feedFlow: 500,
              zFeed,
              feedTempC,
              feedPressureBar,
              distillateFrac,
              refluxRatio,
              stages,
              feedStage,
            };
            assert(DistillationInputSchema.safeParse(candidate).success, 'Sweep input invalid');
            const res = solveDistillation(candidate);
            assertDistillationResultInvariants(
              res,
              `sweep(z=${zFeed},df=${distillateFrac},R=${refluxRatio},T=${feedTempC},N=${stages},P=${feedPressureBar})`,
            );
            swept++;
            if (res.feasible) {
              feasibleCount++;
              maxOverallErr = Math.max(maxOverallErr, res.diagnostics.overallBalanceError);
              maxCompErr = Math.max(maxCompErr, res.diagnostics.componentBalanceError);
              maxEnergyErr = Math.max(maxEnergyErr, res.diagnostics.energyBalanceError);
              maxStageErr = Math.max(maxStageErr, res.diagnostics.maxStageBalanceError);
            }
          }
        }
      }
    }
  }
}

assert(swept >= 500, `Expected >= 500 swept cases, got ${swept}`);
console.log(
  `✓ Grid sweep (${swept} cases, ${feasibleCount} feasible) passed | max errors: overall=${maxOverallErr.toExponential(2)}, comp=${maxCompErr.toExponential(2)}, energy=${maxEnergyErr.toExponential(2)}, stage=${maxStageErr.toExponential(2)}`,
);

// 4. Physical Monotonicity Laws & Hydraulic Geometry Trends
{
  const rVals = [1.4, 1.8, 2.2, 2.5, 3.0];
  let prevXD = 0;
  let prevXB = 1;
  let prevQr = 0;
  for (const r of rVals) {
    const sol = solveDistillation({ ...BASELINE_INPUT, refluxRatio: r });
    assert(sol.xD > prevXD, `Expected xD strictly increasing with R (R=${r})`);
    assert(sol.xB < prevXB, `Expected xB strictly decreasing with R (R=${r})`);
    assert(sol.QrMW > prevQr, `Expected Qr increasing with R (R=${r})`);
    prevXD = sol.xD;
    prevXB = sol.xB;
    prevQr = sol.QrMW;
  }

  // Over-refluxing at fixed 3.10 m shell triggers Fair jet flooding and efficiency collapse while preserving conservation
  const solR3 = solveDistillation({ ...BASELINE_INPUT, refluxRatio: 3.0 });
  const solFloodR6 = solveDistillation({ ...BASELINE_INPUT, refluxRatio: 6.0 });
  assertDistillationResultInvariants(solFloodR6, 'flood-R6');
  assert(
    solFloodR6.hydraulics.maxJetFloodFrac > 1.0,
    `Expected R=6.0 at Dc=3.10 m to exceed 100% Fair flood (got ${solFloodR6.hydraulics.maxJetFloodFrac})`,
  );
  assert(
    solFloodR6.hydraulics.effectiveEfficiency < 0.5,
    `Expected flooded efficiency Ea < 0.50 (got ${solFloodR6.hydraulics.effectiveEfficiency})`,
  );
  assert(
    solFloodR6.xD < solR3.xD,
    `Expected flooded xD (${solFloodR6.xD}) to collapse below R=3.0 (${solR3.xD})`,
  );

  // Diameter Dc monotonicity: larger Dc -> lower % flood, lower ΔP, higher weep ratio
  const dSmall = solveDistillation({ ...BASELINE_INPUT, columnDiameterM: 2.4 });
  const dMid = solveDistillation({ ...BASELINE_INPUT, columnDiameterM: 3.1 });
  const dLarge = solveDistillation({ ...BASELINE_INPUT, columnDiameterM: 4.0 });
  assert(
    dSmall.hydraulics.maxJetFloodFrac > dMid.hydraulics.maxJetFloodFrac &&
      dMid.hydraulics.maxJetFloodFrac > dLarge.hydraulics.maxJetFloodFrac,
    'Larger column diameter must strictly decrease % jet flood',
  );
  assert(
    dSmall.hydraulics.columnDeltaPBar > dMid.hydraulics.columnDeltaPBar &&
      dMid.hydraulics.columnDeltaPBar > dLarge.hydraulics.columnDeltaPBar,
    'Larger column diameter must strictly decrease column ΔP',
  );
  assert(
    dSmall.hydraulics.maxWeepRatio < dMid.hydraulics.maxWeepRatio &&
      dMid.hydraulics.maxWeepRatio < dLarge.hydraulics.maxWeepRatio,
    'Larger column diameter must strictly increase weep ratio',
  );

  // Tray spacing Ts monotonicity: taller Ts -> lower % jet flood & lower DC backup
  const tsLow = solveDistillation({ ...BASELINE_INPUT, traySpacingM: 0.35 });
  const tsMid = solveDistillation({ ...BASELINE_INPUT, traySpacingM: 0.6 });
  const tsHigh = solveDistillation({ ...BASELINE_INPUT, traySpacingM: 0.75 });
  assert(
    tsLow.hydraulics.maxJetFloodFrac > tsMid.hydraulics.maxJetFloodFrac &&
      tsMid.hydraulics.maxJetFloodFrac > tsHigh.hydraulics.maxJetFloodFrac,
    'Larger tray spacing must lower % jet flood',
  );
  assert(
    tsLow.hydraulics.maxDowncomerBackupFrac > tsMid.hydraulics.maxDowncomerBackupFrac &&
      tsMid.hydraulics.maxDowncomerBackupFrac > tsHigh.hydraulics.maxDowncomerBackupFrac,
    'Larger tray spacing must lower % downcomer backup',
  );

  // Feed throughput F monotonicity: higher F -> higher % flood, higher ΔP, lower weep ratio
  const fLow = solveDistillation({ ...BASELINE_INPUT, feedFlow: 300 });
  const fMid = solveDistillation({ ...BASELINE_INPUT, feedFlow: 500 });
  const fHigh = solveDistillation({ ...BASELINE_INPUT, feedFlow: 800 });
  assert(
    fLow.hydraulics.maxJetFloodFrac < fMid.hydraulics.maxJetFloodFrac &&
      fMid.hydraulics.maxJetFloodFrac < fHigh.hydraulics.maxJetFloodFrac,
    'Higher feed flow F must raise % jet flood',
  );
  assert(
    fLow.hydraulics.columnDeltaPBar < fMid.hydraulics.columnDeltaPBar &&
      fMid.hydraulics.columnDeltaPBar < fHigh.hydraulics.columnDeltaPBar,
    'Higher feed flow F must raise column ΔP',
  );
  assert(
    fLow.hydraulics.maxWeepRatio > fMid.hydraulics.maxWeepRatio &&
      fMid.hydraulics.maxWeepRatio > fHigh.hydraulics.maxWeepRatio,
    'Higher feed flow F must lower weep ratio',
  );

  // Weir height hw monotonicity: taller hw -> higher ΔP & higher DC backup
  const hwLow = solveDistillation({ ...BASELINE_INPUT, weirHeightM: 0.03 });
  const hwMid = solveDistillation({ ...BASELINE_INPUT, weirHeightM: 0.05 });
  const hwHigh = solveDistillation({ ...BASELINE_INPUT, weirHeightM: 0.08 });
  assert(
    hwLow.hydraulics.columnDeltaPBar < hwMid.hydraulics.columnDeltaPBar &&
      hwMid.hydraulics.columnDeltaPBar < hwHigh.hydraulics.columnDeltaPBar,
    'Taller weir height hw must raise column ΔP',
  );
  assert(
    hwLow.hydraulics.maxDowncomerBackupFrac < hwMid.hydraulics.maxDowncomerBackupFrac &&
      hwMid.hydraulics.maxDowncomerBackupFrac < hwHigh.hydraulics.maxDowncomerBackupFrac,
    'Taller weir height hw must raise % downcomer backup',
  );

  const nConfigs: Array<[number, number]> = [
    [8, 4],
    [12, 6],
    [16, 8],
    [20, 10],
  ];
  let prevN_xD = 0;
  for (const [stages, feedStage] of nConfigs) {
    const sol = solveDistillation({ ...BASELINE_INPUT, stages, feedStage });
    assert(sol.xD > prevN_xD, `Expected xD increasing with stages N=${stages}`);
    prevN_xD = sol.xD;
  }

  const hot = solveDistillation({ ...BASELINE_INPUT, feedTempC: 103 });
  const cold = solveDistillation({ ...BASELINE_INPUT, feedTempC: 30 });
  assert(cold.q > hot.q, 'Expected colder feed to raise thermal quality q');
  assert(cold.QrMW > hot.QrMW + 1.5, 'Expected colder feed to substantially raise Qr');
}
console.log('✓ Monotonicity checks (reflux R, flooding collapse, Dc/Ts/hw/F hydraulics, N, feed q/Qr) passed');

// 5. Verify all 6 Autopsy Cases & Recoveries
assert.equal(autopsy.cases.length, 6, 'Expected 6 autopsy cases including flooding & weeping');
for (const ac of autopsy.cases) {
  const fault = solveDistillation(ac.faultyInput);
  assertDistillationResultInvariants(fault, `autopsy:${ac.id}:fault`);

  const restoredInput: DistillationInput = { ...ac.faultyInput, ...ac.recommendedFix };
  const diff = compareDistillationRuns(ac.faultyInput, restoredInput);
  assertDistillationResultInvariants(diff.current, `autopsy:${ac.id}:restored`);

  if (ac.id === 'case_01_reflux_collapse') {
    assert(fault.xD < 0.90, `Case 01 fault xD should drop sharply (got ${fault.xD})`);
  } else if (ac.id === 'case_02_cold_feed_shock') {
    assert(fault.q > 1.15, `Case 02 fault q should be > 1.15 (got ${fault.q})`);
    assert(fault.QrMW > 7.8, `Case 02 fault Qr should spike > 7.8 MW (got ${fault.QrMW})`);
  } else if (ac.id === 'case_03_misplaced_feed') {
    assert(fault.xD < 0.90, `Case 03 fault xD should collapse (got ${fault.xD})`);
    assert.equal(fault.optimalFeedStage, 7, 'Case 03 should diagnose stage 7 as optimal');
  } else if (ac.id === 'case_04_lean_feed_balance') {
    const hopelessHighReflux = solveDistillation({ ...ac.faultyInput, refluxRatio: 8.0 });
    assert(
      hopelessHighReflux.xD < 0.72,
      `Case 04 mass-balance ceiling must block even R=8.0 (got ${hopelessHighReflux.xD})`,
    );
  } else if (ac.id === 'case_05_column_flooding') {
    assert(fault.hydraulics.maxJetFloodFrac > 1.0, 'Case 05 fault must exceed 100% Fair flood');
    assert(fault.hydraulics.effectiveEfficiency < 0.5, 'Case 05 fault must degrade Ea < 0.50');
    assert(fault.xD < 0.85, `Case 05 fault xD should collapse < 0.85 (got ${fault.xD})`);
  } else if (ac.id === 'case_06_tray_weeping') {
    assert(fault.hydraulics.maxWeepRatio >= 1.35, 'Case 06 fault must dump (>= 1.35x weep)');
    assert(fault.hydraulics.effectiveEfficiency < 0.5, 'Case 06 fault must degrade Ea < 0.50');
    assert(fault.xD < 0.85, `Case 06 fault xD should degrade < 0.85 (got ${fault.xD})`);
    assert.equal(restoredInput.feedFlow, 210, 'Case 06 fix must preserve locked F=210 kmol/h');
  }

  assert(
    diff.current.xD >= ac.recoveryTarget.minXD,
    `Autopsy ${ac.id} recovery xD=${diff.current.xD} < ${ac.recoveryTarget.minXD}`,
  );
  assert(
    diff.current.xB <= ac.recoveryTarget.maxXB,
    `Autopsy ${ac.id} recovery xB=${diff.current.xB} > ${ac.recoveryTarget.maxXB}`,
  );
  if (ac.recoveryTarget.maxQrMW !== undefined) {
    assert(
      diff.current.QrMW <= ac.recoveryTarget.maxQrMW,
      `Autopsy ${ac.id} recovery Qr=${diff.current.QrMW} > ${ac.recoveryTarget.maxQrMW}`,
    );
  }
  if (ac.recoveryTarget.maxFloodFrac !== undefined) {
    const recFlood = Math.max(
      diff.current.hydraulics.maxJetFloodFrac,
      diff.current.hydraulics.maxDowncomerBackupFrac,
    );
    assert(
      recFlood <= ac.recoveryTarget.maxFloodFrac,
      `Autopsy ${ac.id} recovery flood=${recFlood} > ${ac.recoveryTarget.maxFloodFrac}`,
    );
  }
  if (ac.recoveryTarget.maxWeepRatio !== undefined) {
    assert(
      diff.current.hydraulics.maxWeepRatio <= ac.recoveryTarget.maxWeepRatio,
      `Autopsy ${ac.id} recovery weep=${diff.current.hydraulics.maxWeepRatio} > ${ac.recoveryTarget.maxWeepRatio}`,
    );
  }
}
console.log(`✓ All ${autopsy.cases.length} Column Autopsy fault + recovery scenarios verified`);

// 7. Verify Gibbs Tooling, Grounding Inventory & Anti-Spoiler Prompt
{
  const defaultCtx: GibbsUiContext = {
    mode: 'autopsy',
    workbenchTab: 'operate',
    drawerOpen: true,
    inspectorOpen: true,
    input: autopsy.cases[0].faultyInput,
    baselineInput: BASELINE_INPUT,
    viewingBaseline: false,
    shellMode: 'cutaway',
    colorMode: 'composition',
    overlays: { flowPath: false, heatPath: false, isolate: false, explode: 0 },
    trayExtractEnabled: true,
    activePresetId: 'overview',
    selectedPartId: 'feed_preheater',
    chapterIndex: 0,
    activeAutopsyId: autopsy.cases[0].id,
    revealedClueCount: 1,
    autopsySolved: false,
  };

  const faultSolved = solveDistillation(defaultCtx.input);
  const promptText = buildGibbsSystemPrompt(defaultCtx, faultSolved);
  for (const cid of components.components.map((c) => c.id)) {
    assert(promptText.includes(cid), `Gibbs system prompt missing component id ${cid}`);
  }
  for (const lim of provenance.limitations.map((l) => l.id)) {
    assert(promptText.includes(lim), `Gibbs system prompt missing limitation id ${lim}`);
  }
  assert(
    !promptText.includes(autopsy.cases[0].faultDiagnosis),
    'Anti-spoiler failure: active unsolved autopsy prompt leaked faultDiagnosis!',
  );

  const emitted: GibbsStreamEvent[] = [];
  const toolState = {
    workingInput: { ...BASELINE_INPUT },
    workingContext: { ...defaultCtx, mode: 'lab' as const, input: BASELINE_INPUT },
    touchedParts: [] as string[],
    touchedProvenance: [] as string[],
  };
  const sliderRes = executeGibbsToolCall(
    'updateOperatingSliders',
    {
      narration: 'Testing zFeed 50% conversion and reflux 3.4',
      zFeed: 50,
      refluxRatio: 3.4,
      pinCurrentAsBaselineFirst: true,
    },
    toolState,
    (ev) => emitted.push(ev),
  );
  assert.equal(toolState.workingInput.zFeed, 0.5, 'Expected percent zFeed=50 normalized to 0.50');
  assert.equal(toolState.workingInput.refluxRatio, 3.4);
  assert.equal(emitted[0]?.type, 'action');
  assert.equal(
    (sliderRes.newSolvedState as { inputs: { refluxRatio: number } }).inputs.refluxRatio,
    3.4,
  );

  executeGibbsToolCall(
    'controlViewportAndEquipment',
    { narration: 'Inspecting reboiler', selectPartId: 'reboiler', flowPath: true },
    toolState,
    (ev) => emitted.push(ev),
  );
  executeGibbsToolCall(
    'navigateLabMode',
    { narration: 'Opening Prove', mode: 'quiz' },
    toolState,
    (ev) => emitted.push(ev),
  );
  const whatIf = executeGibbsToolCall(
    'runWhatIfSimulation',
    { hypothesisLabel: 'Cold feed check', feedTempC: 35 },
    toolState,
  );
  assert(
    (whatIf.result as { thermodynamics: { feedThermalQuality_q: number } }).thermodynamics
      .feedThermalQuality_q > 1.1,
    'What-if cold feed simulation should increase q > 1.1',
  );

  const spoken = toSpoken(
    '**T-101** separates `C6H6` at 100 kmol/h and 95 °C ($x_D = 99%$, Q_r 2.5 MW).',
  );
  assert(spoken.includes('T one oh one'), `Expected T-101 spoken expansion, got: ${spoken}`);
  assert(spoken.includes('benzene'), `Expected C6H6 spoken expansion, got: ${spoken}`);
  assert(spoken.includes('kilomoles per hour'), `Expected kmol/h spoken expansion, got: ${spoken}`);
  assert(spoken.includes('degrees Celsius'), `Expected °C spoken expansion, got: ${spoken}`);
  assert(spoken.includes('megawatts'), `Expected MW spoken expansion, got: ${spoken}`);
  assert(!spoken.includes('$') && !spoken.includes('**'), `Expected clean spoken text, got: ${spoken}`);

  const multiTagSpoken = toSpoken('Throttle FV-101 and CWV-101 carefully.');
  assert(multiTagSpoken.includes('F V one oh one'), `Expected FV-101 spoken expansion, got: ${multiTagSpoken}`);
  assert(multiTagSpoken.includes('C W V one oh one'), `Expected CWV-101 spoken expansion, got: ${multiTagSpoken}`);

  console.log('✓ Phase 3 Gibbs grounding prompt, tool execution, spoken-form, and anti-spoiler checks passed');
}

// 8. Phase 1 Universal Spatial Grounding Engine & Sub-Component Verification
{
  const targets = buildDistillationSpatialTargets({ stages: 14, feedStage: 7, explode: 0 });
  const expectedIds = [
    'tower_shell',
    'feed_pump',
    'pi_102',
    'feed_preheater',
    'ti_101',
    'feed_valve',
    'feed_nozzle',
    'pi_101',
    'condenser',
    'cw_valve_in',
    'cw_valve_out',
    'reflux_drum',
    'lg_101',
    'reflux_pump',
    'reflux_valve',
    'distillate_valve',
    'fi_101',
    'reboiler',
    'steam_valve',
    'lg_102',
    'bottoms_valve',
    'fi_102',
  ];
  for (const id of expectedIds) {
    const t = targets.find((item) => item.id === id);
    assert(t, `Missing spatial target "${id}"`);
    const rec = getComponentRecord(id, base);
    assert(rec, `Missing component record "${id}"`);
  }
  assert.equal(
    targets.filter((t) => t.category === 'internal').length,
    13,
    'Expected 13 internal trays for 14-stage column',
  );

  // Alias resolution
  const aliasExpectations: Array<[string, string]> = [
    ['inlet valve', 'feed_valve'],
    ['FV-101', 'feed_valve'],
    ['steam valve', 'steam_valve'],
    ['pump discharge gauge', 'pi_102'],
    ['reflux pump', 'reflux_pump'],
    ['sieve tray 7', 'tray_07'],
    ['CWV-102', 'cw_valve_out'],
  ];
  for (const [query, expectedId] of aliasExpectations) {
    const hit = resolveSpatialAlias(query, targets);
    assert.equal(hit?.id, expectedId, `Expected alias "${query}" -> "${expectedId}", got "${hit?.id}"`);
  }

  // Close-up Box3 camera framing distances & floor clearance
  for (const smallId of ['feed_valve', 'reflux_valve', 'pi_102']) {
    const t = targets.find((item) => item.id === smallId)!;
    const pose = computeCameraPoseFromTarget(t);
    const dist = Math.hypot(
      pose.position[0] - pose.target[0],
      pose.position[1] - pose.target[1],
      pose.position[2] - pose.target[2],
    );
    assert(
      dist >= 0.8 && dist <= 1.65,
      `Expected tight framing [0.80, 1.65] m for ${smallId}, got ${dist.toFixed(3)} m`,
    );
  }
  for (const lowId of ['feed_pump', 'bottoms_valve']) {
    const t = targets.find((item) => item.id === lowId)!;
    const pose = computeCameraPoseFromTarget(t);
    assert(pose.position[1] >= 0.25, `Expected floor clearance y >= 0.25 for ${lowId}, got ${pose.position[1]}`);
  }

  // Teardown dynamic anchor shifts (explode = 1.0 -> u2 = 1.0)
  const explodedTargets = buildDistillationSpatialTargets({ stages: 14, feedStage: 7, explode: 1.0 });
  const fv0 = targets.find((t) => t.id === 'feed_valve')!;
  const fv1 = explodedTargets.find((t) => t.id === 'feed_valve')!;
  assert(Math.abs(fv1.anchor[0] - (fv0.anchor[0] - 0.68)) < 1e-6, 'Expected feed_valve X shift -0.68 at u2=1');
  const cond0 = targets.find((t) => t.id === 'condenser')!;
  const cond1 = explodedTargets.find((t) => t.id === 'condenser')!;
  assert(Math.abs(cond1.anchor[0] - (cond0.anchor[0] + 0.72)) < 1e-6, 'Expected condenser X shift +0.72 at u2=1');
  assert(Math.abs(cond1.anchor[1] - (cond0.anchor[1] + 0.34)) < 1e-6, 'Expected condenser Y shift +0.34 at u2=1');
  const reb0 = targets.find((t) => t.id === 'reboiler')!;
  const reb1 = explodedTargets.find((t) => t.id === 'reboiler')!;
  assert(Math.abs(reb1.anchor[0] - (reb0.anchor[0] + 0.78)) < 1e-6, 'Expected reboiler X shift +0.78 at u2=1');
  assert(Math.abs(reb1.anchor[1] - (reb0.anchor[1] - 0.06)) < 1e-6, 'Expected reboiler Y shift -0.06 at u2=1');

  // Gibbs alias + ghost action resolution
  const phase1Emitted: GibbsStreamEvent[] = [];
  const phase1Ctx: GibbsUiContext = {
    mode: 'lab',
    workbenchTab: 'operate',
    drawerOpen: true,
    inspectorOpen: false,
    input: BASELINE_INPUT,
    baselineInput: null,
    viewingBaseline: false,
    shellMode: 'cutaway',
    colorMode: 'composition',
    overlays: { flowPath: false, heatPath: false, isolate: false, ghost: false, pidTags: false, explode: 0 },
    trayExtractEnabled: true,
    activePresetId: 'overview',
    selectedPartId: null,
    chapterIndex: 0,
    activeAutopsyId: null,
    revealedClueCount: 0,
    autopsySolved: false,
  };
  const phase1ToolState = {
    workingInput: { ...BASELINE_INPUT },
    workingContext: phase1Ctx,
    touchedParts: [] as string[],
    touchedProvenance: [] as string[],
  };
  const vpOut = executeGibbsToolCall(
    'controlViewportAndEquipment',
    { narration: 'Focusing on the feed inlet valve', selectPartId: 'inlet valve', ghost: true },
    phase1ToolState,
    (ev) => phase1Emitted.push(ev),
  );
  assert.equal((vpOut.inspectedPart as { id: string } | null)?.id, 'feed_valve');
  assert.equal(phase1Emitted[0]?.type, 'action');
  if (phase1Emitted[0]?.type === 'action' && phase1Emitted[0].action.kind === 'viewport') {
    assert.equal(phase1Emitted[0].action.selectPartId, 'feed_valve');
    assert.equal(phase1Emitted[0].action.ghost, true);
  } else {
    assert.fail('Expected viewport action emitted for inlet valve');
  }

  console.log('✓ Phase 1 universal spatial grounding, alias resolution, framing, teardown & ghost checks passed');
}

// 9. Phase 2 Sieve-Tray Hydraulics Latency, Operating Window & Gibbs Hydraulic Tools
{
  const curveSet = buildHydraulicWindowCurves(base.hydraulics);
  assert(curveSet.safePolygon.length >= 4, 'Expected non-empty hydraulic safePolygon');
  assert(curveSet.jetFlood100.length >= 10, 'Expected valid jetFlood100 boundary curve');
  assert(curveSet.dcBackup100.length >= 2, 'Expected valid dcBackup100 boundary curve');
  assert(curveSet.weepLimit.length >= 10, 'Expected valid weepLimit boundary curve');
  for (const pt of [...curveSet.safePolygon, ...curveSet.jetFlood100, ...curveSet.weepLimit]) {
    assert(Number.isFinite(pt.L) && Number.isFinite(pt.V) && pt.L >= 0 && pt.V >= 0, 'Expected finite positive curve point');
  }

  // Warmup + 100 uncached varied solves budget check
  for (let w = 0; w < 20; w++) {
    solveDistillation({ ...BASELINE_INPUT, refluxRatio: 1.5 + w * 0.05 });
  }
  const solveTimes: number[] = [];
  for (let k = 0; k < 100; k++) {
    const inp: DistillationInput = {
      ...BASELINE_INPUT,
      feedFlow: 350 + (k % 25) * 20,
      refluxRatio: 1.3 + (k % 15) * 0.22,
      columnDiameterM: 2.6 + (k % 8) * 0.12,
    };
    const t0 = performance.now();
    solveDistillation(inp);
    solveTimes.push(performance.now() - t0);
  }
  const sorted = [...solveTimes].sort((a, b) => a - b);
  const medianMs = sorted[Math.floor(sorted.length / 2)];
  const meanMs = solveTimes.reduce((acc, v) => acc + v, 0) / solveTimes.length;
  assert(medianMs < 2.0, `Expected median uncached solve time < 2.0 ms, got ${medianMs.toFixed(3)} ms`);

  // Gibbs hydraulics tab + tray geometry slider tool support
  const emitted: GibbsStreamEvent[] = [];
  const ctx: GibbsUiContext = {
    mode: 'lab',
    workbenchTab: 'hydraulics',
    drawerOpen: true,
    inspectorOpen: false,
    input: BASELINE_INPUT,
    baselineInput: null,
    viewingBaseline: false,
    shellMode: 'cutaway',
    colorMode: 'composition',
    overlays: { flowPath: false, heatPath: false, isolate: false, ghost: false, pidTags: false, explode: 0 },
    trayExtractEnabled: true,
    activePresetId: 'overview',
    selectedPartId: null,
    chapterIndex: 0,
    activeAutopsyId: null,
    revealedClueCount: 0,
    autopsySolved: false,
  };
  const toolState = {
    workingInput: { ...BASELINE_INPUT },
    workingContext: ctx,
    touchedParts: [] as string[],
    touchedProvenance: [] as string[],
  };
  const diamRes = executeGibbsToolCall(
    'updateOperatingSliders',
    { narration: 'Shrinking Dc to 2.20 m to demonstrate flooding', columnDiameterM: 2.2 },
    toolState,
    (ev) => emitted.push(ev),
  );
  assert.equal(toolState.workingInput.columnDiameterM, 2.2);
  assert.equal(
    (diamRes.newSolvedState as { hydraulics: { regime: string } }).hydraulics.regime,
    'flooding',
    'Expected Dc=2.20 m to report flooding regime to Gibbs',
  );
  executeGibbsToolCall(
    'controlViewportAndEquipment',
    { narration: 'Opening Hydraulics tab', workbenchTab: 'hydraulics' },
    toolState,
    (ev) => emitted.push(ev),
  );
  assert(
    emitted.some((e) => e.type === 'action' && e.action.kind === 'viewport' && e.action.workbenchTab === 'hydraulics'),
    'Expected Gibbs viewport action to switch to hydraulics tab',
  );

  console.log(
    `✓ Phase 2 hydraulics curves, solver budget (median ${medianMs.toFixed(3)} ms, mean ${meanMs.toFixed(3)} ms), & Gibbs tools verified`,
  );
}

// 10. Phase 3 Multiphase 3D Visual-Physics Invariants
{
  const cold = computeFeedSplitVisuals(1.3);
  assert.equal(cold.mode, 'liquid');
  assert.equal(cold.vaporFrac, 0);
  assert.equal(cold.liquidFrac, 1);
  assert(cold.subcoolBoost > 0, `Expected cold feed subcoolBoost > 0, got ${cold.subcoolBoost}`);

  const twoPhase = computeFeedSplitVisuals(0.45);
  assert.equal(twoPhase.mode, 'two_phase');
  assert(Math.abs(twoPhase.vaporFrac - 0.55) < 1e-9);
  assert(Math.abs(twoPhase.liquidFrac - 0.45) < 1e-9);

  const superVap = computeFeedSplitVisuals(-0.15);
  assert.equal(superVap.mode, 'vapor');
  assert.equal(superVap.vaporFrac, 1);
  assert.equal(superVap.liquidFrac, 0);
  assert(
    superVap.superheatBoost > 0,
    `Expected superheated feed superheatBoost > 0, got ${superVap.superheatBoost}`,
  );

  const cFlood = autopsy.cases.find((c) => c.id === 'case_05_column_flooding');
  const cWeep = autopsy.cases.find((c) => c.id === 'case_06_tray_weeping');
  assert(cFlood && cWeep, 'Expected Phase 2 flooding and weeping autopsy cases');

  const rFlood = solveDistillation(cFlood.faultyInput);
  const rWeep = solveDistillation(cWeep.faultyInput);

  const visNormal = computeHydraulicVisuals({
    floodFrac: base.hydraulics.maxJetFloodFrac,
    downcomerBackupFrac: base.hydraulics.maxDowncomerBackupFrac,
    weepRatio: base.hydraulics.maxWeepRatio,
    traySpacing: 0.258,
    vbar: base.Vbar,
    pinched: base.pinched,
  });
  const visFlood = computeHydraulicVisuals({
    floodFrac: rFlood.hydraulics.maxJetFloodFrac,
    downcomerBackupFrac: rFlood.hydraulics.maxDowncomerBackupFrac,
    weepRatio: rFlood.hydraulics.maxWeepRatio,
    traySpacing: 0.258,
    vbar: rFlood.Vbar,
    pinched: rFlood.pinched,
  });
  const visWeep = computeHydraulicVisuals({
    floodFrac: rWeep.hydraulics.maxJetFloodFrac,
    downcomerBackupFrac: rWeep.hydraulics.maxDowncomerBackupFrac,
    weepRatio: rWeep.hydraulics.maxWeepRatio,
    traySpacing: 0.258,
    vbar: rWeep.Vbar,
    pinched: rWeep.pinched,
  });

  assert.equal(visNormal.weepActive, false);
  assert.equal(visNormal.dcBackupVisible, false);
  assert.equal(visNormal.floodIntensity, 0);
  assert.equal(visNormal.curtainScaleX, 1);
  assert(visNormal.frothH < 0.12, `Expected compact normal froth, got ${visNormal.frothH}`);

  assert(
    visFlood.floodIntensity > 0.7,
    `Expected flooded intensity > 0.7, got ${visFlood.floodIntensity}`,
  );
  assert(
    visFlood.frothH > visNormal.frothH * 2.5,
    `Expected flooded froth (${visFlood.frothH}) > 2.5x normal (${visNormal.frothH})`,
  );
  assert(
    visFlood.dcFillFrac > visNormal.dcFillFrac,
    `Expected flooded DC fill (${visFlood.dcFillFrac}) > normal (${visNormal.dcFillFrac})`,
  );
  assert.equal(visFlood.dcBackupVisible, true);
  assert(
    visFlood.vaporRiseSpan > visNormal.vaporRiseSpan,
    `Expected flooded vapor entrainment span (${visFlood.vaporRiseSpan}) > normal (${visNormal.vaporRiseSpan})`,
  );

  assert.equal(visWeep.weepActive, true);
  assert(visWeep.weepIntensity > 0.2, `Expected weepIntensity > 0.2, got ${visWeep.weepIntensity}`);
  assert(
    visWeep.curtainScaleX < 0.8,
    `Expected weeping downcomer curtain thinned (< 0.8), got ${visWeep.curtainScaleX}`,
  );
  assert(
    visWeep.curtainOpacity < 0.7,
    `Expected weeping curtain opacity < 0.7, got ${visWeep.curtainOpacity}`,
  );
  assert(
    visWeep.frothH < visNormal.frothH,
    `Expected weeping froth height (${visWeep.frothH}) < normal (${visNormal.frothH})`,
  );

  console.log('✓ Phase 3 multiphase visual-physics invariants (q-split, flooding, weeping) verified');
}

// 11. Phase 4 Lean Engineering RAG, Director Scripts, Netflix Cues & Gibbs Tools
{
  const audioManifest = guideAudioManifestJson as GuideAudioManifest;
  assert.equal(guide.chapters.length, 6, 'Expected 6 guided chapters including hydraulics');
  assert.equal(DISTILLATION_DIRECTOR_SCRIPTS.length, 6, 'Expected 6 director scripts matching guide chapters');

  for (const ch of guide.chapters) {
    const script = getDirectorScriptForChapter(ch.id);
    assert(script, `Missing director script for chapter ${ch.id}`);
    let running: DistillationInput = { ...BASELINE_INPUT };
    let prev: ReturnType<typeof solveDistillation> | null = null;
    for (const beat of script.beats) {
      if (beat.inputPatch) running = { ...running, ...beat.inputPatch };
      const solvedBeat = solveDistillation(running);
      const narration = beat.buildNarration({ result: solvedBeat, prevResult: prev });
      prev = solvedBeat;
      assert(narration.trim().length > 20, `Expected meaningful narration for ${script.id}/${beat.id}`);

      const entry = beat.audioKey ? audioManifest.beats[beat.audioKey] : undefined;
      assert(entry, `Missing guide audio manifest entry for ${beat.audioKey}`);
      assert(entry.cues.length >= 1, `Expected >= 1 subtitle cue for ${beat.audioKey}`);
      for (const c of entry.cues) {
        assert(c.lines.length >= 1 && c.lines.length <= 2, `Expected 1-2 Netflix lines per cue (${beat.audioKey})`);
        assert(c.startSec < c.endSec, `Expected strictly increasing timestamps in ${beat.audioKey}`);
      }
    }
  }

  // Verify lean RAG prompt budget <= 6800 chars while keeping all component & boundary IDs indexed
  const labCtx: GibbsUiContext = {
    mode: 'lab',
    workbenchTab: 'hydraulics',
    drawerOpen: true,
    inspectorOpen: false,
    input: BASELINE_INPUT,
    baselineInput: BASELINE_INPUT,
    viewingBaseline: false,
    shellMode: 'cutaway',
    colorMode: 'composition',
    overlays: { flowPath: false, heatPath: false, isolate: false, ghost: false, pidTags: false, explode: 0 },
    trayExtractEnabled: true,
    activePresetId: 'overview',
    selectedPartId: 'feed_valve',
    chapterIndex: 0,
    activeAutopsyId: null,
    revealedClueCount: 0,
    autopsySolved: false,
  };
  const leanPrompt = buildGibbsSystemPrompt(
    labCtx,
    base,
    'show me inlet valve FV-101 and explain Fair jet flooding on stage 11',
  );
  assert(
    leanPrompt.length <= 6800,
    `Expected lean RAG system prompt <= 6800 chars, got ${leanPrompt.length}`,
  );
  for (const cid of components.components.map((c) => c.id)) {
    assert(leanPrompt.includes(cid), `Lean prompt missing hardware id ${cid}`);
  }
  for (const lim of provenance.limitations.map((l) => l.id)) {
    assert(leanPrompt.includes(lim), `Lean prompt missing limitation id ${lim}`);
  }

  // Verify RAG retrieval accuracy & char caps
  const valveRag = retrieveDistillationContext({ query: 'show me inlet valve FV-101' });
  assert(valveRag.totalChars <= 1800, `RAG budget exceeded (${valveRag.totalChars} chars)`);
  assert(valveRag.chunks.some((c) => c.id === 'hw:feed_valve'), 'RAG failed to retrieve hw:feed_valve');

  const hydRag = retrieveDistillationContext({
    query: 'Fair jet flooding and Colburn efficiency',
    workbenchTab: 'hydraulics',
  });
  assert(hydRag.chunks.some((c) => c.id === 'prov:hydraulics_fair_flood'), 'RAG missed Fair flood');
  assert(hydRag.chunks.some((c) => c.id === 'prov:hydraulics_colburn_eff'), 'RAG missed Colburn eff');

  const azRag = retrieveDistillationContext({ query: 'can this model ethanol water azeotropes?' });
  assert(azRag.chunks.some((c) => c.id === 'lim:no_azeotropes'), 'RAG missed no_azeotropes boundary');

  const stages11 = selectRelevantStages(base, 'what is temperature on stage 11?', null);
  assert(stages11.some((s) => s.stageIndex === 11), 'Stage slicer missed queried stage 11');
  assert(stages11.length <= 8, `Expected <= 8 sliced stages, got ${stages11.length}`);

  const trimmedHist = trimConversationHistory(
    Array.from({ length: 16 }, (_, idx) => ({
      role: idx % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: 'x'.repeat(600),
    })),
    6,
  );
  assert.equal(trimmedHist.length, 12);
  assert(trimmedHist[1].content.length <= 450);

  // Verify Netflix cue chunking preserves decimals and streaming sentence extraction
  const cues = splitIntoNetflixCues('Overhead benzene reached 95.5% at 1.30 bar while Qr rose to 6.29 MW.');
  assert(cues.length >= 1);
  for (const c of cues) {
    assert(c.lines.length <= 2, 'Expected <= 2 lines per cue');
    assert(Number.isFinite(c.startSec) && Number.isFinite(c.endSec) && c.startSec < c.endSec);
  }
  assert(cues.map((c) => c.lines.join(' ')).join(' ').includes('95.5%'), 'Decimal 95.5% split incorrectly');
  assert.equal(findActiveCueIndex(cues, cues[0].startSec + 0.1), 0);

  const extracted = extractCompletedSentences('Purity hit 95.5% on tray 7. Wait for delta', 0);
  assert.equal(extracted.sentences.length, 1);
  assert.equal(extracted.sentences[0], 'Purity hit 95.5% on tray 7.');

  // Verify Phase 4 Gibbs tools: focusSubComponent, runChoreographedDemo, lookupStageOrKnowledge
  const emittedP4: GibbsStreamEvent[] = [];
  const p4State = {
    workingInput: { ...BASELINE_INPUT },
    workingContext: labCtx,
    touchedParts: [] as string[],
    touchedProvenance: [] as string[],
  };
  const focusOut = executeGibbsToolCall(
    'focusSubComponent',
    { narration: 'Focusing on FV-101', targetQuery: 'inlet valve', viewMode: 'ghost' },
    p4State,
    (ev) => emittedP4.push(ev),
  );
  assert.equal((focusOut.inspectedPart as { id: string } | null)?.id, 'feed_valve');

  const demoOut = executeGibbsToolCall(
    'runChoreographedDemo',
    {
      narration: 'Demonstrating flooding collapse',
      demoTitle: 'Flooding Collapse',
      beats: [
        { title: 'Design Baseline', narration: 'Start at 65% flood.', targetPartId: 'tray_07', viewMode: 'callout' },
        {
          title: 'Overload Column',
          narration: 'Push feed to 820 kmol/h and reflux to 3.2.',
          targetPartId: 'tray_09',
          inputPatch: { feedFlow: 820, refluxRatio: 3.2 },
        },
      ],
    },
    p4State,
    (ev) => emittedP4.push(ev),
  );
  assert.equal(demoOut.beatCount, 2);
  assert(emittedP4.some((e) => e.type === 'action' && e.action.kind === 'run_demo'));
  const liveDemo = buildLiveDemoScript(
    'Flooding Collapse',
    [
      { title: 'Start', narration: 'Baseline tray 7.' },
      { title: 'Flood', narration: 'Flooding trays.', inputPatch: { feedFlow: 820, refluxRatio: 3.2 } },
    ],
    BASELINE_INPUT,
  );
  assert.equal(liveDemo.beats.length, 2);

  const lookupOut = executeGibbsToolCall(
    'lookupStageOrKnowledge',
    { query: 'Eduljee weeping', stageNumbers: [5, 11] },
    p4State,
  );
  assert(String(lookupOut.retrievedKnowledge).includes('eduljee'));

  console.log('✓ Phase 4 lean RAG, 6-chapter Director scripts, Netflix cues & Gibbs tools verified');
}
