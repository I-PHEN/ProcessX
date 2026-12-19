/**
 * Check 2 for the plant: every camera view, part, readout and chemical stream a script names
 * exists, every control it sets is inside its range, and the workbench is only opened by a step
 * that changes a control. Returns the problems found; empty means the script is sound.
 */
import { MAX_STAGE_LABELS } from '@/lib/arena/directorTypes';
import type { PlantDirectorScript } from '@/data/plant/director-scripts';
import { getPlantPresets } from './presets';
import { BASELINE_PLANT_INPUT, PlantInputSchema, type PlantInput } from './schema';
import { HIGHLIGHTABLE_UNITS, isPlantPartId } from './stageAnchors';
import { isPlantChemicalTrack } from './stageChemicals';
import { isPlantReadoutKey } from './stageReadouts';

/** Workbench tabs a script may open (autopsy and sources are not destinations for a story). */
export const PLANT_SCRIPT_TABS = ['operate', 'tanks', 'streams'] as const;

export function checkPlantStageScript(script: PlantDirectorScript, base: PlantInput = BASELINE_PLANT_INPUT): string[] {
  const problems: string[] = [];
  const views = new Set(getPlantPresets().map((p) => p.id));
  let input: PlantInput = structuredClone(base);
  for (const beat of script.beats) {
    const at = `${script.id}/${beat.id}`;
    if (beat.cameraPreset && !views.has(beat.cameraPreset)) {
      problems.push(`${at}: camera view "${beat.cameraPreset}" does not exist`);
    }
    if (beat.targetPartId) {
      const [unit, local] = beat.targetPartId.split(':');
      if (!local || !isPlantPartId(beat.targetPartId) || !(HIGHLIGHTABLE_UNITS as readonly string[]).includes(unit)) {
        problems.push(`${at}: cannot point at "${beat.targetPartId}"`);
      }
    }
    const labels = beat.labels ?? [];
    if (labels.length > MAX_STAGE_LABELS) problems.push(`${at}: ${labels.length} labels (max ${MAX_STAGE_LABELS})`);
    for (const l of labels) {
      if (!isPlantPartId(l.at)) problems.push(`${at}: label on unknown part "${l.at}"`);
      if (!isPlantReadoutKey(l.readout)) problems.push(`${at}: unknown readout "${l.readout}"`);
    }
    for (const s of beat.chemicals?.streams ?? []) {
      if (!isPlantChemicalTrack(s)) problems.push(`${at}: unknown chemical stream "${s}"`);
    }
    if (beat.workbenchTab && !beat.inputPatch) {
      problems.push(`${at}: opens the workbench without changing a control`);
    }
    if (beat.workbenchTab && !(PLANT_SCRIPT_TABS as readonly string[]).includes(beat.workbenchTab)) {
      problems.push(`${at}: opens unknown workbench tab "${beat.workbenchTab}"`);
    }
    if (beat.inputPatch) {
      input = { ...input, ...beat.inputPatch };
      const parsed = PlantInputSchema.safeParse(input);
      if (!parsed.success) {
        problems.push(`${at}: control out of range (${parsed.error.issues.map((i) => i.path.join('.')).join(', ')})`);
      }
    }
  }
  return problems;
}
