'use client';

/**
 * Tank farm for the connected plant: feed tank T-100, product tank T-102 and send-out pump
 * P-104, with their level instruments, the LV-100 and LV-102 control stations and the lines
 * that join them to the plant.
 *
 * The tanks are small API 650 style shop tanks: flat bottom on a concrete ringwall, two shell
 * courses, a 1:6 cone roof with a radar level transmitter, breather vent and roof manway, a
 * caged ladder to a roof landing, a shell manway and a magnetic level gauge whose flags turn
 * with the level. Everything still is cached geometry the static batcher merges; the only live
 * parts are the gauge flags, the liquid (shown when a tank is opened up) and the valve stems,
 * and they read the running tank simulation every frame without a React render.
 */

import { memo, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { FOCUS_TANK_EVENT, type FocusTankDetail } from '@/lib/arena/events';
import { mergeStaticParts, type MergePart } from '@/lib/three/geometryMerge';
import type { IndustrialMaterialSet } from '@/lib/three/pbr';
import { HandwheelValve, PressureGauge } from '@/lib/three/pipeBuilder';
import { controlValveLength, gateValveLength, getPipingMaterials } from '@/lib/three/pipingKit';
import { P100_PLANT_SCALE } from '@/lib/plant/piping';
import {
  CUT_FROM_ABOVE_BOTTOM,
  FILL_R,
  LV100_AT,
  LV100_BLOCK_A,
  LV100_BLOCK_B,
  LV102_AT,
  LV102_BLOCK_A,
  LV102_BLOCK_B,
  NOZZLE_PROJECTION,
  OUTLET_ABOVE_BOTTOM,
  T100_OUTLET_ABOVE_BOTTOM,
  P104_AXIS_Y,
  P104_BLOCK_AT,
  P104_ORIGIN,
  PUMP_SUCTION_R,
  S5_R,
  S5_SPEC,
  S5_COOL_SPEC,
  S5_BYPASS_SPEC,
  TV104_AT,
  TI104_POS,
  E104_AXIS_Y,
  E104_CHANNEL_X,
  E104_CWR_GATE_AT,
  E104_CWR_SPEC,
  E104_CWS_SPEC,
  E104_CW_IN,
  E104_CW_OUT,
  E104_CW_R,
  E104_HOT_IN,
  E104_HOT_OUT,
  E104_SADDLE_X,
  E104_SHELL_R,
  E104_SHELL_X,
  E104_Z,
  SENDOUT_SPEC,
  T100_FILL_SPEC,
  T102_GATE_AT,
  T102_SUCTION_SPEC,
  TANK_BASE_Y,
  TANK_PLACEMENTS,
  TANK_RADIUS,
  TANK_SLEEVES,
} from '@/lib/plant/tankLayout';
import type { CoolerResult } from '@/lib/plant/productCooler';
import { DEFAULT_LOOPS, TANK_SPECS, type TankId, type TankSimState } from '@/lib/plant/tanks';
import { ControlValve, PipeLine } from './Piping';

const NO_RAYCAST = () => null;
const UP = new THREE.Vector3(0, 1, 0);
/** The cutaway window: 90° centred on +Z (the camera side). */
const CUT_HALF = Math.PI / 4;
const SEGMENTS = 32;

/** Point at compass angle `yaw` (from +Z toward +X) and radius r. */
function polar(yaw: number, r: number, y: number): [number, number, number] {
  return [r * Math.sin(yaw), y, r * Math.cos(yaw)];
}

function radialQuat(yaw: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)));
}

/** A tube along a horizontal circular arc (rings, curb angles, handrails). */
class ArcCurve extends THREE.Curve<THREE.Vector3> {
  constructor(
    private r: number,
    private y: number,
    private yaw0: number,
    private yaw1: number,
  ) {
    super();
  }
  getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const a = this.yaw0 + (this.yaw1 - this.yaw0) * t;
    return target.set(this.r * Math.sin(a), this.y, this.r * Math.cos(a));
  }
}

function arcTube(r: number, tube: number, y: number, yaw0: number, yaw1: number, segs = 32, radial = 4): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new ArcCurve(r, y, yaw0, yaw1), segs, tube, radial, false);
}

/** Arcs for a ring: whole, or with the cutaway window left out. */
function ringParts(r: number, tube: number, y: number, cut: boolean): MergePart[] {
  if (!cut) return [{ geometry: arcTube(r, tube, y, 0, Math.PI * 2, 40) }];
  return [{ geometry: arcTube(r, tube, y, CUT_HALF, Math.PI * 2 - CUT_HALF, 30) }];
}

// ---------------------------------------------------------------------------------------------
// Materials (module cached per theme, so every tank shares them and they batch)
// ---------------------------------------------------------------------------------------------

interface TankMaterials {
  paint: THREE.MeshStandardMaterial;
  paintCut: THREE.MeshStandardMaterial;
  flagOn: THREE.MeshStandardMaterial;
  flagOff: THREE.MeshStandardMaterial;
}

const _tankMats: Partial<Record<'dark' | 'light', TankMaterials>> = {};

