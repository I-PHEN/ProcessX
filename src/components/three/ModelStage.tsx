'use client';

/**
 * ModelStage — locked 60 FPS procedural 3D equipment stage.
 *
 * Features:
 * - RoomEnvironment PMREM studio reflections + ACES Filmic tone mapping
 * - Dynamic PCFSoftShadowMap (1024px) tracking the camera orbit target + baked ContactShadows
 * - Smooth cubic-smoothstep CameraRig for engineering camera presets
 * - Direct click-to-inspect & hover identification on 3D hardware assemblies (zero pin clutter)
 */

import {
  Component,
  type ComponentRef,
  type ReactNode,
  type RefObject,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, PerformanceMonitor } from '@react-three/drei';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';
import { createSoftShadowTexture, createStudioFloorMaps } from '@/lib/three/pbr';
import { loadBakedStudioEnvironment, studioEnvironmentFor } from '@/lib/three/studioEnvironment';
import { wholePartPull } from '@/lib/three/partFit';
import {
  computeCameraPoseFromTarget,
  getDistillationPrimaryTags,
  type SpatialTarget,
} from '@/lib/three/spatialRegistry';
import {
  DEFAULT_OVERLAYS_3D,
  type CameraPreset,
  type ColorMode3D,
  type Cstr3dState,
  type Flash3dState,
  type Decanter3dState,
  type Pump3dState,
  type Distill3dState,
  type HeatExchanger3dState,
  type ModelEntry,
  type PlantBay3dState,
  type ShellMode,
  type StageOverlays3D,
  type StageLabel3D,
} from '@/lib/three/types';
import { CentrifugalPumpModel } from './models/CentrifugalPump';
import { FlashDrumModel } from './models/FlashDrum';
import { GravityDecanterModel } from './models/GravityDecanter';
import { SteamBoilerModel } from './models/SteamBoiler';
import type { Boiler3dState } from '@/lib/boiler/state3d';
import { GasCompressorModel } from './models/GasCompressor';
import type { Compressor3dState } from '@/lib/compressor/state3d';
import { CstrReactorModel } from './models/CstrReactor';
import { DistillationColumnModel } from './models/DistillationColumn';
import { PlantBayModel } from './models/PlantBay';
import { PowerStationModel } from './models/power/PowerStation';
import { PowerLabModel } from './models/power/PowerLabModel';
import type { PowerLive } from '@/lib/power/live';
import { ShellAndTubeModel } from './models/ShellAndTube';
import {
  type ProbePin,
  type ProbeStageEvent,
  type ProbeVolume,
  probeVolumeHit,
  type StageProbeHit,
} from '@/lib/three/probe';
import { ProbePins } from './ProbePins';
import { ChemicalParticles } from './ChemicalParticles';
import { StageLabels } from './StageLabels';
import type { ChemicalTrack } from '@/lib/three/chemicalParticles';
import { FramePacer, frameTimeMs, isHalfRate, paceDpr, type PaceLevel } from '@/lib/three/framePace';
import { type AskPartBubble, PartMarker, PidTagsOverlay } from './PartMarker';
import { StageLoader } from './StageLoader';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  buildIndustrialHall,
  HALL_PALETTE_DARK,
  HALL_PALETTE_LIGHT,
  SITE_PALETTE_DARK,
  SITE_PALETTE_LIGHT,
} from '@/lib/three/industrialHall';
import { DAY_SKY, NIGHT_SKY, SiteSky } from './SiteSky';
import {
  createCameraGuardSignal,
  StageCameraGuard,
  type CameraGuardSignal,
  type HallBounds,
} from './StageCameraGuard';
import { StaticBatching } from './StaticBatching';

const LazyGltfStageModel = lazy(() => import('./GltfStageModel'));

type OrbitHandle = ComponentRef<typeof OrbitControls>;

function useStageTheme() {
  const read = () => {
    if (typeof window === 'undefined') {
      return { canvas: '#DCE3EC', inkSoft: '#334155', bandLine: '#BFC9D6', ink: '#0F172A', dark: false };
    }
    const cs = getComputedStyle(document.documentElement);
    const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
    return {
      canvas: v('--fs-canvas', '#DCE3EC'),
      ink: v('--fs-ink', '#0F172A'),
      inkSoft: v('--fs-ink-soft', '#334155'),
      bandLine: v('--fs-band-line', '#BFC9D6'),
      dark: document.documentElement.classList.contains('dark'),
    };
  };
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setTheme(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return theme;
}

// Start fetching the baked studio environment as soon as the 3D code loads, before any canvas.
if (typeof window !== 'undefined') void loadBakedStudioEnvironment();
const NO_RAYCAST = () => null;
const noopSubscribe = () => () => {};
const readPerfParam = () =>
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('perf') === '1';

/**
 * Opt-in zero-allocation ?perf=1 diagnostic sampler: writes live FPS, p95 delta ms,
 * draw calls, and shader program count to an opaque DOM node every 350ms.
 * Skips tab-resume gaps (>1 s) but keeps slow frames, so a struggling device reports honestly.
 */
function StagePerfSampler({ hudRef }: { hudRef: RefObject<HTMLDivElement | null> }) {
  const gl = useThree((s) => s.gl);
  const bufRef = useRef(new Float32Array(20));
  const sortedRef = useRef(new Float32Array(20));
  const idxRef = useRef(0);
  const filledRef = useRef(0);
  const lastEmitRef = useRef(0);
  const peakRef = useRef({ calls: 0, tris: 0 });

  useFrame((_, delta) => {
    // Renderer counters hold the previous frame (shadow passes only run every few frames, so the
    // budget script reads the peak over each window rather than one frame).
    const peak = peakRef.current;
    peak.calls = Math.max(peak.calls, gl.info.render.calls);
    peak.tris = Math.max(peak.tris, gl.info.render.triangles);
    // Skip tab-resume and screenshot gaps, but keep genuinely slow frames: they are the point.
    if (delta > 1) return;
    const dtMs = Math.max(0.1, delta * 1000);
    const buf = bufRef.current;
    buf[idxRef.current] = dtMs;
    idxRef.current = (idxRef.current + 1) % 20;
    if (filledRef.current < 20) filledRef.current += 1;

    const now = performance.now();
    if (now - lastEmitRef.current < 350 || filledRef.current < 6) return;
    lastEmitRef.current = now;

    const n = filledRef.current;
    const sorted = sortedRef.current;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = buf[i];
      sorted[i] = v;
      sum += v;
    }
    // Insertion sort on <= 20 floats (zero heap allocations)
    for (let i = 1; i < n; i++) {
      const key = sorted[i];
      let j = i - 1;
      while (j >= 0 && sorted[j] > key) {
        sorted[j + 1] = sorted[j];
        j -= 1;
      }
      sorted[j + 1] = key;
    }

    const meanMs = sum / n;
    const p95Ms = sorted[Math.min(n - 1, Math.floor(n * 0.95))];
    const fps = Math.round(1000 / Math.max(1, meanMs));
    const calls = gl.info.render.calls;
    const programs = gl.info.programs?.length ?? 0;

    const el = hudRef.current;
    if (el) {
      el.textContent = `PERF ${fps} FPS · p95 ${p95Ms.toFixed(1)}ms · DC ${calls} · PROG ${programs}`;
      // Machine-readable copy for scripts/perf-budget.mjs.
      el.dataset.perf = JSON.stringify({
        fps,
        p95Ms: Math.round(p95Ms * 10) / 10,
        peakCalls: peak.calls,
        peakTriangles: peak.tris,
        programs,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
      });
    }
    peak.calls = 0;
    peak.tris = 0;
  });

  return null;
}

function StudioEnvironment({ dark, ownSky = false }: { dark: boolean; ownSky?: boolean }) {
  const get = useThree((s) => s.get);

  useLayoutEffect(() => {
    const { gl, scene } = get();
    // Every stage stands in the open-air plant yard, so reflections stay subdued at night
    // and steel reads as lit by the floodlight masts rather than by an indoor room.
    scene.environmentIntensity = ownSky ? 0.5 : dark ? 0.72 : 0.62;
    let cancelled = false;
    // Baked once (see studioEnvironment.ts); the shader warm-up waits for it, so nothing is drawn
    // or compiled without it.
    void studioEnvironmentFor(gl).then((env) => {
      if (!cancelled) scene.environment = env;
    });
    return () => {
      cancelled = true;
    };
  }, [get, dark, ownSky]);

  // Outdoors the fog is the sky's horizon colour, so the concrete fades into the distance.
  const bgHex = ownSky ? '#0b1020' : (dark ? NIGHT_SKY : DAY_SKY).horizon;
  return (
    <>
      <color attach="background" args={[bgHex]} />
      <fog attach="fog" args={ownSky ? [bgHex, 46, 130] : [bgHex, 26, 88]} />
    </>
  );
}

const HALL_FLOOR_SIZE = 160;
const PLANT_BACK_WALL_Z = -12.0;
const PLANT_HALL_HALF_WIDTH = 22;
/**
 * Both the connected plant and every unit lab stand in the same open-air yard: no back wall and
 * no side walls, only the light masts and the pipe rack (which the lens collides with). The limits
 * sit just in front of the far skyline (its nearest tank is at z ≈ -32), so orbiting behind any
 * unit keeps its distance; past them the eye rises into the open sky rather than being pulled in.
 */
const PLANT_HALL: HallBounds = {
  minEyeY: 0.15,
  backWallZ: -30,
  halfWidthX: 40,
  frontZ: 60,
  maxEyeY: 45,
};
/** The power station: right round it, out over the river as far as the city's own bank, and looking anywhere between. */
const POWER_HALL: HallBounds = {
  minEyeY: 0.3, backWallZ: -25.5, halfWidthX: 42, frontZ: 58, maxEyeY: 34,
  reach: { min: [-20, 0.3, -32], max: [20, 12, 12] },
};
/** Hall meshes the camera guard should ignore (lamp lenses, floor paint). */
const NO_COLLIDE = { noCollide: true };

