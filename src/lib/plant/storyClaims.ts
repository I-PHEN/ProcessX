/**
 * Check 1 for the plant: every factual claim the walkthrough's narration makes, beside the solver
 * assertion that keeps it true. Keyed by step id. validate:walkthrough runs them on the replayed
 * script; PR 3's Gibbs brief reads the same sentences, so the story and Gibbs cannot disagree.
 * A model change that falsifies a claim fails the check: change the words, not the assertion.
 */
import { BASELINE_PLANT_INPUT as B, PLANT_MW, PLANT_SPEC, type PlantInput, type PlantResult } from './schema';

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
}

type Drum = NonNullable<PlantResult['v102']>;
const drum = (r: PlantResult): Drum | null => r.v102 ?? null;
const unreacted = (r: PlantResult) => 1 - r.r100.conversion;
const lightTop = (r: PlantResult) => r.streams.s4.moleFrac.po + r.streams.s4.moleFrac.meoh;
const pgToBottoms = (r: PlantResult) =>
  r.streams.s5.speciesKmolH.pg / Math.max(1e-12, r.streams.s5.speciesKmolH.pg + r.streams.s4.speciesKmolH.pg);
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
      says: 'The reaction releases nearly a megawatt (800 to 1,000 kW)',
      holds: ({ result }) => result.r100.qGenKW >= 800 && result.r100.qGenKW < 1000,
      shows: ({ result }) => `${n(result.r100.qGenKW, 0)} kW`,
    },
    {
      says: 'Left alone it would heat the liquid by more than 80 K',
      holds: ({ result }) => result.r100.adiabaticTempRiseK > 80,
      shows: ({ result }) => `adiabatic rise ${n(result.r100.adiabaticTempRiseK, 1)} K`,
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
      says: 'The R-100 jacket and E-100 both use cooling water',
      holds: ({ input }) => input.r100.coolantFlowKgS === B.r100.coolantFlowKgS && input.e100.mColdKgS === B.e100.mColdKgS,
      shows: ({ input }) => `jacket ${input.r100.coolantFlowKgS} kg/s, E-100 ${input.e100.mColdKgS} kg/s`,
    },
  ],
};
