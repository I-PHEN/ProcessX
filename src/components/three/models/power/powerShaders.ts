/**
 * The light and weather of the power station scene, drawn on the graphics card: a night sky, a river, a
 * city whose windows go out district by district, lamps and their reflections, the cooling tower's cloud, the
 * steam in the turbine and rain. The materials share one set of uniforms, so a frame writes each number once.
 */
import * as THREE from 'three';

export function createSceneUniforms() {
  return {
    uTime: { value: 0 },
    /** 0 dusk to 1 night. */
    uNight: { value: 0.6 },
    uRain: { value: 0 },
    uHot: { value: 0 },
    uFlash: { value: 0 },
    /** Brightness of each district, eased, and the share of the city that is lit. */
    uLit: { value: new Array<number>(6).fill(1) },
    uCity: { value: 1 },
    /** Lamps dim and stutter when the grid sags. */
    uSag: { value: 1 },
    uWheel: { value: 0 },
    uFire: { value: 1 },
    uPower: { value: 0 },
  };
}
export type SceneUniforms = ReturnType<typeof createSceneUniforms>;

const OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
const HASH = /* glsl */ `
  float hash1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash1(i), hash1(i + vec2(1, 0)), f.x), mix(hash1(i + vec2(0, 1)), hash1(i + vec2(1, 1)), f.x), f.y);
  }
`;
/** Sky colour at a height above the horizon, shared by the dome and the river. */
const SKY = /* glsl */ `
  uniform float uNight; uniform float uRain; uniform float uHot; uniform float uFlash; uniform float uCity;
  vec3 skyAt(float h, float toCity) {
    float d = 1.0 - uNight;
    vec3 zenith = mix(vec3(0.0045, 0.0075, 0.021), vec3(0.024, 0.042, 0.115), d);
    vec3 mid = mix(vec3(0.010, 0.017, 0.048), vec3(0.075, 0.070, 0.185), d);
    vec3 low = mix(vec3(0.022, 0.030, 0.072), vec3(0.72, 0.23, 0.10), d * d * (0.3 + 0.7 * toCity));
    low = mix(low, vec3(0.30, 0.10, 0.045), uHot * 0.35);
    vec3 col = mix(low, mid, smoothstep(0.0, 0.13, h));
    col = mix(col, zenith, smoothstep(0.08, 0.5, h));
    // The city's own light on the haze: gone when it is dark.
    col += vec3(0.085, 0.043, 0.022) * uCity * toCity * exp(-max(h, 0.0) * 15.0);
    vec3 storm = vec3(0.012, 0.015, 0.024) + vec3(0.02, 0.018, 0.02) * exp(-max(h, 0.0) * 9.0);
    col = mix(col, storm, uRain * 0.85);
    return col + vec3(0.34, 0.40, 0.58) * uFlash * (0.35 + 0.65 * toCity);
  }
`;