function getTankMaterials(dark: boolean): TankMaterials {
  const key = dark ? 'dark' : 'light';
  const hit = _tankMats[key];
  if (hit) return hit;
  // Atmospheric tanks are painted white to keep the sun's heat off the contents.
  const paint = new THREE.MeshStandardMaterial({ color: dark ? '#c3c7c4' : '#d8dbd7', roughness: 0.58, metalness: 0.16 });
  const paintCut = paint.clone();
  paintCut.side = THREE.DoubleSide;
  const set: TankMaterials = {
    paint,
    paintCut,
    // Magnetic gauge flags: the float turns them from white to orange as the level passes.
    flagOn: new THREE.MeshStandardMaterial({ color: '#e8590c', roughness: 0.5, metalness: 0.05 }),
    flagOff: new THREE.MeshStandardMaterial({ color: '#eceeed', roughness: 0.55, metalness: 0.05 }),
  };
  _tankMats[key] = set;
  return set;
}

const LIQUID_HEX: Record<TankId, string> = { t100: '#5d8fa6', t102: '#6d9f86' };

// ---------------------------------------------------------------------------------------------
// Tank geometry, cached per tank
// ---------------------------------------------------------------------------------------------

interface TankGeos {
  concrete: THREE.BufferGeometry;
  bottom: THREE.BufferGeometry;
  shell: THREE.BufferGeometry;
  shellCut: THREE.BufferGeometry;
  nozzles: THREE.BufferGeometry;
  flanges: THREE.BufferGeometry;
  ladder: THREE.BufferGeometry;
  gaugeChamber: THREE.BufferGeometry;
  radar: THREE.BufferGeometry;
  vent: THREE.BufferGeometry;
  internals: THREE.BufferGeometry;
  flagUnit: THREE.BufferGeometry;
  flagBack: THREE.BufferGeometry;
  liquidUnit: THREE.BufferGeometry;
  /** Where the gauge flag column starts and how tall its full scale is. */
  flagY0: number;
  flagSpan: number;
  flagPos: [number, number, number];
  flagQuat: THREE.Quaternion;
}

const _tankGeoCache = new Map<TankId, TankGeos>();

