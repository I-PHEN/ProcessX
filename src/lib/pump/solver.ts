/**
 * P-100 centrifugal pump and piping solver.
 *
 * Pump: ISO 2858 40-200 end-suction pump, 2-pole 7.5 kW IE3 motor on a VFD. Design curve at
 * 2950 rpm with the 209 mm impeller: shut-off 58 m, BEP 19 m³/h at 50 m and 64 %, NPSH3 2.2 m.
 *  - Head: parabola through shut-off and BEP. Speed and trim follow the affinity laws
 *    (Q ∝ N·D, H ∝ N²·D², P ∝ N³·D³) with a Moody-type efficiency step for trim and speed.
 *  - Power: quadratic in flow, about 45 % of BEP power at shut-off (low specific speed radial
 *    impeller), shaped so efficiency peaks exactly at BEP.
 *  - NPSH3 rises with the square of flow, with a low-flow bump for suction recirculation, and
 *    scales with N² (eye unchanged by trimming).
 *  - Cavitation: head falls by 3 % where NPSHa = NPSH3 (the definition of NPSH3) and steeply
 *    below it; the bisection includes this, so a starved pump finds its own lower flow.
 *  - Wear rings: extra leakage Q_L = Cd·π·D_ring·(c/2)·√(2·g·0.75·H) recirculates through the
 *    impeller, so the impeller works at Q + Q_L for the same delivered Q.
 *  - Entrained gas: head degradation that rises with gas fraction and runs away past ~7 %
 *    (gas lock), after Murakami & Minemura (1974).
 *  - Reverse rotation: about 55 % head, 70 % flow and 60 % efficiency of forward running.
 * System: Darcy–Weisbach with Swamee–Jain friction in 3" suction and 2" discharge Sch 40 lines,
 * Crane K-factors for fittings, a gate valve HV-101, a basket strainer and an equal-percentage
 * control valve FV-100 (Kv form, rangeability 40 with tight shut-off).
 */

import { getPumpFluidProps, waterSaturationTempC } from './properties';
import { onSpare } from './schema';
import type {
  CavitationState,
  PumpCurvePoint,
  PumpInput,
  PumpRegion,
  PumpResult,
  PumpWarning,
} from './schema';

const G = 9.80665;
const ATM_KPA = 101.325;

/* ---------------------------------------------------------------- pump data */

export const PUMP_N0_RPM = 2950;
export const PUMP_D0_MM = 209;
export const PUMP_D_MIN_MM = 170;
export const PUMP_D_MAX_MM = 219;
export const PUMP_SPEED_MIN_RPM = 1200;
export const PUMP_SPEED_MAX_RPM = 3550;
const Q_BEP0 = 19; // m³/h
const H_BEP0 = 50; // m
const H_SO0 = 58; // m
const ETA_BEP0 = 0.64;
const NPSH3_BEP0 = 2.2; // m
/** Shaft power over BEP power: p(x) = a + b·x + c·x², with p(1) = 1 and η peaking at x = 1. */
const POWER_A = 0.45;
const POWER_B = 0.42;
const POWER_C = 0.13;
const RING_DIAMETER_M = 0.09;
const RING_CD = 0.2;
export const RING_CLEARANCE_NEW_MM = 0.3;
const MCSF_FRAC = 0.3;
const RECIRC_FRAC = 0.5;
const POR: [number, number] = [0.7, 1.2];
const AOR_HIGH = 1.3;
const IMPELLER_B2_M = 0.0105;

export const MOTOR_RATED_KW = 7.5;
const MOTOR_ETA_FL = 0.905;
const MOTOR_PF_FL = 0.87;
const MOTOR_VOLTAGE = 400;
const VFD_ETA = 0.97;
const HOURS_PER_YEAR = 8000;
const USD_PER_KWH = 0.15;
/** Water plus casing iron that heats up when the pump runs shut in (J/K). */
const CASING_THERMAL_MASS_JK = 35_000;

/* ---------------------------------------------------------------- piping */

