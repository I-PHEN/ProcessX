import type { CameraPreset } from '@/lib/three/types';

/** Camera views for the K-101 lab. The cutaway faces +Z, the motor is on -X, the cooler on +X. */
export function getCompressorPresets(): CameraPreset[] {
  return [
    { id: 'overview', label: 'Overview', position: [-0.6, 3.55, 9.9], target: [1.12, 1.7, -0.2], fov: 42 },
    { id: 'teardown', label: 'Taken apart', position: [0.1, 2.9, 5.3], target: [1.15, 1.68, 0.1], fov: 42 },
    { id: 'wheels', label: 'Wheels', position: [-0.1, 2.15, 2.9], target: [1.0, 1.3, 0], fov: 40, partIds: ['impellers', 'diffusers'] },
    { id: 'thrust', label: 'Bearings', position: [3.3, 2.0, 2.7], target: [1.75, 1.3, 0], fov: 40, partIds: ['bearings', 'seals'] },
    { id: 'recycle', label: 'Recycle valve', position: [0.0, 3.9, 4.0], target: [1.05, 3.2, -0.6], fov: 42, partIds: ['recycle_valve'] },
    { id: 'gauge', label: 'Pressure gauge', position: [2.5, 2.75, 2.9], target: [1.55, 2.2, 0], fov: 40, partIds: ['pressure_gauge'] },
    { id: 'suction', label: 'Strainer', position: [-2.9, 3.4, 3.0], target: [-1.6, 2.65, -0.6], fov: 42, partIds: ['strainer', 'flow_meter'] },
  ];
}
