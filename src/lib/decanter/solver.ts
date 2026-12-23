/**
 * D-101 steady state: Stokes settling sets the smallest drop that lands in time, coalescence sets how
 * thick the emulsion band grows, and LV-101 sets where the interface stands. What does not separate
 * leaves with the wrong product, so both liquids always balance. Sources: src/data/decanter/provenance.json.
 */
import type {
  DecanterInput,
  DecanterRegime,
  DecanterResult,
  DecanterWarning,
  LayerStream,
  LiquidProperties,
} from './schema';

const G = 9.81;

/** The vessel as built (metres). Also the source for the 3D layout. */
export const D101 = {
  idM: 1.2,
  /** Tangent to tangent; the last 0.5 m is the biodiesel box behind the weir. */
  ttM: 3.6,
  settlingLengthM: 3.0,
  /** Weir crest above the vessel floor: the liquid level. */
  weirM: 1.0,
  packLengthM: 1.0,
  plateGapM: 0.04,
  /** Vessel floor above grade. */
  bottomY: 1.1,
  /** Most glycerol LV-101 can pass, wide open (m³/h). */
  valveMaxM3h: 2.0,
} as const;

export const DECANTER_SPEC = {
  maxGlycerolInBiodieselPct: 0.3,
  maxBiodieselInGlycerolPct: 5,
} as const;

/** The top of the band is drawn over the crest from this far below it; the outlet pulls from this far above. */
const SKIM_M = 0.12;
const DRAW_M = 0.1;
/** Volume share of glycerol drops packed in the band, and how much of the band lies above the interface. */
const BAND_HOLDUP = 0.6;
const BAND_ABOVE = 0.8;
/** Soap-free time for a layer of drops to merge at 40 °C (s), and the soap level that doubles it (ppm). */
const COALESCE_S = 350;
const SOAP_SCALE_PPM = 1000;
/** Biodiesel trapped inside the merging glycerol drops (volume share). */
const TRAPPED_OIL = 0.05;
/** Spread of the drop-size distribution (geometric standard deviation). */
const DROP_GSD = 1.8;
const VALVE_RANGEABILITY = 50;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const ramp = (v: number) => {
  const t = clamp(v, 0, 1);
  return t * t * (3 - 2 * t);
};
const andrade = (mu: number, refC: number, b: number, tempC: number) =>
  mu * Math.exp(b * (1 / (tempC + 273.15) - 1 / (refC + 273.15)));

export function liquidProperties(tempC: number): LiquidProperties {
  return {
    rhoLightKgM3: 880 - 0.73 * (tempC - 20),
    rhoHeavyKgM3: 1085 - 0.65 * (tempC - 20),
    muLightPaS: andrade(0.0039, 40, 2107, tempC),
    muHeavyPaS: andrade(0.026, 20, 3500, tempC),
  };
}

export function stokesVelocityMs(micron: number, deltaRho: number, muPaS: number): number {
  return (G * deltaRho * (micron * 1e-6) ** 2) / (18 * muPaS);
}

function stokesDiameterMicron(velocityMs: number, deltaRho: number, muPaS: number): number {
  return Math.sqrt((18 * muPaS * velocityMs) / (G * deltaRho)) * 1e6;
}

/** Volume share of a log-normal spray finer than `micron`. */
export function lognormalUndersize(micron: number, medianMicron: number): number {
  if (micron <= 0) return 0;
  const z = Math.log(micron / medianMicron) / (Math.log(DROP_GSD) * Math.SQRT2);
  // Abramowitz & Stegun 7.1.26, good to 1.5e-7.
  const t = 1 / (1 + 0.3275911 * Math.abs(z));
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-z * z);
  return 0.5 * (1 + (z < 0 ? -erf : erf));
}

/** Cross-section of the vessel filled to height `h` (m²). */
export function segmentAreaM2(h: number): number {
  const r = D101.idM / 2;
  const y = clamp(h, 0, D101.idM);
  return r * r * Math.acos((r - y) / r) - (r - y) * Math.sqrt(Math.max(0, 2 * r * y - y * y));
}

const chordM = (h: number) => 2 * Math.sqrt(Math.max(0, h * (D101.idM - h)));

