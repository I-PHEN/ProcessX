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
import type { YourTurnRow } from '@/lib/arena/labOverview';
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
        `Somewhere in this pipe there's a molecule of propylene oxide. Before long it could be propylene glycol, the stuff in cough syrup. This plant makes ${say('t101.pgKgH', result)} of it, from one reaction. Let's follow that molecule in, and meet every machine that stands in its way.`,
    },
    {
      id: 'stop_02_r100',
      title: 'The meeting',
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
        `First, the reactor. Our molecule has to bump into water, and that takes time. It wanders around in here for ${say('r100.residenceTimeS', result)} on average, while the stirrer keeps every corner alike. Most of them find their match: ${say('r100.conversion', result)} react.`,
    },
    {
      id: 'stop_03_heat',
      title: 'The heat',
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
        `But every one that reacts lets go of a little heat. Add them up: ${say('r100.heatReleasedKW', result)}. Left alone, that could heat the incoming liquid by ${say('r100.adiabaticRiseK', result)}. Two things hold the tank at ${say('r100.tempC', result)}: the cold feed soaks up ${say('r100.feedHeatKW', result)}, and the cooling jacket carries away ${say('r100.jacketHeatKW', result)}.`,
    },
    {
      id: 'stop_04_e100',
      title: 'Cool it down',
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
        `Next comes a vacuum. Go in at ${say('e100.hotInC', result)}, straight from the reactor, and more than twice as much would boil away. So the heat exchanger runs it past cooling water first, down to ${say('e100.hotOutC', result)}. Now only a little boils, and only where we want it to.`,
    },
    {
      id: 'stop_05_v102',
      title: 'Catch the runaways',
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
        `Remember the ones that never found a match? ${say('r100.poLeftPct', result)} of the propylene oxide. The flash drum drops the pressure, and ${say('v102.vapourPct', result)} of the liquid flashes into vapour. It's mostly methanol, because there's far more of it, but it takes ${say('v102.poToVapourPct', result)} of our runaways along. A cheap first cut.`,
    },
    {
      id: 'stop_06_t101',
      title: 'Pull it apart',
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
        `The rest goes to the column, and here the crowd splits. The light ones, methanol and the last propylene oxide, climb out of the top at ${say('t101.topPurity', result)} purity. The heavy ones sink. And there, at the bottom with the water, is our molecule: ${say('t101.pgKgH', result)} of propylene glycol.`,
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
        `Four machines, and every one leans on the one before. Two of them even share the same cooling water: the reactor's jacket, taking away ${say('r100.jacketHeatKW', result)}, and the heat exchanger. So, your turn. Cut that water in half. Who feels it? Call it before you look.`,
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
      title: 'The reactor runs hotter',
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
        `The water is at half, and the reactor feels it first. Less heat gets out, so it climbs from ${say('r100.tempC', baselineResult())} to ${say('r100.tempC', result)}, past its ${PLANT_LIMIT_TEXT.r100MaxTempC} limit. And here's the trap. Hotter means faster: ${say('r100.conversion', baselineResult())} reacted becomes ${say('r100.conversion', result)}, and the heat goes from ${say('r100.heatReleasedKW', baselineResult())} to ${say('r100.heatReleasedKW', result)}.`,
    },
    {
      id: 'beat_02_e100',
      title: 'The exchanger cannot keep up',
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
        `Now the heat exchanger gets hotter liquid, and half the water to fight it with. It used to send it on at ${say('e100.hotOutC', baselineResult())}. Now it's ${say('e100.hotOutC', result)}, over its ${PLANT_LIMIT_TEXT.e100MaxOutletTempC} target.`,
    },
    {
      id: 'beat_03_v102',
      title: 'The drum boils off more',
      audioKey: `${FOLLOW_UP}/beat_03_v102`,
      cameraPreset: 'v102',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [{ at: 'v102', readout: 'v102.vapourPct' }],
      chemicals: { streams: ['s3', 'v102_vapour', 'v102_liquid', 's6'] },
      buildNarration: ({ result }) =>
        `So it reaches the flash drum too hot, and it boils harder. Vapour goes from ${say('v102.vapourPct', baselineResult())} to ${say('v102.vapourPct', result)} of what comes in, and it takes a lot more of the methanol with it.`,
    },
    {
      id: 'beat_04_t101',
      title: 'The column goes off spec',
      audioKey: `${FOLLOW_UP}/beat_04_t101`,
      cameraPreset: 't101',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [{ at: 't101:condenser', readout: 't101.topPurity' }],
      chemicals: { streams: ['s7', 't101_top', 't101_bottom'] },
      buildNarration: ({ result }) =>
        `And the column was counting on that methanol. It still draws the same share off the top, so water fills the gap. The top falls from ${say('t101.topPurity', baselineResult())} to ${say('t101.topPurity', result)} purity. The limit is ${PLANT_LIMIT_TEXT.t101MinXd}.`,
    },
    {
      id: 'beat_05_back',
      title: 'Nobody fails alone',
      audioKey: `${FOLLOW_UP}/beat_05_back`,
      cameraPreset: 'overview',
      colorMode: 'temperature',
      labels: [
        { at: 'r100', readout: 'r100.tempC' },
        { at: 'e100', readout: 'e100.hotOutC' },
        { at: 't101', readout: 't101.topPurity' },
      ],
      buildNarration: () =>
        "One tap turned down, and three machines are off target. The reactor even makes more glycol, and it's still in trouble. That's a plant for you: nobody fails alone. Now give the water back, and watch them all recover.",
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
      prompt: 'The reactor runs hotter',
      readout: 'r100.tempC',
      happened: (b, a) => a.r100.tempC > b.r100.tempC + 1,
    },
    {
      id: 'v102_more_vapour',
      prompt: 'More vapour leaves the flash drum',
      readout: 'v102.vapourPct',
      happened: (b, a) => (a.v102?.vapourMolPct ?? 0) > (b.v102?.vapourMolPct ?? 0) + 0.5,
    },
    {
      id: 't101_off_spec',
      prompt: 'The top of the column goes off spec',
      readout: 't101.topPurity',
      happened: (b, a) => b.t101.xD >= PLANT_SPEC.t101MinXd && a.t101.xD < PLANT_SPEC.t101MinXd,
    },
  ],
  followUp: PLANT_COOLING_FOLLOW_UP,
  restoreLabel: 'Put the cooling water back',
  restore: (input) => ({ ...input, ...coolingWaterAt(1) }),
};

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
