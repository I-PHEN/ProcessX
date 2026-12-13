/**
 * V-102 adiabatic flash drum solver.
 *
 *  - Phase split: isothermal Rachford–Rice, Σ zᵢ(Kᵢ−1)/(1+β(Kᵢ−1)) = 0, with Kᵢ = γᵢ·Psatᵢ(T)/P.
 *  - Adiabatic: the feed's sensible heat pays for the latent heat of what flashes,
 *      Σ Fᵢ·cpᵢ·(T_feed − T) = Σ Vᵢ·λᵢ(T),
 *    solved by bisection on T between the feed's bubble point at P and the feed temperature.
 *  - Vapour capacity: Souders–Brown, v_max = K·√((ρL−ρV)/ρV). K = 0.107 m/s for a knitted mesh
 *    pad (GPSA Fig. 7-9) times 0.6 for vacuum service; 0.035 m/s for gravity settling alone; both
 *    derated for foam (API 12J: up to 50 %).
 *  - Entrainment: liquid lifted off the liquid surface grows with the cube of the gravity-section
 *    load; a vane inlet device cuts it eightfold and allows ρv² up to 6000 Pa at the feed nozzle
 *    (1400 Pa for a bare nozzle). The mesh pad removes 99.8 % between 30 % and 100 % of its rated
 *    velocity, less below (weak impaction) and much less above (flooding and re-entrainment).
 *  - Liquid: vertical drum with 2:1 ellipsoidal heads; level range 0..100 % spans 0.15..1.75 m above
 *    the bottom tangent line; residence and surge times from the held-up volume.
 *  - P-101 suction: the drum liquid is saturated, so NPSHa is static head minus friction only.
 */

import {
  BASELINE_FLASH_INPUT,
  type FlashCore,
  type FlashCurvePoint,
  type FlashInput,
  type FlashRegime,
  type FlashResult,
  type FlashWarning,
  type RachfordRiceStep,
} from './schema';
import {
  bubblePressureBar,
  bubbleTempC,
  dewTempC,
  FLASH_SPECIES,
  fractions,
  kValue,
  latentKJkmol,
  liquidDensity,
  mapVec,
  massKgH,
  mixMw,
  SPECIES_DATA,
  type SpeciesVec,
  sumVec,
  vapourDensity,
} from './thermo';

const G = 9.80665;

/* ---------------------------------------------------------------- V-102 data */

/** Non-PO part of S-3 at the plant's design point (kmol/h), giving the MeOH : water : PG ratio. */
const SOLVENT_RATIO: Omit<SpeciesVec, 'po'> = { meoh: 121.18, h2o: 342.18, pg: 40.98 };

export const V102 = {
  tag: 'V-102',
  /** Tangent-to-tangent height (m). */
  ttM: 3.0,
  /** Level range of LT-105 above the bottom tangent line (m). */
  levelZeroM: 0.15,
  levelSpanM: 1.6,
  /** Feed nozzle centreline above the bottom tangent (m). */
  inletM: 1.95,
  /** Mesh pad underside above the bottom tangent (m), 150 mm thick. */
  meshM: 2.5,
  meshThickM: 0.15,
  /** Feed nozzle inside diameter, 8" (m). */
  inletNozzleIdM: 0.202,
  /** Skirt height: bottom tangent above grade (m). */
  skirtM: 1.8,
  alarms: { lahh: 90, lah: 80, lal: 20, lall: 10 },
  kMeshMs: 0.107,
  vacuumFactor: 0.6,
  kGravityMs: 0.035,
  pluggedVelocityFactor: 3,
  /** Vacuum header pressure downstream of PV-105 (bar abs). */
  vacuumHeaderBar: 0.085,
  pv105Kv: 520,
  lv105Kv: 32,
  /** P-101 discharge pressure upstream of LV-105, less the column feed nozzle pressure (bar). */
  lv105DpBar: 1.6,
  p101CentrelineM: 0.3,
  p101SuctionFrictionM0: 0.35,
  p101Npshr0M: 1.2,
  designLiquidM3h: 13.6,
} as const;

/* ---------------------------------------------------------------- feed */

