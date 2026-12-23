/** Inputs, results and catalogue shapes for D-101, the biodiesel / glycerol gravity decanter. */

export type LevelValveState = 'auto' | 'stuck_shut' | 'stuck_open';

export interface DecanterInput {
  /** Mixed feed from the reactor (m³/h). */
  feedFlowM3h: number;
  /** Glycerol-rich layer in the feed (vol %). */
  glycerolVolPct: number;
  tempC: number;
  /** Volume-median glycerol drop size arriving in the vessel (µm); set by upstream mixing. */
  dropletMicron: number;
  /** Soap, the by-product that stops drops from merging (ppm by mass). */
  soapPpm: number;
  /** LIC-101 set point: interface height as % of the vessel bore. */
  interfaceSetPct: number;
  /** LV-101, the glycerol outlet valve. */
  levelValve: LevelValveState;
  /** Share of the plate pack's channels blocked (%). */
  plateFoulingPct: number;
}

export interface LiquidProperties {
  rhoLightKgM3: number;
  rhoHeavyKgM3: number;
  muLightPaS: number;
  muHeavyPaS: number;
}

export interface LayerStream {
  oilKgH: number;
  glycerolKgH: number;
  volM3h: number;
}

export type DecanterRegime =
  | 'separating'
  | 'off_spec'
  | 'emulsion_carryover'
  | 'glycerol_over_weir'
  | 'interface_lost';

export type DecanterWarningCode =
  | 'GLYCEROL_CARRYOVER'
  | 'EMULSION_BAND'
  | 'EMULSION_OVERFLOW'
  | 'INTERFACE_HIGH'
  | 'INTERFACE_LOST'
  | 'OIL_LOSS'
  | 'SHORT_RESIDENCE'
  | 'PLATES_FOULED'
  | 'COLD_FEED';

export interface DecanterWarning {
  code: DecanterWarningCode;
  severity: 'info' | 'warning' | 'critical';
  message: string;
}

export interface DecanterResult {
  inputs: DecanterInput;
  props: LiquidProperties;
  regime: DecanterRegime;
  lightFeedM3h: number;
  heavyFeedM3h: number;
  /** Interface height above the vessel floor (m) and as LT-101 reads it (% of bore). */
  interfaceM: number;
  interfacePct: number;
  /** Emulsion band (unmerged drops) lying around the interface. */
  bandM: number;
  bandTopM: number;
  bandBottomM: number;
  /** Clear biodiesel above the band and clear glycerol below it. */
  clearLightM: number;
  clearHeavyM: number;
  clearLightVolM3: number;
  residenceLightMin: number;
  residenceHeavyMin: number;
  /** How fast the median drop falls (mm/s). */
  medianSettleMmS: number;
  /** Smallest glycerol drop that reaches the interface in time (µm). */
  cutMicron: number;
  cutReynolds: number;
  /** Smallest biodiesel drop that escapes the glycerol layer in time (µm). */
  cutOilMicron: number;
  /** Shares of the emulsion band drawn off with each product, 0..1. */
  emulsionToLight: number;
  emulsionToHeavy: number;
  glycerolInBiodieselPct: number;
  biodieselInGlycerolPct: number;
  biodieselLossKgH: number;
  streams: { feed: LayerStream; light: LayerStream; heavy: LayerStream };
  valveOpeningPct: number;
  /** If the glycerol valve shut now, minutes until the interface reaches the weir. */
  minutesToWeir: number;
  /** Height of an open glycerol leg that would hold this interface without a valve (m). */
  heavyLegM: number;
  warnings: DecanterWarning[];
}

export interface DecanterComponentRecord {
  id: string;
  tag: string;
  title: string;
  tier: 'core' | 'hydraulic' | 'instrumentation';
  summary: string;
  detail: string;
  equation: string;
  cameraPreset: string;
  provenanceIds: string[];
  liveValues: Record<string, string>;
}

export interface DecanterProvenanceCatalog {
  entries: Array<{ id: string; label: string; category: string; citation: string; equation: string; scope: string }>;
  modelBoundaries: string[];
}

/** Design point: reactor effluent at 55 °C, an eighth of it glycerol. */
export const BASELINE_DECANTER_INPUT: DecanterInput = {
  feedFlowM3h: 4,
  glycerolVolPct: 12,
  tempC: 55,
  dropletMicron: 180,
  soapPpm: 600,
  interfaceSetPct: 35,
  levelValve: 'auto',
  plateFoulingPct: 0,
};

export const DECANTER_INPUT_LIMITS = {
  feedFlowM3h: [1, 14],
  glycerolVolPct: [4, 25],
  tempC: [20, 62],
  dropletMicron: [40, 400],
  soapPpm: [0, 10_000],
  interfaceSetPct: [10, 75],
  plateFoulingPct: [0, 100],
} as const;
