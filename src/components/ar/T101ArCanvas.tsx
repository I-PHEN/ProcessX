'use client';

/**
 * Dedicated, code-split Grounded Spatial Tabletop AR canvas for T-101.
 *
 * Supports two seamless tiers sharing the exact same grounded physics rig:
 * 1. Android Chrome WebXR ARCore hit-test (`session`) with optional light-estimation.
 * 2. Visual-Inertial Planar Surface Tracking (`cameraStream`) for non-ARCore phones
 *    (e.g. Samsung Galaxy A03s: accelerometer gravity lock + 2-level pyramidal LK optical flow
 *    + 4-DOF RANSAC plane solver + keyframe NCC anchor re-lock).
 *
 * Both tiers share:
 * - Rigid-body gravity drop settling + elastomeric pad compression + cantilever sway + landing thud
 * - Real directional 3D shadow catcher (`<shadowMaterial>`) + dynamic contact AO quad
 * - Adaptive room photometric lighting (`estimateArEnvironmentLight`)
 * - Flooding hydraulic shudder vibration
 * - Center-screen 10 Hz Aim-to-Probe X-ray scanner + 3D probe beacons + proximity auto-X-ray
 */

import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { DistillationColumnModel } from '@/components/three/models/DistillationColumn';
import {
  DEFAULT_AR_LIGHTING,
  estimateArEnvironmentLight,
  type ArEnvironmentLighting,
} from '@/lib/ar/arEnvironmentLight';
import {
  computeArHydraulicVibration,
  createArSettleState,
  nudgeArSlideSway,
  stepArSettlePhysics,
  triggerArDrop,
  type ArSettleState,
} from '@/lib/ar/arPhysics';
import {
  raycastDistillationArLocal,
  rayIntersectHorizontalPlane,
} from '@/lib/ar/arSpatialProbe';
import {
  clampArScaleMultiplier,
  computeFacingYaw,
  T101_AR_CENTER_OFFSET_X,
  t101TabletopScale,
} from '@/lib/ar/t101ArConfig';
import {
  VI_HEIGHT,
  VI_WIDTH,
  VisualInertialTracker,
  type SurfaceGuidanceHint,
} from '@/lib/ar/visualInertialTracker';
import { createSoftShadowTexture } from '@/lib/three/pbr';
import type { ProbePin, StageProbeHit } from '@/lib/three/probe';
import { studioEnvironmentFor } from '@/lib/three/studioEnvironment';
import type { ColorMode3D, Distill3dState, ShellMode, StageOverlays3D } from '@/lib/three/types';

const PROBE_PIN_COLORS = ['#38BDF8', '#C084FC'] as const;
const AR_HALF_RATE_MIN_MS = 1000 / 30 - 4;
const AR_PASSTHROUGH_FOV = 54;

export interface ArSurfaceStatus {
  found: boolean;
  confidence: number;
  hint: SurfaceGuidanceHint;
}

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
  autoXray?: boolean;
  probePins?: ProbePin[];
  onScaleChange?: (mult: number) => void;
  onExtraYawChange?: (yawRad: number) => void;
  onSurfaceFoundChange: (found: boolean) => void;
  onSurfaceStatusChange?: (status: ArSurfaceStatus) => void;
  onPlacedChange: (placed: boolean) => void;
  onImpact?: (intensity: number) => void;
  onAimHitChange?: (hit: StageProbeHit | null) => void;
  onProximityXrayChange?: (close: boolean) => void;
  onSessionError: (msg: string) => void;
}

function ArAdaptiveLighting({
  lightingRef,
  shadowDirtyRef,
  shadowTargetRef,
}: {
  lightingRef: RefObject<ArEnvironmentLighting>;
  shadowDirtyRef: RefObject<boolean>;
  shadowTargetRef?: RefObject<[number, number]>;
}) {
  const get = useThree((s) => s.get);
  const hemiRef = useRef<THREE.HemisphereLight | null>(null);
  const keyRef = useRef<THREE.DirectionalLight | null>(null);
  const tmpSky = useMemo(() => new THREE.Color(), []);
  const tmpGnd = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    let cancelled = false;
    const { gl, scene } = get();
    void studioEnvironmentFor(gl).then((env) => {
      if (!cancelled) {
        scene.environment = env;
      }
    });
    return () => {
      cancelled = true;
      scene.environment = null;
    };
  }, [get]);

  useFrame((state) => {
    const l = lightingRef.current;
    state.gl.toneMappingExposure = THREE.MathUtils.lerp(
      state.gl.toneMappingExposure,
      l.exposure,
      0.16,
    );

    if (hemiRef.current) {
      tmpSky.set(l.skyColorHex);
      tmpGnd.set(l.groundBounceHex);
      hemiRef.current.color.lerp(tmpSky, 0.16);
      hemiRef.current.groundColor.lerp(tmpGnd, 0.16);
      hemiRef.current.intensity = THREE.MathUtils.lerp(
        hemiRef.current.intensity,
        l.hemiIntensity,
        0.16,
      );
    }

    if (keyRef.current) {
      const dist = 3.2;
      const tx = shadowTargetRef?.current[0] ?? 0;
      const ty = 0;
      const tz = shadowTargetRef?.current[1] ?? 0;
      keyRef.current.position.set(
        tx + l.keyLightDir[0] * dist,
        ty + l.keyLightDir[1] * dist,
        tz + l.keyLightDir[2] * dist,
      );
      keyRef.current.target.position.set(tx, ty, tz);
      keyRef.current.target.updateMatrixWorld();
      keyRef.current.intensity = THREE.MathUtils.lerp(
        keyRef.current.intensity,
        l.keyIntensity,
        0.16,
      );
    }

    if (shadowDirtyRef.current) {
      state.gl.shadowMap.needsUpdate = true;
      shadowDirtyRef.current = false;
    }
  });

  return (
    <>
      <hemisphereLight ref={hemiRef} args={['#f1f5f9', '#64748b', 0.85]} />
      <directionalLight
        ref={keyRef}
        position={[1.2, 2.7, 1.3]}
        intensity={1.25}
        color="#fffaf0"
        castShadow
        shadow-mapSize={[256, 256]}
        shadow-camera-left={-0.78}
        shadow-camera-right={0.78}
        shadow-camera-top={0.78}
        shadow-camera-bottom={-0.78}
        shadow-camera-near={0.2}
        shadow-camera-far={7.5}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[-1.8, 1.6, -1.6]} intensity={0.34} color="#bae6fd" />
    </>
  );
}

