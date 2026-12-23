import type { CameraPreset } from '@/lib/three/types';

/** Camera views for the B-101 lab. The furnace faces +Z, the burner is on -X, the drums run along X. */
export function getBoilerPresets(): CameraPreset[] {
  return [
    { id: 'overview', label: 'Overview', position: [-5.6, 4.4, 9.6], target: [0.1, 2.05, 0], fov: 40 },
    { id: 'teardown', label: 'Taken apart', position: [-6.2, 5.2, 11.4], target: [-0.3, 2.3, 0.6], fov: 42 },
    { id: 'furnace', label: 'Flame & Tube Wall', position: [-2.2, 2.4, 5.4], target: [0.1, 1.65, 0], fov: 40 },
    { id: 'drum', label: 'Steam Drum', position: [-1.5, 4.4, 4.4], target: [0.1, 3.0, -0.6], fov: 40 },
    { id: 'burner', label: 'Burner & Fan', position: [-6.4, 2.6, 4.4], target: [-2.6, 1.45, 0.4], fov: 40 },
    { id: 'relief', label: 'Relief & Steam Out', position: [2.2, 5.5, 4.6], target: [0.8, 3.95, -0.6], fov: 40 },
  ];
}