/** Unit-Ops High-Bay floor, raised containment skid pad, safety perimeter, and architectural backdrop. */
function PilotBayEnvironment({
  dark,
  preview = false,
  plantMode = false,
  bollards = true,
  hallRef,
}: {
  dark: boolean;
  preview?: boolean;
  plantMode?: boolean;
  /** Off for machines wider than the pad the posts guard. */
  bollards?: boolean;
  hallRef?: RefObject<THREE.Group | null>;
}) {
  const floorTex = useMemo(() => createStudioFloorMaps(dark), [dark]);
  const softShadowTex = useMemo(() => createSoftShadowTexture(), []);
  const padColor = dark ? '#202834' : '#A9B8CB';
  const safetyYellow = '#eab308';

  const padCenterX = plantMode ? 0 : 0.35;
  const padW = plantMode ? 17.6 : 5.6;
  const padD = plantMode ? 4.4 : 2.5;
  const halfW = padW / 2;
  const halfD = padD / 2;

  const hall = useMemo(
    () =>
      buildIndustrialHall(
        plantMode
          ? {
              wallZ: PLANT_BACK_WALL_Z,
              halfWidth: PLANT_HALL_HALF_WIDTH,
              eaveY: 11,
              frontZ: 18,
              pad: { cx: padCenterX, halfW, halfD },
              bollards: false,
              rackZ: PLANT_BACK_WALL_Z + 2.8,
              openAir: true,
            }
          : {
              wallZ: PLANT_BACK_WALL_Z,
              halfWidth: PLANT_HALL_HALF_WIDTH,
              eaveY: 11,
              frontZ: 18,
              pad: { cx: padCenterX, halfW, halfD },
              bollards,
              rackZ: PLANT_BACK_WALL_Z + 2.8,
              openAir: true,
            },
        dark ? HALL_PALETTE_DARK : HALL_PALETTE_LIGHT,
        dark ? SITE_PALETTE_DARK : SITE_PALETTE_LIGHT,
      ),
    [plantMode, bollards, dark, padCenterX, halfW, halfD],
  );
  // Walkway paint carries its colour per vertex, so it draws with the steel's shader.
  const paintGeo = useMemo(() => {
    const g = hall.paint;
    const c = new THREE.Color(dark ? '#A8821A' : '#C9A12A');
    const n = g.getAttribute('position').count;
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 1) rgb.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    return g;
  }, [hall, dark]);
  const padBorderGeo = useMemo(() => {
    const strips = [
      new THREE.BoxGeometry(padW, 0.004, 0.05).translate(padCenterX, 0.002, halfD - 0.025),
      new THREE.BoxGeometry(padW, 0.004, 0.05).translate(padCenterX, 0.002, -halfD + 0.025),
      new THREE.BoxGeometry(0.05, 0.004, padD - 0.1).translate(padCenterX - halfW + 0.025, 0.002, 0),
      new THREE.BoxGeometry(0.05, 0.004, padD - 0.1).translate(padCenterX + halfW - 0.025, 0.002, 0),
    ];
    const merged = mergeGeometries(strips, false);
    strips.forEach((g) => g.dispose());
    return merged;
  }, [padW, padD, padCenterX, halfW, halfD]);
  useEffect(
    () => () => {
      hall.solids.dispose();
      hall.glow.dispose();
      hall.paint.dispose();
      hall.pools?.dispose();
    },
    [hall],
  );
  useEffect(() => () => padBorderGeo.dispose(), [padBorderGeo]);

  return (
    <group>
      {/* Main unit-ops bay concrete floor below skid */}
      <mesh position={[0, -0.052, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow raycast={NO_RAYCAST}>
        {/* Wide enough that its edge always sits deep in the fog: the hall never ends in a void. */}
        <planeGeometry args={[HALL_FLOOR_SIZE, HALL_FLOOR_SIZE]} />
        <meshStandardMaterial
          map={floorTex.map}
          roughness={dark ? 0.88 : 0.9}
          metalness={0.04}
        />
      </mesh>

      {/* Unified concrete containment skid pad (top surface flush at y = 0.000) */}
      <mesh position={[padCenterX, -0.025, 0]} receiveShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[padW, 0.05, padD]} />
        <meshStandardMaterial color={padColor} roughness={0.78} metalness={0.08} />
      </mesh>

      {/* Zero-pass grounded soft shadow quad across preview & lab (replaces expensive ContactShadows FBO) */}
      <mesh position={[padCenterX, 0.0025, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
        <planeGeometry args={[plantMode ? 18.6 : 6.2, plantMode ? 5.4 : 3.2]} />
        <meshBasicMaterial
          map={softShadowTex}
          transparent
          opacity={dark ? (preview ? 0.5 : 0.42) : preview ? 0.34 : 0.28}
          depthWrite={false}
        />
      </mesh>

      {/* Yellow safety border on the pad edge: four strips, one draw call. */}
      <mesh geometry={padBorderGeo} raycast={NO_RAYCAST}>
        <meshStandardMaterial color={safetyYellow} roughness={0.55} metalness={0.05} />
      </mesh>

      {/* Both the connected plant and unit labs stand in the same open-air yard under the sky. */}
      <SiteSky colors={dark ? NIGHT_SKY : DAY_SKY} />
      {dark && hall.pools && (
        <mesh geometry={hall.pools} position={[0, 0.006, 0]} renderOrder={1} raycast={NO_RAYCAST} userData={NO_COLLIDE}>
          <meshBasicMaterial
            vertexColors
            transparent
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
            fog={false}
            opacity={0.22}
          />
        </mesh>
      )}

      {/* Open-air pipe rack, light masts, bollards, far skyline and walkway paint: 3 draw calls. */}
      <group ref={hallRef}>
        <mesh geometry={hall.solids} raycast={NO_RAYCAST}>
          {/* Lambert, not PBR: the hall fills most of the screen, so its per-pixel cost matters most. */}
          <meshLambertMaterial vertexColors />
        </mesh>
        <mesh geometry={hall.glow} raycast={NO_RAYCAST} userData={NO_COLLIDE}>
          {/* Outdoors the lamps and beacons shine through the haze rather than fading into it, and
              carry their own colours (red beacons, far silhouettes). */}
          <meshBasicMaterial
            vertexColors
            color="#FFFFFF"
            toneMapped={false}
            fog={false}
          />
        </mesh>
        <mesh geometry={paintGeo} raycast={NO_RAYCAST} userData={NO_COLLIDE}>
          {/* Its colour rides in the vertices so it shares the steel's shader (one less to compile). */}
          <meshLambertMaterial
            vertexColors
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
      </group>
    </group>
  );
}

/** Static Key + Rim studio lights with fitted fixed shadow frustum (zero per-frame projection matrix churn). */
function StudioLights({
  dark = false,
  castShadows = true,
  plantMode = false,
  powerMode = false,
}: {
  dark?: boolean;
  castShadows?: boolean;
  plantMode?: boolean;
  powerMode?: boolean;
}) {
  const night = dark;
  return (
    <>
      {/* At night outdoors: a cool sky fill and a warm key from the floodlight masts. */}
      <hemisphereLight
        args={
          night
            ? [0xa9bbe6, 0x4a4238, 0.74]
            : [dark ? 0xffffff : 0xf4f8fc, dark ? 0x9aa4b0 : 0x4f5d70, dark ? 0.82 : 0.48]
        }
      />
      <directionalLight
        position={[5.5, 9.5, 6.2]}
        intensity={night ? 1.7 : dark ? 1.58 : 1.28}
        color={night ? '#ffe7c8' : dark ? '#ffffff' : '#fffaf0'}
        castShadow={castShadows}
        shadow-mapSize={plantMode && castShadows ? [1024, 1024] : [512, 512]}
        shadow-camera-left={powerMode ? -16 : plantMode ? -10 : -3.4}
        shadow-camera-right={powerMode ? 16 : plantMode ? 10 : 3.8}
        shadow-camera-top={powerMode ? 11 : plantMode ? 8 : 6.4}
        shadow-camera-bottom={powerMode ? -6 : plantMode ? -1 : -0.4}
        shadow-camera-near={1}
        shadow-camera-far={plantMode ? 36 : 24}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
        shadow-radius={2}
      />
      <directionalLight
        position={[-6, 4.5, -5.5]}
        intensity={night ? 0.8 : dark ? 0.65 : 0.38}
        color={night ? '#9fb6ff' : '#dcecff'}
      />
    </>
  );
}

/** Space (px) the HUD and panels cover on each edge of the canvas in a lab arena. */
interface FrameInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Presets were authored for a 1440×900 laptop with the workbench open, so the free area they
 * were framed for is about 1056×708 px (aspect 1.49, 79% of the height).
 */
const DESIGN_FREE_ASPECT = 1.49;
const DESIGN_FREE_HEIGHT_FRACTION = 0.787;
const MAX_FIT_FACTOR = 2.6;
/** How far past the widest preset a student may zoom out. */
const MAX_ZOOM_OUT_OF_PRESETS = 2;

/** What stands above the bottom bar: the part being looked at, or the taller Prove card. */
export type DockCard = 'part' | 'prove';

function arenaFrameInsets(
  width: number,
  height: number,
  drawerOffsetPx: number,
  inspectorOpen = false,
  storyFrame = false,
  dockCard: DockCard | null = null,
): FrameInsets {
  // A story hides every bar; only the subtitles need room.
  if (storyFrame) return { top: 28, right: 0, bottom: 110, left: 0 };
  if (width < 768) {
    // Phones: header + toolbar on top, part chips + Gibbs bar (or workbench / compact inspector sheet) at the bottom.
    const sheetOpen = drawerOffsetPx > 0;
    return {
      top: width < 640 ? 144 : 112,
      right: 0,
      bottom: sheetOpen
        ? Math.round(height * 0.55)
        : dockCard === 'prove'
          ? Math.round(height * 0.52)
          : inspectorOpen || dockCard
            ? Math.round(height * 0.34)
            : 104,
      left: 0,
    };
  }
  return { top: 104, right: drawerOffsetPx > 0 ? drawerOffsetPx + 12 : 0, bottom: dockCard === 'prove' ? 330 : dockCard ? 200 : 88, left: 0 };
}

/**
 * How much further the camera must sit so the unit fits the free area of this screen.
 * contentAspect = width / height of what the presets frame (a column is tall, an exchanger wide).
 */
function arenaFitFactor(
  width: number,
  height: number,
  insets: FrameInsets,
  contentAspect: number,
): number {
  if (width <= 0 || height <= 0) return 1;
  const freeW = Math.max(1, width - insets.left - insets.right);
  const freeH = Math.max(1, height - insets.top - insets.bottom);
  const limit = Math.min(contentAspect, DESIGN_FREE_ASPECT);
  const aspect = freeW / freeH;
  const byWidth = aspect < limit ? Math.pow(limit / aspect, 0.85) : 1;
  const heightFraction = freeH / height;
  const byHeight =
    heightFraction < DESIGN_FREE_HEIGHT_FRACTION
      ? Math.pow(DESIGN_FREE_HEIGHT_FRACTION / heightFraction, 0.85)
      : 1;
  return Math.min(MAX_FIT_FACTOR, Math.max(1, byWidth, byHeight));
}

const PORTRAIT_MAX_AXIS_ANGLE = (20 * Math.PI) / 180;

/** Rotates the camera about the vertical through the target so it sits within maxAngle of the axis. */
function swingTowardAxis(
  pos: THREE.Vector3,
  target: THREE.Vector3,
  axis: 'x' | 'z',
  maxAngle: number,
): THREE.Vector3 {
  const off = pos.clone().sub(target);
  const horiz = Math.hypot(off.x, off.z);
  if (horiz < 1e-6) return pos.clone();
  const along = axis === 'z' ? off.z : off.x;
  const across = axis === 'z' ? off.x : off.z;
  const phi = Math.atan2(across, along);
  const base = Math.abs(phi) <= Math.PI / 2 ? 0 : Math.PI;
  let d = phi - base;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const clamped = Math.max(-maxAngle, Math.min(maxAngle, d));
  if (clamped === d) return pos.clone();
  const next = base + clamped;
  const nAlong = horiz * Math.cos(next);
  const nAcross = horiz * Math.sin(next);
  return new THREE.Vector3(
    target.x + (axis === 'z' ? nAcross : nAlong),
    pos.y,
    target.z + (axis === 'z' ? nAlong : nAcross),
  );
}

/** Keeps the optical centre in the middle of the area the HUD and panels leave free. */
function CameraViewportOffset({
  preview,
  drawerOffsetPx,
  insets,
}: {
  preview: boolean;
  drawerOffsetPx: number;
  insets: FrameInsets | null;
}) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);

  useLayoutEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    if (!preview && insets && size.width > 0 && size.height > 0) {
      const dx = Math.round(((insets.right - insets.left) / 2) * 0.9);
      const dy = Math.round(((insets.bottom - insets.top) / 2) * 0.9);
      if (dx !== 0 || dy !== 0) {
        camera.setViewOffset(size.width, size.height, dx, dy, size.width, size.height);
      } else {
        camera.clearViewOffset();
      }
    } else if (!preview && drawerOffsetPx > 0 && size.width >= 768 && size.height > 0) {
      camera.setViewOffset(
        size.width,
        size.height,
        Math.round(drawerOffsetPx * 0.44),
        0,
        size.width,
        size.height,
      );
    } else {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height, preview, drawerOffsetPx, insets]);

  return null;
}