/** Shared grounded rig: directional shadow catcher + dynamic AO + rigid-body settle + probe pins + auto-X-ray. */
function GroundedT101Rig({
  placedRef,
  scaleMultiplier,
  extraYawRad,
  baseYawRef,
  anchorPosRef,
  deskOffsetRef,
  settleRef,
  lightingRef,
  shadowDirtyRef,
  columnLocalGroupRef,
  shellMode,
  colorMode,
  distillState,
  overlays,
  probePins,
  autoXray,
  onImpact,
  onProximityXrayChange,
}: {
  placedRef: RefObject<boolean>;
  scaleMultiplier: number;
  extraYawRad: number;
  baseYawRef: RefObject<number>;
  anchorPosRef?: RefObject<THREE.Vector3>;
  deskOffsetRef?: RefObject<[number, number]>;
  settleRef: RefObject<ArSettleState>;
  lightingRef: RefObject<ArEnvironmentLighting>;
  shadowDirtyRef: RefObject<boolean>;
  columnLocalGroupRef: RefObject<THREE.Group | null>;
  shellMode: ShellMode;
  colorMode: ColorMode3D;
  distillState: Distill3dState;
  overlays: StageOverlays3D;
  probePins?: ProbePin[];
  autoXray?: boolean;
  onImpact?: (intensity: number) => void;
  onProximityXrayChange?: (close: boolean) => void;
}) {
  const rootRef = useRef<THREE.Group | null>(null);
  const motionGroupRef = useRef<THREE.Group | null>(null);
  const aoMeshRef = useRef<THREE.Mesh | null>(null);
  const aoMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const shadowMatRef = useRef<THREE.ShadowMaterial | null>(null);
  const proximityCloseRef = useRef(false);
  const onImpactRef = useRef(onImpact);
  const onProxRef = useRef(onProximityXrayChange);
  const shadowTex = useMemo(() => createSoftShadowTexture(), []);

  useEffect(() => {
    onImpactRef.current = onImpact;
    onProxRef.current = onProximityXrayChange;
  }, [onImpact, onProximityXrayChange]);

  useEffect(() => () => shadowTex.dispose(), [shadowTex]);

  // Mark shadow map dirty when geometry-affecting props change
  useEffect(() => {
    shadowDirtyRef.current = true;
  }, [scaleMultiplier, extraYawRad, shellMode, overlays.explode, shadowDirtyRef]);

  const targetScale = t101TabletopScale(scaleMultiplier);

  useFrame((state, delta) => {
    const root = rootRef.current;
    const motion = motionGroupRef.current;
    if (!root || !motion) return;

    const isVisible = placedRef.current;
    root.visible = isVisible;
    if (!isVisible) return;

    // Position on desk plane (anchored WebXR position or sliding desk offset)
    if (anchorPosRef) {
      root.position.copy(anchorPosRef.current);
    } else if (deskOffsetRef) {
      root.position.set(deskOffsetRef.current[0], 0, deskOffsetRef.current[1]);
    } else {
      root.position.set(0, 0, 0);
    }
    root.rotation.set(0, baseYawRef.current + extraYawRad, 0);

    // Step rigid-body gravity drop & damped cantilever sway
    const settle = settleRef.current;
    if (settle.active && !settle.atRest) {
      const res = stepArSettlePhysics(settle, delta);
      shadowDirtyRef.current = true;
      if (res.impacted) {
        onImpactRef.current?.(res.impactIntensity);
      }
    }

    // Live multi-harmonic chug vibration during tray/downcomer flooding
    const vib = computeArHydraulicVibration(
      state.clock.elapsedTime,
      distillState.floodFrac ?? 0,
      distillState.downcomerBackupFrac ?? 0,
    );

    motion.position.set(vib.dxM, settle.yOffsetM, vib.dzM);
    motion.rotation.set(
      settle.swayPitchRad + vib.pitchRad,
      0,
      settle.swayRollRad + vib.rollRad,
    );
    const squashY = Math.max(0.95, 1 - settle.padSquash * 0.018);
    motion.scale.set(targetScale, targetScale * squashY, targetScale);

    // Tighten dynamic contact AO & directional shadow opacity as unit drops onto desk
    if (aoMeshRef.current && aoMatRef.current) {
      const aoScale = targetScale * settle.contactShadowScale;
      aoMeshRef.current.scale.set(aoScale, aoScale, 1);
      aoMatRef.current.opacity = settle.contactShadowOpacity;
    }
    if (shadowMatRef.current) {
      shadowMatRef.current.opacity = lightingRef.current.shadowOpacity * (settle.active ? 1 : 0.4);
    }

    // Proximity Auto-X-Ray with hysteresis (0.58 * scale enter, 0.72 * scale exit)
    if (autoXray && onProxRef.current) {
      const dist = Math.hypot(
        state.camera.position.x - root.position.x,
        state.camera.position.z - root.position.z,
      );
      const enterD = 0.58 * scaleMultiplier;
      const exitD = 0.72 * scaleMultiplier;
      if (!proximityCloseRef.current && dist < enterD) {
        proximityCloseRef.current = true;
        onProxRef.current(true);
      } else if (proximityCloseRef.current && dist > exitD) {
        proximityCloseRef.current = false;
        onProxRef.current(false);
      }
    } else if (proximityCloseRef.current) {
      proximityCloseRef.current = false;
      onProxRef.current?.(false);
    }
  });

  return (
    <group ref={rootRef} visible={false}>
      {/* Real directional 3D shadow catcher lying flush on desk Y = 0.001 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]} receiveShadow>
        <planeGeometry args={[3.2, 3.2]} />
        <shadowMaterial ref={shadowMatRef} transparent opacity={0.36} />
      </mesh>

      {/* Dynamic elastomeric skid baseplate contact AO quad */}
      <mesh ref={aoMeshRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
        <planeGeometry args={[6.2, 3.1]} />
        <meshBasicMaterial
          ref={aoMatRef}
          map={shadowTex}
          transparent
          opacity={0.44}
          depthWrite={false}
        />
      </mesh>

      {/* Rigid-body settling + flooding vibration rig */}
      <group ref={motionGroupRef} scale={targetScale}>
        <group ref={columnLocalGroupRef} position={[T101_AR_CENTER_OFFSET_X, 0, 0]}>
          <DistillationColumnModel
            shellMode={shellMode}
            colorMode={colorMode}
            distillState={distillState}
            overlays={overlays}
            trayExtractEnabled={false}
            lowPower
            dark={false}
          />

          {/* Pure Three.js 3D spatial probe beacons (work in both WebXR & Camera Passthrough) */}
          {probePins?.slice(0, 2).map((pin) => {
            const color = PROBE_PIN_COLORS[(pin.index - 1) % PROBE_PIN_COLORS.length];
            return (
              <group key={pin.id} position={pin.position}>
                <mesh>
                  <sphereGeometry args={[0.095, 14, 10]} />
                  <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.92} />
                </mesh>
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.13, 0.175, 24]} />
                  <meshBasicMaterial
                    color={color}
                    side={THREE.DoubleSide}
                    depthTest={false}
                    transparent
                    opacity={0.75}
                  />
                </mesh>
              </group>
            );
          })}
        </group>
      </group>
    </group>
  );
}