const SUCTION_ID_M = 0.0779; // 3" Sch 40
const SUCTION_LEN_M = 6;
const SUCTION_K_FIXED = 0.5 + 2 * 0.45 + 0.1; // entrance, two long-radius elbows, reducer
const DISCHARGE_ID_M = 0.0525; // 2" Sch 40
const DISCHARGE_LEN_M = 45;
const DISCHARGE_K_FIXED = 2.0 + 0.2 + 6 * 0.45 + 0.9 + 0.5 + 1.0; // check, gate, elbows, tee, meter, exit
const ROUGHNESS_M = 4.5e-5; // commercial steel
const STRAINER_K_CLEAN = 1.2;
/** FV-100: Kv at full opening (m³/h at 1 bar), equal percentage, rangeability 40. */
export const FV100_KV_MAX = 36;
const FV100_RANGEABILITY = 40;

/** Spec used across the lab: R-100 wants 4.0 L/s of feed. */
export const PUMP_FEED_TARGET_M3H = 14.4;
export const PUMP_FEED_MIN_M3H = 13.5;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function area(d: number): number {
  return (Math.PI / 4) * d * d;
}

/** Darcy friction factor: laminar below Re 2300, Swamee–Jain above (blended through transition). */
export function darcyFriction(re: number, relRough: number): number {
  if (re < 1) return 64;
  const lam = 64 / re;
  const turb = 0.25 / Math.pow(Math.log10(relRough / 3.7 + 5.74 / Math.pow(re, 0.9)), 2);
  if (re <= 2300) return lam;
  if (re >= 4000) return turb;
  const t = (re - 2300) / 1700;
  return lam * (1 - t) + turb * t;
}

/** Equal-percentage trim with tight shut-off: f(0) = 0, f(1) = 1. */
export function equalPercentage(opening: number): number {
  const x = clamp(opening, 0, 1);
  if (x <= 0) return 0;
  return Math.pow(FV100_RANGEABILITY, x - 1) - (1 - x) / FV100_RANGEABILITY;
}

/** Gate valve K (Crane TP-410 trend): 0.15 fully open, rising steeply as it closes. */
export function gateValveK(opening: number): number {
  const x = clamp(opening, 0.02, 1);
  return 0.15 / (x * x * x);
}

/* ---------------------------------------------------------------- model */

interface Fluid {
  rho: number;
  mu: number;
  cp: number;
  pvKPa: number;
}

interface PumpModel {
  n: 1 | 2;
  rN: number;
  rD: number;
  dir: { q: number; h: number; eta: number };
  qBep: number; // per pump, m³/h
  hBep: number;
  hSo: number;
  etaBep: number;
  pBepW: number;
  npsh3Bep: number;
  ringCoeff: number; // extra leakage per √head (m³/h per √m)
  gasDrop: number;
}

function buildPump(input: PumpInput, fluid: Fluid, healthy = false): PumpModel {
  const rN = clamp(input.speedRpm, 300, PUMP_SPEED_MAX_RPM) / PUMP_N0_RPM;
  const rD = clamp(input.impellerDiaMm, PUMP_D_MIN_MM, PUMP_D_MAX_MM) / PUMP_D0_MM;
  const reverse = !healthy && input.reverseRotation;
  const dir = reverse ? { q: 0.7, h: 0.55, eta: 0.6 } : { q: 1, h: 1, eta: 1 };
  const qBep = Q_BEP0 * rN * rD * dir.q;
  const hBep = H_BEP0 * rN * rN * rD * rD * dir.h;
  const hSo = H_SO0 * rN * rN * rD * rD * dir.h;
  // Moody-type step: losses grow a little as the impeller is cut down or slowed.
  const etaBep =
    (1 - (1 - ETA_BEP0) * Math.pow(1 / rD, 0.35) * Math.pow(1 / Math.max(rN, 0.2), 0.1)) * dir.eta;
  const pBepW = (fluid.rho * G * (qBep / 3600) * hBep) / Math.max(0.05, etaBep);
  const clearance = healthy ? RING_CLEARANCE_NEW_MM : Math.max(RING_CLEARANCE_NEW_MM, input.wearRingClearanceMm);
  const extraGapM = ((clearance - RING_CLEARANCE_NEW_MM) / 2) * 1e-3;
  const ringCoeff = RING_CD * Math.PI * RING_DIAMETER_M * extraGapM * Math.sqrt(2 * G * 0.75) * 3600;
  const g = healthy ? 0 : clamp(input.gasVolPct, 0, 12);
  const gasDrop = clamp(0.75 * Math.pow(g / 10, 1.4) + (g > 7 ? 0.25 * ((g - 7) / 3) ** 2 : 0), 0, 0.95);
  return {
    n: input.pumpsRunning === 2 ? 2 : 1,
    rN,
    rD,
    dir,
    qBep,
    hBep,
    hSo,
    etaBep,
    pBepW,
    npsh3Bep: NPSH3_BEP0 * rN * rN * (reverse ? 1.5 : 1),
    ringCoeff,
    gasDrop,
  };
}

