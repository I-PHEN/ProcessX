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
  const fix = need('beat_06_fix');
  if (fix && Math.abs(fix.r100.tempC - base.r100.tempC) > 1e-6) {
    problems.push(`the fix should return R-100 to ${base.r100.tempC.toFixed(2)} °C, not ${fix.r100.tempC.toFixed(2)} °C`);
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