/**
 * Camera pose at a continuous position along a list of presets (0 = first preset). Each preset
 * holds for a short stretch on either side so a story card can sit still in front of its unit.
 */
function poseAlongPresets(
  list: CameraPreset[],
  progress: number,
  out: { pos: THREE.Vector3; target: THREE.Vector3; fov: number },
): void {
  const last = list.length - 1;
  const p = Math.min(Math.max(progress, 0), last);
  const i = Math.min(Math.floor(p), Math.max(0, last - 1));
  const a = list[i];
  const b = list[Math.min(i + 1, last)];
  const raw = Math.min(Math.max((p - i - 0.18) / 0.64, 0), 1);
  const e = raw * raw * (3 - 2 * raw);
  out.pos.set(...a.position).lerp(new THREE.Vector3(...b.position), e);
  out.target.set(...a.target).lerp(new THREE.Vector3(...b.target), e);
  out.fov = (a.fov ?? 36) + ((b.fov ?? 36) - (a.fov ?? 36)) * e;
}

/** Smooth cubic-smoothstep camera preset & spatial target tween that yields on user input. */
function CameraRig({
  presets,
  activePresetId,
  focusTarget,
  useTargetCamera = false,
  focusNonce = 0,
  cinemaMode = false,
  snapKey = 'default',
  fitFactor = 1,
  portraitAxis = null,
  portraitMaxAngle = PORTRAIT_MAX_AXIS_ANGLE,
  progressRef,
  controlsRef,
  guardSignalRef,
  onUserInteract,
}: {
  guardSignalRef: React.MutableRefObject<CameraGuardSignal>;
  /** When it holds a number, the camera follows that position along the presets. */
  progressRef?: React.RefObject<number | null>;
  fitFactor?: number;
  /** On a tall screen, swing the view toward this long horizontal axis so the unit fits. */
  portraitAxis?: 'x' | 'z' | null;
  portraitMaxAngle?: number;
  presets?: CameraPreset[];
  activePresetId?: string;
  focusTarget?: SpatialTarget | null;
  useTargetCamera?: boolean;
  focusNonce?: number;
  cinemaMode?: boolean;
  snapKey?: string;
  controlsRef: React.RefObject<OrbitHandle | null>;
  onUserInteract: () => void;
}) {
  const get = useThree((s) => s.get);
  const tweenRef = useRef<{
    startMs: number;
    durMs: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromFov: number;
    toFov: number;
  } | null>(null);

  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const onStart = () => {
      tweenRef.current = null;
      onUserInteract();
    };
    ctrl.addEventListener('start', onStart);
    return () => ctrl.removeEventListener('start', onStart);
  }, [controlsRef, onUserInteract]);

  const appliedInitialRef = useRef<string | null>(null);
  const lastSnapKeyRef = useRef<string | null>(null);
  const fitFactorRef = useRef(fitFactor);
  const appliedFitRef = useRef(fitFactor);
  const portraitAxisRef = useRef(portraitAxis);
  const portraitMaxAngleRef = useRef(portraitMaxAngle);
  // Layout effects run before the passive effect that frames the preset, so a new screen shape
  // and a new preset land in the same framing pass.
  useLayoutEffect(() => {
    portraitAxisRef.current = portraitAxis;
    portraitMaxAngleRef.current = portraitMaxAngle;
    fitFactorRef.current = fitFactor;
  }, [portraitAxis, portraitMaxAngle, fitFactor]);
  const presetsRef = useRef(presets);
  const focusTargetRef = useRef(focusTarget);
  const useTargetCameraRef = useRef(useTargetCamera);
  useEffect(() => {
    presetsRef.current = presets;
  }, [presets]);
  useEffect(() => {
    focusTargetRef.current = focusTarget;
  }, [focusTarget]);
  useEffect(() => {
    useTargetCameraRef.current = useTargetCamera;
  }, [useTargetCamera]);

  useEffect(() => {
    const activeTarget = useTargetCameraRef.current ? focusTargetRef.current : null;
    let toPos: THREE.Vector3;
    let toTarget: THREE.Vector3;
    let toFov: number;
    let durMs = 1100;
    let appliedKey = '';
    let swing = true;

    if (activeTarget) {
      const pose = computeCameraPoseFromTarget(activeTarget);
      toPos = new THREE.Vector3(...pose.position);
      toTarget = new THREE.Vector3(...pose.target);
      toFov = pose.fov * (cinemaMode ? 0.86 : 1.0);
      durMs = 900;
      appliedKey = `target:${activeTarget.id}`;
    } else {
      const list = presetsRef.current;
      if (!list || list.length === 0) return;
      const targetPreset = list.find((p) => p.id === activePresetId) ?? list[0];
      if (!targetPreset) return;
      const progress = progressRef?.current;
      if (typeof progress === 'number') {
        // Scroll-driven: the frame loop follows the scroll; only the first pose is set here.
        if (appliedInitialRef.current !== null && lastSnapKeyRef.current === snapKey) return;
        const pose = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 36 };
        poseAlongPresets(list, progress, pose);
        toPos = pose.pos;
        toTarget = pose.target;
        toFov = pose.fov * (cinemaMode ? 0.86 : 1.0);
      } else {
        toPos = new THREE.Vector3(...targetPreset.position);
        toTarget = new THREE.Vector3(...targetPreset.target);
        toFov = (targetPreset.fov ?? 36) * (cinemaMode ? 0.86 : 1.0);
      }
      appliedKey = targetPreset.id;
      swing = targetPreset.portraitSwing !== false;
    }

    // Tall screens: look more along a long unit's axis so its length fits the narrow width.
    const axis = portraitAxisRef.current;
    if (axis && swing) {
      toPos = swingTowardAxis(toPos, toTarget, axis, portraitMaxAngleRef.current);
    }

    // Pull back along the same line of sight so the unit fits this screen's free area.
    const fit = fitFactorRef.current;
    if (fit !== 1) {
      toPos = toTarget.clone().add(toPos.clone().sub(toTarget).multiplyScalar(fit));
    }
    appliedFitRef.current = fit;

    const { camera, size } = get();
    if (focusTargetRef.current && size.width < 768) {
      const pull = wholePartPull(toPos, toTarget, toFov, size.width / size.height, focusTargetRef.current);
      toPos = toTarget.clone().add(toPos.clone().sub(toTarget).multiplyScalar(pull));
    }
    const ctrl = controlsRef.current;
    const reduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    const modeSwitched = lastSnapKeyRef.current !== snapKey;
    lastSnapKeyRef.current = snapKey;

    // First mount or route mode switch snaps directly without disorienting swoop
    if (appliedInitialRef.current === null || modeSwitched || reduced) {
      appliedInitialRef.current = appliedKey;
      camera.position.copy(toPos);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = toFov;
        camera.updateProjectionMatrix();
      }
      if (ctrl) {
        ctrl.target.copy(toTarget);
        ctrl.update();
      }
      tweenRef.current = null;
      guardSignalRef.current.reset = true;
      return;
    }

    appliedInitialRef.current = appliedKey;
    tweenRef.current = {
      startMs: frameTimeMs(),
      durMs,
      fromPos: camera.position.clone(),
      toPos,
      fromTarget: ctrl ? ctrl.target.clone() : new THREE.Vector3(),
      toTarget,
      fromFov: camera instanceof THREE.PerspectiveCamera ? camera.fov : 36,
      toFov,
    };
  }, [activePresetId, focusNonce, cinemaMode, snapKey, portraitAxis, get, controlsRef, guardSignalRef, progressRef]);

  // When the free area changes (workbench opened, phone rotated), dolly along the current
  // line of sight instead of snapping back to the preset, so a student's own orbit is kept.
  useEffect(() => {
    if (appliedInitialRef.current === null) return;
    const prev = appliedFitRef.current;
    if (Math.abs(prev - fitFactor) < 0.01) return;
    appliedFitRef.current = fitFactor;
    const { camera } = get();
    const ctrl = controlsRef.current;
    const target = ctrl ? ctrl.target.clone() : new THREE.Vector3();
    const tw = tweenRef.current;
    const basePos = tw ? tw.toPos.clone() : camera.position.clone();
    const baseTarget = tw ? tw.toTarget.clone() : target;
    const toPos = baseTarget.clone().add(basePos.sub(baseTarget).multiplyScalar(fitFactor / prev));
    const fov = camera instanceof THREE.PerspectiveCamera ? camera.fov : 36;
    tweenRef.current = {
      startMs: frameTimeMs(),
      durMs: 700,
      fromPos: camera.position.clone(),
      toPos,
      fromTarget: target,
      toTarget: baseTarget,
      fromFov: fov,
      toFov: tw ? tw.toFov : fov,
    };
  }, [fitFactor, get, controlsRef]);

  const followRef = useRef({ pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 36 });

  useFrame((_, delta) => {
    const progress = progressRef?.current;
    const list = presetsRef.current;
    if (
      typeof progress === 'number' &&
      list &&
      list.length > 0 &&
      !useTargetCameraRef.current &&
      appliedInitialRef.current !== null
    ) {
      tweenRef.current = null;
      // The scroll owns the camera here, so the collision guard stands aside until it lets go.
      guardSignalRef.current.busy = true;
      const pose = followRef.current;
      poseAlongPresets(list, progress, pose);
      const fit = fitFactorRef.current;
      if (fit !== 1) pose.pos.sub(pose.target).multiplyScalar(fit).add(pose.target);
      const { camera } = get();
      const ctrl = controlsRef.current;
      // Ease toward the scroll position so wheel steps and trackpad flicks glide instead of jump.
      const k = 1 - Math.exp(-Math.min(delta, 0.1) * 6);
      camera.position.lerp(pose.pos, k);
      if (ctrl) {
        ctrl.target.lerp(pose.target, k);
        ctrl.update();
      }
      if (camera instanceof THREE.PerspectiveCamera) {
        const toFov = pose.fov * (cinemaMode ? 0.86 : 1.0);
        if (Math.abs(camera.fov - toFov) > 1e-3) {
          camera.fov += (toFov - camera.fov) * k;
          camera.updateProjectionMatrix();
        }
      }
      return;
    }

    const tw = tweenRef.current;
    const signal = guardSignalRef.current;
    if (!tw) {
      if (signal.busy) {
        // A glide just ended or was cut short by the student: the guard starts from here.
        signal.busy = false;
        signal.reset = true;
      }
      return;
    }
    signal.busy = true;
    const { camera } = get();
    const ctrl = controlsRef.current;
    const u = Math.min(1, Math.max(0, frameTimeMs() - tw.startMs) / tw.durMs);
    const e = u * u * (3 - 2 * u);

    camera.position.lerpVectors(tw.fromPos, tw.toPos, e);
    if (ctrl) {
      ctrl.target.lerpVectors(tw.fromTarget, tw.toTarget, e);
      ctrl.update();
    }
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = tw.fromFov + (tw.toFov - tw.fromFov) * e;
      camera.updateProjectionMatrix();
    }

    if (u >= 1) tweenRef.current = null;
  });

  return null;
}

