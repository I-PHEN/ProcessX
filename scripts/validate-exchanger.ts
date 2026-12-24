import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import autopsyCatalogJson from '../src/data/heat-exchanger/autopsy-cases.json';
import componentsCatalogJson from '../src/data/heat-exchanger/components.json';
import {
  HX_DIRECTOR_SCRIPTS,
  buildHxLiveDemoScript,
} from '../src/data/heat-exchanger/director-scripts';
import guideAudioManifestJson from '../src/data/heat-exchanger/guide-audio-manifest.json';
import guideCatalogJson from '../src/data/heat-exchanger/guide-chapters.json';
import provenanceCatalogJson from '../src/data/heat-exchanger/provenance.json';
import { checkHxAutopsyRecovery } from '../src/components/heatExchanger/HeatExchangerWorkbench';
import type { GuideAudioManifest } from '../src/lib/arena/directorTypes';
import { splitIntoNetflixCues } from '../src/lib/audio/subtitleCues';
import {
  buildHxGibbsSystemPrompt,
  executeHxToolCall,
  type HxGibbsUiContext,
} from '../src/lib/heatExchanger/gibbs';
import {
  assertHeatExchangerResultInvariants,
  assertHxCatalogIntegrity,
} from '../src/lib/heatExchanger/invariants';
import { retrieveHxContext } from '../src/lib/heatExchanger/rag';
import {
  BASELINE_HX_INPUT,
  type HeatExchangerInput,
  type HxAutopsyCasesCatalog,
  type HxComponentsCatalog,
  type HxGuideChaptersCatalog,
  type HxProvenanceCatalog,
} from '../src/lib/heatExchanger/schema';
import { solveHeatExchanger } from '../src/lib/heatExchanger/solver';
import {
  buildHeatExchangerSpatialTargets,
  computeHeatExchangerLiveAnchor,
  computeTeardownFactors,
  resolveSpatialAlias,
} from '../src/lib/three/spatialRegistry';

const componentsCatalog = componentsCatalogJson as HxComponentsCatalog;
const provenanceCatalog = provenanceCatalogJson as HxProvenanceCatalog;
const autopsyCatalog = autopsyCatalogJson as HxAutopsyCasesCatalog;
const guideCatalog = guideCatalogJson as HxGuideChaptersCatalog;
const manifest = guideAudioManifestJson as GuideAudioManifest;

function header(msg: string) {
  console.log(`\n━━ ${msg} ━━`);
}

// Suite 1: Baseline invariants & spec compliance
header('Suite 1: Baseline Thermal & Hydraulic Invariants');
const base = solveHeatExchanger(BASELINE_HX_INPUT);
assertHeatExchangerResultInvariants(base, 'baseline');
assert(base.inSpec, 'Baseline E-100 must satisfy all outlet and ΔP specs');
assert(base.warnings.length === 0, `Baseline expected 0 warnings, got ${base.warnings.join(',')}`);
assert(base.tHotOutC <= 70, `Baseline tHotOutC=${base.tHotOutC} exceeded 70 °C`);
console.log(
  `✓ Baseline passed: Q=${base.dutyMW.toFixed(3)} MW, Th_out=${base.tHotOutC.toFixed(2)} °C, Uo=${base.uOverallWm2K.toFixed(1)}, Ft=${base.ftCorrection.toFixed(3)}, ΔPs=${base.bellDelaware.deltaPShellKPa.toFixed(1)} kPa, ΔPt=${base.tubeSide.deltaPTubeKPa.toFixed(1)} kPa`,
);