/** The dome: dusk to night, stars that come out as the city goes dark, a moon, and hills behind the skyline. */
export function createSkyMaterial(u: SceneUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `
      varying vec3 vDir; varying vec3 vSky; varying float vAz; varying float vToCity;
      ${SKY}
      void main() {
        vDir = position;
        // The colours change slowly, so the corners of the dome work them out and the pixels only mix them.
        vAz = 4.712389 - uv.x * 6.2831853;
        vToCity = smoothstep(1.7, 0.25, abs(vAz + 0.12));
        vSky = skyAt(normalize(position).y, vToCity);
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        // At the very back, drawn after everything solid: covered sky costs nothing.
        gl_Position = vec4(p.xy, p.w * 0.999999, p.w);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uNight; uniform float uRain; uniform float uCity;
      varying vec3 vDir; varying vec3 vSky; varying float vAz; varying float vToCity;
      ${HASH}
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        float az = vAz;
        float toCity = vToCity;
        vec3 col = vSky;
        // Thin bands of cloud that still hold the last light. Each part is worked out only where it can show.
        if (uNight < 0.95 && h > 0.015 && h < 0.36) {
          float band = noise(vec2(az * 3.2 + uTime * 0.004, h * 30.0)) * 0.55;
          col += vec3(0.36, 0.13, 0.11) * (1.0 - uNight) * band * smoothstep(0.02, 0.08, h) * smoothstep(0.34, 0.1, h) * toCity;
        }
        // Stars, drowned by city light and dusk: when the city goes dark, they come out.
        if (h > 0.03) {
          vec2 g = vec2(az * 46.0, h * 50.0);
          vec2 cell = floor(g);
          float r = hash1(cell);
          if (r > 0.82) {
            vec2 at = vec2(hash1(cell + 7.1), hash1(cell + 3.7)) * 0.7 + 0.15;
            float star = smoothstep(0.085, 0.0, length(fract(g) - at));
            float clear = smoothstep(0.25, 0.9, uNight) * (1.0 - uRain) * smoothstep(0.03, 0.22, h);
            col += vec3(0.75, 0.82, 1.0) * star * (0.3 + 0.7 * fract(r * 57.0)) * (0.75 + 0.25 * sin(uTime * (1.0 + 3.0 * fract(r * 91.0)) + r * 40.0)) * clear * mix(2.4, 0.6, uCity);
          }
        }
        // The moon, high on the left.
        float m = dot(d, vec3(-0.4872, 0.3373, -0.8057));
        if (m > 0.985) {
          float disc = smoothstep(0.99962, 0.99974, m);
          float seas = disc > 0.0 ? 0.74 + 0.26 * noise(d.xy * 95.0) : 1.0;
          col += (vec3(1.0, 0.95, 0.84) * disc * seas * 0.9 + vec3(0.09, 0.11, 0.16) * exp((m - 1.0) * 700.0)) * (1.0 - uRain) * smoothstep(0.1, 0.5, uNight + 0.2);
        }
        // Hills, dark against the glow.
        if (h < 0.075) {
          float ridge = 0.016 + 0.028 * noise(vec2(az * 3.1 + 4.0, 0.5)) + 0.010 * noise(vec2(az * 11.0, 2.5));
          vec3 land = vec3(0.007, 0.010, 0.021) + vSky * 0.05;
          col = mix(land, col, smoothstep(ridge - 0.0015, ridge + 0.0015, h));
        }
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }
    `,
    depthWrite: false, side: THREE.BackSide, fog: false,
  });
}

