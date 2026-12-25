import { getReactionMixtureProperties } from '@/lib/cstr/properties';
import { resultToCstr3dState } from '@/lib/cstr/knowledge';
import type { CstrResult } from '@/lib/cstr/schema';
import { solveCstrSteadyState } from '@/lib/cstr/solver';
import { fairCsb20, G_ACCEL } from '@/lib/distillation/hydraulics';
import { computeBellDelaware, computeTubeSide } from '@/lib/heatExchanger/hydraulics';
import { getWaterProperties } from '@/lib/heatExchanger/properties';
import {
  HX_GEOMETRY,
  type HeatExchangerInput,
  type HxAxialNode,
  type HxResistanceBreakdown,
} from '@/lib/heatExchanger/schema';
import type { Distill3dState, HeatExchanger3dState, PlantBay3dState } from '@/lib/three/types';
import { plantFlows } from './flows';
import { pumpStateForPlantFeed } from '@/lib/pump/knowledge';
import { BASELINE_FLASH_INPUT, type FlashResult } from '@/lib/flash/schema';
import { solveFlashForFeed } from '@/lib/flash/solver';
import { bypassedFlash3dState, resultToFlash3dState } from '@/lib/flash/state3d';
import { FLASH_SPECIES, latentKJkmol, SPECIES_DATA } from '@/lib/flash/thermo';
import {
  BASELINE_V102_INPUT,
  PLANT_MW,
  PLANT_SPEC,
  type PlantFlashInput,
  type PlantColumnResult,
  type PlantExchangerResult,
  type PlantFocusId,
  type PlantInput,
  PlantInputSchema,
  type PlantResult,
  type PlantSpeciesMolar,
  type PlantStageState,
  type PlantStream,
  type PlantUnitStatus,
  type PlantWarningCode,
} from './schema';

/** Physical tube bundle length on the 3D E-100 shell in the Plant Bay (m). */
const PLANT_HX_TUBE_LEN_M = 2.4;
const PLANT_LAM_EFF_KJ_KMOL = 28_500;
const SOLVER_CACHE = new Map<string, PlantResult>();
const MAX_CACHE = 256;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundKey(n: number, d = 6): string {
  return Number(n.toFixed(d)).toString();
}

function inputCacheKey(inp: PlantInput): string {
  const { r100, e100, t101 } = inp;
  return [
    roundKey(r100.feedFlowM3s, 6),
    roundKey(r100.feedConcMolM3, 3),
    roundKey(r100.feedTempC, 3),
    roundKey(r100.coolantFlowKgS, 4),
    roundKey(r100.coolantInletTempC, 3),
    roundKey(r100.agitatorRpm, 2),
    roundKey(r100.jacketFouling, 6),
    r100.bafflesInstalled ? '1' : '0',
    r100.controlMode,
    roundKey(r100.tempSetpointC, 3),
    roundKey(r100.pidKc, 4),
    roundKey(r100.pidTauISec, 3),
    r100.branchPreference,
    roundKey(e100.mColdKgS, 4),
    roundKey(e100.tColdInC, 3),
    roundKey(e100.foulingFactor, 6),
    e100.baffleCount,
    roundKey(e100.baffleCutPct, 2),
    roundKey(e100.pluggedTubePct, 2),
    e100.flowArrangement,
    e100.tubePasses,
    roundKey(t101.boilupKmolH, 3),
    roundKey(t101.distillateFrac, 4),
    t101.stages,
    t101.feedStage,
    roundKey(t101.topPressureBar, 4),
    roundKey(t101.columnDiameterM, 4),
    v102Key(inp.v102 ?? BASELINE_V102_INPUT),
  ].join('|');
}

function v102Key(v: PlantFlashInput): string {
  return [
    v.inService ? 1 : 0,
    roundKey(v.drumPressureBar, 4),
    v.vacuumOn ? 1 : 0,
    roundKey(v.levelSetPct, 2),
    v.demister,
    v.inletDevice,
    roundKey(v.foamingPct, 2),
  ].join(',');
}

/** V-102 vessel diameter in the plant (m). */
export const PLANT_V102_DIAMETER_M = 1.2;
/** P-101 discharge pressure at the T-101 feed control valve (bar abs). */
const P101_DISCHARGE_BAR = 2.0;

function speciesEnthalpyKW(n: PlantSpeciesMolar, tempC: number, vapour: boolean): number {
  let kj = 0;
  for (const sp of FLASH_SPECIES) {
    kj += n[sp] * (SPECIES_DATA[sp].cpLKJkmolK * (tempC - 20) + (vapour ? latentKJkmol(sp, tempC) : 0));
  }
  return kj / 3600;
}

export function makeSpeciesStream(args: {
  id: PlantStream['id'];
  label: string;
  phase: PlantStream['phase'];
  tempC: number;
  pressureBar: number;
  speciesKmolH: PlantSpeciesMolar;
  q: number;
  vaporFrac: number;
  enthalpyKW: number;
}): PlantStream {
  const { po, meoh, h2o, pg } = args.speciesKmolH;
  const molarFlowKmolH = po + meoh + h2o + pg;
  const massFlowKgH =
    po * PLANT_MW.po +
    meoh * PLANT_MW.meoh +
    h2o * PLANT_MW.h2o +
    pg * PLANT_MW.pg;
  const invF = molarFlowKmolH > 1e-12 ? 1 / molarFlowKmolH : 0;

  return {
    id: args.id,
    label: args.label,
    phase: args.phase,
    tempC: args.tempC,
    pressureBar: args.pressureBar,
    molarFlowKmolH,
    massFlowKgH,
    massFlowKgS: massFlowKgH / 3600,
    speciesKmolH: args.speciesKmolH,
    moleFrac: {
      po: po * invF,
      meoh: meoh * invF,
      h2o: h2o * invF,
      pg: pg * invF,
    },
    q: args.q,
    vaporFrac: args.vaporFrac,
    enthalpyKW: args.enthalpyKW,
  };
}

function antoineBar(a: number, b: number, c: number, tempC: number): number {
  const denom = Math.max(40, tempC + c);
  return Math.pow(10, a - b / denom) / 750.0617;
}

