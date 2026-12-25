'use client';

/**
 * D-101 gravity decanter: a horizontal vessel on saddles with an inlet diverter, a coalescing plate
 * pack, an overflow weir and the biodiesel box behind it, a three-colour interface gauge, and LV-101
 * on the glycerol line.
 *
 * Still parts are merged per material and cached, so the static batcher folds them into a few draw
 * calls. What moves follows the solver: the three liquid layers (reshaped only while a level is
 * changing), the falling glycerol drops, the gauge, the liquid over the weir and the valve stem.
 */
import { memo, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import {
  AXIS_Y,
  BIODIESEL_POINTS,
  BIODIESEL_R,
  BOX_LEVEL_M,
  BOX_X,
  BRIDLE,
  DECANTER_TEARDOWN,
  FEED_POINTS,
  FEED_R,
  FLOOR_Y,
  GLYCEROL_POINTS,
  GLYCEROL_R,
  GLYCEROL_X,
  halfChord,
  HEAD_D,
  INLET_X,
  LV101_AT,
  LV101_BLOCK_AT,
  MANWAY_X,
  PACK_X,
  PACK_Y,
  SADDLE_X,
  SHELL_R,
  SHELL_RO,
  TI_X,
  TOP_Y,
  VENT_X,
  WEIR_X,
  X_LEFT,
  X_RIGHT,
} from '@/lib/decanter/layout';
import { resultToDecanter3dState } from '@/lib/decanter/knowledge';
import { BASELINE_DECANTER_INPUT } from '@/lib/decanter/schema';
import { D101, solveDecanter } from '@/lib/decanter/solver';
import { mergeStaticParts, type MergePart } from '@/lib/three/geometryMerge';
import { LitMaterials } from '@/lib/three/litMaterials';
import { partFocus } from '@/lib/three/partFocus';
import { createGhostMaterialSet, createIndustrialMaterialSet } from '@/lib/three/pbr';
import { HandwheelValve, PressureGauge } from '@/lib/three/pipeBuilder';
import { controlValveLength, gateValveLength, getPipingMaterials } from '@/lib/three/pipingKit';
import type { StageProbeHit } from '@/lib/three/probe';
import { computeTeardownFactors } from '@/lib/three/spatialRegistry';
import {
  type ColorMode3D,
  type Decanter3dState,
  DEFAULT_OVERLAYS_3D,
  type ShellMode,
  type StageOverlays3D,
} from '@/lib/three/types';
import { useSafeDispose } from '@/lib/three/useDispose';
import { FLOW_COLORS, flowLine, shownSpeed } from '@/lib/three/flowLines';
import { FlowArrows } from './FlowArrows';
import { ControlValve, PipeLine } from './Piping';

const NO_RAYCAST = () => null;
const SEG = 40;
/** Turns a cylinder's axis from Y to X; its angle then runs front (0), floor (90°), back, top. */
const ALONG_X: [number, number, number] = [0, 0, -Math.PI / 2];
/** The cutaway opens the front from just above the floor to just past the top. */
const CUT_FROM = -1.3;
const CUT_TO = 1.05;
const LIQUID_R = SHELL_R - 0.008;
const DROPS = 110;
const DROPS_LOW = 40;

type V = [number, number, number];

function arc(r: number, from: number, to: number): MergePart {
  return {
    geometry: new THREE.CylinderGeometry(r, r, D101.ttM, SEG, 1, true, from, to - from),
    position: [0, AXIS_Y, 0],
    rotation: ALONG_X,
  };
}

/** One 2:1 ellipsoidal head: +1 on the right, -1 on the left. */
function head(side: 1 | -1): MergePart {
  const pts = Array.from({ length: 13 }, (_, i) => {
    const t = (i / 12) * (Math.PI / 2);
    return new THREE.Vector2(SHELL_RO * Math.cos(t), HEAD_D * Math.sin(t));
  });
  return { geometry: new THREE.LatheGeometry(pts, SEG), position: [side * X_RIGHT, AXIS_Y, 0], rotation: [0, 0, (-side * Math.PI) / 2] };
}

const box = (size: V, position: V, rotation?: V): MergePart => ({ geometry: new THREE.BoxGeometry(...size), position, rotation });
const rod = (r: number, len: number, position: V, rotation?: V): MergePart => ({ geometry: new THREE.CylinderGeometry(r, r, len, 16), position, rotation });
const AXIS_Z: V = [Math.PI / 2, 0, 0];

function buildGeos() {
  const flanges: MergePart[] = [
    rod(FEED_R * 2.2, 0.03, [INLET_X, TOP_Y + 0.12, 0]),
    rod(0.13, 0.03, [VENT_X, TOP_Y + 0.12, 0]),
    rod(0.3, 0.035, [MANWAY_X, TOP_Y + 0.16, 0]),
    rod(0.3, 0.035, [MANWAY_X, TOP_Y + 0.2, 0]),
  ];
  const nozzle = (r: number, x: number, h: number): MergePart => rod(r, h, [x, TOP_Y + h / 2 - 0.06, 0]);
  const saddle = (x: number): MergePart[] => {
    const shape = new THREE.Shape();
    shape.moveTo(-0.5, 0.12).lineTo(0.5, 0.12).lineTo(0.56, AXIS_Y - 0.3);
    shape.absarc(0, AXIS_Y, SHELL_RO + 0.008, -0.5, -Math.PI + 0.5, true);
    shape.lineTo(-0.56, AXIS_Y - 0.3).lineTo(-0.5, 0.12);
    const web = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false, curveSegments: 20 });
    return [
      { geometry: web, position: [x - 0.07, 0, 0], rotation: [0, Math.PI / 2, 0] },
      box([0.3, 0.05, 1.16], [x, 0.125, 0]),
    ];
  };

  // Diverter: a drop pipe into an open-ended box, with a slotted wall facing the vessel.
  const dy = FLOOR_Y + 0.72;
  const diverter: MergePart[] = [
    rod(FEED_R, TOP_Y - dy, [INLET_X, (TOP_Y + dy) / 2, 0]),
    box([0.3, 0.012, 0.74], [INLET_X, dy - 0.2, 0]),
    box([0.3, 0.012, 0.74], [INLET_X, dy + 0.14, 0]),
    box([0.012, 0.34, 0.74], [INLET_X - 0.15, dy - 0.03, 0]),
    ...Array.from({ length: 8 }, (_, i) => box([0.012, 0.34, 0.05], [INLET_X + 0.15, dy - 0.03, -0.34 + i * 0.097])),
  ];

  // Plate pack: sloping plates in a frame, so what lands slides towards the back and down.
  const plates: MergePart[] = [];
  const midX = (PACK_X[0] + PACK_X[1]) / 2;
  const rows = 9;
  for (let i = 0; i < rows; i += 1) {
    const y = PACK_Y[0] + 0.07 + (i / (rows - 1)) * (PACK_Y[1] - PACK_Y[0] - 0.14);
    plates.push(box([D101.packLengthM, 0.007, 1.62 * halfChord(y - FLOOR_Y)], [midX, y, 0], [-0.24, 0, 0]));
  }
  const frame: MergePart[] = [];
  for (const x of PACK_X) {
    const z = halfChord(PACK_Y[0] - FLOOR_Y) - 0.05;
    for (const s of [-1, 1]) frame.push(box([0.03, PACK_Y[1] - PACK_Y[0], 0.03], [x, (PACK_Y[0] + PACK_Y[1]) / 2, s * z]));
    for (const y of PACK_Y) frame.push(box([0.03, 0.03, 2 * z], [x, y, 0]));
  }

  // Weir: the vessel's own circle, cut level at the crest.
  const weirShape = new THREE.Shape();
  const crest = D101.weirM - SHELL_R;
  const a = Math.asin(crest / LIQUID_R);
  weirShape.absarc(0, 0, LIQUID_R, a, Math.PI - a, true);
  weirShape.closePath();
  const weirPlate = new THREE.ExtrudeGeometry(weirShape, { depth: 0.014, bevelEnabled: false, curveSegments: 32 });

  const [bx, , bz] = BRIDLE;
  const tapX = X_LEFT - 0.12;
  const bridle: MergePart[] = [];
  for (const h of [0.12, 1.08]) {
    bridle.push(rod(0.018, tapX - bx, [(bx + tapX) / 2, FLOOR_Y + h, bz], ALONG_X));
    bridle.push(rod(0.045, 0.03, [bx, FLOOR_Y + h + (h > 0.5 ? 0.09 : -0.09), bz]));
  }
  bridle.push(box([0.09, 1.1, 0.014], [bx, FLOOR_Y + 0.6, bz - 0.035]));
  bridle.push(rod(0.06, 0.13, [bx, FLOOR_Y + 1.26, bz]));

  const unitBar = new THREE.BoxGeometry(0.05, 1, 0.03).translate(0, 0.5, 0);
  return {
    lowerFull: mergeStaticParts([arc(SHELL_RO, 0, Math.PI)]),
    lowerCut: mergeStaticParts([arc(SHELL_RO, CUT_TO, Math.PI)]),
    upperFull: mergeStaticParts([arc(SHELL_RO, Math.PI, 2 * Math.PI)]),
    upperCut: mergeStaticParts([arc(SHELL_RO, Math.PI, 2 * Math.PI + CUT_FROM)]),
    heads: mergeStaticParts([head(1), head(-1)]),
    topNozzles: mergeStaticParts([nozzle(FEED_R * 1.15, INLET_X, 0.2), nozzle(0.07, VENT_X, 0.2), nozzle(0.24, MANWAY_X, 0.24)]),
    topFlanges: mergeStaticParts(flanges),
    vent: mergeStaticParts([
      rod(0.055, 0.14, [VENT_X, TOP_Y + 0.21, 0]),
      rod(0.036, 0.26, [VENT_X, TOP_Y + 0.4, 0]),
      rod(0.035, 0.3, [VENT_X + 0.15, TOP_Y + 0.23, 0], ALONG_X),
      rod(0.035, 0.5, [VENT_X + 0.3, TOP_Y + 0.46, 0]),
    ]),
    saddles: mergeStaticParts(SADDLE_X.flatMap(saddle)),
    plinths: mergeStaticParts(SADDLE_X.map((x) => box([0.42, 0.1, 1.3], [x, 0.05, 0]))),
    diverter: mergeStaticParts(diverter),
    plates: mergeStaticParts(plates),
    plateFrame: mergeStaticParts(frame),
    weir: mergeStaticParts([
      { geometry: weirPlate, position: [WEIR_X - 0.007, AXIS_Y, 0], rotation: [0, Math.PI / 2, 0] },
      box([0.03, 0.02, 2 * halfChord(D101.weirM) - 0.03], [WEIR_X, FLOOR_Y + D101.weirM - 0.01, 0]),
    ]),
    glycerolOutlet: mergeStaticParts([
      rod(GLYCEROL_R, 0.2, [GLYCEROL_X, FLOOR_Y - 0.02, 0]),
      rod(GLYCEROL_R * 2.3, 0.025, [GLYCEROL_X, FLOOR_Y - 0.09, 0]),
      box([0.2, 0.09, 0.01], [GLYCEROL_X, FLOOR_Y + 0.07, 0]),
      box([0.01, 0.09, 0.2], [GLYCEROL_X, FLOOR_Y + 0.07, 0]),
      rod(0.11, 0.008, [GLYCEROL_X, FLOOR_Y + 0.12, 0]),
    ]),
    biodieselOutlet: mergeStaticParts([
      rod(BIODIESEL_R, 0.2, [BOX_X, FLOOR_Y - 0.02, 0]),
      rod(BIODIESEL_R * 2.2, 0.025, [BOX_X, FLOOR_Y - 0.09, 0]),
    ]),
    bridle: mergeStaticParts(bridle),
    tiStem: mergeStaticParts([rod(0.014, 0.24, [TI_X, TOP_Y + 0.08, 0])]),
    unitBar,
    drop: new THREE.SphereGeometry(0.019, 7, 5),
  };
}
let geosCache: ReturnType<typeof buildGeos> | null = null;
const getGeos = () => (geosCache ??= buildGeos());

