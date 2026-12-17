/** Runs a Daily Predict question through its solver. Server and client both use this. */
import { BASELINE_PLANT_INPUT } from '@/lib/plant/schema';
import { solvePlant } from '@/lib/plant/solver';
import { BASELINE_PUMP_INPUT } from '@/lib/pump/schema';
import { solvePump } from '@/lib/pump/solver';
import { PREDICT_BANK } from './bank';
import { dailyQuestions } from './schedule';
import { scoreGuess } from './scoring';
import type { Band, Confidence, PredictAnswer, PredictQuestion, PredictTemplate, SolvedQuestion } from './types';

const BY_ID = new Map(PREDICT_BANK.map((t) => [t.id, t]));

export function templateById(id: string): PredictTemplate {
  const t = BY_ID.get(id);
  if (!t) throw new Error(`Unknown Daily Predict template: ${id}`);
  return t;
}

/** Every question starts from the plant (or pump) as designed, so the answer is the same for everyone. */
export function solveQuestion(q: PredictQuestion): SolvedQuestion {
  const template = templateById(q.templateId);
  if (template.model === 'plant') {
    const base = structuredClone(BASELINE_PLANT_INPUT);
    const before = template.measure(solvePlant(base));
    const after = template.measure(solvePlant(template.apply(structuredClone(BASELINE_PLANT_INPUT), q.value)));
    return { ...q, template, before, after };
  }
  const base = structuredClone(BASELINE_PUMP_INPUT);
  const before = template.measure(solvePump(base));
  const after = template.measure(solvePump(template.apply(structuredClone(BASELINE_PUMP_INPUT), q.value)));
  return { ...q, template, before, after };
}

const DAY_MS = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type GradedRow = {
  index: 0 | 1 | 2;
  templateId: string;
  value: number;
  guess: number;
  truth: number;
  band: Band;
  confidence: Confidence;
};

/**
 * The server's own grading: the questions and their answers are recomputed from the day, so a
 * device can only report its guesses. Today or yesterday (UTC) only, three answers, real numbers.
 */
export function gradeSubmission(
  day: string,
  answers: PredictAnswer[],
  nowMs: number,
): { ok: true; rows: GradedRow[] } | { ok: false; error: string } {
  if (day !== dayOf(nowMs) && day !== dayOf(nowMs - DAY_MS)) return { ok: false, error: 'That day is closed.' };
  if (answers.length !== 3) return { ok: false, error: 'Three answers are needed.' };
  const byIndex = new Map(answers.map((a) => [a.index, a]));
  if (byIndex.size !== 3 || ![0, 1, 2].every((i) => byIndex.has(i as 0 | 1 | 2))) return { ok: false, error: 'Answers 1 to 3 are needed.' };
  if (answers.some((a) => !Number.isFinite(a.guess))) return { ok: false, error: 'Guesses must be numbers.' };
  const rows = dailyQuestions(day).map((q) => {
    const s = solveQuestion(q);
    const a = byIndex.get(q.index)!;
    return {
      index: q.index,
      templateId: q.templateId,
      value: q.value,
      guess: a.guess,
      truth: s.after,
      band: scoreGuess(s.template.bands, a.guess, s.after),
      confidence: a.confidence,
    };
  });
  return { ok: true, rows };
}
