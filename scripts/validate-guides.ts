/**
 * Checks the code-written guides and quizzes (P-100, V-102):
 * - every chapter has its narrated tour, and every tour step points at a real part, camera view
 *   and source;
 * - every narration builds from the solved plant with no NaN, undefined or empty text;
 * - every quiz answer is true of the solver at that question's set-up.
 *
 *   bun scripts/validate-guides.ts
 */

import assert from 'node:assert/strict';
import pumpComponents from '../src/data/pump/components.json';
import pumpProvenance from '../src/data/pump/provenance.json';
import flashComponents from '../src/data/flash/components.json';
import flashProvenance from '../src/data/flash/provenance.json';
import { PUMP_GUIDE, PUMP_GUIDE_SETUPS } from '../src/data/pump/guide';
import { FLASH_GUIDE, FLASH_GUIDE_SETUPS } from '../src/data/flash/guide';
import type { LabGuideCatalog } from '../src/lib/arena/labGuide';
import { getPumpPresets } from '../src/lib/pump/presets';
import { getFlashPresets } from '../src/lib/flash/presets';
import { BASELINE_PUMP_INPUT, type PumpInput } from '../src/lib/pump/schema';
import { solvePump } from '../src/lib/pump/solver';
import { BASELINE_FLASH_INPUT, type FlashInput } from '../src/lib/flash/schema';
import { solveFlash } from '../src/lib/flash/solver';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

function checkCatalog<TInput extends object, TResult>(
  label: string,
  catalog: LabGuideCatalog<TInput, TResult>,
  baseline: TInput,
  solve: (i: TInput) => TResult,
  partIds: Set<string>,
  presetIds: Set<string>,
  provenanceIds: Set<string>,
  extraParts: Set<string> = new Set(),
) {
  const part = (id: string | null | undefined, where: string) =>
    assert.ok(!id || partIds.has(id) || extraParts.has(id), `${where}: unknown part "${id}"`);
  const preset = (id: string | undefined, where: string) => assert.ok(!id || presetIds.has(id), `${where}: unknown camera view "${id}"`);
  const sources = (ids: string[], where: string) =>
    ids.forEach((p) => assert.ok(provenanceIds.has(p), `${where}: unknown source "${p}"`));

  check(`${label}: chapters are numbered in order and each has its tour`, () => {
    assert.ok(catalog.chapters.length >= 4, 'a guide needs at least four chapters');
    catalog.chapters.forEach((ch, i) => {
      assert.equal(ch.number, i + 1, `${ch.id} is numbered ${ch.number}, expected ${i + 1}`);
      const script = catalog.scripts.find((s) => s.id === ch.id);
      assert.ok(script, `${ch.id} has no narrated tour`);
      assert.equal(script!.chapterIndex, i, `${ch.id}'s tour has chapterIndex ${script!.chapterIndex}`);
      assert.ok(script!.beats.length >= 2, `${ch.id}'s tour has fewer than two steps`);
      part(ch.targetPartId, ch.id);
      preset(ch.cameraPreset, ch.id);
      sources(ch.provenanceIds, ch.id);
      assert.ok(ch.keyTakeaways.length >= 2, `${ch.id} needs at least two takeaways`);
    });
    assert.equal(new Set(catalog.chapters.map((c) => c.id)).size, catalog.chapters.length, 'duplicate chapter id');
  });

  check(`${label}: every tour step narrates real numbers from the solved plant`, () => {
    for (const script of catalog.scripts) {
      let input = { ...baseline };
      let prev: TResult | null = null;
      for (const beat of script.beats) {
        part(beat.targetPartId, `${script.id}/${beat.id}`);
        preset(beat.cameraPreset, `${script.id}/${beat.id}`);
        input = { ...input, ...(beat.inputPatch ?? {}) };
        const result = solve(input);
        const text = beat.buildNarration({ result, prevResult: prev });
        assert.ok(text.trim().length > 40, `${script.id}/${beat.id}: narration too short`);
        assert.ok(!/NaN|undefined|Infinity|null/.test(text), `${script.id}/${beat.id}: bad number in "${text}"`);
        prev = result;
      }
    }
  });

  check(`${label}: quiz items are well formed`, () => {
    assert.ok(catalog.quiz.length >= 6, 'a quiz needs at least six questions');
    for (const q of catalog.quiz) {
      assert.equal(q.options.length, 4, `${q.id} needs four options`);
      assert.ok(q.options.some((o) => o.id === q.correctOptionId), `${q.id}: correct option missing`);
      assert.equal(new Set(q.options.map((o) => o.id)).size, 4, `${q.id}: duplicate option ids`);
      part(q.focusPartId, q.id);
      sources(q.provenanceIds, q.id);
    }
    assert.equal(new Set(catalog.quiz.map((q) => q.id)).size, catalog.quiz.length, 'duplicate quiz id');
    // Answers should not all be the same letter.
    assert.ok(new Set(catalog.quiz.map((q) => q.correctOptionId)).size >= 3, 'answers are too predictable');
  });
}

