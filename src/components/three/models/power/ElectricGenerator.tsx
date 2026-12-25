'use client';

/**
 * G-101, a two-pole generator opened at the front. The magnet and the grid's own turning pull are both drawn, with the bands of
 * magnetism stretched between them: the lean you see is the solver's angle. When it slips, the bands snap and the coils flash.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  APART, AXIS_Y, BARS, BEARINGS_X, COOLER, COUPLING_X, EXCITER, FAN_X, FRAME, IRON, LEAN_GAUGE, MAGNET, SWITCH, THERMOMETER, WATER_IN, WATER_OUT, WATER_R,
} from '@/lib/generator/layout';
import type { GeneratorResult } from '@/lib/generator/schema';
import { mergeStaticParts, type MergePart } from '@/lib/three/geometryMerge';
import { FLOW_COLORS, flowLine } from '@/lib/three/flowLines';
import { PressureGauge } from '@/lib/three/pipeBuilder';
import { getPipingMaterials, type PipeLineSpec } from '@/lib/three/pipingKit';
import { useSafeDispose } from '@/lib/three/useDispose';
import { FlowArrows } from '../FlowArrows';
import { PipeLine } from '../Piping';
import { computeTeardownFactors, FREE, heatColor, type LabModelProps, MOVING, NO_RAYCAST, slide, toward, useLabKit } from './labKit';
import { ALONG_X, bar, box, cutFaces, cyl, OPEN_FROM, OPEN_TO, type P3, turned } from './powerGeometry';

/** 3,000 turns a minute is a blur, so it is drawn at a third of a turn a second: slow enough to see the lean. */
const DRAWN_TURNS = 0.33;
const at = (x: number, r: number, phi: number): P3 => [x, AXIS_Y - r * Math.sin(phi), r * Math.cos(phi)];