/** When the camera last moved (performance.now ms), shared by the stage's frame-pacing helpers. */
interface CameraMotion {
  lastMoveMs: number;
}

/** A camera that moved within this window counts as moving (ms). */
const CAMERA_SETTLE_MS = 260;

const cameraMoving = (motion: CameraMotion, now = performance.now()) => now - motion.lastMoveMs < CAMERA_SETTLE_MS;

/** Notes every camera move the controls make (drags, wheel, damping glide, auto-rotate). */
/**
 * Pauses pointer picking while the student drags the camera. react-three-fiber ray-tests every
 * interactive part on each pointer move to drive hover; mid-drag that work is wasted and was a
 * large share of the long frames while panning the plant. Picking pauses only once a drag has
 * moved the camera, so a plain click on a part (no camera change) still selects it.
 */
function PausePickingWhileDragging() {
  const controls = useThree((s) => s.controls) as unknown as {
    addEventListener?: (type: 'start' | 'change' | 'end', fn: () => void) => void;
    removeEventListener?: (type: 'start' | 'change' | 'end', fn: () => void) => void;
  } | null;
  const setEvents = useThree((s) => s.setEvents);
  useEffect(() => {
    if (!controls?.addEventListener) return;
    let dragging = false;
    let paused = false;
    const onStart = () => {
      dragging = true;
    };
    const onChange = () => {
      if (!dragging || paused) return;
      paused = true;
      setEvents({ enabled: false });
    };
    const onEnd = () => {
      dragging = false;
      if (!paused) return;
      paused = false;
      setEvents({ enabled: true });
    };
    controls.addEventListener('start', onStart);
    controls.addEventListener('change', onChange);
    controls.addEventListener('end', onEnd);
    return () => {
      controls.removeEventListener?.('start', onStart);
      controls.removeEventListener?.('change', onChange);
      controls.removeEventListener?.('end', onEnd);
      if (paused) setEvents({ enabled: true });
    };
  }, [controls, setEvents]);
  return null;
}

function CameraMotionTracker({ motionRef }: { motionRef: React.MutableRefObject<CameraMotion> }) {
  const controls = useThree((s) => s.controls) as unknown as {
    addEventListener?: (type: 'change', fn: () => void) => void;
    removeEventListener?: (type: 'change', fn: () => void) => void;
  } | null;
  useEffect(() => {
    if (!controls?.addEventListener) return;
    const onChange = () => {
      motionRef.current.lastMoveMs = performance.now();
    };
    controls.addEventListener('change', onChange);
    return () => controls.removeEventListener?.('change', onChange);
  }, [controls, motionRef]);
  return null;
}

/**
 * The lights and most of the plant never move, so shadows are redrawn at about 15 Hz instead of
 * every frame. Moving parts (impellers, valves) still cast live-looking shadows.
 *
 * The light is fixed in the world, so moving the camera never changes a shadow. While the student
 * orbits or zooms the redraw is held back (at most once a second), so every frame of the move costs
 * the same and the motion stays even instead of hitching on every fourth frame.
 */
function ShadowThrottle({ enabled, motionRef }: { enabled: boolean; motionRef: React.MutableRefObject<CameraMotion> }) {
  const gl = useThree((s) => s.gl);
  const frameRef = useRef(0);
  const lastDrawMs = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl, enabled]);
  useFrame(() => {
    if (!enabled) return;
    frameRef.current = (frameRef.current + 1) % 4;
    if (frameRef.current !== 0) return;
    const now = performance.now();
    if (cameraMoving(motionRef.current, now) && now - lastDrawMs.current < 1000) return;
    lastDrawMs.current = now;
    gl.shadowMap.needsUpdate = true;
  });
  return null;
}

/** Lab arenas: frames presets for the free area of the screen; the home page passes no aspect. */
function FramedCamera({
  preview,
  drawerOffsetPx,
  storyFrame = false,
  inspectorOpen = false,
  dockCard = null,
  frameContentAspect,
  frameLongAxis,
  frameAxisMaxDeg = 20,
  ...rig
}: {
  frameAxisMaxDeg?: number;
  preview: boolean;
  drawerOffsetPx: number;
  storyFrame?: boolean;
  inspectorOpen?: boolean;
  dockCard?: DockCard | null;
  frameContentAspect?: number;
  frameLongAxis?: 'x' | 'z';
  presets?: CameraPreset[];
  activePresetId?: string;
  focusTarget?: SpatialTarget | null;
  useTargetCamera?: boolean;
  focusNonce?: number;
  cinemaMode?: boolean;
  snapKey?: string;
  progressRef?: React.RefObject<number | null>;
  controlsRef: React.RefObject<OrbitHandle | null>;
  guardSignalRef: React.MutableRefObject<CameraGuardSignal>;
  onUserInteract: () => void;
}) {
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const framed = Boolean(frameContentAspect) && !preview;
  const insets = useMemo(
    () => (framed ? arenaFrameInsets(width, height, drawerOffsetPx, inspectorOpen, storyFrame, dockCard) : null),
    [framed, width, height, drawerOffsetPx, inspectorOpen, dockCard, storyFrame],
  );
  const freeAspect = insets
    ? (width - insets.left - insets.right) / Math.max(1, height - insets.top - insets.bottom)
    : 1;
  // A long unit seen along its axis on a tall screen frames like a squarer one.
  const portraitAxis = insets && frameLongAxis && freeAspect < 0.9 ? frameLongAxis : null;
  const contentAspect = portraitAxis ? Math.min(frameContentAspect ?? 1, 1.3) : frameContentAspect;
  const fitFactor =
    insets && contentAspect
      ? Math.round(arenaFitFactor(width, height, insets, contentAspect) * 100) / 100
      : 1;

  // Zooming out stops a little past the widest preset on this screen, so the unit never shrinks
  // to a speck in the fog. Without presets the stage default applies.
  const { presets, controlsRef } = rig;
  const presetReach = useMemo(() => {
    if (!presets || presets.length === 0) return 0;
    return Math.max(
      ...presets.map((p) =>
        Math.hypot(p.position[0] - p.target[0], p.position[1] - p.target[1], p.position[2] - p.target[2]),
      ),
    );
  }, [presets]);
  // Also on the home page (preview): its overview of the whole two-row site stands further back
  // than the fixed cap, which would otherwise pull it in.
  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl || presetReach <= 0) return;
    ctrl.maxDistance = presetReach * fitFactor * MAX_ZOOM_OUT_OF_PRESETS;
  }, [controlsRef, preview, presetReach, fitFactor]);

  return (
    <>
      <CameraRig
        {...rig}
        fitFactor={fitFactor}
        portraitAxis={portraitAxis}
        portraitMaxAngle={(frameAxisMaxDeg * Math.PI) / 180}
      />
      <CameraViewportOffset preview={preview} drawerOffsetPx={drawerOffsetPx} insets={insets} />
    </>
  );
}

/**
 * Compiles every shader of the scene off the main thread (KHR_parallel_shader_compile) before the
 * first frame is drawn. Without it the first render links 20 to 30 programs synchronously, which
 * on Windows (ANGLE to Direct3D) freezes the page for a second or more right after it opens.
 * The poster or loader stays up meanwhile; a timeout keeps a stuck driver from hiding the stage.
 */
