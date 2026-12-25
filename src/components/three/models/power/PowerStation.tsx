'use client';

/**
 * "Keep the lights on": a steam power station on one bank of a river and the city it feeds on the other. The boiler is
 * B-101 from its own lab. Everything that moves reads one live object that the page writes in place, so nothing here
 * re-renders while the station runs: fire, blades, steam, falling water, cloud, the lights across the river.
 */
import { memo, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { AXIS, BOILER, COLD_WATER, CONDENSATE, CONDENSER, FEED_PUMP, FEEDWATER, MAIN_STEAM, PIPES, POWER_FLOW_LINES, RELIEF_VENT, TOWER, WARM_WATER } from '@/lib/power/layout';
import { createPowerLive, type PowerLive } from '@/lib/power/live';
import { createIndustrialMaterialSet } from '@/lib/three/pbr';
import { FLOW_COLORS } from '@/lib/three/flowLines';
import type { V3 } from '@/lib/three/pipingKit';
import { DEFAULT_OVERLAYS_3D, type StageOverlays3D } from '@/lib/three/types';
import { useSafeDispose } from '@/lib/three/useDispose';
import { FlowArrows } from '../FlowArrows';
import { PipeLine } from '../Piping';
import { SteamBoilerModel } from '../SteamBoiler';
import { CityNight } from './CityNight';
import { StoryDrop } from './StoryDrop';
import { getPowerGeos, seededQuads } from './powerGeometry';
import { createDropsMaterial, createPlumeMaterial, createSceneUniforms, createTurbineSteamMaterial, type SceneUniforms } from './powerShaders';

const NO_RAYCAST = () => null;
const MOVING = { noBatch: true };
const FREE = { noBatch: true, noCollide: true };
/** 3000 turns a minute is a blur, so the shaft is drawn at three quarters of a turn a second. The real speed is on the card. */
const DRAWN_TURNS = 0.75;

function makeMaterials(u: SceneUniforms) {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  /** Large dull surfaces: they fill the screen, so they get the cheap light. */
  const dull = (p: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(p);
  const v = () => ({ value: 0 });
  const live = { rise: v(), cloud: v(), jetRise: v(), jet: v(), steam: v(), steamOn: v(), fall: v(), fallOn: v(), drip: v(), dripOn: v(), mist: v() };
  return {
    live,
    casing: std({ color: '#4f86a6', roughness: 0.4, metalness: 0.42, side: THREE.DoubleSide }),
    cut: std({ color: '#c0533a', roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide }),
    blade: std({ color: '#dfe5ea', roughness: 0.24, metalness: 0.78, side: THREE.DoubleSide, envMapIntensity: 1.5 }),
    still: std({ color: '#a98d58', roughness: 0.36, metalness: 0.65, side: THREE.DoubleSide }),
    steel: std({ color: '#aeb8c1', roughness: 0.3, metalness: 0.8 }),
    copper: std({ color: '#d9793a', roughness: 0.32, metalness: 0.72, emissive: '#5a1f06', emissiveIntensity: 0.35 }),
    iron: std({ color: '#3b434d', roughness: 0.6, metalness: 0.45, side: THREE.DoubleSide }),
    laminations: std({ color: '#8f99a4', roughness: 0.5, metalness: 0.55, side: THREE.DoubleSide }),
    generator: std({ color: '#5a6fa0', roughness: 0.42, metalness: 0.4, side: THREE.DoubleSide }),
    chest: std({ color: '#c8ced4', roughness: 0.42, metalness: 0.5 }),
    concrete: dull({ color: '#737a82' }),
    bank: dull({ color: '#2d343f' }),
    pad: dull({ color: '#4d5561' }),
    paint: dull({ color: '#c49a2a' }),
    rail: std({ color: '#e0b32c', roughness: 0.5, metalness: 0.2 }),
    condenser: std({ color: '#7d8d9b', roughness: 0.45, metalness: 0.45 }),
    waterBox: std({ color: '#2f7fae', roughness: 0.42, metalness: 0.35 }),
    tubes: std({ color: '#c98a4b', roughness: 0.32, metalness: 0.75 }),
    water: std({ color: '#1f6f9f', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.82, emissive: '#0a3550', emissiveIntensity: 0.45 }),
    pump: std({ color: '#2f7fae', roughness: 0.42, metalness: 0.4 }),
    motor: std({ color: '#55697d', roughness: 0.5, metalness: 0.35 }),
    transformer: std({ color: '#6c7a72', roughness: 0.55, metalness: 0.3 }),
    porcelain: std({ color: '#7a3b22', roughness: 0.22, metalness: 0.05 }),
    pylon: std({ color: '#8a95a3', roughness: 0.5, metalness: 0.5 }),
    tower: dull({ color: '#ffffff', vertexColors: true, side: THREE.DoubleSide }),
    pools: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    firePool: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    mist: createPlumeMaterial(u, { rise: live.steam, amount: live.mist }, { height: -1.35, spread: 0.62, size: 0.42, lean: [0, 0], warm: 0.25 }),
    fill: std({ color: '#2f9c93', roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide, emissive: '#0c5650', emissiveIntensity: 0.6 }),
    plume: createPlumeMaterial(u, { rise: live.rise, amount: live.cloud }, { height: 10.5, spread: 1.75, size: 2.0, lean: [-0.62, -0.3], warm: 1 }),
    jet: createPlumeMaterial(u, { rise: live.jetRise, amount: live.jet }, { height: 5.6, spread: 0.07, size: 0.8, lean: [-0.3, -0.12], warm: 1.3 }),
    turbineSteam: createTurbineSteamMaterial(u, live.steam, live.steamOn, { x0: -1.3, x1: 1.75, r0: 0.36, r1: 1.02 }),
    shower: createDropsMaterial(u, live.fall, live.fallOn, { box: [2.4, 2.45, 2.4], size: [0.03, 0.3], color: '#a5dcff', alpha: 0.8 }),
    drip: createDropsMaterial(u, live.drip, live.dripOn, { box: [1.02, 0.95, 1.1], size: [0.03, 0.11], color: '#b5e6ff', alpha: 1 }),
  };
}

export interface PowerStationProps {
  live?: PowerLive;
  overlays?: StageOverlays3D;
  lowPower?: boolean;
  onPartSelect?: (partId: string | null) => void;
  onPartHover?: (part: { id: string; label: string } | null) => void;
}

export const PowerStationModel = memo(function PowerStationModel({ live: given, overlays = DEFAULT_OVERLAYS_3D, lowPower = false, onPartSelect, onPartHover }: PowerStationProps) {
  const fallback = useMemo(() => createPowerLive(), []);
  const live = given ?? fallback;
  const g = getPowerGeos();
  const u = useMemo(() => createSceneUniforms(), []);
  const own = useMemo(() => ({ m: makeMaterials(u), set: createIndustrialMaterialSet(true) }), [u]);
  useSafeDispose(own, (o) => {
    Object.values(o.m).forEach((x) => { if (x instanceof THREE.Material) x.dispose(); });
    o.set.dispose();
  });
  const { m, set } = own;
  const quads = useMemo(() => ({
    plume: seededQuads(lowPower ? 20 : 44), jet: seededQuads(lowPower ? 18 : 40), mist: seededQuads(lowPower ? 10 : 18), steam: seededQuads(lowPower ? 140 : 380, false), shower: seededQuads(lowPower ? 200 : 640, false), drip: seededQuads(lowPower ? 50 : 120, false),
  }), [lowPower]);
  useSafeDispose(quads, (q) => Object.values(q).forEach((x) => x.dispose()));

  const bind = (id: string, label: string) => ({
    onClick: (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPartSelect?.(id); },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onPartHover?.({ id, label }); },
    onPointerOut: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onPartHover?.(null); },
  });

  const rotor = useRef<THREE.Group>(null);
  const spinners = useRef<THREE.Group>(null);
  const jet = useRef<THREE.Mesh>(null);
  const ease = useRef({ spin: 1, steam: 1, cloud: 0.8 });
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const e = ease.current;
    const w = m.live;
    e.spin += (live.spin - e.spin) * (1 - Math.exp(-dt * 4));
    const turn = e.spin * DRAWN_TURNS * Math.PI * 2 * dt;
    if (rotor.current) rotor.current.rotation.x -= turn;
    if (spinners.current) for (const c of spinners.current.children) c.rotation.x -= turn * (live.feedKgS > 0.5 ? 1.3 : 0);
    const share = live.steamKgS / 36.8;
    e.steam += (share - e.steam) * (1 - Math.exp(-dt * 3));
    // Cool nights make a thicker cloud from the same water.
    const cloud = Math.min(1.15, (live.evaporatedKgS / 27) * (live.hot > 0.5 ? 0.78 : 1));
    e.cloud += (cloud - e.cloud) * (1 - Math.exp(-dt * 0.8));
    w.rise.value = (w.rise.value + dt * (0.035 + 0.035 * e.cloud)) % 1024;
    w.cloud.value = e.cloud;
    w.jet.value += ((live.relief > 0 ? 2.3 : 0) - w.jet.value) * (1 - Math.exp(-dt * (live.relief > 0 ? 9 : 2.2)));
    w.jetRise.value = (w.jetRise.value + dt * 0.95) % 1024;
    if (jet.current) jet.current.visible = w.jet.value > 0.02;
    w.steam.value = (w.steam.value + dt * (0.1 + 0.62 * e.steam)) % 1024;
    w.steamOn.value = Math.min(1, e.steam * 1.15);
    w.fall.value = (w.fall.value + dt * 1.25) % 1024;
    w.fallOn.value = 1;
    w.drip.value = (w.drip.value + dt * 1.1) % 1024;
    w.dripOn.value = Math.min(1, e.steam);
    w.mist.value = 0.75 * Math.min(1, e.steam);
    u.uFire.value += (live.heat - u.uFire.value) * (1 - Math.exp(-dt * 3));
    m.firePool.color.setScalar(u.uFire.value * (0.94 + 0.06 * Math.sin(u.uTime.value * 17)));
  });

  const pipe = (points: ReadonlyArray<V3>, r: number, extra: { insulation?: number; service?: 'water' } = {}): ReactNode => (
    <PipeLine spec={{ points, radius: r, service: 'water', markers: [], finish: extra.insulation ? 'insulated' : 'painted', ...extra }} mats={set} dark />
  );
  const flow = overlays.flowPath;

  return (
    <group name="power-station">
      <CityNight live={live} uniforms={u} lowPower={lowPower} onPick={onPartSelect} onHover={onPartHover} />

      <mesh geometry={g.ground.bank} material={m.bank} renderOrder={6} receiveShadow raycast={NO_RAYCAST} userData={FREE} />
      <mesh geometry={g.ground.far} material={m.bank} renderOrder={10} raycast={NO_RAYCAST} userData={FREE} />
      <mesh geometry={g.ground.pads} material={m.pad} renderOrder={5} receiveShadow raycast={NO_RAYCAST} userData={{ noCollide: true }} />
      <mesh geometry={g.ground.paint} material={m.paint} raycast={NO_RAYCAST} userData={{ noCollide: true }} />
      <mesh geometry={g.pools} material={m.pools} renderOrder={1} raycast={NO_RAYCAST} userData={FREE} />
      <mesh geometry={g.firePool} material={m.firePool} renderOrder={1} raycast={NO_RAYCAST} userData={FREE} />
      <mesh geometry={g.masts} material={m.pylon} raycast={NO_RAYCAST} />

      <group position={BOILER.at as [number, number, number]} scale={BOILER.scale} {...bind('boiler', 'Boiler')}>
        <SteamBoilerModel shellMode="cutaway" boilerState={live.boiler} dark lowPower={lowPower} preview bare overlays={DEFAULT_OVERLAYS_3D} />
      </group>
      <mesh ref={jet} geometry={quads.jet} material={m.jet} position={RELIEF_VENT as [number, number, number]} renderOrder={9} frustumCulled={false} raycast={NO_RAYCAST} visible={false} userData={{ ...FREE, precompile: true }} />

      <group {...bind('turbine', 'Turbine')}>
        <mesh geometry={g.casing.shell} material={m.casing} castShadow receiveShadow />
        <mesh geometry={g.casing.hood} material={m.casing} castShadow receiveShadow />
        <mesh geometry={g.casing.cut} material={m.cut} />
        <mesh geometry={g.casing.still} material={m.still} />
        <mesh geometry={g.casing.chest} material={m.chest} castShadow />
        <mesh geometry={g.casing.bearings} material={m.motor} castShadow />
      </group>
      <group ref={rotor} position={[0, AXIS.y, AXIS.z]} userData={MOVING} {...bind('turbine', 'Turbine')}>
        <mesh geometry={g.rotor.blades} material={m.blade} castShadow userData={MOVING} />
        <mesh geometry={g.rotor.steel} material={m.steel} castShadow userData={MOVING} />
        <mesh geometry={g.rotor.copper} material={m.copper} userData={MOVING} />
      </group>
      <mesh geometry={quads.steam} material={m.turbineSteam} position={[0, AXIS.y, AXIS.z]} renderOrder={7} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />
      <group {...bind('generator', 'Generator')}>
        <mesh geometry={g.generator.frame} material={m.generator} castShadow receiveShadow />
        <mesh geometry={g.generator.iron} material={m.iron} />
        <mesh geometry={g.generator.faces} material={m.laminations} />
        <mesh geometry={g.generator.copper} material={m.copper} />
      </group>

      <group>
        <mesh geometry={g.deck.slab} material={m.concrete} castShadow receiveShadow raycast={NO_RAYCAST} />
        <mesh geometry={g.deck.edge} material={m.paint} raycast={NO_RAYCAST} />
        <mesh geometry={g.deck.rails} material={m.rail} raycast={NO_RAYCAST} userData={{ noCollide: true }} />
      </group>

      <group {...bind('condenser', 'Condenser')}>
        <mesh geometry={g.condenser.shell} material={m.condenser} castShadow receiveShadow />
        <mesh geometry={g.condenser.boxes} material={m.waterBox} castShadow />
        <mesh geometry={g.condenser.tubes} material={m.tubes} />
        <mesh geometry={g.condenser.plates} material={m.condenser} />
        <mesh geometry={g.condenser.well} material={m.water} renderOrder={1} />
      </group>
      <mesh geometry={quads.drip} material={m.drip} position={[(CONDENSER.x0 + CONDENSER.x1) / 2, CONDENSER.y0 + 0.22, (CONDENSER.z0 + CONDENSER.z1) / 2]} renderOrder={4} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />

      <mesh geometry={quads.mist} material={m.mist} position={[1.83, 2.35, (CONDENSER.z0 + CONDENSER.z1) / 2]} renderOrder={5} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />

      <group {...bind('feedpump', 'Feed pump')}>
        <mesh geometry={g.pumps.body} material={m.pump} castShadow />
        <mesh geometry={g.pumps.motor} material={m.motor} castShadow />
        <mesh geometry={g.pumps.base} material={m.concrete} />
      </group>
      <group ref={spinners} userData={MOVING}>
        <mesh geometry={g.pumps.spinner} material={m.steel} position={[FEED_PUMP[0] - 0.52, FEED_PUMP[1], FEED_PUMP[2]]} raycast={NO_RAYCAST} userData={MOVING} />
      </group>

      <group {...bind('transformer', 'Transformer and power lines')}>
        <mesh geometry={g.transformer.tank} material={m.transformer} castShadow />
        <mesh geometry={g.transformer.fins} material={m.transformer} />
        <mesh geometry={g.transformer.porcelain} material={m.porcelain} />
        <mesh geometry={g.transformer.duct} material={m.copper} />
        <mesh geometry={g.pylons.steel} material={m.pylon} />
      </group>

      <group position={[TOWER.x, 0, TOWER.z]} {...bind('tower', 'Cooling tower')}>
        <mesh geometry={g.tower.shell} material={m.tower} receiveShadow />
        <mesh geometry={g.tower.ribs} material={m.tower} raycast={NO_RAYCAST} />
        <mesh geometry={g.tower.legs} material={m.concrete} raycast={NO_RAYCAST} />
        <mesh geometry={g.tower.fill} material={m.fill} raycast={NO_RAYCAST} />
        <mesh geometry={g.tower.spray} material={m.waterBox} raycast={NO_RAYCAST} />
        <mesh geometry={g.tower.basin} material={m.water} position={[0, 0.2, 0]} renderOrder={1} raycast={NO_RAYCAST} />
      </group>
      <mesh geometry={quads.shower} material={m.shower} position={[TOWER.x, 0.15, TOWER.z]} renderOrder={4} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />
      <mesh geometry={quads.plume} material={m.plume} position={[TOWER.x, TOWER.h - 0.6, TOWER.z]} renderOrder={8} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />

      {pipe(MAIN_STEAM, PIPES.steam.r, { insulation: PIPES.steam.lag })}
      {pipe(CONDENSATE, PIPES.condensate.r)}
      {pipe(FEEDWATER, PIPES.feed.r)}
      {pipe(COLD_WATER, PIPES.cooling.r)}
      {pipe(WARM_WATER, PIPES.cooling.r)}

      <StoryDrop live={live} />
      <FlowArrows
        lines={POWER_FLOW_LINES}
        on={flow}
        spacing={0.95}
        read={(i, out) => {
          const id = POWER_FLOW_LINES[i].id;
          const s = live.steamKgS / 36.8;
          out.speed = id === 'steam' ? 1.7 * s : id === 'feed' ? (0.9 * live.feedKgS) / 36.8 : id === 'condensate' ? 0.9 * s : live.coolingKgS > 0 ? 1.1 : 0;
          out.color = id === 'steam' ? FLOW_COLORS.vapour : id === 'warm' ? FLOW_COLORS.waterOut : id === 'cold' ? FLOW_COLORS.waterIn : FLOW_COLORS.liquid;
        }}
      />
    </group>
  );
});
