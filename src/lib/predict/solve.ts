/** Runs a Daily Predict question through its solver. Server and client both use this. */
import { BASELINE_PLANT_INPUT } from '@/lib/plant/schema';
import { solvePlant } from '@/lib/plant/solver';
import { BASELINE_PUMP_INPUT } from '@/lib/pump/schema';
import { solvePump } from '@/lib/pump/solver';
import { PREDICT_BANK } from './bank';
import type { PredictQuestion, PredictTemplate, SolvedQuestion } from './types';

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
