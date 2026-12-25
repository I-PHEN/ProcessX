/**
 * Shared types for ProcessX's interactive 3D distillation column viewer.
 */

import type { PlantFlows } from '@/lib/plant/flows';
import type { CoolerResult } from '@/lib/plant/productCooler';
import type { TankId, TankSimState } from '@/lib/plant/tanks';

export type ShellMode = 'assembled' | 'cutaway' | 'glass';

export const COLOR_MODES_3D = [
  'realistic',
  'composition',
  'temperature',
  'fouling',
  'conversion',
  'pressure',
  'npsh',
  'load',
] as const;

export type ColorMode3D = (typeof COLOR_MODES_3D)[number];

export interface CameraPreset {
  id: string;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
  fov?: number;
  /** The parts this view's button lights, the one it is named after first. None for the whole machine. */
  partIds?: readonly string[];
  /**
   * On tall screens the stage swings the camera toward the scene's long axis (`frameLongAxis`).
   * False keeps this preset's own angle there, for views aimed between other units.
   */
  portraitSwing?: boolean;
}

export interface EquipmentPart3D {
  id: string;
  tag: string;
  title: string;
  summary: string;
  detail: string;
  equation?: string;
  presetId?: string;
}

export interface StageOverlays3D {
  flowPath: boolean;
  heatPath: boolean;
  isolate: boolean;
  ghost?: boolean;
  pidTags?: boolean;
  /**
   * R-100's circulation tracers, drawn while `flowPath` is on. The home page tour sets this false
   * to keep the pipe flow chevrons without the particles; unset means shown.
   */
  reactorTracers?: boolean;
  explode: number; // 0..1 continuous 3-stage CAD teardown
}

export const DEFAULT_OVERLAYS_3D: StageOverlays3D = {
  flowPath: false,
  heatPath: false,
  isolate: false,
  ghost: false,
  pidTags: false,
  explode: 0,
};

/** A live-value label pinned in 3D by a director step (or, later, by Gibbs). */
export interface StageLabel3D {
  /** Sit beside the part on a short pointer line, so the label never covers what it names. */
  side?: 'left' | 'right';
  id: string;
  position: [number, number, number];
  title: string;
  value: string;
}

export interface ModelEntry {
  id: string;
  src?: string;
  component?: 'distillation-column' | 'shell-and-tube' | 'cstr-reactor' | 'plant-bay' | 'centrifugal-pump' | 'flash-drum' | 'gravity-decanter' | 'steam-boiler' | 'gas-compressor' | 'power-station' | 'steam-turbine' | 'electric-generator' | 'cooling-tower';
  title: string;
  blurb: string;
  credit: string;
  dims: [number, number, number];
  cutaway?: boolean;
  cutawayCaption: string;
}

export const DISTILLATION_MODEL_ENTRY: ModelEntry = {
  id: 'distillation-column',
  component: 'distillation-column',
  title: 'Sieve-Tray Distillation Assembly (T-101 · E-102 · V-101 · E-103)',
  blurb:
    'A complete staged benzene–toluene separation system. Vapor rises through perforated sieve trays while reflux cascades over outlet weirs and downcomer aprons, coupled to overhead condenser E-102, reflux drum V-101, and TEMA-K kettle reboiler E-103.',
  credit: 'Procedural PBR distillation assembly · Slate-Petrol cladding · live PR-EOS / McCabe–Thiele stage state',
  dims: [3.15, 5.85, 1.85],
  cutaway: true,
  cutawayCaption: 'SECTIONED · SIEVE TRAYS · DOWNCOMERS · OVERHEAD CONDENSER · KETTLE REBOILER',
};

