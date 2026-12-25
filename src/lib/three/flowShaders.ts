import * as THREE from 'three';

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export interface FeedSplitVisuals {
  q: number;
  vaporFrac: number;
  liquidFrac: number;
  subcoolBoost: number;
  superheatBoost: number;
  mode: 'liquid' | 'two_phase' | 'vapor';
  summary: string;
}

/**
 * Deterministic thermal-quality split at feed sparger F-101:
 *  - q >= 1: subcooled/saturated liquid pours strictly downward
 *  - 0 < q < 1: simultaneous two-phase flash (1-q vapor up, q liquid down)
 *  - q <= 0: saturated/superheated vapor billows strictly upward
 */
export function computeFeedSplitVisuals(q: number): FeedSplitVisuals {
  const safeQ = Number.isFinite(q) ? q : 0.88;
  const vaporFrac = clamp01(1 - safeQ);
  const liquidFrac = clamp01(safeQ);
  const subcoolBoost = clamp01((safeQ - 1) / 0.5);
  const superheatBoost = clamp01(-safeQ / 0.4);
  const mode: FeedSplitVisuals['mode'] =
    safeQ >= 0.995 ? 'liquid' : safeQ <= 0.005 ? 'vapor' : 'two_phase';

  let summary: string;
  if (safeQ > 1.02) {
    summary = '100% L · subcooled';
  } else if (safeQ >= 0.995) {
    summary = '100% L · sat. liq';
  } else if (safeQ < -0.02) {
    summary = '100% V · superheated';
  } else if (safeQ <= 0.005) {
    summary = '100% V · sat. vap';
  } else {
    summary = `${Math.round(liquidFrac * 100)}% L / ${Math.round(vaporFrac * 100)}% V`;
  }

  return {
    q: safeQ,
    vaporFrac,
    liquidFrac,
    subcoolBoost,
    superheatBoost,
    mode,
    summary,
  };
}

export interface HydraulicVisuals {
  frothH: number;
  frothOpacity: number;
  dcBackupVisible: boolean;
  dcFillFrac: number;
  dcFloodAlert: number;
  dcOpacity: number;
  curtainScaleX: number;
  curtainScaleZ: number;
  curtainOpacity: number;
  weepActive: boolean;
  weepIntensity: number;
  weepSpeed: number;
  floodIntensity: number;
  entrainmentIntensity: number;
  vaporRiseSpan: number;
}

/**
 * Maps Fair/Eduljee hydraulic outputs monotonically into 3D tray visual parameters
 * for froth expansion, downcomer liquid backup, weir curtain thinning, weeping rain,
 * and upward mist entrainment.
 */
export function computeHydraulicVisuals(params: {
  floodFrac: number;
  downcomerBackupFrac: number;
  weepRatio: number;
  traySpacing: number;
  vbar: number;
  pinched: boolean;
}): HydraulicVisuals {
  const { floodFrac, downcomerBackupFrac, weepRatio, traySpacing, vbar, pinched } = params;
  const floodMetric = Math.max(floodFrac, downcomerBackupFrac);
  const floodIntensity = clamp01((floodMetric - 0.72) / 0.3);
  const entrainmentIntensity = clamp01((floodFrac - 0.78) / 0.26);
  const weepActive = weepRatio > 1.0;
  const weepIntensity = clamp01((weepRatio - 1.0) / 0.85);

  // A working sieve tray froths to about a quarter of the gap above it.
  const baseFroth = pinched ? 0.048 : Math.min(0.09, traySpacing * (0.13 + (vbar / 1600) * 0.36));
  const swelledFroth = baseFroth + floodIntensity * Math.max(0, traySpacing * 0.78 - baseFroth);
  const frothH = Math.min(traySpacing * 0.85, swelledFroth * (1 - 0.55 * weepIntensity));
  const frothOpacity = Math.min(
    0.76,
    (pinched ? 0.52 : 0.3) + floodIntensity * 0.38 - weepIntensity * 0.16,
  );

  const dcBackupVisible = downcomerBackupFrac > 0.62 && !weepActive;
  const dcFillFrac = clamp01(downcomerBackupFrac * 0.92 * (1 - 0.65 * weepIntensity));
  const dcFloodAlert = clamp01((downcomerBackupFrac - 0.78) / 0.24);
  const dcOpacity = Math.min(0.86, 0.48 + dcFloodAlert * 0.38);

  const curtainScaleX = Math.max(0.24, 1 - 0.72 * weepIntensity);
  const curtainScaleZ = Math.max(0.35, 1 - 0.55 * weepIntensity);
  const curtainOpacity = Math.max(0.22, 0.88 - 0.62 * weepIntensity);

  const weepSpeed = 0.85 + 0.9 * weepIntensity;
  const vaporRiseSpan = Math.min(
    traySpacing * 0.94,
    traySpacing * (0.58 + 0.34 * entrainmentIntensity),
  );

  return {
    frothH,
    frothOpacity,
    dcBackupVisible,
    dcFillFrac,
    dcFloodAlert,
    dcOpacity,
    curtainScaleX,
    curtainScaleZ,
    curtainOpacity,
    weepActive,
    weepIntensity,
    weepSpeed,
    floodIntensity,
    entrainmentIntensity,
    vaporRiseSpan,
  };
}

/**
 * Glossy tray liquid pool shader preserving per-stage instanced color while adding
 * animated surface ripples, Fresnel meniscus sheen, and aerated flooding foam glint.
 */
