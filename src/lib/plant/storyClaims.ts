/**
 * Check 1 for the plant: every factual claim the walkthrough's narration makes, beside the solver
 * assertion that keeps it true. Keyed by step id. validate:walkthrough runs them on the replayed
 * script; PR 3's Gibbs brief reads the same sentences, so the story and Gibbs cannot disagree.
 * A model change that falsifies a claim fails the check: change the words, not the assertion.
 */
import { BASELINE_FLASH_INPUT } from '@/lib/flash/schema';
import { solveFlashForFeed } from '@/lib/flash/solver';
import { BASELINE_PLANT_INPUT as B, BASELINE_V102_INPUT, PLANT_MW, PLANT_SPEC, type PlantInput, type PlantResult } from './schema';
import { PLANT_V102_DIAMETER_M } from './solver';

export interface ClaimContext {
  /** The plant at this step, as the engine solves it. */
  result: PlantResult;
  /** The plant as designed. */
  base: PlantResult;
  /** The running input at this step. */
  input: PlantInput;
}

export interface StoryClaim {
  /** What the narration says, in plain words. */
  says: string;
  holds: (c: ClaimContext) => boolean;
  /** The numbers behind the verdict, for the failure message. */
  shows: (c: ClaimContext) => string;
  /**
   * True when the claim is a rule of the scenario (how the exercise is set up), not something the
   * solver calculates. It is still checked, but it is not physics and must not be read as physics.
   */
  scenarioRule?: true;
}

type Drum = NonNullable<PlantResult['v102']>;
const drum = (r: PlantResult): Drum | null => r.v102 ?? null;
const unreacted = (r: PlantResult) => 1 - r.r100.conversion;
const lightTop = (r: PlantResult) => r.streams.s4.moleFrac.po + r.streams.s4.moleFrac.meoh;
const pgToBottoms = (r: PlantResult) =>
  r.streams.s5.speciesKmolH.pg / Math.max(1e-12, r.streams.s5.speciesKmolH.pg + r.streams.s4.speciesKmolH.pg);
/** V-102 fed straight from R-100, as if E-100 were not there: the same call the plant solver makes. */
function drumWithoutE100(result: PlantResult, input: PlantInput) {
  const v = input.v102 ?? BASELINE_V102_INPUT;
  return solveFlashForFeed(
    {
      ...BASELINE_FLASH_INPUT,
      drumPressureBar: v.drumPressureBar,
      vacuumOn: v.vacuumOn,
      levelSetPct: v.levelSetPct,
      demister: v.demister,
      inletDevice: v.inletDevice,
      foamingPct: v.foamingPct,
      drumDiameterM: PLANT_V102_DIAMETER_M,
      feedTempC: result.r100.tempC,
    },
    result.streams.s2.speciesKmolH,
  );
}
/** How much richer in the vapour than in the liquid a species is (the K-value). */
const kValue = (d: Drum, sp: 'po' | 'meoh') => d.core.y[sp] / Math.max(1e-12, d.core.x[sp]);
/** Methanol and propylene oxide reaching T-101. */
const lightIn = (r: PlantResult) => r.streams.s7.speciesKmolH.meoh + r.streams.s7.speciesKmolH.po;
const n = (v: number | undefined, d = 2) => (v === undefined ? 'n/a' : v.toFixed(d));

const UNREACTED_ONE_IN_SIX_TO_TEN: StoryClaim = {
  says: 'Between one in six and one in ten propylene oxide molecules leave R-100 unreacted',
  holds: ({ result }) => unreacted(result) >= 1 / 10 && unreacted(result) <= 1 / 6,
  shows: ({ result }) => `unreacted fraction ${n(unreacted(result), 3)}`,
};