/** Head the impeller makes at impeller flow qi (m³/h), before gas and cavitation losses. */
function impellerHead(p: PumpModel, qi: number): number {
  const x = qi / p.qBep;
  return Math.max(0, p.hSo - (p.hSo - p.hBep) * x * x);
}

/** Impeller flow for delivered flow qp: adds wear-ring leakage (two fixed-point passes). */
function impellerFlow(p: PumpModel, qp: number): number {
  if (p.ringCoeff <= 0) return qp;
  let qi = qp;
  for (let k = 0; k < 3; k++) qi = qp + p.ringCoeff * Math.sqrt(impellerHead(p, qi));
  return qi;
}

function npsh3(p: PumpModel, qi: number): number {
  const eyeBep = Q_BEP0 * p.rN; // eye sized for the untrimmed impeller
  const x = qi / eyeBep;
  const recirc = 0.8 * Math.max(0, 0.4 - x) / 0.4;
  return p.npsh3Bep * (0.4 + 0.6 * x * x + recirc);
}

function cavitationDrop(npsha: number, npshr: number): number {
  if (npsha <= 0) return 0.95;
  const r = npsha / Math.max(1e-6, npshr);
  return clamp(0.03 * Math.exp(-7 * (r - 1)), 0, 0.95);
}

interface Piping {
  staticHead: number;
  kSuction: number;
  kvValve: number; // effective Kv of FV-100 (m³/h·bar^-½)
  fluid: Fluid;
  input: PumpInput;
}

function buildPiping(input: PumpInput, fluid: Fluid): Piping {
  const pDestKPa = input.destPressureBarG * 100 + ATM_KPA;
  const pTankKPa = clamp(input.tankPressureKPa, 5, 1000);
  const staticHead = ((pDestKPa - pTankKPa) * 1000) / (fluid.rho * G) + input.staticLiftM - input.tankLevelM;
  const b = clamp(input.strainerBlockagePct, 0, 97) / 100;
  const kSuction =
    SUCTION_K_FIXED + gateValveK(input.suctionValveOpeningPct / 100) + STRAINER_K_CLEAN / ((1 - b) * (1 - b));
  return {
    staticHead,
    kSuction,
    kvValve: FV100_KV_MAX * equalPercentage(input.valveOpeningPct / 100),
    fluid,
    input,
  };
}

function lineLoss(qM3h: number, d: number, len: number, k: number, fluid: Fluid) {
  const v = qM3h / 3600 / area(d);
  const re = (fluid.rho * v * d) / fluid.mu;
  const f = darcyFriction(re, ROUGHNESS_M / d);
  const head = (f * (len / d) + k) * (v * v) / (2 * G);
  return { v, re, head };
}

function suctionLoss(pp: Piping, q: number) {
  return lineLoss(q, SUCTION_ID_M, SUCTION_LEN_M, pp.kSuction, pp.fluid);
}

function dischargeLoss(pp: Piping, q: number) {
  return lineLoss(q, DISCHARGE_ID_M, DISCHARGE_LEN_M, DISCHARGE_K_FIXED, pp.fluid);
}

function valveHead(pp: Piping, q: number): number {
  if (q <= 0) return 0;
  if (pp.kvValve <= 1e-9) return Infinity;
  const sg = pp.fluid.rho / 1000;
  const dpBar = sg * (q / pp.kvValve) ** 2;
  return (dpBar * 1e5) / (pp.fluid.rho * G);
}

function systemHead(pp: Piping, q: number): number {
  return pp.staticHead + suctionLoss(pp, q).head + dischargeLoss(pp, q).head + valveHead(pp, q);
}

function npshAvailable(pp: Piping, q: number): number {
  const { fluid, input } = pp;
  return (
    ((clamp(input.tankPressureKPa, 5, 1000) - fluid.pvKPa) * 1000) / (fluid.rho * G) +
    input.tankLevelM -
    suctionLoss(pp, q).head
  );
}

interface PumpPoint {
  qp: number;
  qi: number;
  head: number;
  headClean: number;
  npshr: number;
  npsha: number;
  cavDrop: number;
  shaftW: number;
}