/**
 * New shader programs per step of a gentle warm-up. Each costs the driver ~60 ms on a cold laptop,
 * so a step holds the page for about a quarter of a second at most.
 */
const GENTLE_PROGRAMS_PER_STEP = 4;
/** A gentle warm-up holds off while the visitor scrolls: until this long without input... */
const GENTLE_QUIET_MS = 250;
/** ...but never for longer than this in all, so the live 3D does arrive for a non-stop scroller. */
const GENTLE_MAX_HOLD_MS = 6_000;

/** One object for each distinct way of drawing (material, object kind, geometry features). */
function shaderRepresentatives(scene: THREE.Scene): THREE.Object3D[] {
  const reps = new Map<string, THREE.Object3D>();
  scene.traverseVisible((o) => {
    const r = o as THREE.Mesh & { instanceColor?: unknown };
    if (!r.material || !r.geometry) return;
    const g = r.geometry;
    const mats = Array.isArray(r.material) ? r.material : [r.material];
    const key = [
      mats.map((m) => m.uuid).join(','),
      o.type,
      r.instanceColor ? 'ic' : '',
      g.attributes.tangent ? 't' : '',
      g.attributes.color ? 'c' : '',
      Object.keys(g.morphAttributes ?? {}).length ? 'm' : '',
    ].join('|');
    if (!reps.has(key)) reps.set(key, o);
  });
  return [...reps.values()];
}

/**
 * Compiles what the first frame draws a few programs at a time, letting the page draw in
 * between, instead of all at once. Chrome stops giving a page frames (and scroll input) while the
 * driver compiles a WebGL context's shaders, so the all-at-once warm-up froze the home page for
 * about two seconds just as a first-time visitor started to scroll. Steps also wait while the
 * visitor is scrolling (up to GENTLE_MAX_HOLD_MS in all): the chapter videos carry the tour then.
 */
async function gentleWarm(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  isCancelled: () => boolean,
): Promise<void> {
  let lastInput = -Infinity;
  const onInput = () => {
    lastInput = performance.now();
  };
  const events = ['wheel', 'scroll', 'touchmove', 'keydown'] as const;
  events.forEach((e) => window.addEventListener(e, onInput, { capture: true, passive: true }));
  const holdUntil = performance.now() + GENTLE_MAX_HOLD_MS;
  const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
  const nextFrame = () => new Promise<void>((r) => window.requestAnimationFrame(() => r()));
  try {
    const reps = shaderRepresentatives(scene);
    let i = 0;
    while (i < reps.length) {
      if (isCancelled()) return;
      while (performance.now() - lastInput < GENTLE_QUIET_MS && performance.now() < holdUntil) await sleep(80);
      const before = gl.info.programs?.length ?? 0;
      const step = new THREE.Scene();
      while (i < reps.length && (gl.info.programs?.length ?? 0) - before < GENTLE_PROGRAMS_PER_STEP) {
        const stand = reps[i++].clone(false);
        stand.visible = true;
        const one = new THREE.Scene();
        one.add(stand);
        // three compiles the first scene's objects as the last scene would light and fog them.
        gl.compile(one, camera, scene);
        step.add(stand);
      }
      await gl.compileAsync(step, camera, scene).catch(() => {});
      step.clear();
      // The renderer reads each program's uniform and attribute tables (one driver round trip per
      // entry) the first time it draws with it; read them now, a step at a time, rather than all
      // in the first frame, which otherwise took most of a second.
      for (const program of (gl.info.programs ?? []).slice(before)) {
        program.getUniforms();
        program.getAttributes();
      }
      await nextFrame();
    }
  } finally {
    events.forEach((e) => window.removeEventListener(e, onInput, true));
  }
}

function ShaderWarmup({ onWarm, gentle = false }: { onWarm: () => void; gentle?: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const get = useThree((s) => s.get);
  useEffect(() => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onWarm();
    };
    const safety = window.setTimeout(finish, gentle ? 6_000 + GENTLE_MAX_HOLD_MS + 6_000 : 6_000);
    let start = 0;
    let cancelled = false;
    // The environment map is part of every material's shader, so compile only once it is in place.
    void studioEnvironmentFor(gl).then((env) => {
      if (cancelled) return;
      if (!scene.environment) scene.environment = env;
      // Let lazily mounted children commit first, so they are compiled too.
      start = window.setTimeout(warm, 0);
    });
    const warm = () => {
      // Run every frame callback once (no time passes, nothing is drawn), so what the models switch
      // on per frame (overlays, liquids, instance colours, the static batches) is in place and gets
      // compiled here. Otherwise the first frame compiles it on the spot and stalls (a quarter of a
      // second per shader on a cold Windows laptop). Callbacks with a positive priority draw the
      // frame themselves, so they are left out.
      const state = get();
      for (const sub of state.internal.subscribers) {
        if (sub.priority > 0) continue;
        try {
          sub.ref.current(sub.store.getState(), 0, undefined);
        } catch {
          /* a callback that needs a drawn frame first simply runs on the first real frame */
        }
      }
      scene.updateMatrixWorld();
      if (gentle) {
        // A step at a time, then one ordinary pass for anything the steps' sampling missed (only a
        // couple of programs, so a short hold).
        void gentleWarm(gl, scene, camera, () => cancelled)
          .then(() => (cancelled ? undefined : compileVisible()))
          .then(finish, finish);
        return;
      }
      compileVisible().then(finish, finish);
    };
    const compileVisible = (): Promise<unknown> => {
      // three.js compiles hidden objects too; set them aside for the moment so only what the first
      // frame draws is compiled (hidden views compile when first shown, as before).
      const hidden: Array<[THREE.Object3D, THREE.Object3D, number]> = [];
      const collect = (o: THREE.Object3D) => {
        o.children.forEach((child, i) => {
          if (!child.visible) hidden.push([child, o, i]);
          else collect(child);
        });
      };
      collect(scene);
      for (let i = hidden.length - 1; i >= 0; i -= 1) hidden[i][1].children.splice(hidden[i][2], 1);
      try {
        // The compile itself runs synchronously here; only the wait for the driver is async.
        return gl.compileAsync(scene, camera);
      } finally {
        for (const [child, parent, index] of hidden) parent.children.splice(index, 0, child);
      }
    };
    return () => {
      cancelled = true;
      window.clearTimeout(safety);
      window.clearTimeout(start);
    };
  }, [gl, scene, camera, get, onWarm, gentle]);
  return null;
}

/**
 * The home page tour opens units as it goes (V-102's cutaway, its flash mist), and the warm-up only
 * compiles what the first frame draws. Once the stage is showing and the page is idle, compile the
 * hidden parts the tour will show (marked `userData.precompile`) in the background, so no chapter
 * stalls on a shader mid-scroll (a quarter of a second on a phone). Stand-ins sharing their
 * geometry and material go in a scratch scene, lit by the real one, so nothing is moved or shown.
 */
function IdleShaderPrecompile() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    let idle = 0;
    const run = () => {
      const scratch = new THREE.Scene();
      scene.traverse((o) => {
        if (!o.userData.precompile) return;
        const stand = o.clone(false);
        stand.visible = true;
        stand.position.set(0, 0, 0);
        scratch.add(stand);
      });
      if (scratch.children.length === 0) return;
      // three compiles the first scene's objects as the last scene would light and fog them.
      void gl
        .compileAsync(scratch, camera, scene)
        .catch(() => {})
        .finally(() => scratch.clear());
    };
    const start = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(run, { timeout: 2_000 });
      else run();
    }, 1_200);
    return () => {
      window.clearTimeout(start);
      if (idle && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle);
    };
  }, [gl, scene, camera]);
  return null;
}

/** Never drawn: readies the ghosts and the part's dot above, so a first tap on a part does not stall. */
function TapShaders() {
  return (
    <>
      {[THREE.FrontSide, THREE.DoubleSide].map((side) => (
        <mesh key={side} visible={false} userData={{ precompile: true }}>
          <boxGeometry args={[0.01, 0.01, 0.01]} />
          <meshLambertMaterial transparent opacity={0.2} depthWrite={false} side={side} />
        </mesh>
      ))}
      <mesh visible={false} userData={{ precompile: true }}>
        <sphereGeometry args={[0.01, 10, 8]} />
        <meshBasicMaterial depthTest={false} />
      </mesh>
    </>
  );
}

/**
 * Keeps a phone's frames even: see `framePace.ts`. At half rate the frame callbacks (camera, animation) still run on every
 * refresh; only the draw, which is nearly all of a frame's cost, waits for its turn.
 */
function FrameGovernor({ level, onLevel }: { level: PaceLevel; onLevel: (level: PaceLevel) => void }) {
  const pacer = useMemo(() => new FramePacer(), []);
  const last = useRef(0);
  // Another machine on the stage may be lighter, so each one starts afresh.
  useEffect(() => onLevel(pacer.level), [onLevel, pacer]);
  useFrame(() => {
    const now = frameTimeMs();
    const delta = (now - last.current) / 1000;
    last.current = now;
    if (delta > 0 && pacer.push(delta)) onLevel(pacer.level);
  });
  return isHalfRate(level) ? <HalfRateRenderer /> : null;
}

/** Draws no sooner than this after the last draw: every other refresh at 60 Hz, with some slack. */
const HALF_RATE_MIN_MS = 1000 / 30 - 4;

/** Takes over drawing (a positive priority stops r3f's own draw) and draws at most 30 times a second, by the screen's clock. */
function HalfRateRenderer() {
  const last = useRef(-Infinity);
  const width = useRef(0);
  useFrame((state) => {
    const now = frameTimeMs();
    // A canvas that has just changed size is empty until it is drawn, so that frame does not wait.
    const resized = width.current !== state.gl.domElement.width;
    if (!resized && now - last.current < HALF_RATE_MIN_MS) return;
    width.current = state.gl.domElement.width;
    last.current = now;
    state.gl.render(state.scene, state.camera);
  }, 1);
  return null;
}