export const PLANT_STORY_CLAIMS: Readonly<Record<string, readonly StoryClaim[]>> = {
  stop_01_job: [
    {
      says: 'The feed carries no glycol; all of it is made here',
      holds: ({ result }) => result.streams.s1.moleFrac.pg === 0 && result.pgProdKgH > 0,
      shows: ({ result }) => `S-1 glycol ${n(result.streams.s1.moleFrac.pg, 4)}, product ${n(result.pgProdKgH, 0)} kg/h`,
    },
  ],
  stop_02_r100: [
    UNREACTED_ONE_IN_SIX_TO_TEN,
    {
      says: 'The stirred tank is the same in every corner (hot spot under 1 K)',
      holds: ({ result }) => result.r100.mixing.hotspotDeltaC < 1 && result.r100.mixing.effectiveMixFrac >= 0.95,
      shows: ({ result }) => `hot spot ${n(result.r100.mixing.hotspotDeltaC, 3)} K, mixing ${n(result.r100.mixing.effectiveMixFrac)}`,
    },
  ],
  stop_03_heat: [
    {
      says: 'With no cooling it could heat the incoming feed by more than 80 K',
      holds: ({ result }) => result.r100.adiabaticTempRiseK > 80,
      shows: ({ result }) => `adiabatic rise ${n(result.r100.adiabaticTempRiseK, 1)} K`,
    },
    {
      says: 'That rise is measured from the cold feed: feed plus rise is above the reactor, but not by another full rise',
      holds: ({ result: { r100: q } }) => {
        const ceiling = q.inputs.feedTempC + q.adiabaticTempRiseK;
        return ceiling > q.tempC && ceiling < q.tempC + q.adiabaticTempRiseK;
      },
      shows: ({ result: { r100: q } }) =>
        `feed ${n(q.inputs.feedTempC, 1)} °C + rise ${n(q.adiabaticTempRiseK, 1)} K = ${n(q.inputs.feedTempC + q.adiabaticTempRiseK, 1)} °C, reactor ${n(q.tempC, 1)} °C`,
    },
    {
      says: 'Warming the cold feed takes the larger share of the heat; the jacket takes the rest',
      holds: ({ result }) => result.r100.qSensibleFeedKW > result.r100.qJacketKW,
      shows: ({ result }) => `feed ${n(result.r100.qSensibleFeedKW, 0)} kW, jacket ${n(result.r100.qJacketKW, 0)} kW`,
    },
    {
      says: 'Feed and jacket together carry all the heat away (within 2 %)',
      holds: ({ result: { r100: q } }) =>
        Math.abs(q.qGenKW + q.qShaftKW - q.qSensibleFeedKW - q.qJacketKW) <= 0.02 * q.qGenKW,
      shows: ({ result: { r100: q } }) =>
        `released ${n(q.qGenKW, 0)} + shaft ${n(q.qShaftKW, 1)} vs feed ${n(q.qSensibleFeedKW, 0)} + jacket ${n(q.qJacketKW, 0)} kW`,
    },
    {
      says: 'The feed comes in at least 30 K colder than the reactor',
      holds: ({ result }) => result.r100.inputs.feedTempC < result.r100.tempC - 30,
      shows: ({ result }) => `feed ${n(result.r100.inputs.feedTempC, 1)} °C, reactor ${n(result.r100.tempC, 1)} °C`,
    },
  ],
  stop_04_e100: [
    {
      says: "E-100 takes R-100's outlet",
      holds: ({ result }) => Math.abs(result.e100.tHotInC - result.r100.tempC) < 0.01,
      shows: ({ result }) => `E-100 in ${n(result.e100.tHotInC)} °C, R-100 ${n(result.r100.tempC)} °C`,
    },
    {
      says: `E-100 brings it under its ${PLANT_SPEC.e100MaxOutletTempC} °C limit`,
      holds: ({ result }) => result.e100.tHotOutC <= PLANT_SPEC.e100MaxOutletTempC,
      shows: ({ result }) => `outlet ${n(result.e100.tHotOutC, 1)} °C`,
    },
    {
      says: 'It stays liquid in the pipe: below its bubble point at line pressure',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.feedBubblePressureBar < result.streams.s3.pressureBar;
      },
      shows: ({ result }) =>
        `bubble pressure ${n(drum(result)?.feedBubblePressureBar, 3)} bar, S-3 at ${n(result.streams.s3.pressureBar, 3)} bar`,
    },
    {
      says: "At V-102's vacuum it is above its bubble point, so part of it boils",
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && result.e100.tHotOutC > d.feedBubbleAtDrumC;
      },
      shows: ({ result }) => `outlet ${n(result.e100.tHotOutC, 1)} °C, bubble point at the drum ${n(drum(result)?.feedBubbleAtDrumC, 1)} °C`,
    },
    {
      says: 'Too hot for V-102 straight from R-100: without E-100 the drum would boil off more than twice as much',
      holds: ({ result, input }) => {
        const d = drum(result);
        return !!d && drumWithoutE100(result, input).vapourMolPct > 2 * d.vapourMolPct;
      },
      shows: ({ result, input }) =>
        `vapour ${n(drum(result)?.vapourMolPct)} mol % with E-100, ${n(drumWithoutE100(result, input).vapourMolPct)} mol % without`,
    },
    {
      says: 'Only a small part boils off (under 5 mol %)',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.vapourMolPct < 5;
      },
      shows: ({ result }) => `vapour ${n(drum(result)?.vapourMolPct)} mol %`,
    },
  ],
  stop_05_v102: [
    UNREACTED_ONE_IN_SIX_TO_TEN,
    {
      says: 'V-102 runs under vacuum (below 0.5 bar)',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.actualPressureBar < 0.5;
      },
      shows: ({ result }) => `${n(drum(result)?.actualPressureBar, 3)} bar`,
    },
    {
      says: 'The vapour is mostly methanol',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.core.y.meoh > 0.5;
      },
      shows: ({ result }) => `methanol ${n(drum(result)?.core.y.meoh, 3)} of the vapour`,
    },
    {
      says: 'The methanol came in with the feed',
      holds: ({ result }) => result.streams.s1.moleFrac.meoh > 0.1,
      shows: ({ result }) => `S-1 methanol ${n(result.streams.s1.moleFrac.meoh, 3)}`,
    },
    {
      says: 'Methanol is not the lightest: propylene oxide is enriched in the vapour more than methanol is',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && kValue(d, 'po') > kValue(d, 'meoh');
      },
      shows: ({ result }) => {
        const d = drum(result);
        return d ? `K propylene oxide ${n(kValue(d, 'po'))}, K methanol ${n(kValue(d, 'meoh'))}` : 'no drum';
      },
    },
    {
      says: 'The vapour is mostly methanol because there is more of it: over 5 times the propylene oxide in the drum feed',
      holds: ({ result }) => result.streams.s3.moleFrac.meoh > 5 * result.streams.s3.moleFrac.po,
      shows: ({ result }) =>
        `S-3 methanol ${n(result.streams.s3.moleFrac.meoh, 3)}, propylene oxide ${n(result.streams.s3.moleFrac.po, 4)}`,
    },
    {
      says: 'Propylene oxide is light: far richer in the vapour than in the liquid',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.core.y.po > 5 * d.core.x.po;
      },
      shows: ({ result }) => `vapour ${n(drum(result)?.core.y.po, 4)}, liquid ${n(drum(result)?.core.x.po, 4)}`,
    },
    {
      says: 'A real first cut: V-102 takes 15 to 50 % of the leftover propylene oxide',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.poRecoveryPct >= 15 && d.poRecoveryPct <= 50;
      },
      shows: ({ result }) => `${n(drum(result)?.poRecoveryPct, 1)} %`,
    },
  ],
  stop_06_t101: [
    {
      says: 'The top product is in spec',
      holds: ({ result }) => result.t101.xD >= PLANT_SPEC.t101MinXd,
      shows: ({ result }) => `top purity ${n(result.t101.xD, 3)}`,
    },
    {
      says: 'The top is the light material: methanol and propylene oxide',
      holds: ({ result }) => lightTop(result) >= 0.9,
      shows: ({ result }) => `S-4 methanol + propylene oxide ${n(lightTop(result), 3)}`,
    },
    {
      says: 'The bottoms carry the glycol (over 99 %)',
      holds: ({ result }) => pgToBottoms(result) >= 0.99,
      shows: ({ result }) => `${n(pgToBottoms(result) * 100, 2)} % of the glycol leaves at the bottom`,
    },
    {
      says: 'The product is the glycol in the bottoms',
      holds: ({ result }) =>
        Math.abs(result.streams.s5.speciesKmolH.pg * PLANT_MW.pg - result.pgProdKgH) <= 0.01 * result.pgProdKgH,
      shows: ({ result }) =>
        `S-5 glycol ${n(result.streams.s5.speciesKmolH.pg * PLANT_MW.pg, 0)} kg/h, product ${n(result.pgProdKgH, 0)} kg/h`,
    },
  ],
  stop_07_your_turn: [
    {
      says: 'The plant is in spec before the student acts',
      holds: ({ result }) => result.overallStatus === 'in_spec',
      shows: ({ result }) => `status ${result.overallStatus}`,
    },
    {
      // How this exercise is set up, not something the solver calculates: the solver takes the
      // jacket and E-100 cooling water as two separate inputs. The your-turn step halves both.
      scenarioRule: true,
      says: 'The R-100 jacket and E-100 share one cooling water supply, both at design flow',
      holds: ({ input }) => input.r100.coolantFlowKgS === B.r100.coolantFlowKgS && input.e100.mColdKgS === B.e100.mColdKgS,
      shows: ({ input }) => `jacket ${input.r100.coolantFlowKgS} kg/s, E-100 ${input.e100.mColdKgS} kg/s`,
    },
  ],
};