export function solveDecanter(input: DecanterInput): DecanterResult {
  const p = liquidProperties(input.tempC);
  const dRho = p.rhoHeavyKgM3 - p.rhoLightKgM3;
  const heavyFeed = (input.feedFlowM3h * input.glycerolVolPct) / 100;
  const lightFeed = input.feedFlowM3h - heavyFeed;

  // Where the interface stands: the controller holds it unless the valve cannot pass the glycerol.
  const drained = input.levelValve === 'stuck_open';
  const backedUp = input.levelValve === 'stuck_shut' || (!drained && heavyFeed > D101.valveMaxM3h);
  const setM = (input.interfaceSetPct / 100) * D101.idM;
  const interfaceM = drained ? 0.02 : backedUp ? D101.weirM : setM;

  // The emulsion band: drops land faster than soap lets them merge.
  const landingArea = Math.max(0.2, chordM(setM)) * D101.settlingLengthM;
  const mergeS = COALESCE_S * (p.muLightPaS / liquidProperties(40).muLightPaS) * (1 + (input.soapPpm / SOAP_SCALE_PPM) ** 2);
  const bandM = Math.min(D101.weirM, (heavyFeed / 3600 / landingArea) * (mergeS / BAND_HOLDUP));
  const bandTopM = Math.min(D101.weirM, interfaceM + BAND_ABOVE * bandM);
  const bandBottomM = Math.max(0, interfaceM - (1 - BAND_ABOVE) * bandM);
  const clearLightM = D101.weirM - bandTopM;
  const clearHeavyM = bandBottomM;

  // Cut size: a drop must cross the clear layer in the time the liquid spends in it. In the plate pack
  // it only has to cross one gap, for the share of the length the pack takes up.
  const layerM = Math.max(0.01, clearLightM);
  const layerVol = (segmentAreaM2(D101.weirM) - segmentAreaM2(D101.weirM - layerM)) * D101.settlingLengthM;
  const layerS = (layerVol / lightFeed) * 3600;
  const packS = layerS * (D101.packLengthM / D101.settlingLengthM) * (1 - input.plateFoulingPct / 100);
  const openMs = layerM / layerS;
  const settleMs = packS > 0 ? Math.min(openMs, Math.min(D101.plateGapM, layerM) / packS) : openMs;
  const cutMicron = stokesDiameterMicron(settleMs, dRho, p.muLightPaS);
  const missed = lognormalUndersize(cutMicron, input.dropletMicron);

  const heavyLayerM = Math.max(0.01, clearHeavyM);
  const heavyS = ((segmentAreaM2(heavyLayerM) * D101.settlingLengthM) / heavyFeed) * 3600;
  const cutOilMicron = stokesDiameterMicron(heavyLayerM / heavyS, dRho, p.muHeavyPaS);

  const emulsionToLight = backedUp ? 1 : drained ? 0 : ramp((bandTopM - (D101.weirM - SKIM_M)) / SKIM_M);
  const emulsionToHeavy = backedUp ? 0 : drained ? 1 : ramp((DRAW_M - bandBottomM) / DRAW_M);

  // Volumes of each liquid leaving at the bottom; the rest goes over the weir.
  let glycerolDown: number;
  let oilDown: number;
  if (input.levelValve === 'stuck_shut') {
    glycerolDown = 0;
    oilDown = 0;
  } else if (backedUp) {
    glycerolDown = D101.valveMaxM3h;
    oilDown = 0;
  } else {
    glycerolDown = heavyFeed * (1 - missed) * (1 - emulsionToLight);
    const trapped = TRAPPED_OIL * lognormalUndersize(cutOilMicron, input.dropletMicron);
    const drawn = emulsionToHeavy * (1 / BAND_HOLDUP - 1);
    oilDown = drained
      ? clamp(D101.valveMaxM3h - glycerolDown, 0, lightFeed)
      : Math.min(lightFeed, glycerolDown * (trapped + drawn));
  }

  const stream = (oilM3h: number, glycerolM3h: number): LayerStream => ({
    oilKgH: oilM3h * p.rhoLightKgM3,
    glycerolKgH: glycerolM3h * p.rhoHeavyKgM3,
    volM3h: oilM3h + glycerolM3h,
  });
  const streams = {
    feed: stream(lightFeed, heavyFeed),
    light: stream(lightFeed - oilDown, heavyFeed - glycerolDown),
    heavy: stream(oilDown, glycerolDown),
  };
  const share = (part: number, whole: number) => (whole > 1e-9 ? (part / whole) * 100 : 0);
  const glycerolInBiodieselPct = share(heavyFeed - glycerolDown, streams.light.volM3h);
  const biodieselInGlycerolPct = share(oilDown, streams.heavy.volM3h);

  const valveFrac = streams.heavy.volM3h / D101.valveMaxM3h;
  const valveOpeningPct =
    input.levelValve === 'stuck_shut'
      ? 0
      : drained || valveFrac >= 1
        ? 100
        : clamp(100 * (1 + Math.log(Math.max(1e-6, valveFrac)) / Math.log(VALVE_RANGEABILITY)), 0, 100);

  const residenceLightMin = layerS / 60;
  const spec = DECANTER_SPEC;
  const offSpec =
    glycerolInBiodieselPct > spec.maxGlycerolInBiodieselPct || biodieselInGlycerolPct > spec.maxBiodieselInGlycerolPct;
  const regime: DecanterRegime = drained
    ? 'interface_lost'
    : backedUp
      ? 'glycerol_over_weir'
      : emulsionToLight > 0.02
        ? 'emulsion_carryover'
        : offSpec
          ? 'off_spec'
          : 'separating';

  const warnings: DecanterWarning[] = [];
  const warn = (on: boolean, code: DecanterWarning['code'], severity: DecanterWarning['severity'], message: string) => {
    if (on) warnings.push({ code, severity, message });
  };
  warn(drained, 'INTERFACE_LOST', 'critical', 'LV-101 is stuck open: the glycerol layer has drained and biodiesel is leaving with it.');
  warn(backedUp, 'INTERFACE_HIGH', 'critical', 'The interface has reached the weir: glycerol is flowing into the biodiesel.');
  warn(regime === 'emulsion_carryover', 'EMULSION_OVERFLOW', 'critical', `The emulsion band is ${bandM.toFixed(2)} m thick and is spilling over the weir.`);
  warn(regime !== 'emulsion_carryover' && !backedUp && !drained && bandM > 0.2, 'EMULSION_BAND', 'warning', `The emulsion band has grown to ${bandM.toFixed(2)} m.`);
  warn(
    glycerolInBiodieselPct > spec.maxGlycerolInBiodieselPct,
    'GLYCEROL_CARRYOVER',
    glycerolInBiodieselPct > 1 ? 'critical' : 'warning',
    `The biodiesel carries ${glycerolInBiodieselPct.toFixed(2)} % glycerol (limit ${spec.maxGlycerolInBiodieselPct} %).`,
  );
  warn(!drained && biodieselInGlycerolPct > spec.maxBiodieselInGlycerolPct, 'OIL_LOSS', 'warning', `The glycerol carries ${biodieselInGlycerolPct.toFixed(1)} % biodiesel (limit ${spec.maxBiodieselInGlycerolPct} %).`);
  warn(!backedUp && residenceLightMin < 15, 'SHORT_RESIDENCE', 'warning', `The biodiesel has only ${residenceLightMin.toFixed(0)} min to settle.`);
  warn(input.plateFoulingPct > 40, 'PLATES_FOULED', 'warning', `${input.plateFoulingPct.toFixed(0)} % of the plate channels are blocked.`);
  warn(input.tempC < 40, 'COLD_FEED', 'warning', `At ${input.tempC.toFixed(0)} °C the biodiesel is thick and drops fall slowly.`);

  return {
    inputs: input,
    props: p,
    regime,
    lightFeedM3h: lightFeed,
    heavyFeedM3h: heavyFeed,
    interfaceM,
    interfacePct: (interfaceM / D101.idM) * 100,
    bandM,
    bandTopM,
    bandBottomM,
    clearLightM,
    clearHeavyM,
    clearLightVolM3: layerVol,
    residenceLightMin,
    residenceHeavyMin: heavyS / 60,
    medianSettleMmS: stokesVelocityMs(input.dropletMicron, dRho, p.muLightPaS) * 1000,
    cutMicron,
    cutReynolds: (p.rhoLightKgM3 * settleMs * cutMicron * 1e-6) / p.muLightPaS,
    cutOilMicron,
    emulsionToLight,
    emulsionToHeavy,
    glycerolInBiodieselPct,
    biodieselInGlycerolPct,
    biodieselLossKgH: streams.heavy.oilKgH,
    streams,
    valveOpeningPct,
    minutesToWeir:
      (Math.max(0, segmentAreaM2(D101.weirM) - segmentAreaM2(interfaceM)) * D101.settlingLengthM * 60) / heavyFeed,
    heavyLegM: interfaceM + ((D101.weirM - interfaceM) * p.rhoLightKgM3) / p.rhoHeavyKgM3,
    warnings,
  };
}

export function decanterInSpec(r: DecanterResult): boolean {
  return r.regime === 'separating';
}
