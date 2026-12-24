import type { CameraPreset } from '@/lib/three/types';

/** Camera views for the B-101 lab. The furnace faces +Z, the burner is on -X, the drums run along X. */
export function getBoilerPresets(): CameraPreset[] {
  return [
    { id: 'overview', label: 'Overview', position: [-5.6, 4.4, 9.6], target: [0.1, 2.05, 0], fov: 40 },
    { id: 'teardown', label: 'Taken apart', position: [-5.2, 4.7, 9.9], target: [-0.3, 2.25, 0.4], fov: 42 },
    { id: 'furnace', label: 'Tube wall', position: [-2.2, 2.55, 6.2], target: [0.25, 1.65, 0.1], fov: 40, partIds: ['furnace_tubes'] },
    { id: 'drum', label: 'Steam drum', position: [-1.5, 4.4, 4.4], target: [0.1, 3.0, -0.6], fov: 40, partIds: ['steam_drum', 'separators'] },
    { id: 'burner', label: 'Burner', position: [-6.4, 2.6, 4.4], target: [-2.6, 1.45, 0.4], fov: 40, partIds: ['burner'] },
    { id: 'relief', label: 'Relief valve', position: [-2.9, 4.95, 4.3], target: [0.25, 3.75, -0.7], fov: 40, partIds: ['relief_valve'] },
  ];
}
