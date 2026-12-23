/** Turns a step's label specs into 3D chips. One builder for the plant and every lab. */
import type { StageLabel3D } from '@/lib/three/types';
import { MAX_STAGE_LABELS } from './directorTypes';
import { formatReadout, type ReadoutDef } from './stageReadouts';

/** Height between two labels pinned to the same part (m). */
const LABEL_STACK_M = 0.38;

export function buildStageLabels<TResult, K extends string>(
  labels: ReadonlyArray<{ at: string; readout: K }>,
  registry: Record<K, ReadoutDef<TResult>>,
  result: TResult,
  anchorOf: (partId: string) => readonly [number, number, number] | null,
): StageLabel3D[] {
  const out: StageLabel3D[] = [];
  const onPart = new Map<string, number>();
  for (const l of labels.slice(0, MAX_STAGE_LABELS)) {
    const anchor = anchorOf(l.at);
    if (!anchor || !Object.hasOwn(registry, l.readout)) continue;
    const n = onPart.get(l.at) ?? 0;
    onPart.set(l.at, n + 1);
    const f = formatReadout<TResult, K>(registry, l.readout, result);
    out.push({
      id: `${l.at}|${l.readout}`,
      position: [anchor[0], anchor[1] + n * LABEL_STACK_M, anchor[2]],
      title: f.label,
      value: f.text,
    });
  }
  return out;
}
