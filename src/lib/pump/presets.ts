import type { CameraPreset } from '@/lib/three/types';

/** Camera views for the P-100 skid. The skid runs along X with T-100 at the far left. */
export function getPumpPresets(): CameraPreset[] {
  return [
    {
      id: 'overview',
      label: 'Overview',
      position: [2.3, 3.3, 6.3],
      target: [-0.95, 0.95, -0.5],
      fov: 40,
    },
    {
      id: 'impeller',
      label: 'Casing & Impeller',
      position: [-1.95, 1.22, 1.8],
      target: [-0.5, 0.6, 0],
      fov: 34,
    },
    {
      id: 'suction',
      label: 'Suction & NPSH',
      position: [-0.55, 1.95, 3.15],
      target: [-1.6, 0.62, -0.3],
      fov: 40,
    },
    {
      id: 'discharge',
      label: 'Discharge & FV-100',
      position: [1.25, 2.05, 3.0],
      target: [0.2, 1.25, -0.3],
      fov: 40,
    },
    {
      id: 'drive',
      label: 'Motor & Coupling',
      position: [1.15, 1.35, 2.05],
      target: [0.05, 0.6, -0.1],
      fov: 34,
    },
  ];
}
