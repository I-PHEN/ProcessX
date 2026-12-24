/** Daily Predict: three predictions a day, answered by the real solvers. */
import type { PlantInput, PlantResult } from '@/lib/plant/schema';
import type { PumpInput, PumpResult } from '@/lib/pump/schema';

export type Topic = 'heat-transfer' | 'reactors' | 'separations' | 'fluid-flow';
export type Band = 'green' | 'yellow' | 'red';
export type Confidence = 'guess' | 'fairly' | 'very';

interface TemplateBase {
  id: string;
  topic: Topic;
  /** Four variants of the change; each must give a clear answer (checked by validate:predict). */
  values: readonly [number, number, number, number];
  /** The change, as one sentence: "The cooling water flow to the cooler doubles." */
  change: (v: number) => string;
  /** What to predict: "Where does the product leaving the cooler go?" */
  question: string;
  /** Axis label and unit of the predicted quantity. */
  measureLabel: string;
  unit: string;
  decimals: number;
  /** The graph's value range; both the start and every answer lie inside it. */
  range: readonly [number, number];
  /** Within `green` of the truth is close; within `yellow` is near; else off. Same unit as the measure. */
  bands: { green: number; yellow: number };
  equation: { text: string; highlight: string };
  /** Two or three sentences, built from the real numbers. */
  why: (before: number, after: number, v: number) => string;
  /** Where to see the unit in 3D. */
  unitHref: string;
}

export type PredictTemplate =
  | (TemplateBase & { model: 'plant'; apply: (input: PlantInput, v: number) => PlantInput; measure: (r: PlantResult) => number })
  | (TemplateBase & { model: 'pump'; apply: (input: PumpInput, v: number) => PumpInput; measure: (r: PumpResult) => number });

/** One of today's three. `value` is one of the template's four variants. */
export interface PredictQuestion {
  index: 0 | 1 | 2;
  templateId: string;
  value: number;
}

export interface SolvedQuestion extends PredictQuestion {
  template: PredictTemplate;
  before: number;
  after: number;
}

export interface PredictAnswer {
  index: 0 | 1 | 2;
  guess: number;
  confidence: Confidence;
}

/** What this device keeps for a day. */
export interface PredictRecord {
  day: string;
  answers: PredictAnswer[];
  bands: Band[];
  completedAt: number | null;
  uploaded: boolean;
}