// ---------------------------------------------------------------------------------- liquids

/** `dense`: seen from above, the lower wall curves away from the eye, so its inside must draw too. */
function layerMaterial(color: string, opacity: number, dense = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0, transparent: true, opacity, depthWrite: false });
  if (dense) {
    m.side = THREE.DoubleSide;
    m.forceSinglePass = true;
    m.emissive.set(color);
    m.emissiveIntensity = 0.14;
  }
  return m;
}
const BIODIESEL_GOLD = new THREE.Color('#e3ab35');
const CLOUD = new THREE.Color('#efe6d2');

function buildMats() {
  const paint = new THREE.MeshStandardMaterial({ color: '#b9c0c3', roughness: 0.5, metalness: 0.3 });
  const paintCut = paint.clone();
  paintCut.side = THREE.DoubleSide;
  const solid = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0 });
  return {
    paint,
    paintCut,
    biodiesel: layerMaterial('#e8a820', 0.42),
    emulsion: layerMaterial('#efe6d2', 0.9, true),
    glycerol: layerMaterial('#6a3213', 0.93, true),
    // Looking at the band: it is centimetres thin, so it goes solid amber and the liquids beside it fade.
    bandLit: layerMaterial('#f5a524', 1, true),
    layerFaint: layerMaterial('#8b7a5c', 0.12),
    // Colour view: flat, strong tones so the split reads at a glance.
    biodieselBold: layerMaterial('#fbbf24', 0.78),
    emulsionBold: layerMaterial('#f8fafc', 0.96, true),
    glycerolBold: layerMaterial('#2563eb', 0.9, true),
    boxLiquid: layerMaterial('#e3ab35', 0.5),
    drop: new THREE.MeshStandardMaterial({ color: '#7a3414', roughness: 0.25, metalness: 0 }),
    gaugeGold: solid('#e3ab35'),
    gaugeCloud: solid('#f5efe0'),
    gaugeBrown: solid('#7a3414'),
  };
}
let matsCache: ReturnType<typeof buildMats> | null = null;
const getMats = () => (matsCache ??= buildMats());