function getTankGeos(id: TankId): TankGeos {
  const hit = _tankGeoCache.get(id);
  if (hit) return hit;
  const pl = TANK_PLACEMENTS[id];
  const R = TANK_RADIUS[id];
  const H = TANK_SPECS[id].heightM;
  const B = TANK_BASE_Y;
  const top = B + H;
  const roofH = R / 6;

  const concrete = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(R + 0.14, R + 0.18, B, SEGMENTS), position: [0, B / 2, 0] },
  ]);
  const bottom = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(R + 0.04, R + 0.04, 0.014, SEGMENTS), position: [0, B + 0.007, 0] },
  ]);

  // Shell, roof and the rings that show the courses: whole, and with the window cut above the outlet band.
  const shellParts = (cut: boolean): MergePart[] => {
    const parts: MergePart[] = [];
    const cutY = B + CUT_FROM_ABOVE_BOTTOM;
    if (cut) {
      parts.push({ geometry: new THREE.CylinderGeometry(R, R, cutY - B, SEGMENTS, 1, true), position: [0, (B + cutY) / 2, 0] });
      parts.push({
        geometry: new THREE.CylinderGeometry(R, R, top - cutY, SEGMENTS, 1, true, CUT_HALF, Math.PI * 2 - 2 * CUT_HALF),
        position: [0, (cutY + top) / 2, 0],
      });
      parts.push({
        geometry: new THREE.ConeGeometry(R + 0.03, roofH, SEGMENTS, 1, true, CUT_HALF, Math.PI * 2 - 2 * CUT_HALF),
        position: [0, top + roofH / 2, 0],
      });
    } else {
      parts.push({ geometry: new THREE.CylinderGeometry(R, R, H, SEGMENTS, 1, true), position: [0, B + H / 2, 0] });
      parts.push({ geometry: new THREE.ConeGeometry(R + 0.03, roofH, SEGMENTS, 1, true), position: [0, top + roofH / 2, 0] });
    }
    // Curb angle at the top, the horizontal course seam and the annular plate's fillet weld.
    parts.push(...ringParts(R + 0.012, 0.02, top - 0.01, cut));
    parts.push(...ringParts(R + 0.003, 0.0055, B + H * 0.52, cut));
    parts.push(...ringParts(R + 0.004, 0.008, B + 0.016, false));
    return parts;
  };
  const shell = mergeStaticParts(shellParts(false));
  const shellCut = mergeStaticParts(shellParts(true));

  // Nozzles: necks in paint, flange rings in machined steel.
  const necks: MergePart[] = [];
  const flanges: MergePart[] = [];
  const neck = (yaw: number, y: number, r: number, flangeR: number) => {
    const len = NOZZLE_PROJECTION - 0.022;
    necks.push({
      geometry: new THREE.CylinderGeometry(r, r, len + 0.04, 16),
      position: polar(yaw, R + len / 2 - 0.02, y),
      quaternion: radialQuat(yaw),
    });
    flanges.push({
      geometry: new THREE.CylinderGeometry(flangeR, flangeR, 0.022, 24),
      position: polar(yaw, R + NOZZLE_PROJECTION - 0.011, y),
      quaternion: radialQuat(yaw),
    });
  };
  const yawOf = (d: [number, number]) => Math.atan2(d[0], d[1]);
  const outletR = id === 't100' ? 0.0445 * P100_PLANT_SCALE : PUMP_SUCTION_R;
  const outletY = B + (id === 't100' ? T100_OUTLET_ABOVE_BOTTOM : OUTLET_ABOVE_BOTTOM);
  const inletR = id === 't100' ? FILL_R : S5_R;
  neck(yawOf(pl.outletDir), outletY, outletR, outletR * 2.25);
  neck(yawOf(pl.inletDir), pl.inletY, inletR, inletR * 2.4);

  // Shell manway: 24" neck, davit-hung blind cover.
  const mwY = B + 0.55;
  necks.push({ geometry: new THREE.CylinderGeometry(0.3, 0.3, 0.2, 28), position: polar(pl.manwayYaw, R + 0.06, mwY), quaternion: radialQuat(pl.manwayYaw) });
  flanges.push({ geometry: new THREE.CylinderGeometry(0.36, 0.36, 0.035, 32), position: polar(pl.manwayYaw, R + 0.175, mwY), quaternion: radialQuat(pl.manwayYaw) });
  flanges.push({ geometry: new THREE.CylinderGeometry(0.03, 0.03, 0.06, 10), position: polar(pl.manwayYaw, R + 0.215, mwY), quaternion: radialQuat(pl.manwayYaw) });

  // Roof nozzles: radar LT, breather vent at the crown, roof manway.
  const roofYAt = (r: number) => top + roofH * (1 - r / (R + 0.03));
  const radarR = 0.42;
  const [rx, , rz] = polar(pl.radarYaw, radarR, 0);
  necks.push({ geometry: new THREE.CylinderGeometry(0.06, 0.06, 0.16, 16), position: [rx, roofYAt(radarR) + 0.06, rz] });
  flanges.push({ geometry: new THREE.CylinderGeometry(0.11, 0.11, 0.02, 20), position: [rx, roofYAt(radarR) + 0.15, rz] });
  const rmYaw = pl.radarYaw + 2.2;
  const [mx, , mz] = polar(rmYaw, 0.4, 0);
  necks.push({ geometry: new THREE.CylinderGeometry(0.25, 0.25, 0.14, 24), position: [mx, roofYAt(0.4) + 0.04, mz] });
  flanges.push({ geometry: new THREE.CylinderGeometry(0.3, 0.3, 0.025, 28), position: [mx, roofYAt(0.4) + 0.12, mz] });
  necks.push({ geometry: new THREE.CylinderGeometry(0.075, 0.075, 0.18, 16), position: [0, top + roofH + 0.06, 0] });

  // Magnetic level gauge: float chamber on two side connections, flag rail facing out.
  const gy = pl.gaugeYaw;
  const chamberR = R + 0.2;
  const gLo = B + 0.14;
  const gHi = top - 0.12;
  const chamber = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(0.034, 0.034, gHi - gLo + 0.2, 14), position: polar(gy, chamberR, (gLo + gHi) / 2) },
    { geometry: new THREE.CylinderGeometry(0.044, 0.044, 0.04, 14), position: polar(gy, chamberR, gLo - 0.12) },
    { geometry: new THREE.CylinderGeometry(0.044, 0.044, 0.04, 14), position: polar(gy, chamberR, gHi + 0.12) },
    { geometry: new THREE.CylinderGeometry(0.02, 0.02, 0.22, 10), position: polar(gy, R + 0.1, gLo), quaternion: radialQuat(gy) },
    { geometry: new THREE.CylinderGeometry(0.02, 0.02, 0.22, 10), position: polar(gy, R + 0.1, gHi), quaternion: radialQuat(gy) },
    { geometry: new THREE.CylinderGeometry(0.05, 0.05, 0.02, 16), position: polar(gy, R + 0.05, gLo), quaternion: radialQuat(gy) },
    { geometry: new THREE.CylinderGeometry(0.05, 0.05, 0.02, 16), position: polar(gy, R + 0.05, gHi), quaternion: radialQuat(gy) },
  ]);
  const flagQuat = new THREE.Quaternion().setFromAxisAngle(UP, gy);
  const backPos = polar(gy, chamberR + 0.046, 0);
  const flagPos = polar(gy, chamberR + 0.055, 0);
  const flagBack = mergeStaticParts([
    { geometry: new THREE.BoxGeometry(0.05, gHi - gLo, 0.012), position: [backPos[0], (gLo + gHi) / 2, backPos[2]], quaternion: flagQuat },
  ]);
  const flagUnit = new THREE.BoxGeometry(0.036, 1, 0.006);
  flagUnit.translate(0, 0.5, 0);

  // Radar transmitter: horn housing with its electronics head.
  const radar = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(0.055, 0.055, 0.1, 16), position: [rx, roofYAt(radarR) + 0.21, rz] },
    { geometry: new THREE.SphereGeometry(0.07, 16, 10), position: [rx, roofYAt(radarR) + 0.29, rz], scale: [1, 0.75, 1] },
    { geometry: new THREE.CylinderGeometry(0.018, 0.018, 0.08, 8), position: [rx + 0.07, roofYAt(radarR) + 0.24, rz], rotation: [0, 0, Math.PI / 2] },
  ]);
  // Pressure-vacuum breather valve on the crown nozzle.
  const vent = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(0.1, 0.1, 0.12, 18), position: [0, top + roofH + 0.21, 0] },
    { geometry: new THREE.CylinderGeometry(0.13, 0.08, 0.06, 18), position: [0, top + roofH + 0.3, 0] },
    { geometry: new THREE.BoxGeometry(0.06, 0.16, 0.06), position: [0.13, top + roofH + 0.2, 0] },
  ]);

  // Caged ladder from grade to a roof landing with handrail.
  const ladderParts: MergePart[] = [];
  const ly = pl.ladderYaw;
  const lr = R + 0.24;
  const tang = new THREE.Vector3(Math.cos(ly), 0, -Math.sin(ly));
  const radial = new THREE.Vector3(Math.sin(ly), 0, Math.cos(ly));
  const at = (r: number, t: number, y: number): [number, number, number] => [
    radial.x * r + tang.x * t,
    y,
    radial.z * r + tang.z * t,
  ];
  const railTop = top + 1.0;
  for (const t of [-0.22, 0.22]) {
    ladderParts.push({ geometry: new THREE.BoxGeometry(0.05, railTop, 0.012), position: at(lr, t, railTop / 2), quaternion: new THREE.Quaternion().setFromAxisAngle(UP, ly) });
    // Wall brackets.
    for (const y of [1.0, 2.2]) {
      ladderParts.push({ geometry: new THREE.BoxGeometry(0.03, 0.03, 0.24), position: at(R + 0.12, t, y), quaternion: new THREE.Quaternion().setFromAxisAngle(UP, ly) });
    }
  }
  for (let y = 0.3; y < top - 0.05; y += 0.3) {
    ladderParts.push({ geometry: new THREE.CylinderGeometry(0.011, 0.011, 0.44, 6), position: at(lr, 0, y), quaternion: new THREE.Quaternion().setFromUnitVectors(UP, tang) });
  }
  // Safety cage from 2.2 m up: half hoops bowed away from the shell, tied by vertical straps.
  const hoopR = 0.36;
  const hoopQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, ly, 0, 'YXZ'));
  for (let y = 2.2; y <= railTop - 0.1; y += 0.5) {
    ladderParts.push({ geometry: new THREE.TorusGeometry(hoopR, 0.011, 4, 14, Math.PI), position: at(lr, 0, y), quaternion: hoopQuat });
  }
  for (const phi of [-0.9, 0, 0.9]) {
    ladderParts.push({
      geometry: new THREE.BoxGeometry(0.04, railTop - 2.2, 0.008),
      position: at(lr + hoopR * Math.cos(phi), hoopR * Math.sin(phi), (2.2 + railTop) / 2),
      quaternion: new THREE.Quaternion().setFromAxisAngle(UP, ly + phi),
    });
  }
  // Roof landing handrail: posts and two rails following the eaves.
  const span = 0.55;
  for (const y of [top + 0.5, top + 1.0]) ladderParts.push({ geometry: arcTube(R - 0.06, 0.016, y, ly - span, ly + span, 10, 5) });
  for (const a of [ly - span, ly - span / 2, ly + span / 2, ly + span]) {
    ladderParts.push({ geometry: new THREE.CylinderGeometry(0.016, 0.016, 1.0, 6), position: polar(a, R - 0.06, top + 0.5) });
  }
  const ladder = mergeStaticParts(ladderParts);

  // Internals seen in the cutaway: the fill dip pipe (no free fall of a flammable liquid) and the outlet vortex breaker.
  const inYaw = yawOf(pl.inletDir);
  const dipX = R - 0.22;
  const internals = mergeStaticParts([
    { geometry: new THREE.CylinderGeometry(inletR, inletR, 0.24, 12), position: polar(inYaw, R - 0.11, pl.inletY), quaternion: radialQuat(inYaw) },
    { geometry: new THREE.CylinderGeometry(inletR, inletR, pl.inletY - B - 0.2, 12), position: polar(inYaw, dipX, (pl.inletY + B + 0.2) / 2) },
    { geometry: new THREE.SphereGeometry(inletR, 10, 8), position: polar(inYaw, dipX, pl.inletY) },
    { geometry: new THREE.CylinderGeometry(0.12, 0.12, 0.012, 16), position: polar(yawOf(pl.outletDir), R - 0.16, B + OUTLET_ABOVE_BOTTOM - 0.1) },
  ]);

  const liquidUnit = new THREE.CylinderGeometry(R - 0.012, R - 0.012, 1, SEGMENTS);
  liquidUnit.translate(0, 0.5, 0);

  const out: TankGeos = {
    concrete,
    bottom,
    shell,
    shellCut,
    nozzles: mergeStaticParts(necks),
    flanges: mergeStaticParts(flanges),
    ladder,
    gaugeChamber: chamber,
    radar,
    vent,
    internals,
    flagUnit,
    flagBack,
    liquidUnit,
    flagY0: gLo,
    flagSpan: gHi - gLo,
    flagPos,
    flagQuat,
  };
  _tankGeoCache.set(id, out);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Stencil: tag and service painted on the shell