export function feedSpecies(input: Pick<FlashInput, 'feedFlowKgH' | 'feedPoMolPct'>): SpeciesVec {
  const p = Math.max(0, Math.min(0.5, input.feedPoMolPct / 100));
  const sTot = SOLVENT_RATIO.meoh + SOLVENT_RATIO.h2o + SOLVENT_RATIO.pg;
  const x: SpeciesVec = {
    po: p,
    meoh: ((1 - p) * SOLVENT_RATIO.meoh) / sTot,
    h2o: ((1 - p) * SOLVENT_RATIO.h2o) / sTot,
    pg: ((1 - p) * SOLVENT_RATIO.pg) / sTot,
  };
  const kmolH = input.feedFlowKgH / mixMw(x);
  return mapVec((sp) => x[sp] * kmolH);
}

/* ---------------------------------------------------------------- Rachford–Rice */

function rr(z: SpeciesVec, k: SpeciesVec, beta: number): number {
  let s = 0;
  for (const sp of FLASH_SPECIES) {
    const d = 1 + beta * (k[sp] - 1);
    s += (z[sp] * (k[sp] - 1)) / d;
  }
  return s;
}

function rrPrime(z: SpeciesVec, k: SpeciesVec, beta: number): number {
  let s = 0;
  for (const sp of FLASH_SPECIES) {
    const km1 = k[sp] - 1;
    const d = 1 + beta * km1;
    s -= (z[sp] * km1 * km1) / (d * d);
  }
  return s;
}

