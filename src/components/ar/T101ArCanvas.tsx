'use client';

/**
 * Dedicated, code-split WebXR `immersive-ar` canvas for T-101 Tabletop AR (Android Chrome).
 *
 * Performance invariants:
 * - Dynamically imported ONLY when an active Android WebXR session starts (0 KB / 0 draw calls
 *   on normal desktop/mobile routes).
 * - Background PersistentStageViewport is paused while this canvas is mounted.
 * - Zero React `setState` inside `useFrame`; reticle & placement transforms mutate refs directly.
 * - Uses `lowPower` geometry/particles + pre-baked PMREM studio reflections + 1-draw-call contact disc.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { DistillationColumnModel } from '@/components/three/models/DistillationColumn';
import {
  computeFacingYaw,
  T101_AR_CENTER_OFFSET_X,
  t101TabletopScale,
} from '@/lib/ar/t101ArConfig';
import { createSoftShadowTexture } from '@/lib/three/pbr';
import { studioEnvironmentFor } from '@/lib/three/studioEnvironment';
import type { ColorMode3D, Distill3dState, ShellMode, StageOverlays3D } from '@/lib/three/types';

export interface T101ArCanvasProps {
  session?: XRSession | null;
  cameraStream?: MediaStream | null;
  shellMode: ShellMode;
  colorMode: ColorMode3D;
  distillState: Distill3dState;
  overlays: StageOverlays3D;
  scaleMultiplier: number;
  extraYawRad: number;
  placeNonce: number;
  repositionNonce: number;
  onSurfaceFoundChange: (found: boolean) => void;
  onPlacedChange: (placed: boolean) => void;
  onSessionError: (msg: string) => void;
}

function ArStudioLighting() {
  const { gl, scene } = useThree();

  useEffect(() => {
    let cancelled = false;
    void studioEnvironmentFor(gl).then((env) => {
      if (!cancelled) {
        scene.environment = env;
      }
    });
    return () => {
      cancelled = true;
      scene.environment = null;
    };
  }, [gl, scene]);

  return (
    <>
      <hemisphereLight args={['#f8fafc', '#475569', 0.95]} />
      <directionalLight position={[2.2, 4.5, 2.4]} intensity={1.35} color="#fff7ed" />
      <directionalLight position={[-2.0, 2.5, -1.8]} intensity={0.45} color="#bae6fd" />
    </>
  );
}

function ArHitTestStage({
  session,
  shellMode,
  colorMode,
  distillState,
  overlays,
  scaleMultiplier,
  extraYawRad,
  placeNonce,
  repositionNonce,
  onSurfaceFoundChange,
  onPlacedChange,
  onSessionError,
}: Omit<T101ArCanvasProps, 'session' | 'cameraStream'> & { session: XRSession }) {
  const { gl, camera } = useThree();
  const reticleRef = useRef<THREE.Group | null>(null);
  const reticleMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const placedGroupRef = useRef<THREE.Group | null>(null);
  const hitTestSourceRef = useRef<XRHitTestSource | null>(null);
  const hasHitRef = useRef(false);
  const placedRef = useRef(false);
  const baseYawRef = useRef(0);
  const extraYawRef = useRef(extraYawRad);
  const hitPosRef = useRef(new THREE.Vector3());
  const tmpMatRef = useRef(new THREE.Matrix4());
  const tmpCamPosRef = useRef(new THREE.Vector3());

  const onSurfaceRef = useRef(onSurfaceFoundChange);
  const onPlacedRef = useRef(onPlacedChange);
  const onErrorRef = useRef(onSessionError);
  useEffect(() => {
    extraYawRef.current = extraYawRad;
    onSurfaceRef.current = onSurfaceFoundChange;
    onPlacedRef.current = onPlacedChange;
    onErrorRef.current = onSessionError;
  }, [extraYawRad, onSurfaceFoundChange, onPlacedChange, onSessionError]);

  // Grounded contact-shadow texture under the T-101 skid baseplate (1 draw call)
  const shadowTex = useMemo(() => createSoftShadowTexture(), []);
  useEffect(() => () => shadowTex.dispose(), [shadowTex]);

  const placeAtLastHit = useCallback(() => {
    if (!hasHitRef.current || !placedGroupRef.current) return;
    const hit = hitPosRef.current;
    camera.getWorldPosition(tmpCamPosRef.current);
    const cam = tmpCamPosRef.current;
    const yaw = computeFacingYaw([cam.x, cam.y, cam.z], [hit.x, hit.y, hit.z]);
    baseYawRef.current = yaw;

    placedGroupRef.current.position.copy(hit);
    placedGroupRef.current.rotation.set(0, yaw + extraYawRef.current, 0);
    placedGroupRef.current.visible = true;

    placedRef.current = true;
    if (reticleRef.current) reticleRef.current.visible = false;
    onPlacedRef.current(true);
  }, [camera]);

  // Bind XRSession to renderer + allocate viewer hit-test source once
  useEffect(() => {
    let active = true;
    const xr = gl.xr;

    void xr
      .setSession(session)
      .then(async () => {
        if (!active) return;
        const viewerSpace = await session.requestReferenceSpace('viewer');
        if (!active) return;
        if (typeof session.requestHitTestSource === 'function') {
          const source = await session.requestHitTestSource({ space: viewerSpace });
          if (active && source) {
            hitTestSourceRef.current = source;
          } else {
            source?.cancel();
          }
        }
      })
      .catch((err) => {
        if (active) {
          onErrorRef.current(
            err instanceof Error ? err.message : 'Could not bind WebXR AR session.',
          );
        }
      });

    return () => {
      active = false;
      try {
        hitTestSourceRef.current?.cancel();
      } catch {
        // already ended
      }
      hitTestSourceRef.current = null;
      if (xr.getSession() === session) {
        void xr.setSession(null).catch(() => undefined);
      }
    };
  }, [gl, session]);

  // Screen tap (`select`) anchors T-101 when aiming at a detected horizontal surface
  useEffect(() => {
    const handleSelect = () => {
      if (!placedRef.current && hasHitRef.current) {
        placeAtLastHit();
      }
    };
    session.addEventListener('select', handleSelect);
    return () => {
      session.removeEventListener('select', handleSelect);
    };
  }, [session, placeAtLastHit]);

  // Explicit "Place here" button from DOM overlay
  const lastPlaceNonceRef = useRef(placeNonce);
  useEffect(() => {
    if (placeNonce !== lastPlaceNonceRef.current) {
      lastPlaceNonceRef.current = placeNonce;
      placeAtLastHit();
    }
  }, [placeNonce, placeAtLastHit]);

  // Explicit "Move" button returns to desk-scan reticle mode
  const lastRepositionNonceRef = useRef(repositionNonce);
  useEffect(() => {
    if (repositionNonce !== lastRepositionNonceRef.current) {
      lastRepositionNonceRef.current = repositionNonce;
      placedRef.current = false;
      if (placedGroupRef.current) placedGroupRef.current.visible = false;
      onPlacedRef.current(false);
    }
  }, [repositionNonce]);

  // Smoothly apply scale & user rotation updates without touching hit-test state
  const targetScale = t101TabletopScale(scaleMultiplier);
  useEffect(() => {
    if (!placedGroupRef.current) return;
    placedGroupRef.current.scale.setScalar(targetScale);
    placedGroupRef.current.rotation.y = baseYawRef.current + extraYawRad;
  }, [targetScale, extraYawRad]);

  // Imperative WebXR hit-test loop (0 React setState calls per frame)
  useFrame((state, _delta, xrFrame) => {
    const reticle = reticleRef.current;
    const source = hitTestSourceRef.current;
    if (!reticle || !source || placedRef.current || !xrFrame) {
      if (reticle && reticle.visible) reticle.visible = false;
      return;
    }

    const refSpace = gl.xr.getReferenceSpace();
    if (!refSpace) return;
    const hits = xrFrame.getHitTestResults(source);
    if (hits.length > 0) {
      const pose = hits[0].getPose(refSpace);
      if (pose) {
        tmpMatRef.current.fromArray(pose.transform.matrix);
        reticle.matrix.copy(tmpMatRef.current);
        reticle.visible = true;
        hitPosRef.current.setFromMatrixPosition(tmpMatRef.current);

        if (reticleMatRef.current) {
          reticleMatRef.current.opacity = 0.72 + 0.22 * Math.sin(state.clock.elapsedTime * 4.2);
        }
        if (!hasHitRef.current) {
          hasHitRef.current = true;
          onSurfaceRef.current(true);
        }
        return;
      }
    }

    reticle.visible = false;
    if (hasHitRef.current) {
      hasHitRef.current = false;
      onSurfaceRef.current(false);
    }
  });

  return (
    <>
      <ArStudioLighting />

      {/* Surface hit-test placement ring reticle */}
      <group ref={reticleRef} visible={false} matrixAutoUpdate={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.11, 0.145, 36]} />
          <meshBasicMaterial
            ref={reticleMatRef}
            color="#38bdf8"
            transparent
            opacity={0.85}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
          <circleGeometry args={[0.022, 20]} />
          <meshBasicMaterial color="#f59e0b" transparent opacity={0.9} depthWrite={false} />
        </mesh>
      </group>

      {/* Anchored tabletop T-101 pilot distillation skid */}
      <group ref={placedGroupRef} visible={false} scale={targetScale}>
        {/* Subtle grounded contact shadow so the unit sits solidly on the desk */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <circleGeometry args={[3.4, 32]} />
          <meshBasicMaterial
            map={shadowTex}
            transparent
            opacity={0.42}
            depthWrite={false}
          />
        </mesh>
        <group position={[T101_AR_CENTER_OFFSET_X, 0, 0]}>
          <DistillationColumnModel
            shellMode={shellMode}
            colorMode={colorMode}
            distillState={distillState}
            overlays={overlays}
            trayExtractEnabled={false}
            lowPower
            dark={false}
          />
        </group>
      </group>
    </>
  );
}