// ---------------------------------------------------------------------------------------------

/** Both tanks' stencils share one texture (one material, one draw call): T-100 on the top half. */
const STENCIL_ROW: Record<TankId, number> = { t100: 0, t102: 1 };
let _stencilMat: THREE.MeshStandardMaterial | null = null;

function stencilMaterial(): THREE.MeshStandardMaterial | null {
  if (_stencilMat) return _stencilMat;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 512, 512);
  ctx.fillStyle = '#1b1f24';
  ctx.textAlign = 'center';
  for (const id of ['t100', 't102'] as const) {
    const y0 = STENCIL_ROW[id] * 256;
    ctx.font = 'bold 132px "Arial Narrow", Arial, sans-serif';
    ctx.fillText(TANK_SPECS[id].tag, 256, y0 + 138);
    ctx.font = 'bold 50px "Arial Narrow", Arial, sans-serif';
    ctx.fillText(TANK_SPECS[id].service.toUpperCase(), 256, y0 + 214);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _stencilMat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.6, metalness: 0.1 });
  return _stencilMat;
}

const _stencilGeo = new Map<TankId, THREE.BufferGeometry>();
function stencilGeometry(id: TankId): THREE.BufferGeometry {
  const hit = _stencilGeo.get(id);
  if (hit) return hit;
  const R = TANK_RADIUS[id] + 0.003;
  const width = 1.05;
  const theta = width / R;
  // Facing +Z (the camera side), mid-height of the upper course.
  const g = new THREE.CylinderGeometry(R, R, width / 2, 24, 1, true, -theta / 2, theta);
  g.translate(0, TANK_BASE_Y + TANK_SPECS[id].heightM * 0.72, 0);
  // Canvas rows run top down; texture v runs bottom up.
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const v0 = 1 - (STENCIL_ROW[id] + 1) * 0.5;
  for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + uv.getY(i) * 0.5);
  _stencilGeo.set(id, g);
  return g;
}