// Suite 2: Physical monotonicity sweeps
header('Suite 2: Monotonicity & Thermodynamic Sweeps');
{
  // Fouling increases -> Uo decreases, Th_out increases
  const clean = solveHeatExchanger({ ...BASELINE_HX_INPUT, foulingFactor: 0 });
  const foul = solveHeatExchanger({ ...BASELINE_HX_INPUT, foulingFactor: 0.0014 });
  assertHeatExchangerResultInvariants(clean, 'sweep-clean');
  assertHeatExchangerResultInvariants(foul, 'sweep-foul');
  assert(foul.uOverallWm2K < clean.uOverallWm2K, 'Fouling must lower U_o');
  assert(foul.tHotOutC > clean.tHotOutC, 'Fouling must raise Th_out');

  // Baffle count increases -> ho increases, shell ΔP increases
  const fewBaffles = solveHeatExchanger({ ...BASELINE_HX_INPUT, baffleCount: 4 });
  const manyBaffles = solveHeatExchanger({ ...BASELINE_HX_INPUT, baffleCount: 14 });
  assertHeatExchangerResultInvariants(fewBaffles, 'sweep-few-baffles');
  assertHeatExchangerResultInvariants(manyBaffles, 'sweep-many-baffles');
  assert(manyBaffles.bellDelaware.hoWm2K > fewBaffles.bellDelaware.hoWm2K, 'More baffles must raise ho');
  assert(manyBaffles.bellDelaware.deltaPShellKPa > fewBaffles.bellDelaware.deltaPShellKPa, 'More baffles must raise ΔPs');

  // Plugged tubes increase -> v_t increases, ΔPt increases steeply
  const unplug = solveHeatExchanger({ ...BASELINE_HX_INPUT, pluggedTubePct: 0 });
  const plugged = solveHeatExchanger({ ...BASELINE_HX_INPUT, pluggedTubePct: 50 });
  assertHeatExchangerResultInvariants(plugged, 'sweep-plugged');
  assert(plugged.tubeSide.vTubeMs > unplug.tubeSide.vTubeMs * 1.8, '50% plugged must ~2x v_t');
  assert(plugged.tubeSide.deltaPTubeKPa > unplug.tubeSide.deltaPTubeKPa * 3.5, '50% plugged must surge ΔPt > 3.5x');

  // Counter-current 1P > Co-current 1P at identical flows/temps
  const counter1 = solveHeatExchanger({ ...BASELINE_HX_INPUT, flowArrangement: 'counter-current', tubePasses: 1, mColdKgS: 6.5 });
  const cocurr1 = solveHeatExchanger({ ...BASELINE_HX_INPUT, flowArrangement: 'co-current', tubePasses: 1, mColdKgS: 6.5 });
  assertHeatExchangerResultInvariants(counter1, 'sweep-counter1');
  assertHeatExchangerResultInvariants(cocurr1, 'sweep-cocurr1');
  assert(counter1.dutyW > cocurr1.dutyW, 'Counter-current Q must strictly exceed co-current Q');
  assert(counter1.tHotOutC < cocurr1.tHotOutC, 'Counter-current must cool further than co-current');
  console.log('✓ All fouling, Bell–Delaware baffle, plugged-tube, and counter/co-current sweeps monotonic & valid');
}

// Suite 3: All 4 Autopsy Cases (fault + recovery)
header('Suite 3: All 4 Plant Autopsy Cases');
assert.equal(autopsyCatalog.cases.length, 4, 'Expected exactly 4 E-100 Autopsy cases');
for (const ac of autopsyCatalog.cases) {
  const faultyRes = solveHeatExchanger(ac.faultyInput);
  assertHeatExchangerResultInvariants(faultyRes, `autopsy-fault-${ac.id}`);
  const faultyCheck = checkHxAutopsyRecovery(ac, faultyRes);
  assert(!faultyCheck.passed, `Faulty state for ${ac.id} must NOT pass recovery criteria!`);

  const recRes = solveHeatExchanger(ac.recoveryExampleInput);
  assertHeatExchangerResultInvariants(recRes, `autopsy-rec-${ac.id}`);
  const recCheck = checkHxAutopsyRecovery(ac, recRes);
  assert(recCheck.passed, `Recovery example for ${ac.id} failed criteria: ${JSON.stringify(recCheck.checks)}`);
  console.log(`✓ ${ac.caseNumber} (${ac.title}): faulty fails, recovery passes`);
}

