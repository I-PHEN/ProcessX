'use client';

/**
 * ST-101, a condensing steam turbine opened at the front. The shaft turns at a speed tied to the solver; when the grid lets go
 * it really runs up, and after a trip it coasts to a stop. Blades take the colour of the steam's temperature on request.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { mergeStaticParts, type MergePart } from '@/lib/three/geometryMerge';
import { FLOW_COLORS, flowLine } from '@/lib/three/flowLines';
import { PressureGauge } from '@/lib/three/pipeBuilder';
import { getPipingMaterials, type PipeLineSpec } from '@/lib/three/pipingKit';
import { useSafeDispose } from '@/lib/three/useDispose';
import {
  APART, AXIS_Y, BEARINGS_X, CASING_IN, CASING_OUT, CHEST, COUPLING_X, GENERATOR_X, HOOD, INLET_GAUGE, OIL_LINE, OIL_PUMP, ROWS, SPEED_GAUGE, STEAM_LINE, STEAM_R, STOP_VALVE, VACUUM_GAUGE,
} from '@/lib/turbine/layout';
import type { TurbineResult } from '@/lib/turbine/schema';
import { ST101 } from '@/lib/turbine/solver';
import { FlowArrows } from '../FlowArrows';
import { PipeLine } from '../Piping';
import { computeTeardownFactors, FREE, heatColor, type LabModelProps, MOVING, NO_RAYCAST, paint, slide, toward, useLabKit } from './labKit';
import { ALONG_X, bladeSheet, box, cutFaces, cyl, OPEN_FROM, OPEN_TO, seededQuads, turned } from './powerGeometry';
import { createSceneUniforms, createTurbineSteamMaterial } from './powerShaders';

/** 3,000 turns a minute is a blur, so it is drawn at three quarters of a turn a second. */
const DRAWN_TURNS = 0.75;

