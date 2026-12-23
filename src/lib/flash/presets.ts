import type { CameraPreset } from '@/lib/three/types';

/**
 * Camera views for the V-102 lab. The drum stands at the origin with its cutaway facing +Z;
 * S-3 comes in from -X, the vacuum package sits on +X and P-101 in front of it.
 */
export function getFlashPresets(): CameraPreset[] {
  return [
    { id: 'overview', label: 'Overview', position: [5.4, 5.0, 11.4], target: [0.35, 2.85, 0.2], fov: 40 },
    { id: 'teardown', label: 'Taken apart', position: [3.6, 4.6, 7.2], target: [0, 3.75, 0], fov: 40 },
    { id: 'inlet', label: 'Feed & Vane Inlet', position: [-2.7, 4.45, 3.6], target: [-0.6, 3.55, 0], fov: 38 },
    { id: 'mesh', label: 'Mesh Pad & Vapour', position: [1.5, 5.6, 3.3], target: [0, 4.45, 0], fov: 38 },
    { id: 'liquid', label: 'Liquid & P-101', position: [2.9, 2.5, 4.6], target: [0.75, 1.45, 0.45], fov: 40 },
    { id: 'vacuum', label: 'Vacuum & PV-105', position: [5.0, 4.6, 4.2], target: [1.5, 3.2, 0], fov: 40 },
  ];
}
