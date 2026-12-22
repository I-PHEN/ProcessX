import { I, RG, SP } from '@/lib/distillation/thermo/species';
import { prZBinary } from '@/lib/distillation/thermo/pr';
import {
  DEFAULT_TRAY_DESIGN,
  type DistillationInput,
  type HydraulicRegime,
  type HydraulicsSummary,
  type SectionHydraulics,
  type TrayDesignInput,
} from './schema';

export const G_ACCEL = 9.80665;
export const HOLE_DIAMETER_M = 0.005;
export const DOWNCOMER_AREA_FRAC = 0.12;
export const WEIR_LENGTH_RATIO = 0.769;
export const AERATION_BETA = 0.55;
export const DOWNCOMER_FROTH_PHI = 0.55;

// Normal boiling points (K) at 1 atm
const TB_C6H6 = 353.24;
const TB_C7H8 = 383.78;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function resolveTrayDesign(input: Partial<TrayDesignInput>): TrayDesignInput {
  return {
    columnDiameterM: clamp(
      input.columnDiameterM ?? DEFAULT_TRAY_DESIGN.columnDiameterM,
      0.8,
      6.0,
    ),
    traySpacingM: clamp(input.traySpacingM ?? DEFAULT_TRAY_DESIGN.traySpacingM, 0.2, 0.9),
    weirHeightM: clamp(input.weirHeightM ?? DEFAULT_TRAY_DESIGN.weirHeightM, 0.015, 0.12),
    holeAreaFrac: clamp(input.holeAreaFrac ?? DEFAULT_TRAY_DESIGN.holeAreaFrac, 0.04, 0.18),
  };
}

export interface TrayGeometry {
  columnDiameterM: number;
  traySpacingM: number;
  weirHeightM: number;
  holeAreaFrac: number;
  holeDiameterM: number;
  downcomerAreaFrac: number;
  totalAreaM2: number;
  downcomerAreaM2: number;
  netAreaM2: number;
  activeAreaM2: number;
  holeAreaM2: number;
  weirLengthM: number;
  apronClearanceM: number;
  apronAreaM2: number;
}

export function computeGeometry(design: TrayDesignInput): TrayGeometry {
  const totalAreaM2 = (Math.PI * design.columnDiameterM * design.columnDiameterM) / 4;
  const downcomerAreaM2 = DOWNCOMER_AREA_FRAC * totalAreaM2;
  const netAreaM2 = totalAreaM2 - downcomerAreaM2;
  const activeAreaM2 = totalAreaM2 - 2 * downcomerAreaM2;
  const holeAreaM2 = design.holeAreaFrac * activeAreaM2;
  const weirLengthM = WEIR_LENGTH_RATIO * design.columnDiameterM;
  // Fixed downcomer apron skirt clearance (40 mm, 10 mm seal below baseline 50 mm weir)
  const apronClearanceM = 0.04;
  const apronAreaM2 = weirLengthM * apronClearanceM;

  return {
    columnDiameterM: design.columnDiameterM,
    traySpacingM: design.traySpacingM,
    weirHeightM: design.weirHeightM,
    holeAreaFrac: design.holeAreaFrac,
    holeDiameterM: HOLE_DIAMETER_M,
    downcomerAreaFrac: DOWNCOMER_AREA_FRAC,
    totalAreaM2,
    downcomerAreaM2,
    netAreaM2,
    activeAreaM2,
    holeAreaM2,
    weirLengthM,
    apronClearanceM,
    apronAreaM2,
  };
}

export interface BinaryFluidProperties {
  rhoV: number;
  rhoL: number;
  sigmaNm: number;
  Zv: number;
  mv: number;
  ml: number;
}