console.log('guides and quizzes');

const pumpParts = new Set((pumpComponents as { components: Array<{ id: string }> }).components.map((c) => c.id));
checkCatalog(
  'P-100',
  PUMP_GUIDE,
  BASELINE_PUMP_INPUT,
  solvePump,
  pumpParts,
  new Set(getPumpPresets().map((p) => p.id)),
  new Set((pumpProvenance as { entries: Array<{ id: string }> }).entries.map((e) => e.id)),
);

const flashParts = new Set((flashComponents as { components: Array<{ id: string }> }).components.map((c) => c.id));
checkCatalog(
  'V-102',
  FLASH_GUIDE,
  BASELINE_FLASH_INPUT,
  solveFlash,
  flashParts,
  new Set(getFlashPresets().map((p) => p.id)),
  new Set((flashProvenance as { entries: Array<{ id: string }> }).entries.map((e) => e.id)),
);

// ---------------------------------------------------------------- P-100 answers against the solver

const P = (patch: Partial<PumpInput> = {}) => solvePump({ ...BASELINE_PUMP_INPUT, ...patch });
const pBase = P();
const PS = PUMP_GUIDE_SETUPS;

check('P-100 quiz: throttling to 30 % drops below minimum flow and shakes the pump', () => {
  const r = P(PS.throttled);
  assert.ok(r.flowM3h < r.mcsfM3h, `flow ${r.flowM3h} is not below MCSF ${r.mcsfM3h}`);
  assert.ok(r.vibrationMmS > pBase.vibrationMmS * 2, 'vibration did not rise');
  assert.ok(r.suctionPressureBarG >= pBase.suctionPressureBarG, 'suction pressure should not fall');
  assert.ok(r.cavitation === 'none', 'should not cavitate');
});

check('P-100 quiz: 95 °C feed cuts NPSHa from ~12 m to ~4 m', () => {
  const r = P(PS.hotFeed);
  assert.ok(pBase.npshaM > 11 && pBase.npshaM < 14, `baseline NPSHa ${pBase.npshaM}`);
  assert.ok(r.npshaM > 3 && r.npshaM < 5.5, `hot NPSHa ${r.npshaM}`);
  assert.ok(r.muPaS < pBase.muPaS, 'hot water should be thinner');
});

check('P-100 quiz: the cavitation set-up cavitates, and only raising the tank cures it', () => {
  const sick = P(PS.cavitating);
  assert.ok(sick.cavitation === 'cavitating' || sick.cavitation === 'breakdown', `not cavitating: ${sick.cavitation}`);
  const fixed = P(PS.cavitatingFixed);
  assert.equal(fixed.cavitation, 'none', 'raising the tank did not cure it');
  assert.ok(fixed.npshMarginRatio >= 1.3, `margin ${fixed.npshMarginRatio} below 1.3`);
  const faster = P({ ...PS.cavitating, speedRpm: 3200 });
  assert.ok(faster.npshMarginRatio <= sick.npshMarginRatio + 1e-9, 'speeding up should not help');
  const suctionThrottled = P({ ...PS.cavitating, suctionValveOpeningPct: 40 });
  assert.ok(suctionThrottled.npshaM <= sick.npshaM + 1e-9, 'throttling the suction should not help');
});

check('P-100 quiz: slowing the VFD holds the flow for about half the power', () => {
  const vfd = P(PS.vfdSameFlow);
  assert.ok(Math.abs(vfd.flowM3h - pBase.flowM3h) < 0.5, `VFD flow ${vfd.flowM3h} vs ${pBase.flowM3h}`);
  assert.ok(vfd.electricalPowerKW < pBase.electricalPowerKW * 0.6, `VFD ${vfd.electricalPowerKW} kW vs ${pBase.electricalPowerKW} kW`);
  const both = P({ pumpsRunning: 2 });
  assert.ok(both.electricalPowerKW > pBase.electricalPowerKW, 'two throttled pumps should draw more');
});

check('P-100 quiz: half speed cannot beat the static head', () => {
  const r = P(PS.halfSpeed);
  assert.ok(r.flowM3h < 0.05, `flow ${r.flowM3h}`);
  assert.ok(Math.abs(r.shutoffHeadM - pBase.shutoffHeadM / 4) < 1, `shut-off ${r.shutoffHeadM} vs ${pBase.shutoffHeadM}/4`);
  assert.ok(r.shutoffHeadM < r.staticHeadM, `shut-off ${r.shutoffHeadM} m vs static ${r.staticHeadM} m`);
  assert.ok(Math.abs(r.staticHeadM - 21) < 1.5, `static head ${r.staticHeadM} m, the answer says about 21 m`);
});

