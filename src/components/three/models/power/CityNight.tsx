'use client';

/**
 * The night around the power station: sky, river, the city on the far bank and the lines that reach it. Nine
 * draw calls. Every frame it eases six numbers, one per district, and the graphics card does the rest.
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { CITY_PLOTS, WATER_Y } from '@/lib/power/layout';
import type { PowerLive } from '@/lib/power/live';
import { DISTRICTS } from '@/lib/power/evening';
import { useSafeDispose } from '@/lib/three/useDispose';
import { getPowerGeos, seededQuads } from './powerGeometry';
import {
  createCityMaterial, createDropsMaterial, createGlowMaterial, createNeonMaterial, createPulseMaterial, createRiverMaterial, createSkyMaterial, type SceneUniforms,
} from './powerShaders';

const NO_RAYCAST = () => null;
const FREE = { noCollide: true, noBatch: true };

function makeMaterials(u: SceneUniforms) {
  const travel = { value: 0 };
  const fall = { value: 0 };
  const rain = { value: 0 };
  return {
    travel, fall, rain,
    sky: createSkyMaterial(u), river: createRiverMaterial(u),
    city: createCityMaterial(u, false, WATER_Y), cityBelow: createCityMaterial(u, true, WATER_Y),
    neon: createNeonMaterial(u, false, WATER_Y), neonBelow: createNeonMaterial(u, true, WATER_Y),
    glow: createGlowMaterial(u), pulse: createPulseMaterial(u, travel),
    drops: createDropsMaterial(u, fall, rain, { box: [15, 13, 13], size: [0.02, 0.9], color: '#b4cdf2', alpha: 0.36 }),
    hill: new THREE.MeshLambertMaterial({ color: '#0d1220' }),
    wire: new THREE.LineBasicMaterial({ color: '#6d7a92', fog: false }),
    pick: new THREE.MeshBasicMaterial(),
  };
}

export function CityNight({ live, uniforms: u, lowPower, onPick, onHover }: {
  live: PowerLive;
  uniforms: SceneUniforms;
  lowPower: boolean;
  onPick?: (id: string) => void;
  onHover?: (part: { id: string; label: string } | null) => void;
}) {
  const g = getPowerGeos();
  const m = useMemo(() => makeMaterials(u), [u]);
  useSafeDispose(m, (x) => Object.values(x).forEach((v) => { if (v instanceof THREE.Material) v.dispose(); }));
  // The houses carry their district, seed and style per instance.
  const houseGeo = useMemo(() => {
    const geo = g.house.clone();
    geo.setAttribute('aHouse', new THREE.InstancedBufferAttribute(g.city.house, 4));
    return geo;
  }, [g]);
  const rainGeo = useMemo(() => seededQuads(lowPower ? 380 : 1000, false), [lowPower]);
  useSafeDispose(houseGeo, (x) => x.dispose());
  useSafeDispose(rainGeo, (x) => x.dispose());
  const houses = useRef<THREE.InstancedMesh>(null);
  const below = useRef<THREE.InstancedMesh>(null);
  const rainRef = useRef<THREE.Mesh>(null);
  useLayoutEffect(() => {
    for (const mesh of [houses.current, below.current]) {
      if (!mesh) continue;
      (mesh.instanceMatrix.array as Float32Array).set(g.city.matrices);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }, [g]);

  // The far bank is further away than any lab wall; the shared camera gets its own reach back on the way out.
  const camera = useThree((s) => s.camera);
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const { far, near } = cam;
    cam.far = 190;
    cam.near = 0.12;
    cam.updateProjectionMatrix();
    return () => {
      cam.far = far;
      cam.near = near;
      cam.updateProjectionMatrix();
    };
  }, [camera]);

  const t = useRef({ flashIn: 1.2, seed: 1, stutter: 0 });
  useFrame((state, raw) => {
    const dt = Math.min(raw, 0.05);
    const s = t.current;
    u.uTime.value = (u.uTime.value + dt) % 3600;
    const lit = u.uLit.value;
    let glow = 0;
    for (let i = 0; i < lit.length; i++) {
      // Out in half a second, back a little slower, as streets come on one by one.
      const to = live.lit[i];
      const rate = to < lit[i] ? 2.1 : 0.85;
      lit[i] = to < lit[i] ? Math.max(to, lit[i] - rate * dt) : Math.min(to, lit[i] + rate * dt);
      glow += lit[i] * DISTRICTS[i].share;
    }
    u.uCity.value = glow;
    const ease = 1 - Math.exp(-dt * 2.5);
    u.uNight.value += (live.night - u.uNight.value) * ease;
    u.uRain.value += (live.rain - u.uRain.value) * ease;
    u.uHot.value += (live.hot - u.uHot.value) * ease;
    u.uPower.value += (Math.min(1.1, live.cityKW / 38_000) - u.uPower.value) * ease;
    u.uWheel.value = (u.uWheel.value + dt * 0.22 * lit[1]) % (Math.PI * 2);
    // Lamps fade and shiver as the frequency sags below 49.7 Hz.
    const sag = Math.max(0, Math.min(1, (49.7 - live.hz) / 1.2));
    s.stutter += dt * 31;
    u.uSag.value = 1 - sag * (0.34 + 0.16 * Math.sin(s.stutter) * Math.sin(s.stutter * 0.37));
    m.travel.value = (m.travel.value + dt * (0.6 + 6.5 * u.uPower.value) * (u.uPower.value > 0.02 ? 1 : 0)) % 4096;
    // Lightning, only in the storm.
    s.flashIn -= dt;
    if (s.flashIn < 0) {
      s.seed = (s.seed * 16807) % 2147483647;
      s.flashIn = 1.6 + (s.seed % 1000) / 330;
      if (u.uRain.value > 0.5) u.uFlash.value = 1;
    }
    u.uFlash.value = Math.max(0, u.uFlash.value - dt * (u.uFlash.value > 0.6 ? 6 : 2.6));
    const wet = rainRef.current;
    if (wet) {
      wet.visible = u.uRain.value > 0.03;
      m.rain.value = u.uRain.value;
      m.fall.value = (m.fall.value + dt * 1.15) % 4096;
      // The shower travels with the camera.
      wet.position.set(state.camera.position.x, state.camera.position.y - 7.5, state.camera.position.z - 14);
    }
  });

  return (
    <group>
      <mesh renderOrder={20} frustumCulled={false} raycast={NO_RAYCAST} material={m.sky} userData={FREE}>
        <sphereGeometry args={[10, 48, 96]} />
      </mesh>
      <mesh geometry={g.hills} material={m.hill} renderOrder={12} raycast={NO_RAYCAST} userData={FREE} />
      <instancedMesh ref={houses} args={[houseGeo, m.city, g.city.count]} renderOrder={8} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />
      <mesh geometry={g.neon} material={m.neon} renderOrder={8} raycast={NO_RAYCAST} userData={FREE} />
      <instancedMesh ref={below} args={[houseGeo, m.cityBelow, g.city.count]} renderOrder={14} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />
      <mesh geometry={g.neon} material={m.neonBelow} renderOrder={14} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />
      <mesh geometry={g.river} material={m.river} position={[0, WATER_Y, 0]} renderOrder={2} raycast={NO_RAYCAST} userData={FREE} />
      <lineSegments geometry={g.pylons.wire} material={m.wire} raycast={NO_RAYCAST} userData={FREE} />
      <mesh geometry={g.pulses} material={m.pulse} renderOrder={6} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />
      <mesh geometry={g.glows} material={m.glow} renderOrder={5} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />
      <mesh ref={rainRef} geometry={rainGeo} material={m.drops} renderOrder={12} frustumCulled={false} raycast={NO_RAYCAST} visible={false} userData={{ ...FREE, precompile: true }} />
      {/* Unseen boxes over the districts, to tap one. */}
      {onPick && CITY_PLOTS.map((p, i) => (
        <mesh
          key={DISTRICTS[i].id} visible={false} material={m.pick} userData={FREE}
          position={[(p.x0 + p.x1) / 2, (p.high * 0.7 + p.hill) / 2, -34]}
          onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(`district:${i}`); }}
          onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover?.({ id: `district:${i}`, label: DISTRICTS[i].name }); }}
          onPointerOut={() => onHover?.(null)}
        >
          <boxGeometry args={[p.x1 - p.x0, p.high * 0.7 + p.hill, 15]} />
        </mesh>
      ))}
    </group>
  );
}
