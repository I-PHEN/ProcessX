/**
 * "Start with Gibbs" on the connected plant: Follow one molecule. Seven stops follow propylene
 * oxide from the feed to the glycol product; each says what happens at that unit and why the unit
 * has to exist. Every number is read from the solver at that step through the label formatter
 * (`say`, `PLANT_LIMIT_TEXT`), never typed, so a caption and the label beside it always agree.
 * Every claim is listed beside a solver assertion in src/lib/plant/storyClaims.ts.
 *
 * Running input follows the engine and the audio generator: start from the student's input, shallow
 * merge each beat's inputPatch. Stop 1 therefore resets every unit to the baseline, so the story is
 * the same for everyone whatever they changed before.
 */
import type { DirectorBeat, DirectorScript } from '@/lib/arena/directorTypes';
import { formatReadoutValue } from '@/lib/arena/stageReadouts';
import type { PlantPartId } from '@/lib/plant/stageAnchors';
import type { PlantChemicalTrackId } from '@/lib/plant/stageChemicals';
import { formatPlantReadout, type PlantReadoutKey } from '@/lib/plant/stageReadouts';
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

/**
 * The whole plant as designed, with the shared cooling-water supply (R-100's jacket and E-100) at
 * a fraction of its normal flow. At 1 it is the baseline exactly.
 */
export function coolingWaterAt(fraction: number): Partial<PlantInput> {
  return {
    r100: { ...B.r100, coolantFlowKgS: B.r100.coolantFlowKgS * fraction },
    e100: { ...B.e100, mColdKgS: B.e100.mColdKgS * fraction },
    t101: { ...B.t101 },
    v102: B.v102 ? { ...B.v102 } : undefined,
  };
}

let baseResult: PlantResult | null = null;
/** The plant as designed, solved once. */
export function baselineResult(): PlantResult {
  baseResult ??= solvePlant(B);
  return baseResult;
}

/** A live number, written exactly as its label writes it. The only way a number enters narration. */
export function say(key: PlantReadoutKey, r: PlantResult): string {
  return formatPlantReadout(key, r).text;
}

/** The spec limits the story names, written by the same formatter as the labels. */
export const PLANT_LIMIT_TEXT = {
  r100MaxTempC: formatReadoutValue(PLANT_SPEC.r100MaxTempC, 'degC'),
  e100MaxOutletTempC: formatReadoutValue(PLANT_SPEC.e100MaxOutletTempC, 'degC'),
  t101MinXd: formatReadoutValue(PLANT_SPEC.t101MinXd, 'fraction_pct'),
} as const;

const STORY = 'plant_molecule_story';