/** 10 Hz center-screen Aim-to-Probe scanner shared by both WebXR and Visual-Inertial AR. */
function AimToProbeScanner({
  placedRef,
  columnLocalGroupRef,
  onAimHitChange,
}: {
  placedRef: RefObject<boolean>;
  columnLocalGroupRef: RefObject<THREE.Group | null>;
  onAimHitChange?: (hit: StageProbeHit | null) => void;
}) {
  const lastScanRef = useRef(0);
  const lastKeyRef = useRef('__none__');
  const onAimRef = useRef(onAimHitChange);
  const invMat = useMemo(() => new THREE.Matrix4(), []);
  const rayOrig = useMemo(() => new THREE.Vector3(), []);
  const rayDir = useMemo(() => new THREE.Vector3(), []);
  const ndc = useMemo(() => new THREE.Vector2(0, 0), []);
  const raycaster = useMemo(() => new THREE.Raycaster(), []);

  useEffect(() => {
    onAimRef.current = onAimHitChange;
  }, [onAimHitChange]);

  useFrame((state) => {
    if (!placedRef.current || !onAimRef.current) return;
    const now = performance.now();
    if (now - lastScanRef.current < 100) return;
    lastScanRef.current = now;

    const grp = columnLocalGroupRef.current;
    if (!grp) return;

    raycaster.setFromCamera(ndc, state.camera);
    invMat.copy(grp.matrixWorld).invert();
    rayOrig.copy(raycaster.ray.origin).applyMatrix4(invMat);
    rayDir.copy(raycaster.ray.direction).transformDirection(invMat).normalize();

    const hit = raycastDistillationArLocal(
      [rayOrig.x, rayOrig.y, rayOrig.z],
      [rayDir.x, rayDir.y, rayDir.z],
    );
    const key = hit ? `${hit.partId}:${Math.round(hit.point[1] * 5)}` : 'none';
    if (key !== lastKeyRef.current) {
      lastKeyRef.current = key;
      onAimRef.current(hit);
    }
  });

  return null;
}

