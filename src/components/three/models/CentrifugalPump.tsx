'use client';

/**
 * CentrifugalPump: 1:1 metric P-100 feed pump skid.
 *
 * - P-100A: ISO 2858 40-200 back pull-out end-suction pump. Spiral volute casing with DN50 axial
 *   suction and DN40 top discharge, closed 6-vane bronze impeller (Ø = live trim), wear rings,
 *   cartridge seal, oil-bath bearing frame, spacer coupling under a guard, 7.5 kW TEFC motor,
 *   grouted baseplate on a concrete plinth.
 * - P-100B: identical installed spare on a parallel branch.
 * - T-100 feed tank → suction header → HV-101 gate → Y-100 basket strainer → eccentric reducer →
 *   pump; discharge → NRV-100 swing check → gate → rack → FV-100 globe control valve → FT-100
 *   magmeter → to R-100. VFD-100 cabinet with a live speed display.
 * - Cutaway opens the camera side of the volute; glass makes the casing and suction see-through.
 * - Teardown is the real back pull-out sequence: guard and spacer off, motor back and rotor out,
 *   impeller off the shaft.
 * - Live state: impeller speed and direction, flow particles at line velocity, cavitation vapour
 *   at the eye, entrained-gas bubbles in the suction, casing heat when deadheaded, rotor shake at
 *   zone C/D vibration, gauge dials, tank level, valve stem position and pressure colouring.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { approach } from '@/lib/three/motion';
import { createWaterFlowMaterial } from '@/lib/three/flowShaders';
import { createGaugeDialTexture, createGhostMaterialSet, createIndustrialMaterialSet } from '@/lib/three/pbr';
import { buildPumpSpatialTargets, computePumpHighlightRing } from '@/lib/three/pumpSpatial';
import { computeTeardownFactors } from '@/lib/three/spatialRegistry';
import type { StageProbeHit } from '@/lib/three/probe';
import {
  DEFAULT_OVERLAYS_3D,
  type ColorMode3D,
  type Pump3dState,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import { LitMaterials } from '@/lib/three/litMaterials';
import { partFocus } from '@/lib/three/partFocus';
import { useSafeDispose } from '@/lib/three/useDispose';
import {
  AXIS_Y,
  BASE_TOP_Y,
  BEARING_FRAME_X,
  CASING_BACK_X,
  CASING_FRONT_X,
  CASING_R_MAX,
  CASING_X,
  CHECK_VALVE_Y,
  COUPLING_X,
  DISCHARGE_GATE_Y,
  DISCHARGE_NOZZLE_TOP_Y,
  DISCHARGE_PIPE_R,
  DISCHARGE_Y,
  FT100_X,
  FV100_X,
  HV101_X,
  IMPELLER_R,
  IMPELLER_X,
  LINE_END_X,
  MOTOR_R,
  MOTOR_X,
  PI101_X,
  PLINTH_TOP_Y,
  PUMP_B_Z,
  PUMP_SUCTION_R,
  REDUCER_START_X,
  STRAINER_X,
  SUCTION_FLANGE_X,
  SUCTION_HEADER_X,
  SUCTION_PIPE_R,
  SUCTION_Y,
  TANK_BOTTOM_Y,
  TANK_HEIGHT,
  TANK_R,
  TANK_X,
  TANK_Z,
  TEARDOWN,
  VFD_POS,
} from '@/lib/pump/layout';
import {
  createAxialRing,
  createImpellerGeometry,
  createLabelTexture,
  createMotorFinsGeometry,
  createPipeRun,
  createVoluteGeometry,
  createXCylinder,
} from './pumpGeometry';

const NO_RAYCAST: THREE.Object3D['raycast'] = () => null;

/** Visual spin rate: real speed is far too fast to read, so the impeller turns at ~2 rev/s at 2950 rpm. */
const SPIN_REV_PER_S_AT_RATED = 2.0;
const RATED_RPM = 2950;
const FLOW_COUNT = 36;
const CAV_COUNT = 40;
const GAS_COUNT = 28;
/** NPSH column on the suction line (NPSH view): where it stands, how tall, metres of column per metre of head. */
const NPSH_X = -1.06;
const NPSH_BASE_Y = SUCTION_Y + SUCTION_PIPE_R;
const NPSH_COLUMN_H = 1.05;
const NPSH_SCALE = 0.07;
/** Cutaway leaves this arc of the casing (degrees in the casing plane; the camera side is open). */
const CUT_KEEP: [number, number] = [-95, 112];

const DEFAULT_PUMP_STATE: Pump3dState = {
  speedRpmA: 2950,
  speedRpmB: 0,
  impellerDiaMm: 209,
  flowM3h: 14.6,
  bepRatio: 0.77,
  headM: 53,
  suctionPressureBarG: 0.22,
  dischargePressureBarG: 5.4,
  downstreamPressureBarG: 2.7,
  suctionVelocityMs: 0.85,
  dischargeVelocityMs: 1.87,
  npshMarginRatio: 7.5,
  cavitationIntensity: 0,
  gasVolPct: 0,
  vibrationMmS: 1.6,
  tankLevelM: 2.5,
  valveOpeningPct: 63,
  suctionValveOpeningPct: 100,
  strainerBlockagePct: 0,
  wearRingClearanceMm: 0.3,
  pumpsRunning: 1,
  motorLoadPct: 46,
  liquidTempC: 20,
  temperatureRiseC: 0.1,
  deadheadHeatingCPerMin: 3,
  deadhead: false,
  warnings: [],
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** -1 barg deep blue → 0 cyan → 3 green → 6 amber → 9 red. */
function pressureColor(barg: number, out: THREE.Color): THREE.Color {
  const f = clamp01((barg + 1) / 9);
  out.setHSL(0.62 - 0.62 * f, 0.78, 0.46 + 0.06 * Math.sin(f * Math.PI));
  return out;
}

function npshColor(ratio: number, out: THREE.Color): THREE.Color {
  if (ratio < 1.1) return out.set('#dc2626');
  if (ratio < 1.5) return out.set('#f59e0b');
  return out.set('#16a34a');
}

/** Reducer with a flat top (eccentric, as fitted on pump suctions), aligned to AXIS_Y. */
function createEccentricReducer(x0: number, x1: number, rBig: number, rSmall: number): THREE.BufferGeometry {
  const g = createXCylinder(rBig, rSmall, x0, x1, 28, true);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getX(i) - x0) / (x1 - x0);
    pos.setY(i, pos.getY(i) - (rBig - rSmall) * (1 - t));
  }
  pos.needsUpdate = true;
  g.translate(0, AXIS_Y, 0);
  g.computeVertexNormals();
  return g;
}

export interface CentrifugalPumpModelProps {
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  pumpState?: Pump3dState;
  overlays?: StageOverlays3D;
  dark?: boolean;
  lowPower?: boolean;
  preview?: boolean;
  selectedPartId?: string | null;
  highlightedPartId?: string | null;
  /** The set a bar button lights together; counts while its part is the one selected. */
  litPartIds?: readonly string[] | null;
  onPartSelect?: (partId: string | null, hit?: StageProbeHit) => void;
  onPartHover?: (part: { id: string; label: string } | null) => void;
  /** 'plant': the skid inside the connected plant, without T-100, VFD-100 or its own FV-100 rack. */
  variant?: 'lab' | 'plant';
}