// ---------------------------------------------------------------------------------------------
// One storage tank
// ---------------------------------------------------------------------------------------------

const StorageTank = memo(function StorageTank({
  id,
  readLevel,
  open,
  mats,
  dark,
  onHover,
}: {
  id: TankId;
  readLevel: () => number;
  /** Cut a window in the shell to show the liquid and internals. */
  open: boolean;
  mats: IndustrialMaterialSet;
  dark: boolean;
  onHover?: (label: string | null) => void;
}) {
  const geos = getTankGeos(id);
  const tm = getTankMaterials(dark);
  const kit = getPipingMaterials(dark);
  const stencil = stencilMaterial();
  const pl = TANK_PLACEMENTS[id];
  const H = TANK_SPECS[id].heightM;

  const liquidMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: LIQUID_HEX[id],
        roughness: 0.12,
        metalness: 0.05,
        transparent: true,
        opacity: 0.86,
        depthWrite: true,
      }),
    [id],
  );

  const flagRef = useRef<THREE.Mesh>(null);
  const liquidRef = useRef<THREE.Mesh>(null);
  const shown = useRef(-1);

  useFrame((_, rawDt) => {
    const target = Math.max(0, Math.min(100, readLevel()));
    // The float rides the surface; a small lag keeps a 60x speed-up from looking stepped.
    const lvl = shown.current < 0 ? target : shown.current + (target - shown.current) * (1 - Math.exp(-Math.min(rawDt, 0.05) / 0.12));
    if (Math.abs(lvl - shown.current) < 1e-4) return;
    shown.current = lvl;
    const h = (lvl / 100) * H;
    const flag = flagRef.current;
    if (flag) {
      const fh = Math.max(0.001, Math.min(geos.flagSpan, TANK_BASE_Y + h - geos.flagY0));
      flag.scale.y = fh;
    }
    const liq = liquidRef.current;
    if (liq) liq.scale.y = Math.max(0.001, h);
  });

  const focus = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent<FocusTankDetail>(FOCUS_TANK_EVENT, { detail: { tank: id } }));
  };
  const label = `${TANK_SPECS[id].tag} ${TANK_SPECS[id].service} · Click to inspect`;

  return (
    <group
      position={[pl.center[0], 0, pl.center[1]]}
      onClick={focus}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover?.(label);
      }}
      onPointerOut={() => onHover?.(null)}
    >
      <mesh geometry={geos.concrete} material={kit.concrete} receiveShadow />
      <mesh geometry={geos.bottom} material={kit.structure} />
      <mesh geometry={geos.shell} material={tm.paint} castShadow receiveShadow visible={!open} />
      <mesh geometry={geos.shellCut} material={tm.paintCut} castShadow receiveShadow visible={open} />
      <mesh geometry={geos.nozzles} material={tm.paint} castShadow />
      <mesh geometry={geos.flanges} material={mats.flangeSteel} />
      <mesh geometry={geos.ladder} material={mats.safetyYellow} raycast={NO_RAYCAST} />
      <mesh geometry={geos.gaugeChamber} material={mats.stainlessShell} raycast={NO_RAYCAST} />
      <mesh geometry={geos.flagBack} material={tm.flagOff} raycast={NO_RAYCAST} />
      <mesh
        ref={flagRef}
        geometry={geos.flagUnit}
        material={tm.flagOn}
        position={[geos.flagPos[0], geos.flagY0, geos.flagPos[2]]}
        quaternion={geos.flagQuat}
        scale={[1, 0.001, 1]}
        userData={{ noBatch: true }}
        raycast={NO_RAYCAST}
      />
      <mesh geometry={geos.radar} material={kit.actuator} raycast={NO_RAYCAST} />
      <mesh geometry={geos.vent} material={mats.castIron} raycast={NO_RAYCAST} />
      {stencil && <mesh geometry={stencilGeometry(id)} material={stencil} visible={!open} raycast={NO_RAYCAST} />}
      <mesh geometry={geos.internals} material={mats.stainlessShell} visible={open} raycast={NO_RAYCAST} />
      <mesh
        ref={liquidRef}
        geometry={geos.liquidUnit}
        material={liquidMat}
        position={[0, TANK_BASE_Y + 0.014, 0]}
        scale={[1, 0.001, 1]}
        visible={open}
        userData={{ noBatch: true }}
        raycast={NO_RAYCAST}
      />
    </group>
  );
});

