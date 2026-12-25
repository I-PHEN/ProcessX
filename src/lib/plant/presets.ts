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
      // Far enough back for both storage areas at the ends of the process row. Standing a little
      // east of the target, so on phones the swing toward the long axis goes east, clear of the masts.
      position: [0.4, 12.7, 25.3],
      target: [-0.25, 2.0, -1.1],
      fov: 44,
    },
    {
      id: 'p100',
      label: 'P-100 Feed Pump',
      // From the front right, over the bund wall: both pumps, the suction header and the way out.
      position: [-8.7, 2.7, 2.6],
      target: [-10.0, 0.9, -1.9],
      fov: 40,
      portraitSwing: false,
    },
    {
      id: 'r100',
      label: 'R-100 Reactor',
      // From the front and above: the open wedge faces the camera.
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
      position: [1.9, 5.2, 10.0],
      target: [1.7, 2.65, 1.5],
      fov: 40,
      portraitSwing: false,
    },
    {
      id: 't100',
      label: 'T-100 Feed Tank',
      // From the front right of the tank farm: T-100, the P-100 pair and the LV-100 fill station.
      position: [-10.0, 3.9, 5.8],
      target: [-11.9, 1.35, -2.7],
      fov: 42,
      portraitSwing: false,
    },
    {
      id: 't102',
      label: 'T-102 Product Tank',
      // T-102 with E-104 behind on its left and P-104 sending out in front.
      position: [12.0, 4.0, 7.6],
      target: [10.7, 1.2, -0.5],
      fov: 42,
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
