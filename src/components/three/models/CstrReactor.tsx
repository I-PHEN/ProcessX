'use client';

/**
 * CstrReactor — Physically accurate 1:1 metric ASME Section VIII Div. 1
 * Jacketed Exothermic CSTR (R-100 · Propylene Oxide Hydrolysis).
 *
 * Key architecture guarantees:
 * - Stepped concentric double-wall cutaway (outer SA-516-70 jacket opens wider [-18°..+112°]
 *   than inner 316L wetted shell [-5°..+99°]) exposing spiral baffle SB-100, coolant flow,
 *   mineral fouling crust, Rankine free-surface vortex cross-section, and dual Rushton + PBT turbines.
 * - Zero floating cutaway parts: front 45° baffle and 45° structural column appear strictly in
 *   assembled/glass/teardown, while top 2:1 ellipsoidal dome + 24-stud main body flange stay intact
 *   until Teardown Stage 2 lifts the dome head vertically.
 * - Zero runtime shader recompiles, zero useFrame React re-renders, allocation-free useFrame loops,
 *   and full Eco/lowPower instanced fallback.
 */

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import {
  createCstrFeedJetMaterial,
  createCstrGlassShellMaterial,
  createCstrJacketCoolantMaterial,
  createCstrLiquidBodyMaterial,
  createCstrReliefPlumeMaterial,
  createCstrVortexSurfaceMaterial,
} from '@/lib/three/cstrShaders';
import {
  advanceShaderPhase,
  approach,
  cloneState,
  easeState,
  type EaseTimes,
} from '@/lib/three/motion';
import { mergeStaticParts } from '@/lib/three/geometryMerge';
import {
  createGaugeDialTexture,
  createGhostMaterialSet,
  createIndustrialMaterialSet,
} from '@/lib/three/pbr';
import {
  BoltedFlangeRing,
  buildFilletedPipeGeo,
  FlangedPipe,
} from '@/lib/three/pipeBuilder';
import {
  computeCstrLiveAnchor,
  computeTeardownFactors,
} from '@/lib/three/spatialRegistry';
import {
  DEFAULT_OVERLAYS_3D,
  type ColorMode3D,
  type Cstr3dState,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import type { StageProbeHit } from '@/lib/three/probe';
import { LitMaterials } from '@/lib/three/litMaterials';
import { partFocus } from '@/lib/three/partFocus';
import { useSafeDispose } from '@/lib/three/useDispose';
import { FEED_LINE_SPEC, PRODUCT_DISCHARGE_SPEC, PRODUCT_SUCTION_SPEC } from '@/lib/cstr/lines';
import { FLOW_COLORS, flowLine, heatColor, shownSpeed } from '@/lib/three/flowLines';
import { FlowArrows } from './FlowArrows';
import { lineDistanceAt, type PipeLineSpec, type V3 } from '@/lib/three/pipingKit';
import { ControlValve, PipeLine, controlValveLength } from './Piping';

const NO_RAYCAST: THREE.Object3D['raycast'] = () => null;

/** Cooling-water routes in model coordinates (from the header or grade to the jacket and back). */
export interface CstrUtilityRoutes {
  cwSupply: ReadonlyArray<V3>;
  cwReturn: ReadonlyArray<V3>;
  /** The supply starts and the return ends inside a header (no flange there). */
  headerTieIn?: boolean;
}

/** On its own the reactor's cooling water comes up from below grade beside the skid. */
export const LAB_UTILITY_ROUTES: CstrUtilityRoutes = {
  cwSupply: [
    [1.86, 0.25, -0.38],
    [1.86, 1.14, -0.38],
    [0.98, 1.14, -0.38],
  ],
  cwReturn: [
    [0.98, 2.52, -0.38],
    [1.86, 2.52, -0.38],
    [1.86, 2.52, -0.72],
    [1.86, 0.25, -0.72],
  ],
};

const TV100_POS: V3 = [1.36, 1.14, -0.38];

const CW_SUPPLY_BASE: Omit<PipeLineSpec, 'points'> = {
  radius: 0.0365,
  service: 'water',
  label: 'CWS  2½"-CW-2011',
  labelSide: [0, 0, 1],
};

const CW_RETURN_BASE: Omit<PipeLineSpec, 'points'> = {
  radius: 0.0365,
  service: 'water',
  label: 'CWR  2½"-CW-2012',
  labelSide: [1, 0, 0],
};

const FEED_VALVE_AT = lineDistanceAt(FEED_LINE_SPEC.points, FEED_LINE_SPEC.radius, [-1.22, 1.56, 0.02]);

// ---- Physical geometry constants (metres, Y-up, floor y = 0.000) ----
const R_VESSEL_IN = 0.700;
const WALL_T = 0.008;
const R_VESSEL_OUT = R_VESSEL_IN + WALL_T; // 0.708
const R_JACKET_IN = 0.768; // 60 mm annular spiral channel
const JACKET_T = 0.010;
const R_JACKET_OUT = R_JACKET_IN + JACKET_T; // 0.778

const Y_BOT_TAN = 1.070;
const Y_TOP_TAN = 2.870; // H_tan = 1.800 m
const Y_JACKET_TOP = 2.650;
const VESSEL_H = Y_TOP_TAN - Y_BOT_TAN; // 1.800 m
const JACKET_H = Y_JACKET_TOP - Y_BOT_TAN; // 1.580 m
const HEAD_DEPTH_IN = 0.350;
const HEAD_DEPTH_V_OUT = 0.358;
const HEAD_DEPTH_J_IN = 0.402;
const HEAD_DEPTH_J_OUT = 0.412;

const Y_LIQUID = 2.461; // Exact 2.50 m³ operating fill height
const Y_RUSHTON = 1.240;
const Y_PBT = 1.960; // S = 1.5 * Di (0.72 m)
const SHAFT_R = 0.032;

// Stepped cutaway arcs in XZ plane: atan2(z, x), 0° = +X, 90° = +Z
// Camera sits around +50°. Inner intact [99°..355°], Outer intact [112°..342°]
const INNER_CUT_START_DEG = 99;
const INNER_CUT_END_DEG = 355;
const OUTER_CUT_START_DEG = 112;
const OUTER_CUT_END_DEG = 342;
const SPIRAL_CUT_START_DEG = 105;
const SPIRAL_CUT_END_DEG = 349;

/**
 * True when a particle at (x, z) would sit in the cutaway's open wedge between `startDeg` and
 * `endDeg` (the arc that stays intact), counting its half-length `clearance` at radius r.
 */
/**
 * How the stirrer turns the liquid over, drawn on the two cut faces: down the shaft and out from the
 * upper blades, and round above and below the lower ones, which throw it at the wall.
 */
const STIR_LINES = [95, 359].flatMap((deg) => {
  const a = (deg * Math.PI) / 180;
  const loop = (id: string, pts: Array<[number, number]>) => flowLine(id, pts.map(([r, y]): V3 => [r * Math.cos(a), y, r * Math.sin(a)]), 0.012);
  return [
    loop('axial', [[0.2, 2.3], [0.2, 1.72], [0.56, 1.72], [0.56, 2.3], [0.2, 2.3]]),
    loop('radial', [[0.24, 1.25], [0.56, 1.25], [0.56, 1.56], [0.24, 1.56]]),
    loop('radial', [[0.24, 1.2], [0.52, 1.2], [0.52, 1.0], [0.24, 1.0]]),
  ];
});

function inOpenCut(x: number, z: number, clearance: number, startDeg: number, endDeg: number): boolean {
  const r = Math.max(0.05, Math.hypot(x, z));
  const deg = ((THREE.MathUtils.radToDeg(Math.atan2(z, x)) % 360) + 360) % 360;
  const margin = THREE.MathUtils.radToDeg(clearance / r) + 2;
  return deg < startDeg + margin || deg > endDeg - margin;
}

const LEG_ANGLES_DEG = [45, 135, 225, 315] as const;
const LEG_R = 0.865;
const MAIN_BOLT_COUNT = 24;
const MAIN_BOLT_R = 0.768;

// Few, small tracers so the cutaway reads as calm circulation rather than a swarm.
const TRACER_COUNT_HI = 72;
const TRACER_COUNT_LO = 32;
const TRACER_SCALE = 1.5;
/** Clearance (m) a tracer keeps from the cut faces and the wall, about half its length. */
const TRACER_CLEARANCE = 0.06;
const BOIL_BUBBLE_COUNT_HI = 76;
const BOIL_BUBBLE_COUNT_LO = 28;
const JACKET_DART_COUNT = 24;
const HEAT_CHEVRON_COUNT = 20;

const DEFAULT_CSTR_STATE: Cstr3dState = {
  tempC: 73.5,
  jacketTempC: 21.8,
  jacketInletTempC: 14.0,
  jacketOutletTempC: 27.6,
  conversion: 0.87,
  qGenKW: 958,
  qJacketKW: 398,
  actualRpm: 120,
  bafflesInstalled: true,
  vortexDepthNorm: 0.04,
  effectiveMixFrac: 1.0,
  hotspotDeltaC: 0,
  jacketVelocityMs: 0.42,
  jacketFouling: 0.0001,
  foulingSharePct: 7.5,
  tv100OpeningPct: 58,
  fv100OpeningPct: 50,
  vesselPressureBar: 2.0,
  boilIntensity: 0,
  psvLiftFrac: 0,
  psvVentKgS: 0,
  safetyRegime: 'normal',
  warnings: [],
};

/**
 * How fast each visual follows the solver, in seconds. The values mimic the
 * hardware: the agitator spins up over about a second, control valves stroke in
 * under half a second, the PSV pops almost at once, and colours warm through
 * rather than flip.
 */
const CSTR_EASE: EaseTimes<Cstr3dState> = {
  tempC: 0.4,
  jacketTempC: 0.4,
  jacketInletTempC: 0.4,
  jacketOutletTempC: 0.4,
  conversion: 0.45,
  qGenKW: 0.4,
  qJacketKW: 0.4,
  actualRpm: 0.9,
  vortexDepthNorm: 0.8,
  effectiveMixFrac: 0.6,
  hotspotDeltaC: 0.5,
  jacketVelocityMs: 0.5,
  jacketFouling: 0.7,
  foulingSharePct: 0.7,
  tv100OpeningPct: 0.4,
  fv100OpeningPct: 0.4,
  vesselPressureBar: 0.3,
  boilIntensity: 0.45,
  psvLiftFrac: 0.1,
  psvVentKgS: 0.1,
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function sampleTempColor(tC: number, target: THREE.Color): THREE.Color {
  const f = clamp01((tC - 16) / 112);
  if (f < 0.45) {
    const u = f / 0.45;
    target.setRGB(0.14 + 0.81 * u, 0.56 + 0.08 * u, 0.90 - 0.76 * u);
  } else {
    const u = (f - 0.45) / 0.55;
    target.setRGB(0.95, 0.64 - 0.42 * u, 0.14 + 0.02 * u);
  }
  return target;
}

/**
 * Smooth-normal vertical thick cylindrical shell arc spanning Y in [0, height].
 * Outward normal verified via right-hand rule: (+Y) x (tangent_th) = (+cos th, 0, +sin th).
 */
function createSmoothVerticalThickArcGeo(
  rOut: number,
  rIn: number,
  height: number,
  startDeg = 0,
  endDeg = 360,
  seg = 64,
  radSubdivs = 1,
  includeTopCap = true,
): THREE.BufferGeometry {
  const full = endDeg - startDeg >= 359.99;
  const a0 = THREE.MathUtils.degToRad(full ? 0 : startDeg);
  const a1 = THREE.MathUtils.degToRad(full ? 360 : endDeg);

  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vCount = 0;

  const pushV = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
  ): number => {
    pos.push(x, y, z);
    nrm.push(nx, ny, nz);
    uv.push(u, v);
    return vCount++;
  };
  const pushQuad = (a: number, b: number, c: number, d: number) => {
    idx.push(a, b, c, a, c, d);
  };

  // 1) Outer curved wall
  const outerBase = vCount;
  for (let i = 0; i <= seg; i++) {
    const th = a0 + ((a1 - a0) * i) / seg;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const u = th / (Math.PI * 2);
    pushV(rOut * c, 0, rOut * s, c, 0, s, u, 0);
    pushV(rOut * c, height, rOut * s, c, 0, s, u, 1);
  }
  for (let i = 0; i < seg; i++) {
    const i0 = outerBase + i * 2;
    pushQuad(i0, i0 + 1, i0 + 3, i0 + 2);
  }

  // 2) Inner curved wall
  const innerBase = vCount;
  for (let i = 0; i <= seg; i++) {
    const th = a0 + ((a1 - a0) * i) / seg;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const u = th / (Math.PI * 2);
    pushV(rIn * c, 0, rIn * s, -c, 0, -s, u, 0);
    pushV(rIn * c, height, rIn * s, -c, 0, -s, u, 1);
  }
  for (let i = 0; i < seg; i++) {
    const i0 = innerBase + i * 2;
    pushQuad(i0, i0 + 2, i0 + 3, i0 + 1);
  }

  // 3) Top annular cap (normal +Y)
  if (includeTopCap) {
    const topBase = vCount;
    for (let i = 0; i <= seg; i++) {
      const th = a0 + ((a1 - a0) * i) / seg;
      const c = Math.cos(th);
      const s = Math.sin(th);
      pushV(rIn * c, height, rIn * s, 0, 1, 0, 0.5 + 0.5 * (rIn / rOut) * c, 0.5 + 0.5 * (rIn / rOut) * s);
      pushV(rOut * c, height, rOut * s, 0, 1, 0, 0.5 + 0.5 * c, 0.5 + 0.5 * s);
    }
    for (let i = 0; i < seg; i++) {
      const i0 = topBase + i * 2;
      pushQuad(i0, i0 + 2, i0 + 3, i0 + 1);
    }
  }

  // 4) Bottom annular cap (normal -Y)
  const botBase = vCount;
  for (let i = 0; i <= seg; i++) {
    const th = a0 + ((a1 - a0) * i) / seg;
    const c = Math.cos(th);
    const s = Math.sin(th);
    pushV(rIn * c, 0, rIn * s, 0, -1, 0, 0.5 + 0.5 * (rIn / rOut) * c, 0.5 + 0.5 * (rIn / rOut) * s);
    pushV(rOut * c, 0, rOut * s, 0, -1, 0, 0.5 + 0.5 * c, 0.5 + 0.5 * s);
  }
  for (let i = 0; i < seg; i++) {
    const i0 = botBase + i * 2;
    pushQuad(i0, i0 + 1, i0 + 3, i0 + 2);
  }

  // 5) Longitudinal cutaway rim faces (radially subdivided so Rankine vortex top rim conforms cleanly)
  if (!full) {
    const rSteps = Math.max(1, radSubdivs);
    {
      const c = Math.cos(a0);
      const s = Math.sin(a0);
      const base = vCount;
      for (let j = 0; j <= rSteps; j++) {
        const rf = j / rSteps;
        const r = rIn + (rOut - rIn) * rf;
        pushV(r * c, 0, r * s, s, 0, -c, rf, 0);
        pushV(r * c, height, r * s, s, 0, -c, rf, 1);
      }
      for (let j = 0; j < rSteps; j++) {
        const i0 = base + j * 2;
        pushQuad(i0, i0 + 2, i0 + 3, i0 + 1);
      }
    }
    {
      const c = Math.cos(a1);
      const s = Math.sin(a1);
      const base = vCount;
      for (let j = 0; j <= rSteps; j++) {
        const rf = j / rSteps;
        const r = rIn + (rOut - rIn) * rf;
        pushV(r * c, 0, r * s, -s, 0, c, rf, 0);
        pushV(r * c, height, r * s, -s, 0, c, rf, 1);
      }
      for (let j = 0; j < rSteps; j++) {
        const i0 = base + j * 2;
        pushQuad(i0, i0 + 1, i0 + 3, i0 + 2);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * True 2:1 thick ASME ellipsoidal head arc (bulges +Y when isTop=true, -Y when isTop=false).
 */
function createThickEllipsoidalHeadArcGeo(
  rOut: number,
  rIn: number,
  depthOut: number,
  depthIn: number,
  isTop: boolean,
  startDeg = 0,
  endDeg = 360,
  latSeg = 20,
  lonSeg = 56,
): THREE.BufferGeometry {
  const full = endDeg - startDeg >= 359.99;
  const a0 = THREE.MathUtils.degToRad(full ? 0 : startDeg);
  const a1 = THREE.MathUtils.degToRad(full ? 360 : endDeg);
  const signY = isTop ? 1 : -1;

  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vCount = 0;

  const pushV = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
  ): number => {
    pos.push(x, y, z);
    nrm.push(nx, ny, nz);
    uv.push(u, v);
    return vCount++;
  };
  const pushQuad = (a: number, b: number, c: number, d: number) => {
    idx.push(a, b, c, a, c, d);
  };

  const buildShellSurface = (r: number, d: number, outward: boolean) => {
    const base = vCount;
    for (let i = 0; i <= latSeg; i++) {
      const vFrac = i / latSeg;
      const phi = (vFrac * Math.PI) / 2;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      for (let j = 0; j <= lonSeg; j++) {
        const uFrac = j / lonSeg;
        const th = a0 + (a1 - a0) * uFrac;
        const ct = Math.cos(th);
        const st = Math.sin(th);
        const x = r * cp * ct;
        const y = signY * d * sp;
        const z = r * cp * st;
        let nx = (cp * ct) / r;
        let ny = (signY * sp) / d;
        let nz = (cp * st) / r;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        const mul = outward ? 1 / nLen : -1 / nLen;
        nx *= mul;
        ny *= mul;
        nz *= mul;
        pushV(x, y, z, nx, ny, nz, uFrac, vFrac);
      }
    }
    const stride = lonSeg + 1;
    for (let i = 0; i < latSeg; i++) {
      for (let j = 0; j < lonSeg; j++) {
        const p00 = base + i * stride + j;
        const p10 = base + (i + 1) * stride + j;
        const p01 = p00 + 1;
        const p11 = p10 + 1;
        // For isTop=true, (dP/dphi) x (dP/dth) points outward; for isTop=false flip
        const flip = isTop !== outward;
        if (!flip) {
          pushQuad(p00, p10, p11, p01);
        } else {
          pushQuad(p00, p01, p11, p10);
        }
      }
    }
  };

  buildShellSurface(rOut, depthOut, true);
  buildShellSurface(rIn, depthIn, false);

  // Tangent annular flange seam rim at phi = 0 (y = 0)
  const rimBase = vCount;
  for (let j = 0; j <= lonSeg; j++) {
    const th = a0 + ((a1 - a0) * j) / lonSeg;
    const ct = Math.cos(th);
    const st = Math.sin(th);
    const ny = -signY;
    pushV(rIn * ct, 0, rIn * st, 0, ny, 0, j / lonSeg, 0);
    pushV(rOut * ct, 0, rOut * st, 0, ny, 0, j / lonSeg, 1);
  }
  for (let j = 0; j < lonSeg; j++) {
    const i0 = rimBase + j * 2;
    if (isTop) pushQuad(i0, i0 + 1, i0 + 3, i0 + 2);
    else pushQuad(i0, i0 + 2, i0 + 3, i0 + 1);
  }

  // Cutaway longitudinal walls at a0 and a1
  if (!full) {
    const addCutWall = (th: number, flipNormal: boolean) => {
      const ct = Math.cos(th);
      const st = Math.sin(th);
      const nx = flipNormal ? -st : st;
      const nz = flipNormal ? ct : -ct;
      const base = vCount;
      for (let i = 0; i <= latSeg; i++) {
        const phi = (i / latSeg) * (Math.PI / 2);
        const cp = Math.cos(phi);
        const sp = Math.sin(phi);
        pushV(rIn * cp * ct, signY * depthIn * sp, rIn * cp * st, nx, 0, nz, 0, i / latSeg);
        pushV(rOut * cp * ct, signY * depthOut * sp, rOut * cp * st, nx, 0, nz, 1, i / latSeg);
      }
      for (let i = 0; i < latSeg; i++) {
        const i0 = base + i * 2;
        if (isTop !== flipNormal) pushQuad(i0, i0 + 1, i0 + 3, i0 + 2);
        else pushQuad(i0, i0 + 2, i0 + 3, i0 + 1);
      }
    };
    addCutWall(a0, false);
    addCutWall(a1, true);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * Polar annular surface disc for Rankine vortex free surface (rIn..rOut across [startDeg..endDeg]).
 */
function createPolarDiscArcGeo(
  rIn: number,
  rOut: number,
  startDeg = 0,
  endDeg = 360,
  radSeg = 34,
  angSeg = 72,
): THREE.BufferGeometry {
  const full = endDeg - startDeg >= 359.99;
  const a0 = THREE.MathUtils.degToRad(full ? 0 : startDeg);
  const a1 = THREE.MathUtils.degToRad(full ? 360 : endDeg);
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= radSeg; i++) {
    const rf = i / radSeg;
    const r = rIn + (rOut - rIn) * rf;
    for (let j = 0; j <= angSeg; j++) {
      const af = j / angSeg;
      const th = a0 + (a1 - a0) * af;
      pos.push(r * Math.cos(th), 0, r * Math.sin(th));
      nrm.push(0, 1, 0);
      uv.push(af, rf);
    }
  }
  const stride = angSeg + 1;
  for (let i = 0; i < radSeg; i++) {
    for (let j = 0; j < angSeg; j++) {
      const p00 = i * stride + j;
      const p10 = (i + 1) * stride + j;
      idx.push(p00, p00 + 1, p10 + 1, p00, p10 + 1, p10);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * Helical spiral baffle ribbon or helical coolant fluid ribbon inside the annular jacket.
 * Clips cleanly to [clipStartDeg, clipEndDeg] when trimmed for cutaway so segments never poke out.
 */
function createSpiralRibbonGeo(
  rInner: number,
  rOuter: number,
  yStart: number,
  yEnd: number,
  turns: number,
  halfHeight: number,
  clipStartDeg?: number,
  clipEndDeg?: number,
): THREE.BufferGeometry {
  const totalSteps = 220;
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vCount = 0;

  const isClipped = clipStartDeg !== undefined && clipEndDeg !== undefined;
  const degStart = clipStartDeg ?? 0;
  const degEnd = clipEndDeg ?? 360;

  const inArc = (deg: number) => {
    if (!isClipped) return true;
    const d = ((deg % 360) + 360) % 360;
    return d >= degStart && d <= degEnd;
  };

  let segStart = -1;
  const flushRun = (i0: number, i1: number) => {
    if (i1 - i0 < 2) return;
    const runLen = i1 - i0;
    const base = vCount;
    for (let k = i0; k <= i1; k++) {
      const f = k / totalSteps;
      const th = f * turns * Math.PI * 2;
      const yMid = yStart + (yEnd - yStart) * f;
      const c = Math.cos(th);
      const s = Math.sin(th);
      // 4 ring vertices around ribbon cross section: inner-bot, outer-bot, outer-top, inner-top
      pos.push(
        rInner * c, yMid - halfHeight, rInner * s,
        rOuter * c, yMid - halfHeight, rOuter * s,
        rOuter * c, yMid + halfHeight, rOuter * s,
        rInner * c, yMid + halfHeight, rInner * s,
      );
      nrm.push(
        0, -1, 0,
        c, 0, s,
        0, 1, 0,
        -c, 0, -s,
      );
      uv.push(f, 0, f, 0.35, f, 0.65, f, 1);
      vCount += 4;
    }
    for (let k = 0; k < runLen; k++) {
      const a = base + k * 4;
      const b = base + (k + 1) * 4;
      // Top (+Y), Bottom (-Y), Outer (+r), Inner (-r)
      idx.push(a + 3, a + 2, b + 2, a + 3, b + 2, b + 3);
      idx.push(a + 0, b + 0, b + 1, a + 0, b + 1, a + 1);
      idx.push(a + 1, b + 1, b + 2, a + 1, b + 2, a + 2);
      idx.push(a + 0, a + 3, b + 3, a + 0, b + 3, b + 0);
    }
  };

  for (let i = 0; i <= totalSteps; i++) {
    const f = i / totalSteps;
    const deg = f * turns * 360;
    const inside = inArc(deg);
    if (inside && segStart < 0) segStart = i;
    if ((!inside || i === totalSteps) && segStart >= 0) {
      flushRun(segStart, inside ? i : i - 1);
      segStart = -1;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth 64-segment helical coil spring around Y axis for PSV-100. */
function createCoilSpringGeo(
  coilR: number,
  wireR: number,
  height: number,
  turns = 6,
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const segs = 64;
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const th = f * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(coilR * Math.cos(th), f * height, coilR * Math.sin(th)));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, 64, wireR, 8, false);
}

function LiveCstrSelectionRing({
  activeId,
  smoothExplodeRef,
}: {
  activeId: string | null | undefined;
  smoothExplodeRef: React.MutableRefObject<number>;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const ringMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        emissive: '#f59e0b',
        emissiveIntensity: 0.9,
        roughness: 0.25,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      }),
    [],
  );
  useSafeDispose(ringMat, (m) => m.dispose());

  useFrame((state) => {
    const m = ringRef.current;
    if (!m) return;
    if (!activeId) {
      m.visible = false;
      return;
    }
    const { u1, u2, u3 } = computeTeardownFactors(smoothExplodeRef.current);
    const pose = computeCstrLiveAnchor(activeId, { u1, u2, u3 });
    if (!pose) {
      m.visible = false;
      return;
    }
    m.visible = true;
    m.position.set(pose.anchor[0], pose.anchor[1], pose.anchor[2]);
    m.rotation.set(pose.ringRotation[0], pose.ringRotation[1], pose.ringRotation[2]);
    const pulse =
      (pose.ringRadius / 0.34) * (1 + 0.035 * Math.sin(state.clock.getElapsedTime() * 4.2));
    m.scale.set(pulse, pulse, 1);
  });

  return (
    <mesh ref={ringRef} raycast={NO_RAYCAST} material={ringMat} visible={false}>
      <torusGeometry args={[0.34, 0.012, 10, 44]} />
    </mesh>
  );
}

export interface CstrReactorModelProps {
  shellMode?: ShellMode;
  cutaway?: boolean;
  colorMode?: ColorMode3D;
  cstrState?: Cstr3dState;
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
  /** Cooling-water routes (model coordinates); the plant runs them up to the rack headers. */
  utilityRoutes?: CstrUtilityRoutes;
}

export const CstrReactorModel = memo(function CstrReactorModel({
  shellMode,
  cutaway = true,
  colorMode = 'realistic',
  cstrState,
  overlays = DEFAULT_OVERLAYS_3D,
  dark = true,
  lowPower = false,
  preview = false,
  selectedPartId = null,
  highlightedPartId = null,
  litPartIds = null,
  onPartSelect,
  onPartHover,
  utilityRoutes = LAB_UTILITY_ROUTES,
}: CstrReactorModelProps) {
  const mode: ShellMode = shellMode ?? (cutaway ? 'cutaway' : 'assembled');
  const cs = cstrState ?? DEFAULT_CSTR_STATE;
  const mats = useMemo(() => createIndustrialMaterialSet(dark), [dark]);
  const ghostMats = useMemo(() => createGhostMaterialSet(mats), [mats]);
  const lit = useMemo(() => new LitMaterials(), []);
  useSafeDispose(lit, (l) => l.dispose());
  useSafeDispose(mats, (m) => m.dispose());

  // Custom procedural PBR / shader materials
  const vortexMat = useMemo(() => createCstrVortexSurfaceMaterial(dark), [dark]);
  const liquidBodyMat = useMemo(() => createCstrLiquidBodyMaterial(dark), [dark]);
  const jacketCoolantMat = useMemo(() => createCstrJacketCoolantMaterial(dark), [dark]);
  const reliefPlumeMat = useMemo(() => createCstrReliefPlumeMaterial(dark), [dark]);
  const glassShellMat = useMemo(() => createCstrGlassShellMaterial(dark), [dark]);
  const feedJetMat = useMemo(() => createCstrFeedJetMaterial(dark), [dark]);
  useSafeDispose(vortexMat, (m) => m.dispose());
  useSafeDispose(liquidBodyMat, (m) => m.dispose());
  useSafeDispose(jacketCoolantMat, (m) => m.dispose());
  useSafeDispose(reliefPlumeMat, (m) => m.dispose());
  useSafeDispose(glassShellMat, (m) => m.dispose());
  useSafeDispose(feedJetMat, (m) => m.dispose());

  const jacketShellMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: dark ? '#2d4b5a' : '#355c70',
        metalness: 0.45,
        roughness: 0.42,
        side: THREE.DoubleSide,
      }),
    [dark],
  );
  const jacketCutMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: dark ? '#34586a' : '#3e6a80',
        metalness: 0.5,
        roughness: 0.4,
        side: THREE.DoubleSide,
      }),
    [dark],
  );
  const foulingCrustMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#9c6632',
        roughness: 0.92,
        metalness: 0.06,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      }),
    [],
  );
  const boilBubbleMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#e0f2fe',
        emissive: '#93c5fd',
        emissiveIntensity: 0.28,
        roughness: 0.15,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    [],
  );
  const tracerMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.25,
        metalness: 0.12,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    [],
  );
  const dartMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.45,
        roughness: 0.25,
      }),
    [],
  );
  const heatMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#fb923c',
        emissive: '#ea580c',
        emissiveIntensity: 0.65,
        roughness: 0.3,
      }),
    [],
  );
  const lgLiquidMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.2,
        roughness: 0.2,
      }),
    [],
  );

  useSafeDispose(jacketShellMat, (m) => m.dispose());
  useSafeDispose(jacketCutMat, (m) => m.dispose());
  useSafeDispose(foulingCrustMat, (m) => m.dispose());
  useSafeDispose(boilBubbleMat, (m) => m.dispose());
  useSafeDispose(tracerMat, (m) => m.dispose());
  useSafeDispose(dartMat, (m) => m.dispose());
  useSafeDispose(heatMat, (m) => m.dispose());
  useSafeDispose(lgLiquidMat, (m) => m.dispose());

  // Bourdon pressure dial textures (shared via _gaugeDialCache; do not dispose)
  const piDialTex = useMemo(
    () => createGaugeDialTexture('PI-100', '0–5', 'BAR', 0.35, false),
    [],
  );
  const spDialTex = useMemo(
    () => createGaugeDialTexture('SP-100', '3.5', 'BAR', 0.58),
    [],
  );
  const tiInDialTex = useMemo(
    () => createGaugeDialTexture('TI-101', '14.0', '°C', 0.28),
    [],
  );
  const tiOutDialTex = useMemo(
    () => createGaugeDialTexture('TI-102', '28.0', '°C', 0.46),
    [],
  );

  // Pre-built stepped concentric geometries (zero runtime rebuild)
  const geos = useMemo(() => {
    const innerCylCut = createSmoothVerticalThickArcGeo(
      R_VESSEL_OUT,
      R_VESSEL_IN,
      VESSEL_H,
      INNER_CUT_START_DEG,
      INNER_CUT_END_DEG,
      64,
    );
    const innerCylFull = createSmoothVerticalThickArcGeo(
      R_VESSEL_OUT,
      R_VESSEL_IN,
      VESSEL_H,
      0,
      360,
      64,
    );
    const innerBotCut = createThickEllipsoidalHeadArcGeo(
      R_VESSEL_OUT,
      R_VESSEL_IN,
      HEAD_DEPTH_V_OUT,
      HEAD_DEPTH_IN,
      false,
      INNER_CUT_START_DEG,
      INNER_CUT_END_DEG,
      18,
      56,
    );
    const innerBotFull = createThickEllipsoidalHeadArcGeo(
      R_VESSEL_OUT,
      R_VESSEL_IN,
      HEAD_DEPTH_V_OUT,
      HEAD_DEPTH_IN,
      false,
      0,
      360,
      18,
      56,
    );
    const topHeadFull = createThickEllipsoidalHeadArcGeo(
      R_VESSEL_OUT,
      R_VESSEL_IN,
      HEAD_DEPTH_V_OUT,
      HEAD_DEPTH_IN,
      true,
      0,
      360,
      18,
      56,
    );
    const topHeadGlass = createThickEllipsoidalHeadArcGeo(
      R_VESSEL_OUT,
      R_VESSEL_IN + 0.002,
      HEAD_DEPTH_V_OUT,
      HEAD_DEPTH_IN,
      true,
      0,
      360,
      16,
      44,
    );

    const jacketCylCut = createSmoothVerticalThickArcGeo(
      R_JACKET_OUT,
      R_JACKET_IN,
      JACKET_H,
      OUTER_CUT_START_DEG,
      OUTER_CUT_END_DEG,
      64,
    );
    const jacketCylFull = createSmoothVerticalThickArcGeo(
      R_JACKET_OUT,
      R_JACKET_IN,
      JACKET_H,
      0,
      360,
      64,
    );
    const jacketBotCut = createThickEllipsoidalHeadArcGeo(
      R_JACKET_OUT,
      R_JACKET_IN,
      HEAD_DEPTH_J_OUT,
      HEAD_DEPTH_J_IN,
      false,
      OUTER_CUT_START_DEG,
      OUTER_CUT_END_DEG,
      18,
      56,
    );
    const jacketBotFull = createThickEllipsoidalHeadArcGeo(
      R_JACKET_OUT,
      R_JACKET_IN,
      HEAD_DEPTH_J_OUT,
      HEAD_DEPTH_J_IN,
      false,
      0,
      360,
      18,
      56,
    );
    const jacketTopClosureCut = createSmoothVerticalThickArcGeo(
      R_JACKET_OUT,
      R_VESSEL_OUT,
      0.032,
      OUTER_CUT_START_DEG,
      OUTER_CUT_END_DEG,
      56,
    );
    const jacketTopClosureFull = createSmoothVerticalThickArcGeo(
      R_JACKET_OUT,
      R_VESSEL_OUT,
      0.032,
      0,
      360,
      56,
    );

    const spiralBaffleCut = createSpiralRibbonGeo(
      R_VESSEL_OUT + 0.004,
      R_JACKET_IN - 0.002,
      Y_BOT_TAN + 0.04,
      Y_JACKET_TOP - 0.05,
      5.4,
      0.005,
      SPIRAL_CUT_START_DEG,
      SPIRAL_CUT_END_DEG,
    );
    const spiralBaffleFull = createSpiralRibbonGeo(
      R_VESSEL_OUT + 0.004,
      R_JACKET_IN - 0.002,
      Y_BOT_TAN + 0.04,
      Y_JACKET_TOP - 0.05,
      5.4,
      0.005,
    );

    const coolantFluidCut = createSpiralRibbonGeo(
      R_VESSEL_OUT + 0.012,
      R_JACKET_IN - 0.008,
      Y_BOT_TAN + 0.16,
      Y_JACKET_TOP - 0.14,
      5.1,
      0.092,
      SPIRAL_CUT_START_DEG,
      SPIRAL_CUT_END_DEG,
    );
    const coolantFluidFull = createSpiralRibbonGeo(
      R_VESSEL_OUT + 0.012,
      R_JACKET_IN - 0.008,
      Y_BOT_TAN + 0.16,
      Y_JACKET_TOP - 0.14,
      5.1,
      0.092,
    );

    const foulingCut = createSmoothVerticalThickArcGeo(
      R_VESSEL_OUT + 0.015,
      R_VESSEL_OUT + 0.001,
      JACKET_H - 0.04,
      SPIRAL_CUT_START_DEG,
      SPIRAL_CUT_END_DEG,
      56,
    );
    const foulingFull = createSmoothVerticalThickArcGeo(
      R_VESSEL_OUT + 0.015,
      R_VESSEL_OUT + 0.001,
      JACKET_H - 0.04,
      0,
      360,
      56,
    );

    const liquidH = Y_LIQUID - Y_BOT_TAN; // 1.391 m
    const liquidCylCut = createSmoothVerticalThickArcGeo(
      R_VESSEL_IN - 0.003,
      SHAFT_R + 0.008,
      liquidH,
      INNER_CUT_START_DEG,
      INNER_CUT_END_DEG,
      56,
      16,
      false,
    );
    const liquidCylFull = createSmoothVerticalThickArcGeo(
      R_VESSEL_IN - 0.003,
      SHAFT_R + 0.008,
      liquidH,
      0,
      360,
      56,
      1,
      false,
    );
    const liquidBotCut = createThickEllipsoidalHeadArcGeo(
      R_VESSEL_IN - 0.003,
      SHAFT_R + 0.008,
      HEAD_DEPTH_IN - 0.003,
      0.08,
      false,
      INNER_CUT_START_DEG,
      INNER_CUT_END_DEG,
      14,
      48,
    );
    const liquidBotFull = createThickEllipsoidalHeadArcGeo(
      R_VESSEL_IN - 0.003,
      SHAFT_R + 0.008,
      HEAD_DEPTH_IN - 0.003,
      0.08,
      false,
      0,
      360,
      14,
      48,
    );

    const vortexDiscCut = createPolarDiscArcGeo(
      SHAFT_R + 0.006,
      R_VESSEL_IN - 0.003,
      INNER_CUT_START_DEG,
      INNER_CUT_END_DEG,
      34,
      72,
    );
    const vortexDiscFull = createPolarDiscArcGeo(
      SHAFT_R + 0.006,
      R_VESSEL_IN - 0.003,
      0,
      360,
      34,
      84,
    );

    const mainFlangeGeo = createSmoothVerticalThickArcGeo(0.815, R_VESSEL_IN, 0.044, 0, 360, 56);
    const mainGasketGeo = createSmoothVerticalThickArcGeo(0.748, R_VESSEL_IN, 0.006, 0, 360, 48);
    const collarRingGeo = createSmoothVerticalThickArcGeo(0.785, R_VESSEL_OUT, 0.068, 0, 360, 48);
    const boltGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.13, 6);
    const psvSpringGeo = createCoilSpringGeo(0.032, 0.006, 0.16, 6);
    const plumeConeGeo = new THREE.CylinderGeometry(0.24, 0.048, 1.35, 20, 8, true);
    plumeConeGeo.translate(0, 0.675, 0);

    // Dual impellers merged geometries for single draw call per impeller
    const rushtonGeo = mergeStaticParts([
      { geometry: new THREE.CylinderGeometry(0.056, 0.056, 0.08, 16) },
      { geometry: new THREE.CylinderGeometry(0.18, 0.18, 0.010, 28) },
      ...Array.from({ length: 6 }, (_, i) => {
        const th = (i / 6) * Math.PI * 2;
        return {
          geometry: new THREE.BoxGeometry(0.12, 0.095, 0.008),
          position: [0.18 * Math.cos(th), 0, 0.18 * Math.sin(th)] as [number, number, number],
          rotation: [0, -th, 0] as [number, number, number],
        };
      }),
    ]);

    const pbtGeo = mergeStaticParts([
      { geometry: new THREE.CylinderGeometry(0.054, 0.054, 0.08, 16) },
      ...Array.from({ length: 4 }, (_, i) => {
        const th = (i / 4) * Math.PI * 2;
        return {
          geometry: new THREE.BoxGeometry(0.185, 0.008, 0.095),
          position: [0.145 * Math.cos(th), 0, 0.145 * Math.sin(th)] as [number, number, number],
          rotation: [Math.PI / 4, -th, 0] as [number, number, number],
        };
      }),
    ]);

    const couplingGeo = mergeStaticParts([
      { geometry: new THREE.CylinderGeometry(0.078, 0.078, 0.032, 16), position: [0, 0.02, 0] },
      { geometry: new THREE.CylinderGeometry(0.078, 0.078, 0.032, 16), position: [0, -0.02, 0] },
      ...Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2;
        return {
          geometry: new THREE.CylinderGeometry(0.008, 0.008, 0.085, 6),
          position: [0.058 * Math.cos(a), 0, 0.058 * Math.sin(a)] as [number, number, number],
        };
      }),
    ]);

    // Submerged dip-tube & thermowell swept profiles
    const dipTubeGeo = buildFilletedPipeGeo(
      [
        [-0.46, 3.30, 0.02],
        [-0.46, 1.38, 0.02],
        [-0.39, 1.31, 0.02],
      ],
      0.022,
      0.05,
      18,
    );

    const tracerGeo = new THREE.ConeGeometry(0.011, 0.095, 6);
    tracerGeo.rotateX(Math.PI / 2);
    const bubbleGeo = new THREE.SphereGeometry(0.012, 7, 6);
    const feedJetGeo = new THREE.CylinderGeometry(0.105, 0.015, 0.52, 16, 20, true);
    feedJetGeo.rotateZ(-Math.PI / 2);
    feedJetGeo.translate(0.26, 0, 0);
    const dartGeo = new THREE.ConeGeometry(0.022, 0.072, 7);
    dartGeo.rotateX(Math.PI / 2);
    const chevronGeo = new THREE.ConeGeometry(0.022, 0.078, 7);

    return {
      innerCylCut,
      innerCylFull,
      innerBotCut,
      innerBotFull,
      topHeadFull,
      topHeadGlass,
      jacketCylCut,
      jacketCylFull,
      jacketBotCut,
      jacketBotFull,
      jacketTopClosureCut,
      jacketTopClosureFull,
      spiralBaffleCut,
      spiralBaffleFull,
      coolantFluidCut,
      coolantFluidFull,
      foulingCut,
      foulingFull,
      liquidCylCut,
      liquidCylFull,
      liquidBotCut,
      liquidBotFull,
      vortexDiscCut,
      vortexDiscFull,
      mainFlangeGeo,
      mainGasketGeo,
      collarRingGeo,
      boltGeo,
      psvSpringGeo,
      plumeConeGeo,
      rushtonGeo,
      pbtGeo,
      couplingGeo,
      dipTubeGeo,
      tracerGeo,
      bubbleGeo,
      feedJetGeo,
      dartGeo,
      chevronGeo,
    };
  }, []);

  useSafeDispose(geos, (g) => {
    Object.values(g).forEach((item) => item.dispose());
  });

  // Helical spline for FLOW darts in spiral jacket
  const jacketSpline = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const rMid = (R_VESSEL_OUT + R_JACKET_IN) * 0.5;
    for (let i = 0; i <= 72; i++) {
      const f = i / 72;
      const th = f * 5.1 * Math.PI * 2;
      const y = Y_BOT_TAN + 0.16 + (Y_JACKET_TOP - 0.14 - (Y_BOT_TAN + 0.16)) * f;
      pts.push(new THREE.Vector3(rMid * Math.cos(th), y, rMid * Math.sin(th)));
    }
    return new THREE.CatmullRomCurve3(pts);
  }, []);

  // Refs for allocation-free 60 Hz animation
  const platformGroupRef = useRef<THREE.Group>(null);
  const feedSkidGroupRef = useRef<THREE.Group>(null);
  const coolantSkidGroupRef = useRef<THREE.Group>(null);
  const pumpSkidGroupRef = useRef<THREE.Group>(null);
  const mainBoltsRef = useRef<THREE.InstancedMesh>(null);
  const mainBoltsGroupRef = useRef<THREE.Group>(null);
  const topHeadGroupRef = useRef<THREE.Group>(null);
  const jacketGroupRef = useRef<THREE.Group>(null);
  const driveTrainGroupRef = useRef<THREE.Group>(null);
  const shaftSpinGroupRef = useRef<THREE.Group>(null);
  const couplingSpinGroupRef = useRef<THREE.Group>(null);
  const sealGroupRef = useRef<THREE.Group>(null);
  const spiralGroupRef = useRef<THREE.Group>(null);
  const dipTubeGroupRef = useRef<THREE.Group>(null);
  const thermowellGroupRef = useRef<THREE.Group>(null);
  const baffleGroupRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const vesselShakeGroupRef = useRef<THREE.Group>(null);

  const psvSpringRef = useRef<THREE.Mesh>(null);
  const psvLeverRef = useRef<THREE.Mesh>(null);
  const plumeMeshRef = useRef<THREE.Mesh>(null);
  const piNeedleRef = useRef<THREE.Mesh>(null);
  const lgLiquidRef = useRef<THREE.Mesh>(null);
  const foulingMeshRef = useRef<THREE.Mesh>(null);

  const tracerMeshRef = useRef<THREE.InstancedMesh>(null);
  const feedJetMeshRef = useRef<THREE.Mesh>(null);
  const boilBubbleMeshRef = useRef<THREE.InstancedMesh>(null);
  const jacketDartMeshRef = useRef<THREE.InstancedMesh>(null);
  const heatChevronMeshRef = useRef<THREE.InstancedMesh>(null);

  const smoothExplodeRef = useRef(overlays.explode);
  const shaftAngleRef = useRef(0);
  const phaseStateRef = useRef(cs);
  useEffect(() => {
    phaseStateRef.current = cs;
  }, [cs]);
  // What the scene shows: the solver state seen through hardware-like lags
  const liveStateRef = useRef<Cstr3dState>(cloneState(cs));
  // Integrated phases, so speed changes never make patterns jump
  const motionRef = useRef({
    swirl: 0,
    jacketFlow: 0,
    jet: 0,
    tracerLoop: 0,
    tracerSpin: 0,
    boil: 0,
    entrain: 0,
    entrainSpin: 0,
    darts: 0,
    chevrons: 0,
    poloidal: cs.bafflesInstalled ? 1 : 0.14,
  });

  // Pre-allocated scratch math objects (zero GC churn inside useFrame)
  const scratch = useMemo(
    () => ({
      mat4: new THREE.Matrix4(),
      pos: new THREE.Vector3(),
      pos2: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      scl: new THREE.Vector3(1, 1, 1),
      tangent: new THREE.Vector3(),
      zAxis: new THREE.Vector3(0, 0, 1),
      yAxis: new THREE.Vector3(0, 1, 0),
      col: new THREE.Color(),
      colHot: new THREE.Color('#f97316'),
      colCold: new THREE.Color('#38bdf8'),
      colMix: new THREE.Color(),
      coldJacket: new THREE.Color('#22a7e5'),
      warmJacket: new THREE.Color('#f59e0b'),
    }),
    [],
  );

  // Deterministic 50/50 dispersed tracer seed table (zero chain alignment)
  const tracerSeeds = useMemo(
    () =>
      Array.from({ length: TRACER_COUNT_HI }, (_, i) => {
        const h1 = ((i * 2654435761) >>> 0) / 4294967296;
        const h2 = (((i + 17) * 2246822519) >>> 0) / 4294967296;
        const h3 = (((i + 53) * 3266489917) >>> 0) / 4294967296;
        return {
          phase: h1,
          angle: h2 * Math.PI * 2,
          band: i % 2, // 0 = lower Rushton radial, 1 = upper 45° PBT axial
          radiusBias: 0.15 + h3 * 0.78,
          yJitter: (h1 - 0.5) * 0.14,
        };
      }),
    [],
  );

  // Initialize main flange 24 M24 stud instances
  useLayoutEffect(() => {
    const m = mainBoltsRef.current;
    if (!m) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < MAIN_BOLT_COUNT; i++) {
      const a = (i / MAIN_BOLT_COUNT) * Math.PI * 2;
      dummy.position.set(MAIN_BOLT_R * Math.cos(a), 0, MAIN_BOLT_R * Math.sin(a));
      dummy.rotation.set(0, a, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  }, []);

  // Interaction helpers (ghost/isolate/selection)
  const focus = useMemo(() => partFocus(highlightedPartId, selectedPartId, litPartIds), [highlightedPartId, litPartIds, selectedPartId]);
  const activeHighlight = focus.id;
  const useGhosting =
    !preview && Boolean((overlays.ghost || overlays.isolate) && activeHighlight);

  const isPartVisible = useCallback(
    (partId: string) => {
      if (!overlays.isolate || !focus.id || preview) return true;
      return focus.has(partId);
    },
    [overlays.isolate, focus, preview],
  );

  const pickMat = useCallback(
    <K extends keyof typeof mats>(partId: string, key: K): THREE.Material => {
      if (useGhosting && !focus.has(partId)) {
        return ghostMats[key] as unknown as THREE.Material;
      }
      const own = mats[key] as unknown as THREE.Material;
      return useGhosting && overlays.ghost ? lit.of(own) : own;
    },
    [useGhosting, focus, ghostMats, lit, mats, overlays.ghost],
  );

  const ghostFor = (partId: string): THREE.Material | undefined =>
    useGhosting && !focus.has(partId) ? ghostMats.ghostSteel : undefined;

  const cwSupplySpec = useMemo<PipeLineSpec>(
    () => ({ ...CW_SUPPLY_BASE, points: utilityRoutes.cwSupply, flangeStart: !utilityRoutes.headerTieIn }),
    [utilityRoutes.cwSupply, utilityRoutes.headerTieIn],
  );
  const cwReturnSpec = useMemo<PipeLineSpec>(
    () => ({ ...CW_RETURN_BASE, points: utilityRoutes.cwReturn, flangeEnd: !utilityRoutes.headerTieIn }),
    [utilityRoutes.cwReturn, utilityRoutes.headerTieIn],
  );
  const tvAt = useMemo(
    () => lineDistanceAt(cwSupplySpec.points, cwSupplySpec.radius, TV100_POS),
    [cwSupplySpec],
  );

  const pickCustomMat = useCallback(
    (partId: string, regular: THREE.Material): THREE.Material => {
      if (useGhosting && !focus.has(partId)) {
        return ghostMats.vesselCladding;
      }
      return useGhosting && overlays.ghost ? lit.of(regular) : regular;
    },
    [useGhosting, focus, ghostMats, lit, overlays.ghost],
  );

  const partBind = useCallback(
    (id: string, label: string) =>
      preview
        ? {}
        : {
            onClick: (e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation();
              onPartSelect?.(id, { partId: id, point: [e.point.x, e.point.y, e.point.z] });
            },
            onPointerOver: (e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              onPartHover?.({ id, label });
            },
            onPointerOut: (e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              onPartHover?.(null);
            },
          },
    [preview, onPartSelect, onPartHover],
  );

  // Sync shader uniforms & mechanical animations every frame (zero allocations, zero setState)
  useFrame((state, rawDelta) => {
    const dt = Math.min(0.05, rawDelta);
    const t = state.clock.getElapsedTime();
    const s = liveStateRef.current;
    easeState(s, phaseStateRef.current, CSTR_EASE, dt);
    const mo = motionRef.current;

    // Smooth teardown progression
    const targetExp = preview ? 0 : overlays.explode;
    smoothExplodeRef.current += (targetExp - smoothExplodeRef.current) * Math.min(1, dt * 10);
    const { u1, u2, u3 } = computeTeardownFactors(smoothExplodeRef.current);

    if (platformGroupRef.current) platformGroupRef.current.position.set(-0.95 * u1, 0, 0);
    if (feedSkidGroupRef.current) feedSkidGroupRef.current.position.set(-0.68 * u1, 0, 0);
    if (coolantSkidGroupRef.current) coolantSkidGroupRef.current.position.set(0.72 * u1, 0, 0);
    if (pumpSkidGroupRef.current) pumpSkidGroupRef.current.position.set(0.55 * u1, 0, 0.35 * u1);
    if (mainBoltsGroupRef.current) mainBoltsGroupRef.current.position.set(0, Y_TOP_TAN + 0.22 * u1, 0);
    if (topHeadGroupRef.current) topHeadGroupRef.current.position.set(0, 0.82 * u2, 0);
    if (jacketGroupRef.current) jacketGroupRef.current.position.set(0, -0.58 * u2, 0);
    if (driveTrainGroupRef.current) driveTrainGroupRef.current.position.set(0, 0.82 * u2 + 0.58 * u3, 0);
    if (sealGroupRef.current) sealGroupRef.current.position.set(0, 0.82 * u2 + 0.25 * u3, 0);
    if (spiralGroupRef.current) spiralGroupRef.current.position.set(0.22 * u3, 0, 0);
    if (dipTubeGroupRef.current) dipTubeGroupRef.current.position.set(-0.26 * u3, 0.82 * u2, 0);
    if (thermowellGroupRef.current) thermowellGroupRef.current.position.set(0, 0.82 * u2, -0.26 * u3);

    LEG_ANGLES_DEG.forEach((deg, idx) => {
      const grp = baffleGroupRefs.current[idx];
      if (!grp) return;
      const rad = THREE.MathUtils.degToRad(deg);
      grp.position.set(0.24 * u3 * Math.cos(rad), 0, 0.24 * u3 * Math.sin(rad));
    });

    // Subtle mechanical runaway tremor when boiling/venting
    if (vesselShakeGroupRef.current) {
      const tremor =
        s.boilIntensity > 0.08 && !lowPower && !preview
          ? (0.0022 * s.boilIntensity) * Math.sin(t * 42.0)
          : 0;
      vesselShakeGroupRef.current.position.set(tremor, 0, -tremor * 0.7);
    }

    // 1. Rotating shaft, coupling & dual impellers
    const omega = (s.actualRpm / 60) * Math.PI * 2;
    shaftAngleRef.current = (shaftAngleRef.current + omega * dt) % (Math.PI * 2);
    mo.swirl = advanceShaderPhase(mo.swirl, 1 + 1.2 * Math.abs(omega), dt);
    mo.jacketFlow = advanceShaderPhase(
      mo.jacketFlow,
      1.8 + clamp01(s.jacketVelocityMs / 0.8) * 5.5,
      dt,
    );
    mo.jet = advanceShaderPhase(mo.jet, 1 + 1.55 * clamp01(s.fv100OpeningPct / 100), dt);
    if (shaftSpinGroupRef.current) shaftSpinGroupRef.current.rotation.y = shaftAngleRef.current;
    if (couplingSpinGroupRef.current) couplingSpinGroupRef.current.rotation.y = shaftAngleRef.current;

    // 2. Update GLSL vortex, bulk liquid & spiral coolant shaders
    const cmVal =
      colorMode === 'temperature' ? 1 : colorMode === 'conversion' ? 2 : colorMode === 'fouling' ? 3 : 0;
    const tempNorm = clamp01((s.tempC - 16) / 110);
    const hotspotNorm = clamp01(s.hotspotDeltaC / 14);
    const isGlassFrame = mode === 'glass' ? 1 : 0;

    vortexMat.uniforms.uTime.value = t;
    vortexMat.uniforms.uOmega.value = omega;
    vortexMat.uniforms.uSwirlPhase.value = mo.swirl;
    vortexMat.uniforms.uVortexDepth.value = s.vortexDepthNorm;
    vortexMat.uniforms.uBoilIntensity.value = s.boilIntensity;
    vortexMat.uniforms.uTempNorm.value = tempNorm;
    vortexMat.uniforms.uConv.value = s.conversion;
    vortexMat.uniforms.uHotspot.value = hotspotNorm;
    vortexMat.uniforms.uColorMode.value = cmVal;
    vortexMat.uniforms.uGlassMode.value = isGlassFrame;
    vortexMat.uniforms.uLowPower.value = lowPower ? 1 : 0;

    liquidBodyMat.uniforms.uTime.value = t;
    liquidBodyMat.uniforms.uOmega.value = omega;
    liquidBodyMat.uniforms.uSwirlPhase.value = mo.swirl;
    liquidBodyMat.uniforms.uVortexDepth.value = s.vortexDepthNorm;
    liquidBodyMat.uniforms.uTempNorm.value = tempNorm;
    liquidBodyMat.uniforms.uConv.value = s.conversion;
    liquidBodyMat.uniforms.uHotspot.value = hotspotNorm;
    liquidBodyMat.uniforms.uBoilIntensity.value = s.boilIntensity;
    liquidBodyMat.uniforms.uColorMode.value = cmVal;
    liquidBodyMat.uniforms.uGlassMode.value = isGlassFrame;
    liquidBodyMat.uniforms.uLowPower.value = lowPower ? 1 : 0;

    jacketCoolantMat.uniforms.uTime.value = t;
    jacketCoolantMat.uniforms.uSpeed.value = clamp01(s.jacketVelocityMs / 0.8);
    jacketCoolantMat.uniforms.uFlowPhase.value = mo.jacketFlow;
    sampleTempColor(s.jacketInletTempC, scratch.coldJacket);
    sampleTempColor(s.jacketOutletTempC, scratch.warmJacket);
    jacketCoolantMat.uniforms.uColdColor.value.copy(scratch.coldJacket);
    jacketCoolantMat.uniforms.uWarmColor.value.copy(scratch.warmJacket);
    // In glass view the channel is only a hint, so the impellers show through it.
    jacketCoolantMat.uniforms.uOpacity.value =
      mode === 'assembled'
        ? 0
        : mode === 'glass'
          ? overlays.flowPath
            ? 0.12
            : 0.05
          : overlays.flowPath
            ? 0.84
            : 0.56;

    // 3. Mineral fouling sleeve visibility & radial scale
    if (foulingMeshRef.current) {
      const foulFrac = clamp01(s.jacketFouling / 0.002);
      foulingMeshRef.current.visible =
        (foulFrac > 0.08 || colorMode === 'fouling') && isPartVisible('spiral_baffle');
      const rScale = 1 + foulFrac * 0.024;
      foulingMeshRef.current.position.set(0.22 * u3, Y_BOT_TAN + 0.02, 0);
      foulingMeshRef.current.scale.set(rScale, 1, rScale);
      foulingCrustMat.opacity = colorMode === 'fouling' ? 0.25 + foulFrac * 0.68 : foulFrac * 0.72;
    }

    // 4. PSV-100 spring compression, lifting lever & volumetric GLSL relief plume
    if (psvSpringRef.current) {
      psvSpringRef.current.scale.set(1, Math.max(0.55, 1 - 0.42 * s.psvLiftFrac), 1);
    }
    if (psvLeverRef.current) {
      psvLeverRef.current.rotation.z = s.psvLiftFrac * 0.42;
    }
    if (plumeMeshRef.current) {
      plumeMeshRef.current.visible = s.psvLiftFrac > 0.015;
      reliefPlumeMat.uniforms.uTime.value = t;
      reliefPlumeMat.uniforms.uIntensity.value = s.psvLiftFrac;
    }

    // 5. PI-100 needle & LG-100 level swell (TV-100 / FV-100 stroke inside ControlValve)
    if (piNeedleRef.current) {
      const pFrac = clamp01((s.vesselPressureBar - 1.5) / 3.5);
      // Sweep from +120° down to -120°
      piNeedleRef.current.rotation.z = 2.09 - pFrac * 4.18;
    }
    if (lgLiquidRef.current) {
      const lvl = 0.64 + s.boilIntensity * 0.18;
      lgLiquidRef.current.scale.set(1, lvl, 1);
      lgLiquidRef.current.position.y = -0.52 + 0.52 * lvl;
      sampleTempColor(s.tempC, scratch.col);
      lgLiquidMat.color.copy(scratch.col);
    }

    // 6. Dual-impeller 3D recirculation ribbons (ONLY in FLOW mode; 50/50 Rushton radial + PBT axial)
    mo.poloidal = approach(mo.poloidal, s.bafflesInstalled ? 1 : 0.14, 0.6, dt);
    const rpmScale = Math.max(0.08, s.actualRpm / 120);
    const loopRate = 0.36 * rpmScale * (0.4 + 0.6 * mo.poloidal);
    const spinRate = omega * 0.65;
    mo.tracerLoop = (mo.tracerLoop + loopRate * dt) % 1;
    mo.tracerSpin = (mo.tracerSpin + spinRate * dt) % (Math.PI * 2);
    const tracers = tracerMeshRef.current;
    if (tracers) {
      const showTracers =
        mode !== 'assembled' &&
        overlays.flowPath &&
        overlays.reactorTracers !== false &&
        s.actualRpm >= 1 &&
        u2 < 0.15;
      tracers.visible = showTracers;
      if (showTracers) {
        const count = lowPower ? TRACER_COUNT_LO : TRACER_COUNT_HI;
        const poloidalGain = mo.poloidal;
        // In the cutaway the wall and the liquid are both open between the inner cut faces, so a
        // tracer there would float in mid-air: those are skipped, not drawn.
        const cutCheck = mode === 'cutaway';
        const dtLook = 0.025;

        const evalTracerPos = (
          seed: (typeof tracerSeeds)[number],
          loop: number,
          spin: number,
          out: THREE.Vector3,
        ) => {
          const ph = (seed.phase + loop) % 1;
          const th = seed.angle + spin;
          const loopAngle = ph * Math.PI * 2;
          let r: number;
          let y: number;
          if (seed.band === 0) {
            const rCen = 0.41;
            const rAmp = 0.22 * poloidalGain + 0.05;
            r = rCen + rAmp * Math.cos(loopAngle);
            y = Y_RUSHTON + 0.18 * poloidalGain * Math.sin(loopAngle) + seed.yJitter;
          } else {
            const rCen = 0.35;
            r = rCen - (0.20 * poloidalGain + 0.04) * Math.sin(loopAngle);
            y =
              Y_PBT -
              0.05 +
              (0.34 * poloidalGain + 0.05) * Math.cos(loopAngle) +
              seed.yJitter * 0.5;
          }
          y = Math.max(Y_BOT_TAN - 0.18, Math.min(Y_LIQUID - 0.08, y));
          // Below the bottom tangent line the dished head narrows the vessel.
          const below = Y_BOT_TAN - y;
          const rWall =
            below > 0
              ? R_VESSEL_IN * Math.sqrt(Math.max(0, 1 - (below / HEAD_DEPTH_IN) ** 2))
              : R_VESSEL_IN;
          r = Math.max(0.11, Math.min(rWall - TRACER_CLEARANCE, r));
          out.set(r * Math.cos(th), y, r * Math.sin(th));
        };

        let drawn = 0;
        for (let i = 0; i < count; i++) {
          const seed = tracerSeeds[i];
          evalTracerPos(seed, mo.tracerLoop, mo.tracerSpin, scratch.pos);
          if (
            cutCheck &&
            inOpenCut(scratch.pos.x, scratch.pos.z, TRACER_CLEARANCE, INNER_CUT_START_DEG, INNER_CUT_END_DEG)
          ) {
            continue;
          }
          evalTracerPos(
            seed,
            mo.tracerLoop + loopRate * dtLook,
            mo.tracerSpin + spinRate * dtLook,
            scratch.pos2,
          );
          scratch.tangent.subVectors(scratch.pos2, scratch.pos);
          if (scratch.tangent.lengthSq() > 1e-8) {
            scratch.tangent.normalize();
            scratch.quat.setFromUnitVectors(scratch.zAxis, scratch.tangent);
          } else {
            scratch.quat.identity();
          }

          scratch.scl.setScalar(TRACER_SCALE);
          scratch.mat4.compose(scratch.pos, scratch.quat, scratch.scl);
          tracers.setMatrixAt(drawn, scratch.mat4);

          scratch.col.set(seed.band === 0 ? '#f59e0b' : '#38bdf8');
          tracers.setColorAt(drawn, scratch.col);
          drawn += 1;
        }
        tracers.count = drawn;
        tracers.instanceMatrix.needsUpdate = true;
        if (tracers.instanceColor) tracers.instanceColor.needsUpdate = true;
      }
    }

    // 7. Coherent submerged N-1 feed mixing jet (curves into impeller wake, pools on trip)
    const feedJet = feedJetMeshRef.current;
    if (feedJet) {
      const showFeed = mode !== 'assembled' && u2 < 0.15 && isPartVisible('feed_diptube');
      feedJet.visible = showFeed;
      if (showFeed) {
        feedJet.position.set(-0.38 - 0.26 * u3, 1.305 + 0.82 * u2, 0.02);
        feedJetMat.uniforms.uTime.value = t;
        feedJetMat.uniforms.uFlowNorm.value = clamp01(s.fv100OpeningPct / 100);
        feedJetMat.uniforms.uJetPhase.value = mo.jet;
        feedJetMat.uniforms.uMixDisperse.value = clamp01(s.actualRpm / 110);
        feedJetMat.uniforms.uOmega.value = omega;
        feedJetMat.uniforms.uTempNorm.value = tempNorm;
        feedJetMat.uniforms.uConv.value = s.conversion;
        feedJetMat.uniforms.uColorMode.value = cmVal;
        feedJetMat.uniforms.uLowPower.value = lowPower ? 1 : 0;
      }
    }

    // 8. Real physical gas/vapor bubbles ONLY (nucleate boiling OR unbaffled vortex gas drawdown)
    mo.boil = (mo.boil + (0.45 + s.boilIntensity * 0.65) * dt) % 1;
    mo.entrain = (mo.entrain + (0.42 + s.vortexDepthNorm * 0.45) * dt) % 1;
    mo.entrainSpin = (mo.entrainSpin + omega * 1.1 * dt) % (Math.PI * 2);
    const bubbles = boilBubbleMeshRef.current;
    if (bubbles) {
      const isBoiling = s.boilIntensity > 0.03;
      const isVortexEntrain =
        !s.bafflesInstalled && s.vortexDepthNorm > 0.35 && s.actualRpm >= 30;
      const showBoil = mode !== 'assembled' && (isBoiling || isVortexEntrain) && u2 < 0.15;
      bubbles.visible = showBoil;
      if (showBoil) {
        const count = lowPower ? BOIL_BUBBLE_COUNT_LO : BOIL_BUBBLE_COUNT_HI;
        let drawn = 0;
        for (let i = 0; i < count; i++) {
          if (isBoiling) {
            const p = (i * 0.173 + mo.boil) % 1;
            const ang = (i * 2.13) % (Math.PI * 2);
            const rad = 0.12 + ((i * 0.29) % 0.52);
            const py = Y_BOT_TAN - 0.1 + p * (Y_LIQUID - Y_BOT_TAN + 0.14);
            const sc = (0.65 + 0.85 * p) * Math.min(1.5, 0.5 + s.boilIntensity);
            scratch.pos.set(rad * Math.cos(ang), py, rad * Math.sin(ang));
            scratch.scl.set(sc, sc, sc);
          } else {
            // Unbaffled Rankine vortex draws fine headspace gas down the central funnel
            const p = (i * 0.197 + mo.entrain) % 1;
            const ang = i * 2.13 + mo.entrainSpin + p * 4.5;
            const rad = 0.06 + ((i * 0.13) % 0.11) + p * 0.12;
            const py = Y_LIQUID - 0.06 - p * (Y_LIQUID - Y_PBT + 0.14);
            const sc = (0.55 + 0.3 * (1 - p)) * Math.min(1.1, 0.6 + s.vortexDepthNorm * 0.5);
            scratch.pos.set(rad * Math.cos(ang), py, rad * Math.sin(ang));
            scratch.scl.set(sc, sc, sc);
          }
          // No bubbles in mid-air where the cutaway has opened the liquid.
          if (
            mode === 'cutaway' &&
            inOpenCut(scratch.pos.x, scratch.pos.z, 0.03, INNER_CUT_START_DEG, INNER_CUT_END_DEG)
          ) {
            continue;
          }
          scratch.quat.identity();
          scratch.mat4.compose(scratch.pos, scratch.quat, scratch.scl);
          bubbles.setMatrixAt(drawn, scratch.mat4);
          drawn += 1;
        }
        bubbles.count = drawn;
        bubbles.instanceMatrix.needsUpdate = true;
      }
    }

    // 9. Helical jacket FLOW darts (when overlays.flowPath is ON)
    const jDarts = jacketDartMeshRef.current;
    if (jDarts) {
      // Part of the same particle layer as the tracers, so the home page hides them too.
      const showDarts = overlays.flowPath && overlays.reactorTracers !== false;
      jDarts.visible = showDarts;
      if (showDarts) {
        mo.darts = (mo.darts + (0.08 + clamp01(s.jacketVelocityMs / 0.8) * 0.18) * dt) % 1;
        // The jacket channel is open across the spiral cut; darts there would fly in mid-air.
        const dartCut = mode === 'cutaway' && u3 < 0.02;
        let drawn = 0;
        for (let i = 0; i < JACKET_DART_COUNT; i++) {
          const u = (i / JACKET_DART_COUNT + mo.darts) % 1;
          jacketSpline.getPointAt(u, scratch.pos);
          if (
            dartCut &&
            inOpenCut(scratch.pos.x, scratch.pos.z, 0.05, SPIRAL_CUT_START_DEG, SPIRAL_CUT_END_DEG)
          ) {
            continue;
          }
          jacketSpline.getTangentAt(u, scratch.tangent);
          scratch.pos.x += 0.22 * u3;
          scratch.quat.setFromUnitVectors(scratch.zAxis, scratch.tangent);
          scratch.scl.set(1, 1, 1);
          scratch.mat4.compose(scratch.pos, scratch.quat, scratch.scl);
          jDarts.setMatrixAt(drawn, scratch.mat4);
          sampleTempColor(
            s.jacketInletTempC + u * (s.jacketOutletTempC - s.jacketInletTempC),
            scratch.col,
          );
          jDarts.setColorAt(drawn, scratch.col);
          drawn += 1;
        }
        jDarts.count = drawn;
        jDarts.instanceMatrix.needsUpdate = true;
        if (jDarts.instanceColor) jDarts.instanceColor.needsUpdate = true;
      }
    }

    // 10. Radial HEAT transfer chevrons across 316L wall into jacket
    const hChev = heatChevronMeshRef.current;
    if (hChev) {
      hChev.visible = overlays.heatPath;
      if (overlays.heatPath) {
        const dutyNorm = clamp01(s.qJacketKW / 550);
        mo.chevrons = (mo.chevrons + (0.65 + dutyNorm * 0.9) * dt) % 1;
        const pulse = mo.chevrons;
        for (let i = 0; i < HEAT_CHEVRON_COUNT; i++) {
          const ring = Math.floor(i / 4);
          const colIdx = i % 4;
          const th = THREE.MathUtils.degToRad(130 + colIdx * 62);
          const y = Y_BOT_TAN + 0.18 + ring * 0.30;
          const r = R_VESSEL_IN - 0.04 + ((pulse + i * 0.25) % 1) * 0.16;
          scratch.pos.set(r * Math.cos(th), y, r * Math.sin(th));
          scratch.tangent.set(Math.cos(th), 0, Math.sin(th)).normalize();
          scratch.quat.setFromUnitVectors(scratch.yAxis, scratch.tangent);
          const sc = 0.7 + 0.5 * dutyNorm;
          scratch.scl.set(sc, sc, sc);
          scratch.mat4.compose(scratch.pos, scratch.quat, scratch.scl);
          hChev.setMatrixAt(i, scratch.mat4);
        }
        hChev.instanceMatrix.needsUpdate = true;
      }
    }
  });

  const isCutaway = mode === 'cutaway';
  const isGlass = mode === 'glass';
  // The Flow arrows ride round the outside of every line, so the steel stays steel.
  const flowLines = useMemo(
    () => [
      flowLine('feed', FEED_LINE_SPEC.points, FEED_LINE_SPEC.radius),
      flowLine('out', PRODUCT_SUCTION_SPEC.points, PRODUCT_SUCTION_SPEC.radius),
      flowLine('pumped', PRODUCT_DISCHARGE_SPEC.points, PRODUCT_DISCHARGE_SPEC.radius, PRODUCT_DISCHARGE_SPEC.insulation),
      flowLine('water_in', utilityRoutes.cwSupply, CW_SUPPLY_BASE.radius),
      flowLine('water_out', utilityRoutes.cwReturn, CW_RETURN_BASE.radius),
    ],
    [utilityRoutes],
  );
  const seeThroughPipes = overlays.flowPath && preview;
  const showAllBaffles = !isCutaway || overlays.explode > 0.35;
  // Cutaway stays cut while it comes apart; closing the rings again would hide the inside.
  const showFullSpiral = !isCutaway;
  // You drain a reactor before you open it: no water hangs where the jacket and vessel were.
  const drained = !preview && overlays.explode > 0.04;

  return (
    <group name="r100_cstr_root">
      <group ref={vesselShakeGroupRef}>
        {/* 1. R-100 Inner 316L Vessel Shell, Bottom Head & 4 Lug-Mounted Support Columns */}
        <group
          name="vessel_shell"
          visible={isPartVisible('vessel_shell')}
          {...partBind('vessel_shell', 'R-100 · 316L ASME VIII Vessel')}
        >
          {isGlass ? (
            <>
              <mesh
                geometry={geos.innerCylFull}
                material={glassShellMat}
                position={[0, Y_BOT_TAN, 0]}
                renderOrder={5}
              />
              <mesh
                geometry={geos.innerBotFull}
                material={glassShellMat}
                position={[0, Y_BOT_TAN, 0]}
                renderOrder={5}
              />
            </>
          ) : (
            <>
              <mesh
                geometry={isCutaway ? geos.innerCylCut : geos.innerCylFull}
                material={pickMat('vessel_shell', isCutaway ? 'stainlessCutInner' : 'stainlessShell')}
                position={[0, Y_BOT_TAN, 0]}
                castShadow
                receiveShadow
              />
              <mesh
                geometry={isCutaway ? geos.innerBotCut : geos.innerBotFull}
                material={pickMat('vessel_shell', isCutaway ? 'stainlessCutInner' : 'stainlessShell')}
                position={[0, Y_BOT_TAN, 0]}
                castShadow
                receiveShadow
              />
            </>
          )}

          {/* Upper forged support collar & lower main body flange */}
          <mesh
            geometry={geos.collarRingGeo}
            material={pickMat('vessel_shell', 'flangeSteel')}
            position={[0, 2.71, 0]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={geos.mainFlangeGeo}
            material={pickMat('vessel_shell', 'flangeSteel')}
            position={[0, Y_TOP_TAN - 0.044, 0]}
            castShadow
            receiveShadow
          />

          {/* 4 Gusseted Tubular Support Legs grounded flush on y = 0.000 */}
          {LEG_ANGLES_DEG.map((deg, idx) => {
            if (isCutaway && deg === 45) return null;
            const rad = THREE.MathUtils.degToRad(deg);
            const lx = LEG_R * Math.cos(rad);
            const lz = LEG_R * Math.sin(rad);
            return (
              <group key={idx} position={[lx, 0, lz]} rotation={[0, -rad, 0]}>
                <mesh
                  position={[0, 1.37, 0]}
                  material={pickMat('vessel_shell', 'carbonSteelDark')}
                  castShadow
                  receiveShadow
                >
                  <cylinderGeometry args={[0.052, 0.056, 2.74, 14]} />
                </mesh>
                {/* Grounded anchor baseplate at y = 0 */}
                <mesh
                  position={[0, 0.016, 0]}
                  material={pickMat('vessel_shell', 'flangeSteel')}
                  receiveShadow
                >
                  <boxGeometry args={[0.24, 0.032, 0.24]} />
                </mesh>
                {/* Welded upper support lug bracket connecting column to vessel collar */}
                <mesh
                  position={[-0.08, 2.71, 0]}
                  material={pickMat('vessel_shell', 'flangeSteel')}
                  castShadow
                >
                  <boxGeometry args={[0.20, 0.095, 0.12]} />
                </mesh>
              </group>
            );
          })}
        </group>

        {/* 2. LG-100 Armored Level Sight Glass on intact -X/+Z flank */}
        <group
          name="level_glass"
          position={[-0.78, 1.92, 0.36]}
          rotation={[0, -0.45, 0]}
          visible={isPartVisible('level_glass')}
          {...partBind('level_glass', 'LG-100 · Armored Level Gauge')}
        >
          <mesh
            position={[0.06, 0.56, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={pickMat('level_glass', 'flangeSteel')}
          >
            <cylinderGeometry args={[0.018, 0.018, 0.16, 10]} />
          </mesh>
          <mesh
            position={[0.06, -0.56, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={pickMat('level_glass', 'flangeSteel')}
          >
            <cylinderGeometry args={[0.018, 0.018, 0.16, 10]} />
          </mesh>
          <mesh position={[0, 0, 0]} material={pickMat('level_glass', 'castIron')} castShadow>
            <boxGeometry args={[0.048, 1.18, 0.054]} />
          </mesh>
          <mesh ref={lgLiquidRef} position={[0, -0.18, 0.012]} material={lgLiquidMat} raycast={NO_RAYCAST}>
            <cylinderGeometry args={[0.011, 0.011, 1.04, 10]} />
          </mesh>
          <mesh position={[0, 0, 0.012]} material={mats.sightGlass} raycast={NO_RAYCAST}>
            <cylinderGeometry args={[0.017, 0.017, 1.06, 12]} />
          </mesh>
        </group>

        {/* 3. 4× Removable Wall Baffles BF-100 (fan radially on Teardown Stage 3) */}
        {cs.bafflesInstalled && (
          <group
            name="wall_baffles"
            visible={isPartVisible('wall_baffles')}
            {...partBind('wall_baffles', 'BF-100 · 4× Offset Wall Baffles')}
          >
            {LEG_ANGLES_DEG.map((deg, idx) => {
              if (!showAllBaffles && deg === 45) return null;
              const rad = THREE.MathUtils.degToRad(deg);
              const rMid = R_VESSEL_IN - 0.08;
              return (
                <group
                  key={idx}
                  ref={(el) => {
                    baffleGroupRefs.current[idx] = el;
                  }}
                >
                  <group
                    position={[rMid * Math.cos(rad), 1.85, rMid * Math.sin(rad)]}
                    rotation={[0, -rad, 0]}
                  >
                    <mesh material={pickMat('wall_baffles', 'stainlessMachinedRim')} castShadow>
                      <boxGeometry args={[0.12, 1.48, 0.016]} />
                    </mesh>
                    {/* Wall mounting brackets (20 mm standoff clearance) */}
                    <mesh position={[0.075, 0.55, 0]} material={pickMat('wall_baffles', 'flangeSteel')}>
                      <boxGeometry args={[0.05, 0.04, 0.036]} />
                    </mesh>
                    <mesh position={[0.075, -0.55, 0]} material={pickMat('wall_baffles', 'flangeSteel')}>
                      <boxGeometry args={[0.05, 0.04, 0.036]} />
                    </mesh>
                  </group>
                </group>
              );
            })}
          </group>
        )}

        {/* 4. Bulk Liquid Body + Rankine Free-Surface Vortex Shader */}
        <group visible={mode !== 'assembled' && !drained}>
          <mesh
            geometry={isCutaway ? geos.liquidCylCut : geos.liquidCylFull}
            material={liquidBodyMat}
            position={[0, Y_BOT_TAN, 0]}
            renderOrder={2}
            raycast={NO_RAYCAST}
          />
          <mesh
            geometry={isCutaway ? geos.liquidBotCut : geos.liquidBotFull}
            material={liquidBodyMat}
            position={[0, Y_BOT_TAN, 0]}
            renderOrder={2}
            raycast={NO_RAYCAST}
          />
          <mesh
            geometry={isCutaway ? geos.vortexDiscCut : geos.vortexDiscFull}
            material={vortexMat}
            position={[0, Y_LIQUID, 0]}
            renderOrder={3}
            raycast={NO_RAYCAST}
          />
        </group>

        {/* 5. SB-100 Spiral Baffle, Helical Coolant Stream & Mineral Fouling Crust */}
        <group
          ref={spiralGroupRef}
          name="spiral_baffle"
          visible={isPartVisible('spiral_baffle')}
          {...partBind('spiral_baffle', 'SB-100 · Helical Spiral Baffle')}
        >
          <mesh
            geometry={showFullSpiral ? geos.spiralBaffleFull : geos.spiralBaffleCut}
            material={
              isGlass
                ? ghostMats.stainlessMachinedRim
                : pickMat('spiral_baffle', 'stainlessMachinedRim')
            }
            castShadow={!isGlass}
            receiveShadow={!isGlass}
          />
          <mesh
            geometry={showFullSpiral ? geos.coolantFluidFull : geos.coolantFluidCut}
            material={jacketCoolantMat}
            visible={!drained}
            renderOrder={4}
            raycast={NO_RAYCAST}
          />
        </group>

        {/* Mineral Fouling Scale Crust Sleeve */}
        <mesh
          ref={foulingMeshRef}
          geometry={showFullSpiral ? geos.foulingFull : geos.foulingCut}
          material={foulingCrustMat}
          position={[0, Y_BOT_TAN + 0.02, 0]}
          visible={false}
          raycast={NO_RAYCAST}
        />

        {/* 6. J-100 Outer SA-516-70 Cooling Jacket (lowers -0.58 * u2 on Stage 2) */}
        <group
          ref={jacketGroupRef}
          name="cooling_jacket"
          visible={isPartVisible('cooling_jacket')}
          {...partBind('cooling_jacket', 'J-100 · Annular Cooling Jacket')}
        >
          {isGlass ? (
            <>
              <mesh
                geometry={geos.jacketCylFull}
                material={glassShellMat}
                position={[0, Y_BOT_TAN, 0]}
                renderOrder={6}
              />
              <mesh
                geometry={geos.jacketBotFull}
                material={glassShellMat}
                position={[0, Y_BOT_TAN, 0]}
                renderOrder={6}
              />
            </>
          ) : (
            <>
              <mesh
                geometry={isCutaway ? geos.jacketCylCut : geos.jacketCylFull}
                material={pickCustomMat('cooling_jacket', isCutaway ? jacketCutMat : jacketShellMat)}
                position={[0, Y_BOT_TAN, 0]}
                castShadow
                receiveShadow
              />
              <mesh
                geometry={isCutaway ? geos.jacketBotCut : geos.jacketBotFull}
                material={pickCustomMat('cooling_jacket', isCutaway ? jacketCutMat : jacketShellMat)}
                position={[0, Y_BOT_TAN, 0]}
                castShadow
                receiveShadow
              />
              <mesh
                geometry={isCutaway ? geos.jacketTopClosureCut : geos.jacketTopClosureFull}
                material={pickMat('cooling_jacket', 'flangeSteel')}
                position={[0, Y_JACKET_TOP - 0.032, 0]}
              />
            </>
          )}

          {/* J-1 Bottom Jacket Inlet & J-2 Top Jacket Outlet Nozzles (right-rear coolant side) */}
          <FlangedPipe
            points={[
              [0.68, 1.14, -0.34],
              [0.98, 1.14, -0.38],
            ]}
            radius={0.038}
            material={pickMat('cooling_jacket', 'flangeSteel')}
            mats={mats}
          />
          <FlangedPipe
            points={[
              [0.68, 2.52, -0.34],
              [0.98, 2.52, -0.38],
            ]}
            radius={0.038}
            material={pickMat('cooling_jacket', 'flangeSteel')}
            mats={mats}
          />
        </group>

        {/* 7. 24× M24 Main Body Flange Bolts (lift on Stage 1) */}
        <group
          ref={mainBoltsGroupRef}
          position={[0, Y_TOP_TAN, 0]}
          visible={isPartVisible('vessel_shell')}
        >
          <instancedMesh
            ref={mainBoltsRef}
            args={[geos.boltGeo, undefined, MAIN_BOLT_COUNT]} material={pickMat('vessel_shell', 'boltSteel')}
            frustumCulled={false}
            raycast={NO_RAYCAST}
          />
        </group>

        {/* 8. Stage 2 Lifting Top 2:1 Ellipsoidal Dome + Top-Head Nozzles */}
        <group ref={topHeadGroupRef} name="top_head_assembly">
          <group
            name="vessel_top_head"
            visible={isPartVisible('vessel_shell')}
            {...partBind('vessel_shell', 'R-100 · Top Ellipsoidal Head')}
          >
            <mesh
              geometry={geos.mainFlangeGeo}
              material={pickMat('vessel_shell', 'flangeSteel')}
              position={[0, Y_TOP_TAN, 0]}
              castShadow
              receiveShadow
            />
            <mesh
              geometry={geos.mainGasketGeo}
              material={pickMat('vessel_shell', 'gasketDark')}
              position={[0, Y_TOP_TAN - 0.003, 0]}
            />
            <mesh
              geometry={isGlass ? geos.topHeadGlass : geos.topHeadFull}
              material={isGlass ? glassShellMat : pickMat('vessel_shell', 'stainlessShell')}
              position={[0, Y_TOP_TAN + 0.044, 0]}
              castShadow={!isGlass}
              receiveShadow
              renderOrder={isGlass ? 6 : 0}
            />
          </group>

          {/* MW-100 18" Hinged Davit Manway */}
          <group
            name="manway"
            position={[0.38, 3.16, 0.28]}
            rotation={[0.26, 0.62, -0.2]}
            visible={isPartVisible('manway')}
            {...partBind('manway', 'MW-100 · 18" Hinged Davit Manway')}
          >
            <mesh material={pickMat('manway', 'stainlessShell')} castShadow>
              <cylinderGeometry args={[0.17, 0.17, 0.14, 24]} />
            </mesh>
            <mesh position={[0, 0.08, 0]} material={pickMat('manway', 'flangeSteel')} castShadow>
              <cylinderGeometry args={[0.22, 0.22, 0.036, 24]} />
            </mesh>
            <mesh position={[0, 0.11, 0]} material={pickMat('manway', 'stainlessMachinedRim')} castShadow>
              <cylinderGeometry args={[0.20, 0.20, 0.025, 24]} />
            </mesh>
            {/* Sight port & davit hinge */}
            <mesh position={[0, 0.128, 0]} material={mats.sightGlass}>
              <cylinderGeometry args={[0.075, 0.075, 0.012, 18]} />
            </mesh>
            <mesh position={[-0.21, 0.09, 0]} material={pickMat('manway', 'carbonSteelDark')}>
              <boxGeometry args={[0.06, 0.14, 0.05]} />
            </mesh>
          </group>

          {/* PSV-100 & PSE-100 Rupture Disc + Relief Stack */}
          <group
            name="psv_relief"
            position={[-0.14, 3.22, -0.42]}
            visible={isPartVisible('psv_relief')}
            {...partBind('psv_relief', 'PSV-100 · Spring Safety Relief Valve')}
          >
            {/* Rupture disc spool PSE-100 */}
            <mesh position={[0, 0.10, 0]} material={pickMat('psv_relief', 'flangeSteel')} castShadow>
              <cylinderGeometry args={[0.048, 0.054, 0.20, 16]} />
            </mesh>
            <mesh position={[0, 0.20, 0]} material={pickMat('psv_relief', 'brass')}>
              <cylinderGeometry args={[0.086, 0.086, 0.034, 18]} />
            </mesh>
            {/* Valve body */}
            <mesh position={[0, 0.30, 0]} material={pickMat('psv_relief', 'castIron')} castShadow>
              <cylinderGeometry args={[0.065, 0.072, 0.16, 16]} />
            </mesh>
            {/* Open spring bonnet & live-compressing coil spring */}
            <mesh position={[-0.046, 0.45, 0]} material={pickMat('psv_relief', 'flangeSteel')}>
              <cylinderGeometry args={[0.010, 0.010, 0.18, 8]} />
            </mesh>
            <mesh position={[0.046, 0.45, 0]} material={pickMat('psv_relief', 'flangeSteel')}>
              <cylinderGeometry args={[0.010, 0.010, 0.18, 8]} />
            </mesh>
            <mesh
              ref={psvSpringRef}
              geometry={geos.psvSpringGeo}
              material={pickMat('psv_relief', 'safetyYellow')}
              position={[0, 0.37, 0]}
            />
            <mesh
              ref={psvLeverRef}
              position={[0.04, 0.56, 0]}
              material={pickMat('psv_relief', 'valveRed')}
            >
              <boxGeometry args={[0.14, 0.018, 0.024]} />
            </mesh>
            {/* Side discharge flare horn & tall overhead vent stack */}
            <mesh position={[0.14, 0.31, 0]} rotation={[0, 0, Math.PI / 2]} material={pickMat('psv_relief', 'stainlessShell')}>
              <cylinderGeometry args={[0.044, 0.044, 0.22, 14]} />
            </mesh>
            <mesh position={[0.24, 0.72, 0]} material={pickMat('psv_relief', 'stainlessShell')} castShadow>
              <cylinderGeometry args={[0.048, 0.048, 0.88, 16]} />
            </mesh>
            {/* Volumetric GLSL Relief Plume */}
            <mesh
              ref={plumeMeshRef}
              geometry={geos.plumeConeGeo}
              material={reliefPlumeMat}
              position={[0.24, 1.15, 0]}
              visible={false}
              renderOrder={8}
              raycast={NO_RAYCAST}
            />
          </group>

          {/* PCV-100 Nitrogen Pad Blanket Regulator */}
          <group
            name="n2_blanket"
            position={[0.18, 3.18, -0.46]}
            visible={isPartVisible('n2_blanket')}
            {...partBind('n2_blanket', 'PCV-100 · N₂ Blanket Regulator')}
          >
            <mesh position={[0, 0.08, 0]} material={pickMat('n2_blanket', 'stainlessShell')}>
              <cylinderGeometry args={[0.022, 0.022, 0.16, 12]} />
            </mesh>
            <mesh position={[0, 0.18, 0]} material={pickMat('n2_blanket', 'brass')} castShadow>
              <cylinderGeometry args={[0.068, 0.068, 0.065, 16]} />
            </mesh>
            <mesh position={[0, 0.24, 0]} material={pickMat('n2_blanket', 'cwBlue')}>
              <cylinderGeometry args={[0.045, 0.062, 0.06, 16]} />
            </mesh>
          </group>

          {/* PI-100 Headspace Bourdon Pressure Gauge */}
          <group
            name="pressure_gauge"
            position={[-0.22, 3.24, -0.26]}
            visible={isPartVisible('pressure_gauge')}
            {...partBind('pressure_gauge', 'PI-100 · Headspace Pressure Gauge')}
          >
            <mesh position={[0, 0.10, 0]} material={pickMat('pressure_gauge', 'brass')}>
              <cylinderGeometry args={[0.012, 0.012, 0.20, 10]} />
            </mesh>
            <mesh position={[0, 0.10, 0.015]} material={pickMat('pressure_gauge', 'brass')}>
              <torusGeometry args={[0.028, 0.007, 8, 18]} />
            </mesh>
            <mesh
              position={[0, 0.24, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={pickMat('pressure_gauge', 'chromeBezel')}
              castShadow
            >
              <cylinderGeometry args={[0.068, 0.068, 0.028, 24]} />
            </mesh>
            <mesh position={[0, 0.24, 0.016]} raycast={NO_RAYCAST}>
              <circleGeometry args={[0.058, 24]} />
              <meshBasicMaterial map={piDialTex} toneMapped={false} />
            </mesh>
            {/* Live rotating Bourdon needle */}
            <mesh ref={piNeedleRef} position={[0, 0.24, 0.019]} raycast={NO_RAYCAST}>
              <boxGeometry args={[0.005, 0.044, 0.003]} />
              <meshBasicMaterial color="#ef4444" />
            </mesh>
          </group>
        </group>

        {/* 9. N-1 Submerged Bare 316L Feed Dip-Tube & Tapered Injection Nozzle */}
        <group
          ref={dipTubeGroupRef}
          name="feed_diptube"
          visible={isPartVisible('feed_diptube')}
          {...partBind('feed_diptube', 'N-1 · Submerged Feed Dip-Tube')}
        >
          <mesh
            geometry={geos.dipTubeGeo}
            material={pickMat('feed_diptube', 'stainlessMachinedRim')}
            castShadow
          />
          {/* Tapered injection nozzle aimed toward Rushton radial eye */}
          <mesh
            position={[-0.388, 1.31, 0.02]}
            rotation={[0, 0, -Math.PI / 2 - 0.12]}
            material={pickMat('feed_diptube', 'stainlessMachinedRim')}
            castShadow
          >
            <cylinderGeometry args={[0.015, 0.025, 0.048, 14]} />
          </mesh>
          <BoltedFlangeRing position={[-0.46, 3.16, 0.02]} pipeRadius={0.024} mats={mats} />
        </group>

        <group
          ref={thermowellGroupRef}
          name="thermowell"
          visible={isPartVisible('thermowell')}
          {...partBind('thermowell', 'TT-100 · RTD & Submerged Thermowell')}
        >
          <mesh position={[0.02, 2.28, -0.48]} material={pickMat('thermowell', 'stainlessMachinedRim')} castShadow>
            <cylinderGeometry args={[0.014, 0.022, 1.56, 12]} />
          </mesh>
          <BoltedFlangeRing position={[0.02, 3.14, -0.48]} pipeRadius={0.024} mats={mats} />
          <mesh position={[0.02, 3.30, -0.48]} material={pickMat('thermowell', 'cwBlue')} castShadow>
            <cylinderGeometry args={[0.056, 0.056, 0.095, 16]} />
          </mesh>
        </group>

        {/* 10. MS-100 Double Mechanical Cartridge Seal & SP-100 Plan 53A Seal Pot */}
        <group ref={sealGroupRef} name="seal_assembly">
          <group
            name="mechanical_seal"
            position={[0, 3.30, 0]}
            visible={isPartVisible('mechanical_seal')}
            {...partBind('mechanical_seal', 'MS-100 · Cartridge Mechanical Seal')}
          >
            <mesh material={pickMat('mechanical_seal', 'flangeSteel')} castShadow>
              <cylinderGeometry args={[0.125, 0.145, 0.16, 22]} />
            </mesh>
            <mesh position={[0, 0.09, 0]} material={pickMat('mechanical_seal', 'brass')}>
              <cylinderGeometry args={[0.095, 0.095, 0.04, 18]} />
            </mesh>
          </group>

          <group
            name="seal_pot"
            position={[-0.56, 3.40, 0.30]}
            visible={isPartVisible('seal_pot')}
            {...partBind('seal_pot', 'SP-100 · Plan 53A Barrier Seal Pot')}
          >
            <mesh material={pickMat('seal_pot', 'stainlessShell')} castShadow>
              <cylinderGeometry args={[0.092, 0.092, 0.34, 20]} />
            </mesh>
            <mesh position={[0, 0.18, 0]} material={pickMat('seal_pot', 'flangeSteel')}>
              <sphereGeometry args={[0.092, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
            </mesh>
            <mesh position={[0, -0.18, 0]} material={pickMat('seal_pot', 'flangeSteel')}>
              <sphereGeometry args={[0.092, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
            </mesh>
            {/* Mini pressure gauge on seal pot */}
            <mesh position={[0, 0.25, 0.06]} rotation={[Math.PI / 2, 0, 0]} material={pickMat('seal_pot', 'chromeBezel')}>
              <cylinderGeometry args={[0.04, 0.04, 0.02, 16]} />
            </mesh>
            <mesh position={[0, 0.25, 0.072]} raycast={NO_RAYCAST}>
              <circleGeometry args={[0.034, 16]} />
              <meshBasicMaterial map={spDialTex} toneMapped={false} />
            </mesh>
            {/* Braided barrier tubing connecting SP-100 to MS-100 */}
            <FlangedPipe
              points={[
                [0.09, 0.08, -0.05],
                [0.44, -0.06, -0.28],
              ]}
              radius={0.011}
              flangeStart={false}
              flangeEnd={false}
              mats={mats}
            />
            <FlangedPipe
              points={[
                [0.09, -0.10, -0.05],
                [0.44, -0.14, -0.28],
              ]}
              radius={0.011}
              flangeStart={false}
              flangeEnd={false}
              mats={mats}
            />
          </group>
        </group>

        {/* 11. Stage 3 Drive Train: M-100 Motor, GB-100 Gearbox & Lantern + Rotating AG-100 Impellers */}
        <group ref={driveTrainGroupRef} name="drive_train_assembly">
          <group
            name="gearbox"
            position={[0, 3.60, 0]}
            visible={isPartVisible('gearbox')}
            {...partBind('gearbox', 'GB-100 · Helical Bevel Gearbox & Lantern')}
          >
            {/* Open lantern pedestal legs exposing rotating coupling */}
            {[0, 90, 180, 270].map((d, i) => {
              const r = THREE.MathUtils.degToRad(d + 45);
              return (
                <mesh
                  key={i}
                  position={[0.11 * Math.cos(r), -0.10, 0.11 * Math.sin(r)]}
                  material={pickMat('gearbox', 'castIron')}
                >
                  <boxGeometry args={[0.036, 0.22, 0.036]} />
                </mesh>
              );
            })}
            {/* Rotating coupling inside lantern */}
            <group ref={couplingSpinGroupRef} position={[0, -0.10, 0]} userData={{ noBatch: true }}>
              <mesh geometry={geos.couplingGeo} material={pickMat('gearbox', 'stainlessMachinedRim')} />
            </group>
            {/* Cast-iron bevel gearbox housing */}
            <mesh position={[0, 0.12, 0]} material={pickMat('gearbox', 'castIron')} castShadow receiveShadow>
              <boxGeometry args={[0.28, 0.24, 0.26]} />
            </mesh>
            <mesh position={[0, 0.01, 0]} material={pickMat('gearbox', 'flangeSteel')}>
              <cylinderGeometry args={[0.16, 0.16, 0.028, 20]} />
            </mesh>
          </group>

          {/* M-100 Finned TEFC Drive Motor */}
          <group
            name="agitator_drive"
            position={[-0.36, 3.76, 0]}
            visible={isPartVisible('agitator_drive')}
            {...partBind('agitator_drive', 'M-100 · Finned TEFC Drive Motor')}
          >
            <mesh rotation={[0, 0, Math.PI / 2]} material={pickMat('agitator_drive', 'cwBlue')} castShadow>
              <cylinderGeometry args={[0.16, 0.16, 0.38, 22]} />
            </mesh>
            {/* Cooling fins & rear fan cowl */}
            {[-0.10, -0.05, 0, 0.05, 0.10].map((fx, i) => (
              <mesh key={i} position={[fx, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={pickMat('agitator_drive', 'cwBlue')}>
                <cylinderGeometry args={[0.175, 0.175, 0.014, 22]} />
              </mesh>
            ))}
            <mesh position={[-0.22, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={pickMat('agitator_drive', 'carbonSteelDark')}>
              <cylinderGeometry args={[0.155, 0.14, 0.09, 20]} />
            </mesh>
            <mesh position={[0, 0.19, 0.06]} material={pickMat('agitator_drive', 'castIron')}>
              <boxGeometry args={[0.12, 0.08, 0.10]} />
            </mesh>
          </group>

          {/* AG-100 Shaft + Lower 6-Blade Rushton Turbine + Upper 4-Blade 45° PBT */}
          <group
            name="impellers"
            visible={isPartVisible('impellers')}
            {...partBind('impellers', 'AG-100 · Rushton + 45° PBT Dual Impellers')}
          >
            {/* Spins with the agitator: kept out of the static batches from the start. */}
            <group ref={shaftSpinGroupRef} userData={{ noBatch: true }}>
              <mesh position={[0, 2.34, 0]} material={pickMat('impellers', 'stainlessMachinedRim')} castShadow>
                <cylinderGeometry args={[SHAFT_R, SHAFT_R, 2.74, 20]} />
              </mesh>
              <mesh
                geometry={geos.rushtonGeo}
                material={pickMat('impellers', 'stainlessMachinedRim')}
                position={[0, Y_RUSHTON, 0]}
                castShadow
              />
              <mesh
                geometry={geos.pbtGeo}
                material={pickMat('impellers', 'stainlessMachinedRim')}
                position={[0, Y_PBT, 0]}
                castShadow
              />
            </group>
          </group>
        </group>

        {/* 12. XV-100 Flush-Bottom Y-Body Tank Outlet Valve (static beneath bottom head) */}
        <group
          name="bottom_valve"
          position={[0, 0.56, 0]}
          visible={isPartVisible('bottom_valve')}
          {...partBind('bottom_valve', 'XV-100 · Flush-Bottom Y-Body Outlet Valve')}
        >
          <mesh position={[0, 0.07, 0]} material={pickMat('bottom_valve', 'flangeSteel')} castShadow>
            <cylinderGeometry args={[0.068, 0.068, 0.12, 16]} />
          </mesh>
          <mesh rotation={[0.75, 0.45, 0]} material={pickMat('bottom_valve', 'castIron')} castShadow>
            <cylinderGeometry args={[0.048, 0.048, 0.24, 14]} />
          </mesh>
          <mesh position={[0.11, -0.10, 0.11]} rotation={[0.75, 0.45, 0]} material={pickMat('bottom_valve', 'stainlessMachinedRim')}>
            <cylinderGeometry args={[0.012, 0.012, 0.18, 10]} />
          </mesh>
          <mesh position={[0.17, -0.17, 0.17]} rotation={[Math.PI / 2 - 0.75, 0, -0.45]} material={pickMat('bottom_valve', 'valveRed')}>
            <torusGeometry args={[0.072, 0.012, 8, 18]} />
          </mesh>
        </group>

        {/* 13. Pre-warmed Instanced & Shader 3D Physics Animation Layers */}
        <instancedMesh
          ref={tracerMeshRef}
          args={[geos.tracerGeo, tracerMat, TRACER_COUNT_HI]}
          frustumCulled={false}
          renderOrder={1}
          raycast={NO_RAYCAST}
          visible={false}
        />
        <mesh
          ref={feedJetMeshRef}
          geometry={geos.feedJetGeo}
          material={feedJetMat}
          position={[-0.38, 1.305, 0.02]}
          renderOrder={1}
          raycast={NO_RAYCAST}
          visible={false}
        />
        <instancedMesh
          ref={boilBubbleMeshRef}
          args={[geos.bubbleGeo, boilBubbleMat, BOIL_BUBBLE_COUNT_HI]}
          frustumCulled={false}
          renderOrder={1}
          raycast={NO_RAYCAST}
          visible={false}
        />
        <instancedMesh
          ref={jacketDartMeshRef}
          args={[geos.dartGeo, dartMat, JACKET_DART_COUNT]}
          frustumCulled={false}
          raycast={NO_RAYCAST}
          visible={false}
        />
        <instancedMesh
          ref={heatChevronMeshRef}
          args={[geos.chevronGeo, heatMat, HEAT_CHEVRON_COUNT]}
          frustumCulled={false}
          raycast={NO_RAYCAST}
          visible={false}
        />
      </group>

      {/* 14. Stage 1 Sliding External Skids & Operator Platform */}
      {/* Feed Skid: S-1 riser into the top head through FV-100 (air-to-open globe valve) */}
      <group ref={feedSkidGroupRef}>
        <PipeLine
          spec={FEED_LINE_SPEC}
          mats={mats}
          dark={dark}
          xray={seeThroughPipes}
          ghost={ghostFor('feed_valve')}
          inline={[
            {
              at: FEED_VALVE_AT,
              length: controlValveLength(FEED_LINE_SPEC.radius),
              render: (pos, dir) => (
                <group
                  name="feed_valve"
                  visible={isPartVisible('feed_valve')}
                  {...partBind('feed_valve', 'FV-100 · Pneumatic Feed Valve')}
                >
                  <ControlValve
                    position={pos}
                    flowDir={dir}
                    upDir={[-1, 0, 0]}
                    pipeRadius={FEED_LINE_SPEC.radius}
                    openingPct={cs.fv100OpeningPct}
                    mats={mats}
                    dark={dark}
                    ghost={ghostFor('feed_valve')}
                  />
                </group>
              ),
            },
          ]}
        />
      </group>

      {/* Coolant Skid & Live-Stroking TV-100 Pneumatic Diaphragm Valve */}
      <group ref={coolantSkidGroupRef}>
        {/* CWS into the jacket bottom through TV-100; CWR from the jacket top back to the header. */}
        <PipeLine
          spec={cwSupplySpec}
          mats={mats}
          dark={dark}
          xray={seeThroughPipes}
          ghost={ghostFor('coolant_valve')}
          inline={[
            {
              at: tvAt,
              length: controlValveLength(cwSupplySpec.radius),
              render: (pos, dir) => (
                <group
                  name="coolant_valve"
                  visible={isPartVisible('coolant_valve')}
                  {...partBind('coolant_valve', 'TV-100 · Pneumatic Coolant Valve')}
                >
                  <ControlValve
                    position={pos}
                    flowDir={dir}
                    pipeRadius={cwSupplySpec.radius}
                    openingPct={cs.tv100OpeningPct}
                    mats={mats}
                    dark={dark}
                    ghost={ghostFor('coolant_valve')}
                  />
                </group>
              ),
            },
          ]}
        />
        <PipeLine
          spec={cwReturnSpec}
          mats={mats}
          dark={dark}
          xray={seeThroughPipes}
          ghost={ghostFor('coolant_valve')}
        />

        {/* TI-101 Coolant Inlet & TI-102 Coolant Outlet Temperature Indicators */}
        <group position={[1.12, 1.24, -0.34]}>
          <mesh position={[0, -0.05, 0]} material={pickMat('coolant_valve', 'brass')}>
            <cylinderGeometry args={[0.008, 0.008, 0.08, 8]} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={pickMat('coolant_valve', 'chromeBezel')}>
            <cylinderGeometry args={[0.048, 0.048, 0.022, 20]} />
          </mesh>
          <mesh position={[0, 0, 0.013]} raycast={NO_RAYCAST}>
            <circleGeometry args={[0.040, 20]} />
            <meshBasicMaterial map={tiInDialTex} toneMapped={false} />
          </mesh>
        </group>
        <group position={[1.12, 2.62, -0.34]}>
          <mesh position={[0, -0.05, 0]} material={pickMat('coolant_valve', 'brass')}>
            <cylinderGeometry args={[0.008, 0.008, 0.08, 8]} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={pickMat('coolant_valve', 'chromeBezel')}>
            <cylinderGeometry args={[0.048, 0.048, 0.022, 20]} />
          </mesh>
          <mesh position={[0, 0, 0.013]} raycast={NO_RAYCAST}>
            <circleGeometry args={[0.040, 20]} />
            <meshBasicMaterial map={tiOutDialTex} toneMapped={false} />
          </mesh>
        </group>
      </group>

      {/* Product Discharge Pump Skid P-103 */}
      <group ref={pumpSkidGroupRef}>
        <PipeLine
          spec={PRODUCT_SUCTION_SPEC}
          mats={mats}
          dark={dark}
          xray={seeThroughPipes}
          ghost={ghostFor('product_pump')}
        />
        <PipeLine
          spec={PRODUCT_DISCHARGE_SPEC}
          mats={mats}
          dark={dark}
          xray={seeThroughPipes}
          ghost={ghostFor('product_pump')}
        />
        <group
          name="product_pump"
          position={[0.36, 0.24, 1.08]}
          visible={isPartVisible('product_pump')}
          {...partBind('product_pump', 'P-103 · Centrifugal Product Pump')}
        >
          {/* Grounded steel baseplate */}
          <mesh position={[0, -0.21, 0]} material={pickMat('product_pump', 'carbonSteelDark')} receiveShadow>
            <boxGeometry args={[0.48, 0.06, 0.36]} />
          </mesh>
          {/* Centrifugal volute */}
          <mesh position={[-0.10, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={pickMat('product_pump', 'productEmerald')} castShadow>
            <cylinderGeometry args={[0.14, 0.14, 0.12, 20]} />
          </mesh>
          {/* Pump drive motor */}
          <mesh position={[0.12, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={pickMat('product_pump', 'castIron')} castShadow>
            <cylinderGeometry args={[0.11, 0.11, 0.26, 18]} />
          </mesh>
        </group>
      </group>

      {/* Operator Grating Mezzanine PLAT-100 & Caged Ladder */}
      <group
        ref={platformGroupRef}
        name="platform"
        visible={isPartVisible('platform')}
        {...partBind('platform', 'PLAT-100 · Operator Mezzanine & Ladder')}
      >
        {/* Steel bar-grating deck */}
        <mesh position={[-1.48, 2.55, -0.58]} material={pickMat('platform', 'gratingMat')} receiveShadow>
          <boxGeometry args={[1.48, 0.036, 1.08]} />
        </mesh>
        {/* Deck perimeter beams */}
        <mesh position={[-1.48, 2.51, -0.06]} material={pickMat('platform', 'carbonSteelDark')}>
          <boxGeometry args={[1.50, 0.06, 0.05]} />
        </mesh>
        <mesh position={[-1.48, 2.51, -1.10]} material={pickMat('platform', 'carbonSteelDark')}>
          <boxGeometry args={[1.50, 0.06, 0.05]} />
        </mesh>
        {/* 4 Grounded structural support columns */}
        {[
          [-2.18, -0.08],
          [-2.18, -1.08],
          [-0.82, -0.08],
          [-0.82, -1.08],
        ].map(([cx, cz], idx) => (
          <mesh key={idx} position={[cx, 1.275, cz]} material={pickMat('platform', 'carbonSteelDark')} castShadow>
            <boxGeometry args={[0.065, 2.55, 0.065]} />
          </mesh>
        ))}
        {/* OSHA Yellow Toe-Board Kickplate & Double Guardrails */}
        <mesh position={[-1.48, 2.61, -1.10]} material={pickMat('platform', 'safetyYellow')}>
          <boxGeometry args={[1.48, 0.09, 0.018]} />
        </mesh>
        <mesh position={[-1.48, 2.61, -0.06]} material={pickMat('platform', 'safetyYellow')}>
          <boxGeometry args={[1.48, 0.09, 0.018]} />
        </mesh>
        {[3.08, 3.55].map((ry, ri) => (
          <group key={ri}>
            <mesh position={[-1.48, ry, -1.10]} material={pickMat('platform', 'safetyYellow')}>
              <boxGeometry args={[1.48, 0.028, 0.028]} />
            </mesh>
            <mesh position={[-1.48, ry, -0.06]} material={pickMat('platform', 'safetyYellow')}>
              <boxGeometry args={[1.48, 0.028, 0.028]} />
            </mesh>
            <mesh position={[-2.20, ry, -0.58]} material={pickMat('platform', 'safetyYellow')}>
              <boxGeometry args={[0.028, 0.028, 1.04]} />
            </mesh>
          </group>
        ))}
        {[
          [-2.20, -1.10],
          [-1.50, -1.10],
          [-0.78, -1.10],
          [-2.20, -0.06],
          [-1.50, -0.06],
          [-0.78, -0.06],
        ].map(([px, pz], idx) => (
          <mesh key={idx} position={[px, 3.06, pz]} material={pickMat('platform', 'safetyYellow')}>
            <cylinderGeometry args={[0.016, 0.016, 1.02, 8]} />
          </mesh>
        ))}
        {/* Vertical Access Ladder */}
        {[-0.76, -0.40].map((lz, idx) => (
          <mesh key={idx} position={[-2.26, 1.32, lz]} material={pickMat('platform', 'safetyYellow')}>
            <cylinderGeometry args={[0.016, 0.016, 2.64, 8]} />
          </mesh>
        ))}
        {Array.from({ length: 9 }, (_, i) => (
          <mesh key={i} position={[-2.26, 0.25 + i * 0.28, -0.58]} rotation={[Math.PI / 2, 0, 0]} material={pickMat('platform', 'safetyYellow')}>
            <cylinderGeometry args={[0.011, 0.011, 0.36, 8]} />
          </mesh>
        ))}
        {/* Ladder Safety Cage Hoops */}
        {[1.65, 1.98, 2.31, 2.64, 2.96].map((cy, idx) => (
          <mesh
            key={idx}
            position={[-2.36, cy, -0.58]}
            rotation={[Math.PI / 2, 0, 0]}
            material={pickMat('platform', 'safetyYellow')}
          >
            <torusGeometry args={[0.24, 0.011, 6, 18, Math.PI * 1.4]} />
          </mesh>
        ))}
      </group>

      {!preview && (
        <FlowArrows
          lines={STIR_LINES}
          on={overlays.flowPath && mode === 'cutaway' && overlays.explode < 0.02 && !overlays.isolate && !(overlays.ghost && activeHighlight)}
          spacing={0.42}
          read={(i, out) => {
            const v = 0.36 * (cs.actualRpm / 120) * (cs.bafflesInstalled ? 1 : 0.3);
            out.speed = cs.actualRpm < 1 ? 0 : Math.min(1, Math.max(0.05, v));
            out.color = STIR_LINES[i].id === 'radial' ? FLOW_COLORS.warm : FLOW_COLORS.liquid;
          }}
        />
      )}
      {/* In the plant, the plant's own arrows cover these lines. */}
      {!preview && !utilityRoutes.headerTieIn && (
        <FlowArrows
          lines={flowLines}
          on={overlays.flowPath && overlays.explode < 0.02 && !overlays.isolate && !(overlays.ghost && activeHighlight)}
          spacing={0.6}
          read={(i, out) => {
            const { id, radius } = flowLines[i];
            const water = id === 'water_in' || id === 'water_out';
            out.speed = shownSpeed((water ? cs.coolantM3s : cs.feedM3s) ?? 0, radius);
            out.color = id === 'feed' ? '#34d399' : id === 'water_in' ? FLOW_COLORS.waterIn : id === 'water_out' ? FLOW_COLORS.waterOut : heatColor(cs.tempC);
          }}
        />
      )}

      {/* Live Spatial Selection Highlight Ring */}
      <LiveCstrSelectionRing activeId={activeHighlight} smoothExplodeRef={smoothExplodeRef} />
    </group>
  );
});