/** Slices each side of a layer is drawn with: 4 sides of `LAYER_K` quads, plus a flat top. */
const LAYER_K = 12;
const LAYER_VERTS = (4 * LAYER_K + 1) * 6;

function emptyLayer(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LAYER_VERTS * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(LAYER_VERTS * 3), 3));
  return g;
}

/** Fills `g` with the liquid between heights h0 and h1 of the vessel, from x0 to x1. No allocations. */
function shapeLayer(g: THREE.BufferGeometry, h0: number, h1: number, x0: number, x1: number): void {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  let n = 0;
  const put = (x: number, h: number, z: number, nx: number, ny: number, nz: number) => {
    pos.setXYZ(n, x, FLOOR_Y + h, z);
    nor.setXYZ(n, nx, ny, nz);
    n += 1;
  };
  const top = Math.max(h0 + 1e-4, h1);
  const width = (h: number) => (halfChord(h) * LIQUID_R) / SHELL_R;
  // The back wall and the ends go in first and the front wall last, so a dense layer never shows its
  // own far side drawn over its near one.
  for (const face of ['back', 'ends', 'front'] as const) {
    for (let k = 0; k < LAYER_K; k += 1) {
      const a = h0 + ((top - h0) * k) / LAYER_K;
      const b = h0 + ((top - h0) * (k + 1)) / LAYER_K;
      const za = width(a);
      const zb = width(b);
      const na = (a - SHELL_R) / SHELL_R;
      const nb = (b - SHELL_R) / SHELL_R;
      const wa = za / SHELL_R;
      const wb = zb / SHELL_R;
      if (face === 'back') {
        put(x1, a, -za, 0, na, -wa); put(x0, a, -za, 0, na, -wa); put(x0, b, -zb, 0, nb, -wb);
        put(x1, a, -za, 0, na, -wa); put(x0, b, -zb, 0, nb, -wb); put(x1, b, -zb, 0, nb, -wb);
      } else if (face === 'ends') {
        put(x1, a, za, 1, 0, 0); put(x1, a, -za, 1, 0, 0); put(x1, b, -zb, 1, 0, 0);
        put(x1, a, za, 1, 0, 0); put(x1, b, -zb, 1, 0, 0); put(x1, b, zb, 1, 0, 0);
        put(x0, a, -za, -1, 0, 0); put(x0, a, za, -1, 0, 0); put(x0, b, zb, -1, 0, 0);
        put(x0, a, -za, -1, 0, 0); put(x0, b, zb, -1, 0, 0); put(x0, b, -zb, -1, 0, 0);
      } else {
        put(x0, a, za, 0, na, wa); put(x1, a, za, 0, na, wa); put(x1, b, zb, 0, nb, wb);
        put(x0, a, za, 0, na, wa); put(x1, b, zb, 0, nb, wb); put(x0, b, zb, 0, nb, wb);
      }
    }
  }
  const zt = width(top);
  put(x0, top, zt, 0, 1, 0); put(x1, top, zt, 0, 1, 0); put(x1, top, -zt, 0, 1, 0);
  put(x0, top, zt, 0, 1, 0); put(x1, top, -zt, 0, 1, 0); put(x0, top, -zt, 0, 1, 0);
  pos.needsUpdate = true;
  nor.needsUpdate = true;
}

