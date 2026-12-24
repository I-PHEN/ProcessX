import type { CameraPreset } from '@/lib/three/types';

export function getHeatExchangerPresets(): CameraPreset[] {
  return [
    {
      id: 'overview',
      label: 'Overview',
      position: [3.55, 1.7, 3.65],
      target: [0, 0.64, 0],
      fov: 35,
    },
    {
      id: 'bundle',
      label: 'Tube bundle',
      partIds: ['bundle'],
      position: [1.18, 0.76, 1.52],
      target: [0, 0.64, 0.42],
      fov: 32,
    },
    {
      id: 'baffles',
      label: 'Baffles',
      partIds: ['baffles'],
      position: [2.3, 1.25, 1.5],
      target: [0, 0.62, 0.1],
      fov: 30,
    },
    {
      id: 'bonnet',
      label: 'Front head',
      partIds: ['bonnet'],
      position: [1.5, 1.05, 2.75],
      target: [0.02, 0.64, 1.25],
      fov: 30,
    },
    {
      id: 'nozzles',
      label: 'Hot inlet',
      partIds: ['shell_inlet'],
      position: [-1.7, 1.75, 2.35],
      target: [0, 0.88, 0.8],
      fov: 36,
    },
    {
      id: 'teardown',
      label: 'Taken apart',
      position: [3.25, 1.72, 3.05],
      target: [0, 0.74, 0.35],
      fov: 38,
    },
  ];
}
