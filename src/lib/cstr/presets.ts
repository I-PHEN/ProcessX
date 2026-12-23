import type { CameraPreset } from '@/lib/three/types';

export function getCstrPresets(): CameraPreset[] {
  return [
    {
      id: 'overview',
      label: 'Overview',
      position: [4.10, 2.72, 5.02],
      target: [0.05, 2.16, 0],
      fov: 44,
    },
    {
      // The head and motor lift well above the frame, so this view stands further back.
      id: 'teardown',
      label: 'Taken apart',
      position: [4.8, 3.3, 5.9],
      target: [0.05, 2.65, 0],
      fov: 44,
    },
    {
      id: 'internals',
      label: 'Internals',
      position: [1.75, 1.88, 1.85],
      target: [0, 1.56, 0],
      fov: 32,
    },
    {
      id: 'drive',
      label: 'Drive & Seal',
      position: [1.65, 3.85, 1.75],
      target: [0.04, 3.45, 0],
      fov: 32,
    },
    {
      id: 'jacket',
      label: 'Spiral Jacket',
      position: [2.25, 1.72, -0.55],
      target: [0.45, 1.65, 0],
      fov: 33,
    },
    {
      id: 'safety',
      label: 'PSV & Top',
      position: [1.55, 3.72, -1.55],
      target: [-0.08, 3.28, -0.08],
      fov: 33,
    },
    {
      id: 'discharge',
      label: 'Bottom & Pump',
      position: [1.85, 0.92, 2.05],
      target: [0.22, 0.56, 0.25],
      fov: 34,
    },
  ];
}