export const PLANT_WALKTHROUGH: PlantDirectorScript = {
  id: STORY,
  title: 'Follow one molecule',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job',
      title: 'The job',
      audioKey: `${STORY}/stop_01_job`,
      cameraPreset: 'overview',
      colorMode: 'temperature',
      labels: [{ at: 't101', readout: 't101.pgKgH' }],
      chemicals: { streams: ['s1', 'r100', 's2', 's3', 'v102_liquid', 's7', 't101_bottom'] },
      inputPatch: coolingWaterAt(1),
      buildNarration: ({ result }) =>
        `This plant makes propylene glycol: ${say('t101.pgKgH', result)} of it, from one reaction. Propylene oxide plus water gives glycol. Let's follow one propylene oxide molecule from the feed to the product, and see why each unit has to be there.`,
    },
    {
      id: 'stop_02_r100',
      title: 'R-100: the reaction',
      audioKey: `${STORY}/stop_02_r100`,
      cameraPreset: 'r100',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      targetPartId: 'r100:impellers',
      labels: [
        { at: 'r100', readout: 'r100.conversion' },
        { at: 'r100:impellers', readout: 'r100.residenceTimeS' },
      ],
      chemicals: { streams: ['s1', 'r100', 's2'] },
      buildNarration: ({ result }) =>
        `R-100 is where the reaction happens, and it needs time and mixing. On average the liquid spends ${say('r100.residenceTimeS', result)} in the tank, long enough to convert ${say('r100.conversion', result)} of the propylene oxide. The stirrer keeps every corner alike, so the whole tank reacts at one temperature.`,
    },
    {
      id: 'stop_03_heat',
      title: 'R-100: the heat',
      audioKey: `${STORY}/stop_03_heat`,
      cameraPreset: 'r100',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      targetPartId: 'r100:cooling_jacket',
      labels: [
        { at: 'r100', readout: 'r100.heatReleasedKW' },
        { at: 'r100:feed_diptube', readout: 'r100.feedHeatKW' },
        { at: 'r100:cooling_jacket', readout: 'r100.jacketHeatKW' },
      ],
      chemicals: { streams: ['s1', 'r100'] },
      buildNarration: ({ result }) =>
        `The reaction gives off ${say('r100.heatReleasedKW', result)} of heat. With no cooling at all, it could heat the incoming feed by up to ${say('r100.adiabaticRiseK', result)}. Instead, ${say('r100.feedHeatKW', result)} warms the cold incoming feed and the jacket removes ${say('r100.jacketHeatKW', result)}, holding R-100 at ${say('r100.tempC', result)}. Cold feed is part of the cooling.`,
    },
    {
      id: 'stop_04_e100',
      title: 'E-100: cool it',
      audioKey: `${STORY}/stop_04_e100`,
      cameraPreset: 'e100',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      targetPartId: 'e100:bundle',
      labels: [
        { at: 'e100', readout: 'e100.hotInC' },
        { at: 'e100', readout: 'e100.hotOutC' },
      ],
      chemicals: { streams: ['s2', 's3'] },
      buildNarration: ({ result }) =>
        `The liquid leaves R-100 at ${say('e100.hotInC', result)}, too hot for the next step, a vacuum drum. E-100 uses cooling water to bring it down to ${say('e100.hotOutC', result)}, so only a small, controlled part boils off when the pressure drops in V-102.`,
    },
    {
      id: 'stop_05_v102',
      title: 'V-102: catch leftover PO',
      audioKey: `${STORY}/stop_05_v102`,
      cameraPreset: 'v102',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [
        { at: 'v102:inlet_device', readout: 'r100.poLeftPct' },
        { at: 'v102', readout: 'v102.vapourPct' },
        { at: 'v102:mesh_pad', readout: 'v102.poToVapourPct' },
      ],
      chemicals: { streams: ['s3', 'v102_vapour', 'v102_liquid', 's6'] },
      buildNarration: ({ result }) =>
        `${say('r100.poLeftPct', result)} of the propylene oxide did not react. In V-102 the pressure drops to a vacuum and light material flashes off: ${say('v102.vapourPct', result)} of the liquid. It is mostly methanol, simply because there's more of it, and it carries ${say('v102.poToVapourPct', result)} of the leftover propylene oxide. A cheap first cut before the column.`,
    },
    {
      id: 'stop_06_t101',
      title: 'T-101: separate the product',
      audioKey: `${STORY}/stop_06_t101`,
      cameraPreset: 't101',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [
        { at: 't101:condenser', readout: 't101.topPurity' },
        { at: 't101:reboiler', readout: 't101.pgKgH' },
      ],
      chemicals: { streams: ['s7', 't101_top', 't101_bottom'] },
      buildNarration: ({ result }) =>
        `T-101 finishes the job. Light material, the methanol and the last propylene oxide, rises and leaves the top at ${say('t101.topPurity', result)} purity. Glycol and water fall to the bottom, and that bottom stream is the product: ${say('t101.pgKgH', result)} of propylene glycol.`,
    },
    {
      id: 'stop_07_your_turn',
      title: 'Your turn',
      audioKey: `${STORY}/stop_07_your_turn`,
      cameraPreset: 'overview',
      colorMode: 'temperature',
      labels: [
        { at: 'r100:cooling_jacket', readout: 'r100.jacketHeatKW' },
        { at: 'e100', readout: 'e100.hotOutC' },
      ],
      buildNarration: ({ result }) =>
        `Every unit is linked, and two of them share one cooling water supply: the R-100 jacket, removing ${say('r100.jacketHeatKW', result)}, and E-100. Your turn. If that water is cut to half, what happens downstream? Make your predictions before you look.`,
    },
  ],
};

