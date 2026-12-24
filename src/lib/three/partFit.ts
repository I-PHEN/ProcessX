import * as THREE from 'three';

/** How much of the screen's width a part may take. */
const FILL = 0.92;
const MAX_PULL = 1.9;

/**
 * How many times further from its target the camera must stand for the whole part to fit the width of
 * the screen; 1 when it already does. Views are framed for a laptop, and a phone cuts off a long drum.
 */
export function wholePartPull(
  pos: THREE.Vector3,
  target: THREE.Vector3,
  fovDeg: number,
  aspect: number,
  part: { anchor: readonly [number, number, number]; boundsSize: readonly [number, number, number] },
): number {
  const back = pos.clone().sub(target);
  const dist = back.length();
  if (dist < 1e-6) return 1;
  const view = new THREE.Matrix4().lookAt(pos, target, new THREE.Vector3(0, 1, 0)).setPosition(pos).invert();
  const halfWidth = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2) * aspect * FILL;
  let pull = 1;
  const corner = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    corner
      .set(i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5)
      .multiply(new THREE.Vector3(...part.boundsSize))
      .add(new THREE.Vector3(...part.anchor))
      .applyMatrix4(view);
    pull = Math.max(pull, 1 + (Math.abs(corner.x) / halfWidth + corner.z) / dist);
  }
  return Math.min(MAX_PULL, pull);
}