function buildGeos() {
  const early: MergePart[] = [], last: MergePart[] = [], steel: MergePart[] = [], still: MergePart[] = [];
  ROWS.forEach((s, i) => {
    const sheet = bladeSheet(s.hub, s.tip, 0.12 + 0.012 * i);
    for (let b = 0; b < s.blades; b++) (i === 8 ? last : early).push({ geometry: sheet, position: [s.x, 0, 0], rotation: [(b * 2 * Math.PI) / s.blades, 0, 0] });
    steel.push(cyl(s.hub, 0.14, [s.x, 0, 0], ALONG_X, 40));
    if (i < 6) steel.push({ geometry: new THREE.TorusGeometry(s.tip, 0.012, 5, 48), position: [s.x, 0, 0], rotation: [0, Math.PI / 2, 0] });
    if (i === 0) return;
    const x = (s.x + ROWS[i - 1].x) / 2;
    const vane = bladeSheet(s.hub + 0.02, s.tip + 0.03, 0.09 + 0.01 * i);
    const n = 26 + 2 * i;
    for (let b = 0; b < n; b++) {
      const phi = (b * 2 * Math.PI) / n;
      const a = Math.atan2(Math.sin(phi - Math.PI / 2), Math.cos(phi - Math.PI / 2));
      if (a > OPEN_FROM - 0.02 && a < OPEN_TO + 0.02) continue;
      still.push({ geometry: vane, position: [x, AXIS_Y, 0], rotation: [phi, 0, 0], scale: [-1, 1, 1] });
    }
  });
  steel.push(
    cyl(0.17, 3.2, [-0.2, 0, 0], ALONG_X, 28), cyl(0.125, 5.75, [0.13, 0, 0], ALONG_X, 24),
    cyl(0.3, 0.07, [COUPLING_X - 0.045, 0, 0], ALONG_X, 36), cyl(0.3, 0.07, [COUPLING_X + 0.045, 0, 0], ALONG_X, 36),
    ...Array.from({ length: 10 }, (_, k): MergePart => cyl(0.024, 0.24, [COUPLING_X, 0.235 * Math.cos((k * Math.PI) / 5), 0.235 * Math.sin((k * Math.PI) / 5)], ALONG_X, 8)),
    // The toothed wheel the speed gauge counts.
    cyl(0.17, 0.05, [SPEED_GAUGE[0], 0, 0], ALONG_X, 30), ...Array.from({ length: 12 }, (_, k): MergePart => box([0.05, 0.04, 0.035], [SPEED_GAUGE[0], 0.18 * Math.cos((k * Math.PI) / 6), 0.18 * Math.sin((k * Math.PI) / 6)], [(k * Math.PI) / 6, 0, 0])),
  );
  const { x0, x1, r } = HOOD;
  const hood = [
    { geometry: new THREE.CylinderGeometry(r, r, x1 - x0, 44, 1, true, Math.PI - 0.35, Math.PI * 0.72), position: [(x1 + x0) / 2, AXIS_Y, 0] as [number, number, number], rotation: ALONG_X },
    { geometry: new THREE.RingGeometry(0.2, r, 44, 1), position: [x1, AXIS_Y, 0] as [number, number, number], rotation: [0, Math.PI / 2, 0] as [number, number, number] },
    box([x1 - x0, AXIS_Y, 0.05], [(x1 + x0) / 2, AXIS_Y / 2, -r + 0.02]), box([0.05, AXIS_Y, 2 * r], [x1, AXIS_Y / 2, 0]), box([0.05, 0.42, 2 * r], [x0, 0.21, 0]),
  ];
  const [cx, cy] = CHEST;
  const valves = [-0.26, 0, 0.26];
  const chest = [box([0.54, 0.32, 0.86], [cx, cy, 0]), cyl(0.2, 0.26, [cx, cy - 0.24, 0], undefined, 26), ...valves.map((d) => cyl(0.085, 0.16, [cx - 0.14, cy + 0.22, d], undefined, 18)), ...valves.map((d) => box([0.03, 0.4, 0.03], [cx - 0.24, cy + 0.36, d]))];
  const stems = valves.flatMap((d) => [cyl(0.026, 0.5, [cx - 0.14, cy + 0.42, d], undefined, 10), cyl(0.075, 0.05, [cx - 0.14, cy + 0.66, d], undefined, 18)]);
  const beam = [box([0.06, 0.05, 0.72], [cx - 0.14, cy + 0.72, 0])];
  const [sx, sy] = STOP_VALVE;
  const stop = [
    { geometry: new THREE.SphereGeometry(0.29, 28, 20), position: [sx, sy, 0] as [number, number, number] }, cyl(0.2, 0.4, [sx, sy + 0.26, 0], undefined, 24), cyl(0.27, 0.06, [sx, sy + 0.46, 0], undefined, 24),
    cyl(0.2, 0.06, [sx - 0.3, sy, 0], ALONG_X, 24), cyl(0.2, 0.06, [sx + 0.3, sy, 0], ALONG_X, 24), box([0.05, 0.42, 0.05], [sx - 0.14, sy + 0.68, 0]), box([0.05, 0.42, 0.05], [sx + 0.14, sy + 0.68, 0]),
  ];
  const stopStem = [cyl(0.03, 0.5, [0, 0, 0], undefined, 12), cyl(0.12, 0.07, [0, 0.24, 0], undefined, 24)];
  const bearings = BEARINGS_X.flatMap((x) => [
    box([0.38, AXIS_Y - 0.1, 0.8], [x, (AXIS_Y - 0.1) / 2 + 0.02, 0]),
    { geometry: new THREE.CylinderGeometry(0.34, 0.34, 0.38, 30, 1, false, 0, Math.PI), position: [x, AXIS_Y - 0.08, 0] as [number, number, number], rotation: [0, 0, Math.PI / 2] as [number, number, number] },
    box([0.44, 0.05, 0.88], [x, AXIS_Y - 0.08, 0]),
  ]);
  const base = [box([7.6, 0.12, 3.1], [0.1, 0.06, 0]), box([0.5, AXIS_Y - 0.55, 0.9], [-1.1, (AXIS_Y - 0.55) / 2, 0]), box([0.22, 0.8, 1.8], [0.72, 0.4, 0])];
  const [px, py, pz] = OIL_PUMP;
  const oil = [cyl(0.17, 0.26, [px, py, pz], ALONG_X, 24), cyl(0.14, 0.44, [px - 0.36, py, pz], ALONG_X, 24), cyl(0.07, 0.2, [px, py + 0.2, pz], undefined, 16), box([0.95, 0.24, 0.5], [px - 0.16, 0.24, pz])];
  const gen = [cyl(0.86, 0.75, [GENERATOR_X + 0.42, AXIS_Y, 0], ALONG_X, 44), cyl(0.9, 0.06, [GENERATOR_X + 0.06, AXIS_Y, 0], ALONG_X, 44), box([0.7, AXIS_Y - 0.6, 1.4], [GENERATOR_X + 0.42, (AXIS_Y - 0.6) / 2, 0])];
  const speedStand = [box([0.05, 0.62, 0.05], [SPEED_GAUGE[0] - 0.02, AXIS_Y + 0.05, -0.24]), box([0.05, 0.05, 0.36], [SPEED_GAUGE[0], SPEED_GAUGE[1] - 0.18, -0.06])];
  return {
    early: mergeStaticParts(early), last: mergeStaticParts(last), steel: mergeStaticParts(steel), still: mergeStaticParts(still),
    shell: mergeStaticParts([...turned(CASING_OUT, true, 48, AXIS_Y, 0), ...turned(CASING_IN, true, 48, AXIS_Y, 0)]), cut: mergeStaticParts(cutFaces(CASING_IN, CASING_OUT, AXIS_Y, 0)), closed: mergeStaticParts(turned(CASING_OUT, false, 48, AXIS_Y, 0)),
    hood: mergeStaticParts(hood), chest: mergeStaticParts(chest), stems: mergeStaticParts([...stems, ...beam]), stop: mergeStaticParts(stop), stopStem: mergeStaticParts(stopStem),
    bearings: mergeStaticParts(bearings), base: mergeStaticParts(base), oil: mergeStaticParts(oil), gen: mergeStaticParts(gen), speedStand: mergeStaticParts(speedStand),
  };
}
let _geos: ReturnType<typeof buildGeos> | null = null;
const getGeos = () => (_geos ??= buildGeos());