function buildGeos() {
  const { x0, x1, r } = FRAME;
  const shellLine = [[x0, 0.34], [x0, r], [x1, r], [x1, 0.34]] as const;
  const frame: MergePart[] = [...turned(shellLine, true, 56, AXIS_Y, 0), ...turned([[x0 + 0.07, r - 0.07], [x1 - 0.07, r - 0.07]], true, 56, AXIS_Y, 0)];
  for (let i = 0; i < 9; i++) frame.push(...turned([[x0 + 0.24 + i * 0.37, r + 0.05], [x0 + 0.3 + i * 0.37, r + 0.05]], true, 48, AXIS_Y, 0));
  const closed: MergePart[] = turned(shellLine, false, 56, AXIS_Y, 0);
  const rim = cutFaces([[x0, r - 0.07], [x1, r - 0.07]], [[x0, r], [x1, r]], AXIS_Y, 0);
  const base = [box([7.4, 0.12, 3.0], [0.2, 0.06, 0]), box([3.3, 0.3, 0.3], [0, 0.2, -0.75]), box([3.3, 0.16, 0.22], [0, 0.7, -0.78])];

  // Iron in packets, with the gaps the air goes through.
  const iron: MergePart[] = [], faces: MergePart[] = [];
  const packets = 7;
  const pw = (IRON.x1 - IRON.x0) / packets;
  for (let i = 0; i < packets; i++) {
    const a = IRON.x0 + i * pw + 0.018, b = IRON.x0 + (i + 1) * pw - 0.018;
    iron.push(...turned([[a, IRON.bore], [a, IRON.r], [b, IRON.r], [b, IRON.bore], [a, IRON.bore]], true, 48, AXIS_Y, 0));
    faces.push(...cutFaces([[a, IRON.bore], [b, IRON.bore]], [[a, IRON.r], [b, IRON.r]], AXIS_Y, 0));
  }
  const coils: MergePart[] = [];
  const N = 32;
  for (let k = 0; k < N; k++) {
    const phi = OPEN_TO + 0.05 + ((2 * Math.PI - (OPEN_TO - OPEN_FROM) - 0.1) * k) / (N - 1);
    coils.push(bar(at(IRON.x0 - 0.1, 0.64, phi), at(IRON.x1 + 0.1, 0.64, phi), 0.028, 6));
    if (k > N - 4) continue;
    const next = phi + 0.42;
    for (const [x, s] of [[IRON.x0 - 0.1, -1], [IRON.x1 + 0.1, 1]] as const) {
      coils.push(bar(at(x, 0.64, phi), at(x + s * 0.2, 0.74, (phi + next) / 2), 0.026, 6), bar(at(x + s * 0.2, 0.74, (phi + next) / 2), at(x, 0.83, next), 0.026, 6));
    }
  }
  // The magnet: a steel cylinder, painted by pole, with copper let into it on both sides of the poles.
  const half = (from: number): MergePart => ({ geometry: new THREE.CylinderGeometry(MAGNET.r, MAGNET.r, 2 * MAGNET.half, 40, 1, false, from, Math.PI), rotation: ALONG_X });
  const slots: MergePart[] = [];
  for (const side of [0, Math.PI]) for (let k = -4; k <= 4; k++) {
    const a = side + k * 0.17;
    slots.push({ geometry: new THREE.BoxGeometry(2 * MAGNET.half - 0.12, 0.05, 0.05), position: [0, MAGNET.r * Math.cos(a), MAGNET.r * Math.sin(a)], rotation: [a, 0, 0] });
  }
  const ends = [-1, 1].flatMap((s) => [cyl(MAGNET.r + 0.035, 0.14, [s * (MAGNET.half + 0.04), 0, 0], ALONG_X, 44), cyl(0.24, 0.3, [s * (MAGNET.half + 0.24), 0, 0], ALONG_X, 28)]);
  const shaft = [cyl(0.155, 6.1, [0.05, 0, 0], ALONG_X, 26), cyl(0.3, 0.08, [COUPLING_X - 0.05, 0, 0], ALONG_X, 36), cyl(0.3, 0.08, [COUPLING_X + 0.05, 0, 0], ALONG_X, 36), ...Array.from({ length: 10 }, (_, k): MergePart => cyl(0.024, 0.24, [COUPLING_X, 0.235 * Math.cos((k * Math.PI) / 5), 0.235 * Math.sin((k * Math.PI) / 5)], ALONG_X, 8))];
  const fan: MergePart[] = [cyl(0.24, 0.12, [FAN_X, 0, 0], ALONG_X, 28)];
  for (let k = 0; k < 11; k++) {
    const a = (k * 2 * Math.PI) / 11;
    fan.push({ geometry: new THREE.BoxGeometry(0.16, 0.34, 0.03), position: [FAN_X, 0.4 * Math.cos(a), 0.4 * Math.sin(a)], quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(a, 0, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.6, 0))) });
  }
  const bearings = BEARINGS_X.flatMap((x) => [
    box([0.36, AXIS_Y - 0.1, 0.78], [x, (AXIS_Y - 0.1) / 2 + 0.02, 0]),
    { geometry: new THREE.CylinderGeometry(0.33, 0.33, 0.36, 30, 1, false, 0, Math.PI), position: [x, AXIS_Y - 0.08, 0] as P3, rotation: [0, 0, Math.PI / 2] as P3 },
  ]);
  const [ex, ey] = EXCITER;
  const exciter = [cyl(0.44, 0.62, [ex, ey, 0], ALONG_X, 36), cyl(0.48, 0.05, [ex - 0.28, ey, 0], ALONG_X, 36), cyl(0.48, 0.05, [ex + 0.28, ey, 0], ALONG_X, 36), box([0.6, ey - 0.4, 0.6], [ex, (ey - 0.4) / 2, 0]), box([0.34, 0.26, 0.2], [ex, ey + 0.5, 0.12])];
  const [cx, cy, cz] = COOLER;
  const coolers: MergePart[] = [box([2.7, 0.05, 0.56], [cx, cy + 0.27, cz]), box([2.7, 0.05, 0.56], [cx, cy - 0.27, cz]), box([0.14, 0.56, 0.58], [cx - 1.32, cy, cz]), box([0.14, 0.56, 0.58], [cx + 1.32, cy, cz])];
  for (let i = 0; i < 46; i++) coolers.push(box([0.012, 0.46, 0.44], [cx - 1.2 + i * 0.0533, cy, cz]));
  const coolerTubes = [-0.15, 0, 0.15].flatMap((d) => [0.13, -0.05].map((z) => cyl(0.03, 2.55, [cx, cy + d, cz + z], ALONG_X, 10)));
  const [sx, sy, sz] = SWITCH;
  const cabinet = [box([1.05, 2.1, 0.6], [sx, sy - 0.05, sz - 0.06]), box([1.15, 0.08, 0.72], [sx, sy + 1.03, sz - 0.03])];
  const door = [box([0.86, 0.62, 0.03], [sx, sy + 0.45, sz + 0.25])];
  const blades = [-0.28, 0, 0.28].map((d): MergePart => box([0.07, 0.42, 0.05], [d, 0.2, 0]));
  const contacts = [-0.28, 0, 0.28].flatMap((d) => [box([0.12, 0.08, 0.1], [sx + d, sy + 0.24, sz + 0.31]), box([0.12, 0.08, 0.1], [sx + d, sy + 0.68, sz + 0.31])]);
  const gridWires = [-0.28, 0, 0.28].map((d) => bar([sx + d, sy + 1.05, sz - 0.2], [sx + d, sy + 2.35, sz - 0.2], 0.03, 8));
  return {
    frame: mergeStaticParts(frame), closed: mergeStaticParts(closed), rim: mergeStaticParts(rim), base: mergeStaticParts(base), iron: mergeStaticParts(iron), faces: mergeStaticParts(faces), coils: mergeStaticParts(coils),
    north: mergeStaticParts([half(0)]), south: mergeStaticParts([half(Math.PI)]), slots: mergeStaticParts(slots), ends: mergeStaticParts(ends), shaft: mergeStaticParts(shaft), fan: mergeStaticParts(fan),
    bearings: mergeStaticParts(bearings), exciter: mergeStaticParts(exciter), coolers: mergeStaticParts(coolers), coolerTubes: mergeStaticParts(coolerTubes),
    cabinet: mergeStaticParts(cabinet), door: mergeStaticParts(door), blades: mergeStaticParts(blades), contacts: mergeStaticParts([...contacts, ...gridWires]),
    bands: bandGeometry(),
  };
}