/** Claims of the your-turn follow-up, against the plant as designed (`base`). */
export const PLANT_YOUR_TURN_CLAIMS: Readonly<Record<string, readonly StoryClaim[]>> = {
  beat_01_r100: [
    {
      says: 'The cut halves the cooling water to both users and leaves the rest of the plant as designed',
      holds: ({ input }) =>
        input.r100.coolantFlowKgS === B.r100.coolantFlowKgS / 2 &&
        input.e100.mColdKgS === B.e100.mColdKgS / 2 &&
        JSON.stringify(input.t101) === JSON.stringify(B.t101) &&
        JSON.stringify(input.v102) === JSON.stringify(B.v102),
      shows: ({ input }) => `jacket ${input.r100.coolantFlowKgS} kg/s, E-100 ${input.e100.mColdKgS} kg/s`,
    },
    {
      says: `R-100 passes its ${PLANT_SPEC.r100MaxTempC} °C limit`,
      holds: ({ result }) => result.r100.tempC > PLANT_SPEC.r100MaxTempC,
      shows: ({ result }) => `${n(result.r100.tempC, 1)} °C`,
    },
    {
      says: 'Less heat leaves through the jacket',
      holds: ({ result, base }) => result.r100.qJacketKW < base.r100.qJacketKW,
      shows: ({ result, base }) => `${n(base.r100.qJacketKW, 0)} → ${n(result.r100.qJacketKW, 0)} kW`,
    },
    {
      says: 'Hotter means faster: more of the propylene oxide reacts',
      holds: ({ result, base }) => result.r100.conversion > base.r100.conversion + 0.01,
      shows: ({ result, base }) => `conversion ${n(base.r100.conversion, 3)} → ${n(result.r100.conversion, 3)}`,
    },
    {
      says: 'More reaction releases more heat',
      holds: ({ result, base }) => result.r100.qGenKW > base.r100.qGenKW,
      shows: ({ result, base }) => `${n(base.r100.qGenKW, 0)} → ${n(result.r100.qGenKW, 0)} kW`,
    },
  ],
  beat_02_e100: [
    {
      says: 'E-100 gets hotter liquid',
      holds: ({ result, base }) => result.e100.tHotInC > base.e100.tHotInC + 1,
      shows: ({ result, base }) => `${n(base.e100.tHotInC, 1)} → ${n(result.e100.tHotInC, 1)} °C`,
    },
    {
      says: `Its outlet goes above its ${PLANT_SPEC.e100MaxOutletTempC} °C target`,
      holds: ({ result }) => result.e100.tHotOutC > PLANT_SPEC.e100MaxOutletTempC,
      shows: ({ result }) => `${n(result.e100.tHotOutC, 1)} °C`,
    },
  ],
  beat_03_v102: [
    {
      says: 'Vapour from V-102 rises by more than 1 mol % point',
      holds: ({ result, base }) => (drum(result)?.vapourMolPct ?? 0) > (drum(base)?.vapourMolPct ?? 0) + 1,
      shows: ({ result, base }) => `${n(drum(base)?.vapourMolPct)} → ${n(drum(result)?.vapourMolPct)} mol %`,
    },
    {
      says: 'It takes much more of the methanol with it (over 1.5 times the share)',
      holds: ({ result, base }) => (drum(result)?.meohToVapourPct ?? 0) > 1.5 * (drum(base)?.meohToVapourPct ?? Infinity),
      shows: ({ result, base }) => `${n(drum(base)?.meohToVapourPct, 1)} → ${n(drum(result)?.meohToVapourPct, 1)} %`,
    },
  ],
  beat_04_t101: [
    {
      says: 'Less methanol reaches T-101',
      holds: ({ result, base }) => result.streams.s7.speciesKmolH.meoh < base.streams.s7.speciesKmolH.meoh,
      shows: ({ result, base }) =>
        `${n(base.streams.s7.speciesKmolH.meoh, 1)} → ${n(result.streams.s7.speciesKmolH.meoh, 1)} kmol/h`,
    },
    {
      says: 'Less light material (methanol and propylene oxide) reaches T-101',
      holds: ({ result, base }) => lightIn(result) < lightIn(base),
      shows: ({ result, base }) => `${n(lightIn(base), 1)} → ${n(lightIn(result), 1)} kmol/h`,
    },
    {
      says: 'There is not enough light material to fill the top draw: even a perfect column would miss the specification, which the plant as designed could meet',
      holds: ({ result, base, input }) =>
        result.t101.zFeedLight / input.t101.distillateFrac < PLANT_SPEC.t101MinXd &&
        base.t101.zFeedLight / B.t101.distillateFrac >= PLANT_SPEC.t101MinXd,
      shows: ({ result, base, input }) =>
        `best possible top purity ${n(base.t101.zFeedLight / B.t101.distillateFrac, 3)} → ${n(result.t101.zFeedLight / input.t101.distillateFrac, 3)}`,
    },
    {
      says: 'The column still draws the same share off the top',
      holds: ({ input }) => input.t101.distillateFrac === B.t101.distillateFrac,
      shows: ({ input }) => `D/F ${input.t101.distillateFrac}`,
    },
    {
      says: 'Water fills the gap in the top product',
      holds: ({ result, base }) => result.streams.s4.moleFrac.h2o > base.streams.s4.moleFrac.h2o,
      shows: ({ result, base }) => `${n(base.streams.s4.moleFrac.h2o, 3)} → ${n(result.streams.s4.moleFrac.h2o, 3)}`,
    },
    {
      says: 'Top purity falls below the specification',
      holds: ({ result }) => result.t101.xD < PLANT_SPEC.t101MinXd,
      shows: ({ result }) => `${n(result.t101.xD, 3)}`,
    },
  ],
  beat_05_back: [
    {
      says: 'The hotter reactor makes more glycol',
      holds: ({ result, base }) => result.pgProdKgH > base.pgProdKgH,
      shows: ({ result, base }) => `${n(base.pgProdKgH, 0)} → ${n(result.pgProdKgH, 0)} kg/h`,
    },
    {
      says: 'Three units are off target: the reactor, the cooler and the column',
      holds: ({ result }) =>
        [
          result.r100.tempC > PLANT_SPEC.r100MaxTempC,
          result.e100.tHotOutC > PLANT_SPEC.e100MaxOutletTempC,
          result.t101.xD < PLANT_SPEC.t101MinXd,
        ].every(Boolean),
      shows: ({ result }) =>
        `R-100 ${n(result.r100.tempC, 1)} °C, E-100 ${n(result.e100.tHotOutC, 1)} °C, top ${n(result.t101.xD, 3)}`,
    },
  ],
};
