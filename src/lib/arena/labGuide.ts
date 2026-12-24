/**
 * Guide chapters and quiz items shared by the labs that keep them in code (P-100, V-102).
 *
 * The older labs (T-101, E-100, R-100) keep the same shapes in JSON under src/data; these generic
 * types let a lab write its catalogue in TypeScript, so a chapter's set-up is type-checked against
 * the lab's own inputs, tabs and colour modes, and its narration can read the live result.
 */

import type { DirectorScript } from '@/lib/arena/directorTypes';
import type { ColorMode3D, ShellMode } from '@/lib/three/types';

export interface LabGuideChapter<TInput, TTab extends string = string> {
  /** Also the id of the chapter's director script. */
  id: string;
  number: number;
  title: string;
  tagline: string;
  durationHint: string;
  narrative: string;
  targetPartId: string;
  cameraPreset: string;
  shellMode: ShellMode;
  colorMode: ColorMode3D;
  flowPath: boolean;
  explode: number;
  workbenchTab: TTab;
  /** Applied over the lab's baseline when the chapter is opened. */
  suggestedInput: Partial<TInput>;
  keyTakeaways: string[];
  provenanceIds: string[];
}

export type QuizOptionId = 'a' | 'b' | 'c' | 'd';

export interface LabQuizItem<TInput> {
  id: string;
  topic: string;
  question: string;
  /** What the plant is set to while the question is asked (over the baseline). */
  setupLabel: string;
  setupInput: Partial<TInput>;
  options: Array<{ id: QuizOptionId; label: string }>;
  correctOptionId: QuizOptionId;
  explanation: string;
  provenanceIds: string[];
  focusPartId: string;
}

export interface LabGuideCatalog<TInput, TResult, TTab extends string = string> {
  /** Tag shown on the cards, e.g. "P-100". */
  tag: string;
  chapters: Array<LabGuideChapter<TInput, TTab>>;
  scripts: Array<DirectorScript<TInput, TResult>>;
  /** Multiple choice, no longer shown: Prove (`src/lib/prove`) took its place. */
  quiz: Array<LabQuizItem<TInput>>;
}

export function scriptForChapter<TInput, TResult>(
  catalog: LabGuideCatalog<TInput, TResult>,
  chapterId: string,
): DirectorScript<TInput, TResult> | null {
  return catalog.scripts.find((s) => s.id === chapterId) ?? null;
}
