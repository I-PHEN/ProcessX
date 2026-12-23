import type { CameraPreset } from '@/lib/three/types';

/** Camera views for the P-100 skid. The skid runs along X with T-100 at the far left. */
export function getPumpPresets(): CameraPreset[] {
  return [
    {
      id: 'overview',
      label: 'Overview',
      position: [1.35, 2.05, 3.85],
      target: [-0.72, 0.86, -0.35],
      fov: 38,
    },
    {
      // The rotor and motor slide out to the right, so this view looks further that way.
      id: 'teardown',
      label: 'Taken apart',
      position: [1.1, 1.75, 3.3],
      target: [0.12, 0.62, 0],
      fov: 40,
    },
    {
      id: 'impeller',
      label: 'Casing & Impeller',
      position: [-1.45, 1.02, 1.25],
      target: [-0.52, 0.58, 0],
      fov: 34,
    },
    {
      id: 'suction',
      label: 'Suction & NPSH',
      position: [-0.65, 1.55, 2.45],
      target: [-1.5, 0.6, -0.25],
      fov: 38,
    },
    {
      id: 'discharge',
      label: 'Discharge & FV-100',
      position: [0.95, 1.75, 2.35],
      target: [0.2, 1.22, -0.25],
      fov: 38,
    },
    {
      id: 'drive',
      label: 'Motor & Coupling',
      position: [0.85, 1.15, 1.65],
      target: [0.02, 0.58, -0.08],
      fov: 34,
    },
  ];
}