export const SHELL_AND_TUBE_MODEL_ENTRY: ModelEntry = {
  id: 'shell-and-tube',
  component: 'shell-and-tube',
  title: 'TEMA-AES Shell & Tube Cooler (E-100 · Toluene / Cooling Water)',
  blurb:
    'A 1:1 metric TEMA-AES process cooler with a pull-through copper tube bundle, segmental baffles, pass-partitioned front channel head, and bolted flanges driven by ε-NTU, LMTD Ft, Gnielinski, and Bell–Delaware correlations.',
  credit: 'Procedural PBR exchanger rig · Copper C12200 bundle · live Bell–Delaware / ε-NTU solver state',
  dims: [1.1, 1.25, 3.25],
  cutaway: true,
  cutawayCaption: 'TEMA-AES · SEGMENTAL BAFFLES · COPPER BUNDLE · BELL–DELAWARE',
};

export const CSTR_MODEL_ENTRY: ModelEntry = {
  id: 'cstr-reactor',
  component: 'cstr-reactor',
  title: 'ASME VIII Jacketed Exothermic CSTR (R-100 · PO Hydrolysis)',
  blurb:
    'A 1:1 metric 2.5 m³ 316L stainless-steel agitated reactor with a spiral-baffle SA-516-70 cooling jacket, Rushton + 45° PBT dual impellers, Plan 53A mechanical seal pot, PSV-100 relief stack, and live van Heerden / RK4 dynamic ODE physics.',
  credit: 'Procedural PBR reactor rig · 316L SS / SA-516-70 jacket · live Fogler kinetics & RK4 ODE state',
  dims: [3.2, 4.6, 2.2],
  cutaway: true,
  cutawayCaption: 'ASME VIII · SPIRAL JACKET · RUSHTON + PBT · VAN HEERDEN & RK4 ODE',
};

export interface Cstr3dState {
  tempC: number;
  jacketTempC: number;
  jacketInletTempC: number;
  jacketOutletTempC: number;
  conversion: number;
  qGenKW: number;
  qJacketKW: number;
  actualRpm: number;
  bafflesInstalled: boolean;
  vortexDepthNorm: number;
  effectiveMixFrac: number;
  hotspotDeltaC: number;
  jacketVelocityMs: number;
  jacketFouling: number;
  foulingSharePct: number;
  tv100OpeningPct: number;
  fv100OpeningPct: number;
  vesselPressureBar: number;
  boilIntensity: number;
  psvLiftFrac: number;
  psvVentKgS: number;
  safetyRegime: string;
  warnings: string[];
  /** Liquid through the tank and water through the jacket (m³/s), for the Flow arrows. */
  feedM3s?: number;
  coolantM3s?: number;
}

export const PUMP_MODEL_ENTRY: ModelEntry = {
  id: 'centrifugal-pump',
  component: 'centrifugal-pump',
  title: 'ISO 2858 End-Suction Feed Pump Skid (P-100A/B · T-100 · FV-100)',
  blurb:
    'A 1:1 metric back pull-out 40-200 centrifugal pump on a VFD, with an installed spare, feed tank, basket strainer, check valve and equal-percentage control valve, driven by live affinity-law, NPSH and Darcy–Weisbach physics.',
  credit: 'Procedural PBR pump skid · ductile-iron volute, bronze impeller · live pump/system curve solver',
  dims: [5.2, 2.7, 2.2],
  cutaway: true,
  cutawayCaption: 'END SUCTION · VOLUTE · CLOSED IMPELLER · NPSH & AFFINITY LAWS',
};

export interface Pump3dState {
  /** Shaft speed of each pump (rpm, signed: negative turns backwards). */
  speedRpmA: number;
  speedRpmB: number;
  impellerDiaMm: number;
  flowM3h: number;
  /** Flow per pump over its BEP flow. */
  bepRatio: number;
  headM: number;
  suctionPressureBarG: number;
  dischargePressureBarG: number;
  /** Pressure after FV-100 (bar gauge). */
  downstreamPressureBarG: number;
  suctionVelocityMs: number;
  dischargeVelocityMs: number;
  npshMarginRatio: number;
  /** NPSH available and required at this flow (m); drive the NPSH column in the NPSH view. */
  npshaM?: number;
  npshrM?: number;
  cavitationIntensity: number;
  gasVolPct: number;
  vibrationMmS: number;
  tankLevelM: number;
  valveOpeningPct: number;
  suctionValveOpeningPct: number;
  strainerBlockagePct: number;
  wearRingClearanceMm: number;
  pumpsRunning: 1 | 2;
  /** Only the spare is working. */
  onSpare?: boolean;
  motorLoadPct: number;
  liquidTempC: number;
  /** Steady liquid temperature rise through the pump (°C). */
  temperatureRiseC: number;
  /** Casing heat-up rate with no flow (°C/min); the model integrates it while deadheaded. */
  deadheadHeatingCPerMin: number;
  deadhead: boolean;
  warnings: string[];
}

