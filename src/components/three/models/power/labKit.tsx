'use client';

/** What the power station's three lab models share: picking, ghosting, lighting a part, taking apart, and heat as colour. */
import { type RefObject, useMemo } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { LitMaterials } from '@/lib/three/litMaterials';
import { partFocus } from '@/lib/three/partFocus';
import { createGhostMaterialSet, createIndustrialMaterialSet } from '@/lib/three/pbr';
import type { StageProbeHit } from '@/lib/three/probe';
import { computeTeardownFactors } from '@/lib/three/spatialRegistry';
import type { ColorMode3D, ShellMode, StageOverlays3D } from '@/lib/three/types';
import { useSafeDispose } from '@/lib/three/useDispose';

export const NO_RAYCAST = () => null;
export const MOVING = { noBatch: true };
export const FREE = { noBatch: true, noCollide: true };

export interface LabModelProps<R> {
  result: R;
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  overlays: StageOverlays3D;
  dark?: boolean;
  lowPower?: boolean;
  preview?: boolean;
  selectedPartId?: string | null;
  highlightedPartId?: string | null;
  litPartIds?: readonly string[] | null;
  onPartSelect?: (partId: string | null, hit?: StageProbeHit) => void;
  onPartHover?: (part: { id: string; label: string } | null) => void;
}

export function useLabKit<R>(p: LabModelProps<R>) {
  const { dark = false, overlays, preview = false } = p;
  const own = useMemo(() => {
    const set = createIndustrialMaterialSet(dark);
    return { set, ghosts: createGhostMaterialSet(set), lit: new LitMaterials() };
  }, [dark]);
  useSafeDispose(own, (o) => {
    o.lit.dispose();
    o.set.dispose();
  });
  const litSet = useMemo(() => own.lit.setOf(own.set), [own]);
  const focus = partFocus(p.highlightedPartId, p.selectedPartId, p.litPartIds);
  const ghosted = (id: string) => Boolean(overlays.ghost && focus.id && !focus.has(id));
  const isLit = (id: string) => Boolean(overlays.ghost && focus.has(id));
  return {
    set: own.set,
    ghosted,
    /** Something other than the whole machine is being looked at. */
    pointing: Boolean(focus.id && (overlays.ghost || overlays.isolate)),
    shown: (id: string) => !overlays.isolate || !focus.id || focus.has(id),
    mat: (id: string, m: THREE.Material): THREE.Material => (ghosted(id) ? own.ghosts.ghostSteel : isLit(id) ? own.lit.of(m) : m),
    setFor: (id: string) => (ghosted(id) ? own.ghosts : isLit(id) ? litSet : own.set),
    ghost: (id: string) => (ghosted(id) ? own.ghosts.ghostSteel : undefined),
    bind: (id: string, label: string) =>
      preview
        ? {}
        : {
            onClick: (e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation();
              p.onPartSelect?.(p.selectedPartId === id ? null : id, { partId: id, point: [e.point.x, e.point.y, e.point.z] });
            },
            onPointerOver: (e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              p.onPartHover?.({ id, label });
            },
            onPointerOut: (e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              p.onPartHover?.(null);
            },
          },
  };
}

export const toward = (from: number, to: number, tau: number, dt: number) => from + (to - from) * (1 - Math.exp(-dt / tau));

/** Moves a group part of the way along its teardown path. */
export function slide(ref: RefObject<THREE.Object3D | null>, move: readonly [number, number, number], u: number, home: readonly [number, number, number] = [0, 0, 0]): void {
  ref.current?.position.set(home[0] + move[0] * u, home[1] + move[1] * u, home[2] + move[2] * u);
}
export { computeTeardownFactors };

const COLD = new THREE.Color('#2563eb');
const COOL = new THREE.Color('#22c55e');
const WARM = new THREE.Color('#f59e0b');
const HOT = new THREE.Color('#ef4444');
/** 0 cold to 1 hot, as the other labs colour heat. */
export function heatColor(u: number, out: THREE.Color): THREE.Color {
  const v = Math.max(0, Math.min(1, u));
  if (v < 0.33) return out.copy(COLD).lerp(COOL, v / 0.33);
  if (v < 0.7) return out.copy(COOL).lerp(WARM, (v - 0.33) / 0.37);
  return out.copy(WARM).lerp(HOT, (v - 0.7) / 0.3);
}

/** Writes one colour per vertex from its position; null puts the plain material back. */
export function paint(g: THREE.BufferGeometry, colour: ((x: number, y: number, z: number, out: THREE.Color) => void) | null): void {
  const pos = g.getAttribute('position');
  let attr = g.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!attr) {
    attr = new THREE.BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3);
    g.setAttribute('color', attr);
  }
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    if (colour) colour(pos.getX(i), pos.getY(i), pos.getZ(i), c);
    else c.setRGB(1, 1, 1);
    attr.setXYZ(i, c.r, c.g, c.b);
  }
  attr.needsUpdate = true;
}