/** Strands from the magnet's skin to the iron. Position: x along the shaft, y the way across (0 to 1), z the strand's half width. */
function bandGeometry(): THREE.InstancedBufferGeometry {
  const strip = new THREE.PlaneGeometry(1, 1, 1, 14).translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = strip.index;
  g.setAttribute('position', strip.getAttribute('position'));
  const seed: number[] = [];
  for (const pole of [0, Math.PI]) for (let i = 0; i < 9; i++) for (let k = -2; k <= 2; k++) seed.push(-0.96 + i * 0.24, pole + k * 0.2, pole ? 1 : 0);
  g.setAttribute('aStrand', new THREE.InstancedBufferAttribute(new Float32Array(seed), 3));
  g.instanceCount = seed.length / 3;
  return g;
}
let _geos: ReturnType<typeof buildGeos> | null = null;
const getGeos = () => (_geos ??= buildGeos());

function makeMaterials() {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  return {
    frame: std({ color: '#5a6fa0', roughness: 0.42, metalness: 0.4, side: THREE.DoubleSide }),
    cut: std({ color: '#c0533a', roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide }),
    iron: std({ color: '#3f4853', roughness: 0.55, metalness: 0.5, side: THREE.DoubleSide }),
    sheets: std({ color: '#96a1ad', roughness: 0.5, metalness: 0.55, side: THREE.DoubleSide }),
    coils: std({ color: '#d9793a', roughness: 0.3, metalness: 0.72 }),
    north: std({ color: '#b6544c', roughness: 0.35, metalness: 0.6 }),
    south: std({ color: '#4a78b4', roughness: 0.35, metalness: 0.6 }),
    slots: std({ color: '#e08a48', roughness: 0.3, metalness: 0.7 }),
    steel: std({ color: '#b3bcc4', roughness: 0.28, metalness: 0.8 }),
    fan: std({ color: '#e2b311', roughness: 0.45, metalness: 0.2 }),
    block: std({ color: '#51687e', roughness: 0.5, metalness: 0.35 }),
    exciter: std({ color: '#3f8f6d', roughness: 0.45, metalness: 0.3 }),
    cooler: std({ color: '#2f7fae', roughness: 0.42, metalness: 0.4 }),
    cabinet: std({ color: '#cfd6dc', roughness: 0.55, metalness: 0.15 }),
    door: std({ color: '#1c2733', roughness: 0.3, metalness: 0.2 }),
    blade: std({ color: '#f2c14e', roughness: 0.3, metalness: 0.65 }),
    bands: new THREE.ShaderMaterial({
      uniforms: { uLean: { value: 0 }, uOn: { value: 1 }, uStrength: { value: 1 }, uTime: { value: 0 }, uR: { value: new THREE.Vector2(MAGNET.r + 0.01, IRON.bore + 0.16) } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aStrand;
        uniform float uLean; uniform vec2 uR;
        varying float vS; varying float vPole; varying float vW;
        void main() {
          float s = position.y;
          // The magnet's end runs ahead by the lean; the band trails back to where the grid is pulling.
          float a = aStrand.y - uLean * s;
          float r = mix(uR.x, uR.y, s) + 0.10 * sin(3.14159 * s) * (1.0 + 0.6 * sin(uLean));
          vec3 at = vec3(aStrand.x + position.x * 0.035, r * cos(a), r * sin(a));
          vS = s; vPole = aStrand.z; vW = position.x * 2.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOn; uniform float uLean; uniform float uStrength; uniform float uTime;
        varying float vS; varying float vPole; varying float vW;
        void main() {
          vec3 calm = mix(vec3(1.0, 0.45, 0.35), vec3(0.35, 0.65, 1.0), vPole);
          vec3 col = mix(calm, vec3(1.0, 0.9, 0.55), smoothstep(0.7, 1.4, uLean));
          float run = 0.72 + 0.28 * sin(vS * 16.0 - uTime * 7.0);
          float a = (1.0 - abs(vW)) * run * uOn * (0.12 + 0.3 * uStrength);
          gl_FragColor = vec4(col * a, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  };
}

const LINES = [flowLine('in', WATER_IN, WATER_R, 0.03), flowLine('out', WATER_OUT, WATER_R, 0.03), ...BARS.map((b, i) => flowLine(`bar${i}`, b, 0.04, 0.02))];
const IN_SPEC: PipeLineSpec = { points: WATER_IN, radius: WATER_R, service: 'water', markers: [] };
const OUT_SPEC: PipeLineSpec = { points: WATER_OUT, radius: WATER_R, service: 'water', markers: [] };

export const ElectricGeneratorModel = memo(function ElectricGeneratorModel(props: LabModelProps<GeneratorResult>) {
  const { result: r, shellMode = 'cutaway', colorMode = 'realistic', overlays, dark = false } = props;
  const k = useLabKit(props);
  const g = getGeos();
  const m = useMemo(() => makeMaterials(), []);
  useSafeDispose(m, (x) => Object.values(x).forEach((v) => v.dispose()));
  const kit = getPipingMaterials(dark);
  const open = shellMode !== 'assembled';
  const barGeos = useMemo(() => mergeStaticParts(BARS.flatMap((b) => b.slice(1).map((p, i): MergePart => bar([...b[i]] as P3, [...p] as P3, 0.04, 10)))), []);
  useSafeDispose(barGeos, (x) => x.dispose());

  useEffect(() => {
    const hot = colorMode === 'temperature';
    if (hot) {
      heatColor((r.coilC - 30) / 110, m.coils.color);
      heatColor((r.magnetC - 30) / 110, m.slots.color);
    } else {
      m.coils.color.set('#d9793a');
      m.slots.color.set('#e08a48');
    }
    m.north.color.set(hot ? '#8b949c' : '#b6544c');
    m.south.color.set(hot ? '#7c858d' : '#4a78b4');
  }, [m, r, colorMode]);

  const frame = useRef<THREE.Group>(null);
  const iron = useRef<THREE.Group>(null);
  const rotor = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const bands = useRef<THREE.Mesh>(null);
  const blades = useRef<THREE.Mesh>(null);
  const live = useRef({ speed: 1, lean: (r.leanDeg * Math.PI) / 180, on: 1, turn: 0, since: 99, explode: overlays.explode, blade: 0 });
  const slipped = r.trip === 'slip';
  useEffect(() => {
    if (slipped) live.current.since = 0;
  }, [slipped]);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const L = live.current;
    L.since += dt;
    // Slipping: it tears ahead for a second and a half, then the switch opens and it coasts down.
    const tearing = slipped && L.since < 1.5;
    L.speed = toward(L.speed, tearing ? 2.6 : r.rpm / 3000, tearing ? 0.12 : r.trip ? 2.6 : 0.6, dt);
    L.turn -= L.speed * DRAWN_TURNS * Math.PI * 2 * dt;
    if (spin.current) spin.current.rotation.x = L.turn;
    if (!slipped) L.lean = toward(L.lean, (r.leanDeg * Math.PI) / 180, 0.35, dt);
    else L.lean += tearing ? dt * 2.4 : 0;
    const bound = r.inputs.breaker === 'closed' && !r.trip;
    L.on = toward(L.on, bound || (slipped && L.since < 0.35) ? 1 : 0, 0.12, dt);
    const u = m.bands.uniforms;
    u.uLean.value = Math.min(2.2, L.lean);
    u.uOn.value = L.on;
    u.uStrength.value = Math.min(1.2, r.gripMW / 66);
    u.uTime.value = (u.uTime.value + dt) % 3600;
    if (bands.current) bands.current.visible = open && L.on > 0.02 && L.explode < 0.05 && !k.pointing;
    // The coils flash with the rush.
    const flash = tearing ? 0.5 + 0.5 * Math.sin(L.since * 34) : 0;
    m.coils.emissive.setRGB(flash, flash * 0.55, flash * 0.18);
    L.blade = toward(L.blade, bound || tearing ? 0 : 0.75, 0.08, dt);
    if (blades.current) blades.current.rotation.x = L.blade;
    L.explode = THREE.MathUtils.damp(L.explode, overlays.explode, 8, dt);
    const { u1, u2, u3 } = computeTeardownFactors(L.explode);
    slide(frame, APART.frame, u1);
    slide(iron, APART.iron, u2);
    slide(rotor, APART.magnet, u3);
  });

  return (
    <group name="g101">
      <mesh geometry={g.base} material={kit.concrete} receiveShadow raycast={NO_RAYCAST} />
      <group ref={frame}>
        <group visible={k.shown('casing')} {...k.bind('casing', 'Generator casing')}>
          <mesh geometry={open ? g.frame : g.closed} material={k.mat('casing', m.frame)} castShadow receiveShadow />
          <mesh geometry={g.rim} material={k.mat('casing', m.cut)} visible={open} />
        </group>
        <group visible={k.shown('lean_gauge')} {...k.bind('lean_gauge', 'Lean gauge')}>
          <PressureGauge position={[...LEAN_GAUGE]} label="ZI-101" unit="degrees" fraction={Math.min(0.98, r.leanDeg / 120)} radius={0.17} ghosted={k.ghosted('lean_gauge')} mats={k.setFor('lean_gauge')} />
        </group>
        <group visible={k.shown('coil_thermometer')} {...k.bind('coil_thermometer', 'Coil thermometer')}>
          <PressureGauge position={[...THERMOMETER]} label="TI-101" unit="°C" fraction={Math.min(0.97, r.coilC / 160)} radius={0.13} ghosted={k.ghosted('coil_thermometer')} mats={k.setFor('coil_thermometer')} />
        </group>
      </group>
      <group ref={iron}>
        <group visible={open && k.shown('iron')} {...k.bind('iron', 'Iron core')}>
          <mesh geometry={g.iron} material={k.mat('iron', m.iron)} />
          <mesh geometry={g.faces} material={k.mat('iron', m.sheets)} />
        </group>
        <group visible={open && k.shown('coils')} {...k.bind('coils', 'Copper coils')}>
          <mesh geometry={g.coils} material={k.mat('coils', m.coils)} />
        </group>
      </group>
      <group ref={rotor}>
        <group ref={spin} position={[0, AXIS_Y, 0]} userData={MOVING}>
          <group visible={k.shown('magnet')} {...k.bind('magnet', 'Magnet')}>
            <mesh geometry={g.north} material={k.mat('magnet', m.north)} castShadow userData={MOVING} />
            <mesh geometry={g.south} material={k.mat('magnet', m.south)} castShadow userData={MOVING} />
            <mesh geometry={g.ends} material={k.mat('magnet', m.steel)} userData={MOVING} />
            <mesh geometry={g.shaft} material={k.mat('magnet', m.steel)} castShadow userData={MOVING} />
          </group>
          <group visible={k.shown('magnet_coil')} {...k.bind('magnet_coil', 'Magnet coil')}>
            <mesh geometry={g.slots} material={k.mat('magnet_coil', m.slots)} userData={MOVING} />
          </group>
          <group visible={k.shown('fan')} {...k.bind('fan', 'Shaft fan')}>
            <mesh geometry={g.fan} material={k.mat('fan', m.fan)} userData={MOVING} />
          </group>
          <mesh ref={bands} geometry={g.bands} material={m.bands} renderOrder={6} frustumCulled={false} raycast={NO_RAYCAST} userData={FREE} />
        </group>
      </group>
      <group visible={k.shown('bearings')} {...k.bind('bearings', 'Bearings')}>
        <mesh geometry={g.bearings} material={k.mat('bearings', m.block)} castShadow />
      </group>
      <group visible={k.shown('field_supply')} {...k.bind('field_supply', 'Field supply')}>
        <mesh geometry={g.exciter} material={k.mat('field_supply', m.exciter)} castShadow />
      </group>
      <group visible={k.shown('air_coolers')} {...k.bind('air_coolers', 'Air coolers')}>
        <mesh geometry={g.coolers} material={k.mat('air_coolers', m.cooler)} castShadow />
        <mesh geometry={g.coolerTubes} material={k.mat('air_coolers', m.coils)} />
        <PipeLine spec={IN_SPEC} mats={k.set} dark={dark} ghost={k.ghost('air_coolers')} />
        <PipeLine spec={OUT_SPEC} mats={k.set} dark={dark} ghost={k.ghost('air_coolers')} />
      </group>
      <group visible={k.shown('grid_switch')} {...k.bind('grid_switch', 'Grid switch')}>
        <mesh geometry={g.cabinet} material={k.mat('grid_switch', m.cabinet)} castShadow />
        <mesh geometry={g.door} material={k.mat('grid_switch', m.door)} />
        <mesh geometry={g.contacts} material={k.mat('grid_switch', m.blade)} />
        <mesh ref={blades} geometry={g.blades} material={k.mat('grid_switch', m.blade)} position={[SWITCH[0], SWITCH[1] + 0.24, SWITCH[2] + 0.36]} userData={MOVING} />
      </group>
      <mesh geometry={barGeos} material={k.mat('grid_switch', m.coils)} visible={!overlays.isolate && overlays.explode < 0.02} raycast={NO_RAYCAST} />
      <FlowArrows
        lines={LINES}
        on={overlays.flowPath && overlays.explode < 0.02 && !k.pointing}
        spacing={0.6}
        read={(i, out) => {
          out.speed = i < 2 ? (0.9 * r.inputs.coolingPct) / 100 : (1.5 * r.currentKA) / 2.47;
          out.color = i === 0 ? FLOW_COLORS.waterIn : i === 1 ? FLOW_COLORS.waterOut : '#ffd45e';
        }}
      />
    </group>
  );
});