/** Caps passthrough AR rendering to a steady 30 fps so budget Android phones stay cool and smooth. */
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

function ArHitTestStage(
  props: Omit<T101ArCanvasProps, 'session' | 'cameraStream'> & { session: XRSession },
) {
  const get = useThree((s) => s.get);
  const reticleRef = useRef<THREE.Group | null>(null);
  const reticleMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const columnLocalGroupRef = useRef<THREE.Group | null>(null);
  const hitTestSourceRef = useRef<XRHitTestSource | null>(null);
  const hasHitRef = useRef(false);
  const placedRef = useRef(false);
  const anchorPosRef = useRef(new THREE.Vector3());
  const baseYawRef = useRef(0);
  const settleRef = useRef<ArSettleState>(createArSettleState());
  const lightingRef = useRef<ArEnvironmentLighting>(DEFAULT_AR_LIGHTING);
  const shadowDirtyRef = useRef(true);
  const tmpMatRef = useRef(new THREE.Matrix4());
  const tmpCamPosRef = useRef(new THREE.Vector3());

  const onSurfaceRef = useRef(props.onSurfaceFoundChange);
  const onStatusRef = useRef(props.onSurfaceStatusChange);
  const onPlacedRef = useRef(props.onPlacedChange);
  const onErrorRef = useRef(props.onSessionError);
  useEffect(() => {
    onSurfaceRef.current = props.onSurfaceFoundChange;
    onStatusRef.current = props.onSurfaceStatusChange;
    onPlacedRef.current = props.onPlacedChange;
    onErrorRef.current = props.onSessionError;
  }, [
    props.onSurfaceFoundChange,
    props.onSurfaceStatusChange,
    props.onPlacedChange,
    props.onSessionError,
  ]);

  const placeAtLastHit = useCallback(() => {
    if (!hasHitRef.current) return;
    const { camera } = get();
    camera.getWorldPosition(tmpCamPosRef.current);
    const cam = tmpCamPosRef.current;
    const hit = anchorPosRef.current;
    baseYawRef.current = computeFacingYaw([cam.x, cam.y, cam.z], [hit.x, hit.y, hit.z]);
    settleRef.current = triggerArDrop(0.18);
    shadowDirtyRef.current = true;
    placedRef.current = true;
    if (reticleRef.current) reticleRef.current.visible = false;
    onPlacedRef.current(true);
  }, [get]);

  useEffect(() => {
    let active = true;
    const { gl } = get();
    const xr = gl.xr;
    void xr
      .setSession(props.session)
      .then(async () => {
        if (!active) return;
        const viewerSpace = await props.session.requestReferenceSpace('viewer');
        if (!active) return;
        if (typeof props.session.requestHitTestSource === 'function') {
          const source = await props.session.requestHitTestSource({ space: viewerSpace });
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
      if (xr.getSession() === props.session) {
        void xr.setSession(null).catch(() => undefined);
      }
    };
  }, [get, props.session]);

  useEffect(() => {
    const handleSelect = () => {
      if (!placedRef.current && hasHitRef.current) {
        placeAtLastHit();
      }
    };
    props.session.addEventListener('select', handleSelect);
    return () => props.session.removeEventListener('select', handleSelect);
  }, [props.session, placeAtLastHit]);

  const lastPlaceNonceRef = useRef(props.placeNonce);
  useEffect(() => {
    if (props.placeNonce !== lastPlaceNonceRef.current) {
      lastPlaceNonceRef.current = props.placeNonce;
      placeAtLastHit();
    }
  }, [props.placeNonce, placeAtLastHit]);

  const lastRepositionNonceRef = useRef(props.repositionNonce);
  useEffect(() => {
    if (props.repositionNonce !== lastRepositionNonceRef.current) {
      lastRepositionNonceRef.current = props.repositionNonce;
      placedRef.current = false;
      settleRef.current = createArSettleState();
      onPlacedRef.current(false);
    }
  }, [props.repositionNonce]);

  useFrame((state, _delta, xrFrame) => {
    const reticle = reticleRef.current;
    const source = hitTestSourceRef.current;
    if (!reticle || !source || placedRef.current || !xrFrame) {
      if (reticle && reticle.visible) reticle.visible = false;
      return;
    }

    const refSpace = state.gl.xr.getReferenceSpace();
    if (!refSpace) return;
    const hits = xrFrame.getHitTestResults(source);
    if (hits.length > 0) {
      const pose = hits[0].getPose(refSpace);
      if (pose) {
        tmpMatRef.current.fromArray(pose.transform.matrix);
        reticle.matrix.copy(tmpMatRef.current);
        reticle.visible = true;
        anchorPosRef.current.setFromMatrixPosition(tmpMatRef.current);
        if (reticleMatRef.current) {
          reticleMatRef.current.opacity = 0.72 + 0.22 * Math.sin(state.clock.elapsedTime * 4.2);
        }
        if (!hasHitRef.current) {
          hasHitRef.current = true;
          onSurfaceRef.current(true);
          onStatusRef.current?.({ found: true, confidence: 1, hint: 'ready' });
        }
        return;
      }
    }

    reticle.visible = false;
    if (hasHitRef.current) {
      hasHitRef.current = false;
      onSurfaceRef.current(false);
      onStatusRef.current?.({ found: false, confidence: 0.2, hint: 'move_steady' });
    }
  });

  return (
    <>
      <ArAdaptiveLighting lightingRef={lightingRef} shadowDirtyRef={shadowDirtyRef} />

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

      <GroundedT101Rig
        placedRef={placedRef}
        scaleMultiplier={props.scaleMultiplier}
        extraYawRad={props.extraYawRad}
        baseYawRef={baseYawRef}
        anchorPosRef={anchorPosRef}
        settleRef={settleRef}
        lightingRef={lightingRef}
        shadowDirtyRef={shadowDirtyRef}
        columnLocalGroupRef={columnLocalGroupRef}
        shellMode={props.shellMode}
        colorMode={props.colorMode}
        distillState={props.distillState}
        overlays={props.overlays}
        probePins={props.probePins}
        autoXray={props.autoXray}
        onImpact={props.onImpact}
        onProximityXrayChange={props.onProximityXrayChange}
      />

      <AimToProbeScanner
        placedRef={placedRef}
        columnLocalGroupRef={columnLocalGroupRef}
        onAimHitChange={props.onAimHitChange}
      />
    </>
  );
}

/** 3D surface scan reticle + flat perspective grid + live tracked desk feature constellation. */
function SurfaceScanReticle({
  placedRef,
  reticlePosRef,
  pointsBufferRef,
  pointsCountRef,
  confidenceRef,
}: {
  placedRef: RefObject<boolean>;
  reticlePosRef: RefObject<THREE.Vector3>;
  pointsBufferRef: RefObject<Float32Array>;
  pointsCountRef: RefObject<number>;
  confidenceRef: RefObject<number>;
}) {
  const reticleGrpRef = useRef<THREE.Group | null>(null);
  const ringMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const ptsGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 3), 3));
    g.setDrawRange(0, 0);
    return g;
  }, []);
  useEffect(() => () => ptsGeo.dispose(), [ptsGeo]);

  useFrame((state) => {
    const isVisible = !placedRef.current;
    if (reticleGrpRef.current) {
      reticleGrpRef.current.visible = isVisible;
      if (isVisible) {
        reticleGrpRef.current.position.copy(reticlePosRef.current);
      }
    }
    if (ringMatRef.current && isVisible) {
      const ready = confidenceRef.current >= 0.55;
      ringMatRef.current.color.set(ready ? '#34d399' : '#fbbf24');
      ringMatRef.current.opacity = 0.65 + 0.25 * Math.sin(state.clock.elapsedTime * 5);
    }
    const attr = ptsGeo.getAttribute('position') as THREE.BufferAttribute;
    const count = isVisible ? pointsCountRef.current : 0;
    if (count > 0) {
      (attr.array as Float32Array).set(pointsBufferRef.current.subarray(0, count * 3));
      attr.needsUpdate = true;
    }
    ptsGeo.setDrawRange(0, count);
  });

  return (
    <>
      <group ref={reticleGrpRef} visible={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
          <ringGeometry args={[0.14, 0.175, 40]} />
          <meshBasicMaterial
            ref={ringMatRef}
            color="#fbbf24"
            transparent
            opacity={0.85}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]}>
          <circleGeometry args={[0.02, 20]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.95} depthWrite={false} />
        </mesh>
        <gridHelper args={[0.72, 6, '#38bdf8', '#94a3b8']} position={[0, 0.001, 0]} />
      </group>

      <points geometry={ptsGeo} frustumCulled={false}>
        <pointsMaterial
          color="#38bdf8"
          size={0.018}
          sizeAttenuation
          transparent
          opacity={0.85}
          depthWrite={false}
        />
      </points>
    </>
  );
}

