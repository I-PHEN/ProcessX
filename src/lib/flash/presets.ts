import type { CameraPreset } from '@/lib/three/types';

/**
 * Camera views for the V-102 lab. The drum stands at the origin with its cutaway facing +Z;
 * S-3 comes in from -X, the vacuum package sits on +X and P-101 in front of it.
 */
export function getFlashPresets(): CameraPreset[] {
  return [
    { id: 'overview', label: 'Overview', position: [5.4, 5.0, 11.4], target: [0.35, 2.85, 0.2], fov: 40 },
    { id: 'teardown', label: 'Taken apart', position: [3.6, 4.6, 7.2], target: [0, 3.75, 0], fov: 40 },
    { id: 'inlet', label: 'Vane inlet', position: [-2.7, 4.45, 3.6], target: [-0.6, 3.55, 0], fov: 38, partIds: ['inlet_device'] },
    { id: 'mesh', label: 'Mesh pad', position: [1.5, 5.6, 3.3], target: [0, 4.45, 0], fov: 38, partIds: ['mesh_pad'] },
    { id: 'liquid', label: 'Liquid pump', position: [3.3, 1.75, 4.6], target: [1.2, 0.8, 0.6], fov: 40, partIds: ['p101'] },
    { id: 'vacuum', label: 'Vacuum valve', position: [5.0, 4.6, 4.2], target: [1.5, 3.2, 0], fov: 40, partIds: ['pv105'] },
  ];
}
