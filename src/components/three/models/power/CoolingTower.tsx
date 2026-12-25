'use client';

/**
 * CT-101, a natural-draught cooling tower at a tenth of real size, opened at the lower front. The rain, the wind and the cloud
 * all move at speeds tied to the solver; salt turns the packing to stone and frost hangs ice on it when the solver says so.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  AIR_LINES, APART, BIG_R, CATCHER_Y, COLD_GAUGE, COLD_LINE, DRAIN_LINE, DRAIN_VALVE, HOT_GAUGE, OPEN, PACKING, POOL_R, POOL_Y, shellRadius, SMALL_R, SPRAY_Y, STATION, TOPUP_LINE, TOPUP_VALVE, TOWER, WARM_LINE,
} from '@/lib/coolingTower/layout';
import type { CoolingTowerResult } from '@/lib/coolingTower/schema';
import { rng } from '@/lib/power/evening';
import { mergeStaticParts, type MergePart } from '@/lib/three/geometryMerge';
import { FLOW_COLORS, flowLine } from '@/lib/three/flowLines';
import { HandwheelValve, PressureGauge } from '@/lib/three/pipeBuilder';
import { gateValveLength, getPipingMaterials, lineDistanceAt, type PipeLineSpec } from '@/lib/three/pipingKit';
import { useSafeDispose } from '@/lib/three/useDispose';
import { FlowArrows } from '../FlowArrows';
import { PipeLine } from '../Piping';
import { computeTeardownFactors, FREE, heatColor, type LabModelProps, MOVING, NO_RAYCAST, paint, slide, toward, useLabKit } from './labKit';
import { ALONG_X, ALONG_Z, bar, box, cyl, type P3, seededQuads } from './powerGeometry';
import { createDropsMaterial, createPlumeMaterial, createSceneUniforms } from './powerShaders';

/** Half the width of a round floor at this distance from the middle. */
const reach = (r: number, x: number) => Math.sqrt(Math.max(0, r * r - x * x));

