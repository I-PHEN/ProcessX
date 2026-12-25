'use client';

/**
 * Arrows riding a set of lines: the Flow view of the plant and of every machine. One instanced mesh for
 * the lot, placed from tables worked out once, so a frame costs one draw call, and nothing while it is off.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { ArrowNow, FlowLine } from '@/lib/three/flowLines';
import { approach } from '@/lib/three/motion';
import { buildPipePath, pipePointAt } from '@/lib/three/pipingKit';
import { useSafeDispose } from '@/lib/three/useDispose';

const NO_RAYCAST = () => null;
/** Distance between the points a line is looked up at (m). */
const STEP = 0.04;
/** An arrow grows with distance, so it reads the same from across the plant as from beside the pipe. */
const PER_METRE_AWAY = 0.0058;
const INSIDE_R = 0.041;

interface Laid {
  line: FlowLine;
  /** Position and rotation every STEP metres: 7 numbers a point. */
  table: Float32Array;
  points: number;
  length: number;
  first: number;
  count: number;
}

function layOut(lines: ReadonlyArray<FlowLine>, spacing: number): { laid: Laid[]; total: number } {
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  let total = 0;
  const laid = lines.map((line): Laid => {
    const path = buildPipePath(line.points, line.radius * 3);
    const points = Math.max(2, Math.ceil(path.length / STEP) + 1);
    const table = new Float32Array(points * 7);
    for (let i = 0; i < points; i++) {
      const { pos, dir } = pipePointAt(path, (i / (points - 1)) * path.length);
      q.setFromUnitVectors(up, dir.normalize());
      table.set([pos.x, pos.y, pos.z, q.x, q.y, q.z, q.w], i * 7);
    }
    const count = Math.max(1, Math.round(path.length / spacing));
    const out = { line, table, points, length: path.length, first: total, count };
    total += count;
    return out;
  });
  return { laid, total };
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

export interface FlowArrowsProps {
  /** Keep the same array while the lines stay put: a new one lays every arrow out again. */
  lines: ReadonlyArray<FlowLine>;
  on: boolean;
  /** What line `i` does now; called every frame, so it fills `out` instead of making something new. */
  read: (i: number, out: ArrowNow) => void;
  /** Distance between arrows (m). */
  spacing?: number;
  /** Seconds to settle on a new speed. */
  settleS?: number;
  /** Small arrows inside see-through pipes, as the home page tour has them. */
  inside?: boolean;
}

export function FlowArrows({ lines, on, read, spacing = 0.72, settleS = 0.6, inside = false }: FlowArrowsProps) {
  const { laid, total } = useMemo(() => layOut(lines, spacing), [lines, spacing]);
  const geo = useMemo(() => arrowGeometry(), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), []);
  useSafeDispose(geo, (g) => g.dispose());
  useSafeDispose(mat, (m) => m.dispose());

  const readRef = useRef(read);
  useLayoutEffect(() => {
    readRef.current = read;
  });
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const motion = useRef<{ speed: Float32Array; at: Float32Array; hue: string[]; now: ArrowNow }>({ speed: new Float32Array(0), at: new Float32Array(0), hue: [], now: { speed: 0, color: '#ffffff' } });
  const scratch = useMemo(() => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), size: new THREE.Vector3(), m: new THREE.Matrix4(), eye: new THREE.Vector3(), color: new THREE.Color() }), []);

  // A new layout keeps its motion fresh: colours are written again on the next frame.
  useEffect(() => {
    motion.current = { speed: new Float32Array(laid.length), at: new Float32Array(laid.length), hue: laid.map(() => ''), now: { speed: 0, color: '#ffffff' } };
  }, [laid]);

  useFrame(({ camera }, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.visible = on;
    const mo = motion.current;
    if (!on || mo.speed.length !== laid.length) return;
    const dt = Math.min(delta, 0.05);
    const { pos, quat, size, m, eye, color } = scratch;
    // The camera where the lines are measured from, so a turned machine sizes its arrows right.
    mesh.worldToLocal(eye.copy(camera.position));
    let recoloured = false;

    for (let li = 0; li < laid.length; li++) {
      const { line, table, length, points, count, first } = laid[li];
      readRef.current(li, mo.now);
      const { speed: target, color: hue } = mo.now;
      mo.speed[li] = mo.speed[li] === 0 ? target : approach(mo.speed[li], target, settleS, dt);
      if (target === 0 && Math.abs(mo.speed[li]) < 0.02) mo.speed[li] = 0;
      const speed = mo.speed[li];
      mo.at[li] = (mo.at[li] + speed * dt + length) % length;

      if (hue !== mo.hue[li]) {
        mo.hue[li] = hue;
        color.set(hue);
        for (let i = 0; i < count; i++) mesh.setColorAt(first + i, color);
        recoloured = true;
      }

      const gap = length / count;
      for (let i = 0; i < count; i++) {
        const s = (i * gap + mo.at[li]) % length;
        const f = (s / length) * (points - 1);
        const k = Math.min(points - 2, Math.floor(f));
        const a = k * 7;
        const t = f - k;
        pos.set(table[a] + (table[a + 7] - table[a]) * t, table[a + 1] + (table[a + 8] - table[a + 1]) * t, table[a + 2] + (table[a + 9] - table[a + 2]) * t);
        quat.set(table[a + 3], table[a + 4], table[a + 5], table[a + 6]);
        // Shrinks away at both ends of its line instead of popping in and out.
        const ends = Math.min(1, s / 0.14, (length - s) / 0.14);
        const full = inside ? INSIDE_R : Math.max(line.outerRadius * 1.4 + 0.03, 0.07, eye.distanceTo(pos) * PER_METRE_AWAY);
        const r = speed === 0 ? 0 : full * Math.max(0, ends);
        size.set(r, speed < 0 ? -r : r, r);
        mesh.setMatrixAt(first + i, m.compose(pos, quat, size));
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (recoloured && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return <instancedMesh key={total} ref={meshRef} args={[geo, mat, total]} frustumCulled={false} raycast={NO_RAYCAST} visible={false} userData={{ noBatch: true, noCollide: true }} />;
}
