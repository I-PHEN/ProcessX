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
      label: 'Stirrer',
      partIds: ['impellers'],
      position: [1.75, 1.88, 1.85],
      target: [0, 1.56, 0],
      fov: 32,
    },
    {
      id: 'drive',
      label: 'Stirrer motor',
      partIds: ['agitator_drive', 'gearbox'],
      position: [2.0, 4.05, 2.15],
      target: [-0.08, 3.62, 0],
      fov: 32,
    },
    {
      id: 'jacket',
      label: 'Cooling jacket',
      partIds: ['cooling_jacket', 'spiral_baffle'],
      position: [3.7, 2.05, -0.95],
      target: [0.2, 1.62, 0.05],
      fov: 33,
    },
    {
      id: 'safety',
      label: 'Relief valve',
      partIds: ['psv_relief'],
      position: [1.75, 3.98, -1.75],
      target: [-0.1, 3.52, -0.2],
      fov: 33,
    },
    {
      id: 'discharge',
      label: 'Bottom valve',
      partIds: ['bottom_valve'],
      position: [1.85, 0.92, 2.05],
      target: [0.22, 0.56, 0.25],
      fov: 34,
    },
  ];
}
