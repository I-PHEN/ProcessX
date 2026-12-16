'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

/** Sky colours: the horizon matches the scene fog, so the ground fades straight into it. */
export interface SkyColors {
  zenith: string;
  horizon: string;
  /** Low glow just above the horizon (the rest of the site's lights in the haze). */
  glow: string;
}

export const NIGHT_SKY: SkyColors = { zenith: '#03050A', horizon: '#18233A', glow: '#3A3348' };
export const DAY_SKY: SkyColors = { zenith: '#7E97B5', horizon: '#C3CFDC', glow: '#D6D9DD' };

const NO_RAYCAST = () => null;

/**
 * A gradient sky dome for the open-air plant: one draw call, no texture. The sphere is drawn first
 * at the far plane around the camera wherever it is, so it never clips and nothing sorts behind it.
 */
export function SiteSky({ colors }: { colors: SkyColors }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uZenith: { value: new THREE.Color() },
          uHorizon: { value: new THREE.Color() },
          uGlow: { value: new THREE.Color() },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = position;
            // Rotation only: the dome travels with the camera.
            vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
            gl_Position = vec4(p.xy, 0.0, p.w);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uZenith;
          uniform vec3 uHorizon;
          uniform vec3 uGlow;
          varying vec3 vDir;
          void main() {
            float h = normalize(vDir).y;
            float t = smoothstep(0.0, 0.42, h);
            vec3 col = mix(uHorizon, uZenith, pow(t, 0.6));
            col = mix(col, uGlow, exp(-max(h, 0.0) * 22.0) * 0.55 * step(0.0, h));
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
        depthTest: false,
        depthWrite: false,
        side: THREE.BackSide,
        fog: false,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => {
    material.uniforms.uZenith.value.set(colors.zenith);
    material.uniforms.uHorizon.value.set(colors.horizon);
    material.uniforms.uGlow.value.set(colors.glow);
  }, [material, colors]);

  return (
    <mesh renderOrder={-1000} frustumCulled={false} raycast={NO_RAYCAST} material={material}>
      <sphereGeometry args={[10, 24, 12]} />
    </mesh>
  );
}