function VisualInertialStage({
  trackerRef,
  placedRef,
  deskOffsetRef,
  settleRef,
  lightingRef,
  shadowDirtyRef,
  reticlePosRef,
  pointsBufferRef,
  pointsCountRef,
  confidenceRef,
  props,
}: {
  trackerRef: RefObject<VisualInertialTracker>;
  placedRef: RefObject<boolean>;
  deskOffsetRef: RefObject<[number, number]>;
  settleRef: RefObject<ArSettleState>;
  lightingRef: RefObject<ArEnvironmentLighting>;
  shadowDirtyRef: RefObject<boolean>;
  reticlePosRef: RefObject<THREE.Vector3>;
  pointsBufferRef: RefObject<Float32Array>;
  pointsCountRef: RefObject<number>;
  confidenceRef: RefObject<number>;
  props: Omit<T101ArCanvasProps, 'session' | 'cameraStream'>;
}) {
  const columnLocalGroupRef = useRef<THREE.Group | null>(null);
  const baseYawRef = useRef(0);
  const targetCamPos = useMemo(() => new THREE.Vector3(0, 0.72, 0.92), []);
  const targetCamQuat = useMemo(() => new THREE.Quaternion(), []);

  useFrame((state) => {
    const pose = trackerRef.current.getCameraPose();
    targetCamPos.set(pose.position[0], pose.position[1], pose.position[2]);
    targetCamQuat.set(
      pose.quaternion[0],
      pose.quaternion[1],
      pose.quaternion[2],
      pose.quaternion[3],
    );
    state.camera.position.lerp(targetCamPos, 0.35);
    state.camera.quaternion.slerp(targetCamQuat, 0.35);
  });

  return (
    <>
      <ArAdaptiveLighting
        lightingRef={lightingRef}
        shadowDirtyRef={shadowDirtyRef}
        shadowTargetRef={deskOffsetRef}
      />
      <ArHalfRateRenderer />

      <SurfaceScanReticle
        placedRef={placedRef}
        reticlePosRef={reticlePosRef}
        pointsBufferRef={pointsBufferRef}
        pointsCountRef={pointsCountRef}
        confidenceRef={confidenceRef}
      />

      <GroundedT101Rig
        placedRef={placedRef}
        scaleMultiplier={props.scaleMultiplier}
        extraYawRad={props.extraYawRad}
        baseYawRef={baseYawRef}
        deskOffsetRef={deskOffsetRef}
        settleRef={settleRef}
        lightingRef={lightingRef}
        shadowDirtyRef={shadowDirtyRef}
        columnLocalGroupRef={columnLocalGroupRef}
        shellMode={props.shellMode}
        colorMode={props.colorMode}
        distillState={props.distillState}
        overlays={props.overlays}
        probePins={props.probePins}
        autoXray={props.autoXray}
        onImpact={props.onImpact}
        onProximityXrayChange={props.onProximityXrayChange}
      />

      <AimToProbeScanner
        placedRef={placedRef}
        columnLocalGroupRef={columnLocalGroupRef}
        onAimHitChange={props.onAimHitChange}
      />
    </>
  );
}