/** The river: sky on its surface, and the city standing on its head underneath, seen through it. */
export function createRiverMaterial(u: SceneUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      ${HASH}
      ${SKY}
      void main() {
        vec3 eye = normalize(cameraPosition - vWorld);
        float far = length(cameraPosition - vWorld);
        vec2 p = vWorld.xz * vec2(0.55, 2.1);
        float calm = 1.0 / (1.0 + far * 0.02);
        float w = noise(p * 1.4 + vec2(uTime * 0.35, uTime * 0.22)) + 0.6 * noise(p * 3.1 - vec2(uTime * 0.5, -uTime * 0.31)) - 0.8;
        w *= calm * (1.0 + uRain * 1.5);
        float graze = pow(1.0 - clamp(eye.y, 0.0, 1.0), 4.0);
        float toCity = smoothstep(46.0, 6.0, abs(vWorld.x + 3.0));
        vec3 col = skyAt(0.05 + 0.32 * abs(w), toCity) * (0.55 + 0.45 * graze);
        col += vec3(0.004, 0.010, 0.016);
        // Moonlight broken on the water.
        float path = exp(-pow((vWorld.x + 17.0 + vWorld.z * 0.35) * 0.30, 2.0));
        col += vec3(0.30, 0.33, 0.40) * path * smoothstep(0.24, 0.52, w) * (1.0 - uRain) * uNight * 0.6;
        gl_FragColor = vec4(col, mix(0.62, 0.42, graze) + 0.2 * clamp(w, 0.0, 1.0) + 0.12 * uRain);
        ${OUT}
      }
    `,
  });
}

/**
 * The city: every building is one instance of a box. Windows are drawn from the building's own size, each with its own
 * moment to go out. `mirror` draws the same city upside down under the water, broken up by ripples.
 */
export function createCityMaterial(u: SceneUniforms, mirror: boolean, waterY: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uWaterY: { value: waterY } },
    defines: mirror ? { MIRROR: 1 } : {},
    side: mirror ? THREE.BackSide : THREE.FrontSide,
    vertexShader: /* glsl */ `
      attribute vec4 aHouse;
      uniform float uLit[6]; uniform float uWaterY;
      varying vec3 vSize; varying vec3 vPos; varying vec3 vN; varying float vLit; varying float vSeed; varying float vStyle; varying float vY; varying float vFar;
      void main() {
        vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vPos = position * vSize;
        vN = normal;
        vLit = uLit[int(aHouse.x + 0.5)];
        vSeed = aHouse.y; vStyle = aHouse.z;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vY = w.y;
        #ifdef MIRROR
          w.y = 2.0 * uWaterY - w.y;
        #endif
        vec4 e = viewMatrix * w;
        vFar = -e.z;
        gl_Position = projectionMatrix * e;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uSag; uniform float uNight; uniform float uFlash; uniform float uCity;
      varying vec3 vSize; varying vec3 vPos; varying vec3 vN; varying float vLit; varying float vSeed; varying float vStyle; varying float vY; varying float vFar;
      ${HASH}
      void main() {
        bool side = abs(vN.y) < 0.5;
        vec2 wall = abs(vN.x) > 0.5 ? vec2(vPos.z + vSize.z * 0.5, vPos.y + vSize.y * 0.5) : vec2(vPos.x + vSize.x * 0.5, vPos.y + vSize.y * 0.5);
        float wide = abs(vN.x) > 0.5 ? vSize.z : vSize.x;
        // A cool body against the sky, a little lighter where it faces the station's lamps.
        float d = 1.0 - uNight;
        vec3 body = mix(vec3(0.010, 0.013, 0.024), vec3(0.030, 0.027, 0.046), d) * (0.75 + 0.5 * fract(vSeed * 7.3));
        body *= side ? (abs(vN.z) > 0.5 ? 1.15 : 0.7) : 1.5;
        body += vec3(0.05, 0.026, 0.010) * vLit * uCity * exp(-vY * 0.75);
        body += vec3(0.10, 0.12, 0.17) * uFlash;
        vec3 col = body;
        if (side) {
          vec2 want = vStyle > 1.5 ? vec2(0.24, 0.30) : vStyle > 0.5 ? vec2(0.36, 0.26) : vec2(0.27, 0.34);
          vec2 n = max(floor(vec2(wide, vSize.y) / want), 1.0);
          vec2 q = wall / vec2(wide, vSize.y) * n;
          vec2 id = floor(q);
          vec2 f = fract(q);
          float r = hash1(id + vec2(vSeed * 71.0 + vN.x * 13.0, vSeed * 31.0 + vN.z * 5.0));
          float r2 = fract(r * 47.13);
          float home = step(0.46 + 0.22 * fract(vSeed * 3.1), r);
          // Each window has its own moment: the district goes out in a scatter, not like a switch.
          float on = home * smoothstep(r2 * 0.86, r2 * 0.86 + 0.14, vLit);
          vec2 pane = vStyle > 0.5 && vStyle < 1.5 ? vec2(0.04, 0.24) : vec2(0.2, 0.22);
          vec2 soft = fwidth(q) + 0.02;
          vec2 e = smoothstep(pane - soft, pane + soft, f) * smoothstep(pane - soft, pane + soft, 1.0 - f);
          float glass = e.x * e.y;
          // Far or small windows melt into their average instead of shimmering.
          float blur = clamp(max(soft.x, soft.y) * 1.9 - 0.75, 0.0, 1.0);
          glass = mix(glass, 0.32, blur);
          vec3 tone = r2 < 0.66 ? vec3(1.0, 0.50, 0.15) : r2 < 0.88 ? vec3(1.0, 0.70, 0.36) : vec3(0.42, 0.68, 1.0);
          float tv = r2 > 0.92 ? 0.7 + 0.3 * sin(uTime * 7.0 + r * 90.0) * sin(uTime * 2.3 + r * 31.0) : 1.0;
          float bright = (0.16 + 0.95 * fract(r * 91.7) * fract(r * 91.7)) * tv;
          float top = step(id.y, n.y - 0.5);
          col += tone * glass * on * bright * uSag * top * 1.35;
          // Unlit glass still shows a breath of sky.
          col += vec3(0.010, 0.014, 0.024) * glass * (1.0 - on);
          // A lit crown on the tall ones.
          if (vStyle > 1.5) col += mix(vec3(0.25, 0.75, 1.0), vec3(1.0, 0.45, 0.2), step(0.5, fract(vSeed * 9.7))) * smoothstep(vSize.y - 0.16, vSize.y - 0.08, wall.y) * vLit * uSag * 0.9;
        }
        #ifdef MIRROR
          float ripple = 0.5 + 0.5 * sin(vY * 9.0 - uTime * 2.6 + sin(vPos.x * 3.0 + vSeed * 40.0) * 1.8);
          col *= (0.30 + 0.95 * ripple) * exp(-vY * 0.12) * 1.2;
        #endif
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }
    `,
  });
}

/** Landmarks that are light themselves: neon, the hospital's cross, stadium floodlights, bridge and shop fronts. */
export function createNeonMaterial(u: SceneUniforms, mirror: boolean, waterY: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uWaterY: { value: waterY } },
    defines: mirror ? { MIRROR: 1 } : {},
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aGlow; attribute float aDistrict;
      uniform float uLit[6]; uniform float uWaterY;
      varying vec3 vGlow; varying float vOn; varying float vY;
      void main() {
        vGlow = aGlow;
        vOn = uLit[int(aDistrict + 0.5)];
        vec4 w = modelMatrix * vec4(position, 1.0);
        vY = w.y;
        #ifdef MIRROR
          w.y = 2.0 * uWaterY - w.y;
        #endif
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSag; uniform float uTime;
      varying vec3 vGlow; varying float vOn; varying float vY;
      void main() {
        // Tubes stutter before they die.
        float stutter = vOn > 0.02 && vOn < 0.98 ? step(0.45, fract(sin(floor(uTime * 24.0) * 12.9898) * 43758.5)) : 1.0;
        vec3 col = vGlow * vOn * stutter * uSag + vec3(0.008, 0.010, 0.016);
        #ifdef MIRROR
          col *= 0.42 * (0.6 + 0.4 * sin(vY * 21.0 - uTime * 3.0));
        #endif
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }
    `,
  });
}