function hash(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** The three pipes, then the way each liquid takes through the vessel: biodiesel over the weir, glycerol along the floor. */
const FLOW_LINES = [
  flowLine('feed', FEED_POINTS, FEED_R),
  flowLine('biodiesel', BIODIESEL_POINTS, BIODIESEL_R),
  flowLine('glycerol', GLYCEROL_POINTS, GLYCEROL_R),
  flowLine('light', [[X_LEFT + 0.75, FLOOR_Y + D101.weirM - 0.12, 0.3], [WEIR_X - 0.1, FLOOR_Y + D101.weirM - 0.04, 0.3]], 0.02),
  flowLine('heavy', [[X_LEFT + 0.6, FLOOR_Y + 0.09, 0.12], [GLYCEROL_X, FLOOR_Y + 0.09, 0.12]], 0.02),
];
const DESIGN_STATE = resultToDecanter3dState(solveDecanter(BASELINE_DECANTER_INPUT));

export interface GravityDecanterModelProps {
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  decanterState?: Decanter3dState;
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
}

export const GravityDecanterModel = memo(function GravityDecanterModel({
  shellMode = 'cutaway',
  colorMode = 'realistic',
  decanterState,
  overlays = DEFAULT_OVERLAYS_3D,
  dark = false,
  lowPower = false,
  preview = false,
  selectedPartId = null,
  highlightedPartId = null,
  litPartIds = null,
  onPartSelect,
  onPartHover,
}: GravityDecanterModelProps) {
  const s = decanterState ?? DESIGN_STATE;
  const mats = useMemo(() => createIndustrialMaterialSet(dark), [dark]);
  useSafeDispose(mats, (m) => m.dispose());
  const ghostMats = useMemo(() => createGhostMaterialSet(mats), [mats]);
  const lit = useMemo(() => new LitMaterials(), []);
  useSafeDispose(lit, (l) => l.dispose());
  const geos = getGeos();
  const dm = getMats();
  const kit = getPipingMaterials(dark);

  const cut = shellMode === 'cutaway';
  const glass = shellMode === 'glass';
  const showInterior = cut || glass;
  const bold = colorMode === 'composition';

  const focus = partFocus(highlightedPartId, selectedPartId, litPartIds);
  const ghosted = (id: string) => Boolean(overlays.ghost && focus.id && !focus.has(id));
  const isLit = (id: string) => Boolean(overlays.ghost && focus.has(id));
  const visibleFor = (id: string) => !overlays.isolate || !focus.id || focus.has(id);
  const pick = (id: string, m: THREE.Material): THREE.Material =>
    ghosted(id) ? ghostMats.flangeSteel : isLit(id) ? lit.of(m) : m;
  /** For the shared pipe and valve kits: one material for every part, or their own. */
  const kitMats = (id: string) => (isLit(id) ? lit.setOf(mats) : mats);
  const kitGhost = (id: string) => (ghosted(id) ? ghostMats.flangeSteel : undefined);
  const bind = (id: string, label: string) =>
    preview
      ? {}
      : {
          onClick: (e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation();
            onPartSelect?.(selectedPartId === id ? null : id, { partId: id, point: [e.point.x, e.point.y, e.point.z] });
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
  const shellMat = glass ? (ghosted('shell') ? mats.ghostAccent : mats.glassShell) : pick('shell', cut ? dm.paintCut : dm.paint);

  const layers = useMemo(() => ({ biodiesel: emptyLayer(), emulsion: emptyLayer(), glycerol: emptyLayer(), box: emptyLayer() }), []);
  useSafeDispose(layers, (l) => Object.values(l).forEach((g) => g.dispose()));

  const topRef = useRef<THREE.Group>(null);
  const diverterRef = useRef<THREE.Group>(null);
  const packRef = useRef<THREE.Group>(null);
  const weirRef = useRef<THREE.Group>(null);
  const liquidsRef = useRef<THREE.Group>(null);
  const dropsRef = useRef<THREE.InstancedMesh>(null);
  const sheetRef = useRef<THREE.Mesh>(null);
  const goldRef = useRef<THREE.Mesh>(null);
  const cloudRef = useRef<THREE.Mesh>(null);
  const brownRef = useRef<THREE.Mesh>(null);
  const live = useRef({ inter: s.interfaceM, top: s.bandTopM, bottom: s.bandBottomM, cloud: 0, explode: overlays.explode, t: 0 });
  const scratch = useMemo(() => new THREE.Object3D(), []);
  const dropCount = lowPower ? DROPS_LOW : DROPS;

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const L = live.current;
    L.t += dt;
    const near = 1 - Math.exp(-dt / 0.9);
    L.top += (s.bandTopM - L.top) * near;
    L.bottom += (s.bandBottomM - L.bottom) * near;
    // Milky once the product is well past its limit.
    L.cloud += (Math.min(1, s.glycerolInBiodieselPct / 3) - L.cloud) * near;
    L.explode = THREE.MathUtils.damp(L.explode, overlays.explode, 8, dt);
    const { u1, u2, u3 } = computeTeardownFactors(L.explode);
    const T = DECANTER_TEARDOWN;
    if (topRef.current) topRef.current.position.y = T.topLift * u1;
    if (diverterRef.current) diverterRef.current.position.y = T.diverterLift * u1;
    if (packRef.current) packRef.current.position.y = T.packLift * u2;
    if (weirRef.current) weirRef.current.position.y = T.weirLift * u3;

    // Reshape the layers only while a level is really moving.
    // What was drawn is kept on the geometry, so fresh geometry is always filled.
    const drawn = layers.emulsion.userData as { top?: number; bottom?: number };
    const fresh = drawn.top === undefined || drawn.bottom === undefined;
    if (fresh || Math.abs(L.top - drawn.top!) > 4e-4 || Math.abs(L.bottom - drawn.bottom!) > 4e-4) {
      const x0 = X_LEFT + 0.005;
      const x1 = WEIR_X - 0.01;
      shapeLayer(layers.glycerol, 0.012, Math.max(0.013, L.bottom), x0, x1);
      shapeLayer(layers.emulsion, Math.max(0.013, L.bottom), L.top, x0, x1);
      shapeLayer(layers.biodiesel, L.top, D101.weirM + 0.008, x0, x1);
      if (fresh) shapeLayer(layers.box, 0.012, BOX_LEVEL_M, WEIR_X + 0.012, X_RIGHT - 0.005);
      drawn.top = L.top;
      drawn.bottom = L.bottom;
      const bar = (m: THREE.Mesh | null, a: number, b: number) => {
        if (!m) return;
        m.position.y = FLOOR_Y + a;
        m.scale.y = Math.max(0.001, b - a);
      };
      bar(brownRef.current, 0.06, Math.max(0.061, L.bottom));
      bar(cloudRef.current, Math.max(0.061, L.bottom), Math.max(0.062, L.top));
      bar(goldRef.current, Math.max(0.062, L.top), D101.weirM);
    }
    dm.boxLiquid.color.copy(BIODIESEL_GOLD).lerp(CLOUD, L.cloud);
    dm.boxLiquid.opacity = 0.5 + 0.4 * L.cloud;
    if (sheetRef.current) sheetRef.current.scale.z = 0.94 + 0.05 * Math.sin(L.t * 5);

    // Glycerol drops drift with the flow and fall. Those the solver says are missed ride over the weir.
    const drops = dropsRef.current;
    if (drops && drops.visible) {
      const drift = 0.05 + 0.035 * s.lightFeedM3h;
      const fall = 0.02 + 0.035 * Math.min(2.4, s.medianSettleMmS);
      const missed = Math.min(0.9, Math.sqrt(s.missedShare));
      const start = INLET_X + 0.2;
      const run = WEIR_X - start + 0.05;
      const ceiling = D101.weirM - 0.03;
      const room = Math.max(0.02, ceiling - L.top);
      const cycle = run / drift;
      for (let i = 0; i < dropCount; i += 1) {
        const age = (hash(i, 1) * cycle + L.t) % cycle;
        const x = start + age * drift;
        const rides = hash(i, 2) < missed;
        const from = L.top + room * (0.35 + 0.65 * hash(i, 3));
        const h = rides ? from + 0.02 * Math.sin(L.t + i) : from - age * fall * (0.6 + 0.8 * hash(i, 4));
        const landed = h <= L.top + 0.005;
        const z = (hash(i, 5) * 2 - 1) * (halfChord(Math.max(0.05, h)) - 0.06);
        scratch.position.set(x, FLOOR_Y + Math.min(ceiling, h), z);
        scratch.scale.setScalar(landed ? 0 : rides ? 0.55 : 0.6 + 0.9 * hash(i, 4));
        scratch.updateMatrix();
        drops.setMatrixAt(i, scratch.matrix);
      }
      drops.instanceMatrix.needsUpdate = true;
    }
  });

  const layerMat = (kind: 'biodiesel' | 'emulsion' | 'glycerol') => {
    if (isLit('emulsion_band')) return kind === 'emulsion' ? dm.bandLit : dm.layerFaint;
    return bold ? dm[`${kind}Bold`] : dm[kind];
  };
  const readLv = useMemo(() => () => s.valveOpeningPct, [s.valveOpeningPct]);
  const gate = (pos: V, dir: V) => <HandwheelValve position={pos} flowDir={dir} pipeRadius={GLYCEROL_R} mats={ghosted('lv101') ? ghostMats : mats} />;
  const pipesJoined = overlays.explode < 0.02;
  const blocked = s.plateFoulingPct > 40;
  const lineY = FLOOR_Y;

  return (
    <group name="d101">
      <mesh geometry={geos.plinths} material={kit.concrete} receiveShadow />
      <group visible={visibleFor('saddles')} {...bind('saddles', 'Support Saddles')}>
        <mesh geometry={geos.saddles} material={pick('saddles', kit.structure)} castShadow />
      </group>

      <group visible={visibleFor('shell')} {...bind('shell', 'D-101 · Gravity Decanter')}>
        <mesh geometry={cut ? geos.lowerCut : geos.lowerFull} material={shellMat} castShadow={!glass} receiveShadow />
        <mesh geometry={geos.heads} material={shellMat} castShadow={!glass} />
      </group>
      <group ref={topRef}>
        <group visible={visibleFor('shell')} {...bind('shell', 'D-101 · Top Shell')}>
          <mesh geometry={cut ? geos.upperCut : geos.upperFull} material={shellMat} castShadow={!glass} />
          <mesh geometry={geos.topNozzles} material={pick('shell', dm.paint)} />
          <mesh geometry={geos.topFlanges} material={pick('shell', mats.flangeSteel)} />
        </group>
        <group visible={visibleFor('vent')} {...bind('vent', 'PSV-101 · Vent and Nitrogen Blanket')}>
          <mesh geometry={geos.vent} material={pick('vent', mats.valveRed)} />
        </group>
        <group visible={visibleFor('ti101')} {...bind('ti101', 'TI-101 · Feed Temperature')}>
          <mesh geometry={geos.tiStem} material={pick('ti101', mats.stainlessShell)} />
          <PressureGauge
            position={[TI_X, TOP_Y + 0.24, 0]}
            label="TI-101"
            unit="°C"
            fraction={s.tempC / 100}
            radius={0.075}
            ghosted={ghosted('ti101')}
            mats={ghosted('ti101') ? ghostMats : kitMats('ti101')}
          />
        </group>
      </group>

      <group visible={showInterior}>
        <group ref={diverterRef} visible={visibleFor('inlet_diverter')} {...bind('inlet_diverter', 'Inlet Diverter')}>
          <mesh geometry={geos.diverter} material={pick('inlet_diverter', mats.stainlessShell)} />
        </group>
        <group ref={packRef} visible={visibleFor('plate_pack')} {...bind('plate_pack', 'Coalescing Plate Pack')}>
          <mesh geometry={geos.plates} material={pick('plate_pack', blocked ? mats.gasketDark : mats.stainlessMachinedRim)} />
          <mesh geometry={geos.plateFrame} material={pick('plate_pack', mats.carbonSteelDark)} />
          {/* A tap between two plates still means the pack, not the shell behind it. */}
          <mesh position={[(PACK_X[0] + PACK_X[1]) / 2, (PACK_Y[0] + PACK_Y[1]) / 2 + 0.05, 0]} visible={false}>
            <boxGeometry args={[D101.packLengthM, PACK_Y[1] - PACK_Y[0] - 0.1, 0.95]} />
          </mesh>
        </group>
        <group ref={weirRef} visible={visibleFor('weir')} {...bind('weir', 'Overflow Weir')}>
          <mesh geometry={geos.weir} material={pick('weir', mats.stainlessShell)} />
        </group>

        {/* See-through layers draw in a fixed order, so they never swap and flicker as the camera turns. */}
        <group ref={liquidsRef} userData={{ noBatch: true }}>
          <mesh geometry={layers.glycerol} material={layerMat('glycerol')} renderOrder={1} frustumCulled={false} raycast={NO_RAYCAST} />
          <group visible={visibleFor('emulsion_band')} {...bind('emulsion_band', 'Interface and Emulsion Band')}>
            <mesh geometry={layers.emulsion} material={layerMat('emulsion')} renderOrder={2} frustumCulled={false} raycast={NO_RAYCAST} />
            {/* The band can be 2 cm thin: a steady, unseen strip makes it easy to tap. */}
            <mesh position={[(X_LEFT + WEIR_X) / 2, lineY + (s.bandTopM + s.bandBottomM) / 2, 0]} visible={false}>
              <boxGeometry args={[D101.settlingLengthM - 0.1, Math.max(0.09, s.bandTopM - s.bandBottomM), 1.15]} />
            </mesh>
          </group>
          <mesh geometry={layers.biodiesel} material={layerMat('biodiesel')} renderOrder={3} frustumCulled={false} raycast={NO_RAYCAST} />
          <group visible={visibleFor('biodiesel_outlet')}>
            <mesh geometry={layers.box} material={isLit('emulsion_band') ? dm.layerFaint : dm.boxLiquid} renderOrder={3} frustumCulled={false} raycast={NO_RAYCAST} />
            <mesh
              ref={sheetRef}
              position={[WEIR_X + 0.035, FLOOR_Y + (D101.weirM + BOX_LEVEL_M) / 2, 0]}
              material={dm.boxLiquid}
              renderOrder={4}
              visible={pipesJoined}
              raycast={NO_RAYCAST}
            >
              <boxGeometry args={[0.02, D101.weirM - BOX_LEVEL_M + 0.02, 2 * halfChord(D101.weirM) - 0.08]} />
            </mesh>
          </group>
          <instancedMesh
            key={dropCount}
            ref={dropsRef}
            args={[geos.drop, dm.drop, dropCount]}
            visible={overlays.flowPath && pipesJoined}
            frustumCulled={false}
            raycast={NO_RAYCAST}
          />
        </group>
      </group>

      <group visible={visibleFor('glycerol_outlet')} {...bind('glycerol_outlet', 'Glycerol Outlet')}>
        <mesh geometry={geos.glycerolOutlet} material={pick('glycerol_outlet', mats.stainlessShell)} />
      </group>
      <group visible={visibleFor('biodiesel_outlet')} {...bind('biodiesel_outlet', 'Biodiesel Outlet')}>
        <mesh geometry={geos.biodieselOutlet} material={pick('biodiesel_outlet', mats.stainlessShell)} />
        <PipeLine
          spec={{ points: BIODIESEL_POINTS, radius: BIODIESEL_R, service: 'flammable', label: 'BIODIESEL  3"', labelSide: [0, 0, 1] }}
          mats={kitMats('biodiesel_outlet')}
          dark={dark}
          ghost={kitGhost('biodiesel_outlet')}
        />
      </group>

      <group visible={visibleFor('lt101')} {...bind('lt101', 'LT-101 · Interface Gauge')}>
        <mesh geometry={geos.bridle} material={pick('lt101', mats.stainlessShell)} />
        {(
          [
            [brownRef, dm.gaugeBrown],
            [cloudRef, dm.gaugeCloud],
            [goldRef, dm.gaugeGold],
          ] as const
        ).map(([ref, m], i) => (
          <mesh key={i} ref={ref} geometry={geos.unitBar} material={pick('lt101', m)} position={[BRIDLE[0], FLOOR_Y, BRIDLE[2]]} userData={{ noBatch: true }} />
        ))}
      </group>

      <group visible={visibleFor('lv101')} {...bind('lv101', 'LV-101 · Glycerol Level Valve')}>
        <PipeLine
          spec={{ points: GLYCEROL_POINTS, radius: GLYCEROL_R, service: 'flammable', label: 'GLYCEROL  2"', labelSide: [0, 0, 1] }}
          mats={kitMats('lv101')}
          dark={dark}
          ghost={kitGhost('lv101')}
          inline={[
            { at: LV101_BLOCK_AT, length: gateValveLength(GLYCEROL_R), render: gate },
            {
              at: LV101_AT,
              length: controlValveLength(GLYCEROL_R),
              render: (pos, dir) => (
                <ControlValve
                  position={pos}
                  flowDir={dir}
                  pipeRadius={GLYCEROL_R}
                  openingPct={s.valveOpeningPct}
                  readOpening={readLv}
                  mats={kitMats('lv101')}
                  dark={dark}
                  ghost={kitGhost('lv101')}
                />
              ),
            },
          ]}
        />
      </group>

      {/* The feed line is bolted to the top shell, so it leaves the picture while the lid is lifted. */}
      <group visible={pipesJoined && visibleFor('inlet_diverter')}>
        <PipeLine
          spec={{ points: FEED_POINTS, radius: FEED_R, service: 'flammable', label: 'CRUDE FEED  3"', labelSide: [0, 0, 1] }}
          mats={mats}
          dark={dark}
          ghost={overlays.ghost && focus.id ? ghostMats.flangeSteel : undefined}
        />
      </group>
      <FlowArrows
        lines={FLOW_LINES}
        on={overlays.flowPath && pipesJoined && !overlays.isolate && !(overlays.ghost && focus.id)}
        spacing={0.6}
        read={(n, out) => {
          const { id, radius } = FLOW_LINES[n];
          const m3h = id === 'feed' ? s.feedM3h : id === 'biodiesel' || id === 'light' ? s.biodieselM3h : s.glycerolM3h;
          // The vessel is far wider than its pipes: the liquids creep through it.
          out.speed = id === 'light' || id === 'heavy' ? Math.min(0.3, 0.04 * m3h) : shownSpeed(m3h / 3600, radius);
          out.color = id === 'feed' ? FLOW_COLORS.warm : id === 'biodiesel' || id === 'light' ? '#facc15' : '#b45309';
        }}
      />
    </group>
  );
});