export function computeFluidProperties(
  xLight: number,
  yLight: number,
  tempK: number,
  pressurePa: number,
): BinaryFluidProperties {
  const xL = clamp(xLight, 0, 1);
  const yL = clamp(yLight, 0, 1);
  const T = Math.max(220, tempK);
  const P = Math.max(1e4, pressurePa);
  const sB = SP.C6H6;
  const sT = SP.C7H8;

  const Zv = Math.max(0.2, prZBinary(I.C6H6, I.C7H8, yL, T, P, 'vapor'));
  const mv = yL * sB.mw + (1 - yL) * sT.mw;
  const rhoV = (P * (mv / 1000)) / (Zv * RG * T);

  const rackettVolume = (tc: number, pc: number, omega: number) => {
    const zra = 0.29056 - 0.08775 * omega;
    const Tr = clamp(T / tc, 0.25, 0.95);
    return ((RG * tc) / pc) * Math.pow(zra, 1 + Math.pow(1 - Tr, 2 / 7));
  };
  const vMix =
    xL * rackettVolume(sB.tc, sB.pc, sB.omega) +
    (1 - xL) * rackettVolume(sT.tc, sT.pc, sT.omega);
  const ml = xL * sB.mw + (1 - xL) * sT.mw;
  const rhoL = Math.max(rhoV + 50, ml / 1000 / Math.max(1e-6, vMix));

  const brockBirdSigma = (tc: number, pc: number, tb: number) => {
    const Tbr = tb / tc;
    const PcBar = pc / 1e5;
    const Q = 0.1196 * (1 + (Tbr * Math.log(PcBar / 1.01325)) / (1 - Tbr)) - 0.279;
    const Tr = clamp(T / tc, 0.25, 0.96);
    return 1e-3 * Math.pow(PcBar, 2 / 3) * Math.pow(tc, 1 / 3) * Q * Math.pow(1 - Tr, 11 / 9);
  };
  const sigmaNm = clamp(
    xL * brockBirdSigma(sB.tc, sB.pc, TB_C6H6) +
      (1 - xL) * brockBirdSigma(sT.tc, sT.pc, TB_C7H8),
    0.004,
    0.08,
  );

  return { rhoV, rhoL, sigmaNm, Zv, mv, ml };
}

/**
 * Algebraic curve fit to Fair (1961) / Kister Fig 6.2 Souders–Brown capacity
 * parameter Csb,20 (m/s at sigma = 0.020 N/m) for sieve trays.
 */
export function fairCsb20(flv: number, traySpacingM: number): number {
  const flvClamped = clamp(flv, 0.01, 1.0);
  const tsClamped = clamp(traySpacingM, 0.15, 0.95);
  const base60 = 0.122 / (1 + 3.15 * Math.pow(flvClamped, 0.9));
  return base60 * Math.pow(tsClamped / 0.6, 0.65);
}