/**
 * Every lamp and glow in the scene as one mesh of soft, camera-facing discs. `aKind`: 0 to 5 a district, 6 always on,
 * 7 a blinking beacon, 8 the fire. `aWheel` puts a lamp on the turning ferris wheel.
 */
export function createGlowMaterial(u: SceneUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aAt; attribute vec2 aSize; attribute vec4 aColor; attribute float aKind; attribute vec3 aWheel;
      uniform float uLit[6]; uniform float uSag; uniform float uTime; uniform float uWheel; uniform float uFire; uniform float uRain;
      varying vec2 vUv; varying vec3 vCol;
      void main() {
        vec3 at = aAt;
        if (aWheel.x > 0.0) {
          float a = aWheel.y + uWheel;
          at.x += cos(a) * aWheel.x;
          at.y += sin(a) * aWheel.x * aWheel.z;
        }
        float on = aKind < 5.5 ? uLit[int(aKind + 0.5)] * uSag
          : aKind < 6.5 ? 1.0
          : aKind < 7.5 ? smoothstep(0.35, 0.0, abs(fract(uTime * 0.55 + aAt.x * 0.13) - 0.5))
          : uFire * (0.9 + 0.1 * sin(uTime * 17.0) + 0.06 * sin(uTime * 29.0));
        vCol = aColor.rgb * aColor.a * on * (1.0 + 0.25 * uRain);
        vUv = position.xy * 2.0;
        vec4 e = viewMatrix * vec4(at, 1.0);
        e.xy += position.xy * aSize;
        gl_Position = on < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * e;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vCol;
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        float a = (1.0 - r) * (1.0 - r);
        gl_FragColor = vec4(vCol * (a * 0.75 + a * a * a * 1.6), 1.0);
        ${OUT}
      }
    `,
  });
}

/** Sparks of light running along the power lines: more and faster with more power. */
export function createPulseMaterial(u: SceneUniforms, travel: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uTravel: travel }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aA; attribute vec3 aB; attribute vec3 aRun;
      uniform float uTravel; uniform float uPower;
      varying vec2 vUv; varying float vOn;
      void main() {
        float s = fract(aRun.x + uTravel * aRun.z);
        vec3 at = mix(aA, aB, s);
        at.y -= aRun.y * 4.0 * s * (1.0 - s);
        vOn = smoothstep(0.02, 0.25, uPower);
        vUv = position.xy * 2.0;
        vec4 e = viewMatrix * vec4(at, 1.0);
        e.xy += position.xy * 0.20 * (0.75 + 0.35 * uPower) * (1.0 + -e.z * 0.012);
        gl_Position = vOn < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * e;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying float vOn;
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        float a = 1.0 - r;
        gl_FragColor = vec4((vec3(1.0, 0.78, 0.35) * a * a + vec3(1.0) * pow(a, 6.0)) * vOn, 1.0);
        ${OUT}
      }
    `,
  });
}

