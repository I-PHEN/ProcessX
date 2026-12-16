/**
 * Is the plant walkthrough still true? Replays the script exactly as the Director engine does and
 * checks each claim the narration makes against the solver. Returns the problems found; empty means
 * the story holds. Used by validate:walkthrough and the poison test.
 */
import {
  PLANT_WALKTHROUGH,
  PLANT_YOUR_TURN,
  answerYourTurn,
  baselineResult,
  type PlantDirectorScript,
  type YourTurnQuestion,
} from '@/data/plant/director-scripts';
import { BASELINE_PLANT_INPUT, PLANT_SPEC, type PlantInput, type PlantResult } from './schema';
import { solvePlant } from './solver';

export interface WalkthroughState {
  beatId: string;
  input: PlantInput;
  result: PlantResult;
  prev: PlantResult | null;
  narration: string;
}

export function walkthroughStates(
  script: PlantDirectorScript,
  base: PlantInput = BASELINE_PLANT_INPUT,
): WalkthroughState[] {
  let input: PlantInput = structuredClone(base);
  let prev: PlantResult | null = null;
  const out: WalkthroughState[] = [];
  for (const beat of script.beats) {
    if (beat.inputPatch) input = { ...input, ...beat.inputPatch };
    const result = solvePlant(input);
    out.push({ beatId: beat.id, input: structuredClone(input), result, prev, narration: beat.buildNarration({ result, prevResult: prev }) });
    prev = result;
  }
  return out;
}

/** A plant a student has meddled with: every unit away from its design point. */
export function perturbedPlantInput(): PlantInput {
  const p = structuredClone(BASELINE_PLANT_INPUT);
  p.r100.feedFlowM3s *= 0.6;
  p.e100.mColdKgS *= 0.7;
  p.t101.boilupKmolH *= 1.2;
  if (p.v102) p.v102.drumPressureBar += 0.1;
  return p;
}

export function checkPlantWalkthrough(
  script: PlantDirectorScript = PLANT_WALKTHROUGH,
  question: YourTurnQuestion = PLANT_YOUR_TURN,
): string[] {
  const problems: string[] = [];
  const base = baselineResult();
  const at = new Map(walkthroughStates(script).map((s) => [s.beatId, s.result]));
  const need = (id: string): PlantResult | null => {
    const r = at.get(id);
    if (!r) problems.push(`missing step ${id}`);
    return r ?? null;
  };

  const r100 = need('beat_02_r100');
  if (r100 && !(r100.r100.tempC > PLANT_SPEC.r100MaxTempC)) {
    problems.push(`R-100 should pass ${PLANT_SPEC.r100MaxTempC} °C but is ${r100.r100.tempC.toFixed(1)} °C`);
  }
  const e100 = need('beat_03_e100');
  if (e100 && !(e100.e100.tHotOutC > PLANT_SPEC.e100MaxOutletTempC)) {
    problems.push(`E-100 outlet should pass ${PLANT_SPEC.e100MaxOutletTempC} °C but is ${e100.e100.tHotOutC.toFixed(1)} °C`);
  }
  const v102 = need('beat_04_v102');
  const v0 = base.v102?.vapourMolPct;
  const v1 = v102?.v102?.vapourMolPct;
  if (v102 && (v0 === undefined || v1 === undefined)) {
    problems.push('V-102 should be in service in the story');
  } else if (v102 && v0 !== undefined && v1 !== undefined && !(v1 > v0 + 1)) {
    problems.push(`V-102 vapour should rise by over 1 mol % but went ${v0.toFixed(2)} → ${v1.toFixed(2)}`);
  }
  const t101 = need('beat_05_t101');
  if (t101 && !(t101.t101.xD < PLANT_SPEC.t101MinXd)) {
    problems.push(`T-101 top purity should fall below ${PLANT_SPEC.t101MinXd} but is ${t101.t101.xD.toFixed(3)}`);
  }
  // Beat 5 says "three units off target": R-100, E-100 and T-101 must all still be past their limits there.
  if (t101) {
    const off = [
      t101.r100.tempC > PLANT_SPEC.r100MaxTempC,
      t101.e100.tHotOutC > PLANT_SPEC.e100MaxOutletTempC,
      t101.t101.xD < PLANT_SPEC.t101MinXd,
    ].filter(Boolean).length;
    if (off !== 3) problems.push(`beat 5 says three units are off target but ${off} are`);
  }
  const fix = need('beat_06_fix');
  if (fix && Math.abs(fix.r100.tempC - base.r100.tempC) > 1e-6) {
    problems.push(`the fix should return R-100 to ${base.r100.tempC.toFixed(2)} °C, not ${fix.r100.tempC.toFixed(2)} °C`);
  }

  // Beat 1 must reset every unit, so the story is the same whatever the student changed first.
  const first = walkthroughStates(script, perturbedPlantInput())[0];
  if (first) {
    for (const unit of ['r100', 'e100', 't101', 'v102'] as const) {
      if (JSON.stringify(first.input[unit]) !== JSON.stringify(BASELINE_PLANT_INPUT[unit])) {
        problems.push(`beat 1 does not reset ${unit} to baseline`);
      }
    }
  }

  const before = solvePlant(BASELINE_PLANT_INPUT);
  const after = solvePlant(question.apply(structuredClone(BASELINE_PLANT_INPUT)));
  const delta = question.measure(after) - question.measure(before);
  if (Math.abs(delta) < 2 * question.sameBand) {
    problems.push(`your-turn change (${delta.toFixed(3)}) is too close to "about the same"`);
  }
  if (answerYourTurn(question, before, after) === 'same' && Math.abs(delta) >= question.sameBand) {
    problems.push('your-turn answer and its band disagree');
  }
  return problems;
}