const FOLLOW_UP = 'plant_cooling_your_turn';

/**
 * Your turn, after the student cuts the cooling water: Gibbs walks the knock-on effects back
 * through the same units with live numbers. The first step makes the cut on the whole plant as
 * designed (whatever the student touched while predicting) and shows the Operate tab, where both
 * cooling-water sliders sit. The student puts the water back from the sheet.
 */
export const PLANT_COOLING_FOLLOW_UP: PlantDirectorScript = {
  id: FOLLOW_UP,
  title: 'Your turn: half the cooling water',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_r100',
      title: 'R-100 runs hotter',
      audioKey: `${FOLLOW_UP}/beat_01_r100`,
      cameraPreset: 'r100',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      targetPartId: 'r100:cooling_jacket',
      labels: [
        { at: 'r100', readout: 'r100.tempC' },
        { at: 'r100:cooling_jacket', readout: 'r100.jacketHeatKW' },
        { at: 'r100:impellers', readout: 'r100.heatReleasedKW' },
      ],
      chemicals: { streams: ['r100'] },
      inputPatch: coolingWaterAt(0.5),
      workbenchTab: 'operate',
      buildNarration: ({ result }) =>
        `You cut the cooling water to half. R-100 feels it first: less heat leaves through the jacket, so the reactor climbs from ${say('r100.tempC', baselineResult())} to ${say('r100.tempC', result)}, past its ${PLANT_LIMIT_TEXT.r100MaxTempC} limit. Hotter means faster, so it now releases ${say('r100.heatReleasedKW', result)}.`,
    },
    {
      id: 'beat_02_e100',
      title: 'E-100 cannot keep up',
      audioKey: `${FOLLOW_UP}/beat_02_e100`,
      cameraPreset: 'e100',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [
        { at: 'e100', readout: 'e100.hotInC' },
        { at: 'e100', readout: 'e100.hotOutC' },
      ],
      chemicals: { streams: ['s2', 's3'] },
      buildNarration: ({ result }) =>
        `E-100 now gets hotter liquid and half the water. Its outlet rises from ${say('e100.hotOutC', baselineResult())} to ${say('e100.hotOutC', result)}, above its ${PLANT_LIMIT_TEXT.e100MaxOutletTempC} target.`,
    },
    {
      id: 'beat_03_v102',
      title: 'V-102 boils off more',
      audioKey: `${FOLLOW_UP}/beat_03_v102`,
      cameraPreset: 'v102',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [
        { at: 'v102', readout: 'v102.vapourPct' },
        { at: 'v102:mesh_pad', readout: 'v102.poToVapourPct' },
      ],
      chemicals: { streams: ['s3', 'v102_vapour', 'v102_liquid', 's6'] },
      buildNarration: ({ result }) =>
        `That hotter liquid boils harder in V-102. Vapour goes from ${say('v102.vapourPct', baselineResult())} to ${say('v102.vapourPct', result)} of the feed, and it now carries ${say('v102.poToVapourPct', result)} of the leftover propylene oxide, with more methanol too.`,
    },
    {
      id: 'beat_04_t101',
      title: 'T-101 goes off spec',
      audioKey: `${FOLLOW_UP}/beat_04_t101`,
      cameraPreset: 't101',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [{ at: 't101:condenser', readout: 't101.topPurity' }],
      chemicals: { streams: ['s7', 't101_top', 't101_bottom'] },
      buildNarration: ({ result }) =>
        `So less light material reaches T-101, but the column still draws the same share off the top. Water fills the gap: top purity falls from ${say('t101.topPurity', baselineResult())} to ${say('t101.topPurity', result)}, below the ${PLANT_LIMIT_TEXT.t101MinXd} specification.`,
    },
    {
      id: 'beat_05_back',
      title: 'Put it back',
      audioKey: `${FOLLOW_UP}/beat_05_back`,
      cameraPreset: 'overview',
      colorMode: 'temperature',
      labels: [
        { at: 'r100', readout: 'r100.tempC' },
        { at: 'e100', readout: 'e100.hotOutC' },
        { at: 't101', readout: 't101.topPurity' },
      ],
      buildNarration: () =>
        'One supply, three units off target: the reactor, the cooler and the column. Now put the cooling water back and watch the plant recover.',
    },
  ],
};

