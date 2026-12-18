'use client';

/**
 * Every chemical particle on the stage in one instanced mesh: one draw call while shown, none while
 * hidden. Drawn without depth testing, like probe pins, so they read through pipe walls and closed
 * shells as a teaching overlay. The mix follows the tracks it is given; a change of streams fades
 * the old ones out first.
 */

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  CHEMICAL_COLORS,
  CHEMICAL_SPECIES,
  MAX_CHEMICAL_PARTICLES,
  particleSeed,
  pickSpeciesAt,
  stepParticleFade,
  type ChemicalSpecies,
  type ChemicalTrack,
  type ParticleFade,
} from '@/lib/three/chemicalParticles';
import { useSafeDispose } from '@/lib/three/useDispose';

const NO_RAYCAST = () => null;

export function ChemicalParticles({ tracks }: { tracks: ChemicalTrack[] | null }) {
  const geo = useMemo(() => new THREE.IcosahedronGeometry(0.035, 1), []);
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, depthWrite: false, toneMapped: false }),
    [],
  );
  useSafeDispose(geo, (g) => g.dispose());
  useSafeDispose(mat, (m) => m.dispose());

  const colors = useMemo(
    () =>
      Object.fromEntries(CHEMICAL_SPECIES.map((s) => [s, new THREE.Color(CHEMICAL_COLORS[s])])) as Record<
        ChemicalSpecies,
        THREE.Color
      >,
    [],
  );
  const curves = useMemo(() => new WeakMap<ChemicalTrack['points'], THREE.CurvePath<THREE.Vector3>>(), []);
  const scratch = useMemo(() => ({ pos: new THREE.Vector3(), dummy: new THREE.Object3D() }), []);

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const wantedRef = useRef<{ tracks: ChemicalTrack[] | null; key: string | null }>({ tracks: null, key: null });
  const shownRef = useRef<ChemicalTrack[] | null>(null);
  const fadeRef = useRef<ParticleFade>({ shownKey: null, level: 0 });
  const clockRef = useRef(0);

  // The stream key is built here, once per change, not every frame.
  useEffect(() => {
    wantedRef.current = {
      tracks,
      key: tracks && tracks.length > 0 ? tracks.map((t) => t.id).join('|') : null,
    };
  }, [tracks]);

  const curveFor = (t: ChemicalTrack): THREE.CurvePath<THREE.Vector3> => {
    let c = curves.get(t.points);
    if (!c) {
      c = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 1; i < t.points.length; i++) {
        const [ax, ay, az] = t.points[i - 1];
        const [bx, by, bz] = t.points[i];
        c.add(new THREE.LineCurve3(new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz)));
      }
      curves.set(t.points, c);
    }
    return c;
  };

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const { tracks: wanted, key: wantedKey } = wantedRef.current;
    // Idle: nothing shown, nothing wanted. No work, no draw.
    if (wantedKey === null && fadeRef.current.shownKey === null) {
      mesh.visible = false;
      return;
    }
    const dt = Math.min(delta, 0.05);
    const fade = stepParticleFade(fadeRef.current, wantedKey, dt);
    fadeRef.current = fade;
    // Same streams: take the newest mix at once (it follows the solver live).
    if (fade.shownKey === wantedKey) shownRef.current = wanted;
    const shown = fade.shownKey ? shownRef.current : null;
    if (!shown || fade.level <= 0.001) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    clockRef.current = (clockRef.current + dt) % 10_000;
    let n = 0;
    for (const t of shown) {
      if (t.count <= 0 || t.points.length < 2) continue;
      const curve = curveFor(t);
      for (let i = 0; i < t.count && n < MAX_CHEMICAL_PARTICLES; i++, n++) {
        const u = (i / t.count + clockRef.current * t.speed) % 1;
        curve.getPointAt(u, scratch.pos);
        const a = particleSeed(i + 7) * Math.PI * 2;
        const r = t.spread * Math.sqrt(particleSeed(i + 13));
        scratch.dummy.position.set(
          scratch.pos.x + Math.cos(a) * r,
          scratch.pos.y + Math.sin(a) * r * 0.5,
          scratch.pos.z + Math.sin(a) * r,
        );
        scratch.dummy.scale.setScalar(fade.level);
        scratch.dummy.updateMatrix();
        mesh.setMatrixAt(n, scratch.dummy.matrix);
        mesh.setColorAt(n, colors[pickSpeciesAt(t.from, t.to, u, particleSeed(i))]);
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geo, mat, MAX_CHEMICAL_PARTICLES]}
      frustumCulled={false}
      raycast={NO_RAYCAST}
      renderOrder={13}
      visible={false}
    />
  );
}