// ---------------------------------------------------------------------------------------------
// P-104: end-suction send-out pump on a baseplate
// ---------------------------------------------------------------------------------------------

export interface PumpGeos {
  concrete: THREE.BufferGeometry;
  base: THREE.BufferGeometry;
  casing: THREE.BufferGeometry;
  flanges: THREE.BufferGeometry;
  motor: THREE.BufferGeometry;
  guard: THREE.BufferGeometry;
}

let _pumpGeos: PumpGeos | null = null;

/** End-suction pump on a baseplate, suction flange at x = -0.229, discharge flange on top. */
export function getEndSuctionPumpGeos(): PumpGeos {
  if (_pumpGeos) return _pumpGeos;
  const a = P104_AXIS_Y;
  const alongX: [number, number, number] = [0, 0, Math.PI / 2];
  _pumpGeos = {
    concrete: mergeStaticParts([{ geometry: new THREE.BoxGeometry(1.34, 0.15, 0.52), position: [0.36, 0.075, 0] }]),
    base: mergeStaticParts([
      { geometry: new THREE.BoxGeometry(1.26, 0.06, 0.42), position: [0.36, 0.18, 0] },
      { geometry: new THREE.BoxGeometry(0.12, a - 0.2 - 0.12, 0.2), position: [0, (0.21 + a - 0.12) / 2, 0] },
      { geometry: new THREE.BoxGeometry(0.22, a - 0.21 - 0.05, 0.14), position: [0.24, (0.21 + a - 0.05) / 2, 0] },
      { geometry: new THREE.BoxGeometry(0.4, a - 0.21 - 0.12, 0.26), position: [0.72, (0.21 + a - 0.12) / 2, 0] },
    ]),
    casing: mergeStaticParts([
      // Volute and its back cover, the suction neck and the top-centreline discharge neck.
      { geometry: new THREE.CylinderGeometry(0.17, 0.17, 0.13, 28), position: [0, a, 0], rotation: alongX },
      { geometry: new THREE.CylinderGeometry(0.12, 0.15, 0.05, 24), position: [0.09, a, 0], rotation: alongX },
      { geometry: new THREE.CylinderGeometry(0.045, 0.055, 0.17, 16), position: [-0.15, a, 0], rotation: alongX },
      { geometry: new THREE.CylinderGeometry(0.034, 0.045, 0.16, 16), position: [0, a + 0.2, 0] },
      // Bearing frame.
      { geometry: new THREE.CylinderGeometry(0.065, 0.075, 0.26, 18), position: [0.24, a, 0], rotation: alongX },
    ]),
    flanges: mergeStaticParts([
      { geometry: new THREE.CylinderGeometry(0.1, 0.1, 0.022, 24), position: [-0.229, a, 0], rotation: alongX },
      { geometry: new THREE.CylinderGeometry(0.075, 0.075, 0.02, 24), position: [0, a + 0.29, 0] },
    ]),
    motor: mergeStaticParts([
      { geometry: new THREE.CylinderGeometry(0.135, 0.135, 0.4, 28), position: [0.73, a, 0], rotation: alongX },
      { geometry: new THREE.CylinderGeometry(0.125, 0.115, 0.09, 24), position: [0.975, a, 0], rotation: alongX },
      { geometry: new THREE.BoxGeometry(0.12, 0.08, 0.12), position: [0.7, a + 0.17, 0] },
      // Cooling fins.
      ...[-0.13, -0.065, 0, 0.065, 0.13].map((dz): MergePart => ({ geometry: new THREE.BoxGeometry(0.36, 0.012, 0.012), position: [0.73, a + 0.135, dz * 0.6] })),
    ]),
    guard: mergeStaticParts([{ geometry: new THREE.BoxGeometry(0.16, 0.17, 0.17), position: [0.45, a, 0] }]),
  };
  return _pumpGeos;
}

const SendOutPump = memo(function SendOutPump({
  mats,
  dark,
  onHover,
}: {
  mats: IndustrialMaterialSet;
  dark: boolean;
  onHover?: (label: string | null) => void;
}) {
  const g = getEndSuctionPumpGeos();
  const kit = getPipingMaterials(dark);
  return (
    // Shaft along +Z: the suction faces the tank, the motor away from it.
    <group
      position={P104_ORIGIN}
      rotation={[0, -Math.PI / 2, 0]}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover?.('P-104 Product send-out pump');
      }}
      onPointerOut={() => onHover?.(null)}
    >
      <mesh geometry={g.concrete} material={kit.concrete} receiveShadow />
      <mesh geometry={g.base} material={kit.structure} />
      <mesh geometry={g.casing} material={mats.castIron} />
      <mesh geometry={g.flanges} material={mats.flangeSteel} />
      <mesh geometry={g.motor} material={mats.cwBlue} />
      <mesh geometry={g.guard} material={mats.safetyYellow} />
    </group>
  );
});

// ---------------------------------------------------------------------------------------------
// E-104: product cooler, a horizontal shell-and-tube on saddles
// ---------------------------------------------------------------------------------------------

interface CoolerGeos {
  concrete: THREE.BufferGeometry;
  saddles: THREE.BufferGeometry;
  body: THREE.BufferGeometry;
  flanges: THREE.BufferGeometry;
  bolts: THREE.BufferGeometry;
}

let _coolerGeos: CoolerGeos | null = null;