export function createLiquidPoolMaterial(dark: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: 1 },
      uPhase: { value: 0 },
      uFlood: { value: 0 },
      uDark: { value: dark ? 1 : 0 },
      uLowPower: { value: 0 },
    },
    transparent: true,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vUv = uv;
        vec3 instCol = vec3(0.23, 0.51, 0.71);
        #ifdef USE_INSTANCING_COLOR
          instCol = instanceColor;
        #endif
        vColor = instCol;

        vec3 transformed = position;
        #ifdef USE_INSTANCING
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          vec3 scaledNormal = mat3(instanceMatrix) * normal;
          float nLen = length(scaledNormal);
          vec3 instNormal = nLen > 0.00001 ? scaledNormal / nLen : vec3(0.0, 1.0, 0.0);
          vec3 wNormal = mat3(modelMatrix) * instNormal;
          float wLen = length(wNormal);
          vWorldNormal = wLen > 0.00001 ? wNormal / wLen : vec3(0.0, 1.0, 0.0);
        #else
          vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif

        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeed;
      uniform float uPhase;
      uniform float uFlood;
      uniform float uDark;
      uniform float uLowPower;

      varying vec2 vUv;
      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(vec3(0.45, 0.85, 0.35));
        vec3 H = normalize(L + V);

        float ripple = 0.0;
        if (uLowPower < 0.5) {
          float r1 = sin(vWorldPos.x * 34.0 - uPhase * 3.4 + vWorldPos.z * 14.0);
          float r2 = cos(vWorldPos.z * 38.0 + uPhase * 2.7 - vWorldPos.y * 9.0);
          ripple = (r1 + r2) * 0.5;
        } else {
          ripple = sin((vWorldPos.x + vWorldPos.z) * 26.0 - uPhase * 3.0);
        }

        float ndotl = max(dot(N, L), 0.0);
        float diffuse = mix(0.62, 1.06, ndotl);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.6);
        float spec = pow(max(dot(N, H), 0.0), 32.0);
        float crest = smoothstep(0.35, 0.95, ripple);

        vec3 skySheen = mix(vec3(0.84, 0.94, 1.0), vec3(0.55, 0.78, 0.98), uDark);
        vec3 col = vColor * diffuse;
        col += skySheen * (fresnel * 0.36 + spec * 0.38);
        col += mix(vec3(0.95, 0.98, 1.0), vec3(1.0, 0.82, 0.42), uFlood) * crest * (0.08 + 0.22 * uFlood);

        gl_FragColor = vec4(col, 0.93);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Water moving through see-through pipes: core tubes inside the x-ray pipes with soft streaks that
 * travel at the line's own speed. One cheap unlit pass, no textures.
 *
 * Geometry contract (see `waterCoreGeometry` in the pump model): `uv.x` is the distance along the
 * run in metres and `aEye` is 1 on the short piece that ends at a pump's impeller eye, 0 elsewhere,
 * so several runs share one mesh and one draw call.
 *
 * - `uPhase` is advanced by the caller in metres travelled (real velocity × a visual scale), so
 *   the streaks stop dead when the flow stops while the pipe stays full.
 * - `uGas` (0..1) sprinkles white gas flecks along the whole stream; `uCav` (0..1) breaks the eye
 *   section into vapour as NPSH runs out.
 */
export function createWaterFlowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#2f8fd8') },
      uPhase: { value: 0 },
      uSpacing: { value: 0.16 },
      uOpacity: { value: 0.78 },
      uGas: { value: 0 },
      uCav: { value: 0 },
      uIdle: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float aEye;
      varying vec2 vUv;
      varying float vRim;
      varying float vEye;
      void main() {
        vUv = uv;
        vEye = aEye;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vRim = 1.0 - abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uPhase;
      uniform float uSpacing;
      uniform float uOpacity;
      uniform float uGas;
      uniform float uCav;
      uniform float uIdle;
      varying vec2 vUv;
      varying float vRim;
      varying float vEye;

      float hash(float n) { return fract(sin(n * 91.345) * 47453.21); }

      void main() {
        // Six lanes around the pipe, each with its own offset, so the streaks never line up.
        float lane = floor(vUv.y * 6.0);
        float s = (vUv.x - uPhase) / uSpacing + hash(lane) * 3.7;
        float f = fract(s);
        float streak = smoothstep(0.0, 0.18, f) * (1.0 - smoothstep(0.18, 0.62, f));
        float laneEdge = abs(fract(vUv.y * 6.0) - 0.5) * 2.0;
        // A line whose pump is off stays full, but its water is dark and nothing in it moves.
        streak *= (1.0 - laneEdge * laneEdge) * (1.0 - uIdle);

        vec3 col = uColor * (0.72 + 0.55 * streak) * (1.0 - 0.72 * uIdle) + vec3(0.18 - 0.1 * uIdle) * vRim;
        float a = uOpacity * (0.55 + 0.3 * streak + 0.25 * vRim) * (1.0 - 0.45 * uIdle);

        // Gas anywhere, vapour only at the eye: white flecks riding the stream.
        float bubbles = max(uGas, uCav * vEye);
        if (bubbles > 0.001) {
          float cell = floor(s * 2.0) + lane * 17.0;
          float fleck = step(1.0 - bubbles * 0.75, hash(cell));
          float dotShape = 1.0 - smoothstep(0.15, 0.35, abs(fract(s * 2.0) - 0.5));
          float b = fleck * dotShape;
          col = mix(col, vec3(0.97), b);
          a = max(a, b * 0.95);
        }

        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