export interface HeatExchanger3dState {
  tHotInC: number;
  tHotOutC: number;
  tColdInC: number;
  tColdOutC: number;
  dutyMW: number;
  uOverall: number;
  foulingFactor: number;
  foulingSharePct: number;
  baffleCount: number;
  baffleCutPct: number;
  pluggedTubePct: number;
  flowArrangement: 'counter-current' | 'co-current';
  tubePasses: 1 | 2;
  vShellMs: number;
  vTubeMs: number;
  deltaPShellKPa: number;
  deltaPTubeKPa: number;
  bypassFraction: number;
  axialTempsHot: number[];
  axialTempsCold: number[];
  axialFluxNorm: number[];
  warnings: string[];
}

export interface Distill3dState {
  stages: number;
  feedStage: number;
  reflux: number;
  rmin: number;
  pinched: boolean;
  xD: number;
  xB: number;
  V: number;
  L: number;
  Vbar: number;
  Lbar: number;
  QcMW: number;
  QrMW: number;
  stageX: number[];
  stageY: number[];
  stageTempC: number[];
  heaterTC?: number;
  feedBenzene?: number;
  topPressureBar?: number;
  columnDeltaPBar?: number;
  q?: number;
  floodFrac?: number;
  downcomerBackupFrac?: number;
  weepRatio?: number;
  hydraulicRegime?: string;
}

export const FLASH_MODEL_ENTRY: ModelEntry = {
  id: 'flash-drum',
  component: 'flash-drum',
  title: 'Vertical Vacuum Flash Drum (V-102 · E-106 · P-101)',
  blurb:
    'A 1.2 m by 3.0 m vertical knock-out drum on a 1.8 m skirt with a vane inlet device, knitted wire mesh pad and vortex breaker, held under vacuum by PIC-105 and level-controlled by LIC-105, driven by live Rachford–Rice, adiabatic flash and Souders–Brown physics.',
  credit: 'Procedural PBR drum · SA-516-70 shell, 316L mesh pad · live adiabatic flash and carry-over solver',
  dims: [4.2, 6.2, 2.6],
  cutaway: true,
  cutawayCaption: 'VANE INLET · MESH PAD · VORTEX BREAKER · RACHFORD–RICE & SOUDERS–BROWN',
};

export interface Flash3dState {
  /** V-102 in the line (plant); always true in the lab. */
  inService: boolean;
  levelPct: number;
  /** Liquid height above the bottom tangent line (m). */
  levelM: number;
  foamHeightM: number;
  tempC: number;
  feedTempC: number;
  pressureBar: number;
  vacuumOn: boolean;
  /** Vapour leaving as a fraction of the feed (mol %). */
  vapourMolPct: number;
  vapourVelocityMs: number;
  loadFrac: number;
  /** Liquid lifted towards the mesh pad (kg/h). */
  entrainedKgH: number;
  /** Liquid leaving with the vapour (kg/h). */
  carryOverKgH: number;
  demister: 'mesh' | 'plugged' | 'damaged' | 'none';
  inletDevice: 'vane' | 'none';
  flashing: boolean;
  /** PO mole fraction in the vapour (0..1), for the vapour tint. */
  yPo: number;
  poRecoveryPct: number;
  meshDpMbar: number;
  pv105OpeningPct: number;
  lv105OpeningPct: number;
  fv300OpeningPct: number;
  npshMarginRatio: number;
  liquidM3h: number;
  /** Feed as liquid, and the vapour off the top at drum pressure (m³/s), for the Flow arrows. */
  feedM3s?: number;
  vapourM3s?: number;
  warnings: string[];
}