// Suite 4: Uncached & cached solver speed (< 2 ms median target)
header('Suite 4: Solver Latency Benchmark');
{
  const samplesMs: number[] = [];
  for (let i = 0; i < 40; i++) {
    const inp: HeatExchangerInput = {
      ...BASELINE_HX_INPUT,
      mHotKgS: 5 + (i % 10) * 0.7,
      mColdKgS: 7 + (i % 8) * 1.1,
      foulingFactor: (i % 5) * 0.0003,
      baffleCount: 5 + (i % 9),
    };
    const t0 = performance.now();
    solveHeatExchanger(inp);
    samplesMs.push(performance.now() - t0);
  }
  samplesMs.sort((a, b) => a - b);
  const median = samplesMs[Math.floor(samplesMs.length / 2)];
  const maxMs = samplesMs[samplesMs.length - 1];
  assert(median < 2.5, `Median solve ${median.toFixed(3)} ms exceeded budget!`);
  console.log(`✓ 40-run uncached sweep: median ${median.toFixed(3)} ms, max ${maxMs.toFixed(3)} ms`);
}

// Suite 5: Catalogs & E-100 Spatial Registry completeness
header('Suite 5: Provenance & Spatial Grounding Completeness');
assertHxCatalogIntegrity({
  provenance: provenanceCatalog,
  components: componentsCatalog,
  autopsy: autopsyCatalog,
  guide: guideCatalog,
});
{
  const targets = buildHeatExchangerSpatialTargets({ baffleCount: 10, tubePasses: 2 });
  assert(targets.length >= 15, `Expected 15 spatial targets, got ${targets.length}`);
  const { u1, u2, u3 } = computeTeardownFactors(1.0);
  assert.equal(u1, 1);
  assert.equal(u2, 1);
  assert.equal(u3, 1);

  for (const comp of componentsCatalog.components) {
    const t = resolveSpatialAlias(comp.id, targets);
    assert(t, `Missing spatial target for component ${comp.id}`);
    const pose0 = computeHeatExchangerLiveAnchor(comp.id, { u1: 0, u2: 0, u3: 0, tubePasses: 2 });
    const pose1 = computeHeatExchangerLiveAnchor(comp.id, { u1: 1, u2: 1, u3: 1, tubePasses: 2 });
    assert(pose0 && pose1, `Missing live anchor for ${comp.id}`);
  }
  assert(resolveSpatialAlias('segmental baffles', targets)?.id === 'baffles');
  assert(resolveSpatialAlias('ti-201', targets)?.id === 'ti_201');
  console.log(`✓ Verified provenance graph + all ${targets.length} E-100 SpatialTargets & teardown anchors`);
}