function CameraPassthroughView(
  props: Omit<T101ArCanvasProps, 'session' | 'cameraStream'> & { cameraStream: MediaStream },
) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackerRef = useRef<VisualInertialTracker>(new VisualInertialTracker());
  const settleRef = useRef<ArSettleState>(createArSettleState());
  const lightingRef = useRef<ArEnvironmentLighting>(DEFAULT_AR_LIGHTING);
  const shadowDirtyRef = useRef(true);
  const deskOffsetRef = useRef<[number, number]>([0, 0]);
  const reticlePosRef = useRef(new THREE.Vector3(0, 0, 0));
  const pointsBufferRef = useRef(new Float32Array(24 * 3));
  const pointsCountRef = useRef(0);
  const confidenceRef = useRef(0);
  const placedRef = useRef(false);

  // Gesture tracking refs (1-finger desk-plane slide, 2-finger pinch scale + twist yaw)
  const gestureRef = useRef<{
    pointers: Map<number, { x: number; y: number }>;
    downTime: number;
    movedPx: number;
    lastPinchDist: number | null;
    lastTwistAngle: number | null;
    lastSlideHit: [number, number, number] | null;
  }>({
    pointers: new Map(),
    downTime: 0,
    movedPx: 0,
    lastPinchDist: null,
    lastTwistAngle: null,
    lastSlideHit: null,
  });

  const onSurfaceRef = useRef(props.onSurfaceFoundChange);
  const onStatusRef = useRef(props.onSurfaceStatusChange);
  const onPlacedRef = useRef(props.onPlacedChange);
  const onScaleRef = useRef(props.onScaleChange);
  const onYawRef = useRef(props.onExtraYawChange);
  const scaleRef = useRef(props.scaleMultiplier);
  const yawRef = useRef(props.extraYawRad);

  useEffect(() => {
    onSurfaceRef.current = props.onSurfaceFoundChange;
    onStatusRef.current = props.onSurfaceStatusChange;
    onPlacedRef.current = props.onPlacedChange;
    onScaleRef.current = props.onScaleChange;
    onYawRef.current = props.onExtraYawChange;
    scaleRef.current = props.scaleMultiplier;
    yawRef.current = props.extraYawRad;
  }, [
    props.onSurfaceFoundChange,
    props.onSurfaceStatusChange,
    props.onPlacedChange,
    props.onScaleChange,
    props.onExtraYawChange,
    props.scaleMultiplier,
    props.extraYawRad,
  ]);

  const anchorAndDrop = useCallback(() => {
    trackerRef.current.anchorAtCurrentReticle();
    deskOffsetRef.current = [0, 0];
    settleRef.current = triggerArDrop(0.18);
    shadowDirtyRef.current = true;
    placedRef.current = true;
    onPlacedRef.current(true);
  }, []);

  // Attach live rear camera stream
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = props.cameraStream;
    void el.play().catch(() => undefined);
    return () => {
      el.srcObject = null;
    };
  }, [props.cameraStream]);

  // Accelerometer + optional gyro listener
  useEffect(() => {
    const isIos =
      typeof navigator !== 'undefined' &&
      (/iPad|iPhone|iPod/i.test(navigator.userAgent) ||
        (/Macintosh/i.test(navigator.userAgent) && (navigator.maxTouchPoints ?? 0) > 1));
    let lastTime = performance.now();

    const handleMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      const now = performance.now();
      const dtS = (now - lastTime) / 1000;
      lastTime = now;
      const screenAngle =
        typeof screen !== 'undefined' && screen.orientation
          ? screen.orientation.angle
          : typeof window !== 'undefined' && typeof (window as unknown as { orientation?: number }).orientation === 'number'
            ? (window as unknown as { orientation: number }).orientation
            : 0;
      const gyroYaw = e.rotationRate?.alpha ?? null;
      trackerRef.current.pushMotionSample(a.x, a.y, a.z, screenAngle, isIos, gyroYaw, dtS);
    };

    window.addEventListener('devicemotion', handleMotion, { passive: true });
    return () => window.removeEventListener('devicemotion', handleMotion);
  }, []);

  // 30 Hz offscreen 128x96 vision + 5 Hz photometric lighting loop
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.width = VI_WIDTH;
    canvas.height = VI_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const gray = new Uint8Array(VI_WIDTH * VI_HEIGHT);
    let lastVideoTime = -1;
    let tick = 0;
    let lastHint: SurfaceGuidanceHint | '' = '';
    let lastConfBucket = -1;

    const id = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      if (video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;
      tick += 1;

      ctx.drawImage(video, 0, 0, VI_WIDTH, VI_HEIGHT);
      const rgba = ctx.getImageData(0, 0, VI_WIDTH, VI_HEIGHT).data;

      // Fast integer luminance conversion
      for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
        gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
      }

      const aspect = window.innerWidth / Math.max(1, window.innerHeight);
      const res = trackerRef.current.processFrame(gray, AR_PASSTHROUGH_FOV, aspect);

      if (res.reticleWorld) {
        reticlePosRef.current.set(res.reticleWorld[0], 0, res.reticleWorld[2]);
      }
      pointsCountRef.current = res.featurePointsCount;
      if (res.featurePointsCount > 0) {
        pointsBufferRef.current.set(res.featurePointsWorld.subarray(0, res.featurePointsCount * 3));
      }
      confidenceRef.current = res.surfaceConfidence;

      // Every 6th frame (~5 Hz) adapt room lighting from live camera video
      if (tick % 6 === 1) {
        const prevDir = lightingRef.current.keyLightDir;
        const nextLight = estimateArEnvironmentLight(rgba, VI_WIDTH, VI_HEIGHT, lightingRef.current);
        lightingRef.current = nextLight;
        if (
          Math.abs(nextLight.keyLightDir[0] - prevDir[0]) > 0.04 ||
          Math.abs(nextLight.keyLightDir[2] - prevDir[2]) > 0.04
        ) {
          shadowDirtyRef.current = true;
        }
      }

      const found = res.guidanceHint === 'ready' || res.surfaceConfidence >= 0.48;
      const confBucket = Math.round(res.surfaceConfidence * 10);
      if (res.guidanceHint !== lastHint || confBucket !== lastConfBucket) {
        lastHint = res.guidanceHint;
        lastConfBucket = confBucket;
        onSurfaceRef.current(found);
        onStatusRef.current?.({
          found,
          confidence: res.surfaceConfidence,
          hint: res.guidanceHint,
        });
      }
    }, 33);

    return () => window.clearInterval(id);
  }, []);

  // Explicit "Drop on desk" button
  const lastPlaceNonceRef = useRef(props.placeNonce);
  useEffect(() => {
    if (props.placeNonce !== lastPlaceNonceRef.current) {
      lastPlaceNonceRef.current = props.placeNonce;
      anchorAndDrop();
    }
  }, [props.placeNonce, anchorAndDrop]);

  // Explicit "Re-anchor" button returns to scan mode
  const lastRepositionNonceRef = useRef(props.repositionNonce);
  useEffect(() => {
    if (props.repositionNonce !== lastRepositionNonceRef.current) {
      lastRepositionNonceRef.current = props.repositionNonce;
      placedRef.current = false;
      trackerRef.current.unanchor();
      deskOffsetRef.current = [0, 0];
      settleRef.current = createArSettleState();
      onPlacedRef.current(false);
    }
  }, [props.repositionNonce]);

  // Helper: intersect screen pointer with horizontal desk plane Y = 0
  const pointerToDeskPlane = useCallback((clientX: number, clientY: number): [number, number, number] | null => {
    const pose = trackerRef.current.getCameraPose();
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const ndcX = (clientX / w) * 2 - 1;
    const ndcY = 1 - (clientY / h) * 2;
    const tanHalfY = Math.tan((AR_PASSTHROUGH_FOV * Math.PI) / 360);
    const tanHalfX = tanHalfY * (w / h);
    const dir = new THREE.Vector3(ndcX * tanHalfX, ndcY * tanHalfY, -1).normalize();
    const q = new THREE.Quaternion(
      pose.quaternion[0],
      pose.quaternion[1],
      pose.quaternion[2],
      pose.quaternion[3],
    );
    dir.applyQuaternion(q);
    return rayIntersectHorizontalPlane(pose.position, [dir.x, dir.y, dir.z], 0);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (g.pointers.size === 1) {
        g.downTime = performance.now();
        g.movedPx = 0;
        g.lastSlideHit = placedRef.current ? pointerToDeskPlane(e.clientX, e.clientY) : null;
        g.lastPinchDist = null;
        g.lastTwistAngle = null;
      } else if (g.pointers.size === 2) {
        const pts = [...g.pointers.values()];
        g.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        g.lastTwistAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        g.lastSlideHit = null;
      }
    },
    [pointerToDeskPlane],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      const prev = g.pointers.get(e.pointerId);
      if (!prev) return;
      g.movedPx += Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
      g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (!placedRef.current) return;

      if (g.pointers.size === 1 && g.lastSlideHit) {
        const hit = pointerToDeskPlane(e.clientX, e.clientY);
        if (hit) {
          const dx = Math.max(-0.25, Math.min(0.25, hit[0] - g.lastSlideHit[0]));
          const dz = Math.max(-0.25, Math.min(0.25, hit[2] - g.lastSlideHit[2]));
          deskOffsetRef.current = [
            Math.max(-2.2, Math.min(2.2, deskOffsetRef.current[0] + dx)),
            Math.max(-2.2, Math.min(2.2, deskOffsetRef.current[1] + dz)),
          ];
          nudgeArSlideSway(settleRef.current, dx, dz);
          shadowDirtyRef.current = true;
          g.lastSlideHit = hit;
        }
      } else if (g.pointers.size === 2) {
        const pts = [...g.pointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        if (g.lastPinchDist && g.lastPinchDist > 10 && onScaleRef.current) {
          const ratio = dist / g.lastPinchDist;
          onScaleRef.current(clampArScaleMultiplier(scaleRef.current * ratio));
        }
        if (g.lastTwistAngle !== null && onYawRef.current) {
          let dAngle = angle - g.lastTwistAngle;
          if (dAngle > Math.PI) dAngle -= Math.PI * 2;
          if (dAngle < -Math.PI) dAngle += Math.PI * 2;
          onYawRef.current(yawRef.current - dAngle);
        }
        g.lastPinchDist = dist;
        g.lastTwistAngle = angle;
      }
    },
    [pointerToDeskPlane],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      g.pointers.delete(e.pointerId);
      if (
        !placedRef.current &&
        g.pointers.size === 0 &&
        g.movedPx < 14 &&
        performance.now() - g.downTime < 450
      ) {
        anchorAndDrop();
      }
      if (g.pointers.size < 2) {
        g.lastPinchDist = null;
        g.lastTwistAngle = null;
      }
      if (g.pointers.size === 0) {
        g.lastSlideHit = null;
      }
    },
    [anchorAndDrop],
  );

  return (
    <div
      className="fixed inset-0 z-40 h-dvh w-screen touch-none overflow-hidden bg-slate-950"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />
      <Canvas
        shadows="percentage"
        dpr={0.82}
        gl={{
          alpha: true,
          antialias: false,
          powerPreference: 'default',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.94,
        }}
        camera={{ fov: AR_PASSTHROUGH_FOV, position: [0, 0.72, 0.92], near: 0.02, far: 25 }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0);
          gl.setClearAlpha(0);
          gl.shadowMap.enabled = true;
          gl.shadowMap.type = THREE.PCFSoftShadowMap;
          gl.shadowMap.autoUpdate = false;
        }}
        style={{ position: 'relative', width: '100%', height: '100%', background: 'transparent' }}
      >
        <VisualInertialStage
          trackerRef={trackerRef}
          placedRef={placedRef}
          deskOffsetRef={deskOffsetRef}
          settleRef={settleRef}
          lightingRef={lightingRef}
          shadowDirtyRef={shadowDirtyRef}
          reticlePosRef={reticlePosRef}
          pointsBufferRef={pointsBufferRef}
          pointsCountRef={pointsCountRef}
          confidenceRef={confidenceRef}
          props={props}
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
        shadows="percentage"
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
          gl.shadowMap.enabled = true;
          gl.shadowMap.type = THREE.PCFSoftShadowMap;
          gl.shadowMap.autoUpdate = false;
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
