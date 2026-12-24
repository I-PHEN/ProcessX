'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Sparkles } from 'lucide-react';
import * as THREE from 'three';
import type { SpatialTarget } from '@/lib/three/spatialRegistry';

const NO_RAYCAST = () => null;

/** The offer that floats beside a part the student has just picked. */
export interface AskPartBubble {
  /** Counts offers, so each one gets its own five seconds. */
  nth: number;
  label: string;
  onAsk: () => void;
  onFade: () => void;
}

/** Lets the camera arrive before the bubble does. */
const APPEAR_MS = 600;
const STAY_MS = 5000;
const FADE_MS = 300;

/** "Ask Gibbs about the plate pack": leaves by itself, but never while someone is pointing at it. */
function AskBubble({ ask, dark }: { ask: AskPartBubble; dark: boolean }) {
  const [phase, setPhase] = useState<'coming' | 'shown' | 'leaving'>('coming');
  const [held, setHeld] = useState(false);
  const { onFade } = ask;
  const shown = phase === 'shown';
  useEffect(() => {
    if (held) return;
    const t =
      phase === 'coming'
        ? window.setTimeout(() => setPhase('shown'), APPEAR_MS)
        : phase === 'shown'
          ? window.setTimeout(() => setPhase('leaving'), STAY_MS)
          : window.setTimeout(onFade, FADE_MS);
    return () => window.clearTimeout(t);
  }, [held, onFade, phase]);
  const hold = (on: boolean) => () => {
    setHeld(on);
    if (on) setPhase('shown');
  };
  return (
    <button
      type="button"
      data-testid="ask-part"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerEnter={hold(true)}
      onPointerLeave={hold(false)}
      onFocus={hold(true)}
      onBlur={hold(false)}
      onClick={(e) => {
        // Or the stage takes it for a tap beside the machine and puts the part out.
        e.stopPropagation();
        ask.onAsk();
      }}
      className={`focus-ring inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2.5 text-[13.5px] font-semibold shadow-lg transition-opacity ${
        shown ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
      }`}
      style={{
        transitionDuration: `${FADE_MS}ms`,
        backgroundColor: dark ? '#12161C' : '#FFFFFF',
        borderColor: dark ? 'rgba(245, 158, 11, 0.55)' : 'rgba(180, 83, 9, 0.45)',
        color: dark ? '#F8FAFC' : '#0F172A',
      }}
    >
      <Sparkles className="h-4 w-4" style={{ color: dark ? '#F59E0B' : '#B45309' }} aria-hidden="true" />
      {ask.label}
    </button>
  );
}

const scratch = new THREE.Vector3();
/** Below the header, the View menu and the Probe and Missions buttons; phones stack them higher. */
const clearTop = (width: number) => (width < 768 ? 250 : 210);

/** A dot on the part in view, and for a few seconds the offer to ask Gibbs about it. */
export const PartMarker = memo(function PartMarker({
  target,
  ask,
  dark,
  drawerPx,
}: {
  target: SpatialTarget;
  ask: AskPartBubble | null;
  dark: boolean;
  /** Width of an open side drawer (desktop). */
  drawerPx: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const lift = Math.min(0.4, target.boundsSize[1] / 2);
  const [ax, ay, az] = target.anchor;
  const top = useMemo(() => new THREE.Vector3(ax, ay + lift, az), [ax, ay, az, lift]);
  // Kept on the clear part of the screen, written straight to the DOM.
  useFrame(({ camera, size }) => {
    const box = boxRef.current;
    if (!box) return;
    const p = scratch.copy(top).project(camera);
    const x = ((p.x + 1) / 2) * size.width;
    const y = ((1 - p.y) / 2) * size.height;
    const half = box.offsetWidth / 2 + 10;
    const right = size.width - (size.width >= 768 ? drawerPx : 0) - half;
    const dx = Math.max(half, Math.min(Math.max(half, right), x)) - x;
    const dy = Math.max(clearTop(size.width), y) - y;
    box.style.transform = `translate(calc(-50% + ${Math.round(dx)}px), ${Math.round(dy)}px)`;
  });
  return (
    <group position={target.anchor}>
      <mesh raycast={NO_RAYCAST} renderOrder={12}>
        <sphereGeometry args={[0.022, 10, 8]} />
        <meshBasicMaterial color={dark ? '#F59E0B' : '#B45309'} depthTest={false} />
      </mesh>
      {ask && (
        <Html position={[0, lift, 0]} zIndexRange={[19, 15]} eps={0.01}>
          <div className="pointer-events-none relative h-0 w-0">
            <div ref={boxRef} className="absolute bottom-4 left-0 w-max">
              <AskBubble key={ask.nth} ask={ask} dark={dark} />
            </div>
          </div>
        </Html>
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
