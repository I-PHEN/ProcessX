'use client';

import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { Eye, Layers, Sparkles, X } from 'lucide-react';
import type { SpatialTarget } from '@/lib/three/spatialRegistry';
import type { ShellMode } from '@/lib/three/types';
import { HIDDEN_LAYER } from '@/lib/three/staticBatcher';

const NO_RAYCAST = () => null;

function isOpaqueSolidHit(obj: THREE.Object3D): boolean {
  const mesh = obj as THREE.Mesh;
  if (!mesh.isMesh) return false;
  const mat = mesh.material;
  if (Array.isArray(mat)) {
    return mat.some((m) => Boolean(m && m.visible !== false && !m.transparent));
  }
  return Boolean(mat && mat.visible !== false && !mat.transparent);
}

export interface SpatialCalloutProps {
  target: SpatialTarget;
  telemetryText?: string | null;
  dark: boolean;
  lowPower: boolean;
  ghostActive: boolean;
  isolateActive: boolean;
  shellMode: ShellMode;
  onToggleGhost?: () => void;
  onToggleIsolate?: () => void;
  onAskGibbs?: (prompt: string) => void;
  onClose?: () => void;
}

/**
 * Single active 3D CAD elbow leader-line callout anchored to the selected/AI-focused part.
 * Occlusion fading writes directly to DOM ref inside useFrame (zero React re-renders, no backdrop blur).
 */
export const SpatialCallout = memo(function SpatialCallout({
  target,
  telemetryText,
  dark,
  lowPower,
  ghostActive,
  isolateActive,
  shellMode,
  onToggleGhost,
  onToggleIsolate,
  onAskGibbs,
  onClose,
}: SpatialCalloutProps) {
  const scene = useThree((s) => s.scene);
  const viewportWidth = useThree((s) => s.size.width);
  const compactMobile = viewportWidth < 768;
  const cardDomRef = useRef<HTMLDivElement | null>(null);
  const lastCamPosRef = useRef(new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN));
  const frameCounterRef = useRef(0);
  const forceCheckRef = useRef(true);

  const raycasterRef = useRef<THREE.Raycaster | null>(null);
  const anchorVecRef = useRef<THREE.Vector3 | null>(null);
  const dirVecRef = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    forceCheckRef.current = true;
  }, [target.id, target.anchor[0], target.anchor[1], target.anchor[2], lowPower, ghostActive, isolateActive, shellMode]);

  const [dx, dy, dz] = target.calloutOffset;
  const linePoints = useMemo<Array<[number, number, number]>>(
    () => [
      [0, 0, 0],
      [dx * 0.55, dy, dz * 0.55],
      [dx, dy, dz],
    ],
    [dx, dy, dz],
  );
  const tipPos = useMemo<[number, number, number]>(() => [dx, dy, dz], [dx, dy, dz]);

  useFrame((state) => {
    const el = cardDomRef.current;
    if (!el) return;

    if (lowPower || ghostActive || isolateActive || shellMode === 'glass') {
      if (el.style.opacity !== '1') el.style.opacity = '1';
      return;
    }

    const cam = state.camera;
    const camMoved = cam.position.distanceToSquared(lastCamPosRef.current) > 1e-4;
    frameCounterRef.current = (frameCounterRef.current + 1) & 7;
    if (!forceCheckRef.current && !camMoved && frameCounterRef.current !== 0) {
      return;
    }
    if (!forceCheckRef.current && !camMoved) {
      return;
    }

    forceCheckRef.current = false;
    lastCamPosRef.current.copy(cam.position);

    const anchorVec = (anchorVecRef.current ??= new THREE.Vector3());
    const dirVec = (dirVecRef.current ??= new THREE.Vector3());
    if (!raycasterRef.current) {
      raycasterRef.current = new THREE.Raycaster();
      // Still parts are drawn by merged batches; the real, pickable meshes sit on HIDDEN_LAYER.
      raycasterRef.current.layers.enable(HIDDEN_LAYER);
    }
    const raycaster = raycasterRef.current;

    anchorVec.set(target.anchor[0], target.anchor[1], target.anchor[2]);
    dirVec.subVectors(anchorVec, cam.position);
    const distToAnchor = dirVec.length();
    if (distToAnchor <= 0.35) {
      el.style.opacity = '1';
      return;
    }

    dirVec.divideScalar(distToAnchor);
    raycaster.set(cam.position, dirVec);
    raycaster.near = 0.05;
    raycaster.far = Math.max(0.1, distToAnchor - 0.28);

    const hits = raycaster.intersectObjects(scene.children, true);
    let occluded = false;
    for (let i = 0; i < hits.length; i++) {
      if (isOpaqueSolidHit(hits[i].object)) {
        occluded = true;
        break;
      }
    }

    const nextOpacity = occluded ? '0.45' : '1';
    if (el.style.opacity !== nextOpacity) {
      el.style.opacity = nextOpacity;
    }
  });

  const accentHex = dark ? '#F59E0B' : '#B45309';
  const cardBg = dark ? 'rgba(18, 22, 28, 0.94)' : 'rgba(255, 255, 255, 0.96)';
  const cardBorder = dark ? 'rgba(245, 158, 11, 0.42)' : 'rgba(180, 83, 9, 0.34)';
  const titleColor = dark ? '#F8FAFC' : '#0F172A';
  const subBg = dark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(241, 245, 249, 0.95)';
  const subText = dark ? '#CBD5E1' : '#334155';
  const neutralBorder = dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.14)';

  return (
    <group position={target.anchor}>
      {/* Anchor ring/dot directly on hardware target */}
      <mesh raycast={NO_RAYCAST} renderOrder={12}>
        <sphereGeometry args={[0.022, 10, 8]} />
        <meshBasicMaterial color={accentHex} depthTest={false} />
      </mesh>

      {!compactMobile && (
        <>
          {/* Crisp 3-point CAD elbow leader line */}
          <Line
            points={linePoints}
            color={accentHex}
            lineWidth={1.6}
            transparent
            opacity={0.92}
            depthTest={false}
            renderOrder={12}
            raycast={NO_RAYCAST}
          />

          <Html position={tipPos} zIndexRange={[18, 14]} eps={0.01}>
        <div
          ref={cardDomRef}
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto w-[216px] rounded-[13px] border p-2.5 shadow-lg transition-opacity duration-150"
          style={{
            backgroundColor: cardBg,
            borderColor: cardBorder,
            color: titleColor,
            opacity: 1,
          }}
        >
          <div className="flex items-start justify-between gap-1.5">
            <div className="min-w-0">
              <div
                className="truncate text-[11.5px] font-medium"
                style={{ color: accentHex }}
              >
                {target.tag}
              </div>
              <div className="mt-0.5 truncate text-[12px] font-bold leading-tight">
                {target.title}
              </div>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close 3D part callout"
                className="focus-ring shrink-0 rounded-md border p-0.5 transition-opacity hover:opacity-80"
                style={{ borderColor: neutralBorder, color: subText }}
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>

          {telemetryText && (
            <div
              className="mt-1.5 truncate rounded-lg border px-2 py-0.5 font-mono text-[10px] font-bold"
              style={{ backgroundColor: subBg, borderColor: neutralBorder, color: titleColor }}
            >
              {telemetryText}
            </div>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-1">
            {onToggleGhost && (
              <button
                type="button"
                onClick={onToggleGhost}
                aria-pressed={ghostActive}
                className="focus-ring inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-extrabold tracking-wider"
                style={{
                  borderColor: ghostActive ? accentHex : neutralBorder,
                  backgroundColor: ghostActive ? 'rgba(245, 158, 11, 0.16)' : subBg,
                  color: ghostActive ? accentHex : subText,
                }}
              >
                <Layers className="h-2.5 w-2.5" aria-hidden="true" />
                {ghostActive ? 'GHOSTING' : 'Ghost others'}
              </button>
            )}

            {onToggleIsolate && (
              <button
                type="button"
                onClick={onToggleIsolate}
                aria-pressed={isolateActive}
                className="focus-ring inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-extrabold tracking-wider"
                style={{
                  borderColor: isolateActive ? accentHex : neutralBorder,
                  backgroundColor: isolateActive ? 'rgba(245, 158, 11, 0.16)' : subBg,
                  color: isolateActive ? accentHex : subText,
                }}
              >
                <Eye className="h-2.5 w-2.5" aria-hidden="true" />
                {isolateActive ? 'Show all' : 'Isolate'}
              </button>
            )}

            {onAskGibbs && (
              <button
                type="button"
                onClick={() =>
                  onAskGibbs(
                    `Explain ${target.tag} (${target.title}) and its role in the current operating state.`,
                  )
                }
                className="focus-ring inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-extrabold tracking-wider"
                style={{
                  borderColor: cardBorder,
                  backgroundColor: dark ? 'rgba(245, 158, 11, 0.14)' : 'rgba(245, 158, 11, 0.12)',
                  color: accentHex,
                }}
              >
                <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                Ask Gibbs
              </button>
            )}
          </div>
        </div>
      </Html>
        </>
      )}
    </group>
  );
});

