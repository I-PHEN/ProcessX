import type { CameraPreset } from '@/lib/three/types';

export function getPlantPresets(): CameraPreset[] {
  return [
    {
      id: 'overview',
      label: 'Full Plant',
      position: [-1.3, 6.3, 18.6],
      target: [-1.3, 2.0, 0.6],
      fov: 41,
    },
    {
      id: 'r100',
      label: 'R-100 Reactor',
      position: [-2.15, 2.75, 4.65],
      target: [-5.35, 2.15, 0],
      fov: 42,
    },
    {
      id: 'e100',
      label: 'E-100 Cooler',
      position: [-0.45, 1.38, 3.35],
      target: [-0.5, 0.64, 0],
      fov: 36,
    },
    {
      id: 't101',
      label: 'T-101 Column',
      position: [6.05, 3.05, 8.65],
      target: [5.15, 2.78, 0],
      fov: 36,
    },
    {
      id: 'rack',
      label: 'Pipe Rack',
      position: [-1.1, 2.15, 5.9],
      target: [-0.8, 1.05, 0.2],
      fov: 38,
    },
    {
      id: 'vr_walk',
      label: 'Walk Floor',
      position: [-2.8, 1.68, 5.4],
      target: [0.5, 1.85, 0],
      fov: 50,
    },
  ];
}
