/**
 * What one director step puts on stage, and only that. Every step replaces the whole stage, so
 * labels, the highlight and particles never pile up from step to step.
 */
import {
  MAX_STAGE_LABELS,
  type ChemicalFlowSpec,
  type DirectorBeat,
  type LabelSpec,
  type StageVocabulary,
} from './directorTypes';

export interface BeatStage<V extends StageVocabulary = StageVocabulary> {
  labels: Array<LabelSpec<V>>;
  chemicals: ChemicalFlowSpec<V> | null;
  highlightedPartId: V['part'] | null;
}

export function emptyStage<V extends StageVocabulary = StageVocabulary>(): BeatStage<V> {
  return { labels: [], chemicals: null, highlightedPartId: null };
}

export function resolveBeatStage<TInput, TResult, V extends StageVocabulary>(
  beat: DirectorBeat<TInput, TResult, V> | null,
): BeatStage<V> {
  if (!beat) return emptyStage<V>();
  return {
    labels: (beat.labels ?? []).slice(0, MAX_STAGE_LABELS),
    chemicals: beat.chemicals && beat.chemicals.streams.length > 0 ? beat.chemicals : null,
    highlightedPartId: (beat.targetPartId ?? null) as V['part'] | null,
  };
}
