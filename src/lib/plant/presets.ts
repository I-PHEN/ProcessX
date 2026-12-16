import type { CameraPreset } from '@/lib/three/types';

/**
 * Unit views are aimed through the gaps between neighbouring units, so on phones they keep their own
 * angle (`portraitSwing: false`) instead of swinging toward the plant's long axis into a neighbour.
 */
export function getPlantPresets(): CameraPreset[] {
  return [
    {
      id: 'overview',
      label: 'Full Plant',
      position: [1.2, 7.4, 21.4],
      target: [1.2, 1.9, 0.8],
      fov: 41,
    },
    {
      id: 'r100',
      label: 'R-100 Reactor',
      // From the front and above, past T-100's shoulder: the open wedge faces the camera.
      position: [-4.59, 5.78, 7.72],
      target: [-5.4, 2.29, 0.02],
      fov: 42,
      portraitSwing: false,
    },
    {
      id: 'e100',
      label: 'E-100 Cooler',
      position: [-0.45, 1.8, 4.9],
      target: [-0.52, 0.8, 0],
      fov: 36,
      portraitSwing: false,
    },
    {
      id: 't101',
      label: 'T-101 Column',
      // Far enough back that the whole column, from reboiler to condenser, is in frame.
      position: [5.4, 5.2, 11.6],
      target: [4.85, 3.0, 0],
      fov: 36,
      portraitSwing: false,
    },
    {
      id: 'v102',
      label: 'V-102 Flash Drum',
      position: [1.9, 5.2, 10.6],
      target: [1.7, 2.65, 2.1],
      fov: 40,
      portraitSwing: false,
    },
    {
      id: 't100',
      label: 'T-100 Feed Tank',
      position: [0.7, 3.3, 8.9],
      target: [-3.2, 1.5, 2.5],
      fov: 40,
      portraitSwing: false,
    },
    {
      id: 't102',
      label: 'T-102 Product Tank',
      position: [9.4, 3.9, 8.9],
      target: [8.7, 1.25, 1.3],
      fov: 40,
      portraitSwing: false,
    },
    {
      id: 'rack',
      label: 'Pipe Rack',
      // Over E-100 and along the inter-unit rack behind it.
      position: [-0.9, 3.9, 4.4],
      target: [0.3, 1.0, -0.8],
      fov: 44,
      portraitSwing: false,
    },
    {
      id: 'vr_walk',
      label: 'Walk Floor',
      // Eye height at the west end of the walkway, looking down the line of units.
      position: [-11, 1.68, 5.0],
      target: [0, 1.9, 0.8],
      fov: 55,
    },
  ];
}