/** Vapour fraction at fixed T, P by bisection (robust); 0 or 1 outside the two-phase region. */
export function solveBeta(z: SpeciesVec, k: SpeciesVec): number {
  if (rr(z, k, 0) <= 0) return 0;
  if (rr(z, k, 1) >= 0) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    if (rr(z, k, mid) > 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** Newton iterations from β = 0.5, as a student would do them by hand. */
export function rachfordRiceTrace(z: SpeciesVec, k: SpeciesVec): RachfordRiceStep[] {
  const out: RachfordRiceStep[] = [];
  let beta = 0.5;
  for (let iter = 0; iter < 12; iter++) {
    const f = rr(z, k, beta);
    const d = rrPrime(z, k, beta);
    out.push({ iter, beta, f, dfdBeta: d });
    if (Math.abs(f) < 1e-10 || d === 0) break;
    let next = beta - f / d;
    if (next <= 0) next = beta / 2;
    if (next >= 1) next = (beta + 1) / 2;
    beta = next;
  }
  return out;
}

/* ---------------------------------------------------------------- adiabatic flash */

function splitAt(feed: SpeciesVec, z: SpeciesVec, tempC: number, pressureBar: number) {
  const k = mapVec((sp) => kValue(sp, tempC, pressureBar));
  const beta = solveBeta(z, k);
  const F = sumVec(feed);
  const x = mapVec((sp) => z[sp] / (1 + beta * (k[sp] - 1)));
  const y = mapVec((sp) => k[sp] * x[sp]);
  const vapour = mapVec((sp) => beta * F * y[sp]);
  const liquid = mapVec((sp) => Math.max(0, feed[sp] - vapour[sp]));
  return { k, beta, x, y, vapour, liquid };
}

/** Adiabatic flash of a liquid feed at feedTempC into a drum at pressureBar. */
export function adiabaticFlash(feed: SpeciesVec, feedTempC: number, pressureBar: number): FlashCore {
  const z = fractions(feed);
  const F = sumVec(feed);
  const tBub = bubbleTempC(z, pressureBar);
  const tDew = dewTempC(z, pressureBar);
  const sensible = (t: number) =>
    FLASH_SPECIES.reduce((s, sp) => s + feed[sp] * SPECIES_DATA[sp].cpLKJkmolK, 0) * (feedTempC - t);
  const latent = (vap: SpeciesVec, t: number) => FLASH_SPECIES.reduce((s, sp) => s + vap[sp] * latentKJkmol(sp, t), 0);

  let tempC = feedTempC;
  let regime: FlashRegime = 'subcooled';
  if (F > 1e-9 && feedTempC > tBub + 1e-6) {
    let lo = tBub;
    let hi = feedTempC;
    for (let i = 0; i < 70; i++) {
      const mid = 0.5 * (lo + hi);
      const s = splitAt(feed, z, mid, pressureBar);
      if (sensible(mid) - latent(s.vapour, mid) > 0) lo = mid;
      else hi = mid;
    }
    tempC = 0.5 * (lo + hi);
    regime = 'two_phase';
  }
  const s = splitAt(feed, z, tempC, pressureBar);
  if (regime === 'two_phase' && s.beta >= 1 - 1e-9) regime = 'all_vapour';
  const xOut = regime === 'subcooled' ? z : s.x;
  const yOut = regime === 'subcooled' ? mapVec((sp) => s.k[sp] * z[sp]) : s.y;
  const vapour = regime === 'subcooled' ? mapVec(() => 0) : s.vapour;
  const liquid = regime === 'subcooled' ? { ...feed } : s.liquid;
  return {
    regime,
    tempC,
    pressureBar,
    beta: regime === 'subcooled' ? 0 : s.beta,
    feed: { ...feed },
    vapour,
    liquid,
    z,
    x: xOut,
    y: regime === 'subcooled' ? fractions(yOut) : yOut,
    k: s.k,
    bubbleTempC: tBub,
    dewTempC: tDew,
    latentDutyKW: latent(vapour, tempC) / 3600,
    rrTrace: regime === 'subcooled' ? [] : rachfordRiceTrace(z, s.k),
  };
}

/* ---------------------------------------------------------------- geometry */

/** Liquid volume (m³) at height h above the bottom tangent, with a 2:1 ellipsoidal bottom head. */
export function liquidVolumeM3(diameterM: number, levelHeightM: number): number {
  const area = (Math.PI * diameterM * diameterM) / 4;
  const head = (Math.PI * diameterM ** 3) / 24;
  return head + area * Math.max(0, levelHeightM);
}

function levelHeightM(levelPct: number): number {
  return V102.levelZeroM + (V102.levelSpanM * levelPct) / 100;
}

/** Equal-percentage valve opening (%) for a required/maximum Kv ratio, rangeability 50. */
function eqPctOpening(kvRatio: number): number {
  if (kvRatio <= 0) return 0;
  const r = Math.min(1, kvRatio);
  return Math.max(0, Math.min(100, 100 * (1 + Math.log(r) / Math.log(50))));
}

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/* ---------------------------------------------------------------- full solve */

function demisterEfficiency(input: FlashInput, load: number): number {
  if (input.demister === 'none') return 0;
  let eta = 0.998;
  if (load < 0.3) eta -= 0.02 * (1 - load / 0.3);
  eta -= 0.75 * smoothstep(1.0, 1.6, load);
  if (input.demister === 'damaged') eta *= 0.55;
  if (input.demister === 'plugged') eta *= 0.97;
  return Math.max(0, eta);
}

/** Drum pressure when the vacuum is lost: the gas space rises until the feed just stops flashing. */
function pressureWithoutVacuum(feed: SpeciesVec, feedTempC: number): number {
  return Math.max(V102.vacuumHeaderBar, bubblePressureBar(fractions(feed), feedTempC) * 1.002);
}

function solveCore(input: FlashInput, feedOverride?: SpeciesVec): { core: FlashCore; actualPressureBar: number } {
  const feed = feedOverride ?? feedSpecies(input);
  const actualPressureBar = input.vacuumOn
    ? Math.max(V102.vacuumHeaderBar + 0.005, input.drumPressureBar)
    : Math.max(input.drumPressureBar, pressureWithoutVacuum(feed, input.feedTempC));
  return { core: adiabaticFlash(feed, input.feedTempC, actualPressureBar), actualPressureBar };
}

function curveFor(input: FlashInput): FlashCurvePoint[] {
  const out: FlashCurvePoint[] = [];
  for (let i = 0; i <= 36; i++) {
    const p = 0.1 + (0.9 * i) / 36;
    const r = solveFlashBasic({ ...input, drumPressureBar: p, vacuumOn: true });
    out.push({
      pressureBar: p,
      tempC: r.core.tempC,
      vapourMolPct: r.vapourMolPct,
      poRecoveryPct: r.poRecoveryPct,
      meohToVapourPct: r.meohToVapourPct,
      loadFrac: r.loadFrac,
    });
  }
  return out;
}

type BasicResult = Omit<FlashResult, 'curve'>;

function solveFlashBasic(input: FlashInput, feedOverride?: SpeciesVec): BasicResult {
  const { core, actualPressureBar } = solveCore(input, feedOverride);
  const feedKmolH = sumVec(core.feed);
  const feedKgH = massKgH(core.feed);
  const vapourKmolH = sumVec(core.vapour);
  const vapourKgH = massKgH(core.vapour);
  const liquidKmolH = sumVec(core.liquid);
  const liquidKgH = massKgH(core.liquid);

  const rhoL = liquidDensity(core.x);
  const rhoV = vapourKmolH > 1e-9 ? vapourDensity(core.y, core.tempC, actualPressureBar) : vapourDensity(core.y, core.tempC, actualPressureBar);
  const vapourM3s = vapourKgH / 3600 / Math.max(1e-6, rhoV);
  const liquidM3h = liquidKgH / rhoL;

  const D = input.drumDiameterM;
  const area = (Math.PI * D * D) / 4;
  const foamDerate = 1 - 0.5 * (input.foamingPct / 100);
  const meshInPlace = input.demister !== 'none';
  const kSb = (meshInPlace ? V102.kMeshMs * V102.vacuumFactor : V102.kGravityMs) * foamDerate;
  const sbRoot = Math.sqrt(Math.max(0, rhoL - rhoV) / Math.max(1e-6, rhoV));
  const vMax = kSb * sbRoot;
  const vVap = vapourM3s / area;
  // A plugged pad passes the vapour through a third of its face, at three times the velocity
  const localFactor = input.demister === 'plugged' ? V102.pluggedVelocityFactor : 1;
  const load = vMax > 0 ? (vVap * localFactor) / vMax : 0;
  const minDiameterM = Math.sqrt((4 * vapourM3s * localFactor) / (Math.PI * Math.max(1e-6, vMax)));

  // Feed nozzle momentum (two-phase mixture density at the inlet)
  const qMixM3s = vapourM3s + liquidM3h / 3600;
  const rhoMix = qMixM3s > 0 ? (feedKgH / 3600) / qMixM3s : rhoL;
  const nozzleArea = (Math.PI * V102.inletNozzleIdM ** 2) / 4;
  const vNozzle = qMixM3s / nozzleArea;
  const inletMomentumPa = rhoMix * vNozzle * vNozzle;
  const inletMomentumLimitPa = input.inletDevice === 'vane' ? 6000 : 1400;

  // Froth: flashing vapour whips a foaming liquid into a layer that rises towards the internals
  const levelM = levelHeightM(input.levelSetPct);
  const foamHeightM = vapourKgH > 1e-6 ? 1.5 * (input.foamingPct / 100) * Math.sqrt(Math.min(2.5, vVap / 0.7)) : 0;
  const frothTopM = levelM + foamHeightM;
  const inletBottomM = V102.inletM - V102.inletNozzleIdM / 2;
  const clearToInletM = inletBottomM - frothTopM;
  const clearToMeshM = V102.meshM - frothTopM;

  // Entrainment: droplets lifted off the surface (cube of the gravity-section load), more from a
  // jet that overshoots its momentum limit, and gross when the froth reaches the feed or the pad.
  const gravLoad = vVap / Math.max(1e-6, V102.kGravityMs * foamDerate * sbRoot);
  let entrainFrac = (input.inletDevice === 'vane' ? 0.001 : 0.008) * Math.pow(gravLoad, 3);
  const momRatio = inletMomentumPa / inletMomentumLimitPa;
  if (momRatio > 1) entrainFrac *= 1 + 3 * (momRatio - 1);
  if (clearToInletM < 0.3) entrainFrac += 0.012 * Math.min(2, (0.3 - clearToInletM) / 0.3);
  if (clearToMeshM < 0.3) entrainFrac += 0.03 * Math.min(2, (0.3 - clearToMeshM) / 0.3);
  entrainFrac = Math.min(0.25, entrainFrac);
  const entrainedKgH = vapourKgH > 1e-6 ? entrainFrac * liquidKgH : 0;
  let eta = demisterEfficiency(input, load);
  // Froth in the pad drains through it rather than being caught
  if (clearToMeshM < 0.3) eta *= Math.max(0.15, Math.max(0, clearToMeshM) / 0.3);
  const carryOverKgH = entrainedKgH * (1 - eta);

  const pgMassFracL = (core.liquid.pg * SPECIES_DATA.pg.mw) / Math.max(1e-9, liquidKgH);
  const pgLossKgH = core.vapour.pg * SPECIES_DATA.pg.mw + carryOverKgH * pgMassFracL;

  // Mesh pad pressure drop: dry form drag at the local velocity, rising steeply once it loads up
  const vLocal = vVap * localFactor;
  const dryPa = meshInPlace ? 40 * 0.5 * rhoV * vLocal * vLocal : 0;
  const wetFactor = 1 + 8 * Math.pow(Math.max(0, load - 0.7), 2) + 20 * smoothstep(1.0, 1.5, load);
  const meshDpMbar = (dryPa * wetFactor * (input.demister === 'damaged' ? 0.3 : 1)) / 100;

  // Liquid section
  const holdup = liquidVolumeM3(D, levelM);
  const residenceMin = liquidM3h > 1e-6 ? (holdup / liquidM3h) * 60 : Infinity;
  const vHigh = liquidVolumeM3(D, levelHeightM(V102.alarms.lah));
  const vLow = liquidVolumeM3(D, levelHeightM(V102.alarms.lal));
  const feedM3h = feedKgH / rhoL;
  const surgeToHighMin = feedM3h > 1e-6 ? (Math.max(0, vHigh - holdup) / feedM3h) * 60 : Infinity;
  const surgeToLowMin = liquidM3h > 1e-6 ? (Math.max(0, holdup - vLow) / liquidM3h) * 60 : Infinity;

  // Control valves
  const pvDp = Math.max(0.002, actualPressureBar - V102.vacuumHeaderBar);
  const pvKvReq = vapourM3s > 0 ? (vapourM3s * 3600) * Math.sqrt(rhoV / (1000 * pvDp)) : 0;
  const pv105OpeningPct = !input.vacuumOn ? 100 : eqPctOpening(pvKvReq / V102.pv105Kv);
  const lvKvReq = liquidM3h * Math.sqrt(rhoL / (1000 * V102.lv105DpBar));
  const lv105OpeningPct = eqPctOpening(lvKvReq / V102.lv105Kv);

  // P-101 suction: saturated liquid, so only the static head counts
  const staticM = V102.skirtM - V102.p101CentrelineM + levelM;
  const qRatio = liquidM3h / V102.designLiquidM3h;
  const frictionM = V102.p101SuctionFrictionM0 * qRatio * qRatio;
  const subcoolHeadM = core.regime === 'subcooled'
    ? ((actualPressureBar - bubblePressureBar(core.x, core.tempC)) * 1e5) / (rhoL * G)
    : 0;
  const npshaM = Math.max(0, staticM - frictionM + Math.max(0, subcoolHeadM));
  const npshrM = V102.p101Npshr0M * (0.55 + 0.45 * qRatio * qRatio);
  const npshMarginRatio = npshaM / Math.max(0.1, npshrM);

  const poRecoveryPct = core.feed.po > 1e-9 ? (core.vapour.po / core.feed.po) * 100 : 100;
  const meohToVapourPct = core.feed.meoh > 1e-9 ? (core.vapour.meoh / core.feed.meoh) * 100 : 0;
  const feedBubblePressureBar = bubblePressureBar(core.z, input.feedTempC);
  const feedBubbleAtDrumC = core.bubbleTempC;

  const warnings: FlashWarning[] = [];
  const add = (code: FlashWarning['code'], severity: FlashWarning['severity'], message: string) =>
    warnings.push({ code, severity, message });

  if (!input.vacuumOn) {
    add('VACUUM_LOST', 'critical', `Vacuum lost: V-102 floats up to ${actualPressureBar.toFixed(2)} bar and the feed stops flashing.`);
  }
  if (core.regime === 'subcooled') {
    add('NO_FLASH', 'warning', `Nothing flashes: the feed boils at ${feedBubbleAtDrumC.toFixed(1)} °C at ${actualPressureBar.toFixed(2)} bar, above its ${input.feedTempC.toFixed(1)} °C.`);
  }
  const poToColumnKgH = core.liquid.po * SPECIES_DATA.po.mw;
  if (poToColumnKgH > FLASH_SPEC.maxPoToColumnKgH) {
    add('PO_SLIP', poToColumnKgH > 1.6 * FLASH_SPEC.maxPoToColumnKgH ? 'critical' : 'warning', `${poToColumnKgH.toFixed(0)} kg/h of PO goes on to T-101 (limit ${FLASH_SPEC.maxPoToColumnKgH} kg/h); only ${poRecoveryPct.toFixed(0)} % flashes off.`);
  }
  if (load > 1) {
    add('VAPOUR_OVERLOAD', 'critical', `Vapour at ${(load * 100).toFixed(0)} % of the Souders–Brown limit: droplets are swept up faster than they settle.`);
  } else if (load > FLASH_SPEC.maxLoadFrac) {
    add('VAPOUR_OVERLOAD', 'warning', `Vapour at ${(load * 100).toFixed(0)} % of the Souders–Brown limit: little margin left.`);
  }
  if (meshInPlace && load > 1.05) {
    add('MESH_FLOODING', 'critical', `The mesh pad is flooding (ΔP ${meshDpMbar.toFixed(1)} mbar) and re-entraining liquid.`);
  }
  if (input.demister === 'damaged') add('MESH_DAMAGED', 'critical', 'The mesh pad is torn: vapour bypasses it through the hole.');
  if (input.demister === 'plugged') add('MESH_PLUGGED', 'warning', `The mesh pad is fouled: ΔP ${meshDpMbar.toFixed(2)} mbar and the vapour squeezes through a third of its face.`);
  if (input.demister === 'none') add('NO_DEMISTER', 'warning', 'No mist eliminator: only gravity separates the droplets.');
  if (carryOverKgH > FLASH_SPEC.maxCarryOverKgH) {
    add('CARRY_OVER', carryOverKgH > 5 * FLASH_SPEC.maxCarryOverKgH ? 'critical' : 'warning', `${carryOverKgH.toFixed(1)} kg/h of liquid carries over into S-6, with ${pgLossKgH.toFixed(1)} kg/h of PG.`);
  }
  if (momRatio > 1) {
    add('INLET_MOMENTUM', 'warning', `Feed nozzle ρv² is ${inletMomentumPa.toFixed(0)} Pa, above the ${inletMomentumLimitPa} Pa limit for ${input.inletDevice === 'vane' ? 'a vane inlet' : 'a bare nozzle'}.`);
  }
  if (clearToInletM < 0.1 || clearToMeshM < 0.3) add('FROTH_HIGH', 'critical', `Froth top at ${frothTopM.toFixed(2)} m reaches the ${clearToMeshM < 0.3 ? 'mesh pad' : 'feed nozzle'}: liquid is swept straight overhead.`);
  if (input.foamingPct >= 30) add('FOAMING', input.foamingPct >= 60 ? 'critical' : 'warning', `Foam at ${input.foamingPct.toFixed(0)} %: the separating height and the allowable vapour velocity both shrink.`);
  if (residenceMin < FLASH_SPEC.minResidenceMin) {
    add('LOW_RESIDENCE', 'warning', `Liquid residence ${residenceMin.toFixed(1)} min, under the ${FLASH_SPEC.minResidenceMin} min that LIC-105 needs to ride out upsets.`);
  }
  if (input.levelSetPct >= V102.alarms.lah) add('HIGH_LEVEL', 'warning', `Level set at ${input.levelSetPct.toFixed(0)} %, at or above LAH-105.`);
  if (input.levelSetPct <= V102.alarms.lal) add('LOW_LEVEL', 'warning', `Level set at ${input.levelSetPct.toFixed(0)} %, at or below LAL-105: P-101 risks drawing a vortex.`);
  if (npshMarginRatio < FLASH_SPEC.minNpshMarginRatio) {
    add('NPSH_LOW', npshMarginRatio < 1.1 ? 'critical' : 'warning', `P-101 NPSHa ${npshaM.toFixed(2)} m against NPSHr ${npshrM.toFixed(2)} m: the liquid is at its boiling point, so only the drum's height feeds the pump.`);
  }
  if (input.vacuumOn && pv105OpeningPct >= 99 && vapourKmolH > 0.01) {
    add('PV_SATURATED', 'warning', 'PV-105 is wide open: the vacuum system cannot take this much vapour at this pressure.');
  }

  return {
    inputs: input,
    core,
    feedKmolH,
    feedKgH,
    vapourKmolH,
    vapourKgH,
    liquidKmolH,
    liquidKgH,
    vapourMolPct: feedKmolH > 0 ? (vapourKmolH / feedKmolH) * 100 : 0,
    vapourMassPct: feedKgH > 0 ? (vapourKgH / feedKgH) * 100 : 0,
    poRecoveryPct,
    meohToVapourPct,
    poToColumnKgH,
    flashCoolingC: input.feedTempC - core.tempC,
    feedBubbleAtDrumC,
    feedBubblePressureBar,
    rhoLKgM3: rhoL,
    rhoVKgM3: rhoV,
    vapourM3s,
    liquidM3h,
    kSbMs: kSb,
    vMaxMs: vMax,
    vapourVelocityMs: vVap,
    loadFrac: load,
    minDiameterM,
    inletMomentumPa,
    inletMomentumLimitPa,
    entrainedKgH,
    demisterEfficiency: eta,
    carryOverKgH,
    pgLossKgH,
    meshDpMbar,
    foamHeightM,
    frothTopM,
    levelPct: input.levelSetPct,
    levelM,
    liquidHoldupM3: holdup,
    residenceMin,
    surgeToHighMin,
    surgeToLowMin,
    pv105OpeningPct,
    lv105OpeningPct,
    actualPressureBar,
    npshaM,
    npshrM,
    npshMarginRatio,
    warnings,
  };
}

export const FLASH_SPEC = {
  /** PO allowed on to T-101 (kg/h). */
  maxPoToColumnKgH: 280,
  maxCarryOverKgH: 2,
  maxLoadFrac: 0.85,
  minResidenceMin: 5,
  minNpshMarginRatio: 1.3,
} as const;

const CACHE = new Map<string, FlashResult>();

function cacheKey(i: FlashInput): string {
  return [
    i.feedFlowKgH.toFixed(2),
    i.feedTempC.toFixed(3),
    i.feedPoMolPct.toFixed(4),
    i.drumPressureBar.toFixed(4),
    i.vacuumOn ? 1 : 0,
    i.levelSetPct.toFixed(2),
    i.drumDiameterM.toFixed(3),
    i.demister,
    i.inletDevice,
    i.foamingPct.toFixed(1),
  ].join('|');
}

export function solveFlash(raw: FlashInput): FlashResult {
  const input = { ...BASELINE_FLASH_INPUT, ...raw };
  const key = cacheKey(input);
  const hit = CACHE.get(key);
  if (hit) return hit;
  const res: FlashResult = { ...solveFlashBasic(input), curve: curveFor(input) };
  if (CACHE.size > 200) CACHE.delete(CACHE.keys().next().value as string);
  CACHE.set(key, res);
  return res;
}

/**
 * V-102 in the connected plant: the feed is S-3 exactly as E-100 delivers it (any composition),
 * without the pressure sweep the lab chart needs.
 */
export function solveFlashForFeed(input: FlashInput, feed: SpeciesVec): FlashResult {
  const inp = { ...BASELINE_FLASH_INPUT, ...input, feedFlowKgH: massKgH(feed), feedPoMolPct: (feed.po / Math.max(1e-12, sumVec(feed))) * 100 };
  return { ...solveFlashBasic(inp, feed), curve: [] };
}

export function flashInSpec(r: FlashResult): boolean {
  return (
    r.inputs.vacuumOn &&
    r.poToColumnKgH <= FLASH_SPEC.maxPoToColumnKgH &&
    r.carryOverKgH <= FLASH_SPEC.maxCarryOverKgH &&
    r.loadFrac <= FLASH_SPEC.maxLoadFrac &&
    r.residenceMin >= FLASH_SPEC.minResidenceMin &&
    r.npshMarginRatio >= FLASH_SPEC.minNpshMarginRatio
  );
}