function buildGeos() {
  const { h, legs, r0 } = TOWER;
  const line = (y0: number, y1: number, n: number) => Array.from({ length: n + 1 }, (_, i) => { const y = y0 + ((y1 - y0) * i) / n; return new THREE.Vector2(shellRadius(y), y); });
  const rims: MergePart[] = [
    { geometry: new THREE.TorusGeometry(shellRadius(h), 0.045, 8, 72), position: [0, h, 0], rotation: ALONG_Z },
    { geometry: new THREE.TorusGeometry(shellRadius(legs), 0.055, 8, 72), position: [0, legs, 0], rotation: ALONG_Z },
  ];
  const shellOpen = [{ geometry: new THREE.LatheGeometry(line(OPEN.top, h, 28), 72) }, { geometry: new THREE.LatheGeometry(line(legs, OPEN.top, 12), 60, OPEN.to, 2 * Math.PI - (OPEN.to - OPEN.from)) }, ...rims];
  const shellClosed = [{ geometry: new THREE.LatheGeometry(line(legs, h, 36), 72) }, ...rims];
  const ribs: MergePart[] = [];
  for (let k = 0; k < 36; k++) {
    const a = (k * 2 * Math.PI) / 36;
    const mid = (OPEN.from + OPEN.to) / 2;
    const off = Math.atan2(Math.sin(a - mid), Math.cos(a - mid));
    const y0 = Math.abs(off) < (OPEN.to - OPEN.from) / 2 + 0.03 ? OPEN.top : legs;
    const pts = Array.from({ length: 9 }, (_, i) => { const y = y0 + ((h - y0) * i) / 8; const r = shellRadius(y) + 0.008; return new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a)); });
    ribs.push({ geometry: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.013, 4, false) });
  }
  const legsG: MergePart[] = [];
  const boards: MergePart[] = [];
  for (let k = 0; k < 22; k++) {
    const a = (k * 2 * Math.PI) / 22;
    for (const q of [a + Math.PI / 22, a - Math.PI / 22]) legsG.push(bar([(r0 + 0.1) * Math.sin(a), 0.08, (r0 + 0.1) * Math.cos(a)], [shellRadius(legs) * Math.sin(q), legs, shellRadius(legs) * Math.cos(q)], 0.034, 6));
    boards.push({ geometry: new THREE.BoxGeometry(0.58, 0.6, 0.02), position: [(r0 + 0.06) * Math.sin(a), 0.4, (r0 + 0.06) * Math.cos(a)], rotation: [0, a, 0] });
  }
  const wall: MergePart[] = [{ geometry: new THREE.CylinderGeometry(POOL_R + 0.1, POOL_R + 0.1, 0.26, 72, 1, true), position: [0, 0.13, 0] }, { geometry: new THREE.TorusGeometry(POOL_R + 0.05, 0.05, 6, 72), position: [0, 0.26, 0], rotation: ALONG_Z }, { geometry: new THREE.CylinderGeometry(POOL_R + 0.1, POOL_R + 0.1, 0.03, 72), position: [0, 0.015, 0] }];

  // Wavy sheets, standing close together.
  const packing: MergePart[] = [];
  const crust: MergePart[] = [];
  const ice: MergePart[] = [];
  const r = rng(41);
  for (let i = -15; i <= 15; i++) {
    const x = i * 0.112;
    const half = reach(PACKING.r, x);
    if (half < 0.15) continue;
    const g = new THREE.PlaneGeometry(2 * half, PACKING.y1 - PACKING.y0, Math.max(4, Math.round(half * 14)), 5).rotateY(Math.PI / 2);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let v = 0; v < p.count; v++) p.setX(v, 0.03 * Math.sin(p.getZ(v) * 16 + p.getY(v) * 13 + i));
    packing.push({ geometry: g, position: [x, (PACKING.y0 + PACKING.y1) / 2, 0] });
    for (let c = 0; c < 9; c++) {
      const z = (r() * 2 - 1) * half * 0.96;
      crust.push({ geometry: new THREE.IcosahedronGeometry(0.035 + 0.055 * r(), 0), position: [x + (r() - 0.5) * 0.1, PACKING.y0 + r() * (PACKING.y1 - PACKING.y0), z], scale: [1, 1.7, 1.5] });
    }
  }
  for (let k = 0; k < 90; k++) {
    const a = OPEN.from + (OPEN.to - OPEN.from) * r();
    const len = 0.12 + 0.42 * r();
    const rad = PACKING.r * (0.9 + 0.12 * r());
    ice.push({ geometry: new THREE.ConeGeometry(0.018 + 0.022 * r(), len, 6).rotateX(Math.PI), position: [rad * Math.sin(a), PACKING.y0 + 0.04 - len / 2, rad * Math.cos(a)] });
  }
  const frame: MergePart[] = [];
  for (const x of [-1.2, 0, 1.2]) frame.push(box([0.05, 0.06, 2 * reach(PACKING.r, x)], [x, PACKING.y0 - 0.04, 0]));
  for (const z of [-0.8, 0.8]) frame.push(box([2 * reach(PACKING.r, z), 0.06, 0.05], [0, PACKING.y0 - 0.1, z]));

  const sprays: MergePart[] = [cyl(0.09, 3.3, [0, SPRAY_Y, 0.2], ALONG_X, 16)];
  for (let i = -7; i <= 7; i++) {
    const x = i * 0.23;
    const half = reach(1.62, x);
    sprays.push(bar([x, SPRAY_Y - 0.05, -half], [x, SPRAY_Y - 0.05, half], 0.022, 7));
    for (let z = -half + 0.12; z < half; z += 0.27) sprays.push({ geometry: new THREE.ConeGeometry(0.028, 0.05, 7), position: [x, SPRAY_Y - 0.09, z] });
  }
  const slats: MergePart[] = [];
  for (let i = -17; i <= 17; i++) {
    const x = i * 0.094;
    const half = reach(1.6, x);
    if (half < 0.15) continue;
    slats.push(box([0.012, 0.09, 2 * half], [x - 0.012, CATCHER_Y + 0.036, 0], [0, 0, 0.55]), box([0.012, 0.09, 2 * half], [x - 0.012, CATCHER_Y - 0.036, 0], [0, 0, -0.55]));
  }
  // The weather station, two people and a van, for scale.
  const [sx, , sz] = STATION;
  const mast = [cyl(0.022, 1.75, [sx, 0.87, sz], undefined, 10), box([0.42, 0.02, 0.02], [sx, 1.5, sz]), box([0.3, 0.03, 0.3], [sx, 0.02, sz]), ...[-0.08, 0, 0.08].map((d) => ({ geometry: new THREE.CylinderGeometry(0.13 - Math.abs(d) * 0.3, 0.15, 0.035, 20), position: [sx, 1.72 + d, sz] as P3 }))];
  const glass = [-0.15, 0.15].map((d) => cyl(0.026, 0.52, [sx + d, 1.23, sz + 0.03], undefined, 12));
  const sock = [cyl(0.042, 0.13, [sx + 0.15, 0.98, sz + 0.03], undefined, 12), box([0.12, 0.06, 0.1], [sx + 0.15, 0.89, sz + 0.03])];
  const small: MergePart[] = [];
  for (const [x, z] of [[2.35, 3.1], [2.52, 3.05]]) small.push(cyl(0.03, 0.1, [x, 0.05, z], undefined, 8), { geometry: new THREE.CapsuleGeometry(0.032, 0.05, 3, 8), position: [x, 0.115, z] }, { geometry: new THREE.SphereGeometry(0.022, 10, 8), position: [x, 0.175, z] });
  small.push(box([0.52, 0.17, 0.2], [-2.4, 0.13, 3.3]), box([0.14, 0.12, 0.19], [-2.1, 0.1, 3.3]), ...[-2.55, -2.12].flatMap((x) => [3.2, 3.4].map((z) => cyl(0.045, 0.03, [x, 0.045, z], ALONG_Z, 14))));
  const base = [{ geometry: new THREE.CylinderGeometry(2.9, 2.9, 0.05, 72), position: [0, -0.005, 0] as P3 }, box([8.4, 0.045, 1.9], [0, -0.004, 2.55])];
  return {
    shellOpen: litShell(mergeStaticParts(shellOpen)), shellClosed: litShell(mergeStaticParts(shellClosed)), ribs: litShell(mergeStaticParts(ribs)), legs: mergeStaticParts(legsG), boards: mergeStaticParts(boards), wall: mergeStaticParts(wall),
    water: new THREE.CircleGeometry(POOL_R + 0.06, 64).rotateX(-Math.PI / 2), packing: mergeStaticParts(packing), frame: mergeStaticParts(frame), crust: mergeStaticParts(crust), ice: mergeStaticParts(ice),
    sprays: mergeStaticParts(sprays), slats: mergeStaticParts(slats), mast: mergeStaticParts(mast), glass: mergeStaticParts(glass), sock: mergeStaticParts(sock), small: mergeStaticParts(small), base: mergeStaticParts(base),
    mercury: new THREE.CylinderGeometry(0.014, 0.014, 1, 10).translate(0, 0.5, 0),
  };
}
/** A little darker toward the rim, so the tall wall reads as round and high. */
function litShell(g: THREE.BufferGeometry): THREE.BufferGeometry {
  paint(g, (_x, y, _z, c) => c.setScalar(1 - 0.26 * Math.max(0, y / TOWER.h)));
  return g;
}
let _geos: ReturnType<typeof buildGeos> | null = null;
const getGeos = () => (_geos ??= buildGeos());