export const DECANTER_MODEL_ENTRY: ModelEntry = {
  id: 'gravity-decanter',
  component: 'gravity-decanter',
  title: 'Horizontal Gravity Decanter (D-101 · LV-101)',
  blurb:
    'A 1.2 m by 3.6 m horizontal decanter with an inlet diverter, a coalescing plate pack and an overflow weir, splitting biodiesel from glycerol with live Stokes settling and emulsion physics.',
  credit: 'Procedural PBR vessel · live settling, coalescence and interface-level solver',
  dims: [5.8, 2.8, 1.8],
  cutaway: true,
  cutawayCaption: 'DIVERTER · PLATE PACK · WEIR · STOKES SETTLING',
};

export interface Decanter3dState {
  /** Heights above the vessel floor (m). */
  interfaceM: number;
  bandTopM: number;
  bandBottomM: number;
  lightFeedM3h: number;
  medianSettleMmS: number;
  /** Share of the glycerol feed leaving with the biodiesel, 0..1. */
  missedShare: number;
  glycerolInBiodieselPct: number;
  biodieselInGlycerolPct: number;
  valveOpeningPct: number;
  plateFoulingPct: number;
  tempC: number;
  /** Volumes in and out (m³/h), for the Flow arrows. */
  feedM3h: number;
  biodieselM3h: number;
  glycerolM3h: number;
}

export const BOILER_MODEL_ENTRY: ModelEntry = {
  id: 'steam-boiler',
  component: 'steam-boiler',
  title: 'D-type Water-tube Steam Boiler (B-101)',
  blurb:
    'A natural-gas package boiler making 10 t/h of saturated steam: steam drum over mud drum, a D-shaped tube wall round the flame, and a generating bank between the drums.',
  credit: 'Procedural PBR boiler · live combustion, radiation, steam-table and tube-metal solver',
  dims: [6.2, 5.6, 3.8],
  cutaway: true,
  cutawayCaption: 'STEAM DRUM · TUBE WALL · FLAME · GENERATING BANK · MUD DRUM',
};

export interface PlantBay3dState {
  focusedUnit: 'overview' | 'r100' | 'e100' | 't101';
  cstrState: Cstr3dState;
  hxState: HeatExchanger3dState;
  distillState: Distill3dState;
  s2TempC: number;
  s2MassFlowKgS: number;
  s2Alarm: boolean;
  s3TempC: number;
  s3MassFlowKgS: number;
  s3VaporFrac: number;
  s3Alarm: boolean;
  /** P-100 feeding S-1 to R-100; omitted by older callers. */
  pumpState?: Pump3dState;
  /** V-102 on S-3; omitted by older callers. */
  flashState?: Flash3dState;
  v102Status?: 'in_spec' | 'warning' | 'alarm';
  r100Status: 'in_spec' | 'warning' | 'alarm';
  e100Status: 'in_spec' | 'warning' | 'alarm';
  t101Status: 'in_spec' | 'warning' | 'alarm';
  /**
   * Home page tour: every unit keeps the stage's shell, colour and overlays, so moving the
   * focus from one unit to the next never swaps a cutaway for a closed shell mid-camera-move.
   */
  revealAll?: boolean;
  /** Running tank farm (T-100, T-102); read every frame by the 3D, never copied. */
  tankSim?: TankSimState;
  /** E-104 as last solved; read for TV-104's opening and TI-104. */
  productCooler?: { readonly cooler: CoolerResult };
  /** Tank shown opened up (camera on it and a cutaway or glass view). */
  openTank?: TankId | null;
  /** V-102 view: open the drum in cutaway or glass like a tank view. */
  openV102?: boolean;
  /** P-100 view: open the feed pump the same way. */
  openP100?: boolean;
  /** What moves in each line, for the Flow arrows. */
  flows?: PlantFlows;
}