function makeMaterials() {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const live = { run: { value: 0 }, on: { value: 1 } };
  return {
    live,
    casing: std({ color: '#4f86a6', roughness: 0.4, metalness: 0.42, side: THREE.DoubleSide }),
    cut: std({ color: '#c0533a', roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide }),
    blade: std({ color: '#dfe5ea', roughness: 0.24, metalness: 0.78, side: THREE.DoubleSide, envMapIntensity: 1.4, vertexColors: true }),
    still: std({ color: '#b99a5e', roughness: 0.36, metalness: 0.62, side: THREE.DoubleSide, vertexColors: true }),
    steel: std({ color: '#aeb8c1', roughness: 0.3, metalness: 0.8 }),
    chest: std({ color: '#c8ced4', roughness: 0.42, metalness: 0.5 }),
    stem: std({ color: '#e2b311', roughness: 0.45, metalness: 0.3 }),
    stop: std({ color: '#b83a32', roughness: 0.42, metalness: 0.35 }),
    block: std({ color: '#51687e', roughness: 0.5, metalness: 0.35 }),
    pump: std({ color: '#2f7fae', roughness: 0.42, metalness: 0.4 }),
    gen: std({ color: '#5a6fa0', roughness: 0.45, metalness: 0.35 }),
    steam: createTurbineSteamMaterial(createSceneUniforms(), live.run, live.on, { x0: -1.3, x1: 1.9, r0: 0.36, r1: 1.04 }),
  };
}

const LINES = [flowLine('steam', STEAM_LINE, STEAM_R, 0.07), flowLine('oil', OIL_LINE, 0.035)];
const STEAM_SPEC: PipeLineSpec = { points: STEAM_LINE, radius: STEAM_R, service: 'water', finish: 'insulated', insulation: 0.05, markers: [] };
const OIL_SPEC: PipeLineSpec = { points: OIL_LINE, radius: 0.035, service: 'flammable', markers: [] };