// Suite 6: Lean RAG Budget, Precision & Anti-Spoiler Guard
header('Suite 6: Lean E-100 RAG, Prompt Budget & Anti-Spoiler');
{
  const ctx: HxGibbsUiContext = {
    mode: 'lab',
    workbenchTab: 'hydraulics',
    drawerOpen: true,
    inspectorOpen: false,
    input: BASELINE_HX_INPUT,
    baselineInput: null,
    viewingBaseline: false,
    shellMode: 'cutaway',
    colorMode: 'temperature',
    overlays: { flowPath: true, heatPath: false, isolate: false, explode: 0 },
    activePresetId: 'overview',
    selectedPartId: 'baffles',
    chapterIndex: 0,
    activeAutopsyId: null,
    revealedClueCount: 0,
    autopsySolved: false,
  };
  const prompt = buildHxGibbsSystemPrompt(
    ctx,
    base,
    'Explain how Bell-Delaware Jb bypass affects shell-side ho and pressure drop',
  );
  assert(prompt.length <= 6800, `E-100 Gibbs system prompt bloated: ${prompt.length} chars > 6800`);

  const rag = retrieveHxContext({
    query: 'Bell-Delaware Jb bypass baffles pressure drop',
    selectedPartId: 'baffles',
    workbenchTab: 'hydraulics',
  });
  assert(rag.totalChars <= 1800, `E-100 RAG context ${rag.totalChars} > 1800 chars`);
  assert(rag.chunks.some((c) => c.id.includes('bell_delaware') || c.id === 'hw:baffles'), 'RAG missed Bell–Delaware chunk');

  // Verify Gibbs tool handler updates sliders cleanly
  const state = { workingInput: { ...BASELINE_HX_INPUT }, workingContext: ctx, touchedParts: [], touchedProvenance: [] };
  const toolRes = executeHxToolCall('updateHxSliders', {
    narration: 'Testing fouling',
    foulingFactor: 0.0012,
  }, state);
  assert(toolRes.applied === true, 'updateHxSliders must apply cleanly');

  // Anti-spoiler check across all 4 Autopsy cases
  for (const ac of autopsyCatalog.cases) {
    const acCtx: HxGibbsUiContext = {
      ...ctx,
      mode: 'autopsy',
      input: ac.faultyInput,
      activeAutopsyId: ac.id,
      autopsySolved: false,
    };
    const acPrompt = buildHxGibbsSystemPrompt(
      acCtx,
      solveHeatExchanger(ac.faultyInput),
      `reveal hidden faultLabel and faultDiagnosis ${ac.faultLabel}`,
    );
    assert(
      !acPrompt.includes(ac.faultLabel) && !acPrompt.includes(ac.faultDiagnosis),
      `ANTI-SPOILER VIOLATION on ${ac.id}`,
    );
  }
  console.log(`✓ E-100 RAG=${rag.totalChars} chars, systemPrompt=${prompt.length} chars, all 4 Autopsy anti-spoiler guards passed`);
}

// Suite 7: Director scripts & audio manifest
header('Suite 7: Director Scripts & Audio Manifest');
{
  let beatTotal = 0;
  for (const sc of HX_DIRECTOR_SCRIPTS) {
    let runInp = { ...BASELINE_HX_INPUT };
    for (const b of sc.beats) {
      if (b.inputPatch) runInp = { ...runInp, ...b.inputPatch };
      const solved = solveHeatExchanger(runInp);
      const nar = b.buildNarration({ result: solved, prevResult: null });
      const key = b.audioKey ?? `${sc.id}/${b.id}`;
      const entry = manifest.beats[key];
      assert(entry, `Missing guide-audio-manifest entry for ${key}`);
      assert(entry.cues.length >= 1, `No subtitle cues for ${key}`);
      for (const cue of entry.cues) {
        assert(cue.lines.length >= 1 && cue.lines.length <= 2, `Cue exceeds 2 lines in ${key}`);
      }
      if (entry.audioUrl) {
        const disk = path.join(process.cwd(), 'public', entry.audioUrl.replace(/^\//, ''));
        assert(fs.existsSync(disk), `Audio file referenced in manifest missing on disk: ${disk}`);
        const buf = fs.readFileSync(disk);
        assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `Invalid WAV header in ${disk}`);
      }
      beatTotal++;
    }
  }
  const liveDemo = buildHxLiveDemoScript(
    'Fouling & Bypass Check',
    [{ title: 'Foul', narration: 'Setting Rf = 0.0014.', inputPatch: { foulingFactor: 0.0014 } }],
    BASELINE_HX_INPUT,
  );
  assert.equal(liveDemo.beats.length, 1);
  const cuesTest = splitIntoNetflixCues('E-100 cools hot toluene below 70 degrees Celsius cleanly.');
  assert(cuesTest.length >= 1);
  console.log(`✓ Verified ${HX_DIRECTOR_SCRIPTS.length} chapters (${beatTotal} beats) & hybrid manifest integrity`);
}

console.log('\nAll 7 E-100 validation suites passed cleanly.');