/** One pump delivering qp while the shared suction carries total flow q. */
function pumpAt(p: PumpModel, pp: Piping, q: number, qp: number): PumpPoint {
  const qi = impellerFlow(p, qp);
  const headClean = impellerHead(p, qi);
  const npshr = npsh3(p, qi) * (1 + 0.6 * p.gasDrop);
  const npsha = npshAvailable(pp, q);
  const cavDrop = cavitationDrop(npsha, npshr);
  const head = headClean * (1 - p.gasDrop) * (1 - cavDrop);
  const x = qi / p.qBep;
  const shaftW =
    p.pBepW * (POWER_A + POWER_B * x + POWER_C * x * x) * (1 - 0.6 * p.gasDrop) * (1 - 0.7 * cavDrop);
  return { qp, qi, head, headClean, npshr, npsha, cavDrop, shaftW };
}

function operatingFlow(p: PumpModel, pp: Piping): number {
  if (pp.kvValve <= 1e-9) return 0;
  const f = (q: number) => pumpAt(p, pp, q, q / p.n).head - systemHead(pp, q);
  if (f(0) <= 0) return 0;
  let lo = 0;
  let hi = p.n * p.qBep * 3;
  if (f(hi) > 0) return hi;
  for (let k = 0; k < 46; k++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function motorEfficiency(loadFrac: number): number {
  const L = Math.max(0.01, loadFrac);
  const losses = MOTOR_RATED_KW * ((1 - MOTOR_ETA_FL) / MOTOR_ETA_FL) * (0.35 + 0.65 * L * L);
  const out = L * MOTOR_RATED_KW;
  return out / (out + losses);
}

function electricalKW(shaftPerPumpKW: number, n: number): number {
  const load = shaftPerPumpKW / MOTOR_RATED_KW;
  return (n * shaftPerPumpKW) / motorEfficiency(load) / VFD_ETA;
}

function regionFor(x: number, q: number, valveShut: boolean): PumpRegion {
  if (q <= 1e-6) return valveShut ? 'deadhead' : 'no_flow';
  if (x < MCSF_FRAC) return 'below_mcsf';
  if (x < RECIRC_FRAC) return 'recirculation';
  if (x < POR[0]) return 'aor_low';
  if (x <= POR[1]) return 'por';
  if (x <= AOR_HIGH) return 'aor_high';
  return 'runout';
}

function fluidFor(input: PumpInput): Fluid {
  const props = getPumpFluidProps(input.liquidTempC);
  return { rho: props.rhoKgM3, mu: props.muPaS, cp: props.cpJKgK, pvKPa: props.vapourPressureKPa };
}

/** Flow alone, for the VFD comparison and the missions check. */
export function solvePumpFlow(input: PumpInput): number {
  const fluid = fluidFor(input);
  return operatingFlow(buildPump(input, fluid), buildPiping(input, fluid));
}

export function solvePump(input: PumpInput): PumpResult {
  if (!onSpare(input)) return solveWorkingPump(input);
  // The spare is the same machine with none of A's wear, dirt or wiring, and its own inlet valve open.
  const spare: PumpInput = { ...input, suctionValveOpeningPct: 100, strainerBlockagePct: 0, wearRingClearanceMm: RING_CLEARANCE_NEW_MM, reverseRotation: false };
  return { ...solveWorkingPump(spare), inputs: input };
}

function solveWorkingPump(input: PumpInput): PumpResult {
  const fluid = fluidFor(input);
  const pump = buildPump(input, fluid);
  const healthy = buildPump(input, fluid, true);
  const pp = buildPiping(input, fluid);
  const n = pump.n;
  const valveShut = pp.kvValve <= 1e-9;

  const q = operatingFlow(pump, pp);
  const qp = q / n;
  const pt = pumpAt(pump, pp, q, qp);
  const head = q > 0 ? systemHead(pp, q) : pt.head;
  const x = qp / pump.qBep;
  const region = regionFor(x, q, valveShut);

  const hydW = fluid.rho * G * (q / 3600) * head;
  const shaftPerPumpW = pt.shaftW;
  const shaftW = shaftPerPumpW * n;
  const efficiency = shaftW > 0 ? hydW / shaftW : 0;
  // A healthy pump at the same delivered flow, for the efficiency lost to faults.
  const ptHealthy = pumpAt(healthy, pp, q, qp);
  const healthyEff =
    ptHealthy.shaftW > 0 && q > 0
      ? (fluid.rho * G * (qp / 3600) * ptHealthy.headClean) / ptHealthy.shaftW
      : 0;

  const shaftPerPumpKW = shaftPerPumpW / 1000;
  const motorLoad = shaftPerPumpKW / MOTOR_RATED_KW;
  const motorEta = motorEfficiency(motorLoad);
  const elecKW = electricalKW(shaftPerPumpKW, n);
  const voltage = MOTOR_VOLTAGE * clamp(input.speedRpm / PUMP_N0_RPM, 0.2, 1);
  const pf = MOTOR_PF_FL * ((1 - Math.exp(-4 * Math.max(0.02, motorLoad))) / (1 - Math.exp(-4)));
  const motorCurrentA = (shaftPerPumpKW / motorEta) * 1000 / (Math.sqrt(3) * voltage * pf);

  const sLoss = suctionLoss(pp, q);
  const dLoss = dischargeLoss(pp, q);
  const hValve = valveHead(pp, q);
  const valveHydW = fluid.rho * G * (q / 3600) * (Number.isFinite(hValve) ? hValve : 0);
  const chainEta = Math.max(0.05, efficiency) * motorEta * VFD_ETA;
  const valveLossKW = valveHydW / 1000 / chainEta;

  // Same flow with FV-100 wide open and the VFD slowed down.
  let vfdAlternative: PumpResult['vfdAlternative'] = null;
  if (q > 0.5 && input.valveOpeningPct < 99) {
    const open = { ...input, valveOpeningPct: 100 };
    const flowAt = (rpm: number) => solvePumpFlow({ ...open, speedRpm: rpm });
    if (flowAt(PUMP_SPEED_MAX_RPM) < q) {
      vfdAlternative = { speedRpm: PUMP_SPEED_MAX_RPM, electricalPowerKW: elecKW, savingKW: 0, feasible: false };
    } else {
      let lo = 300;
      let hi = PUMP_SPEED_MAX_RPM;
      for (let k = 0; k < 30; k++) {
        const mid = 0.5 * (lo + hi);
        if (flowAt(mid) < q) lo = mid;
        else hi = mid;
      }
      const rpm = 0.5 * (lo + hi);
      const altInput = { ...open, speedRpm: rpm };
      const altFluid = fluidFor(altInput);
      const altPump = buildPump(altInput, altFluid);
      const altPp = buildPiping(altInput, altFluid);
      const altPt = pumpAt(altPump, altPp, q, q / n);
      const altKW = electricalKW(altPt.shaftW / 1000, n);
      vfdAlternative = {
        speedRpm: rpm,
        electricalPowerKW: altKW,
        savingKW: Math.max(0, elecKW - altKW),
        feasible: rpm >= PUMP_SPEED_MIN_RPM,
      };
    }
  }

  // Pressures at the pump flanges.
  const pTankPa = clamp(input.tankPressureKPa, 5, 1000) * 1000;
  const vS = sLoss.v;
  const vD = dLoss.v;
  const pSuctionTotalPa = pTankPa + fluid.rho * G * (input.tankLevelM - sLoss.head);
  const pSuctionStaticPa = pSuctionTotalPa - 0.5 * fluid.rho * vS * vS;
  const pDischargeStaticPa = pSuctionTotalPa + fluid.rho * G * head - 0.5 * fluid.rho * vD * vD;
  const kStrainer = STRAINER_K_CLEAN / (1 - clamp(input.strainerBlockagePct, 0, 97) / 100) ** 2;

  // NPSH at the operating point.
  const npshMarginRatio = pt.npsha / Math.max(1e-6, pt.npshr);
  const npshMargin = pt.npsha - pt.npshr;
  let cavitation: CavitationState = 'none';
  if (pt.cavDrop > 0.25 || pt.npsha <= 0) cavitation = 'breakdown';
  else if (npshMarginRatio < 1.1) cavitation = 'cavitating';
  else if (npshMarginRatio < 1.5) cavitation = 'incipient';
  const cavitationIntensity =
    q <= 0 && !valveShut
      ? 0
      : clamp(Math.max((1.5 - npshMarginRatio) / 0.9, pt.cavDrop * 2.5), 0, 1);

  // Mechanical health.
  const extraLeakageM3h = (pt.qi - qp) * n;
  const kr = 0.36 * Math.abs(1 - x * x);
  const radialLoadN = kr * fluid.rho * G * Math.max(head, pt.head) * (input.impellerDiaMm / 1000) * IMPELLER_B2_M * pump.rD;
  const vibration = clamp(
    1.3 * Math.pow(pump.rN, 1.5) +
      2.6 * Math.pow(Math.abs(x - 1), 1.6) * pump.rN * pump.rN +
      5 * cavitationIntensity +
      4 * pump.gasDrop +
      (input.reverseRotation ? 2.2 : 0) +
      1.2 * Math.max(0, input.wearRingClearanceMm - RING_CLEARANCE_NEW_MM) +
      (x < MCSF_FRAC ? 1.5 : 0),
    0.3,
    18,
  );
  const vibrationZone = vibration < 2.3 ? 'A' : vibration < 4.5 ? 'B' : vibration < 7.1 ? 'C' : 'D';
  const temperatureRiseC =
    qp > 0.05 ? (shaftPerPumpW - fluid.rho * G * (qp / 3600) * head) / (fluid.rho * (qp / 3600) * fluid.cp) : 0;
  const shutoffPt = pumpAt(pump, pp, 0, 0);
  const deadheadHeatingCPerMin = (shutoffPt.shaftW / CASING_THERMAL_MASS_JK) * 60;
  const casingPressureKPa = (pSuctionTotalPa + fluid.rho * G * shutoffPt.head) / 1000;
  const tSat = waterSaturationTempC(casingPressureKPa);
  const deadheadMinutesToFlash =
    deadheadHeatingCPerMin > 0 ? Math.max(0, (tSat - input.liquidTempC) / deadheadHeatingCPerMin) : null;

  // Character numbers at the current speed and trim, forward rotation.
  const nqPump = buildPump({ ...input, reverseRotation: false }, fluid, true);
  const specificSpeedNq = (input.speedRpm * Math.sqrt(nqPump.qBep / 3600)) / Math.pow(nqPump.hBep, 0.75);
  const suctionSpecificSpeedUs =
    51.64 * (input.speedRpm * Math.sqrt((Q_BEP0 * nqPump.rN) / 3600)) / Math.pow(nqPump.npsh3Bep, 0.75);

  // Curves for the chart.
  const qMaxChart = Math.max(n * Q_BEP0 * pump.rN * 1.7, q * 1.3, 5);
  const curves: PumpCurvePoint[] = [];
  const pumpSingle = { ...pump, n: 1 as const };
  const capHead = Math.max(pump.hSo, healthy.hSo) * 1.6;
  for (let i = 0; i <= 60; i++) {
    const qq = (qMaxChart * i) / 60;
    const ptq = pumpAt(pump, pp, qq, qq / n);
    const design = pumpAt(healthy, pp, qq, qq / n);
    const single = pumpAt(pumpSingle, pp, qq, qq);
    const sys = systemHead(pp, qq);
    const effHere = ptq.shaftW > 0 ? (fluid.rho * G * (qq / n / 3600) * ptq.head) / ptq.shaftW : 0;
    curves.push({
      q: qq,
      head: ptq.head,
      headDesign: design.headClean,
      headSingle: single.head,
      system: Number.isFinite(sys) ? Math.min(sys, capHead) : capHead,
      efficiencyPct: Math.max(0, effHere * 100),
      npshr: ptq.npshr,
      npsha: ptq.npsha,
      powerKW: ptq.shaftW / 1000,
    });
  }

  const result: PumpResult = {
    inputs: input,
    rhoKgM3: fluid.rho,
    muPaS: fluid.mu,
    vapourPressureKPa: fluid.pvKPa,
    flowM3h: q,
    flowLs: q / 3.6,
    flowPerPumpM3h: qp,
    headM: head,
    bepFlowM3h: pump.qBep,
    bepHeadM: pump.hBep,
    bepRatio: x,
    region,
    mcsfM3h: MCSF_FRAC * pump.qBep,
    porM3h: [POR[0] * pump.qBep, POR[1] * pump.qBep],
    shutoffHeadM: shutoffPt.head,
    efficiencyPct: efficiency * 100,
    efficiencyLossPts: Math.max(0, (healthyEff - efficiency) * 100),
    hydraulicPowerKW: hydW / 1000,
    shaftPowerKW: shaftW / 1000,
    shaftPowerPerPumpKW: shaftPerPumpKW,
    motorRatedKW: MOTOR_RATED_KW,
    motorLoadPct: motorLoad * 100,
    motorEfficiencyPct: motorEta * 100,
    electricalPowerKW: elecKW,
    motorCurrentA,
    valveLossKW,
    annualEnergyMWh: (elecKW * HOURS_PER_YEAR) / 1000,
    annualCostUsd: elecKW * HOURS_PER_YEAR * USD_PER_KWH,
    vfdAlternative,
    npshaM: pt.npsha,
    npshrM: pt.npshr,
    npshMarginM: npshMargin,
    npshMarginRatio,
    cavitation,
    cavitationIntensity,
    cavitationHeadDrop: pt.cavDrop,
    gasHeadDrop: pump.gasDrop,
    suctionPressureBarG: (pSuctionStaticPa / 1000 - ATM_KPA) / 100,
    dischargePressureBarG: (pDischargeStaticPa / 1000 - ATM_KPA) / 100,
    strainerDpKPa: (kStrainer * 0.5 * fluid.rho * vS * vS) / 1000,
    valveDpBar: Number.isFinite(hValve) ? (fluid.rho * G * hValve) / 1e5 : 0,
    suctionVelocityMs: vS,
    dischargeVelocityMs: vD,
    suctionFrictionM: sLoss.head,
    dischargeFrictionM: dLoss.head,
    valveHeadM: Number.isFinite(hValve) ? hValve : 0,
    staticHeadM: pp.staticHead,
    reSuction: sLoss.re,
    extraLeakageM3h,
    radialLoadN,
    vibrationMmS: vibration,
    vibrationZone,
    temperatureRiseC,
    deadheadHeatingCPerMin,
    deadheadMinutesToFlash,
    specificSpeedNq,
    suctionSpecificSpeedUs,
    curves,
    warnings: [],
  };
  result.warnings = buildWarnings(result);
  return result;
}

function buildWarnings(r: PumpResult): PumpWarning[] {
  const w: PumpWarning[] = [];
  const i = r.inputs;
  if (r.region === 'deadhead') {
    w.push({
      code: 'DEADHEAD',
      severity: 'critical',
      message: `FV-100 is shut, so the pump is churning with no flow. The casing heats about ${r.deadheadHeatingCPerMin.toFixed(1)} °C a minute.`,
    });
  }
  if (r.region === 'no_flow') {
    const cause =
      r.cavitationHeadDrop > 0.25
        ? 'the suction is boiling (vapour-locked)'
        : r.gasHeadDrop > 0.5
          ? 'gas has filled the impeller eye'
          : i.reverseRotation
            ? 'the impeller is spinning backwards'
            : 'the speed or impeller is too small for the lift';
    w.push({
      code: 'NO_FLOW',
      severity: 'critical',
      message: `No flow: the pump makes ${r.shutoffHeadM.toFixed(1)} m against a ${r.staticHeadM.toFixed(1)} m static lift because ${cause}. The check valve stays shut.`,
    });
  }
  if (r.region === 'below_mcsf') {
    w.push({
      code: 'BELOW_MCSF',
      severity: 'critical',
      message: `Flow per pump is ${(r.bepRatio * 100).toFixed(0)} % of BEP, under the minimum continuous stable flow (30 %). Expect heating, vibration and seal damage.`,
    });
  } else if (r.region === 'recirculation') {
    w.push({
      code: 'SUCTION_RECIRCULATION',
      severity: 'warning',
      message: `At ${(r.bepRatio * 100).toFixed(0)} % of BEP the impeller eye recirculates, which erodes vanes and shakes the rotor.`,
    });
  }
  if (r.region === 'aor_low' || r.region === 'aor_high') {
    w.push({
      code: 'OUTSIDE_POR',
      severity: 'info',
      message: `Running at ${(r.bepRatio * 100).toFixed(0)} % of BEP, outside the preferred 70 to 120 % band.`,
    });
  }
  if (r.region === 'runout') {
    w.push({
      code: 'RUNOUT',
      severity: 'warning',
      message: `Run-out: ${(r.bepRatio * 100).toFixed(0)} % of BEP. NPSH required and motor load climb fast out here.`,
    });
  }
  if (r.cavitation === 'breakdown') {
    w.push({
      code: 'CAVITATION',
      severity: 'critical',
      message: `Head breakdown: NPSHa ${r.npshaM.toFixed(1)} m against ${r.npshrM.toFixed(1)} m required. The pump has lost ${(r.cavitationHeadDrop * 100).toFixed(0)} % of its head to vapour.`,
    });
  } else if (r.cavitation === 'cavitating') {
    w.push({
      code: 'CAVITATION',
      severity: 'critical',
      message: `Cavitating: NPSHa ${r.npshaM.toFixed(1)} m is only ${r.npshMarginRatio.toFixed(2)}× the ${r.npshrM.toFixed(1)} m required.`,
    });
  } else if (r.cavitation === 'incipient' && r.flowM3h > 0) {
    w.push({
      code: 'NPSH_MARGIN_LOW',
      severity: 'warning',
      message: `NPSH margin ratio ${r.npshMarginRatio.toFixed(2)} is under the 1.5 most users want; bubbles are forming at the vane tips.`,
    });
  }
  if (r.gasHeadDrop > 0.5) {
    w.push({
      code: 'GAS_LOCK',
      severity: 'critical',
      message: `${i.gasVolPct.toFixed(1)} % gas is collecting in the impeller eye: the pump is close to losing prime.`,
    });
  } else if (i.gasVolPct >= 2) {
    w.push({
      code: 'GAS_BINDING',
      severity: 'warning',
      message: `${i.gasVolPct.toFixed(1)} % entrained gas is costing ${(r.gasHeadDrop * 100).toFixed(0)} % of the head.`,
    });
  }
  if (i.reverseRotation) {
    w.push({
      code: 'REVERSE_ROTATION',
      severity: 'critical',
      message: 'The motor is turning backwards: head and flow are well short and the impeller nut can unscrew.',
    });
  }
  if (i.wearRingClearanceMm >= 0.6) {
    w.push({
      code: 'WORN_WEAR_RINGS',
      severity: 'warning',
      message: `Wear-ring clearance ${i.wearRingClearanceMm.toFixed(2)} mm is at least double the new 0.30 mm: ${r.extraLeakageM3h.toFixed(1)} m³/h leaks back round the impeller.`,
    });
  }
  if (i.strainerBlockagePct >= 50) {
    w.push({
      code: 'STRAINER_BLOCKED',
      severity: i.strainerBlockagePct >= 80 ? 'critical' : 'warning',
      message: `Suction strainer ${i.strainerBlockagePct.toFixed(0)} % blocked: ${r.strainerDpKPa.toFixed(1)} kPa lost before the pump.`,
    });
  }
  if (i.suctionValveOpeningPct < 90) {
    w.push({
      code: 'SUCTION_THROTTLED',
      severity: i.suctionValveOpeningPct < 50 ? 'critical' : 'warning',
      message: 'HV-101 on the suction is part shut. Never throttle a pump on its suction: control on the discharge.',
    });
  }
  if (r.motorLoadPct > 100) {
    w.push({
      code: 'MOTOR_OVERLOAD',
      severity: r.motorLoadPct > 110 ? 'critical' : 'warning',
      message: `Motor at ${r.motorLoadPct.toFixed(0)} % of its ${MOTOR_RATED_KW} kW rating; the overload relay will trip.`,
    });
  }
  if (r.vibrationZone === 'C' || r.vibrationZone === 'D') {
    w.push({
      code: 'HIGH_VIBRATION',
      severity: r.vibrationZone === 'D' ? 'critical' : 'warning',
      message: `Bearing housing vibration ${r.vibrationMmS.toFixed(1)} mm/s RMS (zone ${r.vibrationZone}).`,
    });
  }
  if (r.flowM3h > 0 && r.flowM3h < PUMP_FEED_MIN_M3H) {
    w.push({
      code: 'FEED_SHORT',
      severity: 'warning',
      message: `R-100 is getting ${r.flowLs.toFixed(2)} L/s against the 4.0 L/s it needs.`,
    });
  }
  if (r.vfdAlternative?.feasible && r.vfdAlternative.savingKW > 0.8 && i.valveOpeningPct < 55) {
    w.push({
      code: 'VALVE_WASTE',
      severity: 'info',
      message: `FV-100 is burning ${r.valveLossKW.toFixed(1)} kW. Opening it and slowing the VFD to ${Math.round(r.vfdAlternative.speedRpm)} rpm gives the same flow for ${r.vfdAlternative.savingKW.toFixed(1)} kW less.`,
    });
  }
  return w;
}