/** `?speed=1` on any page with the 3D: what this very phone draws, for a tester to read out or photograph. */
function SpeedReadout({ level }: { level: PaceLevel }) {
  const gl = useThree((s) => s.gl);
  const box = useRef<HTMLDivElement | null>(null);
  const meter = useRef({ from: 0, drawn: 0, lastDraw: 0, frame: 0, gaps: [] as number[] });
  useEffect(() => {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:8px;top:45%;z-index:99;padding:4px 8px;border-radius:8px;background:#000c;color:#fff;font:12px/1.4 monospace;pointer-events:none;white-space:pre';
    document.body.append(el);
    box.current = el;
    return () => el.remove();
  }, []);
  useFrame(() => {
    const m = meter.current;
    const now = frameTimeMs();
    if (gl.info.render.frame !== m.frame) {
      m.frame = gl.info.render.frame;
      if (m.lastDraw) m.gaps.push(now - m.lastDraw);
      m.lastDraw = now;
      m.drawn += 1;
    }
    if (now - m.from < 1000 || !box.current) return;
    const worst = Math.round(Math.max(0, ...m.gaps));
    box.current.textContent = `${Math.round((m.drawn * 1000) / (now - m.from))} drawn a second\nlongest gap ${worst} ms\nstep ${level} of 3 · ${gl.domElement.width}x${gl.domElement.height}`;
    Object.assign(m, { from: now, drawn: 0, gaps: [] });
  });
  return null;
}

function SceneReadyNotifier({
  readyToSignal = true,
  onReady,
}: {
  readyToSignal?: boolean;
  onReady: () => void;
}) {
  const framesRef = useRef(0);
  const firedRef = useRef(false);

  useFrame(() => {
    if (firedRef.current || !readyToSignal) return;
    framesRef.current += 1;
    if (framesRef.current >= 1) {
      firedRef.current = true;
      onReady();
    }
  });

  return null;
}

export interface ModelStageProps {
  model: ModelEntry;
  /** legacy boolean cutaway fallback (used if shellMode is omitted) */
  cutaway?: boolean;
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  distillState?: Distill3dState;
  hxState?: HeatExchanger3dState;
  cstrState?: Cstr3dState;
  pumpState?: Pump3dState;
  flashState?: Flash3dState;
  decanterState?: Decanter3dState;
  boilerState?: Boiler3dState;
  compressorState?: Compressor3dState;
  plantState?: PlantBay3dState;
  /** The power station's live object, written in place by its page and read every frame. */
  powerLive?: PowerLive;
  /** The solved machine, for the turbine, generator and cooling tower labs. */
  labResult?: unknown;
  overlays?: StageOverlays3D;
  trayExtractEnabled?: boolean;
  lowPower?: boolean;
  preview?: boolean;
  paused?: boolean;
  hideDefaultLoader?: boolean;
  onReady?: () => void;
  cameraPresets?: CameraPreset[];
  activePresetId?: string;
  focusNonce?: number;
  selectedPartId?: string | null;
  highlightedPartId?: string | null;
  /** The set a bar button lights together, while its part is selected. */
  litPartIds?: readonly string[] | null;
  onPartSelect?: (partId: string | null) => void;
  /** Spatial probe: clicks drop pins instead of selecting parts. */
  probeMode?: boolean;
  probePins?: ProbePin[];
  onProbeEvent?: (ev: ProbeStageEvent) => void;
  /** Vessel volume used when a probe click lands in open space inside a cutaway. */
  probeVolume?: ProbeVolume;
  /** Live-value labels pinned by a director step. */
  stageLabels?: StageLabel3D[];
  /** Chemical particle tracks for this step; null or omitted shows none. */
  chemicalTracks?: ChemicalTrack[] | null;
  onPlantFocusUnit?: (unit: 'overview' | 'r100' | 'e100' | 't101') => void;
  focusTarget?: SpatialTarget | null;
  useTargetCamera?: boolean;
  spatialTargets?: SpatialTarget[];
  /** "Ask Gibbs about this part", floating at the part in view. */
  askPart?: AskPartBubble | null;
  /** A card stands above the bar, so the machine is framed higher. */
  dockCard?: DockCard | null;
  /** initial turntable — defaults false when presets are active */
  spin?: boolean;
  /** Desktop side drawer width in px to optically center camera in free viewport */
  drawerOffsetPx?: number;
  /** Shifts camera framing upward on mobile when the compact bottom inspector is open */
  inspectorOpen?: boolean;
  /** A story is being watched: frame the machine in the space the hidden bars leave. */
  storyFrame?: boolean;
  /** Full-stage unobstructed Cinema view (tightens FOV without changing 1:1 mesh scale) */
  cinemaMode?: boolean;
  /**
   * Home page story: a continuous position along `cameraPresets` (0 = first preset), updated on
   * scroll. While it holds a number the camera follows it instead of tweening between presets.
   */
  cameraProgressRef?: React.RefObject<number | null>;
  /**
   * Lab arenas: width / height of what the presets frame. Turns on HUD-aware framing so the unit
   * sits in the free area on every screen shape. Omit for the home page story.
   */
  frameContentAspect?: number;
  /** Long horizontal axis of the unit, if any (an exchanger lies along z, the plant along x). */
  frameLongAxis?: 'x' | 'z';
  /** Largest angle (deg) from that axis a tall screen may look from; smaller = more end-on. */
  frameAxisMaxDeg?: number;
}

interface StageCanvasErrorBoundaryProps {
  dark: boolean;
  onError?: () => void;
  onRetry: () => void;
  children: ReactNode;
}

interface StageCanvasErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class StageCanvasErrorBoundary extends Component<
  StageCanvasErrorBoundaryProps,
  StageCanvasErrorBoundaryState
> {
  state: StageCanvasErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): StageCanvasErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'WebGL 3D context could not be initialized.',
    };
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onRetry();
  };

  render() {
    if (this.state.hasError) {
      const { dark } = this.props;
      return (
        <div
          className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center"
          style={{
            background: dark ? '#131A24' : '#DCE3EC',
            color: dark ? '#F1F5F9' : '#0F172A',
          }}
          role="alert"
        >
          <p className="font-mono text-xs font-bold tracking-[0.12em] uppercase">
            3D WebGL Stage Unavailable
          </p>
          <p
            className="max-w-sm text-xs leading-relaxed"
            style={{ color: dark ? '#94A3B8' : '#334155' }}
          >
            WebGL failed to initialize on this browser or graphics context ({this.state.message}).
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="focus-ring rounded-full border px-4 py-1.5 font-mono text-[11px] font-bold tracking-wider transition-colors"
            style={{
              borderColor: dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.25)',
              backgroundColor: dark ? 'rgba(30, 41, 59, 0.8)' : 'rgba(255, 255, 255, 0.85)',
              color: dark ? '#F8FAFC' : '#0F172A',
            }}
          >
            Retry 3D Stage
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

/** Hands the R3F store getter to DOM-level handlers (used by the probe fallback ray). */
function ThreeStateBridge({
  stateRef,
}: {
  stateRef: React.MutableRefObject<(() => { camera: THREE.Camera; gl: THREE.WebGLRenderer }) | null>;
}) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    stateRef.current = get;
    // ?perf=1 only: let the budget script inspect what is drawn.
    if (readPerfParam()) (window as unknown as { __processxStage?: unknown }).__processxStage = get;
  }, [get, stateRef]);
  return null;
}