function evaluateCoreFromProps(args: {
  vaporFlowKmolH: number;
  liquidFlowKmolH: number;
  rhoV: number;
  rhoL: number;
  sigmaNm: number;
  mv: number;
  ml: number;
  geom: TrayGeometry;
}) {
  const { vaporFlowKmolH, liquidFlowKmolH, rhoV, rhoL, sigmaNm, mv, ml, geom } = args;
  const Wv = (Math.max(0, vaporFlowKmolH) * mv) / 3600;
  const Wl = (Math.max(0, liquidFlowKmolH) * ml) / 3600;
  const Qv = Wv / rhoV;
  const Ql = Wl / rhoL;

  const flowParameterFlv = (Wl / Math.max(1e-9, Wv)) * Math.sqrt(rhoV / rhoL);
  const fhaFactor =
    geom.holeAreaFrac >= 0.1 ? 1.0 : Math.max(0.7, 5 * geom.holeAreaFrac + 0.5);
  const csbMs =
    fairCsb20(flowParameterFlv, geom.traySpacingM) *
    Math.pow(sigmaNm / 0.02, 0.2) *
    fhaFactor;

  const floodVelocityMs = csbMs * Math.sqrt(Math.max(1, rhoL - rhoV) / rhoV);
  const netVelocityMs = Qv / geom.netAreaM2;
  const jetFloodFrac = netVelocityMs / Math.max(1e-6, floodVelocityMs);

  const weirCrestM = 0.75 * Math.pow(Math.max(0, Ql) / geom.weirLengthM, 2 / 3);
  const clearLiquidM = AERATION_BETA * (geom.weirHeightM + weirCrestM);

  const holeVelocityMs = Qv / geom.holeAreaM2;
  const c0 = clamp(0.68 + 0.8 * geom.holeAreaFrac, 0.7, 0.84);
  const dryDropM =
    (1 / (c0 * c0)) * (rhoV / rhoL) * ((holeVelocityMs * holeVelocityMs) / (2 * G_ACCEL));
  const totalHeadM = dryDropM + clearLiquidM;
  const trayDeltaPBar = (rhoL * G_ACCEL * totalHeadM) / 1e5;

  const downcomerLossM = 0.165 * Math.pow(Math.max(0, Ql) / geom.apronAreaM2, 2);
  const downcomerBackupM = clearLiquidM + totalHeadM + downcomerLossM;
  const downcomerBackupFrac =
    downcomerBackupM / (DOWNCOMER_FROTH_PHI * (geom.traySpacingM + geom.weirHeightM));

  // Eduljee minimum hole vapor velocity for sieve tray weeping
  const depthMm = Math.max(10, (geom.weirHeightM + weirCrestM) * 1000);
  const K2 = clamp(30.8 + 1.9 * Math.log(depthMm / 60), 26, 33);
  const minHoleVelocityMs = Math.max(
    1.0,
    (K2 - 0.9 * (25.4 - geom.holeDiameterM * 1000)) / Math.sqrt(rhoV),
  );
  const weepRatio = minHoleVelocityMs / Math.max(1e-6, holeVelocityMs);

  // Coupled Murphree efficiency: Colburn entrainment + weeping bypass penalties
  const floodMax = Math.max(jetFloodFrac, downcomerBackupFrac);
  let entrainmentPsi = 0;
  let eaFlood = 1.0;
  if (floodMax > 0.8) {
    const sf = floodMax - 0.8;
    const flvFactor = Math.pow(0.05 / Math.max(0.02, flowParameterFlv), 0.2);
    entrainmentPsi = Math.min(0.85, 0.36 * flvFactor * Math.pow(sf / 0.2, 1.75));
    const eColburn = 1 / (1 + entrainmentPsi / Math.max(1e-6, 1 - entrainmentPsi));
    const floodCollapse = floodMax > 1.0 ? Math.exp(-3.2 * (floodMax - 1.0)) : 1.0;
    eaFlood = Math.max(0.15, eColburn * floodCollapse);
  }

  let eaWeep = 1.0;
  if (weepRatio > 1.0) {
    eaWeep = Math.max(0.18, 1 / (1 + 1.8 * Math.pow(weepRatio - 1.0, 1.35)));
  }

  const stageEfficiency = Math.max(0.15, eaFlood * eaWeep);

  return {
    flowParameterFlv,
    csbMs,
    floodVelocityMs,
    netVelocityMs,
    holeVelocityMs,
    minHoleVelocityMs,
    jetFloodFrac,
    weirCrestM,
    clearLiquidM,
    dryDropM,
    totalHeadM,
    trayDeltaPBar,
    downcomerLossM,
    downcomerBackupM,
    downcomerBackupFrac,
    weepRatio,
    entrainmentPsi,
    stageEfficiency,
  };
}

