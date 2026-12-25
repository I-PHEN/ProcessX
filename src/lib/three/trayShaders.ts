/**
 * What happens on a distillation tray, drawn on the graphics card: froth that boils and drifts toward
 * the weir, vapour rising off it to the tray above, and liquid pouring down the downcomer. Every tray
 * is one instance of the same few shapes, so the whole column moves without any work per frame on the CPU.
 *
 * Shapes are in tray coordinates with the weir on the +x side; alternate trays are turned half round.
 */
import * as THREE from 'three';

/** A slab with the plan of a tray: a disc with one side cut straight at `chord`. Bottom at y = 0, top at y = 1. */
function discSlab(radius: number, keepX: (x: number) => number, rings: number, segments: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const at = (ring: number, seg: number, y: number) => {
    const r = (ring / rings) * radius;
    const a = (seg / segments) * Math.PI * 2;
    pos.push(keepX(Math.cos(a) * r), y, Math.sin(a) * r);
    return pos.length / 3 - 1;
  };
  const top: number[][] = [];
  for (let r = 0; r <= rings; r++) top.push(Array.from({ length: segments + 1 }, (_, s) => at(r, s, 1)));
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segments; s++) idx.push(top[r][s], top[r + 1][s + 1], top[r + 1][s], top[r][s], top[r][s + 1], top[r + 1][s + 1]);
  }
  const rim = [0, 1].map((y) => Array.from({ length: segments + 1 }, (_, s) => at(rings, s, y)));
  for (let s = 0; s < segments; s++) idx.push(rim[0][s], rim[1][s], rim[1][s + 1], rim[0][s], rim[1][s + 1], rim[0][s + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** The bubbling part of a tray, from the wall to the weir. */
export const trayActiveGeometry = (radius: number, weirX: number, rings = 11, segments = 56) =>
  discSlab(radius, (x) => Math.min(x, weirX), rings, segments);

/** The downcomer beside it, from the weir to the wall, with the weir at x = 0. */
export const downcomerGeometry = (radius: number, weirX: number) => {
  const g = discSlab(radius, (x) => Math.max(x, weirX), 1, 40);
  g.translate(-weirX, 0, 0);
  return g;
};

/** Puffs of vapour over a footprint one unit across, rising from y = 0 to y = 1. */
export function vapourGeometry(puffs: number, weirX = 0.5): THREE.BufferGeometry {
  const corner: number[] = [];
  const seed: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < puffs; i++) {
    // An even scatter over the disc (golden angle), kept off the downcomer.
    const r = Math.sqrt((i + 0.5) / puffs) * 0.86;
    const a = i * 2.39996;
    const x = Math.min(Math.cos(a) * r, weirX);
    for (const [cx, cy] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      corner.push(cx, cy, 0);
      seed.push(x, Math.sin(a) * r, (i * 0.618034) % 1, 0.75 + ((i * 0.377) % 0.5));
    }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(corner, 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
  g.setIndex(idx);
  return g;
}

const INSTANCE = /* glsl */ `
  mat4 toWorld() {
    #ifdef USE_INSTANCING
      return modelMatrix * instanceMatrix;
    #else
      return modelMatrix;
    #endif
  }
  vec3 tint() {
    #ifdef USE_INSTANCING_COLOR
      return instanceColor;
    #else
      return vec3(1.0);
    #endif
  }
`;

const CELLS = /* glsl */ `
  vec2 hash2(vec2 p) {
    return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
  }
  /** Distance to the nearest bubble centre, and the way to it. */
  vec3 bubbles(vec2 p, float t) {
    vec2 cell = floor(p);
    vec2 f = p - cell;
    float best = 8.0;
    vec2 way = vec2(0.0);
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 o = vec2(float(i), float(j));
        vec2 h = hash2(cell + o);
        vec2 d = o + 0.5 + 0.36 * sin(t * (1.4 + h.y) + 6.2831 * h) - f;
        float q = dot(d, d);
        if (q < best) { best = q; way = d; }
      }
    }
    return vec3(sqrt(best), way);
  }
`;

export interface TrayUniforms {
  uLiq: { value: number };
  uVap: { value: number };
}

/** Froth: the tray's own colour near the deck, whiter and bubblier toward the top. */
export function createFrothMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uLiq: { value: 0 }, uVap: { value: 0 }, uOpacity: { value: 0.9 }, uFlood: { value: 0 }, uScale: { value: 25 } },
    transparent: true,
    vertexShader: /* glsl */ `
      uniform float uVap;
      varying vec3 vLocal; varying vec3 vWorld; varying vec3 vTint; varying float vLift; varying float vTop;
      ${INSTANCE}
      void main() {
        vec3 p = position;
        float lift = sin(p.x * 17.0 + uVap * 3.1) * sin(p.z * 15.0 - uVap * 2.3) + 0.5 * sin(p.x * 24.0 - p.z * 21.0 + uVap * 4.7);
        vLift = lift;
        vTop = step(0.99, normal.y);
        p.y += step(0.5, p.y) * lift * 0.16;
        mat4 m = toWorld();
        vec4 w = m * vec4(p, 1.0);
        // How big the slab is on the ground, so bubbles stay round on a stretched one.
        vLocal = vec3(p.x * length(m[0].xyz), w.y - m[3].y, p.z * length(m[2].xyz));
        vWorld = w.xyz;
        vTint = tint();
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLiq; uniform float uVap; uniform float uOpacity; uniform float uFlood; uniform float uScale;
      varying vec3 vLocal; varying vec3 vWorld; varying vec3 vTint; varying float vLift; varying float vTop;
      ${CELLS}
      void main() {
        // From above the froth drifts to the weir; from the side its bubbles climb.
        float around = atan(vLocal.z, vLocal.x) * 0.44;
        vec2 p = mix(vec2(around, vLocal.y - uVap * 0.07), vec2(vLocal.x - uLiq * 0.12, vLocal.z), vTop) * uScale;
        // Two sizes of bubble: big ones, and the fine foam packed between them.
        vec3 big = bubbles(p, uVap * 1.5);
        vec3 fine = bubbles(p * 2.3 + 17.0, uVap * 1.9);
        float wall = 0.6 * smoothstep(0.2, 0.62, big.x) + 0.4 * smoothstep(0.15, 0.6, fine.x);
        float glint = smoothstep(0.12, 0.03, length(big.yz + vec2(0.13, -0.15))) + 0.6 * smoothstep(0.13, 0.04, length(fine.yz + vec2(0.13, -0.15)));
        float up = mix(smoothstep(0.0, 0.055, vLocal.y), 1.0, vTop);
        vec3 white = mix(vec3(0.95, 0.98, 1.0), vec3(1.0, 0.86, 0.6), uFlood);
        // Clear liquid at the deck, foam above it.
        vec3 col = mix(vTint * 0.85, mix(vTint, white, 0.3 + 0.42 * wall), 0.25 + 0.75 * up);
        col *= 0.82 + 0.12 * vTop + 0.09 * vLift;
        col += glint * 0.22 * up;
        gl_FragColor = vec4(col, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Vapour: soft puffs that swell as they rise and thin out below the next tray. */
export function createVapourMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uVap: { value: 0 }, uOpacity: { value: 0.5 }, uSize: { value: 0.17 } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uVap; uniform float uSize;
      varying vec2 vUv; varying float vFade; varying vec3 vTint; varying float vTurn;
      ${INSTANCE}
      void main() {
        float u = fract(aSeed.z + uVap * (0.42 + 0.12 * aSeed.w));
        vec3 centre = vec3(aSeed.x + 0.07 * sin(uVap * 1.7 + aSeed.z * 19.0), u, aSeed.y);
        vec4 eye = viewMatrix * toWorld() * vec4(centre, 1.0);
        eye.xy += position.xy * uSize * aSeed.w * (0.55 + 0.75 * u) * vec2(1.0, 1.25);
        vUv = position.xy * 2.0;
        vFade = smoothstep(0.0, 0.18, u) * (1.0 - smoothstep(0.55, 1.0, u));
        vTint = tint();
        vTurn = aSeed.z * 6.2831 + uVap * 0.6;
        gl_Position = projectionMatrix * eye;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv; varying float vFade; varying vec3 vTint; varying float vTurn;
      void main() {
        float r = length(vUv);
        float a = atan(vUv.y, vUv.x);
        float edge = r + 0.12 * sin(a * 3.0 + vTurn) + 0.07 * sin(a * 5.0 - vTurn * 1.7);
        float body = 1.0 - smoothstep(0.12, 0.95, edge);
        float alpha = body * vFade * uOpacity;
        if (alpha < 0.012) discard;
        gl_FragColor = vec4(mix(vTint, vec3(1.0, 0.97, 0.9), 0.35 + 0.3 * body), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Liquid falling down a downcomer: long bright ribbons, breaking white where it lands. */
export function createDowncomerMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uLiq: { value: 0 }, uOpacity: { value: 0.88 } },
    transparent: true,
    vertexShader: /* glsl */ `
      varying vec3 vLocal; varying float vUp; varying vec3 vTint; varying float vTop; varying float vHigh;
      ${INSTANCE}
      void main() {
        mat4 m = toWorld();
        vec4 w = m * vec4(position, 1.0);
        vLocal = vec3(position.x, w.y - m[3].y, position.z);
        vUp = position.y;
        vHigh = length(m[1].xyz);
        vTop = step(0.99, normal.y);
        vTint = tint();
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLiq; uniform float uOpacity;
      varying vec3 vLocal; varying float vUp; varying vec3 vTint; varying float vTop; varying float vHigh;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = p - i; f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        float sway = 0.7 * sin(vLocal.y * 21.0 + uLiq * 3.0);
        float across = (vLocal.x + vLocal.z * 0.7) * 170.0 + sway;
        float ribbon = noise(vec2(across * 0.42, vLocal.y * 7.0 + uLiq * 4.6)) * 0.5
          + noise(vec2(across, vLocal.y * 11.0 + uLiq * 7.4)) * 0.32
          + noise(vec2(across * 2.2, vLocal.y * 26.0 + uLiq * 12.0)) * 0.18;
        float bright = smoothstep(0.46, 0.74, ribbon);
        float splash = (1.0 - smoothstep(0.0, 0.055, vLocal.y)) * (0.55 + 0.45 * noise(vec2(across, uLiq * 9.0)));
        float lip = smoothstep(vHigh - 0.03, vHigh, vLocal.y);
        vec3 col = vTint * (0.62 + 0.3 * ribbon);
        col = mix(col, vec3(0.93, 0.98, 1.0), clamp(0.62 * bright + 0.8 * splash + 0.4 * lip, 0.0, 0.92));
        gl_FragColor = vec4(col, uOpacity * mix(0.72 + 0.28 * bright, 1.0, max(splash, vTop)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
