import * as THREE from 'three';

/** Warm glow that says "this one" while everything else is ghosted. */
const GLOW = new THREE.Color('#f5a524');
const GLOW_INTENSITY = 0.42;

/**
 * Glowing copies of a model's materials, made once and kept. A copy only differs in its glow, so it
 * reuses the compiled shader: lighting a part costs no compile and no extra draw call.
 */
export class LitMaterials {
  private readonly copies = new Map<THREE.Material, THREE.Material>();

  of(material: THREE.Material): THREE.Material {
    if (!(material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshLambertMaterial)) return material;
    const known = this.copies.get(material);
    if (known) return known;
    const lit = material.clone();
    lit.emissive.copy(GLOW);
    lit.emissiveIntensity = GLOW_INTENSITY;
    this.copies.set(material, lit);
    return lit;
  }

  /** The same material set, every material glowing. */
  setOf<S extends object>(mats: S): S {
    return Object.fromEntries(
      Object.entries(mats).map(([key, m]) => [key, m instanceof THREE.Material ? this.of(m) : m]),
    ) as S;
  }

  dispose(): void {
    for (const m of this.copies.values()) m.dispose();
    this.copies.clear();
  }
}
