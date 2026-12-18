/**
 * "Start with Gibbs" on the connected plant: one story through every unit. The cooling-water header
 * that feeds both the R-100 jacket and E-100 drops to half; Gibbs follows the effect downstream,
 * then puts it back. Every number is read from the solver at that step, never typed.
 *
 * Running input follows the engine and the audio generator: start from the student's input, shallow
 * merge each beat's inputPatch. Beat 1 therefore resets every unit to the baseline, so the story is
 * the same for everyone whatever they changed before.
 */
import type { DirectorBeat, DirectorScript } from '@/lib/arena/directorTypes';
import type { PlantPartId } from '@/lib/plant/stageAnchors';
import type { PlantChemicalTrackId } from '@/lib/plant/stageChemicals';
import type { PlantReadoutKey } from '@/lib/plant/stageReadouts';
import { BASELINE_PLANT_INPUT as B, PLANT_SPEC, type PlantInput, type PlantResult } from '@/lib/plant/schema';
import { solvePlant } from '@/lib/plant/solver';

/** What a plant script may put on stage; check 2 (validate:stage) proves each name exists. */
export interface PlantStageVocabulary {
  readout: PlantReadoutKey;
  part: PlantPartId;
  stream: PlantChemicalTrackId;
}

export type PlantDirectorBeat = DirectorBeat<PlantInput, PlantResult, PlantStageVocabulary>;
export type PlantDirectorScript = DirectorScript<PlantInput, PlantResult, PlantStageVocabulary>;

/** The shared cooling-water header at a fraction of its normal flow. */
function header(fraction: number): Partial<PlantInput> {
  return {
    r100: { ...B.r100, coolantFlowKgS: B.r100.coolantFlowKgS * fraction },
    e100: { ...B.e100, mColdKgS: B.e100.mColdKgS * fraction },
  };
}

let baseResult: PlantResult | null = null;
/** The plant as designed, solved once. */
export function baselineResult(): PlantResult {
  baseResult ??= solvePlant(B);
  return baseResult;
}

const f1 = (v: number) => v.toFixed(1);
const pct = (v: number) => (v * 100).toFixed(1);