const AR_HALF_RATE_MIN_MS = 1000 / 30 - 4;

/** Caps passthrough AR rendering to a steady 30 fps so budget Android phones stay cool and responsive. */
function ArHalfRateRenderer() {
  const last = useRef(-Infinity);
  useFrame((state) => {
    const now = performance.now();
    if (now - last.current < AR_HALF_RATE_MIN_MS) return;
    last.current = now;
    state.gl.render(state.scene, state.camera);
  }, 1);
  return null;
}

function CameraPassthroughStage({
  shellMode,
  colorMode,
  distillState,
  overlays,
  scaleMultiplier,
  extraYawRad,
  onSurfaceFoundChange,
  onPlacedChange,
}: Pick<
  T101ArCanvasProps,
  | 'shellMode'
  | 'colorMode'
  | 'distillState'
  | 'overlays'
  | 'scaleMultiplier'
  | 'extraYawRad'
  | 'onSurfaceFoundChange'
  | 'onPlacedChange'
>) {
  const shadowTex = useMemo(() => createSoftShadowTexture(), []);
  useEffect(() => () => shadowTex.dispose(), [shadowTex]);

  useEffect(() => {
    onSurfaceFoundChange(true);
    onPlacedChange(true);
  }, [onSurfaceFoundChange, onPlacedChange]);

  const targetScale = t101TabletopScale(scaleMultiplier);

  return (
    <>
      <ArStudioLighting />
      <ArHalfRateRenderer />
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minDistance={0.35}
        maxDistance={3.2}
        maxPolarAngle={Math.PI / 2 + 0.08}
        target={[0, 0.28, 0]}
      />
      <group scale={targetScale} rotation={[0, extraYawRad, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <circleGeometry args={[3.4, 32]} />
          <meshBasicMaterial map={shadowTex} transparent opacity={0.42} depthWrite={false} />
        </mesh>
        <group position={[T101_AR_CENTER_OFFSET_X, 0, 0]}>
          <DistillationColumnModel
            shellMode={shellMode}
            colorMode={colorMode}
            distillState={distillState}
            overlays={overlays}
            trayExtractEnabled={false}
            lowPower
            dark={false}
          />
        </group>
      </group>
    </>
  );
}

function CameraPassthroughView(
  props: Omit<T101ArCanvasProps, 'session' | 'cameraStream'> & { cameraStream: MediaStream },
) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = props.cameraStream;
    void el.play().catch(() => undefined);
    return () => {
      el.srcObject = null;
    };
  }, [props.cameraStream]);

  return (
    <div className="fixed inset-0 z-40 h-dvh w-screen overflow-hidden bg-slate-950">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />
      <Canvas
        dpr={0.82}
        gl={{
          alpha: true,
          antialias: false,
          powerPreference: 'default',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.94,
        }}
        camera={{ fov: 46, position: [0, 0.42, 1.18], near: 0.02, far: 30 }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0);
          gl.setClearAlpha(0);
        }}
        style={{ position: 'relative', width: '100%', height: '100%', background: 'transparent' }}
      >
        <CameraPassthroughStage
          shellMode={props.shellMode}
          colorMode={props.colorMode}
          distillState={props.distillState}
          overlays={props.overlays}
          scaleMultiplier={props.scaleMultiplier}
          extraYawRad={props.extraYawRad}
          onSurfaceFoundChange={props.onSurfaceFoundChange}
          onPlacedChange={props.onPlacedChange}
        />
      </Canvas>
    </div>
  );
}

export default function T101ArCanvas(props: T101ArCanvasProps) {
  if (!props.session && props.cameraStream) {
    return <CameraPassthroughView {...props} cameraStream={props.cameraStream} />;
  }
  if (!props.session) return null;

  return (
    <div className="fixed inset-0 z-40 h-dvh w-screen bg-transparent">
      <Canvas
        dpr={1}
        gl={{
          alpha: true,
          antialias: false,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.94,
        }}
        camera={{ fov: 65, near: 0.02, far: 40 }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0);
          gl.setClearAlpha(0);
          gl.xr.enabled = true;
          gl.xr.setReferenceSpaceType('local');
        }}
        style={{ width: '100%', height: '100%', background: 'transparent' }}
      >
        <ArHitTestStage {...props} session={props.session} />
      </Canvas>
    </div>
  );
}