/** Every plant script, for check 2 (validate:stage), check 1 and the audio generator. */
export const PLANT_DIRECTOR_SCRIPTS: PlantDirectorScript[] = [PLANT_WALKTHROUGH, PLANT_COOLING_FOLLOW_UP];

/** One yes-or-no prediction; the solver decides what really happened. */
export interface YourTurnClaim {
  id: string;
  prompt: string;
  /** The live number that shows the answer, before → after. */
  readout: PlantReadoutKey;
  happened: (before: PlantResult, after: PlantResult) => boolean;
}

export interface YourTurnChallenge {
  id: string;
  prompt: string;
  detail: string;
  cutLabel: string;
  claims: YourTurnClaim[];
  /** Plays after the cut; its first step makes the change. */
  followUp: PlantDirectorScript;
  restoreLabel: string;
  restore: (input: PlantInput) => PlantInput;
}

export const PLANT_COOLING_CHALLENGE: YourTurnChallenge = {
  id: 'cooling_water_half',
  prompt: 'The cooling water is cut to half. What happens downstream?',
  detail: 'Call all three, then cut the water and watch.',
  cutLabel: 'Lock in and cut the water',
  claims: [
    {
      id: 'r100_hotter',
      prompt: 'R-100 runs hotter',
      readout: 'r100.tempC',
      happened: (b, a) => a.r100.tempC > b.r100.tempC + 1,
    },
    {
      id: 'v102_more_vapour',
      prompt: 'More vapour leaves V-102',
      readout: 'v102.vapourPct',
      happened: (b, a) => (a.v102?.vapourMolPct ?? 0) > (b.v102?.vapourMolPct ?? 0) + 0.5,
    },
    {
      id: 't101_off_spec',
      prompt: 'T-101’s top product goes off spec',
      readout: 't101.topPurity',
      happened: (b, a) => b.t101.xD >= PLANT_SPEC.t101MinXd && a.t101.xD < PLANT_SPEC.t101MinXd,
    },
  ],
  followUp: PLANT_COOLING_FOLLOW_UP,
  restoreLabel: 'Put the cooling water back',
  restore: (input) => ({ ...input, ...coolingWaterAt(1) }),
};

export interface YourTurnRow {
  id: string;
  prompt: string;
  guess: boolean | null;
  truth: boolean;
  right: boolean;
  /** Live readouts, written as the labels write them. */
  before: string;
  after: string;
}

export function scoreYourTurn(
  ch: YourTurnChallenge,
  guesses: Readonly<Record<string, boolean>>,
  before: PlantResult,
  after: PlantResult,
): YourTurnRow[] {
  return ch.claims.map((c) => {
    const truth = c.happened(before, after);
    const guess = typeof guesses[c.id] === 'boolean' ? guesses[c.id] : null;
    return {
      id: c.id,
      prompt: c.prompt,
      guess,
      truth,
      right: guess === truth,
      before: say(c.readout, before),
      after: say(c.readout, after),
    };
  });
}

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