function computeFourSpeciesBubbleAndAlpha(
  moleFrac: PlantSpeciesMolar,
  pressureBar: number,
): { bubblePointC: number; alphaEff: number } {
  let lo = 15.0;
  let hi = 185.0;
  for (let i = 0; i < 32; i++) {
    const mid = 0.5 * (lo + hi);
    const pPo = antoineBar(7.0144, 1086.369, 228.59, mid);
    const pMeoh = antoineBar(8.08097, 1582.271, 239.726, mid);
    const pH2o = antoineBar(8.07131, 1730.63, 233.426, mid);
    const pPg = antoineBar(8.9545, 2692.19, 255.0, mid);
    const pSum =
      moleFrac.po * 1.45 * pPo +
      moleFrac.meoh * 1.28 * pMeoh +
      moleFrac.h2o * pH2o +
      moleFrac.pg * pPg;
    if (pSum < pressureBar) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const bubblePointC = 0.5 * (lo + hi);
  const pPo = 1.45 * antoineBar(7.0144, 1086.369, 228.59, bubblePointC);
  const pMeoh = 1.28 * antoineBar(8.08097, 1582.271, 239.726, bubblePointC);
  const pH2o = antoineBar(8.07131, 1730.63, 233.426, bubblePointC);
  const pPg = antoineBar(8.9545, 2692.19, 255.0, bubblePointC);

  const lkSum = Math.max(1e-9, moleFrac.po + moleFrac.meoh);
  const hkSum = Math.max(1e-9, moleFrac.h2o + moleFrac.pg);
  const kLk = (moleFrac.po * pPo + moleFrac.meoh * pMeoh) / lkSum / pressureBar;
  const kHk = (moleFrac.h2o * pH2o + moleFrac.pg * pPg) / hkSum / pressureBar;
  const alphaEff = clamp(kLk / Math.max(0.05, kHk), 2.2, 8.5);
  return { bubblePointC, alphaEff };
}

function computeCounterCurrentLmtd(dt1: number, dt2: number): number {
  const a = Math.max(1e-6, dt1);
  const b = Math.max(1e-6, dt2);
  if (Math.abs(a - b) < 1e-6 * (a + b)) return 0.5 * (a + b);
  return (a - b) / Math.log(a / b);
}

function effectiveness12(ntu: number, cr: number): number {
  const root = Math.sqrt(1 + cr * cr);
  const arg = ntu * root;
  const eNeg = Math.exp(-Math.min(arg, 50));
  const cothHalf = (1 + eNeg) / Math.max(1e-12, 1 - eNeg);
  return 2 / (1 + cr + root * cothHalf);
}

function computeHxEffectiveness(
  arrangement: HeatExchangerInput['flowArrangement'],
  effectivePasses: 1 | 2,
  ntu: number,
  cr: number,
): number {
  if (arrangement === 'co-current') {
    return (1 - Math.exp(-ntu * (1 + cr))) / (1 + cr);
  }
  if (effectivePasses === 1) {
    if (Math.abs(1 - cr) < 1e-6) return ntu / (1 + ntu);
    const e = Math.exp(-ntu * (1 - cr));
    return (1 - e) / (1 - cr * e);
  }
  return effectiveness12(ntu, cr);
}

function buildHxAxialProfile(args: {
  arrangement: HeatExchangerInput['flowArrangement'];
  effectivePasses: 1 | 2;
  tHotInC: number;
  tHotOutC: number;
  tColdInC: number;
  tColdOutC: number;
  cHot: number;
  cCold: number;
  uOverall: number;
  areaActiveM2: number;
}): HxAxialNode[] {
  const steps = 24;
  const L = PLANT_HX_TUBE_LEN_M;
  const { arrangement, effectivePasses, tHotInC, tHotOutC, tColdInC, tColdOutC, cHot, cCold, uOverall, areaActiveM2 } = args;
  const uaTotal = uOverall * areaActiveM2;

  if (tHotInC <= tColdInC + 0.05) {
    return Array.from({ length: steps + 1 }, (_, i) => {
      const z = i / steps;
      return {
        z,
        zMeters: Number((z * L).toFixed(3)),
        tHotC: tHotInC,
        tColdC: tColdInC,
        deltaTC: Math.max(0, tHotInC - tColdInC),
        localFluxKWm2: 0.05,
      };
    });
  }

  if (arrangement === 'co-current' || effectivePasses === 1) {
    const s = arrangement === 'co-current' ? 1 / cHot + 1 / cCold : 1 / cHot - 1 / cCold;
    const dtStart = arrangement === 'co-current' ? tHotInC - tColdInC : tHotInC - tColdOutC;
    const nodes: HxAxialNode[] = [];
    for (let i = 0; i <= steps; i++) {
      const z = i / steps;
      let tHotC: number;
      let tColdC: number;
      if (Math.abs(s * uaTotal) < 1e-5) {
        tHotC = tHotInC - z * (tHotInC - tHotOutC);
        tColdC =
          arrangement === 'co-current'
            ? tColdInC + z * (tColdOutC - tColdInC)
            : tColdOutC - z * (tColdOutC - tColdInC);
      } else {
        const expZ = Math.exp(-s * uaTotal * z);
        const expEnd = Math.exp(-s * uaTotal);
        const frac = (1 - expZ) / Math.max(1e-12, 1 - expEnd);
        tHotC = tHotInC - frac * (tHotInC - tHotOutC);
        tColdC =
          arrangement === 'co-current'
            ? tColdInC + frac * (tColdOutC - tColdInC)
            : tColdOutC - frac * (tColdOutC - tColdInC);
      }
      const deltaTC = tHotC - tColdC;
      nodes.push({
        z,
        zMeters: Number((z * L).toFixed(3)),
        tHotC,
        tColdC,
        deltaTC,
        localFluxKWm2: Math.max(0.05, (uOverall * deltaTC) / 1000),
      });
    }
    return nodes;
  }

  // 2-pass TEMA-E linear ODE profile
  const dz = 1 / steps;
  const ntuh = uaTotal / cHot;
  const ntuc = uaTotal / (2 * cCold);
  let curr: [number, number, number] = [tHotInC, tColdInC, tColdOutC];
  const rawStates: Array<[number, number, number]> = [curr];
  const rhs = ([th, tc1, tc2]: [number, number, number]): [number, number, number] => [
    -ntuh * 0.5 * (th - tc1 + (th - tc2)),
    ntuc * (th - tc1),
    -ntuc * (th - tc2),
  ];

  for (let i = 0; i < steps; i++) {
    const kA = rhs(curr);
    const kB = rhs([
      curr[0] + 0.5 * dz * kA[0],
      curr[1] + 0.5 * dz * kA[1],
      curr[2] + 0.5 * dz * kA[2],
    ]);
    const kC = rhs([
      curr[0] + 0.5 * dz * kB[0],
      curr[1] + 0.5 * dz * kB[1],
      curr[2] + 0.5 * dz * kB[2],
    ]);
    const kD = rhs([
      curr[0] + dz * kC[0],
      curr[1] + dz * kC[1],
      curr[2] + dz * kC[2],
    ]);
    curr = [
      curr[0] + (dz / 6) * (kA[0] + 2 * kB[0] + 2 * kC[0] + kD[0]),
      curr[1] + (dz / 6) * (kA[1] + 2 * kB[1] + 2 * kC[1] + kD[1]),
      curr[2] + (dz / 6) * (kA[2] + 2 * kB[2] + 2 * kC[2] + kD[2]),
    ];
    rawStates.push(curr);
  }
  void dtStartPlaceholder;
  return rawStates.map(([th, tc1, tc2], idx) => {
    const z = idx / steps;
    const tColdMean = 0.5 * (tc1 + tc2);
    const fluxW = uOverall * 0.5 * (th - tc1 + (th - tc2));
    return {
      z,
      zMeters: Number((z * L).toFixed(3)),
      tHotC: th,
      tColdC: tColdMean,
      tColdPass1C: tc1,
      tColdPass2C: tc2,
      deltaTC: th - tColdMean,
      localFluxKWm2: Math.max(0.05, fluxW / 1000),
    };
  });
}
const dtStartPlaceholder = 0;

/** E-100 rated on the S-2 it is given. */
function solveCoupledExchanger(
  eIn: PlantInput['e100'],
  s2: PlantStream,
  conversion: number,
): PlantExchangerResult {
  const effectivePasses: 1 | 2 = eIn.flowArrangement === 'co-current' ? 1 : eIn.tubePasses;
  const { tubeOdM, tubeIdM, tubeWallK } = HX_GEOMETRY;
  const rWall = (tubeOdM * Math.log(tubeOdM / tubeIdM)) / (2 * tubeWallK);
  const lengthScale = PLANT_HX_TUBE_LEN_M / HX_GEOMETRY.tubeLengthM;
  const tubeCountScale = 80 / HX_GEOMETRY.totalTubes;
  const areaScale = tubeCountScale * lengthScale;

  const tHotInC = s2.tempC;
  const tColdInC = eIn.tColdInC;
  const mHotKgS = s2.massFlowKgS;

  const adapterInput: HeatExchangerInput = {
    mHotKgS,
    tHotInC: clamp(tHotInC, 80, 160),
    mColdKgS: eIn.mColdKgS,
    tColdInC,
    foulingFactor: eIn.foulingFactor,
    baffleCount: eIn.baffleCount,
    baffleCutPct: eIn.baffleCutPct,
    pluggedTubePct: eIn.pluggedTubePct,
    flowArrangement: eIn.flowArrangement,
    tubePasses: effectivePasses,
  };

  let tHotOutC =
    tHotInC > tColdInC + 0.05
      ? tColdInC + 0.45 * (tHotInC - tColdInC)
      : tHotInC;
  let tColdOutC =
    tHotInC > tColdInC + 0.05
      ? tColdInC + 0.25 * (tHotInC - tColdInC)
      : tColdInC;

  let hotProps = getReactionMixtureProperties(0.5 * (tHotInC + tHotOutC), conversion);
  let coldProps = getWaterProperties(0.5 * (tColdInC + tColdOutC));
  let tubeCalc = computeTubeSide(adapterInput, coldProps, effectivePasses);
  let bell = computeBellDelaware(adapterInput, hotProps, tubeCalc.tubeSide.activeTubes);
  let areaActiveM2 = tubeCalc.areaActiveM2 * areaScale;
  let uClean = 600;
  let uOverall = 500;
  let cHot = mHotKgS * hotProps.cpJKgK;
  let cCold = eIn.mColdKgS * coldProps.cpJKgK;
  let ntu = 1;
  let effectiveness = 0.5;
  let dutyW = 0;

  for (let iter = 0; iter < 6; iter++) {
    hotProps = getReactionMixtureProperties(0.5 * (tHotInC + tHotOutC), conversion);
    coldProps = getWaterProperties(0.5 * (tColdInC + tColdOutC));
    tubeCalc = computeTubeSide(adapterInput, coldProps, effectivePasses);
    bell = computeBellDelaware(adapterInput, hotProps, tubeCalc.tubeSide.activeTubes);
    areaActiveM2 = tubeCalc.areaActiveM2 * areaScale;

    const rShell = 1 / bell.hoWm2K;
    const rTube = tubeOdM / (tubeIdM * tubeCalc.tubeSide.hiWm2K);
    const rClean = rShell + rWall + rTube;
    const rTotal = rClean + eIn.foulingFactor;
    uClean = 1 / rClean;
    uOverall = 1 / rTotal;

    cHot = mHotKgS * hotProps.cpJKgK;
    cCold = eIn.mColdKgS * coldProps.cpJKgK;
    const cMin = Math.min(cHot, cCold);
    const cMax = Math.max(cHot, cCold);
    const cr = cMin / cMax;
    ntu = (uOverall * areaActiveM2) / cMin;
    effectiveness = computeHxEffectiveness(eIn.flowArrangement, effectivePasses, ntu, cr);

    if (tHotInC > tColdInC + 0.05) {
      dutyW = effectiveness * cMin * (tHotInC - tColdInC);
      const nextHotOut = tHotInC - dutyW / cHot;
      const nextColdOut = tColdInC + dutyW / cCold;
      const delta = Math.max(Math.abs(nextHotOut - tHotOutC), Math.abs(nextColdOut - tColdOutC));
      tHotOutC = nextHotOut;
      tColdOutC = nextColdOut;
      if (delta < 1e-9 && iter >= 2) break;
    } else {
      dutyW = 0;
      tHotOutC = tHotInC;
      tColdOutC = tColdInC;
      break;
    }
  }

  const dutyHotW = cHot * (tHotInC - tHotOutC);
  const dutyColdW = cCold * (tColdOutC - tColdInC);
  const energyBalanceErrRel =
    dutyW > 1 ? Math.abs(dutyHotW - dutyColdW) / dutyW : 0;

  let lmtdCounterC = 0;
  let ftCorrection = 1.0;
  let rateClosureErrRel = 0;

  if (dutyW > 1) {
    lmtdCounterC = computeCounterCurrentLmtd(tHotInC - tColdOutC, tHotOutC - tColdInC);
    const coCurrentLmtdC = computeCounterCurrentLmtd(
      tHotInC - tColdInC,
      tHotOutC - tColdOutC,
    );
    const effectiveDeltaTC = dutyW / Math.max(1e-6, uOverall * areaActiveM2);
    if (eIn.flowArrangement === 'co-current') {
      ftCorrection = 1.0;
      const qRate = uOverall * areaActiveM2 * coCurrentLmtdC;
      rateClosureErrRel = Math.abs(dutyW - qRate) / dutyW;
    } else if (effectivePasses === 1) {
      ftCorrection = 1.0;
      const qRate = uOverall * areaActiveM2 * lmtdCounterC;
      rateClosureErrRel = Math.abs(dutyW - qRate) / dutyW;
    } else {
      ftCorrection = clamp(effectiveDeltaTC / Math.max(1e-6, lmtdCounterC), 0.05, 1.0);
      const qRate = uOverall * areaActiveM2 * ftCorrection * lmtdCounterC;
      rateClosureErrRel = Math.abs(dutyW - qRate) / dutyW;
    }
  }

  const rShell = 1 / bell.hoWm2K;
  const rTube = tubeOdM / (tubeIdM * tubeCalc.tubeSide.hiWm2K);
  const rFouling = eIn.foulingFactor;
  const rTotal = rShell + rWall + rFouling + rTube;

  const resistances: HxResistanceBreakdown = {
    shellFilmPct: (rShell / rTotal) * 100,
    wallPct: (rWall / rTotal) * 100,
    foulingPct: (rFouling / rTotal) * 100,
    tubeFilmPct: (rTube / rTotal) * 100,
    rShell,
    rWall,
    rFouling,
    rTube,
    rTotal,
  };

  const axialProfile = buildHxAxialProfile({
    arrangement: eIn.flowArrangement,
    effectivePasses,
    tHotInC,
    tHotOutC,
    tColdInC,
    tColdOutC,
    cHot,
    cCold,
    uOverall,
    areaActiveM2,
  });

  const deltaTMinApproachC = axialProfile.reduce(
    (m, n) => Math.min(m, n.deltaTC),
    Infinity,
  );

  const warnings: string[] = [];
  if (eIn.foulingFactor >= 0.0006 || resistances.foulingPct >= 30) {
    warnings.push('HIGH_FOULING');
  }
  if (eIn.flowArrangement === 'co-current') warnings.push('COCURRENT_PINCH');
  if (ftCorrection < 0.8) warnings.push('TEMP_CROSS_PENALTY');
  if (eIn.pluggedTubePct >= 20) warnings.push('PLUGGED_TUBES');
  if (tHotOutC > PLANT_SPEC.e100MaxOutletTempC) warnings.push('OFF_SPEC_OUTLET');

  return {
    mHotKgS,
    tHotInC,
    tHotOutC,
    tColdInC,
    tColdOutC,
    dutyKW: dutyW / 1000,
    dutyMW: dutyW / 1_000_000,
    uOverallWm2K: uOverall,
    uCleanWm2K: uClean,
    areaActiveM2,
    lmtdCounterC,
    ftCorrection,
    effectiveness,
    ntu,
    deltaTMinApproachC,
    flowArrangement: eIn.flowArrangement,
    effectivePasses,
    bellDelaware: {
      ...bell,
      deltaPShellKPa: bell.deltaPShellKPa * (0.65 + 0.35 * lengthScale),
    },
    tubeSide: {
      ...tubeCalc.tubeSide,
      activeTubes: Math.max(16, Math.round(tubeCalc.tubeSide.activeTubes * tubeCountScale)),
      tubesPerPass: Number(
        (Math.max(16, Math.round(tubeCalc.tubeSide.activeTubes * tubeCountScale)) / effectivePasses).toFixed(1),
      ),
      deltaPTubeKPa: tubeCalc.tubeSide.deltaPTubeKPa * (0.35 + 0.65 * lengthScale),
    },
    resistances,
    axialProfile,
    energyBalanceErrRel,
    rateClosureErrRel,
    warnings,
  };
}

function solveSectionHydraulics(args: {
  vaporKmolH: number;
  liquidKmolH: number;
  xLight: number;
  yLight: number;
  tempC: number;
  pressureBar: number;
  columnDiameterM: number;
  liquidBaseRho: number;
  vaporFracFlash?: number;
}): {
  jetFloodFrac: number;
  downcomerBackupFrac: number;
  weepRatio: number;
  sectionDeltaPBar: number;
} {
  const {
    vaporKmolH,
    liquidKmolH,
    xLight,
    yLight,
    tempC,
    pressureBar,
    columnDiameterM,
    liquidBaseRho,
    vaporFracFlash = 0,
  } = args;

  const traySpacingM = 0.55;
  const weirHeightM = 0.05;
  const holeAreaFrac = 0.08;
  const totalAreaM2 = (Math.PI * columnDiameterM * columnDiameterM) / 4;
  const downcomerAreaM2 = 0.12 * totalAreaM2;
  const netAreaM2 = totalAreaM2 - downcomerAreaM2;
  const activeAreaM2 = totalAreaM2 - 2 * downcomerAreaM2;
  const holeAreaM2 = holeAreaFrac * activeAreaM2;
  const weirLengthM = 0.769 * columnDiameterM;

  const mv = yLight * 36.0 + (1 - yLight) * 24.0;
  const ml = xLight * 35.0 + (1 - xLight) * 28.0;
  const tk = tempC + 273.15;
  const pressurePa = Math.max(20_000, pressureBar * 1e5);
  const rhoV = (pressurePa * (mv / 1000)) / (8.31446 * tk);
  const rhoL = Math.max(rhoV + 100, liquidBaseRho);
  const sigmaNm = 0.032;

  const massV = Math.max(1e-4, (vaporKmolH * mv) / 3600);
  const massL = Math.max(1e-4, (liquidKmolH * ml) / 3600);
  const qv = massV / rhoV;
  const ql = massL / rhoL;

  const flv = (massL / massV) * Math.sqrt(rhoV / rhoL);
  const csb20 = fairCsb20(flv, traySpacingM);
  // Kister Table 6.2 glycol/aqueous-alcohol foaming factor (0.85) + vacuum flashing-feed froth derating
  const fSys = 0.85;
  const fFlash = 1 / (1 + 5.0 * Math.max(0, vaporFracFlash));
  const csb = csb20 * Math.pow(sigmaNm / 0.02, 0.2) * fSys * fFlash;
  const uFlood = Math.max(0.25, csb * Math.sqrt((rhoL - rhoV) / rhoV));
  const uNet = qv / Math.max(1e-4, netAreaM2);
  const uHole = qv / Math.max(1e-4, holeAreaM2);
  const jetFloodFrac = uNet / uFlood;

  const crestM = 0.75 * Math.pow(ql / Math.max(0.05, weirLengthM), 2 / 3);
  const clearLiquidM = weirHeightM + crestM;
  const dryHeadM =
    (1 / (0.8 * 0.8 * 2 * G_ACCEL)) * (rhoV / rhoL) * (uHole * uHole);
  const wetHeadM = 0.012 * Math.max(1, 0.55 / 0.55);
  const apronAreaM2 = weirLengthM * 0.04;
  const apronHeadM = 0.165 * Math.pow(ql / Math.max(1e-4, apronAreaM2), 2);
  const dcHeightM = dryHeadM + clearLiquidM + wetHeadM + clearLiquidM + apronHeadM;
  const downcomerBackupFrac = dcHeightM / (0.55 * (traySpacingM + weirHeightM));
  const uHoleMin = Math.sqrt((1.2 * (clearLiquidM + 0.008) * G_ACCEL * rhoL) / rhoV);
  const weepRatio = uHole / Math.max(0.2, uHoleMin);
  const trayDeltaPBar = (rhoL * G_ACCEL * (dryHeadM + clearLiquidM + wetHeadM)) / 1e5;

  return {
    jetFloodFrac,
    downcomerBackupFrac,
    weepRatio,
    sectionDeltaPBar: trayDeltaPBar,
  };
}

function splitSpeciesOverhead(
  lkD: number,
  hkD: number,
  fSp: PlantSpeciesMolar,
): { overhead: PlantSpeciesMolar; bottoms: PlantSpeciesMolar } {
  // Light keys: PO + MeOH split by volatility weights constrained by feed inventory
  const fLk = fSp.po + fSp.meoh;
  let poD = 0;
  let meohD = 0;
  if (fLk > 1e-12 && lkD > 1e-12) {
    const lkClamped = clamp(lkD, 0, fLk);
    const wPo = 3.2;
    const wMeoh = 1.0;
    const ratio = (wPo * fSp.po) / Math.max(1e-12, wPo * fSp.po + wMeoh * fSp.meoh);
    poD = clamp(lkClamped * ratio, 0, fSp.po);
    meohD = clamp(lkClamped - poD, 0, fSp.meoh);
    const rem = lkClamped - (poD + meohD);
    if (Math.abs(rem) > 1e-12) {
      poD = clamp(poD + rem, 0, fSp.po);
      meohD = clamp(lkClamped - poD, 0, fSp.meoh);
    }
  }

  // Heavy keys: H2O + PG split strongly toward H2O overhead slip when present
  const fHk = fSp.h2o + fSp.pg;
  let h2oD = 0;
  let pgD = 0;
  if (fHk > 1e-12 && hkD > 1e-12) {
    const hkClamped = clamp(hkD, 0, fHk);
    const wH2o = 1.0;
    const wPg = 0.004;
    const ratio = (wH2o * fSp.h2o) / Math.max(1e-12, wH2o * fSp.h2o + wPg * fSp.pg);
    h2oD = clamp(hkClamped * ratio, 0, fSp.h2o);
    pgD = clamp(hkClamped - h2oD, 0, fSp.pg);
    const rem = hkClamped - (h2oD + pgD);
    if (Math.abs(rem) > 1e-12) {
      h2oD = clamp(h2oD + rem, 0, fSp.h2o);
      pgD = clamp(hkClamped - h2oD, 0, fSp.pg);
    }
  }

  const overhead: PlantSpeciesMolar = {
    po: poD,
    meoh: meohD,
    h2o: h2oD,
    pg: pgD,
  };
  const bottoms: PlantSpeciesMolar = {
    po: Math.max(0, fSp.po - poD),
    meoh: Math.max(0, fSp.meoh - meohD),
    h2o: Math.max(0, fSp.h2o - h2oD),
    pg: Math.max(0, fSp.pg - pgD),
  };
  return { overhead, bottoms };
}

interface TrayProblem {
  /** The last stage is the partial reboiler. */
  stages: number;
  feedIndex: number;
  alpha: number;
  feed: number;
  zLight: number;
  distillate: number;
  bottoms: number;
  vRect: number;
  lRect: number;
  vStrip: number;
  lStrip: number;
}

/**
 * Light fraction in the liquid and vapour leaving every stage, top first. Constant relative volatility and
 * constant molar flows, with a total condenser, so the overhead product is the top tray's vapour.
 *
 * All stages are solved together: each one's balance touches only its neighbours, so a Newton step is one
 * tridiagonal sweep. Marching from the reboiler upward instead loses the answer, because a rounding error
 * grows several times over on every tray. The balances add up to the whole column's, so nothing is
 * reconciled afterwards.
 */
function solveTrays(p: TrayProblem): { xs: number[]; ys: number[] } {
  const n = p.stages;
  const a1 = p.alpha - 1;
  const equil = (x: number) => (p.alpha * x) / (1 + a1 * x);
  const slope = (x: number) => p.alpha / (1 + a1 * x) ** 2;
  // Vapour and liquid leaving stage j. Feed vapour joins above the feed stage's vapour, feed liquid below.
  const vap = (j: number) => (j <= p.feedIndex ? p.vRect : p.vStrip);
  const liq = (j: number) => (j < p.feedIndex ? p.lRect : j === n - 1 ? p.bottoms : p.lStrip);

  const xs = new Array<number>(n).fill(p.zLight);
  const above = new Array<number>(n);
  const rhs = new Array<number>(n);
  const settled = 1e-13 * p.feed;
  /** Light made up by stage j: what enters less what leaves. Zero when solved. */
  const gap = (j: number) =>
    (j > 0 ? liq(j - 1) * xs[j - 1] : p.lRect * equil(xs[0])) +
    (j < n - 1 ? vap(j + 1) * equil(xs[j + 1]) : 0) +
    (j === p.feedIndex ? p.feed * p.zLight : 0) -
    liq(j) * xs[j] -
    vap(j) * equil(xs[j]);

  let residual = Infinity;
  // Steps in pseudo-time: short at first, so no stage overshoots, then plain Newton.
  let hold = p.vRect;
  for (let it = 0; it < 80; it++) {
    residual = 0;
    for (let j = 0; j < n; j++) {
      rhs[j] = gap(j);
      residual = Math.max(residual, Math.abs(rhs[j]));
    }
    if (residual <= settled) break;
    let up = 0;
    for (let j = 0; j < n; j++) {
      const dy = slope(xs[j]);
      const lower = j > 0 ? -liq(j - 1) : 0;
      const diag = liq(j) + vap(j) * dy - (j === 0 ? p.lRect * dy : 0) + hold - lower * up;
      up = j < n - 1 ? (-vap(j + 1) * slope(xs[j + 1])) / diag : 0;
      above[j] = up;
      rhs[j] = (rhs[j] - lower * (j > 0 ? rhs[j - 1] : 0)) / diag;
    }
    for (let j = n - 2; j >= 0; j--) rhs[j] -= above[j] * rhs[j + 1];
    // Never past pure: go at most nine tenths of the way.
    for (let j = 0; j < n; j++) xs[j] = Math.min(xs[j] + 0.9 * (1 - xs[j]), Math.max(0.1 * xs[j], xs[j] + rhs[j]));
    hold *= 0.1;
  }
  return { xs, ys: xs.map(equil) };
}

/** T-101 on the feed it is given. Returns that feed as it stands on the feed tray (`s3`), and both products. */
export function solveCoupledColumn(
  cIn: PlantInput['t101'],
  s3Raw: PlantStream,
  conversion: number,
): {
  s3: PlantStream;
  s4: PlantStream;
  s5: PlantStream;
  col: PlantColumnResult;
} {
  const fFeed = s3Raw.molarFlowKmolH;
  const feedSp = s3Raw.speciesKmolH;
  const zFeedLight = clamp((feedSp.po + feedSp.meoh) / Math.max(1e-9, fFeed), 0.01, 0.99);

  // Two-pass column pressure + hydraulics + feed bubble point convergence
  let columnDeltaPBar = 0.055;
  let feedPressureBar =
    cIn.topPressureBar + ((cIn.feedStage - 1) / cIn.stages) * columnDeltaPBar;
  let bubbleInfo = computeFourSpeciesBubbleAndAlpha(s3Raw.moleFrac, feedPressureBar);

  const feedProps = getReactionMixtureProperties(s3Raw.tempC, conversion);
  const mwFeed = s3Raw.massFlowKgH / Math.max(1e-9, fFeed);
  const cpMolKJ = (feedProps.cpJKgK * mwFeed) / 1000;

  let qFeed = clamp(
    1 + (cpMolKJ * (bubbleInfo.bubblePointC - s3Raw.tempC)) / PLANT_LAM_EFF_KJ_KMOL,
    0.15,
    1.35,
  );
  let vaporFrac = clamp(1 - qFeed, 0, 0.85);

  const D = fFeed * cIn.distillateFrac;
  const B = fFeed - D;
  const Vstrip = cIn.boilupKmolH;
  let Vrect = Math.max(D + 16, Vstrip + (1 - qFeed) * fFeed);
  let Lrect = Vrect - D;
  let refluxRatio = Lrect / Math.max(1e-9, D);
  let Lstrip = Lrect + qFeed * fFeed;

  // Asked for more overhead than the boil-up can carry, Vrect sits on its floor and is more than Vstrip and
  // the feed supply. The light balance still closes on every tray, but such a setting flatters the column.
  const trays = solveTrays({
    stages: cIn.stages,
    feedIndex: cIn.feedStage - 1,
    alpha: bubbleInfo.alphaEff,
    feed: fFeed,
    zLight: zFeedLight,
    distillate: D,
    bottoms: B,
    vRect: Vrect,
    lRect: Lrect,
    vStrip: Vstrip,
    lStrip: Lstrip,
  });
  const xD = trays.ys[0];
  const xB = trays.xs[cIn.stages - 1];

  // Two-pass hydraulic update with converged P_top..P_bottom
  const stages: PlantStageState[] = [];
  let rectHyd = solveSectionHydraulics({
    vaporKmolH: Vrect,
    liquidKmolH: Lrect,
    xLight: 0.5 * (xD + zFeedLight),
    yLight: xD,
    tempC: 55,
    pressureBar: cIn.topPressureBar,
    columnDiameterM: cIn.columnDiameterM,
    liquidBaseRho: feedProps.rhoKgM3,
    vaporFracFlash: vaporFrac,
  });
  let stripHyd = solveSectionHydraulics({
    vaporKmolH: Vstrip,
    liquidKmolH: Lstrip,
    xLight: 0.5 * (zFeedLight + xB),
    yLight: 0.5 * (zFeedLight + xB),
    tempC: 92,
    pressureBar: cIn.topPressureBar + columnDeltaPBar,
    columnDiameterM: cIn.columnDiameterM,
    liquidBaseRho: feedProps.rhoKgM3,
  });

  for (let pass = 0; pass < 2; pass++) {
    const nTrays = cIn.stages - 1;
    const nRect = Math.max(1, cIn.feedStage - 1);
    const nStrip = Math.max(1, nTrays - nRect);
    columnDeltaPBar =
      nRect * rectHyd.sectionDeltaPBar + nStrip * stripHyd.sectionDeltaPBar + 0.012;
    feedPressureBar =
      cIn.topPressureBar + ((cIn.feedStage - 1) / cIn.stages) * columnDeltaPBar;
    bubbleInfo = computeFourSpeciesBubbleAndAlpha(s3Raw.moleFrac, feedPressureBar);
    qFeed = clamp(
      1 + (cpMolKJ * (bubbleInfo.bubblePointC - s3Raw.tempC)) / PLANT_LAM_EFF_KJ_KMOL,
      0.15,
      1.35,
    );
    vaporFrac = clamp(1 - qFeed, 0, 0.85);
    Vrect = Math.max(D + 16, Vstrip + (1 - qFeed) * fFeed);
    Lrect = Vrect - D;
    refluxRatio = Lrect / Math.max(1e-9, D);
    Lstrip = Lrect + qFeed * fFeed;

    const topBubT = computeFourSpeciesBubbleAndAlpha(
      { po: 0.25 * xD, meoh: 0.75 * xD, h2o: 1 - xD, pg: 0 },
      cIn.topPressureBar,
    ).bubblePointC;
    const botBubT = computeFourSpeciesBubbleAndAlpha(
      { po: 0.1 * xB, meoh: 0.9 * xB, h2o: 0.65 * (1 - xB), pg: 0.35 * (1 - xB) },
      cIn.topPressureBar + columnDeltaPBar,
    ).bubblePointC;

    stages.length = 0;
    for (let i = 0; i < cIn.stages; i++) {
      const u = i / Math.max(1, cIn.stages - 1);
      const xSt = trays.xs[i];
      const ySt = trays.ys[i];
      const pSt = cIn.topPressureBar + u * columnDeltaPBar;
      const tSt = topBubT + (1 - xSt) * (botBubT - topBubT) + u * 8.0;
      stages.push({
        stage: i + 1,
        tempC: tSt,
        pressureBar: pSt,
        xLight: xSt,
        yLight: ySt,
      });
    }

    const midRectIdx = Math.max(0, Math.floor((cIn.feedStage - 1) / 2));
    const midStripIdx = Math.min(
      cIn.stages - 1,
      cIn.feedStage + Math.floor((cIn.stages - cIn.feedStage) / 2),
    );

    rectHyd = solveSectionHydraulics({
      vaporKmolH: Vrect,
      liquidKmolH: Lrect,
      xLight: stages[midRectIdx].xLight,
      yLight: stages[midRectIdx].yLight,
      tempC: stages[midRectIdx].tempC,
      pressureBar: stages[midRectIdx].pressureBar,
      columnDiameterM: cIn.columnDiameterM,
      liquidBaseRho: feedProps.rhoKgM3,
      vaporFracFlash: vaporFrac,
    });
    stripHyd = solveSectionHydraulics({
      vaporKmolH: Vstrip,
      liquidKmolH: Lstrip,
      xLight: stages[midStripIdx].xLight,
      yLight: stages[midStripIdx].yLight,
      tempC: stages[midStripIdx].tempC,
      pressureBar: stages[midStripIdx].pressureBar,
      columnDiameterM: cIn.columnDiameterM,
      liquidBaseRho: feedProps.rhoKgM3,
    });
  }

  const maxJetFloodFrac = Math.max(rectHyd.jetFloodFrac, stripHyd.jetFloodFrac);
  const maxDowncomerBackupFrac = Math.max(
    rectHyd.downcomerBackupFrac,
    stripHyd.downcomerBackupFrac,
  );
  const maxFloodFrac = Math.max(maxJetFloodFrac, maxDowncomerBackupFrac);
  const minWeepRatio = Math.min(rectHyd.weepRatio, stripHyd.weepRatio);

  let hydraulicRegime: PlantColumnResult['hydraulicRegime'] = 'normal';
  if (maxJetFloodFrac >= 0.85) hydraulicRegime = 'jet_flooding';
  else if (maxDowncomerBackupFrac >= 0.85) hydraulicRegime = 'downcomer_flooding';
  else if (minWeepRatio < 0.72) hydraulicRegime = 'weeping';
  else if (maxFloodFrac >= 0.76) hydraulicRegime = 'approaching_flood';

  // Exact 4-species split S-4 & S-5 preserving S-3 === S-4 + S-5 identically
  const lkD = D * xD;
  const hkD = D * (1 - xD);
  const { overhead, bottoms } = splitSpeciesOverhead(lkD, hkD, feedSp);

  // Consistent stream enthalpies and exact T-101 energy balance closure
  const s3EnthalpyKW = s3Raw.enthalpyKW;
  const s3Updated: PlantStream = {
    ...s3Raw,
    pressureBar: feedPressureBar,
    phase: vaporFrac > 0.004 ? 'two-phase' : 'liquid',
    q: qFeed,
    vaporFrac,
  };

  const qcKW = (Vrect / 3600) * PLANT_LAM_EFF_KJ_KMOL;
  const tTop = stages[0]?.tempC ?? 52;
  const tBot = stages[stages.length - 1]?.tempC ?? 108;

  const hS4Guess =
    ((overhead.po * PLANT_MW.po +
      overhead.meoh * PLANT_MW.meoh +
      overhead.h2o * PLANT_MW.h2o +
      overhead.pg * PLANT_MW.pg) /
      3600) *
    2.95 *
    (tTop - 20);
  const hS5Guess =
    ((bottoms.po * PLANT_MW.po +
      bottoms.meoh * PLANT_MW.meoh +
      bottoms.h2o * PLANT_MW.h2o +
      bottoms.pg * PLANT_MW.pg) /
      3600) *
    3.08 *
    (tBot - 20);

  const qrKW = Math.max(40, qcKW + hS4Guess + hS5Guess - s3EnthalpyKW);
  // Enforce exact First Law identity Qr - Qc === H_S4 + H_S5 - H_S3
  const sumOutEnthalpy = s3EnthalpyKW + qrKW - qcKW;
  const sumGuess = hS4Guess + hS5Guess;
  const hS4 = sumGuess > 1 ? hS4Guess * (sumOutEnthalpy / sumGuess) : 0.3 * sumOutEnthalpy;
  const hS5 = sumOutEnthalpy - hS4;

  const s4 = makeSpeciesStream({
    id: 'S-4',
    label: 'S-4 · Distillate Overhead (MeOH/PO)',
    phase: 'liquid',
    tempC: tTop,
    pressureBar: cIn.topPressureBar,
    speciesKmolH: overhead,
    q: 1.0,
    vaporFrac: 0,
    enthalpyKW: hS4,
  });

  const s5 = makeSpeciesStream({
    id: 'S-5',
    label: 'S-5 · PG Product Bottoms',
    phase: 'liquid',
    tempC: tBot,
    pressureBar: cIn.topPressureBar + columnDeltaPBar,
    speciesKmolH: bottoms,
    q: 1.0,
    vaporFrac: 0,
    enthalpyKW: hS5,
  });

  const warnings: string[] = [];
  if (hydraulicRegime === 'jet_flooding') warnings.push('JET_FLOODING');
  if (hydraulicRegime === 'downcomer_flooding') warnings.push('DOWNCOMER_FLOODING');
  if (hydraulicRegime === 'weeping') warnings.push('WEEPING');
  if (vaporFrac > 0.005) warnings.push('FLASHING_FEED');
  if (xD < PLANT_SPEC.t101MinXd) warnings.push('LOW_DISTILLATE_PURITY');

  const pgRecoveryPct =
    feedSp.pg > 1e-6 ? (bottoms.pg / feedSp.pg) * 100 : 100;
  const poSlipOverheadKgH = overhead.po * PLANT_MW.po;

  return {
    s3: s3Updated,
    s4,
    s5,
    col: {
      stages: cIn.stages,
      feedStage: cIn.feedStage,
      topPressureBar: cIn.topPressureBar,
      bottomPressureBar: cIn.topPressureBar + columnDeltaPBar,
      columnDeltaPBar,
      feedFlowKmolH: fFeed,
      zFeedLight,
      qFeed,
      bubblePointFeedC: bubbleInfo.bubblePointC,
      alphaEff: bubbleInfo.alphaEff,
      D,
      B,
      xD,
      xB,
      refluxRatio,
      Vrect,
      Lrect,
      Vstrip,
      Lstrip,
      qcKW,
      qrKW,
      rectFloodFrac: rectHyd.jetFloodFrac,
      stripFloodFrac: stripHyd.jetFloodFrac,
      maxFloodFrac,
      downcomerBackupFrac: maxDowncomerBackupFrac,
      weepRatio: minWeepRatio,
      hydraulicRegime,
      stageProfiles: stages,
      pgRecoveryPct,
      poSlipOverheadKgH,
      warnings,
    },
  };
}

/** S-1, the fresh feed R-100's settings ask for (exact 4-species synthesis feed). */
export function plantFeedStream(r100: PlantInput['r100']): PlantStream {
  const feedProps = getReactionMixtureProperties(r100.feedTempC, 0);
  const mDotS1KgS = feedProps.rhoKgM3 * r100.feedFlowM3s;
  const mDotS1KgH = mDotS1KgS * 3600;
  const fPo1 = r100.feedConcMolM3 * r100.feedFlowM3s * 3.6;
  const mSolvKgH = Math.max(0, mDotS1KgH - fPo1 * PLANT_MW.po);
  const fMeoh1 = (0.36 * mSolvKgH) / PLANT_MW.meoh;
  const fH2o1 = (0.64 * mSolvKgH) / PLANT_MW.h2o;

  const hS1KW = mDotS1KgS * 2.95 * (r100.feedTempC - 20);
  return makeSpeciesStream({
    id: 'S-1',
    label: 'S-1 · Fresh PO/MeOH/H₂O Feed',
    phase: 'liquid',
    tempC: r100.feedTempC,
    pressureBar: 2.2,
    speciesKmolH: { po: fPo1, meoh: fMeoh1, h2o: fH2o1, pg: 0 },
    q: 1.0,
    vaporFrac: 0,
    enthalpyKW: hS1KW,
  });
}

/** Unit 1: R-100 jacketed CSTR on S-1 -> S-2 + S-VENT. `r100`'s feed settings must describe `s1`. */
export function solvePlantReactor(
  r100: PlantInput['r100'],
  s1: PlantStream,
): { r100Res: CstrResult; s2: PlantStream; sVent: PlantStream } {
  const r100Res = solveCstrSteadyState(r100);
  const { po: fPo1, meoh: fMeoh1, h2o: fH2o1 } = s1.speciesKmolH;
  const mDotS1KgS = s1.massFlowKgS;
  const hS1KW = s1.enthalpyKW;
  const xi = Math.min(r100Res.conversion * fPo1, fPo1, fH2o1);
  const preVent: PlantSpeciesMolar = {
    po: Math.max(0, fPo1 - xi),
    meoh: fMeoh1,
    h2o: Math.max(0, fH2o1 - xi),
    pg: xi,
  };

  let sVentSp: PlantSpeciesMolar = { po: 0, meoh: 0, h2o: 0, pg: 0 };
  if (r100Res.safety.psvVentKgS > 1e-6) {
    const targetVentKgH = Math.min(r100Res.safety.psvVentKgS, 0.35 * mDotS1KgS) * 3600;
    const weights: PlantSpeciesMolar = { po: 4.5, meoh: 2.2, h2o: 0.5, pg: 0.01 };
    const evalVentMass = (alpha: number) =>
      Math.min(0.85 * preVent.po, alpha * weights.po * preVent.po) * PLANT_MW.po +
      Math.min(0.85 * preVent.meoh, alpha * weights.meoh * preVent.meoh) * PLANT_MW.meoh +
      Math.min(0.85 * preVent.h2o, alpha * weights.h2o * preVent.h2o) * PLANT_MW.h2o +
      Math.min(0.85 * preVent.pg, alpha * weights.pg * preVent.pg) * PLANT_MW.pg;

    let lo = 0;
    let hi = 1.0;
    for (let it = 0; it < 30; it++) {
      const mid = 0.5 * (lo + hi);
      if (evalVentMass(mid) < targetVentKgH) lo = mid;
      else hi = mid;
    }
    const a = 0.5 * (lo + hi);
    sVentSp = {
      po: Math.min(0.85 * preVent.po, a * weights.po * preVent.po),
      meoh: Math.min(0.85 * preVent.meoh, a * weights.meoh * preVent.meoh),
      h2o: Math.min(0.85 * preVent.h2o, a * weights.h2o * preVent.h2o),
      pg: Math.min(0.85 * preVent.pg, a * weights.pg * preVent.pg),
    };
  }

  const s2Sp: PlantSpeciesMolar = {
    po: Math.max(0, preVent.po - sVentSp.po),
    meoh: Math.max(0, preVent.meoh - sVentSp.meoh),
    h2o: Math.max(0, preVent.h2o - sVentSp.h2o),
    pg: Math.max(0, preVent.pg - sVentSp.pg),
  };

  // Exact R-100 First Law conservation: H_S1 + Q_gen + Q_shaft === Q_jacket + H_S2 + H_SVent
  const hSVentKW = r100Res.safety.qEvapKW;
  const hS2KW =
    hS1KW + r100Res.qGenKW + r100Res.mixing.shaftPowerKW - r100Res.qJacketKW - hSVentKW;

  const sVent = makeSpeciesStream({
    id: 'S-VENT',
    label: 'S-VENT · PSV-100 Relief Vent',
    phase: 'vapor',
    tempC: r100Res.tempC,
    pressureBar: r100Res.safety.vesselPressureBar,
    speciesKmolH: sVentSp,
    q: 0,
    vaporFrac: 1,
    enthalpyKW: hSVentKW,
  });

  const s2 = makeSpeciesStream({
    id: 'S-2',
    label: 'S-2 · Hot Reactor Effluent',
    phase: r100Res.safety.boilIntensity > 0.08 ? 'two-phase' : 'liquid',
    tempC: r100Res.tempC,
    pressureBar: r100Res.safety.vesselPressureBar,
    speciesKmolH: s2Sp,
    q: 1.0,
    vaporFrac: 0,
    enthalpyKW: hS2KW,
  });

  return { r100Res, s2, sVent };
}

/** Unit 2: E-100 on S-2 -> S-3. `conversion` only sets the mixture's density, heat capacity and viscosity. */
export function solvePlantCooler(
  e100: PlantInput['e100'],
  s2: PlantStream,
  conversion: number,
): { e100Res: PlantExchangerResult; s3Pre: PlantStream } {
  const e100Res = solveCoupledExchanger(e100, s2, conversion);
  const hS3KW = s2.enthalpyKW - e100Res.dutyKW;
  const s3Pre = makeSpeciesStream({
    id: 'S-3',
    label: 'S-3 · Conditioned Column Feed',
    phase: 'liquid',
    tempC: e100Res.tHotOutC,
    pressureBar: Math.max(0.5, s2.pressureBar - e100Res.bellDelaware.deltaPShellKPa / 100),
    speciesKmolH: { ...s2.speciesKmolH },
    q: 1.0,
    vaporFrac: 0,
    enthalpyKW: hS3KW,
  });

  return { e100Res, s3Pre };
}

/** Unit 3: V-102 vacuum flash drum on S-3 -> S-6 vapour + the liquid that goes on to T-101. */
export function solvePlantDrum(
  v102In: PlantFlashInput,
  s3Pre: PlantStream,
): { v102Res: FlashResult | null; s6: PlantStream; columnFeedRaw: PlantStream } {
  let v102Res: FlashResult | null = null;
  let columnFeedRaw = s3Pre;
  let s6Sp: PlantSpeciesMolar = { po: 0, meoh: 0, h2o: 0, pg: 0 };
  let s6TempC = s3Pre.tempC;
  let s6PressureBar = v102In.drumPressureBar;
  let s6EnthalpyKW = 0;
  let s6VaporFrac = 1;
  if (v102In.inService) {
    v102Res = solveFlashForFeed(
      {
        ...BASELINE_FLASH_INPUT,
        drumPressureBar: v102In.drumPressureBar,
        vacuumOn: v102In.vacuumOn,
        levelSetPct: v102In.levelSetPct,
        demister: v102In.demister,
        inletDevice: v102In.inletDevice,
        foamingPct: v102In.foamingPct,
        drumDiameterM: PLANT_V102_DIAMETER_M,
        feedTempC: s3Pre.tempC,
      },
      s3Pre.speciesKmolH,
    );
    const core = v102Res.core;
    // Droplets that carry over leave with the vapour at the drum liquid's composition
    const coFrac = v102Res.liquidKgH > 1e-9 ? Math.min(0.5, v102Res.carryOverKgH / v102Res.liquidKgH) : 0;
    const carried: PlantSpeciesMolar = {
      po: core.liquid.po * coFrac,
      meoh: core.liquid.meoh * coFrac,
      h2o: core.liquid.h2o * coFrac,
      pg: core.liquid.pg * coFrac,
    };
    s6Sp = {
      po: core.vapour.po + carried.po,
      meoh: core.vapour.meoh + carried.meoh,
      h2o: core.vapour.h2o + carried.h2o,
      pg: core.vapour.pg + carried.pg,
    };
    const s7Sp: PlantSpeciesMolar = {
      po: Math.max(0, s3Pre.speciesKmolH.po - s6Sp.po),
      meoh: Math.max(0, s3Pre.speciesKmolH.meoh - s6Sp.meoh),
      h2o: Math.max(0, s3Pre.speciesKmolH.h2o - s6Sp.h2o),
      pg: Math.max(0, s3Pre.speciesKmolH.pg - s6Sp.pg),
    };
    s6TempC = core.tempC;
    s6PressureBar = v102Res.actualPressureBar;
    s6EnthalpyKW = speciesEnthalpyKW(core.vapour, core.tempC, true) + speciesEnthalpyKW(carried, core.tempC, false);
    const s6Total = s6Sp.po + s6Sp.meoh + s6Sp.h2o + s6Sp.pg;
    s6VaporFrac = s6Total > 1e-12 ? v102Res.vapourKmolH / s6Total : 1;
    // Adiabatic drum: whatever enthalpy the vapour takes, the liquid loses (exact First Law closure)
    columnFeedRaw = makeSpeciesStream({
      id: 'S-7',
      label: 'S-7 · V-102 Liquid to T-101 (P-101)',
      phase: 'liquid',
      tempC: core.tempC,
      pressureBar: P101_DISCHARGE_BAR,
      speciesKmolH: s7Sp,
      q: 1.0,
      vaporFrac: 0,
      enthalpyKW: s3Pre.enthalpyKW - s6EnthalpyKW,
    });
  }

  const s6 = makeSpeciesStream({
    id: 'S-6',
    label: 'S-6 · V-102 Flash Vapour to Vacuum Condenser',
    phase: s6VaporFrac < 0.999 ? 'two-phase' : 'vapor',
    tempC: s6TempC,
    pressureBar: s6PressureBar,
    speciesKmolH: s6Sp,
    q: 0,
    vaporFrac: s6VaporFrac,
    enthalpyKW: s6EnthalpyKW,
  });

  return { v102Res, s6, columnFeedRaw };
}

/** What the four units returned, before the plant is judged as a whole. */
export interface PlantUnitResults {
  s1: PlantStream;
  s2: PlantStream;
  sVent: PlantStream;
  /** S-3 as E-100 sent it. */
  s3Pre: PlantStream;
  s6: PlantStream;
  /** T-101's feed as it stands on the feed tray. */
  columnFeed: PlantStream;
  s4: PlantStream;
  s5: PlantStream;
  r100Res: CstrResult;
  e100Res: PlantExchangerResult;
  v102Res: FlashResult | null;
  t101Res: PlantColumnResult;
}

/** Balances, unit health, warnings and the cascade story, from the four units' own results. */
export function judgePlant(input: PlantInput, units: PlantUnitResults, t0: number): PlantResult {
  const { s1, s2, sVent, s3Pre, s6, columnFeed, s4, s5, r100Res, e100Res, v102Res, t101Res } = units;
  const v102In = input.v102 ?? BASELINE_V102_INPUT;
  const s3: PlantStream = v102In.inService ? s3Pre : columnFeed;
  const s7: PlantStream = v102In.inService
    ? columnFeed
    : { ...columnFeed, id: 'S-7', label: 'S-7 · T-101 Feed (V-102 bypassed)' };

  // ---- Plant-wide conservation residuals ----
  const massInKgH = s1.massFlowKgH;
  const massOutKgH = s4.massFlowKgH + s5.massFlowKgH + s6.massFlowKgH + sVent.massFlowKgH;
  const massBalanceErrRel = Math.abs(massInKgH - massOutKgH) / Math.max(1, massInKgH);

  const qPlantIn =
    s1.enthalpyKW + r100Res.qGenKW + r100Res.mixing.shaftPowerKW + t101Res.qrKW;
  const qPlantOut =
    r100Res.qJacketKW +
    e100Res.dutyKW +
    t101Res.qcKW +
    s4.enthalpyKW +
    s5.enthalpyKW +
    s6.enthalpyKW +
    sVent.enthalpyKW;
  const energyBalanceErrRel =
    Math.abs(qPlantIn - qPlantOut) / Math.max(1, Math.abs(qPlantIn));

  // ---- Unit health statuses & cross-unit cascade diagnostics ----
  let r100Status: PlantUnitStatus = 'in_spec';
  if (
    r100Res.safety.psvLiftFrac > 0.01 ||
    r100Res.tempC > 95 ||
    r100Res.conversion < 0.5
  ) {
    r100Status = 'alarm';
  } else if (
    r100Res.conversion < PLANT_SPEC.r100MinConv ||
    r100Res.tempC < PLANT_SPEC.r100MinTempC ||
    r100Res.tempC > PLANT_SPEC.r100MaxTempC ||
    r100Res.safety.vesselPressureBar > PLANT_SPEC.r100MaxPressureBar
  ) {
    r100Status = 'warning';
  }

  let e100Status: PlantUnitStatus = 'in_spec';
  if (e100Res.tHotOutC > PLANT_SPEC.e100MaxOutletTempC + 6 || s3.vaporFrac > 0.015) {
    e100Status = 'alarm';
  } else if (
    e100Res.tHotOutC > PLANT_SPEC.e100MaxOutletTempC ||
    e100Res.warnings.length > 0
  ) {
    e100Status = 'warning';
  }

  let t101Status: PlantUnitStatus = 'in_spec';
  if (
    t101Res.hydraulicRegime === 'jet_flooding' ||
    t101Res.hydraulicRegime === 'downcomer_flooding' ||
    t101Res.poSlipOverheadKgH > PLANT_SPEC.t101MaxPoSlipKgH * 2.5
  ) {
    t101Status = 'alarm';
  } else if (
    t101Res.hydraulicRegime === 'approaching_flood' ||
    t101Res.hydraulicRegime === 'weeping' ||
    t101Res.xD < PLANT_SPEC.t101MinXd ||
    t101Res.xB > PLANT_SPEC.t101MaxXb ||
    t101Res.poSlipOverheadKgH > PLANT_SPEC.t101MaxPoSlipKgH
  ) {
    t101Status = 'warning';
  }

  let v102Status: PlantUnitStatus = 'in_spec';
  if (v102Res) {
    if (v102Res.warnings.some((w) => w.severity === 'critical')) v102Status = 'alarm';
    else if (v102Res.warnings.some((w) => w.severity === 'warning')) v102Status = 'warning';
  }

  let overallStatus: PlantUnitStatus = 'in_spec';
  if (r100Status === 'alarm' || e100Status === 'alarm' || v102Status === 'alarm' || t101Status === 'alarm') {
    overallStatus = 'alarm';
  } else if (
    r100Status === 'warning' ||
    e100Status === 'warning' ||
    v102Status === 'warning' ||
    t101Status === 'warning'
  ) {
    overallStatus = 'warning';
  }

  const warnings: PlantWarningCode[] = [];
  const cascadeChain: string[] = [];

  if (r100Res.safety.psvLiftFrac > 0.01 || r100Res.tempC >= 95) {
    warnings.push('R100_RUNAWAY_RELIEF');
    cascadeChain.push(
      `R-100 runaway (${r100Res.tempC.toFixed(1)} °C, ${r100Res.safety.vesselPressureBar.toFixed(2)} bar) → S-2 hot surge overloads E-100 → S-3 enters at ${s3.tempC.toFixed(1)} °C`,
    );
  }
  if (r100Res.conversion < PLANT_SPEC.r100MinConv) {
    warnings.push('R100_WASHOUT_PO_SLIP');
    cascadeChain.push(
      `R-100 conversion collapsed (${(r100Res.conversion * 100).toFixed(1)}%) → unreacted PO slips via S-2/S-3 (${t101Res.poSlipOverheadKgH.toFixed(0)} kg/h into T-101 overhead)`,
    );
  }
  if (e100Res.tHotOutC > PLANT_SPEC.e100MaxOutletTempC) {
    warnings.push('E100_FOULING_OVERHEAT');
  }
  if (e100Res.flowArrangement === 'co-current') {
    warnings.push('E100_COCURRENT_PINCH');
  }
  if (s3.vaporFrac > 0.005) {
    warnings.push('S3_FLASH_VAPOR');
    cascadeChain.push(
      `E-100 undercooling (${s3.tempC.toFixed(1)} °C > T_bub ${t101Res.bubblePointFeedC.toFixed(1)} °C) flashes ${(s3.vaporFrac * 100).toFixed(1)}% vapor in S-3 → T-101 vapor surge`,
    );
  }
  if (t101Res.hydraulicRegime === 'jet_flooding') {
    warnings.push('T101_JET_FLOODING');
    cascadeChain.push(
      `T-101 rectifying/stripping tray load reached ${(t101Res.maxFloodFrac * 100).toFixed(0)}% jet flooding`,
    );
  } else if (t101Res.hydraulicRegime === 'downcomer_flooding') {
    warnings.push('T101_DOWNCOMER_FLOOD');
  } else if (t101Res.hydraulicRegime === 'weeping') {
    warnings.push('T101_WEEPING');
  }
  if (v102Res) {
    const codes = new Set(v102Res.warnings.map((w) => w.code));
    if (codes.has('VACUUM_LOST')) {
      warnings.push('V102_VACUUM_LOST');
      cascadeChain.push(
        `V-102 vacuum lost → drum floats to ${v102Res.actualPressureBar.toFixed(2)} bar and stops flashing → ${v102Res.poToColumnKgH.toFixed(0)} kg/h PO goes on to T-101 (${t101Res.poSlipOverheadKgH.toFixed(0)} kg/h in its overhead)`,
      );
    } else if (codes.has('PO_SLIP')) {
      warnings.push('V102_PO_SLIP');
    }
    if (codes.has('CARRY_OVER') || codes.has('FROTH_HIGH')) {
      warnings.push('V102_CARRY_OVER');
      cascadeChain.push(
        `V-102 carry-over: ${v102Res.carryOverKgH.toFixed(1)} kg/h of liquid leaves in S-6 with ${v102Res.pgLossKgH.toFixed(1)} kg/h of PG product`,
      );
    }
    if (codes.has('VAPOUR_OVERLOAD') && v102Res.loadFrac > 1) warnings.push('V102_VAPOUR_OVERLOAD');
    if (codes.has('NPSH_LOW')) {
      warnings.push('V102_NPSH_LOW');
      cascadeChain.push(
        `V-102 liquid is at its boiling point → P-101 has only ${v102Res.npshaM.toFixed(2)} m NPSHa against ${v102Res.npshrM.toFixed(2)} m required`,
      );
    }
  }
  if (t101Res.xB > PLANT_SPEC.t101MaxXb || t101Res.xD < PLANT_SPEC.t101MinXd) {
    warnings.push('PG_PURITY_DROP');
  }

  const pgProdKgH = s5.speciesKmolH.pg * PLANT_MW.pg;
  const pgPurityMassFrac = pgProdKgH / Math.max(1e-9, s5.massFlowKgH);

  const res: PlantResult = {
    inputs: input,
    streams: { s1, s2, s3, s4, s5, s6, s7, sVent },
    r100: r100Res,
    e100: e100Res,
    v102: v102Res,
    t101: t101Res,
    unitStatus: { r100: r100Status, e100: e100Status, v102: v102Status, t101: t101Status },
    overallStatus,
    warnings,
    cascadeChain,
    pgProdKgH,
    pgPurityMassFrac,
    massBalanceErrRel,
    energyBalanceErrRel,
    solveTimeMs: Math.max(0.01, performance.now() - t0),
  };
  return res;
}

export function solvePlant(rawInput: PlantInput): PlantResult {
  const input = PlantInputSchema.parse(rawInput);
  const key = inputCacheKey(input);
  const cached = SOLVER_CACHE.get(key);
  if (cached) {
    return { ...cached, solveTimeMs: 0.01 };
  }

  const t0 = performance.now();
  const s1 = plantFeedStream(input.r100);
  const { r100Res, s2, sVent } = solvePlantReactor(input.r100, s1);
  const { e100Res, s3Pre } = solvePlantCooler(input.e100, s2, r100Res.conversion);
  const { v102Res, s6, columnFeedRaw } = solvePlantDrum(input.v102 ?? BASELINE_V102_INPUT, s3Pre);
  const { s3: columnFeed, s4, s5, col: t101Res } = solveCoupledColumn(input.t101, columnFeedRaw, r100Res.conversion);
  const res = judgePlant(input, { s1, s2, sVent, s3Pre, s6, columnFeed, s4, s5, r100Res, e100Res, v102Res, t101Res }, t0);

  if (SOLVER_CACHE.size >= MAX_CACHE) {
    const firstKey = SOLVER_CACHE.keys().next().value;
    if (firstKey !== undefined) SOLVER_CACHE.delete(firstKey);
  }
  SOLVER_CACHE.set(key, res);
  return res;
}

export function resultToPlant3dStates(
  res: PlantResult,
  focusedUnit: PlantFocusId = 'overview',
): PlantBay3dState {
  const cstrState = resultToCstr3dState(res.r100);
  const hx = res.e100;
  const maxFlux = hx.axialProfile.reduce((m, n) => Math.max(m, n.localFluxKWm2), 1);

  const hxState: HeatExchanger3dState = {
    tHotInC: hx.tHotInC,
    tHotOutC: hx.tHotOutC,
    tColdInC: hx.tColdInC,
    tColdOutC: hx.tColdOutC,
    dutyMW: hx.dutyMW,
    uOverall: hx.uOverallWm2K,
    foulingFactor: res.inputs.e100.foulingFactor,
    foulingSharePct: hx.resistances.foulingPct,
    baffleCount: res.inputs.e100.baffleCount,
    baffleCutPct: res.inputs.e100.baffleCutPct,
    pluggedTubePct: res.inputs.e100.pluggedTubePct,
    flowArrangement: res.inputs.e100.flowArrangement,
    tubePasses: hx.effectivePasses,
    vShellMs: hx.bellDelaware.vShellMs,
    vTubeMs: hx.tubeSide.vTubeMs,
    deltaPShellKPa: hx.bellDelaware.deltaPShellKPa,
    deltaPTubeKPa: hx.tubeSide.deltaPTubeKPa,
    bypassFraction: hx.bellDelaware.bypassFraction,
    axialTempsHot: hx.axialProfile.map((n) => n.tHotC),
    axialTempsCold: hx.axialProfile.map((n) => n.tColdC),
    axialFluxNorm: hx.axialProfile.map((n) =>
      clamp(n.localFluxKWm2 / maxFlux, 0.05, 1),
    ),
    warnings: hx.warnings,
  };

  const col = res.t101;
  const distillState: Distill3dState = {
    stages: col.stages,
    feedStage: col.feedStage,
    reflux: col.refluxRatio,
    rmin: Math.max(0.4, col.refluxRatio * 0.55),
    pinched: false,
    xD: col.xD,
    xB: col.xB,
    V: col.Vrect,
    L: col.Lrect,
    Vbar: col.Vstrip,
    Lbar: col.Lstrip,
    QcMW: col.qcKW / 1000,
    QrMW: col.qrKW / 1000,
    stageX: col.stageProfiles.map((s) => s.xLight),
    stageY: col.stageProfiles.map((s) => s.yLight),
    stageTempC: col.stageProfiles.map((s) => s.tempC),
    heaterTC: res.streams.s7.tempC,
    feedBenzene: col.zFeedLight,
    topPressureBar: col.topPressureBar,
    columnDeltaPBar: col.columnDeltaPBar,
    q: col.qFeed,
    floodFrac: col.maxFloodFrac,
    downcomerBackupFrac: col.downcomerBackupFrac,
    weepRatio: col.weepRatio,
    hydraulicRegime: col.hydraulicRegime,
  };

  return {
    focusedUnit,
    cstrState,
    hxState,
    distillState,
    s2TempC: res.streams.s2.tempC,
    s2MassFlowKgS: res.streams.s2.massFlowKgS,
    s2Alarm: res.unitStatus.r100 !== 'in_spec',
    s3TempC: res.streams.s3.tempC,
    s3MassFlowKgS: res.streams.s3.massFlowKgS,
    s3VaporFrac: res.streams.s3.vaporFrac,
    s3Alarm: res.streams.s3.vaporFrac > 0.005 || res.unitStatus.e100 !== 'in_spec',
    pumpState: pumpStateForPlantFeed(res.inputs.r100.feedFlowM3s * 3600, res.inputs.r100.feedTempC),
    r100Status: res.unitStatus.r100,
    e100Status: res.unitStatus.e100,
    t101Status: res.unitStatus.t101,
    flashState: res.v102 ? resultToFlash3dState(res.v102, true) : bypassedFlash3dState(),
    v102Status: res.unitStatus.v102,
    flows: plantFlows(res),
  };
}
