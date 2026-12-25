'use client';

/** The drop the story follows: a bright bead with a short tail, seen through steel, running its path again and again. */
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { DropKind, DropRun, PowerLive } from '@/lib/power/live';
import { useSafeDispose } from '@/lib/three/useDispose';

const BEADS = 12;
const COLOR: Record<DropKind, THREE.Color> = { water: new THREE.Color('#39b8ff'), steam: new THREE.Color('#ffb13b'), spark: new THREE.Color('#fff0a8') };
const NO_RAYCAST = () => null;

interface Laid {
  run: DropRun;
  at: Float32Array;
  length: number;
}
function layOut(run: DropRun): Laid {
  const at = new Float32Array(run.path.length);
  for (let i = 1; i < run.path.length; i++) {
    const [a, b] = [run.path[i - 1], run.path[i]];
    at[i] = at[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return { run, at, length: at[at.length - 1] };
}
function place({ run, at, length }: Laid, s: number, out: THREE.Vector3): void {
  const d = Math.max(0, Math.min(length, s));
  let i = 1;
  while (i < at.length - 1 && at[i] < d) i += 1;
  const f = at[i] > at[i - 1] ? (d - at[i - 1]) / (at[i] - at[i - 1]) : 0;
  const [a, b] = [run.path[i - 1], run.path[i]];
  out.set(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f);
}

export function StoryDrop({ live }: { live: PowerLive }) {
  const own = useMemo(() => ({
    geo: new THREE.PlaneGeometry(1, 1),
    mat: new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#39b8ff') }, uOn: { value: 0 } },
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = position.xy * 2.0;
          vec4 e = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          e.xy += position.xy * length(instanceMatrix[0].xyz) * (1.0 + -e.z * 0.05);
          gl_Position = projectionMatrix * e;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uOn;
        varying vec2 vUv;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float a = 1.0 - r;
          gl_FragColor = vec4((uColor * a * a * 1.3 + vec3(1.0) * pow(a, 7.0) * 1.6) * uOn, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  }), []);
  useSafeDispose(own, (o) => { o.geo.dispose(); o.mat.dispose(); });
  const mesh = useRef<THREE.InstancedMesh>(null);
  const st = useRef<{ laid: Laid | null; s: number; p: THREE.Vector3; m: THREE.Matrix4 }>({ laid: null, s: 0, p: new THREE.Vector3(), m: new THREE.Matrix4() });
  useFrame((state, raw) => {
    const it = mesh.current;
    if (!it) return;
    const dt = Math.min(raw, 0.05);
    const s = st.current;
    const run = live.drop;
    // A new stop: let the old drop fade, then start the new path from its beginning.
    if (run !== (s.laid?.run ?? null) && (own.mat.uniforms.uOn.value < 0.04 || !s.laid)) {
      s.laid = run ? layOut(run) : null;
      s.s = 0;
      if (run) own.mat.uniforms.uColor.value.copy(COLOR[run.kind]);
    }
    const same = run !== null && s.laid?.run === run;
    const u = own.mat.uniforms.uOn;
    u.value += ((same ? 1 : 0) - u.value) * (1 - Math.exp(-dt * 7));
    it.visible = s.laid !== null && u.value > 0.02;
    if (!it.visible || !s.laid) return;
    s.s += s.laid.run.speed * dt;
    const tail = 0.1 * s.laid.run.speed;
    if (s.s > s.laid.length + BEADS * tail) s.s = 0;
    const beat = 1 + 0.12 * Math.sin(state.clock.elapsedTime * 6);
    for (let i = 0; i < BEADS; i++) {
      const at = s.s - i * tail;
      place(s.laid, at, s.p);
      const size = at < 0 || at > s.laid.length ? 0 : (i === 0 ? 0.5 * beat : 0.3 * (1 - i / BEADS));
      s.m.makeScale(size, size, size).setPosition(s.p);
      it.setMatrixAt(i, s.m);
    }
    it.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={mesh} args={[own.geo, own.mat, BEADS]} renderOrder={30} frustumCulled={false} raycast={NO_RAYCAST} visible={false} userData={{ noBatch: true, noCollide: true, precompile: true }} />;
}