check('P-100 quiz: a second pump against the throttled valve barely adds flow', () => {
  const r = P(PS.parallelThrottled);
  assert.ok(r.flowM3h < pBase.flowM3h * 1.1, `flow ${r.flowM3h}`);
  assert.ok(r.bepRatio < 0.5, `per-pump BEP ratio ${r.bepRatio}`);
  const open = P(PS.parallelOpen);
  assert.ok(open.flowM3h > pBase.flowM3h * 2, `open parallel flow ${open.flowM3h}`);
});

check('P-100 quiz: a reversed motor still pumps, but about half', () => {
  const r = P(PS.reverse);
  assert.ok(r.flowM3h > 4 && r.flowM3h < pBase.flowM3h * 0.65, `flow ${r.flowM3h}`);
  assert.ok(r.headM < pBase.headM * 0.7, `head ${r.headM}`);
  assert.ok(r.vibrationMmS > pBase.vibrationMmS, 'vibration should rise');
});

// ---------------------------------------------------------------- V-102 answers against the solver

const F = (patch: Partial<FlashInput> = {}) => solveFlash({ ...BASELINE_FLASH_INPUT, ...patch });
const fBase = F();
const FS = FLASH_GUIDE_SETUPS;

check('V-102 quiz: 0.30 bar almost stops the flash and the PO slips', () => {
  const r = F(FS.weakVacuum);
  assert.ok(r.poRecoveryPct < 2, `PO recovery ${r.poRecoveryPct}`);
  assert.ok(r.poToColumnKgH > fBase.poToColumnKgH * 1.2, 'PO to column should rise');
  assert.ok(Math.abs(fBase.poRecoveryPct - 27) < 3, `baseline recovery ${fBase.poRecoveryPct}, the answer says 27 %`);
});

check('V-102 quiz: the flash cools the feed by about 14 °C with no duty', () => {
  assert.ok(Math.abs(fBase.flashCoolingC - 14) < 1.5, `cooling ${fBase.flashCoolingC}`);
  assert.ok(Math.abs(fBase.core.tempC - 38) < 1.5, `drum ${fBase.core.tempC} °C`);
});

check('V-102 quiz: without the mesh pad liquid goes overhead and v_max falls', () => {
  const r = F(FS.noMesh);
  assert.ok(r.carryOverKgH > 0.2 && fBase.carryOverKgH < 0.05, `carry-over ${r.carryOverKgH} vs ${fBase.carryOverKgH}`);
  assert.ok(r.vMaxMs < fBase.vMaxMs, 'v_max should fall');
  assert.equal(r.vapourMolPct, fBase.vapourMolPct, 'the flash itself should not change');
});

check('V-102 quiz: a bare nozzle has a far lower momentum limit and entrains much more', () => {
  const r = F(FS.noVane);
  assert.ok(r.inletMomentumLimitPa < fBase.inletMomentumLimitPa / 3, 'limit should fall');
  assert.ok(r.inletMomentumPa > r.inletMomentumLimitPa && fBase.inletMomentumPa < fBase.inletMomentumLimitPa, 'jet should pass only the bare limit');
  assert.ok(r.entrainedKgH > fBase.entrainedKgH * 10, `entrainment ${r.entrainedKgH} vs ${fBase.entrainedKgH}`);
});

check('V-102 quiz: a low level costs surge time and P-101 NPSH margin', () => {
  const r = F(FS.lowLevel);
  assert.ok(r.residenceMin < fBase.residenceMin * 0.6, `residence ${r.residenceMin}`);
  assert.ok(r.npshaM < fBase.npshaM && r.npshaM > r.npshrM, `NPSHa ${r.npshaM} / NPSHr ${r.npshrM}`);
  assert.ok(Math.abs(r.poRecoveryPct - fBase.poRecoveryPct) < 1e-6, 'PO recovery should not change');
});

check('V-102 quiz: hotter feed recovers more PO but passes the vane limit', () => {
  const r = F(FS.hotterFeed);
  assert.ok(r.poRecoveryPct > fBase.poRecoveryPct + 10, `recovery ${r.poRecoveryPct}`);
  assert.ok(r.inletMomentumPa > r.inletMomentumLimitPa, 'momentum should pass the limit');
  assert.ok(r.meohToVapourPct > fBase.meohToVapourPct * 1.5, 'more methanol should go overhead');
});

console.log(`\n${passed} guide and quiz checks passed`);