function getCoolerGeos(): CoolerGeos {
  if (_coolerGeos) return _coolerGeos;
  const y = E104_AXIS_Y;
  const z = E104_Z;
  const R = E104_SHELL_R;
  const alongX: [number, number, number] = [0, 0, Math.PI / 2];
  const [x0, x1] = E104_SHELL_X;
  const [c0, c1] = E104_CHANNEL_X;
  const body: MergePart[] = [
    { geometry: new THREE.CylinderGeometry(R, R, x1 - x0, 32, 1, true), position: [(x0 + x1) / 2, y, z], rotation: alongX },
    // Rear bonnet (2:1 ellipsoidal head) and front channel with its flat cover.
    { geometry: new THREE.SphereGeometry(R, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2), position: [x0, y, z], rotation: [0, 0, Math.PI / 2], scale: [1, 0.5, 1] },
    { geometry: new THREE.CylinderGeometry(R + 0.015, R + 0.015, c1 - c0, 32), position: [(c0 + c1) / 2, y, z], rotation: alongX },
  ];
  // Nozzle necks from the shell or channel to their flange faces.
  const neck = (face: readonly [number, number, number], r: number, up: boolean) => {
    const from = y + (up ? R - 0.02 : -R + 0.02);
    const len = Math.abs(face[1] - from) - 0.02;
    body.push({ geometry: new THREE.CylinderGeometry(r, r, len, 14), position: [face[0], (from + face[1] + (up ? -0.02 : 0.02)) / 2, face[2]] });
  };
  neck(E104_HOT_IN, S5_R, true);
  neck(E104_HOT_OUT, S5_R, false);
  neck(E104_CW_IN, E104_CW_R, false);
  neck(E104_CW_OUT, E104_CW_R, true);
  // Vent and drain bosses on the shell.
  body.push({ geometry: new THREE.CylinderGeometry(0.018, 0.018, 0.08, 8), position: [7.6, y + R + 0.03, z] });
  body.push({ geometry: new THREE.CylinderGeometry(0.018, 0.018, 0.08, 8), position: [6.4, y - R - 0.03, z] });

  const flangeParts: MergePart[] = [
    // Girth flanges: shell to channel, channel to cover.
    { geometry: new THREE.CylinderGeometry(R + 0.06, R + 0.06, 0.045, 36), position: [c0, y, z], rotation: alongX },
    { geometry: new THREE.CylinderGeometry(R + 0.06, R + 0.06, 0.045, 36), position: [c1, y, z], rotation: alongX },
  ];
  for (const [face, r] of [
    [E104_HOT_IN, S5_R],
    [E104_HOT_OUT, S5_R],
    [E104_CW_IN, E104_CW_R],
    [E104_CW_OUT, E104_CW_R],
  ] as Array<[readonly [number, number, number], number]>) {
    const up = face[1] > y;
    flangeParts.push({ geometry: new THREE.CylinderGeometry(r * 2.3, r * 2.3, 0.02, 20), position: [face[0], face[1] + (up ? -0.01 : 0.01), face[2]] });
  }
  // Bolts round the girth flanges.
  const boltParts: MergePart[] = [];
  for (const bx of [c0, c1]) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      boltParts.push({
        geometry: new THREE.CylinderGeometry(0.009, 0.009, 0.075, 6),
        position: [bx, y + (R + 0.035) * Math.cos(a), z + (R + 0.035) * Math.sin(a)],
        rotation: alongX,
      });
    }
  }
  // Saddles with wear plates, on concrete piers.
  const saddleParts: MergePart[] = [];
  const concreteParts: MergePart[] = [];
  for (const sx of E104_SADDLE_X) {
    saddleParts.push({ geometry: new THREE.BoxGeometry(0.14, y - R - 0.12 + 0.08, 0.46), position: [sx, (0.12 + y - R + 0.08) / 2, z] });
    saddleParts.push({ geometry: new THREE.BoxGeometry(0.2, 0.02, 0.56), position: [sx, 0.13, z] });
    saddleParts.push({
      geometry: new THREE.CylinderGeometry(R + 0.012, R + 0.012, 0.16, 24, 1, true, Math.PI / 2 + 0.5, Math.PI - 1.0),
      position: [sx, y, z],
      rotation: alongX,
    });
    concreteParts.push({ geometry: new THREE.BoxGeometry(0.34, 0.12, 0.7), position: [sx, 0.06, z] });
  }
  _coolerGeos = {
    concrete: mergeStaticParts(concreteParts),
    saddles: mergeStaticParts(saddleParts),
    body: mergeStaticParts(body),
    flanges: mergeStaticParts(flangeParts),
    bolts: mergeStaticParts(boltParts),
  };
  return _coolerGeos;
}

const ProductCooler = memo(function ProductCooler({
  mats,
  dark,
  onHover,
}: {
  mats: IndustrialMaterialSet;
  dark: boolean;
  onHover?: (label: string | null) => void;
}) {
  const g = getCoolerGeos();
  const kit = getPipingMaterials(dark);
  return (
    <group
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover?.('E-104 Product cooler');
      }}
      onPointerOut={() => onHover?.(null)}
    >
      <mesh geometry={g.concrete} material={kit.concrete} receiveShadow />
      <mesh geometry={g.saddles} material={kit.structure} />
      <mesh geometry={g.body} material={kit.paint} castShadow />
      <mesh geometry={g.flanges} material={mats.flangeSteel} />
      <mesh geometry={g.bolts} material={mats.boltSteel} raycast={NO_RAYCAST} />
    </group>
  );
});