function makeMaterials() {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const v = (value = 0) => ({ value });
  const live = { day: v(), rise: v(), cloud: v(1), fall: v(), rain: v(1), up: v(), mist: v(1) };
  const u = createSceneUniforms();
  return {
    live, u,
    shell: new THREE.MeshLambertMaterial({ color: '#c3c6c8', vertexColors: true, side: THREE.DoubleSide }),
    legs: new THREE.MeshLambertMaterial({ color: '#9ea3a8' }),
    boards: new THREE.MeshLambertMaterial({ color: '#b98a4f' }),
    water: std({ color: '#2b86bd', roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.86, emissive: '#0b3f5e', emissiveIntensity: 0.35 }),
    packing: std({ color: '#33b3a6', roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide, vertexColors: true }),
    crust: std({ color: '#efe6d2', roughness: 0.95, metalness: 0 }),
    ice: std({ color: '#d6f1ff', roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.85 }),
    frame: std({ color: '#566472', roughness: 0.55, metalness: 0.4 }),
    sprays: std({ color: '#2f7fae', roughness: 0.42, metalness: 0.35 }),
    slats: std({ color: '#e7ecef', roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide }),
    mast: std({ color: '#d9dee3', roughness: 0.45, metalness: 0.35 }),
    glass: std({ color: '#f4f8fb', roughness: 0.15, metalness: 0, transparent: true, opacity: 0.42 }),
    red: new THREE.MeshBasicMaterial({ color: '#e5342b' }),
    sock: std({ color: '#7fb9dd', roughness: 0.95, metalness: 0 }),
    small: std({ color: '#e0862c', roughness: 0.6, metalness: 0.1 }),
    plume: createPlumeMaterial(u, { rise: live.rise, amount: live.cloud }, { height: 4.6, spread: 1.0, size: 1.15, lean: [0.42, -0.25], warm: 0.5, day: live.day }),
    mist: createPlumeMaterial(u, { rise: live.up, amount: live.mist }, { height: 2.6, spread: 0.95, size: 0.42, lean: [0, 0], warm: 0.4, day: live.day }),
    drops: createDropsMaterial(u, live.fall, live.rain, { box: [1.5, SPRAY_Y - 0.2, 1.5], size: [0.016, 0.15], color: '#8fd3ff', alpha: 0.85 }),
  };
}

