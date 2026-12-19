/**
 * Is the plant walkthrough still true? Replays each script exactly as the Director engine does,
 * tests every claim its narration makes (storyClaims.ts) against the solver, and proves every
 * number it speaks is a live readout written like the labels. Returns the problems found; empty
 * means the story holds. Used by validate:walkthrough and the poison test.
 */
import {
  PLANT_COOLING_CHALLENGE,
  PLANT_LIMIT_TEXT,
  PLANT_WALKTHROUGH,
  baselineResult,
  type PlantDirectorScript,
  type YourTurnChallenge,
} from '@/data/plant/director-scripts';
import { BASELINE_PLANT_INPUT, type PlantInput, type PlantResult } from './schema';
import { solvePlant } from './solver';
import { PLANT_READOUTS, formatPlantReadout, type PlantReadoutKey } from './stageReadouts';
import { PLANT_STORY_CLAIMS, PLANT_YOUR_TURN_CLAIMS, type StoryClaim } from './storyClaims';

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

const sameInput = (a: PlantInput, b: PlantInput) => JSON.stringify(a) === JSON.stringify(b);

/** Runs every listed claim on the step it belongs to. Every step must list at least one. */
export function checkScriptClaims(
  script: PlantDirectorScript,
  claims: Readonly<Record<string, readonly StoryClaim[]>>,
  start: PlantInput = BASELINE_PLANT_INPUT,
): string[] {
  const problems: string[] = [];
  const base = baselineResult();
  const ids = new Set(script.beats.map((b) => b.id));
  for (const id of Object.keys(claims)) {
    if (!ids.has(id)) problems.push(`${script.id}: claims listed for a step that does not exist (${id})`);
  }
  for (const s of walkthroughStates(script, start)) {
    const list = claims[s.beatId] ?? [];
    if (list.length === 0) problems.push(`${script.id}/${s.beatId}: no claims listed`);
    for (const c of list) {
      const ctx = { result: s.result, base, input: s.input };
      if (!c.holds(ctx)) {
        const kind = c.scenarioRule ? 'scenario rule ' : '';
        problems.push(`${script.id}/${s.beatId}: ${kind}"${c.says}" is false (${c.shows(ctx)})`);
      }
    }
  }
  return problems;
}

/** Equipment tags carry digits that are names, not numbers. */
const TAG = /\b[A-Z]{1,3}-\d{3}\b/g;

/**
 * Every digit spoken must belong to a live readout of this step or of the plant as designed, or
 * to a spec limit, each written by the label formatter. Anything else is a typed number.
 */
export function narrationNumberProblems(script: PlantDirectorScript, start: PlantInput = BASELINE_PLANT_INPUT): string[] {
  const problems: string[] = [];
  const base = baselineResult();
  const keys = Object.keys(PLANT_READOUTS) as PlantReadoutKey[];
  for (const s of walkthroughStates(script, start)) {
    const allowed = [
      ...keys.map((k) => formatPlantReadout(k, s.result).text),
      ...keys.map((k) => formatPlantReadout(k, base).text),
      ...Object.values(PLANT_LIMIT_TEXT),
    ]
      .filter((t) => /\d/.test(t))
      .sort((a, b) => b.length - a.length);
    let rest = s.narration.replace(TAG, ' ');
    for (const t of allowed) rest = rest.split(t).join(' ');
    const stray = rest.match(/\d[\d,.]*/g);
    if (stray) problems.push(`${script.id}/${s.beatId}: typed number(s) ${stray.join(', ')}; speak live readouts only`);
  }
  return problems;
}

/** Check 1 for "Follow one molecule". */
export function checkPlantStory(script: PlantDirectorScript = PLANT_WALKTHROUGH): string[] {
  const problems = [...checkScriptClaims(script, PLANT_STORY_CLAIMS), ...narrationNumberProblems(script)];
  // Stop 1 resets every unit, so the story is the same whatever the student changed first.
  const first = walkthroughStates(script, perturbedPlantInput())[0];
  if (first) {
    for (const unit of ['r100', 'e100', 't101', 'v102'] as const) {
      if (JSON.stringify(first.input[unit]) !== JSON.stringify(BASELINE_PLANT_INPUT[unit])) {
        problems.push(`stop 1 does not reset ${unit} to baseline`);
      }
    }
  }
  // The your-turn starts where the story leaves the plant: as designed.
  const last = walkthroughStates(script).at(-1);
  if (last && !sameInput(last.input, BASELINE_PLANT_INPUT)) problems.push('the story does not end on the plant as designed');
  return problems;
}

/** Check 1 for the your-turn: its follow-up's claims, its live numbers, its answers and its restore. */
export function checkPlantYourTurn(challenge: YourTurnChallenge = PLANT_COOLING_CHALLENGE): string[] {
  const script = challenge.followUp;
  const problems = [...checkScriptClaims(script, PLANT_YOUR_TURN_CLAIMS), ...narrationNumberProblems(script)];
  const states = walkthroughStates(script);
  const end = states.at(-1);
  if (end) {
    // The narration and the reveal must agree: every prediction comes true at the cut.
    const before = baselineResult();
    for (const c of challenge.claims) {
      if (!c.happened(before, end.result)) problems.push(`your turn: "${c.prompt}" should happen but does not`);
    }
    if (!sameInput(challenge.restore(end.input), BASELINE_PLANT_INPUT)) {
      problems.push('putting the cooling water back does not restore the plant as designed');
    }
  }
  // Only the step that changes a control may show the workbench (spec 2.2).
  script.beats.forEach((b, i) => {
    if (i === 0 && !(b.workbenchTab && b.inputPatch)) problems.push(`${script.id}/${b.id}: the cut should change and show its control`);
    if (i > 0 && (b.workbenchTab || b.inputPatch)) problems.push(`${script.id}/${b.id}: only the first step changes a control`);
  });
  return problems;
}
