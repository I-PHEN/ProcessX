/** Turns a compact list of episodes into the catalogue the lab screen plays. Pure TypeScript. */
import type { DirectorBeat, DirectorScript } from './directorTypes';
import type { LabGuideCatalog, LabGuideChapter } from './labGuide';

export interface Episode<I, R, T extends string> {
  id: string;
  title: string;
  card: Pick<LabGuideChapter<I, T>, 'tagline' | 'narrative' | 'targetPartId' | 'cameraPreset' | 'keyTakeaways' | 'provenanceIds'>;
  beats: Array<DirectorBeat<I, R>>;
}

/** A step on one part, with the rest of the machine faint around it. Without a view the camera goes to the part. */
export function onPart<I, R>(id: string, title: string, part: string, view: string | undefined, buildNarration: DirectorBeat<I, R>['buildNarration'], inputPatch?: Partial<I>): DirectorBeat<I, R> {
  return {
    id, title, targetPartId: part, cameraPreset: view, viewMode: 'ghost', shellMode: 'cutaway', colorMode: 'realistic', workbenchTab: 'operate',
    overlays: { flowPath: true, heatPath: false, explode: 0 }, buildNarration, ...(inputPatch ? { inputPatch } : {}),
  };
}

export function episodeCatalog<I, R, T extends string>(tag: string, tab: T, episodes: ReadonlyArray<Episode<I, R, T>>): LabGuideCatalog<I, R, T> {
  return {
    tag,
    scripts: episodes.map(({ id, title, beats }, chapterIndex): DirectorScript<I, R> => ({ id, chapterIndex, title, source: 'guide', beats })),
    chapters: episodes.map(({ id, title, card, beats }, i) => ({
      id, number: i + 1, title, ...card, durationHint: `~${Math.round((beats.length * 19) / 10) * 10} sec · ${beats.length} steps`,
      shellMode: 'cutaway', colorMode: 'realistic', flowPath: true, explode: 0, workbenchTab: tab, suggestedInput: {},
    })),
  };
}