export const SteamTurbineModel = memo(function SteamTurbineModel(props: LabModelProps<TurbineResult>) {
  const { result: r, shellMode = 'cutaway', colorMode = 'realistic', overlays, dark = false, lowPower = false } = props;
  const k = useLabKit(props);
  const g = getGeos();
  const m = useMemo(() => makeMaterials(), []);
  useSafeDispose(m, (x) => Object.values(x).forEach((v) => { if (v instanceof THREE.Material) v.dispose(); }));
  const steamGeo = useMemo(() => seededQuads(lowPower ? 140 : 380, false), [lowPower]);
  useSafeDispose(steamGeo, (x) => x.dispose());
  const kit = getPipingMaterials(dark);
  const open = shellMode !== 'assembled';

  // Blades in the colour of the steam that meets them.
  useEffect(() => {
    const hot = r.inletC;
    const at = (x: number, out: THREE.Color) => {
      let i = 0;
      while (i < 8 && x > (ROWS[i].x + ROWS[i + 1].x) / 2) i += 1;
      heatColor((r.rows[i].tempC - 30) / Math.max(200, hot - 30), out);
    };
    const c = colorMode === 'temperature' ? (x: number, _y: number, _z: number, out: THREE.Color) => at(x, out) : null;
    for (const geo of [g.early, g.last, g.still]) paint(geo, c);
  }, [g, r, colorMode]);

  const rotor = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const casing = useRef<THREE.Group>(null);
  const still = useRef<THREE.Group>(null);
  const stems = useRef<THREE.Mesh>(null);
  const stopStem = useRef<THREE.Mesh>(null);
  const steam = useRef<THREE.Mesh>(null);
  const live = useRef({ speed: r.rpm / ST101.rpm, flow: 1, valve: r.inputs.valvePct, stop: 1, explode: overlays.explode, sinceLost: 99, shown: 1 });
  const lost = r.inputs.load === 'lost';
  useEffect(() => {
    if (lost) live.current.sinceLost = 0;
  }, [lost, r.inputs.governor]);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const L = live.current;
    L.sinceLost += dt;
    // The run-up plays at its real length, then the shaft settles where the solver says it ends up.
    const peak = r.peakRpm / ST101.rpm;
    const up = lost && L.sinceLost < r.runawayS;
    const target = up ? 1 + (peak - 1) * (L.sinceLost / Math.max(0.1, r.runawayS)) : r.rpm / ST101.rpm;
    L.speed = up ? target : toward(L.speed, target, r.trip ? 3.4 : 0.8, dt);
    L.shown = L.speed;
    // Speed-up drawn five times larger than life, or nobody would see thirteen per cent.
    const drawn = L.speed > 1 ? 1 + (L.speed - 1) * 5 : L.speed;
    if (spin.current) spin.current.rotation.x -= drawn * DRAWN_TURNS * Math.PI * 2 * dt;
    L.flow = toward(L.flow, up ? 1 : r.steamKgS / 36.8, up ? 0.05 : 0.5, dt);
    m.live.run.value = (m.live.run.value + dt * (0.1 + 0.62 * L.flow)) % 1024;
    m.live.on.value = Math.min(1, L.flow * 1.15);
    const shut = lost && r.inputs.governor === 'working' && L.sinceLost > 0.1;
    L.valve = toward(L.valve, shut ? 3 : r.inputs.valvePct, shut ? 0.09 : 0.5, dt);
    if (stems.current) stems.current.position.y = -0.17 * (1 - L.valve / 100);
    L.stop = toward(L.stop, r.trip && !up ? 0 : 1, 0.1, dt);
    if (stopStem.current) stopStem.current.position.y = STOP_VALVE[1] + 0.66 + 0.16 * L.stop;
    L.explode = THREE.MathUtils.damp(L.explode, overlays.explode, 8, dt);
    const { u1, u2, u3 } = computeTeardownFactors(L.explode);
    slide(casing, APART.casing, u1);
    slide(still, APART.still, u2);
    slide(rotor, APART.rotor, u3);
    if (steam.current) steam.current.visible = open && L.flow > 0.03 && L.explode < 0.05 && !k.pointing;
  });
  const readSpeed = useMemo(() => () => Math.min(0.98, live.current.shown * 0.72), []);

  return (
    <group name="st101">
      <mesh geometry={g.base} material={kit.concrete} receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={g.gen} material={k.mat('coupling', m.gen)} castShadow visible={!overlays.isolate} raycast={NO_RAYCAST} />

      <group ref={casing}>
        <group visible={k.shown('casing')} {...k.bind('casing', 'Turbine casing')}>
          <mesh geometry={open ? g.shell : g.closed} material={k.mat('casing', m.casing)} castShadow receiveShadow />
          <mesh geometry={g.cut} material={k.mat('casing', m.cut)} visible={open} />
        </group>
        <group visible={k.shown('governor_valve')} {...k.bind('governor_valve', 'Governor valve')}>
          <mesh geometry={g.chest} material={k.mat('governor_valve', m.chest)} castShadow />
          <mesh ref={stems} geometry={g.stems} material={k.mat('governor_valve', m.stem)} userData={MOVING} />
        </group>
        <group visible={k.shown('pressure_gauge')} {...k.bind('pressure_gauge', 'First row pressure')}>
          <PressureGauge position={[...INLET_GAUGE]} label="PI-101" unit="bar" fraction={Math.min(0.97, r.inletBar / 110)} radius={0.12} ghosted={k.ghosted('pressure_gauge')} mats={k.setFor('pressure_gauge')} />
        </group>
      </group>
      <group visible={k.shown('exhaust')} {...k.bind('exhaust', 'Exhaust hood')}>
        <mesh geometry={g.hood} material={k.mat('exhaust', m.casing)} castShadow receiveShadow />
      </group>

      <group ref={still} visible={open && k.shown('still_blades')} {...k.bind('still_blades', 'Still blades')}>
        <mesh geometry={g.still} material={k.mat('still_blades', m.still)} />
      </group>

      <group ref={rotor}>
        <group ref={spin} position={[0, AXIS_Y, 0]} userData={MOVING}>
          <group visible={k.shown('moving_blades')} {...k.bind('moving_blades', 'Moving blades')}>
            <mesh geometry={g.early} material={k.mat('moving_blades', m.blade)} castShadow userData={MOVING} />
          </group>
          <group visible={k.shown('last_blades')} {...k.bind('last_blades', 'Last blades')}>
            <mesh geometry={g.last} material={k.mat('last_blades', m.blade)} castShadow userData={MOVING} />
          </group>
          <group visible={k.shown('shaft') || k.shown('coupling')} {...k.bind('shaft', 'Shaft')}>
            <mesh geometry={g.steel} material={k.ghosted('shaft') && !k.ghosted('coupling') ? m.steel : k.mat('shaft', m.steel)} castShadow userData={MOVING} />
          </group>
        </group>
      </group>
      <mesh position={[COUPLING_X, AXIS_Y, 0]} rotation={ALONG_X} visible={false} {...k.bind('coupling', 'Coupling')}>
        <cylinderGeometry args={[0.36, 0.36, 0.3, 12]} />
      </mesh>
      <mesh ref={steam} geometry={steamGeo} material={m.steam} position={[0, AXIS_Y, 0]} renderOrder={7} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />

      <group visible={k.shown('stop_valve')} {...k.bind('stop_valve', 'Stop valve')}>
        <mesh geometry={g.stop} material={k.mat('stop_valve', m.stop)} castShadow />
        <mesh ref={stopStem} geometry={g.stopStem} material={k.mat('stop_valve', m.steel)} position={[STOP_VALVE[0], STOP_VALVE[1] + 0.82, 0]} userData={MOVING} />
      </group>
      <group visible={k.shown('bearings')} {...k.bind('bearings', 'Bearings')}>
        <mesh geometry={g.bearings} material={k.mat('bearings', m.block)} castShadow />
      </group>
      <group visible={k.shown('oil_pump')} {...k.bind('oil_pump', 'Oil pump')}>
        <mesh geometry={g.oil} material={k.mat('oil_pump', m.pump)} castShadow />
        <PipeLine spec={OIL_SPEC} mats={k.set} dark={dark} ghost={k.ghost('oil_pump')} />
      </group>
      <group visible={k.shown('speed_gauge')} {...k.bind('speed_gauge', 'Speed gauge')}>
        <mesh geometry={g.speedStand} material={k.mat('speed_gauge', kit.structure)} />
        <PressureGauge position={[...SPEED_GAUGE]} label="SI-101" unit="rpm" fraction={0.72} readFraction={readSpeed} radius={0.14} ghosted={k.ghosted('speed_gauge')} mats={k.setFor('speed_gauge')} />
      </group>
      <group visible={k.shown('vacuum_gauge')} {...k.bind('vacuum_gauge', 'Vacuum gauge')}>
        <PressureGauge position={[...VACUUM_GAUGE]} label="PI-102" unit="bar" fraction={Math.min(0.97, 0.05 + r.inputs.exhaustBar / 0.42)} radius={0.13} ghosted={k.ghosted('vacuum_gauge')} mats={k.setFor('vacuum_gauge')} />
      </group>
      <group visible={!overlays.isolate && overlays.explode < 0.02} raycast={NO_RAYCAST}>
        <PipeLine spec={STEAM_SPEC} mats={k.set} dark={dark} ghost={k.pointing ? k.ghost('stop_valve') : undefined} />
      </group>
      <FlowArrows
        lines={LINES}
        on={overlays.flowPath && overlays.explode < 0.02 && !k.pointing}
        read={(i, out) => {
          out.speed = i === 0 ? (1.6 * r.steamKgS) / 36.8 : 0.5 * (r.inputs.oilPct / 100);
          out.color = i === 0 ? FLOW_COLORS.vapour : '#d9a441';
        }}
      />
    </group>
  );
});