const AIR = AIR_LINES.map((l, i) => flowLine(`air${i}`, l, 0.02, 0.02));
const LINES = [flowLine('warm', WARM_LINE, BIG_R, 0), flowLine('cold', COLD_LINE, BIG_R, 0), flowLine('drain', DRAIN_LINE, SMALL_R, 0.02), flowLine('topup', TOPUP_LINE, SMALL_R, 0.02), ...AIR];
const spec = (points: PipeLineSpec['points'], radius: number): PipeLineSpec => ({ points, radius, service: 'water', markers: [] });
const SPECS = { warm: spec(WARM_LINE, BIG_R), cold: spec(COLD_LINE, BIG_R), drain: spec(DRAIN_LINE, SMALL_R), topup: spec(TOPUP_LINE, SMALL_R) };

export const CoolingTowerModel = memo(function CoolingTowerModel(props: LabModelProps<CoolingTowerResult>) {
  const { result: r, shellMode = 'cutaway', colorMode = 'realistic', overlays, dark = false, lowPower = false } = props;
  const k = useLabKit(props);
  const g = getGeos();
  const m = useMemo(() => makeMaterials(), []);
  useSafeDispose(m, (x) => Object.values(x).forEach((v) => { if (v instanceof THREE.Material) v.dispose(); }));
  const quads = useMemo(() => ({ plume: seededQuads(lowPower ? 18 : 38), mist: seededQuads(lowPower ? 10 : 22), drops: seededQuads(lowPower ? 240 : 760, false) }), [lowPower]);
  useSafeDispose(quads, (q) => Object.values(q).forEach((x) => x.dispose()));
  const kit = getPipingMaterials(dark);
  const open = shellMode !== 'assembled';

  // Packing: the colour of the water on it, or the plastic itself, paler where salt has settled.
  useEffect(() => {
    if (colorMode === 'temperature') {
      paint(g.packing, (_x, y, _z, c) => {
        const u = (y - PACKING.y0) / (PACKING.y1 - PACKING.y0);
        heatColor((r.coldC + (r.hotC - r.coldC) * u - 5) / 50, c);
      });
      m.packing.color.set('#ffffff');
      heatColor((r.coldC - 5) / 50, m.water.color);
    } else {
      paint(g.packing, null);
      m.packing.color.set('#33b3a6').lerp(new THREE.Color('#d9cfb8'), Math.min(0.75, r.crustPct / 70));
      m.water.color.set('#2b86bd').lerp(new THREE.Color('#8fae9a'), Math.min(0.7, r.seaShare / 1.6));
    }
  }, [g, m, r, colorMode]);

  const shell = useRef<THREE.Group>(null);
  const sprays = useRef<THREE.Group>(null);
  const packing = useRef<THREE.Group>(null);
  const crust = useRef<THREE.Mesh>(null);
  const ice = useRef<THREE.Mesh>(null);
  const boards = useRef<THREE.Mesh>(null);
  const plume = useRef<THREE.Mesh>(null);
  const dry = useRef<THREE.Mesh>(null);
  const wet = useRef<THREE.Mesh>(null);
  const live = useRef({ crust: 0, ice: 0, boards: 0, air: 1, cloud: 1, rain: 1, dry: r.inputs.airC, wet: r.wetBulbC, explode: overlays.explode });
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const L = live.current;
    const w = m.live;
    m.u.uTime.value = (m.u.uTime.value + dt) % 3600;
    m.u.uNight.value = dark ? 0.85 : 0.15;
    w.day.value = dark ? 0 : 1;
    m.u.uCity.value = 0;
    L.air = toward(L.air, r.airKgS / 1650, 0.8, dt);
    // Cold damp air shows more of the same cloud, dry hot air hides it.
    const shows = 1 + 0.35 * Math.max(-1, Math.min(1, (18 - r.inputs.airC) / 25)) + 0.2 * ((r.inputs.humidityPct - 70) / 30);
    L.cloud = toward(L.cloud, Math.max(0.15, Math.min(1.35, (r.cloudKgS / 27) * shows)), 0.9, dt);
    L.rain = toward(L.rain, (1 - r.inputs.spraysBlockedPct / 100) * Math.min(1.15, r.inputs.waterKgS / 1900), 0.5, dt);
    w.rise.value = (w.rise.value + dt * (0.05 + 0.06 * L.air)) % 1024;
    w.cloud.value = L.cloud;
    w.up.value = (w.up.value + dt * 0.24 * L.air) % 1024;
    w.mist.value = 0.4 * Math.min(1, L.cloud);
    w.fall.value = (w.fall.value + dt * 1.15) % 1024;
    w.rain.value = Math.min(1, L.rain);
    L.crust = toward(L.crust, r.crustPct / 70, 1.6, dt);
    L.ice = toward(L.ice, r.regime === 'icing' ? 1 : 0, 1.8, dt);
    L.boards = toward(L.boards, r.inputs.boardsPct / 100, 0.6, dt);
    if (crust.current) {
      crust.current.visible = open && L.crust > 0.02;
      crust.current.scale.set(1, 1, 1).multiplyScalar(0.97 + 0.03 * L.crust);
    }
    if (ice.current) {
      ice.current.visible = open && L.ice > 0.03;
      ice.current.scale.set(1, Math.max(0.03, L.ice), 1);
      ice.current.position.y = (PACKING.y0 + 0.04) * (1 - Math.max(0.03, L.ice));
    }
    if (boards.current) {
      boards.current.visible = L.boards > 0.02;
      boards.current.scale.y = Math.max(0.02, L.boards);
    }
    L.dry = toward(L.dry, r.inputs.airC, 0.6, dt);
    L.wet = toward(L.wet, r.wetBulbC, 0.9, dt);
    const tall = (c: number) => 0.05 + 0.4 * Math.max(0, Math.min(1, (c + 15) / 60));
    if (dry.current) dry.current.scale.y = tall(L.dry);
    if (wet.current) wet.current.scale.y = tall(L.wet);
    L.explode = THREE.MathUtils.damp(L.explode, overlays.explode, 8, dt);
    const { u1, u2, u3 } = computeTeardownFactors(L.explode);
    slide(shell, APART.shell, u1);
    slide(sprays, APART.sprays, u2);
    slide(packing, APART.packing, u3);
    if (plume.current) plume.current.position.y = TOWER.h - 0.35 + APART.shell[1] * u1;
  });
  const still = overlays.explode < 0.02;
  const valve = (points: PipeLineSpec['points'], at: readonly [number, number, number], id: string) => [{
    at: lineDistanceAt(points, SMALL_R, at), length: gateValveLength(SMALL_R),
    render: (pos: P3, dir: P3) => <HandwheelValve position={pos} flowDir={dir} pipeRadius={SMALL_R} mats={k.setFor(id)} />,
  }];

  return (
    <group name="ct101">
      <mesh geometry={g.base} material={kit.concrete} receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={g.small} material={m.small} visible={!overlays.isolate} raycast={NO_RAYCAST} userData={{ noCollide: true }} />

      <group ref={shell} visible={k.shown('shell')} {...k.bind('shell', 'Shell')}>
        <mesh geometry={open ? g.shellOpen : g.shellClosed} material={k.mat('shell', m.shell)} castShadow receiveShadow />
        <mesh geometry={g.ribs} material={k.mat('shell', m.shell)} raycast={NO_RAYCAST} />
      </group>
      <mesh ref={plume} geometry={quads.plume} material={m.plume} position={[0, TOWER.h - 0.35, 0]} renderOrder={9} visible={!overlays.isolate && !k.ghosted('shell')} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />

      <group visible={k.shown('legs')} {...k.bind('legs', 'Legs')}>
        <mesh geometry={g.legs} material={k.mat('legs', m.legs)} castShadow />
        <mesh ref={boards} geometry={g.boards} material={k.mat('legs', m.boards)} userData={MOVING} visible={false} />
      </group>
      <group visible={k.shown('pool')} {...k.bind('pool', 'Pool')}>
        <mesh geometry={g.wall} material={k.mat('pool', m.legs)} receiveShadow />
        <mesh geometry={g.water} material={k.mat('pool', m.water)} position={[0, POOL_Y, 0]} renderOrder={1} />
      </group>

      <group ref={sprays}>
        <group visible={open && k.shown('sprays')} {...k.bind('sprays', 'Sprays')}>
          <mesh geometry={g.sprays} material={k.mat('sprays', m.sprays)} />
        </group>
        <group visible={open && r.inputs.catcher === 'in place' && k.shown('drop_catcher')} {...k.bind('drop_catcher', 'Drop catcher')}>
          <mesh geometry={g.slats} material={k.mat('drop_catcher', m.slats)} />
        </group>
      </group>
      <group ref={packing} visible={open && k.shown('packing')} {...k.bind('packing', 'Packing')}>
        <mesh geometry={g.packing} material={k.mat('packing', m.packing)} />
        <mesh geometry={g.frame} material={k.mat('packing', m.frame)} raycast={NO_RAYCAST} />
        <mesh ref={crust} geometry={g.crust} material={k.mat('packing', m.crust)} visible={false} raycast={NO_RAYCAST} userData={{ ...MOVING, precompile: true }} />
        <mesh ref={ice} geometry={g.ice} material={m.ice} visible={false} renderOrder={3} raycast={NO_RAYCAST} userData={{ ...FREE, precompile: true }} />
      </group>
      <group visible={open && still && !k.pointing}>
        <mesh geometry={quads.drops} material={m.drops} position={[0, POOL_Y, 0]} renderOrder={4} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />
        <mesh geometry={quads.mist} material={m.mist} position={[0, 1.95, 0]} renderOrder={5} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />
      </group>

      <group visible={k.shown('weather_station')} {...k.bind('weather_station', 'Weather station')}>
        <mesh geometry={g.mast} material={k.mat('weather_station', m.mast)} castShadow />
        <mesh geometry={g.glass} material={k.mat('weather_station', m.glass)} renderOrder={2} />
        <mesh geometry={g.sock} material={k.mat('weather_station', m.sock)} />
        <mesh ref={dry} geometry={g.mercury} material={m.red} position={[STATION[0] - 0.15, 0.98, STATION[2] + 0.03]} raycast={NO_RAYCAST} userData={MOVING} />
        <mesh ref={wet} geometry={g.mercury} material={m.red} position={[STATION[0] + 0.15, 0.98, STATION[2] + 0.03]} raycast={NO_RAYCAST} userData={MOVING} />
      </group>
      <group visible={k.shown('warm_gauge')} {...k.bind('warm_gauge', 'Warm water gauge')}>
        <PressureGauge position={[...HOT_GAUGE]} label="TI-101" unit="°C" fraction={Math.min(0.97, r.hotC / 60)} radius={0.16} ghosted={k.ghosted('warm_gauge')} mats={k.setFor('warm_gauge')} />
      </group>
      <group visible={k.shown('cold_gauge')} {...k.bind('cold_gauge', 'Cold water gauge')}>
        <PressureGauge position={[...COLD_GAUGE]} label="TI-102" unit="°C" fraction={Math.min(0.97, Math.max(0.03, r.coldC / 60))} radius={0.16} ghosted={k.ghosted('cold_gauge')} mats={k.setFor('cold_gauge')} />
      </group>
      <group visible={!overlays.isolate && still}>
        <PipeLine spec={SPECS.warm} mats={k.set} dark={dark} ghost={k.pointing ? k.ghost('warm_gauge') : undefined} />
        <PipeLine spec={SPECS.cold} mats={k.set} dark={dark} ghost={k.pointing ? k.ghost('cold_gauge') : undefined} />
      </group>
      <group visible={k.shown('drain_valve')} {...k.bind('drain_valve', 'Drain valve')}>
        <PipeLine spec={SPECS.drain} mats={k.set} dark={dark} ghost={k.ghost('drain_valve')} inline={valve(DRAIN_LINE, DRAIN_VALVE, 'drain_valve')} />
      </group>
      <group visible={k.shown('topup_valve')} {...k.bind('topup_valve', 'Top-up valve')}>
        <PipeLine spec={SPECS.topup} mats={k.set} dark={dark} ghost={k.ghost('topup_valve')} inline={valve(TOPUP_LINE, TOPUP_VALVE, 'topup_valve')} />
      </group>
      <FlowArrows
        lines={LINES}
        on={overlays.flowPath && still && !k.pointing}
        spacing={0.62}
        read={(i, out) => {
          const id = LINES[i].id;
          if (i >= 4) {
            out.speed = 0.85 * (r.airKgS / 1650);
            out.color = dark ? '#dcecff' : '#ffffff';
          } else {
            out.speed = id === 'drain' ? (0.5 * r.inputs.drainKgS) / 7 : id === 'topup' ? (0.5 * r.topUpKgS) / 34 : (0.95 * r.inputs.waterKgS) / 1900;
            out.color = id === 'warm' ? '#f59e0b' : id === 'cold' ? FLOW_COLORS.liquid : id === 'drain' ? '#c9b48a' : FLOW_COLORS.waterIn;
          }
        }}
      />
    </group>
  );
});