export function evaluateSectionHydraulics(args: {
  section: 'rectifying' | 'stripping';
  vaporFlowKmolH: number;
  liquidFlowKmolH: number;
  xLight: number;
  yLight: number;
  tempK: number;
  pressurePa: number;
  geom: TrayGeometry;
}): SectionHydraulics {
  const props = computeFluidProperties(
    args.xLight,
    args.yLight,
    args.tempK,
    args.pressurePa,
  );
  const core = evaluateCoreFromProps({
    vaporFlowKmolH: args.vaporFlowKmolH,
    liquidFlowKmolH: args.liquidFlowKmolH,
    rhoV: props.rhoV,
    rhoL: props.rhoL,
    sigmaNm: props.sigmaNm,
    mv: props.mv,
    ml: props.ml,
    geom: args.geom,
  });

  return {
    section: args.section,
    vaporFlowKmolH: args.vaporFlowKmolH,
    liquidFlowKmolH: args.liquidFlowKmolH,
    rhoV: props.rhoV,
    rhoL: props.rhoL,
    sigmaNm: props.sigmaNm,
    ...core,
  };
}

export function solveColumnHydraulics(args: {
  input: DistillationInput;
  stages: number;
  feedStage: number;
  V: number;
  L: number;
  Vbar: number;
  Lbar: number;
  rectSample: { x: number; y: number; tempK: number; pressurePa: number };
  stripSample: { x: number; y: number; tempK: number; pressurePa: number };
}): HydraulicsSummary {
  const design = resolveTrayDesign(args.input);
  const geom = computeGeometry(design);

  const rect = evaluateSectionHydraulics({
    section: 'rectifying',
    vaporFlowKmolH: args.V,
    liquidFlowKmolH: args.L,
    xLight: args.rectSample.x,
    yLight: args.rectSample.y,
    tempK: args.rectSample.tempK,
    pressurePa: args.rectSample.pressurePa,
    geom,
  });

  const strip = evaluateSectionHydraulics({
    section: 'stripping',
    vaporFlowKmolH: args.Vbar,
    liquidFlowKmolH: args.Lbar,
    xLight: args.stripSample.x,
    yLight: args.stripSample.y,
    tempK: args.stripSample.tempK,
    pressurePa: args.stripSample.pressurePa,
    geom,
  });

  const nRectTrays = Math.max(1, args.feedStage - 1);
  const nStripTrays = Math.max(1, args.stages - args.feedStage);
  const totalTrays = Math.max(1, args.stages - 1);

  const columnDeltaPBar = Math.max(
    0.005,
    nRectTrays * rect.trayDeltaPBar + nStripTrays * strip.trayDeltaPBar,
  );
  const effectiveEfficiency =
    (nRectTrays * rect.stageEfficiency + nStripTrays * strip.stageEfficiency) / totalTrays;
  const efficiencyDegraded =
    rect.stageEfficiency < 0.999 || strip.stageEfficiency < 0.999;

  const maxJetFloodFrac = Math.max(rect.jetFloodFrac, strip.jetFloodFrac);
  const maxDowncomerBackupFrac = Math.max(
    rect.downcomerBackupFrac,
    strip.downcomerBackupFrac,
  );
  const maxWeepRatio = Math.max(rect.weepRatio, strip.weepRatio);

  const rectSeverity = Math.max(rect.jetFloodFrac, rect.downcomerBackupFrac, rect.weepRatio);
  const stripSeverity = Math.max(
    strip.jetFloodFrac,
    strip.downcomerBackupFrac,
    strip.weepRatio,
  );
  const governingSection: 'rectifying' | 'stripping' =
    stripSeverity >= rectSeverity ? 'stripping' : 'rectifying';

  let regime: HydraulicRegime = 'normal';
  let regimeLabel = 'SAFE WINDOW';

  if (maxJetFloodFrac >= 1.0) {
    regime = 'flooding';
    regimeLabel = 'JET FLOODING';
  } else if (maxDowncomerBackupFrac >= 1.0) {
    regime = 'downcomer_flood';
    regimeLabel = 'DC FLOOD';
  } else if (maxWeepRatio >= 1.35) {
    regime = 'dumping';
    regimeLabel = 'DUMPING';
  } else if (maxWeepRatio > 1.0) {
    regime = 'weeping';
    regimeLabel = 'WEEPING';
  } else if (Math.max(maxJetFloodFrac, maxDowncomerBackupFrac) >= 0.8) {
    regime = 'near_flood';
    regimeLabel = 'NEAR FLOOD';
  }

  return {
    design: {
      columnDiameterM: geom.columnDiameterM,
      traySpacingM: geom.traySpacingM,
      weirHeightM: geom.weirHeightM,
      holeAreaFrac: geom.holeAreaFrac,
      holeDiameterM: geom.holeDiameterM,
      downcomerAreaFrac: geom.downcomerAreaFrac,
      totalAreaM2: geom.totalAreaM2,
      activeAreaM2: geom.activeAreaM2,
      netAreaM2: geom.netAreaM2,
      holeAreaM2: geom.holeAreaM2,
      weirLengthM: geom.weirLengthM,
    },
    rectifying: rect,
    stripping: strip,
    maxJetFloodFrac,
    maxDowncomerBackupFrac,
    maxWeepRatio,
    governingSection,
    columnDeltaPBar,
    effectiveEfficiency,
    efficiencyDegraded,
    regime,
    regimeLabel,
  };
}

