'use client';

/**
 * The Flow view of the whole plant: arrows riding every line from the feed tank to the product tank,
 * with the cooling water in blue. One instanced mesh for the lot, placed from tables worked out once,
 * so a frame costs a few hundred copies and one draw call, and nothing at all while it is off.
 */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { plantFlowRoutes, shownSpeed, type FlowRoute, type FlowRouteSetup } from '@/lib/plant/flowRoutes';
import type { FlowKind, FlowNow, SteadyFlow } from '@/lib/plant/flows';
import { approach } from '@/lib/three/motion';
import { buildPipePath, pipePointAt } from '@/lib/three/pipingKit';
import type { PlantBay3dState } from '@/lib/three/types';
import { useSafeDispose } from '@/lib/three/useDispose';

const NO_RAYCAST = () => null;
/** Distance between arrows, and between the points a line is looked up at (m). */
const SPACING = 0.72;
const STEP = 0.04;
/** An arrow grows with distance, so it reads the same from across the plant as from beside the pipe. */
const PER_METRE_AWAY = 0.0058;
const INSIDE_R = 0.041;
const VAPOUR = '#fbbf24';
const WATER_IN = '#22d3ee';
const WATER_OUT = '#0e9bb5';
const FROM_TANK: ReadonlySet<FlowKind> = new Set(['fill', 'sendout', 's5_cooled', 's5_bypass', 'cw_e104']);

interface Line {
  route: FlowRoute;
  /** Position and rotation every STEP metres: 7 numbers a point. */
  table: Float32Array;
  points: number;
  length: number;
  first: number;
  count: number;
}

function layOut(setup: FlowRouteSetup): { lines: Line[]; total: number } {
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  let total = 0;
  const lines = plantFlowRoutes(setup).map((route): Line => {
    const path = buildPipePath(route.points, route.radius * 3);
    const points = Math.max(2, Math.ceil(path.length / STEP) + 1);
    const table = new Float32Array(points * 7);
    for (let i = 0; i < points; i++) {
      const { pos, dir } = pipePointAt(path, (i / (points - 1)) * path.length);
      q.setFromUnitVectors(up, dir.normalize());
      table.set([pos.x, pos.y, pos.z, q.x, q.y, q.z, q.w], i * 7);
    }
    const count = Math.max(1, Math.round(path.length / SPACING));
    const line = { route, table, points, length: path.length, first: total, count };
    total += count;
    return line;
  });
  return { lines, total };
}

function heat(tempC: number): string {
  if (tempC < 45) return '#38bdf8';
  return tempC < 64 ? '#f59e0b' : '#ef4444';
}