/** Cloud off the cooling tower, or steam off the relief valve: soft billows that swell and lean with the wind. */
export function createPlumeMaterial(u: SceneUniforms, p: { rise: { value: number }; amount: { value: number } }, o: { height: number; spread: number; size: number; lean: [number, number]; warm: number; /** 1 under a daylight sky, where a cloud is white. */ day?: { value: number } }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...u, uRise: p.rise, uAmount: p.amount,
      uHeight: { value: o.height }, uSpread: { value: o.spread }, uSize: { value: o.size }, uLean: { value: new THREE.Vector2(...o.lean) }, uWarm: { value: o.warm }, uDay: o.day ?? { value: 0 },
    },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uRise; uniform float uHeight; uniform float uSpread; uniform float uSize; uniform vec2 uLean; uniform float uAmount;
      varying vec2 vUv; varying float vFade; varying float vAge; varying float vTurn;
      void main() {
        float s = fract(aSeed.z + uRise);
        float up = uHeight * (0.35 + 0.65 * min(uAmount, 1.2));
        vec3 at = vec3(aSeed.x * uSpread, s * up, aSeed.y * uSpread);
        at.xz *= 1.0 + 1.1 * s;
        at.xz += uLean * s * s * up;
        at.x += 0.35 * uSize * sin(aSeed.z * 21.0 + s * 5.0) * s;
        vec4 e = viewMatrix * modelMatrix * vec4(at, 1.0);
        e.xy += position.xy * uSize * aSeed.w * (0.75 + 2.1 * s);
        vUv = position.xy * 2.0;
        vAge = s;
        vFade = smoothstep(0.0, 0.10, s) * pow(1.0 - s, 1.35) * uAmount;
        vTurn = aSeed.z * 6.2831 + s * 1.4;
        gl_Position = vFade < 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * e;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight; uniform float uFlash; uniform float uCity; uniform float uWarm; uniform float uDay;
      varying vec2 vUv; varying float vFade; varying float vAge; varying float vTurn;
      ${HASH}
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        float c = cos(vTurn), s = sin(vTurn);
        vec2 q = mat2(c, -s, s, c) * vUv;
        float billow = noise(q * 2.3 + vTurn * 3.0) * 0.65 + noise(q * 5.1 - vTurn) * 0.35;
        float body = smoothstep(1.0, 0.15, r + (billow - 0.5) * 0.75);
        float a = body * vFade * 0.40;
        if (a < 0.004) discard;
        // Lamps below light the young cloud, the moon and the last of the dusk light the rest.
        vec3 lamp = vec3(0.95, 0.66, 0.40) * exp(-vAge * 5.0) * uWarm;
        vec3 sky = mix(vec3(0.17, 0.20, 0.29), vec3(0.62, 0.36, 0.33), 1.0 - uNight);
        vec3 col = (lamp + sky * (0.6 + 0.6 * smoothstep(-0.6, 0.8, vUv.y))) * (0.62 + 0.6 * billow);
        col = mix(col, vec3(0.80, 0.84, 0.90) + 0.55 * (vUv.y * 0.35 + billow - 0.35), uDay);
        col += vec3(0.5, 0.55, 0.7) * uFlash;
        gl_FragColor = vec4(col, a * (1.0 + 0.7 * uDay));
        ${OUT}
      }
    `,
  });
}

/** Steam through the opened turbine: it swirls, swells and pales from hot yellow to cool white. */
export function createTurbineSteamMaterial(u: SceneUniforms, run: { value: number }, amount: { value: number }, o: { x0: number; x1: number; r0: number; r1: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uRun: run, uAmount: amount, uSpan: { value: new THREE.Vector4(o.x0, o.x1, o.r0, o.r1) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uRun; uniform float uAmount; uniform vec4 uSpan;
      varying vec2 vUv; varying float vS; varying float vFade;
      void main() {
        float s = fract(aSeed.x + uRun * (0.8 + 0.4 * aSeed.w));
        float x = mix(uSpan.x, uSpan.y, s);
        float r = mix(uSpan.z, uSpan.w, pow(s, 1.5)) * (0.62 + 0.36 * aSeed.y);
        float a = aSeed.z * 6.2831 + s * 5.0;
        vec4 e = viewMatrix * modelMatrix * vec4(x, sin(a) * r, cos(a) * r, 1.0);
        e.xy += position.xy * vec2(0.26, 0.05) * (0.5 + 1.1 * s);
        vUv = position.xy * 2.0; vS = s;
        vFade = smoothstep(0.0, 0.08, s) * smoothstep(1.0, 0.85, s) * uAmount;
        gl_Position = projectionMatrix * e;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying float vS; varying float vFade;
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        float a = (1.0 - r) * (1.0 - r) * vFade;
        vec3 col = mix(vec3(1.0, 0.58, 0.14), vec3(0.55, 0.72, 0.95), smoothstep(0.1, 0.95, vS));
        gl_FragColor = vec4(col * a * mix(0.85, 0.34, vS), 1.0);
        ${OUT}
      }
    `,
  });
}