// ---------------------------------------------------------------------------------------------
// The farm
// ---------------------------------------------------------------------------------------------

export const TankFarm = memo(function TankFarm({
  sim,
  cooler,
  openTank,
  mats,
  dark = false,
  onHover,
}: {
  /** Running tank simulation; without one the tanks stand at their set points. */
  sim?: TankSimState;
  /** E-104 as last solved (TV-104 bypass opening, product temperature). */
  cooler?: { readonly cooler: CoolerResult };
  openTank?: TankId | null;
  mats: IndustrialMaterialSet;
  dark?: boolean;
  onHover?: (label: string | null) => void;
}) {
  const kit = getPipingMaterials(dark);
  // The simulation state is one long-lived object mutated in place: these read it each frame.
  const levelT100 = useMemo(() => () => sim?.tanks.t100.levelPct ?? DEFAULT_LOOPS.t100.setPointPct, [sim]);
  const levelT102 = useMemo(() => () => sim?.tanks.t102.levelPct ?? DEFAULT_LOOPS.t102.setPointPct, [sim]);
  const valveT100 = useMemo(() => () => sim?.tanks.t100.valvePct ?? DEFAULT_LOOPS.t100.manualOutPct, [sim]);
  const valveT102 = useMemo(() => () => sim?.tanks.t102.valvePct ?? DEFAULT_LOOPS.t102.manualOutPct, [sim]);
  const valveTV104 = useMemo(() => () => cooler?.cooler.valvePct ?? 23, [cooler]);
  const ti104 = cooler?.cooler.hotOutC ?? 40;

  const gate = (r: number) => (pos: [number, number, number], dir: [number, number, number]) => (
    <HandwheelValve position={pos} flowDir={dir} pipeRadius={r} mats={mats} />
  );

  return (
    <group name="tank_farm">
      <StorageTank id="t100" readLevel={levelT100} open={openTank === 't100'} mats={mats} dark={dark} onHover={onHover} />
      <StorageTank id="t102" readLevel={levelT102} open={openTank === 't102'} mats={mats} dark={dark} onHover={onHover} />
      <SendOutPump mats={mats} dark={dark} onHover={onHover} />

      <PipeLine
        spec={T100_FILL_SPEC}
        mats={mats}
        dark={dark}
        inline={[
          { at: LV100_BLOCK_A, length: gateValveLength(FILL_R), render: gate(FILL_R) },
          {
            at: LV100_AT,
            length: controlValveLength(FILL_R),
            render: (pos, dir) => (
              <ControlValve position={pos} flowDir={dir} pipeRadius={FILL_R} openingPct={45} readOpening={valveT100} mats={mats} dark={dark} />
            ),
          },
          { at: LV100_BLOCK_B, length: gateValveLength(FILL_R), render: gate(FILL_R) },
        ]}
      />
      <ProductCooler mats={mats} dark={dark} onHover={onHover} />
      <PipeLine spec={S5_SPEC} mats={mats} dark={dark} />
      <PipeLine spec={S5_COOL_SPEC} mats={mats} dark={dark} />
      <PipeLine
        spec={S5_BYPASS_SPEC}
        mats={mats}
        dark={dark}
        inline={[
          {
            at: TV104_AT,
            length: controlValveLength(S5_R),
            render: (pos, dir) => (
              <ControlValve position={pos} flowDir={dir} pipeRadius={S5_R} openingPct={23} readOpening={valveTV104} mats={mats} dark={dark} />
            ),
          },
        ]}
      />
      <PipeLine spec={E104_CWS_SPEC} mats={mats} dark={dark} />
      <PipeLine
        spec={E104_CWR_SPEC}
        mats={mats}
        dark={dark}
        inline={[{ at: E104_CWR_GATE_AT, length: gateValveLength(E104_CW_R), render: gate(E104_CW_R) }]}
      />
      <PressureGauge
        position={[TI104_POS[0], TI104_POS[1], TI104_POS[2]]}
        label="TI-104"
        unit="°C"
        fraction={Math.max(0.03, Math.min(0.97, ti104 / 120))}
        radius={0.06}
        mats={mats}
      />
      <PipeLine
        spec={T102_SUCTION_SPEC}
        mats={mats}
        dark={dark}
        inline={[{ at: T102_GATE_AT, length: gateValveLength(PUMP_SUCTION_R), render: gate(PUMP_SUCTION_R) }]}
      />
      <PipeLine
        spec={SENDOUT_SPEC}
        mats={mats}
        dark={dark}
        inline={[
          { at: P104_BLOCK_AT, length: gateValveLength(S5_R), render: gate(S5_R) },
          { at: LV102_BLOCK_A, length: gateValveLength(S5_R), render: gate(S5_R) },
          {
            at: LV102_AT,
            length: controlValveLength(S5_R),
            render: (pos, dir) => (
              <ControlValve position={pos} flowDir={dir} pipeRadius={S5_R} openingPct={39} readOpening={valveT102} mats={mats} dark={dark} />
            ),
          },
          { at: LV102_BLOCK_B, length: gateValveLength(S5_R), render: gate(S5_R) },
        ]}
      />
      {TANK_SLEEVES.map(([x, z]) => (
        <mesh key={`${x},${z}`} position={[x, 0.02, z]} material={kit.concrete} receiveShadow raycast={NO_RAYCAST}>
          <cylinderGeometry args={[0.1, 0.11, 0.04, 16]} />
        </mesh>
      ))}
    </group>
  );
});
