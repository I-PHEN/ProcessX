/**
 * Deterministic validation suite for Procedural Physics Audio mappings.
 * Verifies every sound channel tracks real TypeScript solver physics with
 * finite, safe-bounded gains and unmistakable alarm signatures.
 */

import assert from 'node:assert/strict';
import plantAutopsyJson from '../src/data/plant/autopsy-cases.json';
import {
  cstrResultToAudioParams,
  distillationResultToAudioParams,
  plantResultToAudioParams,
  pumpResultToAudioParams,
  type PhysicsSoundParams,
} from '../src/lib/audio/physicsAudioParams';
import { BASELINE_CSTR_INPUT } from '../src/lib/cstr/schema';
import { solveCstrSteadyState } from '../src/lib/cstr/solver';
import { BASELINE_INPUT as BASELINE_DISTILL_INPUT } from '../src/lib/distillation/schema';
import { solveDistillation } from '../src/lib/distillation/solver';
import { BASELINE_PLANT_INPUT, type PlantAutopsyCasesCatalog } from '../src/lib/plant/schema';
import { solvePlant } from '../src/lib/plant/solver';
import { BASELINE_PUMP_INPUT } from '../src/lib/pump/schema';
import { solvePump } from '../src/lib/pump/solver';

let passed = 0;