/** Falling water: inside the cooling tower, off the condenser's tubes, and rain. A box of streaks, each falling round and round. */
export function createDropsMaterial(u: SceneUniforms, fall: { value: number }, amount: { value: number }, o: { box: [number, number, number]; size: [number, number]; color: string; alpha: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uFall: fall, uAmount: amount, uBox: { value: new THREE.Vector3(...o.box) }, uDrop: { value: new THREE.Vector2(...o.size) }, uColor: { value: new THREE.Color(o.color) }, uAlpha: { value: o.alpha } },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uFall; uniform float uAmount; uniform vec3 uBox; uniform vec2 uDrop;
      varying vec2 vUv; varying float vA;
      void main() {
        float s = fract(aSeed.z + uFall * (0.8 + 0.4 * aSeed.w));
        vec3 at = vec3(aSeed.x * uBox.x, (1.0 - s) * uBox.y, aSeed.y * uBox.z);
        vec4 e = viewMatrix * modelMatrix * vec4(at, 1.0);
        e.xy += position.xy * uDrop;
        vUv = position.xy * 2.0;
        vA = step(aSeed.w, uAmount) * smoothstep(0.0, 0.06, s) * smoothstep(1.0, 0.92, s);
        gl_Position = vA < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * e;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uAlpha;
      varying vec2 vUv; varying float vA;
      void main() {
        float a = (1.0 - abs(vUv.x)) * (1.0 - vUv.y * vUv.y) * vA * uAlpha;
        gl_FragColor = vec4(uColor, a);
        ${OUT}
      }
    `,
  });
}