/** A cone one unit wide and pointing along +y, darker toward its base so it reads as solid without lights. */
function arrowGeometry(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(1, 2.9, 12, 1);
  const pos = g.getAttribute('position');
  const shade = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const s = 0.62 + 0.38 * ((pos.getY(i) + 1.45) / 2.9) - (pos.getZ(i) < 0 ? 0.08 : 0);
    shade.set([s, s, s], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  return g;
}

export interface PlantFlowArrowsProps {
  state?: PlantBay3dState;
  on: boolean;
  /** Just these lines; all of them when left out. */
  only?: ReadonlySet<string>;
  /** Small arrows inside see-through pipes, as the home page tour has them. */
  inside?: boolean;
}

export function PlantFlowArrows({ state, on, only, inside = false }: PlantFlowArrowsProps) {
  const stages = state?.distillState.stages ?? 12;
  const feedStage = state?.distillState.feedStage ?? 6;
  const tubePasses = state?.hxState.tubePasses === 1 ? 1 : 2;
  const { lines, total } = useMemo(() => layOut({ stages, feedStage, tubePasses }), [stages, feedStage, tubePasses]);

  const geo = useMemo(() => arrowGeometry(), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true }), []);
  useSafeDispose(geo, (g) => g.dispose());
  useSafeDispose(mat, (m) => m.dispose());

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const motion = useRef<{ speed: Float32Array; at: Float32Array; hue: string[] }>({ speed: new Float32Array(0), at: new Float32Array(0), hue: [] });
  const scratch = useMemo(() => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), size: new THREE.Vector3(), m: new THREE.Matrix4(), color: new THREE.Color() }), []);

  // A new layout keeps its motion fresh: colours are written again on the next frame.
  useEffect(() => {
    motion.current = { speed: new Float32Array(lines.length), at: new Float32Array(lines.length), hue: lines.map(() => '') };
  }, [lines]);

  useFrame(({ camera }, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.visible = on;
    const mo = motion.current;
    if (!on || !state?.flows || mo.speed.length !== lines.length) return;
    const dt = Math.min(delta, 0.05);
    const { pos, quat, size, m, color } = scratch;
    let recoloured = false;

    lines.forEach((line, li) => {
      const { route, table } = line;
      const now = FROM_TANK.has(route.kind) ? tankFlow(route.kind, state) : state.flows![route.kind as SteadyFlow];
      const target = only && !only.has(route.id) ? 0 : shownSpeed(now.m3s, route.radius);
      mo.speed[li] = mo.speed[li] === 0 ? target : approach(mo.speed[li], target, 0.6, dt);
      if (target === 0 && mo.speed[li] < 0.02) mo.speed[li] = 0;
      mo.at[li] = (mo.at[li] + mo.speed[li] * dt) % line.length;

      const hue = route.water ? (route.water === 'in' ? WATER_IN : WATER_OUT) : now.vapour ? VAPOUR : heat(now.tempC);
      if (hue !== mo.hue[li]) {
        mo.hue[li] = hue;
        color.set(hue);
        for (let i = 0; i < line.count; i++) mesh.setColorAt(line.first + i, color);
        recoloured = true;
      }

      const gap = line.length / line.count;
      for (let i = 0; i < line.count; i++) {
        const s = (i * gap + mo.at[li]) % line.length;
        const f = (s / line.length) * (line.points - 1);
        const k = Math.min(line.points - 2, Math.floor(f));
        const a = k * 7;
        const t = f - k;
        pos.set(table[a] + (table[a + 7] - table[a]) * t, table[a + 1] + (table[a + 8] - table[a + 1]) * t, table[a + 2] + (table[a + 9] - table[a + 2]) * t);
        quat.set(table[a + 3], table[a + 4], table[a + 5], table[a + 6]);
        // Shrinks away at both ends of its line instead of popping in and out.
        const ends = Math.min(1, s / 0.14, (line.length - s) / 0.14);
        const full = inside ? INSIDE_R : Math.max(route.outerRadius * 2.1, 0.07, camera.position.distanceTo(pos) * PER_METRE_AWAY);
        const r = mo.speed[li] === 0 ? 0 : full * ends;
        size.set(r, r, r);
        mesh.setMatrixAt(line.first + i, m.compose(pos, quat, size));
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (recoloured && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return <instancedMesh key={total} ref={meshRef} args={[geo, mat, total]} frustumCulled={false} raycast={NO_RAYCAST} visible={false} userData={{ noBatch: true, noCollide: true }} />;
}

const tankNow: FlowNow = { m3s: 0, tempC: 25, vapour: false };

/** Flows of the running tank farm, read live. Fills one shared object: called every frame. */
function tankFlow(kind: FlowKind, state: PlantBay3dState): FlowNow {
  const sim = state.tankSim;
  const cooler = state.productCooler?.cooler;
  const s5 = state.flows!.s5;
  tankNow.m3s = 0;
  tankNow.tempC = 25;
  if (kind === 'fill' && sim) {
    tankNow.m3s = sim.tanks.t100.inM3h / 3600;
    tankNow.tempC = sim.tanks.t100.tempC;
  } else if (kind === 'sendout' && sim) {
    tankNow.m3s = sim.tanks.t102.outM3h / 3600;
    tankNow.tempC = sim.tanks.t102.tempC;
  } else if (kind === 's5_cooled') {
    tankNow.m3s = s5.m3s;
    tankNow.tempC = cooler?.hotOutC ?? s5.tempC;
  } else if (kind === 's5_bypass') {
    tankNow.m3s = cooler ? s5.m3s * (1 - cooler.throughFrac) : 0;
    tankNow.tempC = s5.tempC;
  } else if (kind === 'cw_e104') tankNow.m3s = (cooler?.cwKgS ?? 0) / 1000;
  return tankNow;
}