function check(label: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✓ ${label}`);
}

function assertSafeBounds(p: PhysicsSoundParams, name: string): void {
  const nums: Array<[string, number, number, number]> = [
    ['motorHumHz', p.motorHumHz, 0, 120],
    ['bladePassHz', p.bladePassHz, 0, 500],
    ['motorHumGain', p.motorHumGain, 0, 0.3],
    ['flowWhooshGain', p.flowWhooshGain, 0, 0.2],
    ['cavitationIntensity', p.cavitationIntensity, 0, 1],
    ['vaporHissGain', p.vaporHissGain, 0, 0.2],
    ['floodChugRateHz', p.floodChugRateHz, 0.5, 6],
    ['floodChugGain', p.floodChugGain, 0, 0.36],
    ['weepDripGain', p.weepDripGain, 0, 0.16],
    ['agitatorRumbleHz', p.agitatorRumbleHz, 0, 100],
    ['agitatorGain', p.agitatorGain, 0, 0.2],
    ['thermalBoilGain', p.thermalBoilGain, 0, 0.36],
    ['psvShriekGain', p.psvShriekGain, 0, 0.42],
    ['psvPitchHz', p.psvPitchHz, 1500, 4000],
  ];
  for (const [k, v, lo, hi] of nums) {
    assert.ok(Number.isFinite(v), `${name}.${k} must be finite (got ${v})`);
    assert.ok(v >= lo && v <= hi, `${name}.${k}=${v} outside [${lo}, ${hi}]`);
  }
  assert.ok(p.activeSignature.trim().length > 0, `${name}.activeSignature must be non-empty`);
}

console.log('P-100 centrifugal pump audio');
check('baseline pump produces calm steady hum with zero cavitation', () => {
  const base = pumpResultToAudioParams(solvePump(BASELINE_PUMP_INPUT));
  assertSafeBounds(base, 'pump.baseline');
  assert.equal(base.alertLevel, 'calm');
  assert.ok(base.motorHumGain > 0.08);
  assert.equal(base.cavitationIntensity, 0);
  assert.ok(Math.abs(base.motorHumHz - BASELINE_PUMP_INPUT.speedRpm / 60) < 0.5);
  assert.ok(Math.abs(base.bladePassHz - base.motorHumHz * 6) < 1);
});

check('pump motor & blade-pass pitch tracks VFD speed monotonically', () => {
  const slow = pumpResultToAudioParams(solvePump({ ...BASELINE_PUMP_INPUT, speedRpm: 1800 }));
  const fast = pumpResultToAudioParams(solvePump({ ...BASELINE_PUMP_INPUT, speedRpm: 3200 }));
  assertSafeBounds(slow, 'pump.slow');
  assertSafeBounds(fast, 'pump.fast');
  assert.ok(fast.motorHumHz > slow.motorHumHz);
  assert.ok(fast.bladePassHz > slow.bladePassHz);
});

check('Autopsy Case 01 (hot suction lift) triggers cavitation gravel alarm', () => {
  const cav = pumpResultToAudioParams(
    solvePump({
      ...BASELINE_PUMP_INPUT,
      liquidTempC: 88,
      tankLevelM: -2,
    }),
  );
  assertSafeBounds(cav, 'pump.cavitation');
  assert.equal(cav.alertLevel, 'alarm');
  assert.ok(cav.cavitationIntensity >= 0.35, `expected cavitation >= 0.35, got ${cav.cavitationIntensity}`);
  assert.match(cav.activeSignature.toLowerCase(), /cavitation/);
});

check('closed discharge valve triggers deadhead strain alarm', () => {
  const dead = pumpResultToAudioParams(solvePump({ ...BASELINE_PUMP_INPUT, valveOpeningPct: 0 }));
  assertSafeBounds(dead, 'pump.deadhead');
  assert.equal(dead.alertLevel, 'alarm');
  assert.match(dead.activeSignature.toLowerCase(), /deadhead/);
});

console.log('T-101 distillation column audio');
check('baseline column produces calm steady vapor hiss with low chug', () => {
  const base = distillationResultToAudioParams(solveDistillation(BASELINE_DISTILL_INPUT));
  assertSafeBounds(base, 'column.baseline');
  assert.equal(base.alertLevel, 'calm');
  assert.ok(base.vaporHissGain > 0.04);
  assert.ok(base.floodChugGain < 0.08);
});

check('Autopsy flooding case (F=820, R=3.2) floods trays and drives rhythmic chug alarm', () => {
  const flood = distillationResultToAudioParams(
    solveDistillation({
      ...BASELINE_DISTILL_INPUT,
      feedFlow: 820,
      refluxRatio: 3.2,
    }),
  );
  assertSafeBounds(flood, 'column.flood');
  assert.equal(flood.alertLevel, 'alarm');
  assert.ok(flood.floodChugGain >= 0.14, `expected floodChugGain >= 0.14, got ${flood.floodChugGain}`);
  assert.ok(flood.floodChugRateHz >= 2.0, `expected floodChugRateHz >= 2.0, got ${flood.floodChugRateHz}`);
  assert.match(flood.activeSignature.toLowerCase(), /flood|backup/);
});

check('Autopsy weeping/dumping case (F=210, R=1.6, P=1.3 bar) triggers tray drip/rain audio', () => {
  const weep = distillationResultToAudioParams(
    solveDistillation({
      ...BASELINE_DISTILL_INPUT,
      feedFlow: 210,
      feedTempC: 103,
      feedPressureBar: 1.3,
      refluxRatio: 1.6,
      stages: 14,
      feedStage: 7,
    }),
  );
  assertSafeBounds(weep, 'column.weep');
  assert.ok(weep.alertLevel === 'caution' || weep.alertLevel === 'alarm');
  assert.ok(weep.weepDripGain >= 0.06, `expected weepDripGain >= 0.06, got ${weep.weepDripGain}`);
  assert.match(weep.activeSignature.toLowerCase(), /weep|dump/);
});

console.log('R-100 CSTR reactor audio');
check('baseline reactor has steady agitator hum and zero PSV shriek', () => {
  const base = cstrResultToAudioParams(solveCstrSteadyState(BASELINE_CSTR_INPUT));
  assertSafeBounds(base, 'cstr.baseline');
  assert.equal(base.alertLevel, 'calm');
  assert.ok(base.agitatorGain > 0.05);
  assert.equal(base.psvShriekGain, 0);
});

check('agitator trip silences agitator hum and raises alarm', () => {
  const tripped = cstrResultToAudioParams(
    solveCstrSteadyState({ ...BASELINE_CSTR_INPUT, agitatorRpm: 0 }),
  );
  assertSafeBounds(tripped, 'cstr.trip');
  assert.equal(tripped.agitatorGain, 0);
  assert.equal(tripped.alertLevel, 'alarm');
});

check('Autopsy runaway case triggers boiling rumble and PSV-100 relief shriek', () => {
  const runaway = cstrResultToAudioParams(
    solveCstrSteadyState({
      ...BASELINE_CSTR_INPUT,
      coolantFlowKgS: 0.25,
      feedConcMolM3: 4600,
      feedTempC: 28,
    }),
  );
  assertSafeBounds(runaway, 'cstr.runaway');
  assert.equal(runaway.alertLevel, 'alarm');
  assert.ok(runaway.thermalBoilGain >= 0.15, `expected boil >= 0.15, got ${runaway.thermalBoilGain}`);
  assert.ok(runaway.psvShriekGain >= 0.12, `expected psv >= 0.12, got ${runaway.psvShriekGain}`);
  assert.match(runaway.activeSignature, /PSV-100/);
});

console.log('Connected PG plant audio');
check('baseline plant is calm and shifts mix toward focused unit', () => {
  const solved = solvePlant(BASELINE_PLANT_INPUT);
  const overview = plantResultToAudioParams(solved, 'overview');
  const rFocus = plantResultToAudioParams(solved, 'r100');
  const tFocus = plantResultToAudioParams(solved, 't101');
  assertSafeBounds(overview, 'plant.overview');
  assertSafeBounds(rFocus, 'plant.r100');
  assertSafeBounds(tFocus, 'plant.t101');
  assert.equal(overview.alertLevel, 'calm');
  assert.equal(overview.psvShriekGain, 0);
  assert.ok(rFocus.agitatorGain > tFocus.agitatorGain);
  assert.ok(tFocus.vaporHissGain > rFocus.vaporHissGain);
});

const plantAutopsy = plantAutopsyJson as PlantAutopsyCasesCatalog;

check('plant Autopsy P-03 runaway PSV alarm cuts through even when camera focuses T-101', () => {
  const p03 = plantAutopsy.cases.find((c) => c.caseNumber === 'CASE P-03');
  assert.ok(p03, 'CASE P-03 must exist');
  const solved = solvePlant(p03.faultyInput);
  const tView = plantResultToAudioParams(solved, 't101');
  assertSafeBounds(tView, 'plant.runaway.t101view');
  assert.equal(tView.alertLevel, 'alarm');
  assert.ok(tView.psvShriekGain >= 0.1, `expected audible PSV shriek, got ${tView.psvShriekGain}`);
});

check('plant Autopsy P-01 E-100 fouling surge flooding T-101 raises flooding chug alarm', () => {
  const p01 = plantAutopsy.cases.find((c) => c.caseNumber === 'CASE P-01');
  assert.ok(p01, 'CASE P-01 must exist');
  const solved = solvePlant(p01.faultyInput);
  const audio = plantResultToAudioParams(solved, 'overview');
  assertSafeBounds(audio, 'plant.fouling');
  assert.equal(audio.alertLevel, 'alarm');
  assert.ok(audio.floodChugGain >= 0.08, `expected plant flood chug >= 0.08, got ${audio.floodChugGain}`);
});

console.log(`\nAll ${passed} procedural physics audio checks passed.`);