export function buildInfeasibleHydraulics(input: DistillationInput): HydraulicsSummary {
  const design = resolveTrayDesign(input);
  const geom = computeGeometry(design);
  const emptySection = (section: 'rectifying' | 'stripping'): SectionHydraulics => ({
    section,
    vaporFlowKmolH: 0,
    liquidFlowKmolH: 0,
    rhoV: 3.8,
    rhoL: 770,
    sigmaNm: 0.018,
    flowParameterFlv: 0,
    csbMs: 0,
    floodVelocityMs: 0,
    netVelocityMs: 0,
    holeVelocityMs: 0,
    minHoleVelocityMs: 0,
    jetFloodFrac: 0,
    weirCrestM: 0,
    clearLiquidM: 0,
    dryDropM: 0,
    totalHeadM: 0,
    trayDeltaPBar: 0,
    downcomerLossM: 0,
    downcomerBackupM: 0,
    downcomerBackupFrac: 0,
    weepRatio: 0,
    entrainmentPsi: 0,
    stageEfficiency: 0,
  });

  return {
    design: {
      columnDiameterM: geom.columnDiameterM,
      traySpacingM: geom.traySpacingM,
      weirHeightM: geom.weirHeightM,
      holeAreaFrac: geom.holeAreaFrac,
      holeDiameterM: geom.holeDiameterM,
      downcomerAreaFrac: geom.downcomerAreaFrac,
      totalAreaM2: geom.totalAreaM2,
      activeAreaM2: geom.activeAreaM2,
      netAreaM2: geom.netAreaM2,
      holeAreaM2: geom.holeAreaM2,
      weirLengthM: geom.weirLengthM,
    },
    rectifying: emptySection('rectifying'),
    stripping: emptySection('stripping'),
    maxJetFloodFrac: 0,
    maxDowncomerBackupFrac: 0,
    maxWeepRatio: 0,
    governingSection: 'stripping',
    columnDeltaPBar: 0.15,
    effectiveEfficiency: 0,
    efficiencyDegraded: false,
    regime: 'infeasible',
    regimeLabel: 'INFEASIBLE',
  };
}

export interface HydraulicWindowPoint {
  L: number;
  V: number;
}

export interface HydraulicWindowCurves {
  maxL: number;
  maxV: number;
  rectPoint: HydraulicWindowPoint;
  stripPoint: HydraulicWindowPoint;
  jetFlood100: HydraulicWindowPoint[];
  jetFlood85: HydraulicWindowPoint[];
  dcBackup100: HydraulicWindowPoint[];
  weepLimit: HydraulicWindowPoint[];
  safePolygon: HydraulicWindowPoint[];
  marginPolygon: HydraulicWindowPoint[];
}