export const PLANT_BAY_MODEL_ENTRY: ModelEntry = {
  id: 'plant-bay',
  component: 'plant-bay',
  title: 'Connected Propylene Glycol Plant (R-100 → E-100 → T-101)',
  blurb:
    'Integrated 1:1 metric process train coupling exothermic PO hydrolysis (R-100), TEMA-AES effluent conditioning (E-100), and vacuum product recovery (T-101) with live stream transfer and Smart-LOD 3D cutaways.',
  credit:
    'Connected 3-Unit Flowsheet · R-100 / E-100 / T-101 · Sequential 1st-Principles Plant Solver',
  dims: [27.6, 5.95, 7.0],
  cutaway: true,
  cutawayCaption: 'CONNECTED PG PLANT · S-1 → R-100 → S-2 → E-100 → S-3 → T-101 → PG PRODUCT',
};

export const COMPRESSOR_MODEL_ENTRY: ModelEntry = {
  id: 'gas-compressor',
  component: 'gas-compressor',
  title: 'Centrifugal Gas Compressor (K-101)',
  blurb:
    'A three-wheel centrifugal compressor lifting natural gas for a pipeline: motor and gearbox, wheels, diffusers and volute in one barrel, a gas cooler, and the anti-surge recycle that keeps it breathing.',
  credit: 'Procedural PBR compressor · live real-gas, performance-map and Greitzer surge solver',
  dims: [8.4, 3.6, 2.6],
  cutaway: true,
  cutawayCaption: 'THREE WHEELS · DIFFUSERS · VOLUTE · ANTI-SURGE RECYCLE',
};

export const POWER_STATION_MODEL_ENTRY: ModelEntry = {
  id: 'power-station',
  component: 'power-station',
  title: 'Steam power station and the city it lights',
  blurb: 'Fire, steam, spin and light: a 40 MW station with an opened turbine, a cooling tower and a night city across the river.',
  credit: 'Procedural scene, drawn at about a quarter of real size · live IF97 steam cycle',
  dims: [28, 9.4, 14],
  cutaway: true,
  cutawayCaption: 'BOILER · TURBINE · GENERATOR · CONDENSER · COOLING TOWER · CITY',
};

export const STEAM_TURBINE_MODEL_ENTRY: ModelEntry = {
  id: 'steam-turbine',
  component: 'steam-turbine',
  title: 'Condensing Steam Turbine (ST-101)',
  blurb: 'A 40 MW steam turbine opened at the front: nine growing rows of blades, governor and stop valves, bearings and a vacuum exhaust.',
  credit: 'Procedural PBR turbine · live IF97 expansion, Stodola flow and overspeed solver',
  dims: [8, 3.6, 3],
  cutaway: true,
  cutawayCaption: 'NINE ROWS · GOVERNOR VALVE · STOP VALVE · VACUUM EXHAUST',
};

export const GENERATOR_MODEL_ENTRY: ModelEntry = {
  id: 'electric-generator',
  component: 'electric-generator',
  title: 'Synchronous Generator (G-101)',
  blurb: 'A two-pole generator opened at the front: a spinning magnet inside coils of copper, its field supply, its air coolers and the switch to the grid.',
  credit: 'Procedural PBR generator · live round-rotor, stability and heating solver',
  dims: [6.4, 3.2, 2.8],
  cutaway: true,
  cutawayCaption: 'MAGNET · COPPER COILS · AIR COOLERS · GRID SWITCH',
};

export const COOLING_TOWER_MODEL_ENTRY: ModelEntry = {
  id: 'cooling-tower',
  component: 'cooling-tower',
  title: 'Natural-draught Cooling Tower (CT-101)',
  blurb: 'A waisted concrete shell with its lower front opened: spray pipes, packing, falling water and the pool below, with no fan anywhere.',
  credit: 'Procedural PBR tower, drawn at about a tenth of real size · live psychrometric, draught and salt solver',
  dims: [6, 6.2, 5],
  cutaway: true,
  cutawayCaption: 'SPRAYS · PACKING · POOL · RISING CLOUD',
};