export function CentrifugalPumpModel({
  shellMode = 'assembled',
  colorMode = 'realistic',
  pumpState = DEFAULT_PUMP_STATE,
  overlays = DEFAULT_OVERLAYS_3D,
  dark = false,
  lowPower = false,
  preview = false,
  selectedPartId = null,
  highlightedPartId = null,
  litPartIds = null,
  onPartSelect,
  onPartHover,
  variant = 'lab',
}: CentrifugalPumpModelProps) {
  const s = pumpState;
  const inPlant = variant === 'plant';

  /* ---------------------------------------------------------------- materials */

  const mats = useMemo(() => {
    const base = createIndustrialMaterialSet(dark);
    base.glassShell.side = THREE.DoubleSide;
    return base;
  }, [dark]);
  const ghostMats = useMemo(() => createGhostMaterialSet(mats), [mats]);
  const lit = useMemo(() => new LitMaterials(), []);
  useSafeDispose(lit, (l) => l.dispose());
  useSafeDispose(mats, (m) => m.dispose());

  const own = useMemo(() => {
    const paint = (color: string, rough = 0.5, metal = 0.32) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: rough,
        metalness: metal,
        envMapIntensity: 1.1,
      });
    const casingA = paint('#1d4f8f', 0.46, 0.35);
    const casingB = paint('#1d4f8f', 0.46, 0.35);
    const motor = paint('#4f6275', 0.52, 0.38);
    const pipeSuction = paint('#7b8591', 0.48, 0.5);
    const pipeDischarge = paint('#7b8591', 0.48, 0.5);
    const pipeDownstream = paint('#7b8591', 0.48, 0.5);
    const concrete = new THREE.MeshStandardMaterial({
      color: dark ? '#6f757d' : '#9aa0a7',
      roughness: 0.95,
      metalness: 0,
    });
    const tank = paint(dark ? '#c9cfd6' : '#d6dbe1', 0.38, 0.55);
    tank.side = THREE.DoubleSide;
    const water = new THREE.MeshStandardMaterial({
      color: '#3b82c4',
      transparent: true,
      opacity: 0.5,
      roughness: 0.1,
      metalness: 0.05,
      depthWrite: false,
    });
    // Water swirling through the impeller in the cutaway.
    const flow = new THREE.MeshStandardMaterial({
      color: '#9fd4f7',
      emissive: '#1f7fc8',
      emissiveIntensity: 0.45,
      roughness: 0.2,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const vapour = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#e0f2fe',
      emissiveIntensity: 0.8,
      transparent: true,
      opacity: 0.85,
      roughness: 0.15,
    });
    const gas = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      transparent: true,
      opacity: 0.7,
      roughness: 0.1,
    });
    const ring = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#f59e0b',
      emissiveIntensity: 0.9,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    const screen = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      toneMapped: false,
    });
    const led = new THREE.MeshBasicMaterial({
      color: '#22c55e',
      toneMapped: false,
    });
    const dialPI101 = new THREE.MeshStandardMaterial({
      roughness: 0.4,
      metalness: 0.05,
    });
    const dialPI102 = new THREE.MeshStandardMaterial({
      roughness: 0.4,
      metalness: 0.05,
    });
    const dialLI100 = new THREE.MeshStandardMaterial({
      roughness: 0.4,
      metalness: 0.05,
    });
    const sign = new THREE.MeshBasicMaterial({ toneMapped: false });
    const npshLabel = new THREE.MeshBasicMaterial({ toneMapped: false });
    const npshWater = new THREE.MeshStandardMaterial({ color: '#2f8fd8', emissive: '#0b4f86', emissiveIntensity: 0.35, roughness: 0.15, metalness: 0 });
    const npshRing = new THREE.MeshBasicMaterial({ color: '#ef4444', toneMapped: false });
    // Water seen through the x-ray pipes, one material per side so each moves at its own speed.
    const waterSuction = createWaterFlowMaterial();
    const waterTank = createWaterFlowMaterial();
    const waterOut = createWaterFlowMaterial();
    const waterSuctionB = createWaterFlowMaterial();
    const waterDischarge = createWaterFlowMaterial();
    const waterDischargeB = createWaterFlowMaterial();
    return {
      npshLabel,
      npshWater,
      npshRing,
      waterSuction,
      waterTank,
      waterOut,
      waterSuctionB,
      waterDischarge,
      waterDischargeB,
      casingA,
      casingB,
      motor,
      pipeSuction,
      pipeDischarge,
      pipeDownstream,
      concrete,
      tank,
      water,
      flow,
      vapour,
      gas,
      ring,
      screen,
      led,
      dialPI101,
      dialPI102,
      dialLI100,
      sign,
      dispose() {
        for (const m of Object.values(this)) if (m instanceof THREE.Material) m.dispose();
      },
    };
  }, [dark]);
  useSafeDispose(own, (m) => m.dispose());

  /* ---------------------------------------------------------------- geometry */

  const geo = useMemo(() => {
    const voluteDepth = 0.075;
    const voluteX = CASING_X - voluteDepth / 2;
    const voluteFull = createVoluteGeometry(voluteDepth, 0.113, 0, 360);
    voluteFull.translate(voluteX, AXIS_Y, 0);
    const voluteCut = createVoluteGeometry(voluteDepth, 0.113, CUT_KEEP[0], CUT_KEEP[1]);
    voluteCut.translate(voluteX, AXIS_Y, 0);
    const frontWallFull = createVoluteGeometry(0.012, 0.037, 0, 360, 0.004);
    frontWallFull.translate(CASING_FRONT_X + 0.004, AXIS_Y, 0);
    const frontWallCut = createVoluteGeometry(0.012, 0.037, CUT_KEEP[0], CUT_KEEP[1], 0.004);
    frontWallCut.translate(CASING_FRONT_X + 0.004, AXIS_Y, 0);
    const backCover = createAxialRing(0.165, 0.03, 0.022, 56);
    backCover.translate(CASING_BACK_X + 0.006, AXIS_Y, 0);
    const backCoverCut = new THREE.CylinderGeometry(0.165, 0.165, 0.022, 56, 1, false, Math.PI * 0.62, Math.PI * 1.25);
    backCoverCut.rotateZ(-Math.PI / 2);
    backCoverCut.translate(CASING_BACK_X + 0.006, AXIS_Y, 0);

    const impeller = createImpellerGeometry(IMPELLER_R, 0.032, 0.0105);
    const fins = createMotorFinsGeometry(MOTOR_R - 0.006, MOTOR_X[0] + 0.05, MOTOR_X[1] - 0.04);

    const suctionTank = createPipeRun(
      [
        [TANK_X + TANK_R - 0.03, SUCTION_Y, TANK_Z],
        [SUCTION_HEADER_X, SUCTION_Y, TANK_Z],
      ],
      SUCTION_PIPE_R,
    );
    const suctionA = createPipeRun(
      [
        [SUCTION_HEADER_X, SUCTION_Y, TANK_Z],
        [SUCTION_HEADER_X, SUCTION_Y, 0],
        [REDUCER_START_X, SUCTION_Y, 0],
      ],
      SUCTION_PIPE_R,
      0.13,
    );
    const suctionB = createPipeRun(
      [
        [SUCTION_HEADER_X, SUCTION_Y, TANK_Z],
        [SUCTION_HEADER_X, SUCTION_Y, PUMP_B_Z],
        [REDUCER_START_X, SUCTION_Y, PUMP_B_Z],
      ],
      SUCTION_PIPE_R,
      0.13,
    );
    const reducer = createEccentricReducer(REDUCER_START_X, SUCTION_FLANGE_X, SUCTION_PIPE_R, PUMP_SUCTION_R);
    const riserA = createPipeRun(
      [
        [CASING_X, DISCHARGE_NOZZLE_TOP_Y, 0],
        [CASING_X, DISCHARGE_Y, 0],
      ],
      DISCHARGE_PIPE_R,
    );
    const riserB = createPipeRun(
      [
        [CASING_X, DISCHARGE_NOZZLE_TOP_Y, PUMP_B_Z],
        [CASING_X, DISCHARGE_Y, PUMP_B_Z],
        [CASING_X, DISCHARGE_Y, 0],
      ],
      DISCHARGE_PIPE_R,
      0.12,
    );
    const header = createPipeRun(
      [
        [CASING_X, DISCHARGE_Y, 0],
        [FV100_X - 0.1, DISCHARGE_Y, 0],
      ],
      DISCHARGE_PIPE_R,
    );
    const downstream = createPipeRun(
      [
        [FV100_X + 0.1, DISCHARGE_Y, 0],
        [LINE_END_X, DISCHARGE_Y, 0],
        [LINE_END_X, 2.36, 0],
      ],
      DISCHARGE_PIPE_R,
      0.12,
    );

    // Flow paths for the particles (centrelines through the pump).
    const pathPts = (pts: Array<[number, number, number]>) =>
      new THREE.CatmullRomCurve3(
        pts.map((p) => new THREE.Vector3(...p)),
        false,
        'centripetal',
      );
    const flowSuctionA = pathPts([
      [TANK_X + TANK_R - 0.05, SUCTION_Y, TANK_Z],
      [SUCTION_HEADER_X, SUCTION_Y, TANK_Z],
      [SUCTION_HEADER_X, SUCTION_Y, -0.1],
      [SUCTION_HEADER_X + 0.12, SUCTION_Y, 0],
      [SUCTION_FLANGE_X, AXIS_Y, 0],
      [CASING_FRONT_X + 0.03, AXIS_Y, 0],
    ]);
    const flowSuctionB = pathPts([
      [TANK_X + TANK_R - 0.05, SUCTION_Y, TANK_Z],
      [SUCTION_HEADER_X, SUCTION_Y, TANK_Z],
      [SUCTION_HEADER_X, SUCTION_Y, PUMP_B_Z + 0.1],
      [SUCTION_HEADER_X + 0.12, SUCTION_Y, PUMP_B_Z],
      [SUCTION_FLANGE_X, AXIS_Y, PUMP_B_Z],
      [CASING_FRONT_X + 0.03, AXIS_Y, PUMP_B_Z],
    ]);
    const flowDischargeA = pathPts([
      [CASING_X, AXIS_Y + 0.13, 0],
      [CASING_X, DISCHARGE_Y - 0.1, 0],
      [CASING_X + 0.1, DISCHARGE_Y, 0],
      [LINE_END_X - 0.1, DISCHARGE_Y, 0],
      [LINE_END_X, DISCHARGE_Y + 0.1, 0],
      [LINE_END_X, 2.34, 0],
    ]);
    const flowDischargeB = pathPts([
      [CASING_X, AXIS_Y + 0.13, PUMP_B_Z],
      [CASING_X, DISCHARGE_Y - 0.1, PUMP_B_Z],
      [CASING_X, DISCHARGE_Y, PUMP_B_Z + 0.1],
      [CASING_X, DISCHARGE_Y, -0.08],
      [CASING_X + 0.1, DISCHARGE_Y, 0],
      [LINE_END_X - 0.1, DISCHARGE_Y, 0],
      [LINE_END_X, DISCHARGE_Y + 0.1, 0],
      [LINE_END_X, 2.34, 0],
    ]);

    const tankShell = new THREE.CylinderGeometry(TANK_R, TANK_R, TANK_HEIGHT, 48, 1, true);
    tankShell.translate(TANK_X, TANK_BOTTOM_Y + TANK_HEIGHT / 2, TANK_Z);
    const dish = (top: boolean) => {
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        pts.push(new THREE.Vector2(TANK_R * Math.cos((t * Math.PI) / 2), 0.2 * Math.sin((t * Math.PI) / 2)));
      }
      const g = new THREE.LatheGeometry(pts, 48);
      if (!top) g.rotateX(Math.PI);
      g.translate(TANK_X, top ? TANK_BOTTOM_Y + TANK_HEIGHT : TANK_BOTTOM_Y, TANK_Z);
      return g;
    };

    // Water cores: the same routes as the pipes (same bends), a little narrower, so the water sits
    // inside the x-ray pipe at every elbow. What both pumps share (the tank's outlet, the line to the
    // reactor) is its own piece, so a pump that is off can stand still while the other one runs.
    const coreS = SUCTION_PIPE_R * 0.8;
    const coreD = DISCHARGE_PIPE_R * 0.78;
    const eyeR = PUMP_SUCTION_R * 0.72;
    const suctionRun = (z: number): Array<[number, number, number]> => [
      [SUCTION_HEADER_X, SUCTION_Y, TANK_Z],
      [SUCTION_HEADER_X, SUCTION_Y, z],
      [REDUCER_START_X, SUCTION_Y, z],
      [REDUCER_START_X + 0.01, SUCTION_Y, z],
    ];
    // Through the eccentric reducer and the suction nozzle up to the impeller eye (seen in cutaway).
    const eyeRun = (z: number): Array<[number, number, number]> => [
      [REDUCER_START_X, SUCTION_Y, z],
      [SUCTION_FLANGE_X, AXIS_Y, z],
      [IMPELLER_X + 0.03, AXIS_Y, z],
    ];
    const tankRun: Array<[number, number, number]> = [
      [TANK_X + TANK_R - 0.03, SUCTION_Y, TANK_Z],
      [SUCTION_HEADER_X, SUCTION_Y, TANK_Z],
    ];
    const waterTank = waterCoreGeometry([{ points: tankRun, r: coreS }]);
    const waterSuctionA = waterCoreGeometry([
      { points: suctionRun(0), r: coreS, bend: 0.13, startAt: 0.8 },
      { points: eyeRun(0), r: eyeR, bend: 0.02, eye: true },
    ]);
    const waterSuctionB = waterCoreGeometry([
      { points: suctionRun(PUMP_B_Z), r: coreS, bend: 0.13, startAt: 0.8 },
      { points: eyeRun(PUMP_B_Z), r: eyeR, bend: 0.02, eye: true },
    ]);
    const waterDischargeA = waterCoreGeometry([
      {
        points: [
          [CASING_X, AXIS_Y + IMPELLER_R + 0.02, 0],
          [CASING_X, DISCHARGE_Y, 0],
        ],
        r: coreD,
      },
    ]);
    const waterOut = waterCoreGeometry([
      {
        points: [
          [CASING_X, DISCHARGE_Y, 0],
          [FV100_X - 0.1, DISCHARGE_Y, 0],
          [LINE_END_X, DISCHARGE_Y, 0],
          [LINE_END_X, 2.36, 0],
        ],
        r: coreD,
      },
    ]);
    const waterDischargeB = waterCoreGeometry([
      {
        points: [
          [CASING_X, AXIS_Y + IMPELLER_R + 0.02, PUMP_B_Z],
          [CASING_X, DISCHARGE_Y, PUMP_B_Z],
          [CASING_X, DISCHARGE_Y, 0],
        ],
        r: coreD,
        bend: 0.12,
      },
    ]);

    const flowParticle = new THREE.SphereGeometry(0.0085, 8, 6);
    flowParticle.scale(1, 1, 2.6);
    const bubble = new THREE.SphereGeometry(0.006, 8, 6);
    const ringGeo = new THREE.TorusGeometry(0.34, 0.01, 10, 48);

    return {
      voluteFull,
      voluteCut,
      frontWallFull,
      frontWallCut,
      backCover,
      backCoverCut,
      impeller,
      fins,
      suctionTank,
      suctionA,
      suctionB,
      reducer,
      riserA,
      riserB,
      header,
      downstream,
      flowSuctionA,
      flowSuctionB,
      flowDischargeA,
      flowDischargeB,
      tankShell,
      tankTop: dish(true),
      tankBottom: dish(false),
      waterTank,
      waterOut,
      waterSuctionA,
      waterSuctionB,
      waterDischargeA,
      waterDischargeB,
      flowParticle,
      bubble,
      ringGeo,
      dispose() {
        for (const v of Object.values(this)) {
          if (v instanceof THREE.BufferGeometry) v.dispose();
          else if (v && typeof v === 'object' && 'geometry' in v)
            (v as { geometry: THREE.BufferGeometry }).geometry.dispose();
        }
      },
    };
  }, []);
  useSafeDispose(geo, (g) => g.dispose());

  /* ---------------------------------------------------------------- live textures */

  const piSuctionTex = useMemo(
    () =>
      createGaugeDialTexture(
        'PI-101',
        s.suctionPressureBarG.toFixed(2),
        'barg',
        clamp01((s.suctionPressureBarG + 1) / 3),
      ),
    [s.suctionPressureBarG],
  );
  const piDischargeTex = useMemo(
    () =>
      createGaugeDialTexture(
        'PI-102',
        s.dischargePressureBarG.toFixed(1),
        'barg',
        clamp01(s.dischargePressureBarG / 10),
      ),
    [s.dischargePressureBarG],
  );
  const levelTex = useMemo(
    () => createGaugeDialTexture('LI-100', s.tankLevelM.toFixed(1), 'm', clamp01((s.tankLevelM + 4) / 12)),
    [s.tankLevelM],
  );
  const vfdRpm = Math.round(Math.abs(s.speedRpmA) / 10) * 10;
  const vfdTex = useMemo(
    () =>
      createLabelTexture(
        [
          'VFD-100',
          `${vfdRpm} RPM`,
          `${((vfdRpm / RATED_RPM) * 50).toFixed(1)} Hz`,
          `LOAD ${Math.round(s.motorLoadPct)}%`,
        ],
        {
          bg: '#04121f',
          accent: s.motorLoadPct > 100 ? '#f87171' : '#38bdf8',
          w: 256,
          h: 160,
        },
      ),
    [vfdRpm, s.motorLoadPct],
  );
  const signTex = useMemo(
    () =>
      createLabelTexture(['TO R-100', 'FEED · 2" CS'], {
        bg: '#0f5132',
        accent: '#ffffff',
        fg: '#d1fae5',
      }),
    [],
  );
  // NPSH column (NPSH view, lab only): a sight tube on the suction line whose water height is the
  // NPSH available, with a red ring at the NPSH required. Scale: 1 m of head = 7 cm of column.
  const npshView = colorMode === 'npsh' && !inPlant && !preview;
  const npsha = Math.round((s.npshaM ?? 0) * 10) / 10;
  const npshr = Math.round((s.npshrM ?? 0) * 10) / 10;
  const npshLabelTex = useMemo(
    () =>
      npshView
        ? createLabelTexture([`NPSHa ${npsha.toFixed(1)} m`, `NPSHr ${npshr.toFixed(1)} m`, npsha >= npshr * 1.3 ? 'MARGIN OK' : npsha >= npshr ? 'MARGIN THIN' : 'CAVITATING'], {
            bg: '#04121f',
            accent: npsha >= npshr * 1.3 ? '#38bdf8' : npsha >= npshr ? '#fbbf24' : '#f87171',
            w: 256,
            h: 150,
          })
        : null,
    [npshView, npsha, npshr],
  );
  useEffect(() => {
    if (!npshLabelTex) return;
    own.npshLabel.map = npshLabelTex;
    own.npshLabel.needsUpdate = true;
  }, [npshLabelTex, own]);

  useEffect(() => {
    own.dialPI101.map = piSuctionTex;
    own.dialPI101.needsUpdate = true;
    own.dialPI102.map = piDischargeTex;
    own.dialPI102.needsUpdate = true;
    own.dialLI100.map = levelTex;
    own.dialLI100.needsUpdate = true;
    own.screen.map = vfdTex;
    own.screen.needsUpdate = true;
    own.sign.map = signTex;
    own.sign.needsUpdate = true;
  }, [own, piSuctionTex, piDischargeTex, levelTex, vfdTex, signTex]);

  /* ---------------------------------------------------------------- colour modes */

  useEffect(() => {
    const c = new THREE.Color();
    const neutral = '#7b8591';
    if (colorMode === 'pressure') {
      own.pipeSuction.color.copy(pressureColor(s.suctionPressureBarG, c));
      own.pipeDischarge.color.copy(pressureColor(s.dischargePressureBarG, c));
      own.pipeDownstream.color.copy(pressureColor(s.downstreamPressureBarG, c));
      own.casingA.color.copy(pressureColor((s.suctionPressureBarG + s.dischargePressureBarG) / 2, c));
    } else if (colorMode === 'npsh') {
      own.pipeSuction.color.copy(npshColor(s.npshMarginRatio, c));
      own.pipeDischarge.color.set(neutral);
      own.pipeDownstream.color.set(neutral);
      own.casingA.color.copy(npshColor(s.npshMarginRatio, c));
    } else {
      own.pipeSuction.color.set(neutral);
      own.pipeDischarge.color.set(neutral);
      own.pipeDownstream.color.set(neutral);
      own.casingA.color.set('#1d4f8f');
    }
    // Water: blue in the real view; in the analysis views it carries the same colour as its line.
    const ws = own.waterSuction.uniforms.uColor.value as THREE.Color;
    const wd = own.waterDischarge.uniforms.uColor.value as THREE.Color;
    if (colorMode === 'pressure') {
      ws.copy(pressureColor(s.suctionPressureBarG, c));
      wd.copy(pressureColor(s.dischargePressureBarG, c));
    } else if (colorMode === 'npsh') {
      ws.copy(npshColor(s.npshMarginRatio, c));
      wd.set('#3aa0e8');
    } else {
      ws.set('#2f8fd8');
      wd.set('#3aa0e8');
    }
    for (const m of [own.waterSuctionB, own.waterTank]) (m.uniforms.uColor.value as THREE.Color).copy(ws);
    for (const m of [own.waterDischargeB, own.waterOut]) (m.uniforms.uColor.value as THREE.Color).copy(wd);
  }, [colorMode, own, s.suctionPressureBarG, s.dischargePressureBarG, s.downstreamPressureBarG, s.npshMarginRatio]);

  /* ---------------------------------------------------------------- selection helpers */

  const focus = partFocus(highlightedPartId, selectedPartId, litPartIds);
  const ghosted = (partId: string) => Boolean(overlays.ghost && focus.id && !focus.has(partId));
  const litIf = (partId: string, m: THREE.Material): THREE.Material => (overlays.ghost && focus.has(partId) ? lit.of(m) : m);
  const visibleFor = (partId: string) => !overlays.isolate || !focus.id || focus.has(partId);
  type MatKey = Exclude<keyof typeof mats, 'dispose' | 'flowStreakTex'>;
  const pickMat = (partId: string, key: MatKey): THREE.Material => (ghosted(partId) ? ghostMats[key] : litIf(partId, mats[key]));
  const pickOwn = (partId: string, m: THREE.Material): THREE.Material => (ghosted(partId) ? mats.ghostSteel : litIf(partId, m));
  const glass = shellMode === 'glass';
  const cut = shellMode === 'cutaway';
  const casingMat = (partId: string, m: THREE.Material) =>
    glass ? (ghosted(partId) ? mats.ghostAccent : mats.glassShell) : pickOwn(partId, m);
  // Pipes are steel. The flow view, and the glass one, open them up so the water inside shows.
  const flowView = Boolean(overlays.flowPath) || (glass && !inPlant);
  // A pipe the student is looking at turns solid and glows; the water shows in the others.
  const pipeMat = (partId: string, own: THREE.Material, seeThrough: boolean): THREE.Material =>
    seeThrough && !(overlays.ghost && focus.has(partId)) ? (ghosted(partId) ? ghostMats : mats).xrayPipeGlass : pickOwn(partId, own);
  const suctionPipeMat = (partId: string) => pipeMat(partId, own.pipeSuction, flowView);

  const partBind = (id: string, label: string) => {
    if (preview) return {};
    return {
      onClick: (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onPartSelect?.(selectedPartId === id ? null : id, {
          partId: id,
          point: [e.point.x, e.point.y, e.point.z],
        });
      },
      onPointerOver: (e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onPartHover?.({ id, label });
      },
      onPointerOut: (e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onPartHover?.(null);
      },
    };
  };

  /* ---------------------------------------------------------------- animation */

  const guardRef = useRef<THREE.Group>(null);
  const rotorRef = useRef<THREE.Group>(null);
  const impellerLiftRef = useRef<THREE.Group>(null);
  const spinARef = useRef<THREE.Group>(null);
  const spinBRef = useRef<THREE.Group>(null);
  const motorRef = useRef<THREE.Group>(null);
  const pumpARef = useRef<THREE.Group>(null);
  const stemRef = useRef<THREE.Group>(null);
  const waterRef = useRef<THREE.Mesh>(null);
  const sightRef = useRef<THREE.Mesh>(null);
  const flowRef = useRef<THREE.InstancedMesh>(null);
  const vapourRef = useRef<THREE.InstancedMesh>(null);
  const gasRef = useRef<THREE.InstancedMesh>(null);
  const selRingRef = useRef<THREE.Mesh>(null);
  const npshColRef = useRef<THREE.Mesh>(null);
  const npshRingRef = useRef<THREE.Mesh>(null);

  const live = useRef({
    explode: overlays.explode,
    spinA: s.speedRpmA,
    spinB: s.speedRpmB,
    vS: s.suctionVelocityMs,
    vD: s.dischargeVelocityMs,
    cav: s.cavitationIntensity,
    stem: s.valveOpeningPct,
    level: s.tankLevelM,
    heat: 0,
    phaseS: 0,
    phaseD: 0,
    swirl: 0,
    swirlR: 0,
    npsha: s.npshaM ?? 0,
    angleA: 0,
    angleB: 0,
  });
  const scratch = useMemo(
    () => ({
      obj: new THREE.Object3D(),
      p: new THREE.Vector3(),
      t: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      zAxis: new THREE.Vector3(0, 0, 1),
      c: new THREE.Color(),
    }),
    [],
  );
  const targets = useMemo(() => buildPumpSpatialTargets({ explode: overlays.explode }), [overlays.explode]);
  const activeHighlight = focus.id;
  // Inside the plant the skid is a small neighbour: no shadows, so its still parts merge into a few
  // draw calls and add nothing to the shadow pass.
  const rootRef = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    if (!inPlant || !rootRef.current) return;
    rootRef.current.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
  });

  const flowOn = flowView;
  const showInterior = cut || glass;
  const flowN = lowPower ? 18 : FLOW_COUNT;

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const L = live.current;
    L.explode = THREE.MathUtils.damp(L.explode, overlays.explode, 8, dt);
    const { u1, u2, u3 } = computeTeardownFactors(L.explode);
    L.spinA = approach(L.spinA, s.speedRpmA, 0.6, dt);
    L.spinB = approach(L.spinB, s.speedRpmB, 0.9, dt);
    L.vS = approach(L.vS, s.suctionVelocityMs, 0.5, dt);
    L.vD = approach(L.vD, s.dischargeVelocityMs, 0.5, dt);
    L.cav = approach(L.cav, s.cavitationIntensity, 0.4, dt);
    L.stem = approach(L.stem, s.valveOpeningPct, 0.35, dt);
    L.level = approach(L.level, s.tankLevelM, 0.8, dt);
    // Casing heat: integrates the churning rate while deadheaded (shown 6× faster), cools when flowing.
    const heatTarget = s.deadhead ? 80 : Math.min(40, s.temperatureRiseC * 4);
    if (s.deadhead) L.heat = Math.min(80, L.heat + ((s.deadheadHeatingCPerMin * 6) / 60) * dt);
    else L.heat = approach(L.heat, heatTarget, 4, dt);
    own.casingA.emissive.setRGB(0.9, 0.18, 0.05);
    own.casingA.emissiveIntensity = clamp01(L.heat / 60) * 0.85;

    if (guardRef.current) guardRef.current.position.set(0, TEARDOWN.guardLiftY * u1, 0);
    if (rotorRef.current) rotorRef.current.position.set(TEARDOWN.rotorSlideX * u2, 0, 0);
    if (motorRef.current) motorRef.current.position.set(TEARDOWN.motorSlideX * u2, 0, 0);
    if (impellerLiftRef.current) impellerLiftRef.current.position.set(0, TEARDOWN.impellerLiftY * u3, 0);

    const rev = SPIN_REV_PER_S_AT_RATED / RATED_RPM;
    L.angleA = (L.angleA + L.spinA * rev * Math.PI * 2 * dt) % (Math.PI * 2);
    L.angleB = (L.angleB + L.spinB * rev * Math.PI * 2 * dt) % (Math.PI * 2);
    // The impeller only turns while it is on the shaft.
    if (spinARef.current) spinARef.current.rotation.x = u3 > 0.02 ? spinARef.current.rotation.x : -L.angleA;
    if (spinBRef.current) spinBRef.current.rotation.x = -L.angleB;

    // Zone C/D vibration: a visible (exaggerated) shake of P-100A.
    if (pumpARef.current) {
      const amp = !s.onSpare && s.vibrationMmS >= 4.5 ? Math.min(0.004, (s.vibrationMmS - 4) * 0.0006) : 0;
      const t = state.clock.elapsedTime;
      pumpARef.current.position.set(0, amp * Math.sin(t * 61), amp * 0.7 * Math.sin(t * 47 + 1.3));
    }
    if (stemRef.current) stemRef.current.position.set(0, 0.045 * (L.stem / 100), 0);

    const fill = clamp01((L.level + 4) / 12) * 0.92 + 0.04;
    if (waterRef.current) {
      waterRef.current.scale.set(1, Math.max(0.01, fill), 1);
      waterRef.current.visible = glass;
    }
    if (sightRef.current) sightRef.current.scale.set(1, Math.max(0.01, fill), 1);

    // Water in the x-ray lines: streaks travel at the line velocity (shown at 0.55×), so they race
    // when the valve opens, crawl when it is throttled and stand still when the pump is deadheaded.
    // The pipes stay full either way.
    const VIS = 0.55;
    const aOn = !s.onSpare;
    const bOn = s.pumpsRunning === 2 || Boolean(s.onSpare);
    L.phaseS = (L.phaseS + dt * L.vS * VIS) % 4096;
    L.phaseD = (L.phaseD + dt * L.vD * VIS) % 4096;
    const gas = clamp01(s.gasVolPct / 8);
    // At the eye the stream breaks into vapour as NPSH runs out.
    const cav = clamp01(L.cav * 1.2);
    const setWater = (m: THREE.ShaderMaterial, running: boolean, phase: number, gasAmt: number, cavAmt: number) => {
      m.uniforms.uIdle.value = approach(m.uniforms.uIdle.value, running ? 0 : 1, 0.35, dt);
      if (running) m.uniforms.uPhase.value = phase;
      m.uniforms.uGas.value = running ? gasAmt : 0;
      m.uniforms.uCav.value = running ? cavAmt : 0;
    };
    // The water stands still in the pump that is off; the lines they share keep moving.
    setWater(own.waterTank, true, L.phaseS, gas, 0);
    setWater(own.waterOut, true, L.phaseD, 0, 0);
    setWater(own.waterSuction, aOn, L.phaseS, gas, cav);
    setWater(own.waterSuctionB, bOn, L.phaseS, gas, cav);
    setWater(own.waterDischarge, aOn, L.phaseD, 0, 0);
    setWater(own.waterDischargeB, bOn, L.phaseD, 0, 0);

    // Inside the cutaway: water spirals out through the impeller of P-100A. It turns with the
    // impeller and moves outward as fast as the pump is delivering; with no flow it only churns.
    const flowMesh = flowRef.current;
    if (flowMesh) {
      const spinning = Math.abs(L.spinA) > 60;
      const on = flowOn && showInterior && u2 < 0.05 && spinning;
      flowMesh.visible = on;
      if (on) {
        L.swirl += L.spinA * rev * Math.PI * 2 * dt * 0.72;
        L.swirlR = (L.swirlR + dt * (0.04 + 0.85 * Math.min(1.3, s.bepRatio))) % 1;
        // The shrouds hide the vane passages, so the water shows where it leaves the impeller tip
        // and is collected round the volute towards the discharge nozzle.
        const rIn = IMPELLER_R * 1.02;
        const rOut = CASING_R_MAX * 0.9;
        for (let i = 0; i < flowN; i++) {
          const l = (L.swirlR + i / flowN) % 1;
          const r = rIn + (rOut - rIn) * l;
          const phi = i * 2.399 + L.swirl + l * 2.4;
          const cy = Math.cos(phi);
          const sz = Math.sin(phi);
          scratch.obj.position.set(IMPELLER_X + 0.006 * Math.sin(i * 1.3), AXIS_Y + r * cy, -r * sz);
          // Heading: mostly round with the impeller, partly outward.
          scratch.t.set(0, -sz * Math.sign(L.spinA) + cy * 0.45, -cy * Math.sign(L.spinA) - sz * 0.45).normalize();
          scratch.q.setFromUnitVectors(scratch.zAxis, scratch.t);
          scratch.obj.quaternion.copy(scratch.q);
          scratch.obj.scale.setScalar(Math.max(0.05, Math.sin(Math.PI * l)) * (lowPower ? 1.2 : 1));
          scratch.obj.updateMatrix();
          flowMesh.setMatrixAt(i, scratch.obj.matrix);
        }
        flowMesh.count = flowN;
        flowMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // NPSH column: the water rises and falls smoothly to the NPSH available.
    if (npshColRef.current) {
      L.npsha = approach(L.npsha, s.npshaM ?? 0, 0.5, dt);
      npshColRef.current.scale.y = Math.max(0.001, Math.min(NPSH_COLUMN_H, Math.max(0, L.npsha) * NPSH_SCALE));
      own.npshWater.color.copy(npshColor(s.npshMarginRatio, scratch.c));
    }
    if (npshRingRef.current) {
      npshRingRef.current.position.y = NPSH_BASE_Y + Math.min(NPSH_COLUMN_H, (s.npshrM ?? 0) * NPSH_SCALE);
    }

    // Vapour at the impeller eye: bubbles form at the vane inlets and collapse further out.
    const vap = vapourRef.current;
    if (vap) {
      const n = Math.round(CAV_COUNT * clamp01(L.cav));
      vap.visible = n > 0 && showInterior && u2 < 0.05;
      if (vap.visible) {
        const t = state.clock.elapsedTime;
        for (let i = 0; i < n; i++) {
          const a = i * 2.399 + t * 3.1;
          const life = (t * 2.2 + i * 0.37) % 1;
          const r = 0.036 + 0.035 * life;
          scratch.obj.position.set(
            IMPELLER_X - 0.004 + 0.006 * Math.sin(i),
            AXIS_Y + r * Math.sin(a),
            -r * Math.cos(a),
          );
          scratch.obj.quaternion.identity();
          scratch.obj.scale.setScalar((1 - life) * (0.8 + 0.8 * L.cav));
          scratch.obj.updateMatrix();
          vap.setMatrixAt(i, scratch.obj.matrix);
        }
        vap.count = n;
        vap.instanceMatrix.needsUpdate = true;
      }
    }

    // Entrained gas drifting down the suction line.
    const gasMesh = gasRef.current;
    if (gasMesh) {
      const n = Math.round(Math.min(GAS_COUNT, s.gasVolPct * 4));
      gasMesh.visible = n > 0 && (glass || flowOn) && s.flowM3h > 0.05;
      if (gasMesh.visible) {
        for (let i = 0; i < n; i++) {
          const u = (L.phaseS * 0.9 + i / n) % 1;
          geo.flowSuctionA.getPointAt(u, scratch.p);
          scratch.obj.position.set(
            scratch.p.x,
            scratch.p.y + 0.02 + 0.012 * Math.sin(i * 1.7),
            scratch.p.z + 0.015 * Math.cos(i * 2.3),
          );
          scratch.obj.quaternion.identity();
          scratch.obj.scale.setScalar(1 + (i % 3) * 0.5);
          scratch.obj.updateMatrix();
          gasMesh.setMatrixAt(i, scratch.obj.matrix);
        }
        gasMesh.count = n;
        gasMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // Selection ring follows the part through the teardown.
    const ring = selRingRef.current;
    if (ring) {
      const pose = activeHighlight ? computePumpHighlightRing(activeHighlight, targets) : null;
      ring.visible = Boolean(pose) && !preview;
      if (pose) {
        ring.position.set(pose.anchor[0], pose.anchor[1], pose.anchor[2]);
        ring.rotation.set(pose.ringRotation[0], pose.ringRotation[1], pose.ringRotation[2]);
        const pulse = (pose.ringRadius / 0.34) * (1 + 0.035 * Math.sin(state.clock.elapsedTime * 4.2));
        ring.scale.set(pulse, pulse, 1);
      }
    }
  });

  /* ---------------------------------------------------------------- pieces */

  const flange = (
    key: string,
    x: number,
    y: number,
    z: number,
    axis: 'x' | 'y',
    r: number,
    t: number,
    mat: THREE.Material,
  ) => (
    <mesh
      key={key}
      position={[x, y, z]}
      rotation={axis === 'x' ? [0, 0, Math.PI / 2] : [0, 0, 0]}
      material={mat}
      castShadow
    >
      <cylinderGeometry args={[r, r, t, 28]} />
    </mesh>
  );

  /** Pump casing, rotor and motor for one pump; P-100A gets the teardown groups and live interior. */
  const pumpUnit = (isA: boolean) => {
    const z = isA ? 0 : PUMP_B_Z;
    const id = isA ? 'casing' : 'p100b';
    const rotorId = (pid: string) => (isA ? pid : 'p100b');
    const paint = isA ? own.casingA : own.casingB;
    const volute = cut && isA ? geo.voluteCut : geo.voluteFull;
    const frontWall = cut && isA ? geo.frontWallCut : geo.frontWallFull;
    const steel = (pid: string) => pickMat(pid, 'flangeSteel');
    return (
      <group position={[0, 0, z]}>
        <group ref={isA ? pumpARef : undefined}>
          {/* Volute casing (stays put on the baseplate: back pull-out) */}
          <group
            name={isA ? 'pump_casing' : 'p100b_casing'}
            visible={visibleFor(id)}
            {...partBind(id, isA ? 'P-100A · Volute Casing' : 'P-100B · Standby Pump')}
          >
            <mesh geometry={volute} material={casingMat(id, paint)} castShadow receiveShadow />
            <mesh geometry={frontWall} material={casingMat(id, paint)} castShadow />
            {/* Suction nozzle and flange */}
            <mesh
              position={[(SUCTION_FLANGE_X + CASING_FRONT_X) / 2, AXIS_Y, 0]}
              rotation={[0, 0, Math.PI / 2]}
              material={casingMat(id, paint)}
              castShadow
            >
              <cylinderGeometry args={[0.038, 0.044, CASING_FRONT_X - SUCTION_FLANGE_X + 0.01, 28, 1, glass]} />
            </mesh>
            {flange(`sf${z}`, SUCTION_FLANGE_X + 0.009, AXIS_Y, 0, 'x', 0.083, 0.018, casingMat(id, paint))}
            {/* Discharge neck and nozzle (seated into the volute wall at 90°, where r ≈ 0.131 m) */}
            <mesh
              position={[CASING_X, AXIS_Y + 0.16, -0.025]}
              material={casingMat(id, paint)}
              castShadow
            >
              <boxGeometry args={[0.074, 0.095, 0.105]} />
            </mesh>
            <mesh
              position={[CASING_X, (AXIS_Y + 0.125 + DISCHARGE_NOZZLE_TOP_Y) / 2, 0]}
              material={casingMat(id, paint)}
              castShadow
            >
              <cylinderGeometry
                args={[0.031, 0.038, DISCHARGE_NOZZLE_TOP_Y - (AXIS_Y + 0.125) + 0.01, 28, 1, glass]}
              />
            </mesh>
            {flange(`df${z}`, CASING_X, DISCHARGE_NOZZLE_TOP_Y - 0.009, 0, 'y', 0.075, 0.018, casingMat(id, paint))}
            {/* Casing feet */}
            <mesh position={[CASING_X, (BASE_TOP_Y + AXIS_Y - 0.12) / 2, 0]} material={casingMat(id, paint)} castShadow>
              <boxGeometry args={[0.09, AXIS_Y - 0.12 - BASE_TOP_Y, 0.26]} />
            </mesh>
            {/* Casing wear ring (stationary half) */}
            {isA && showInterior && (
              <mesh
                position={[CASING_FRONT_X + 0.018, AXIS_Y, 0]}
                material={pickMat('wear_rings', 'brass')}
                {...partBind('wear_rings', 'Wear Rings')}
              >
                <primitive
                  object={createAxialRingCached(
                    0.046,
                    0.0365 + 0.0045 * Math.min(3, s.wearRingClearanceMm / 0.3),
                    0.014,
                  )}
                  attach="geometry"
                />
              </mesh>
            )}
            {/* Rotation arrow on the casing */}
            <mesh
              position={[CASING_X, AXIS_Y + 0.07, 0.058]}
              rotation={[0, 0, 0]}
              material={pickMat(id, 'safetyYellow')}
              raycast={NO_RAYCAST}
            >
              <torusGeometry args={[0.05, 0.004, 6, 24, Math.PI * 1.2]} />
            </mesh>
          </group>

          {/* Rotor assembly: back cover, seal, bearing frame, shaft, impeller (pulls out in stage 2) */}
          <group ref={isA ? rotorRef : undefined}>
            <group visible={visibleFor(id)} {...partBind(id, isA ? 'P-100A · Casing Cover' : 'P-100B · Standby Pump')}>
              <mesh
                geometry={cut && isA ? geo.backCoverCut : geo.backCover}
                material={casingMat(id, paint)}
                castShadow
              />
            </group>
            <group visible={visibleFor(rotorId('mech_seal'))} {...partBind(rotorId('mech_seal'), 'Mechanical Seal')}>
              <mesh
                position={[CASING_BACK_X + 0.03, AXIS_Y, 0]}
                rotation={[0, 0, Math.PI / 2]}
                material={pickMat(rotorId('mech_seal'), 'stainlessMachinedRim')}
                castShadow
              >
                <cylinderGeometry args={[0.045, 0.045, 0.04, 28]} />
              </mesh>
              <mesh
                position={[CASING_BACK_X + 0.052, AXIS_Y, 0]}
                rotation={[0, 0, Math.PI / 2]}
                material={pickMat(rotorId('mech_seal'), 'gasketDark')}
              >
                <cylinderGeometry args={[0.05, 0.05, 0.008, 28]} />
              </mesh>
              {/* Plan 11 flush line from the discharge to the seal chamber */}
              <mesh
                position={[CASING_BACK_X + 0.02, AXIS_Y + 0.12, 0.05]}
                material={pickMat(rotorId('mech_seal'), 'stainlessShell')}
              >
                <cylinderGeometry args={[0.005, 0.005, 0.15, 8]} />
              </mesh>
            </group>
            <group
              visible={visibleFor(rotorId('bearing_frame'))}
              {...partBind(rotorId('bearing_frame'), 'Bearing Frame')}
            >
              <mesh material={casingMat(rotorId('bearing_frame'), paint)} castShadow>
                <primitive
                  object={createXCylinderCached(0.072, 0.064, BEARING_FRAME_X[0], BEARING_FRAME_X[1])}
                  attach="geometry"
                />
              </mesh>
              {/* Bearing housings at each end */}
              <mesh material={casingMat(rotorId('bearing_frame'), paint)} castShadow>
                <primitive
                  object={createXCylinderCached(0.08, 0.08, BEARING_FRAME_X[0] + 0.01, BEARING_FRAME_X[0] + 0.05)}
                  attach="geometry"
                />
              </mesh>
              <mesh material={casingMat(rotorId('bearing_frame'), paint)} castShadow>
                <primitive
                  object={createXCylinderCached(0.074, 0.074, BEARING_FRAME_X[1] - 0.05, BEARING_FRAME_X[1])}
                  attach="geometry"
                />
              </mesh>
              <mesh
                position={[-0.24, (BASE_TOP_Y + AXIS_Y - 0.05) / 2, 0]}
                material={casingMat(rotorId('bearing_frame'), paint)}
                castShadow
              >
                <boxGeometry args={[0.07, AXIS_Y - 0.05 - BASE_TOP_Y, 0.2]} />
              </mesh>
              {/* Oil sight glass and filler */}
              <mesh
                position={[-0.3, AXIS_Y - 0.035, 0.07]}
                rotation={[Math.PI / 2, 0, 0]}
                material={pickMat(rotorId('bearing_frame'), 'sightGlass')}
              >
                <cylinderGeometry args={[0.014, 0.014, 0.012, 16]} />
              </mesh>
              <mesh position={[-0.33, AXIS_Y + 0.08, 0]} material={pickMat(rotorId('bearing_frame'), 'valveRed')}>
                <cylinderGeometry args={[0.012, 0.012, 0.03, 12]} />
              </mesh>
              {/* Shaft */}
              <mesh material={pickMat(rotorId('bearing_frame'), 'stainlessMachinedRim')}>
                <primitive
                  object={createXCylinderCached(0.021, 0.021, IMPELLER_X + 0.012, COUPLING_X[0] + 0.03)}
                  attach="geometry"
                />
              </mesh>
            </group>
            {/* Pump-side coupling hub */}
            <group visible={visibleFor(rotorId('coupling'))} {...partBind(rotorId('coupling'), 'Coupling')}>
              <mesh material={pickMat(rotorId('coupling'), 'carbonSteelDark')} castShadow>
                <primitive
                  object={createXCylinderCached(0.05, 0.05, COUPLING_X[0], COUPLING_X[0] + 0.035)}
                  attach="geometry"
                />
              </mesh>
            </group>
            {/* Impeller (lifts off the shaft in stage 3); never seen from outside in the plant */}
            {!inPlant && (
              <group ref={isA ? impellerLiftRef : undefined}>
                <group
                  visible={visibleFor(rotorId('impeller'))}
                  {...partBind(rotorId('impeller'), `Impeller Ø${Math.round(s.impellerDiaMm)} mm`)}
                >
                  <group position={[IMPELLER_X, AXIS_Y, 0]} scale={[1, s.impellerDiaMm / 209, s.impellerDiaMm / 209]}>
                    <group ref={isA ? spinARef : spinBRef}>
                      <mesh geometry={geo.impeller} material={pickMat(rotorId('impeller'), 'brass')} castShadow />
                    </group>
                  </group>
                </group>
              </group>
            )}
          </group>
        </group>

        {/* Coupling guard and spacer (lift off in stage 1) */}
        <group ref={isA ? guardRef : undefined}>
          <group visible={visibleFor(rotorId('coupling'))} {...partBind(rotorId('coupling'), 'Coupling Guard')}>
            <mesh material={pickMat(rotorId('coupling'), 'stainlessMachinedRim')}>
              <primitive
                object={createXCylinderCached(0.034, 0.034, COUPLING_X[0] + 0.035, COUPLING_X[1] - 0.035)}
                attach="geometry"
              />
            </mesh>
            {!(cut && isA) && !glass && (
              <mesh
                position={[(COUPLING_X[0] + COUPLING_X[1]) / 2, AXIS_Y + 0.01, 0]}
                rotation={[0, 0, Math.PI / 2]}
                material={pickMat(rotorId('coupling'), 'safetyYellow')}
                castShadow
              >
                <cylinderGeometry
                  args={[0.105, 0.105, COUPLING_X[1] - COUPLING_X[0] + 0.02, 28, 1, false, 0, Math.PI * 2]}
                />
              </mesh>
            )}
          </group>
        </group>

        {/* Motor (slides back in stage 2) */}
        <group ref={isA ? motorRef : undefined}>
          <group visible={visibleFor(rotorId('motor'))} {...partBind(rotorId('motor'), 'M-100 · Motor')}>
            <mesh material={pickMat(rotorId('coupling'), 'carbonSteelDark')} castShadow>
              <primitive
                object={createXCylinderCached(0.05, 0.05, COUPLING_X[1] - 0.035, COUPLING_X[1])}
                attach="geometry"
              />
            </mesh>
            <mesh material={pickOwn(rotorId('motor'), own.motor)} castShadow receiveShadow>
              <primitive
                object={createXCylinderCached(
                  MOTOR_R - 0.006,
                  MOTOR_R - 0.006,
                  MOTOR_X[0] + 0.04,
                  MOTOR_X[1] - 0.03,
                  40,
                )}
                attach="geometry"
              />
            </mesh>
            <mesh
              geometry={geo.fins}
              position={[0, AXIS_Y, 0]}
              material={pickOwn(rotorId('motor'), own.motor)}
              castShadow
            />
            <mesh material={pickOwn(rotorId('motor'), own.motor)} castShadow>
              <primitive
                object={createXCylinderCached(MOTOR_R + 0.004, MOTOR_R - 0.01, MOTOR_X[0], MOTOR_X[0] + 0.045, 40)}
                attach="geometry"
              />
            </mesh>
            {/* Fan cowl and grille */}
            <mesh material={pickOwn(rotorId('motor'), own.motor)} castShadow>
              <primitive
                object={createXCylinderCached(
                  MOTOR_R + 0.006,
                  MOTOR_R + 0.006,
                  MOTOR_X[1] - 0.035,
                  MOTOR_X[1] + 0.07,
                  40,
                  true,
                )}
                attach="geometry"
              />
            </mesh>
            <mesh
              position={[MOTOR_X[1] + 0.07, AXIS_Y, 0]}
              rotation={[0, 0, Math.PI / 2]}
              material={pickMat(rotorId('motor'), 'gratingMat')}
            >
              <cylinderGeometry args={[MOTOR_R + 0.004, MOTOR_R + 0.004, 0.004, 40]} />
            </mesh>
            {/* Terminal box, lifting eye, feet */}
            <mesh
              position={[(MOTOR_X[0] + MOTOR_X[1]) / 2 - 0.03, AXIS_Y + MOTOR_R + 0.035, 0]}
              material={pickOwn(rotorId('motor'), own.motor)}
              castShadow
            >
              <boxGeometry args={[0.15, 0.075, 0.15]} />
            </mesh>
            <mesh
              position={[(MOTOR_X[0] + MOTOR_X[1]) / 2 + 0.11, AXIS_Y + MOTOR_R + 0.025, 0]}
              rotation={[0, Math.PI / 2, 0]}
              material={pickMat(rotorId('motor'), 'boltSteel')}
            >
              <torusGeometry args={[0.022, 0.006, 8, 18]} />
            </mesh>
            {[MOTOR_X[0] + 0.09, MOTOR_X[1] - 0.09].map((x) => (
              <mesh
                key={x}
                position={[x, (BASE_TOP_Y + AXIS_Y - MOTOR_R + 0.02) / 2, 0]}
                material={pickOwn(rotorId('motor'), own.motor)}
                castShadow
              >
                <boxGeometry args={[0.06, AXIS_Y - MOTOR_R + 0.02 - BASE_TOP_Y, 0.25]} />
              </mesh>
            ))}
            {/* Nameplate */}
            <mesh
              position={[(MOTOR_X[0] + MOTOR_X[1]) / 2, AXIS_Y + 0.02, MOTOR_R + 0.012]}
              material={pickMat(rotorId('motor'), 'stainlessMachinedRim')}
              raycast={NO_RAYCAST}
            >
              <boxGeometry args={[0.09, 0.05, 0.002]} />
            </mesh>
          </group>
        </group>

        {/* Baseplate and plinth */}
        <group
          visible={visibleFor(isA ? 'baseplate' : 'p100b')}
          {...partBind(isA ? 'baseplate' : 'p100b', isA ? 'Baseplate' : 'P-100B')}
        >
          <mesh position={[0, PLINTH_TOP_Y / 2, 0]} material={pickOwn('baseplate', own.concrete)} receiveShadow>
            <boxGeometry args={[2.05, PLINTH_TOP_Y, 0.66]} />
          </mesh>
          {[-0.25, 0.25].map((zz) => (
            <mesh
              key={zz}
              position={[-0.05, (PLINTH_TOP_Y + BASE_TOP_Y - 0.008) / 2, zz]}
              material={pickMat('baseplate', 'carbonSteelDark')}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[1.9, BASE_TOP_Y - 0.008 - PLINTH_TOP_Y, 0.07]} />
            </mesh>
          ))}
          {[-0.9, -0.24, 0.3, 0.82].map((x) => (
            <mesh
              key={x}
              position={[x, BASE_TOP_Y - 0.02, 0]}
              material={pickMat('baseplate', 'carbonSteelDark')}
              receiveShadow
            >
              <boxGeometry args={[0.06, 0.024, 0.5]} />
            </mesh>
          ))}
          {/* Drip rim */}
          <mesh
            position={[-0.05, BASE_TOP_Y - 0.004, 0]}
            material={pickMat('baseplate', 'carbonSteelDark')}
            receiveShadow
          >
            <boxGeometry args={[1.9, 0.008, 0.56]} />
          </mesh>
        </group>
      </group>
    );
  };

  const suctionBranch = (isA: boolean) => {
    const z = isA ? 0 : PUMP_B_Z;
    const lineId = isA ? 'suction_line' : 'p100b';
    const hvId = isA ? 'hv101' : 'p100b';
    const strId = isA ? 'strainer' : 'p100b';
    return (
      <group>
        <group visible={visibleFor(lineId)} {...partBind(lineId, isA ? '3" Suction Line' : 'P-100B Suction')}>
          <mesh
            geometry={isA ? geo.suctionA.geometry : geo.suctionB.geometry}
            material={suctionPipeMat(lineId)}
            castShadow
          />
          <mesh geometry={geo.reducer} position={[0, 0, z]} material={suctionPipeMat(lineId)} castShadow />
          {flange(`rf${z}`, REDUCER_START_X - 0.008, SUCTION_Y, z, 'x', 0.1, 0.018, pickMat(lineId, 'flangeSteel'))}
          {flange(`rf2${z}`, SUCTION_FLANGE_X - 0.009, AXIS_Y, z, 'x', 0.083, 0.018, pickMat(lineId, 'flangeSteel'))}
        </group>
        {/* HV-101 gate valve: body, bonnet, rising stem, handwheel */}
        <group visible={visibleFor(hvId)} {...partBind(hvId, 'HV-101 · Suction Gate Valve')}>
          {flange(`hv1${z}`, HV101_X - 0.075, SUCTION_Y, z, 'x', 0.1, 0.02, pickMat(hvId, 'castIron'))}
          {flange(`hv2${z}`, HV101_X + 0.075, SUCTION_Y, z, 'x', 0.1, 0.02, pickMat(hvId, 'castIron'))}
          <mesh position={[HV101_X, SUCTION_Y + 0.02, z]} material={pickMat(hvId, 'castIron')} castShadow>
            <boxGeometry args={[0.13, 0.16, 0.12]} />
          </mesh>
          <mesh position={[HV101_X, SUCTION_Y + 0.16, z]} material={pickMat(hvId, 'castIron')} castShadow>
            <cylinderGeometry args={[0.035, 0.05, 0.14, 18]} />
          </mesh>
          <mesh
            position={[HV101_X, SUCTION_Y + 0.24 + (isA ? 0.05 * (s.suctionValveOpeningPct / 100) : 0.05), z]}
            material={pickMat(hvId, 'stainlessMachinedRim')}
          >
            <cylinderGeometry args={[0.007, 0.007, 0.12, 8]} />
          </mesh>
          <mesh
            position={[HV101_X, SUCTION_Y + 0.25, z]}
            rotation={[Math.PI / 2, 0, 0]}
            material={pickMat(hvId, 'valveRed')}
            castShadow
          >
            <torusGeometry args={[0.07, 0.007, 8, 28]} />
          </mesh>
        </group>
        {/* Y-100 basket strainer: pot, quick-release cover, drain */}
        <group visible={visibleFor(strId)} {...partBind(strId, 'Y-100 · Basket Strainer')}>
          <mesh position={[STRAINER_X, SUCTION_Y + 0.06, z]} material={pickMat(strId, 'castIron')} castShadow>
            <cylinderGeometry args={[0.085, 0.08, 0.3, 28]} />
          </mesh>
          <mesh position={[STRAINER_X, SUCTION_Y + 0.22, z]} material={pickMat(strId, 'flangeSteel')} castShadow>
            <cylinderGeometry args={[0.1, 0.1, 0.025, 28]} />
          </mesh>
          {[0, 1, 2, 3].map((k) => (
            <mesh
              key={k}
              position={[
                STRAINER_X + 0.085 * Math.cos((k * Math.PI) / 2 + 0.4),
                SUCTION_Y + 0.245,
                z + 0.085 * Math.sin((k * Math.PI) / 2 + 0.4),
              ]}
              material={pickMat(strId, 'boltSteel')}
            >
              <cylinderGeometry args={[0.008, 0.008, 0.035, 8]} />
            </mesh>
          ))}
          <mesh position={[STRAINER_X, SUCTION_Y - 0.12, z]} material={pickMat(strId, 'boltSteel')}>
            <cylinderGeometry args={[0.012, 0.012, 0.05, 10]} />
          </mesh>
          {/* Debris visible through glass as the basket fills */}
          {isA && glass && s.strainerBlockagePct > 5 && (
            <mesh
              position={[STRAINER_X, SUCTION_Y - 0.05 + 0.1 * (s.strainerBlockagePct / 100), z]}
              material={pickMat(strId, 'gasketDark')}
            >
              <cylinderGeometry args={[0.06, 0.06, Math.max(0.01, 0.22 * (s.strainerBlockagePct / 100)), 20]} />
            </mesh>
          )}
        </group>
      </group>
    );
  };

  const dischargeValves = (isA: boolean) => {
    const z = isA ? 0 : PUMP_B_Z;
    const ckId = isA ? 'check_valve' : 'p100b';
    return (
      <group>
        <group visible={visibleFor(ckId)} {...partBind(ckId, 'NRV-100 · Swing Check')}>
          <mesh position={[CASING_X, CHECK_VALVE_Y, z]} material={pickMat(ckId, 'castIron')} castShadow>
            <cylinderGeometry args={[0.06, 0.06, 0.14, 20]} />
          </mesh>
          <mesh
            position={[CASING_X + 0.055, CHECK_VALVE_Y + 0.01, z]}
            rotation={[0, 0, Math.PI / 2]}
            material={pickMat(ckId, 'castIron')}
            castShadow
          >
            <cylinderGeometry args={[0.045, 0.045, 0.04, 18]} />
          </mesh>
          {flange(`ck1${z}`, CASING_X, CHECK_VALVE_Y - 0.08, z, 'y', 0.075, 0.016, pickMat(ckId, 'flangeSteel'))}
          {flange(`ck2${z}`, CASING_X, CHECK_VALVE_Y + 0.08, z, 'y', 0.075, 0.016, pickMat(ckId, 'flangeSteel'))}
          {/* Discharge isolation gate valve */}
          <mesh position={[CASING_X, DISCHARGE_GATE_Y, z]} material={pickMat(ckId, 'castIron')} castShadow>
            <boxGeometry args={[0.1, 0.1, 0.1]} />
          </mesh>
          <mesh
            position={[CASING_X, DISCHARGE_GATE_Y, z + 0.11]}
            rotation={[Math.PI / 2, 0, 0]}
            material={pickMat(ckId, 'castIron')}
          >
            <cylinderGeometry args={[0.03, 0.04, 0.12, 16]} />
          </mesh>
          <mesh position={[CASING_X, DISCHARGE_GATE_Y, z + 0.19]} material={pickMat(ckId, 'valveRed')}>
            <torusGeometry args={[0.055, 0.006, 8, 24]} />
          </mesh>
        </group>
        {isA && (
          <group visible={visibleFor('pi102')} {...partBind('pi102', 'PI-102 · Discharge Gauge')}>
            <mesh
              position={[CASING_X + 0.06, 0.96, 0]}
              rotation={[0, 0, Math.PI / 2]}
              material={pickMat('pi102', 'stainlessShell')}
            >
              <cylinderGeometry args={[0.007, 0.007, 0.08, 8]} />
            </mesh>
            <mesh
              position={[CASING_X + 0.1, 0.96, 0.012]}
              rotation={[Math.PI / 2, 0, 0]}
              material={pickMat('pi102', 'chromeBezel')}
            >
              <cylinderGeometry args={[0.05, 0.05, 0.026, 28]} />
            </mesh>
            <mesh
              position={[CASING_X + 0.1, 0.96, 0.026]}
              material={ghosted('pi102') ? mats.ghostAccent : own.dialPI102}
              raycast={NO_RAYCAST}
            >
              <circleGeometry args={[0.044, 28]} />
            </mesh>
          </group>
        )}
      </group>
    );
  };

  const dischargeMat = (pid: string) => pipeMat(pid, own.pipeDischarge, flowView);
  const downstreamMat = (pid: string) => pipeMat(pid, own.pipeDownstream, flowView);
  const fill = clamp01((s.tankLevelM + 4) / 12) * 0.92 + 0.04;

  return (
    <group name="pump_skid_p100" ref={rootRef}>
      {pumpUnit(true)}
      {pumpUnit(false)}
      {suctionBranch(true)}
      {suctionBranch(false)}
      {dischargeValves(true)}
      {dischargeValves(false)}

      {/* PI-101 suction gauge on the pump nozzle */}
      <group visible={visibleFor('pi101')} {...partBind('pi101', 'PI-101 · Suction Gauge')}>
        <mesh position={[PI101_X, AXIS_Y + 0.11, 0]} material={pickMat('pi101', 'stainlessShell')}>
          <cylinderGeometry args={[0.007, 0.007, 0.16, 8]} />
        </mesh>
        <mesh
          position={[PI101_X, AXIS_Y + 0.22, 0.012]}
          rotation={[Math.PI / 2, 0, 0]}
          material={pickMat('pi101', 'chromeBezel')}
        >
          <cylinderGeometry args={[0.05, 0.05, 0.026, 28]} />
        </mesh>
        <mesh
          position={[PI101_X, AXIS_Y + 0.22, 0.026]}
          material={ghosted('pi101') ? mats.ghostAccent : own.dialPI101}
          raycast={NO_RAYCAST}
        >
          <circleGeometry args={[0.044, 28]} />
        </mesh>
      </group>

      {/* Suction header from T-100 */}
      <group visible={visibleFor('suction_line')} {...partBind('suction_line', '3" Suction Header')}>
        <mesh geometry={geo.suctionTank.geometry} material={suctionPipeMat('suction_line')} castShadow />
        {inPlant &&
          flange(
            'tankstub',
            TANK_X + TANK_R - 0.02,
            SUCTION_Y,
            TANK_Z,
            'x',
            0.1,
            0.02,
            pickMat('suction_line', 'flangeSteel'),
          )}
        <mesh position={[SUCTION_HEADER_X, SUCTION_Y, TANK_Z]} material={suctionPipeMat('suction_line')}>
          <sphereGeometry args={[SUCTION_PIPE_R * 1.25, 18, 12]} />
        </mesh>
        {/* Header supports */}
        {[TANK_Z, -0.25, PUMP_B_Z + 0.3].map((zz) => (
          <mesh
            key={zz}
            position={[SUCTION_HEADER_X, (SUCTION_Y - SUCTION_PIPE_R) / 2, zz]}
            material={pickMat('suction_line', 'carbonSteelDark')}
            castShadow
          >
            <boxGeometry args={[0.06, SUCTION_Y - SUCTION_PIPE_R, 0.06]} />
          </mesh>
        ))}
      </group>

      {/* Discharge rack: risers, header, FV-100, FT-100, line to R-100 */}
      <group visible={visibleFor('discharge_line')} {...partBind('discharge_line', '2" Discharge Line')}>
        <mesh geometry={geo.riserA.geometry} material={dischargeMat('discharge_line')} castShadow />
        <mesh geometry={geo.riserB.geometry} material={dischargeMat('discharge_line')} castShadow />
        <mesh geometry={geo.header.geometry} material={dischargeMat('discharge_line')} castShadow />
        <mesh position={[CASING_X, DISCHARGE_Y, 0]} material={dischargeMat('discharge_line')}>
          <sphereGeometry args={[DISCHARGE_PIPE_R * 1.35, 18, 12]} />
        </mesh>
        {inPlant ? (
          flange('end', FV100_X - 0.109, DISCHARGE_Y, 0, 'x', 0.075, 0.018, pickMat('discharge_line', 'flangeSteel'))
        ) : (
          <>
            <mesh geometry={geo.downstream.geometry} material={downstreamMat('discharge_line')} castShadow />
            {flange('end', LINE_END_X, 2.37, 0, 'y', 0.075, 0.018, pickMat('discharge_line', 'flangeSteel'))}
            <mesh position={[LINE_END_X + 0.001, 2.18, 0.045]} material={own.sign} raycast={NO_RAYCAST}>
              <planeGeometry args={[0.3, 0.15]} />
            </mesh>
          </>
        )}
        {/* Pipe-rack posts */}
        {(inPlant ? [-0.1] : [-0.1, 1.35]).map((x) => (
          <group key={x}>
            <mesh
              position={[x, (DISCHARGE_Y - DISCHARGE_PIPE_R) / 2, -0.32]}
              material={pickMat('discharge_line', 'carbonSteelDark')}
              castShadow
            >
              <boxGeometry args={[0.08, DISCHARGE_Y - DISCHARGE_PIPE_R, 0.08]} />
            </mesh>
            <mesh
              position={[x, DISCHARGE_Y - DISCHARGE_PIPE_R - 0.02, -0.16]}
              material={pickMat('discharge_line', 'carbonSteelDark')}
              castShadow
            >
              <boxGeometry args={[0.08, 0.04, 0.4]} />
            </mesh>
          </group>
        ))}
      </group>

      {!inPlant && (
        <>
          {/* FV-100 equal-percentage globe valve with diaphragm actuator */}
          <group visible={visibleFor('fv100')} {...partBind('fv100', 'FV-100 · Flow Control Valve')}>
            {flange('fv1', FV100_X - 0.1, DISCHARGE_Y, 0, 'x', 0.075, 0.018, pickMat('fv100', 'flangeSteel'))}
            {flange('fv2', FV100_X + 0.1, DISCHARGE_Y, 0, 'x', 0.075, 0.018, pickMat('fv100', 'flangeSteel'))}
            <mesh position={[FV100_X, DISCHARGE_Y, 0]} material={pickMat('fv100', 'castIron')} castShadow>
              <sphereGeometry args={[0.075, 24, 16]} />
            </mesh>
            <mesh
              position={[FV100_X, DISCHARGE_Y, 0]}
              rotation={[0, 0, Math.PI / 2]}
              material={pickMat('fv100', 'castIron')}
            >
              <cylinderGeometry args={[0.045, 0.045, 0.19, 18]} />
            </mesh>
            <mesh position={[FV100_X, DISCHARGE_Y + 0.11, 0]} material={pickMat('fv100', 'castIron')} castShadow>
              <cylinderGeometry args={[0.035, 0.05, 0.08, 18]} />
            </mesh>
            {[-1, 1].map((side) => (
              <mesh
                key={side}
                position={[FV100_X + side * 0.035, DISCHARGE_Y + 0.21, 0]}
                material={pickMat('fv100', 'carbonSteelDark')}
                castShadow
              >
                <boxGeometry args={[0.012, 0.13, 0.03]} />
              </mesh>
            ))}
            <group ref={stemRef}>
              <mesh position={[FV100_X, DISCHARGE_Y + 0.2, 0]} material={pickMat('fv100', 'stainlessMachinedRim')}>
                <cylinderGeometry args={[0.007, 0.007, 0.12, 8]} />
              </mesh>
              <mesh position={[FV100_X, DISCHARGE_Y + 0.215, 0.015]} material={pickMat('fv100', 'safetyYellow')}>
                <boxGeometry args={[0.03, 0.008, 0.01]} />
              </mesh>
            </group>
            <mesh position={[FV100_X, DISCHARGE_Y + 0.33, 0]} material={pickMat('fv100', 'cwBlue')} castShadow>
              <cylinderGeometry args={[0.13, 0.13, 0.05, 32]} />
            </mesh>
            <mesh position={[FV100_X, DISCHARGE_Y + 0.37, 0]} material={pickMat('fv100', 'cwBlue')} castShadow>
              <sphereGeometry args={[0.13, 32, 10, 0, Math.PI * 2, 0, Math.PI * 0.28]} />
            </mesh>
            {/* Positioner */}
            <mesh
              position={[FV100_X + 0.09, DISCHARGE_Y + 0.21, 0.04]}
              material={pickMat('fv100', 'stainlessShell')}
              castShadow
            >
              <boxGeometry args={[0.07, 0.09, 0.06]} />
            </mesh>
          </group>

          {/* FT-100 magnetic flowmeter */}
          <group visible={visibleFor('ft100')} {...partBind('ft100', 'FT-100 · Magmeter')}>
            {flange('ft1', FT100_X - 0.09, DISCHARGE_Y, 0, 'x', 0.075, 0.018, pickMat('ft100', 'flangeSteel'))}
            {flange('ft2', FT100_X + 0.09, DISCHARGE_Y, 0, 'x', 0.075, 0.018, pickMat('ft100', 'flangeSteel'))}
            <mesh
              position={[FT100_X, DISCHARGE_Y, 0]}
              rotation={[0, 0, Math.PI / 2]}
              material={pickMat('ft100', 'stainlessShell')}
              castShadow
            >
              <cylinderGeometry args={[0.058, 0.058, 0.16, 24]} />
            </mesh>
            <mesh position={[FT100_X, DISCHARGE_Y + 0.1, 0]} material={pickMat('ft100', 'stainlessShell')}>
              <cylinderGeometry args={[0.02, 0.02, 0.06, 12]} />
            </mesh>
            <mesh
              position={[FT100_X, DISCHARGE_Y + 0.16, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={pickMat('ft100', 'cwBlue')}
              castShadow
            >
              <cylinderGeometry args={[0.05, 0.05, 0.05, 24]} />
            </mesh>
          </group>
        </>
      )}

      {!inPlant && (
        <>
          {/* T-100 feed tank */}
          <group visible={visibleFor('t100')} {...partBind('t100', 'T-100 · Feed Tank')}>
            <mesh
              geometry={geo.tankShell}
              material={glass ? mats.glassShell : pickOwn('t100', own.tank)}
              castShadow
              receiveShadow
            />
            <mesh geometry={geo.tankTop} material={glass ? mats.glassShell : pickOwn('t100', own.tank)} castShadow />
            <mesh geometry={geo.tankBottom} material={glass ? mats.glassShell : pickOwn('t100', own.tank)} />
            <mesh
              ref={waterRef}
              position={[TANK_X, TANK_BOTTOM_Y, TANK_Z]}
              scale={[1, fill, 1]}
              material={own.water}
              visible={glass}
              raycast={NO_RAYCAST}
            >
              <primitive object={createWaterColumnCached(TANK_R - 0.02, TANK_HEIGHT)} attach="geometry" />
            </mesh>
            {/* Legs */}
            {[0, 1, 2, 3].map((k) => {
              const a = (k * Math.PI) / 2 + Math.PI / 4;
              return (
                <mesh
                  key={k}
                  position={[
                    TANK_X + (TANK_R - 0.04) * Math.cos(a),
                    (TANK_BOTTOM_Y + 0.05) / 2,
                    TANK_Z + (TANK_R - 0.04) * Math.sin(a),
                  ]}
                  material={pickMat('t100', 'carbonSteelDark')}
                  castShadow
                >
                  <boxGeometry args={[0.08, TANK_BOTTOM_Y + 0.05, 0.08]} />
                </mesh>
              );
            })}
            {/* Outlet nozzle toward the pumps */}
            <mesh
              position={[TANK_X + TANK_R + 0.005, SUCTION_Y, TANK_Z]}
              rotation={[0, 0, Math.PI / 2]}
              material={pickMat('t100', 'flangeSteel')}
            >
              <cylinderGeometry args={[0.1, 0.1, 0.02, 24]} />
            </mesh>
            {/* Manway and vent on the roof */}
            <mesh
              position={[TANK_X - 0.2, TANK_BOTTOM_Y + TANK_HEIGHT + 0.2, TANK_Z]}
              material={pickMat('t100', 'flangeSteel')}
              castShadow
            >
              <cylinderGeometry args={[0.15, 0.15, 0.1, 24]} />
            </mesh>
            <mesh
              position={[TANK_X + 0.25, TANK_BOTTOM_Y + TANK_HEIGHT + 0.25, TANK_Z]}
              material={pickMat('t100', 'flangeSteel')}
            >
              <cylinderGeometry args={[0.03, 0.03, 0.2, 12]} />
            </mesh>
            {/* Level sight glass with live column, and LI-100 dial */}
            <mesh
              position={[TANK_X + 0.15, TANK_BOTTOM_Y + TANK_HEIGHT / 2, TANK_Z + TANK_R + 0.06]}
              material={pickMat('t100', 'sightGlass')}
            >
              <cylinderGeometry args={[0.018, 0.018, TANK_HEIGHT * 0.94, 12, 1, true]} />
            </mesh>
            <mesh
              ref={sightRef}
              position={[TANK_X + 0.15, TANK_BOTTOM_Y + TANK_HEIGHT * 0.03, TANK_Z + TANK_R + 0.06]}
              scale={[1, fill, 1]}
              material={own.water}
              raycast={NO_RAYCAST}
            >
              <primitive object={createWaterColumnCached(0.013, TANK_HEIGHT * 0.94)} attach="geometry" />
            </mesh>
            <mesh
              position={[TANK_X - 0.15, TANK_BOTTOM_Y + 0.5, TANK_Z + TANK_R + 0.03]}
              material={ghosted('t100') ? mats.ghostAccent : own.dialLI100}
              raycast={NO_RAYCAST}
            >
              <circleGeometry args={[0.06, 28]} />
            </mesh>
          </group>

          {/* VFD-100 cabinet */}
          <group visible={visibleFor('vfd')} {...partBind('vfd', 'VFD-100 · Drive')}>
            <mesh
              position={[VFD_POS[0], 0.95, VFD_POS[2]]}
              material={pickMat('vfd', 'insulatedJacket')}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[0.5, 0.95, 0.3]} />
            </mesh>
            <mesh position={[VFD_POS[0], 0.2, VFD_POS[2]]} material={pickMat('vfd', 'carbonSteelDark')} castShadow>
              <boxGeometry args={[0.46, 0.4, 0.26]} />
            </mesh>
            <mesh
              position={[VFD_POS[0], 1.12, VFD_POS[2] + 0.152]}
              material={ghosted('vfd') ? mats.ghostAccent : own.screen}
              raycast={NO_RAYCAST}
            >
              <planeGeometry args={[0.22, 0.14]} />
            </mesh>
            <mesh position={[VFD_POS[0] + 0.15, 0.95, VFD_POS[2] + 0.152]} material={own.led} raycast={NO_RAYCAST}>
              <circleGeometry args={[0.012, 12]} />
            </mesh>
            <mesh position={[VFD_POS[0] - 0.12, 0.95, VFD_POS[2] + 0.152]} material={pickMat('vfd', 'valveRed')}>
              <circleGeometry args={[0.022, 18]} />
            </mesh>
          </group>
        </>
      )}

      {npshView && visibleFor('suction_line') && (
        <group>
          {/* Glass sight tube, the water column, the NPSHr ring and the reading. */}
          <mesh position={[NPSH_X, NPSH_BASE_Y + NPSH_COLUMN_H / 2, 0]} material={mats.glassShell} raycast={NO_RAYCAST}>
            <cylinderGeometry args={[0.016, 0.016, NPSH_COLUMN_H, 16, 1, true]} />
          </mesh>
          <mesh position={[NPSH_X, NPSH_BASE_Y + NPSH_COLUMN_H + 0.01, 0]} material={mats.flangeSteel} raycast={NO_RAYCAST}>
            <cylinderGeometry args={[0.02, 0.02, 0.02, 16]} />
          </mesh>
          <mesh position={[NPSH_X, NPSH_BASE_Y - 0.005, 0]} material={mats.flangeSteel} raycast={NO_RAYCAST}>
            <cylinderGeometry args={[0.022, 0.022, 0.03, 16]} />
          </mesh>
          <mesh ref={npshColRef} position={[NPSH_X, NPSH_BASE_Y, 0]} material={own.npshWater} raycast={NO_RAYCAST} userData={{ noBatch: true }}>
            <primitive object={NPSH_UNIT_COLUMN} attach="geometry" />
          </mesh>
          <mesh ref={npshRingRef} position={[NPSH_X, NPSH_BASE_Y, 0]} rotation={[Math.PI / 2, 0, 0]} material={own.npshRing} raycast={NO_RAYCAST} userData={{ noBatch: true }}>
            <torusGeometry args={[0.024, 0.005, 8, 28]} />
          </mesh>
          <mesh position={[NPSH_X - 0.2, NPSH_BASE_Y + NPSH_COLUMN_H + 0.12, 0]} material={own.npshLabel} raycast={NO_RAYCAST}>
            <planeGeometry args={[0.36, 0.21]} />
          </mesh>
        </group>
      )}

      {/* Water inside the x-ray lines (flow view). Not drawn once the pump is being taken apart. */}
      {flowOn && overlays.explode < 0.04 && (
        <group>
          {visibleFor('suction_line') && (
            <>
              <mesh geometry={geo.waterTank} material={own.waterTank} renderOrder={2} raycast={NO_RAYCAST} userData={{ noCollide: true }} />
              <mesh geometry={geo.waterSuctionA} material={own.waterSuction} renderOrder={2} raycast={NO_RAYCAST} userData={{ noCollide: true }} />
              <mesh geometry={geo.waterSuctionB} material={own.waterSuctionB} renderOrder={2} raycast={NO_RAYCAST} userData={{ noCollide: true }} />
            </>
          )}
          {visibleFor('discharge_line') && (
            <>
              <mesh geometry={geo.waterOut} material={own.waterOut} renderOrder={2} raycast={NO_RAYCAST} userData={{ noCollide: true }} />
              <mesh geometry={geo.waterDischargeA} material={own.waterDischarge} renderOrder={2} raycast={NO_RAYCAST} userData={{ noCollide: true }} />
              <mesh geometry={geo.waterDischargeB} material={own.waterDischargeB} renderOrder={2} raycast={NO_RAYCAST} userData={{ noCollide: true }} />
            </>
          )}
        </group>
      )}

      {/* Live effects */}
      <instancedMesh
        ref={flowRef}
        args={[geo.flowParticle, own.flow, FLOW_COUNT]}
        raycast={NO_RAYCAST}
        frustumCulled={false}
        visible={false}
      />
      <instancedMesh
        ref={vapourRef}
        args={[geo.bubble, own.vapour, CAV_COUNT]}
        raycast={NO_RAYCAST}
        frustumCulled={false}
        visible={false}
      />
      <instancedMesh
        ref={gasRef}
        args={[geo.bubble, own.gas, GAS_COUNT]}
        raycast={NO_RAYCAST}
        frustumCulled={false}
        visible={false}
      />
      <mesh ref={selRingRef} geometry={geo.ringGeo} material={own.ring} raycast={NO_RAYCAST} visible={false} />
    </group>
  );
}

/**
 * One water-core mesh from several pipe runs: uv.x becomes the distance along the line in metres
 * (continuing from run to run) and `aEye` marks the piece that ends at an impeller eye.
 */
function waterCoreGeometry(
  runs: Array<{ points: Array<[number, number, number]>; r: number; bend?: number; eye?: boolean; startAt?: number }>,
): THREE.BufferGeometry {
  let along = runs[0]?.startAt ?? 0;
  const parts = runs.map((run) => {
    const { geometry, curve } = createPipeRun(run.points, run.r, run.bend, 12);
    const len = curve.getLength();
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setX(i, along + uv.getX(i) * len);
    along += len;
    geometry.setAttribute('aEye', new THREE.Float32BufferAttribute(new Float32Array(uv.count).fill(run.eye ? 1 : 0), 1));
    return geometry;
  });
  const merged = mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
  for (const g of parts) g.dispose();
  return merged;
}

/** Unit-height water column standing on y = 0, scaled to the NPSH available. */
const NPSH_UNIT_COLUMN = (() => {
  const g = new THREE.CylinderGeometry(0.0115, 0.0115, 1, 14);
  g.translate(0, 0.5, 0);
  return g;
})();

/* ---------------------------------------------------------------- cached geometry */

const _geoCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = _geoCache.get(key);
  if (!g) {
    g = make();
    _geoCache.set(key, g);
  }
  return g;
}

function createXCylinderCached(r0: number, r1: number, x0: number, x1: number, seg = 32, open = false) {
  return cached(`xc|${r0}|${r1}|${x0}|${x1}|${seg}|${open}`, () => {
    const g = createXCylinder(r0, r1, x0, x1, seg, open);
    g.translate(0, AXIS_Y, 0);
    return g;
  });
}

function createAxialRingCached(rOut: number, rIn: number, t: number) {
  return cached(`ar|${rOut.toFixed(4)}|${rIn.toFixed(4)}|${t}`, () => createAxialRing(rOut, rIn, t, 40));
}

/** Water column standing on y = 0, scaled in Y for the level. */
function createWaterColumnCached(r: number, h: number) {
  return cached(`wc|${r}|${h}`, () => {
    const g = new THREE.CylinderGeometry(r, r, h, 32);
    g.translate(0, h / 2, 0);
    return g;
  });
}