export default function ModelStage({
  model,
  cutaway = false,
  shellMode,
  colorMode = 'realistic',
  distillState,
  hxState,
  cstrState,
  pumpState,
  flashState,
  decanterState,
  boilerState,
  compressorState,
  plantState,
  powerLive,
  labResult,
  overlays = DEFAULT_OVERLAYS_3D,
  trayExtractEnabled = true,
  lowPower,
  preview = false,
  paused = false,
  hideDefaultLoader = false,
  onReady,
  cameraPresets,
  activePresetId,
  focusNonce = 0,
  selectedPartId = null,
  highlightedPartId = null,
  litPartIds = null,
  onPartSelect,
  probeMode = false,
  probePins,
  onProbeEvent,
  probeVolume,
  stageLabels,
  chemicalTracks,
  onPlantFocusUnit,
  focusTarget = null,
  useTargetCamera = false,
  spatialTargets,
  askPart = null,
  dockCard = null,
  spin = false,
  drawerOffsetPx = 0,
  storyFrame = false,
  inspectorOpen = false,
  cinemaMode = false,
  cameraProgressRef,
  frameContentAspect,
  frameLongAxis,
  frameAxisMaxDeg,
}: ModelStageProps) {
  const siteTheme = useStageTheme();
  const isPower = model.component === 'power-station';
  // The power station is always night, whatever the site's theme.
  const theme = useMemo(() => (isPower ? { ...siteTheme, dark: true } : siteTheme), [isPower, siteTheme]);
  const { isConstrained, isLowEndMobile } = useDeviceGraphicsProfile();
  const effectiveLowPower = lowPower ?? isConstrained;
  // Constrained devices that cannot hold every display refresh drop to a steady 30 fps,
  // and budget phones still missing 40 ms frames step down resolution once to stay smooth.
  const [pace, setPace] = useState<PaceLevel>(0);
  const [showSpeed] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('speed'));
  const effectiveShell: ShellMode = shellMode ?? (cutaway ? 'cutaway' : 'assembled');
  const [stoppedInPreview, setStoppedInPreview] = useState(false);
  const effectiveSpin = spin && !(preview && stoppedInPreview);
  const [hoveredPart, setHoveredPart] = useState<{ id: string; label: string } | null>(null);
  const [readyModelId, setReadyModelId] = useState<string | null>(null);
  const [contextKey, setContextKey] = useState(0);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const isReady = readyModelId === model.id;
  // Which model and GL context have their shaders compiled; nothing is drawn until they do.
  const warmKey = `${contextKey}:${model.id}`;
  const [warmedKey, setWarmedKey] = useState<string | null>(null);
  const shadersWarm = warmedKey === warmKey;
  const handleWarm = useCallback(() => setWarmedKey(warmKey), [warmKey]);
  const controlsRef = useRef<OrbitHandle | null>(null);
  const equipmentRef = useRef<THREE.Group>(null);
  const hallRef = useRef<THREE.Group>(null);
  const guardSignalRef = useRef<CameraGuardSignal>(createCameraGuardSignal());
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const perfHudRef = useRef<HTMLDivElement>(null);
  const perfEnabled = useSyncExternalStore(noopSubscribe, readPerfParam, () => false);
  // Resolution follows the measured frame rate: sharper on fast machines, steady on slow ones.
  const maxDpr = typeof window === 'undefined' ? 1.35 : Math.min(window.devicePixelRatio || 1, 1.6);
  const [adaptiveDpr, setAdaptiveDpr] = useState(() => Math.min(maxDpr, 1.35));
  // A resolution change reallocates the canvas, which shows as a pop. The frame-rate monitor's
  // verdicts wait until the camera is still, so an orbit or a zoom never changes the sharpness.
  const cameraMotionRef = useRef<CameraMotion>({ lastMoveMs: 0 });
  const pendingDprRef = useRef<((d: number) => number) | null>(null);
  const queueDpr = useCallback((next: (d: number) => number) => {
    const prev = pendingDprRef.current;
    pendingDprRef.current = prev ? (d) => next(prev(d)) : next;
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => {
      const next = pendingDprRef.current;
      if (!next || cameraMoving(cameraMotionRef.current)) return;
      pendingDprRef.current = null;
      setAdaptiveDpr(next);
    }, 300);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!canvasEl) return;
    let watchdog: number | undefined;
    const rebuild = () => {
      window.clearTimeout(watchdog);
      setReadyModelId(null);
      setContextKey((k) => k + 1);
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      // Show the loader instead of a frozen or black frame, and if the browser never hands the
      // GPU back (common after a driver reset or on phones under memory pressure), rebuild.
      setReadyModelId(null);
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(rebuild, 2500);
    };
    canvasEl.addEventListener('webglcontextlost', onLost, false);
    canvasEl.addEventListener('webglcontextrestored', rebuild, false);
    return () => {
      window.clearTimeout(watchdog);
      canvasEl.removeEventListener('webglcontextlost', onLost, false);
      canvasEl.removeEventListener('webglcontextrestored', rebuild, false);
    };
  }, [canvasEl]);

  // Notify new host route immediately when persistent WebGL stage is already live
  useEffect(() => {
    if (!isReady || !onReady) return;
    const raf = window.requestAnimationFrame(() => onReady());
    return () => window.cancelAnimationFrame(raf);
  }, [isReady, onReady]);

  // Override OrbitControls.connect() setting canvas.style.touchAction = 'none' on preview cards
  useEffect(() => {
    const syncTouchAction = () => {
      const canvas = stageContainerRef.current?.querySelector('canvas');
      if (canvas) {
        canvas.style.touchAction = preview ? 'pan-y' : 'none';
      }
    };
    syncTouchAction();
    const raf = window.requestAnimationFrame(syncTouchAction);
    return () => window.cancelAnimationFrame(raf);
  }, [preview, isReady, contextKey]);

  const stopPreviewSpin = useCallback(() => {
    if (preview) setStoppedInPreview(true);
  }, [preview]);

  // The hover label is for a mouse: a finger has no hover, and while a button is held the student
  // is moving the camera. Read in the capture phase, so it is current before the 3D picking runs.
  const hoverAllowedRef = useRef(true);
  // A browser sends a click after a drag too, when both ends land on the same thing. Turning the view must never open a
  // machine, so remember how far the hand went since it came down.
  const pressRef = useRef({ x: 0, y: 0, dragged: false });
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const note = (e: PointerEvent) => {
      hoverAllowedRef.current = e.pointerType !== 'touch' && e.buttons === 0;
      const press = pressRef.current;
      if (e.type === 'pointerdown') pressRef.current = { x: e.clientX, y: e.clientY, dragged: !e.isPrimary };
      else if (e.buttons !== 0 && Math.hypot(e.clientX - press.x, e.clientY - press.y) > (e.pointerType === 'mouse' ? 5 : 10)) press.dragged = true;
    };
    el.addEventListener('pointerdown', note, true);
    el.addEventListener('pointermove', note, true);
    return () => {
      el.removeEventListener('pointerdown', note, true);
      el.removeEventListener('pointermove', note, true);
    };
  }, []);
  const handlePartHover = useCallback((part: { id: string; label: string } | null) => {
    if (part && !hoverAllowedRef.current) return;
    setHoveredPart((prev) => (prev?.id === part?.id && prev?.label === part?.label ? prev : part));
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const container = stageContainerRef.current;
    const tip = tooltipRef.current;
    if (!container || !tip) return;
    const rect = container.getBoundingClientRect();
    const x = Math.min(Math.max(12, e.clientX - rect.left + 16), Math.max(12, rect.width - 230));
    const y = Math.min(Math.max(12, e.clientY - rect.top - 36), Math.max(12, rect.height - 44));
    tip.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }, []);

  const threeStateRef = useRef<(() => { camera: THREE.Camera; gl: THREE.WebGLRenderer }) | null>(
    null,
  );

  const handlePartSelect = useCallback(
    (id: string | null, hit?: StageProbeHit) => {
      if (pressRef.current.dragged) return;
      if (probeMode) {
        if (hit) onProbeEvent?.({ kind: 'place', hit });
        return;
      }
      onPartSelect?.(id);
    },
    [onPartSelect, onProbeEvent, probeMode],
  );


  const handleFocusUnit = useCallback(
    (unit: 'overview' | 'r100' | 'e100' | 't101') => {
      if (!pressRef.current.dragged) onPlantFocusUnit?.(unit);
    },
    [onPlantFocusUnit],
  );

  const handleSceneReady = useCallback(() => {
    setReadyModelId(model.id);
    onReady?.();
  }, [model.id, onReady]);

  const handleCanvasError = useCallback(() => {
    setReadyModelId(model.id);
    onReady?.();
  }, [model.id, onReady]);

  const handleCanvasRetry = useCallback(() => {
    setReadyModelId(null);
    setContextKey((k) => k + 1);
  }, []);

  const initialPreset = cameraPresets?.[0];
  const initialCamPos = initialPreset?.position ?? [3.6, 2.3, 4.5];
  const initialFov = initialPreset?.fov ?? 36;
  const isPlantBay = model.component === 'plant-bay';
  // What the camera can bump into changes with the shell view, teardown, isolate and ghosting.
  const guardContentKey = [
    model.id,
    effectiveShell,
    overlays.explode,
    overlays.isolate ? 'iso' : '',
    overlays.ghost ? 'ghost' : '',
    selectedPartId ?? '',
  ].join('|');
  const hasPresets = Boolean(cameraPresets && cameraPresets.length > 0);
  const primaryTags = useMemo(
    () => (spatialTargets ? getDistillationPrimaryTags(spatialTargets) : []),
    [spatialTargets],
  );

  const renderEquipment = () => {
    if (model.component === 'plant-bay') {
      return (
        <PlantBayModel
          plantState={plantState}
          shellMode={effectiveShell}
          colorMode={colorMode}
          overlays={overlays}
          preview={preview}
          lowPower={effectiveLowPower}
          dark={theme.dark}
          selectedPartId={selectedPartId}
          highlightedPartId={highlightedPartId}
          onPartSelect={preview ? undefined : handlePartSelect}
          onPartHover={preview ? undefined : handlePartHover}
          onFocusUnit={preview ? undefined : handleFocusUnit}
        />
      );
    }
    if (isPower) {
      return <PowerStationModel live={powerLive} overlays={overlays} lowPower={effectiveLowPower} onPartSelect={preview ? undefined : handlePartSelect} onPartHover={preview ? undefined : handlePartHover} />;
    }
    if (model.component === 'distillation-column') {
      return (
        <DistillationColumnModel
          shellMode={effectiveShell}
          colorMode={colorMode}
          distillState={distillState}
          overlays={overlays}
          trayExtractEnabled={trayExtractEnabled}
          preview={preview}
          lowPower={effectiveLowPower}
          dark={theme.dark}
          selectedPartId={selectedPartId}
          highlightedPartId={highlightedPartId}
          litPartIds={litPartIds}
          onPartSelect={preview ? undefined : handlePartSelect}
          onPartHover={preview ? undefined : handlePartHover}
        />
      );
    }
    if (model.component === 'shell-and-tube') {
      return (
        <ShellAndTubeModel
          shellMode={effectiveShell}
          colorMode={colorMode}
          hxState={hxState}
          overlays={overlays}
          preview={preview}
          lowPower={effectiveLowPower}
          dark={theme.dark}
          selectedPartId={selectedPartId}
          highlightedPartId={highlightedPartId}
          litPartIds={litPartIds}
          onPartSelect={preview ? undefined : handlePartSelect}
          onPartHover={preview ? undefined : handlePartHover}
        />
      );
    }
    if (model.component === 'cstr-reactor') {
      return (
        <CstrReactorModel
          shellMode={effectiveShell}
          colorMode={colorMode}
          cstrState={cstrState}
          overlays={overlays}
          preview={preview}
          lowPower={effectiveLowPower}
          dark={theme.dark}
          selectedPartId={selectedPartId}
          highlightedPartId={highlightedPartId}
          litPartIds={litPartIds}
          onPartSelect={preview ? undefined : handlePartSelect}
          onPartHover={preview ? undefined : handlePartHover}
        />
      );
    }
    if (model.component === 'centrifugal-pump') {
      return (
        <CentrifugalPumpModel
          shellMode={effectiveShell}
          colorMode={colorMode}
          pumpState={pumpState}
          overlays={overlays}
          preview={preview}
          lowPower={effectiveLowPower}
          dark={theme.dark}
          selectedPartId={selectedPartId}
          highlightedPartId={highlightedPartId}
          litPartIds={litPartIds}
          onPartSelect={preview ? undefined : handlePartSelect}
          onPartHover={preview ? undefined : handlePartHover}
        />
      );
    }
    if (model.component === 'flash-drum') {
      return (
        <FlashDrumModel
          shellMode={effectiveShell}
          colorMode={colorMode}
          flashState={flashState}
          overlays={overlays}
          preview={preview}
          lowPower={effectiveLowPower}
          dark={theme.dark}
          selectedPartId={selectedPartId}
          highlightedPartId={highlightedPartId}
          litPartIds={litPartIds}
          onPartSelect={preview ? undefined : handlePartSelect}
          onPartHover={preview ? undefined : handlePartHover}
        />
      );
    }
    if (model.component === 'gravity-decanter') {
      return (
        <GravityDecanterModel
          shellMode={effectiveShell}
          colorMode={colorMode}
          decanterState={decanterState}
          overlays={overlays}
          preview={preview}
          lowPower={effectiveLowPower}
          dark={theme.dark}
          selectedPartId={selectedPartId}
          highlightedPartId={highlightedPartId}
          litPartIds={litPartIds}
          onPartSelect={preview ? undefined : handlePartSelect}
          onPartHover={preview ? undefined : handlePartHover}
        />
      );
    }
    if (model.component === 'steam-boiler') {
      return (
        <SteamBoilerModel
          shellMode={effectiveShell}
          colorMode={colorMode}
          boilerState={boilerState}
          overlays={overlays}
          preview={preview}
          lowPower={effectiveLowPower}
          dark={theme.dark}
          selectedPartId={selectedPartId}
          highlightedPartId={highlightedPartId}
          litPartIds={litPartIds}
          onPartSelect={preview ? undefined : handlePartSelect}
          onPartHover={preview ? undefined : handlePartHover}
        />
      );
    }
    if (model.component === 'gas-compressor') {
      return (
        <GasCompressorModel
          shellMode={effectiveShell}
          colorMode={colorMode}
          compressorState={compressorState}
          overlays={overlays}
          preview={preview}
          lowPower={effectiveLowPower}
          dark={theme.dark}
          selectedPartId={selectedPartId}
          highlightedPartId={highlightedPartId}
          litPartIds={litPartIds}
          onPartSelect={preview ? undefined : handlePartSelect}
          onPartHover={preview ? undefined : handlePartHover}
        />
      );
    }
    if (model.component === 'steam-turbine' || model.component === 'electric-generator' || model.component === 'cooling-tower') {
      return (
        <PowerLabModel
          machine={model.component}
          result={labResult}
          shellMode={effectiveShell}
          colorMode={colorMode}
          overlays={overlays}
          preview={preview}
          lowPower={effectiveLowPower}
          dark={theme.dark}
          selectedPartId={selectedPartId}
          highlightedPartId={highlightedPartId}
          litPartIds={litPartIds}
          onPartSelect={preview ? undefined : handlePartSelect}
          onPartHover={preview ? undefined : handlePartHover}
        />
      );
    }
    if (model.src) {
      return (
        <Suspense fallback={null}>
          <LazyGltfStageModel src={model.src} fit={!hasPresets} />
        </Suspense>
      );
    }
    return null;
  };

  return (
    <div
      ref={stageContainerRef}
      onPointerMove={preview ? undefined : handlePointerMove}
      className="relative h-full w-full overflow-hidden"
      style={{
        cursor: probeMode && !preview ? 'crosshair' : hoveredPart && !preview ? 'pointer' : 'grab',
        touchAction: preview ? 'pan-y' : 'none',
      }}
    >
      <StageCanvasErrorBoundary
        dark={theme.dark}
        onError={handleCanvasError}
        onRetry={handleCanvasRetry}
      >
        <div
          className={`h-full w-full transition-opacity duration-300 ${isReady ? 'opacity-100' : 'opacity-0'}`}
        >
          <Canvas
            key={contextKey}
            shadows={!effectiveLowPower && !preview ? 'percentage' : false}
            frameloop={!shadersWarm || (paused && isReady) ? 'never' : 'always'}
            dpr={
              effectiveLowPower
                ? paceDpr(pace, isLowEndMobile)
                : preview
                  ? [1, 1.2]
                  : adaptiveDpr
            }
            camera={{ fov: initialFov, position: initialCamPos, near: 0.05, far: 120 }}
            gl={{
              antialias: !effectiveLowPower,
              preserveDrawingBuffer: false,
              powerPreference: effectiveLowPower ? 'default' : 'high-performance',
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: 0.94,
              outputColorSpace: THREE.SRGBColorSpace,
            }}
            style={{ touchAction: preview ? 'pan-y' : 'none' }}
            onCreated={({ gl }) => {
              // Reading shader logs after every link forces the browser to wait for the GPU driver.
              // Shaders are fixed and tested, so production skips it (three.js's own advice).
              gl.debug.checkShaderErrors = process.env.NODE_ENV !== 'production';
              setCanvasEl(gl.domElement);
            }}
            onPointerDown={stopPreviewSpin}
            onWheel={preview ? undefined : stopPreviewSpin}
            onPointerMissed={(e) => {
              if (!probeMode) {
                handlePartSelect(null);
                return;
              }
              const getState = threeStateRef.current;
              if (!probeVolume || !getState) return;
              const { camera, gl } = getState();
              const rect = gl.domElement.getBoundingClientRect();
              const ndc = new THREE.Vector2(
                ((e.clientX - rect.left) / rect.width) * 2 - 1,
                -((e.clientY - rect.top) / rect.height) * 2 + 1,
              );
              const ray = new THREE.Raycaster();
              ray.setFromCamera(ndc, camera);
              const hit = probeVolumeHit(
                ray.ray.origin.toArray() as [number, number, number],
                ray.ray.direction.toArray() as [number, number, number],
                probeVolume,
              );
              if (hit) onProbeEvent?.({ kind: 'place', hit });
            }}
          >
            {!effectiveLowPower && !preview && (
              <PerformanceMonitor
                flipflops={4}
                onIncline={() => queueDpr((d) => Math.min(maxDpr, Math.round((d + 0.15) * 100) / 100))}
                onDecline={() => queueDpr((d) => Math.max(1, Math.round((d - 0.2) * 100) / 100))}
                onFallback={() => queueDpr(() => 1)}
              />
            )}
            <CameraMotionTracker motionRef={cameraMotionRef} />
            {!preview && <PausePickingWhileDragging />}
            <ShadowThrottle enabled={!effectiveLowPower && !preview} motionRef={cameraMotionRef} />
            <ThreeStateBridge stateRef={threeStateRef} />
            <StudioEnvironment dark={theme.dark} ownSky={isPower} />
            <StudioLights
              dark={theme.dark}
              castShadows={!effectiveLowPower && !preview}
              plantMode={isPlantBay || isPower}
              powerMode={isPower}
            />

            <group ref={equipmentRef}>{renderEquipment()}</group>
            <StaticBatching rootRef={equipmentRef} />

            {!preview && focusTarget && (
              <PartMarker target={focusTarget} ask={askPart} dark={theme.dark} drawerPx={drawerOffsetPx} />
            )}

            {!preview && probePins && probePins.length > 0 && (
              <ProbePins pins={probePins} dark={theme.dark} />
            )}
            {!preview && stageLabels && stageLabels.length > 0 && (
              <StageLabels labels={stageLabels} dark={theme.dark} />
            )}
            {!preview && <ChemicalParticles tracks={chemicalTracks ?? null} />}

            {!preview && overlays.pidTags && primaryTags.length > 0 && (
              <PidTagsOverlay
                targets={primaryTags}
                activeTargetId={focusTarget?.id ?? null}
                dark={theme.dark}
                onSelectPart={(id) => handlePartSelect(id)}
              />
            )}

            {!isPower && (
              <PilotBayEnvironment
                hallRef={hallRef}
                dark={theme.dark}
                preview={preview}
                plantMode={isPlantBay}
                bollards={labResult === undefined}
              />
            )}

            <OrbitControls
              ref={controlsRef}
              makeDefault
              enableDamping
              dampingFactor={0.08}
              enableZoom={!preview}
              enablePan={!preview}
              autoRotate={effectiveSpin}
              autoRotateSpeed={0.65}
              minDistance={0.6}
              maxDistance={(isPlantBay || isPower ? 28 : 16) * (frameContentAspect ? MAX_FIT_FACTOR : 1)}
              maxPolarAngle={Math.PI / 2 - 0.02}
            />

            <FramedCamera
              preview={preview}
              drawerOffsetPx={drawerOffsetPx}
              inspectorOpen={inspectorOpen}
              dockCard={dockCard}
              storyFrame={storyFrame}
              frameContentAspect={frameContentAspect}
              frameLongAxis={frameLongAxis}
              frameAxisMaxDeg={frameAxisMaxDeg}
              presets={cameraPresets}
              activePresetId={activePresetId}
              focusTarget={focusTarget}
              useTargetCamera={useTargetCamera}
              focusNonce={focusNonce}
              cinemaMode={cinemaMode}
              progressRef={cameraProgressRef}
              snapKey={`${preview ? 'preview' : 'lab'}:${model.id}`}
              controlsRef={controlsRef}
              guardSignalRef={guardSignalRef}
              onUserInteract={stopPreviewSpin}
            />

            <StageCameraGuard
              enabled={!preview}
              controlsRef={controlsRef}
              equipmentRef={equipmentRef}
              hallRef={hallRef}
              signalRef={guardSignalRef}
              hall={isPower ? POWER_HALL : PLANT_HALL}
              contentKey={guardContentKey}
            />

            {!shadersWarm && <ShaderWarmup key={warmKey} onWarm={handleWarm} gentle={preview} />}
            {!preview && !isPlantBay && !isPower && <TapShaders />}
            {shadersWarm && <IdleShaderPrecompile key={warmKey} />}
            {shadersWarm && isConstrained && <FrameGovernor key={`pace:${model.id}`} level={pace} onLevel={setPace} />}
            {showSpeed && <SpeedReadout level={pace} />}
            {/* Ready only once a real frame is drawn: the shader warm-up runs the frame callbacks once
                before that, and the poster must stay up until there is a picture to show. */}
            <SceneReadyNotifier
              key={model.id}
              readyToSignal={shadersWarm}
              onReady={handleSceneReady}
            />
            {perfEnabled && <StagePerfSampler hudRef={perfHudRef} />}
          </Canvas>
        </div>
      </StageCanvasErrorBoundary>

      {!hideDefaultLoader && <StageLoader visible={!isReady} label="Loading 3D model..." />}

      {perfEnabled && (
        <div
          ref={perfHudRef}
          data-testid="perf-hud"
          className="pointer-events-none absolute right-3 top-[94px] z-40 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium sm:top-[56px] md:bottom-auto md:left-3 md:right-auto md:top-[146px]"
          style={{
            background: theme.dark ? '#18202A' : '#FFFFFF',
            borderColor: theme.bandLine,
            color: theme.ink,
          }}
        >
          PERF sampling…
        </div>
      )}

      {/* Cursor-following hover identification tooltip (z-50 clears all UI cards) */}
      <div
        ref={tooltipRef}
        className={`pointer-events-none absolute left-0 top-0 z-50 whitespace-nowrap rounded-full border px-3 py-1 text-[11.5px] font-medium shadow-md transition-opacity duration-75 ${
          isReady && !preview && hoveredPart ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background: theme.dark ? 'rgba(18, 24, 33, 0.96)' : 'rgba(255, 255, 255, 0.97)',
          borderColor: theme.bandLine,
          color: theme.ink,
          transform: 'translate3d(16px, 16px, 0)',
        }}
      >
        {hoveredPart ? `${probeMode ? 'Click to probe' : 'Click to inspect'} · ${hoveredPart.label}` : ''}
      </div>
    </div>
  );
}