export interface PidTagsOverlayProps {
  targets: SpatialTarget[];
  activeTargetId: string | null;
  dark: boolean;
  onSelectPart?: (id: string) => void;
}

/**
 * Lightweight optional TAGS overlay rendering at most 6 top-level P&ID equipment badges.
 * Strictly avoids backdrop-filter blur to keep 60 FPS orbit performance intact.
 */
export const PidTagsOverlay = memo(function PidTagsOverlay({
  targets,
  activeTargetId,
  dark,
  onSelectPart,
}: PidTagsOverlayProps) {
  const pillBg = dark ? 'rgba(18, 22, 28, 0.9)' : 'rgba(255, 255, 255, 0.94)';
  const pillBorder = dark ? 'rgba(245, 158, 11, 0.36)' : 'rgba(15, 23, 42, 0.22)';
  const pillColor = dark ? '#F8FAFC' : '#0F172A';
  const tagAccent = dark ? '#F59E0B' : '#B45309';

  return (
    <>
      {targets.slice(0, 6).map((t) => {
        if (t.id === activeTargetId) return null;
        return (
          <Html key={t.id} position={t.anchor} center zIndexRange={[10, 6]} eps={0.02}>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onSelectPart?.(t.id)}
              title={`${t.tag} · ${t.title}`}
              className="focus-ring pointer-events-auto inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px] font-medium shadow-sm transition-transform hover:scale-105"
              style={{
                backgroundColor: pillBg,
                borderColor: pillBorder,
                color: pillColor,
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: tagAccent }}
                aria-hidden="true"
              />
              {t.tag}
            </button>
          </Html>
        );
      })}
    </>
  );
});