export const PLANT_WALKTHROUGH: PlantDirectorScript = {
  id: 'plant_cooling_story',
  title: 'When the cooling water fails',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_overview',
      title: 'One plant, one cooling header',
      audioKey: 'plant_cooling_story/beat_01_overview',
      cameraPreset: 'overview',
      colorMode: 'temperature',
      labels: [{ at: 't101', readout: 't101.pgKgH' }],
      chemicals: { streams: ['s1', 'r100', 's2', 's3', 'v102_liquid', 's7', 't101_bottom'] },
      inputPatch: { r100: { ...B.r100 }, e100: { ...B.e100 }, t101: { ...B.t101 }, v102: B.v102 ? { ...B.v102 } : undefined },
      buildNarration: ({ result }) =>
        `This plant turns propylene oxide and water into ${result.pgProdKgH.toFixed(0)} kilograms an hour of propylene glycol. One cooling water header feeds two units: the reactor jacket and the product cooler. Watch what happens when it weakens.`,
    },
    {
      id: 'beat_02_r100',
      title: 'R-100 runs hotter',
      audioKey: 'plant_cooling_story/beat_02_r100',
      cameraPreset: 'r100',
      colorMode: 'temperature',
      targetPartId: 'r100:cooling_jacket',
      labels: [
        { at: 'r100', readout: 'r100.tempC' },
        { at: 'r100:cooling_jacket', readout: 'r100.jacketHeatKW' },
      ],
      chemicals: { streams: ['r100'] },
      inputPatch: header(0.5),
      buildNarration: ({ result }) =>
        `I've cut the header to half. Less heat leaves R-100's jacket, so the reactor climbs from ${f1(baselineResult().r100.tempC)} to ${f1(result.r100.tempC)} degrees, past its ${PLANT_SPEC.r100MaxTempC} degree limit. A hotter reaction runs faster and makes even more heat.`,
    },
    {
      id: 'beat_03_e100',
      title: 'E-100 cannot keep up',
      audioKey: 'plant_cooling_story/beat_03_e100',
      cameraPreset: 'e100',
      colorMode: 'temperature',
      labels: [{ at: 'e100', readout: 'e100.hotOutC' }],
      chemicals: { streams: ['s2', 's3'] },
      buildNarration: ({ result }) =>
        `E-100 now gets a hotter feed and half the cooling water. Its outlet rises from ${f1(baselineResult().e100.tHotOutC)} to ${f1(result.e100.tHotOutC)} degrees, above the ${PLANT_SPEC.e100MaxOutletTempC} degree target.`,
    },
    {
      id: 'beat_04_v102',
      title: 'V-102 flashes more',
      audioKey: 'plant_cooling_story/beat_04_v102',
      cameraPreset: 'v102',
      colorMode: 'temperature',
      labels: [{ at: 'v102', readout: 'v102.vapourPct' }],
      chemicals: { streams: ['s3', 'v102_vapour', 'v102_liquid', 's6'] },
      buildNarration: ({ result }) =>
        `A hotter liquid reaching the vacuum drum flashes more. Vapour goes from ${f1(baselineResult().v102?.vapourMolPct ?? 0)} to ${f1(result.v102?.vapourMolPct ?? 0)} mole percent, carrying light material away from the column.`,
    },
    {
      id: 'beat_05_t101',
      title: 'T-101 goes off spec',
      audioKey: 'plant_cooling_story/beat_05_t101',
      cameraPreset: 't101',
      colorMode: 'temperature',
      labels: [{ at: 't101', readout: 't101.topPurity' }],
      chemicals: { streams: ['s7', 't101_top', 't101_bottom'] },
      buildNarration: ({ result }) =>
        `The column feels it last. Its top product purity falls from ${pct(baselineResult().t101.xD)} to ${pct(result.t101.xD)} percent, below the ${pct(PLANT_SPEC.t101MinXd)} percent specification. One weak header, three units off target.`,
    },
    {
      id: 'beat_06_fix',
      title: 'Put the cooling back',
      audioKey: 'plant_cooling_story/beat_06_fix',
      cameraPreset: 'overview',
      colorMode: 'temperature',
      inputPatch: header(1),
      buildNarration: ({ result }) =>
        `I've restored the header. R-100 settles back to ${f1(result.r100.tempC)} degrees and the column's top product returns to ${pct(result.t101.xD)} percent. In a connected plant, a change in one place travels downstream. Now it's your turn.`,
    },
  ],
};

/** Every plant script, for check 2 (validate:stage). PR 2 adds the new story here. */
export const PLANT_DIRECTOR_SCRIPTS: PlantDirectorScript[] = [PLANT_WALKTHROUGH];

export type YourTurnChoice = 'up' | 'same' | 'down';

export interface YourTurnQuestion {
  id: string;
  prompt: string;
  detail: (r: PlantResult) => string;
  apply: (input: PlantInput) => PlantInput;
  measure: (r: PlantResult) => number;
  format: (v: number) => string;
  /** Changes smaller than this count as "about the same". */
  sameBand: number;
  why: (before: number, after: number) => string;
}

export const PLANT_YOUR_TURN: YourTurnQuestion = {
  id: 'feed_up_flooding',
  prompt: 'The feed to R-100 goes up by a quarter. What happens to the column’s flooding?',
  detail: (r) => `T-101 is at ${(r.t101.maxFloodFrac * 100).toFixed(0)} % of flooding now.`,
  apply: (input) => ({ ...input, r100: { ...input.r100, feedFlowM3s: input.r100.feedFlowM3s * 1.25 } }),
  measure: (r) => r.t101.maxFloodFrac,
  format: (v) => `${(v * 100).toFixed(0)} %`,
  sameBand: 0.02,
  why: (before, after) =>
    `More feed means more liquid and vapour moving through the trays, so the column runs closer to flooding: ${(before * 100).toFixed(0)} % to ${(after * 100).toFixed(0)} %. Flooding limits how much a column can take.`,
};

export function answerYourTurn(q: YourTurnQuestion, before: PlantResult, after: PlantResult): YourTurnChoice {
  const delta = q.measure(after) - q.measure(before);
  if (delta > q.sameBand) return 'up';
  if (delta < -q.sameBand) return 'down';
  return 'same';
}