export function buildHydraulicWindowCurves(
  hydraulics: HydraulicsSummary,
): HydraulicWindowCurves {
  const geom = computeGeometry({
    columnDiameterM: hydraulics.design.columnDiameterM,
    traySpacingM: hydraulics.design.traySpacingM,
    weirHeightM: hydraulics.design.weirHeightM,
    holeAreaFrac: hydraulics.design.holeAreaFrac,
  });

  const gov =
    hydraulics.governingSection === 'rectifying'
      ? hydraulics.rectifying
      : hydraulics.stripping;

  const rhoV = Math.max(0.5, gov.rhoV);
  const rhoL = Math.max(rhoV + 50, gov.rhoL);
  const sigmaNm = Math.max(0.004, gov.sigmaNm);

  let mv = 84;
  let ml = 86;
  if (gov.vaporFlowKmolH > 1e-3 && gov.liquidFlowKmolH > 1e-3) {
    mv = clamp(
      (gov.netVelocityMs * geom.netAreaM2 * rhoV * 3600) / gov.vaporFlowKmolH,
      78,
      93,
    );
    ml = clamp(
      (gov.flowParameterFlv * gov.vaporFlowKmolH * mv) /
        (gov.liquidFlowKmolH * Math.sqrt(rhoV / rhoL)),
      78,
      93,
    );
  }

  const fhaFactor =
    geom.holeAreaFrac >= 0.1 ? 1.0 : Math.max(0.7, 5 * geom.holeAreaFrac + 0.5);
  const sigmaFactor = Math.pow(sigmaNm / 0.02, 0.2);
  const buoyRoot = Math.sqrt(Math.max(1, rhoL - rhoV) / rhoV);
  const c0 = clamp(0.68 + 0.8 * geom.holeAreaFrac, 0.7, 0.84);

  const solveJetVAtL = (L_kmolh: number, floodTarget: number): number => {
    const Wl = (Math.max(0, L_kmolh) * ml) / 3600;
    let V = Math.max(80, 0.7 * L_kmolh);
    for (let it = 0; it < 10; it++) {
      const Wv = Math.max(1e-6, (V * mv) / 3600);
      const flv = (Wl / Wv) * Math.sqrt(rhoV / rhoL);
      const csb = fairCsb20(flv, geom.traySpacingM) * sigmaFactor * fhaFactor;
      const uf = csb * buoyRoot;
      const qvTarget = floodTarget * uf * geom.netAreaM2;
      V = (qvTarget * rhoV * 3600) / mv;
    }
    return Math.max(0, V);
  };

  const evalDcLimitVAtL = (L_kmolh: number): number | null => {
    const Wl = (Math.max(0, L_kmolh) * ml) / 3600;
    const Ql = Wl / rhoL;
    const how = 0.75 * Math.pow(Ql / geom.weirLengthM, 2 / 3);
    const hcl = AERATION_BETA * (geom.weirHeightM + how);
    const hdc = 0.165 * Math.pow(Ql / geom.apronAreaM2, 2);
    const maxFrothM = DOWNCOMER_FROTH_PHI * (geom.traySpacingM + geom.weirHeightM);
    const hdMax = maxFrothM - 2 * hcl - hdc;
    if (hdMax <= 0) return null;
    const uhMax = Math.sqrt((hdMax * 2 * G_ACCEL * rhoL) / rhoV) * c0;
    const QvMax = uhMax * geom.holeAreaM2;
    return (QvMax * rhoV * 3600) / mv;
  };

  const evalWeepVAtL = (L_kmolh: number): number => {
    const Wl = (Math.max(0, L_kmolh) * ml) / 3600;
    const Ql = Wl / rhoL;
    const how = 0.75 * Math.pow(Ql / geom.weirLengthM, 2 / 3);
    const depthMm = Math.max(10, (geom.weirHeightM + how) * 1000);
    const K2 = clamp(30.8 + 1.9 * Math.log(depthMm / 60), 26, 33);
    const uhMin = Math.max(
      1.0,
      (K2 - 0.9 * (25.4 - geom.holeDiameterM * 1000)) / Math.sqrt(rhoV),
    );
    return (uhMin * geom.holeAreaM2 * rhoV * 3600) / mv;
  };

  // Find downcomer wall where dcBackup100 drops to 0
  let dcWallL = 4000;
  for (let probeL = 200; probeL <= 9000; probeL += 100) {
    if (evalDcLimitVAtL(probeL) === null) {
      dcWallL = probeL;
      break;
    }
  }

  const vPeakFlood = solveJetVAtL(20, 1.0);
  const rectPoint: HydraulicWindowPoint = {
    L: hydraulics.rectifying.liquidFlowKmolH,
    V: hydraulics.rectifying.vaporFlowKmolH,
  };
  const stripPoint: HydraulicWindowPoint = {
    L: hydraulics.stripping.liquidFlowKmolH,
    V: hydraulics.stripping.vaporFlowKmolH,
  };

  const maxL = Math.max(
    dcWallL * 1.12,
    rectPoint.L * 1.15,
    stripPoint.L * 1.15,
    1400,
  );
  const maxV = Math.max(
    vPeakFlood * 1.15,
    rectPoint.V * 1.15,
    stripPoint.V * 1.15,
    1200,
  );

  const N_PTS = 28;
  const jetFlood100: HydraulicWindowPoint[] = [];
  const jetFlood85: HydraulicWindowPoint[] = [];
  const dcBackup100: HydraulicWindowPoint[] = [];
  const weepLimit: HydraulicWindowPoint[] = [];

  for (let i = 0; i <= N_PTS; i++) {
    const L = (i / N_PTS) * maxL;
    jetFlood100.push({ L, V: solveJetVAtL(L, 1.0) });
    jetFlood85.push({ L, V: solveJetVAtL(L, 0.85) });
    weepLimit.push({ L, V: evalWeepVAtL(L) });

    const dcV = evalDcLimitVAtL(L);
    if (dcV !== null) {
      dcBackup100.push({ L, V: dcV });
    } else if (dcBackup100.length > 0 && dcBackup100[dcBackup100.length - 1].V > 0) {
      dcBackup100.push({ L, V: 0 });
    }
  }

  // Construct safe polygon (below min(jetFlood85, dcBackup100) and above weepLimit)
  const safeTop: HydraulicWindowPoint[] = [];
  const safeBot: HydraulicWindowPoint[] = [];
  const marginTop: HydraulicWindowPoint[] = [];
  const marginBot: HydraulicWindowPoint[] = [];

  for (let i = 0; i <= N_PTS; i++) {
    const L = (i / N_PTS) * maxL;
    const j85 = jetFlood85[i].V;
    const j100 = jetFlood100[i].V;
    const dcV = evalDcLimitVAtL(L) ?? 0;
    const wV = weepLimit[i].V;

    const upper85 = Math.min(j85, dcV);
    const upper100 = Math.min(j100, dcV);

    if (upper85 > wV) {
      safeTop.push({ L, V: upper85 });
      safeBot.push({ L, V: wV });
    }
    if (upper100 > Math.max(wV, upper85)) {
      marginTop.push({ L, V: upper100 });
      marginBot.push({ L, V: Math.max(wV, upper85) });
    }
  }

  const safePolygon =
    safeTop.length >= 2 ? [...safeTop, ...safeBot.reverse()] : [];
  const marginPolygon =
    marginTop.length >= 2 ? [...marginTop, ...marginBot.reverse()] : [];

  return {
    maxL,
    maxV,
    rectPoint,
    stripPoint,
    jetFlood100,
    jetFlood85,
    dcBackup100,
    weepLimit,
    safePolygon,
    marginPolygon,
  };
}
