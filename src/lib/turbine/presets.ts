import type { CameraPreset } from '@/lib/three/types';

/** Camera views for the turbine lab. The cutaway faces +Z; steam comes in on the left. */
export function getTurbinePresets(): CameraPreset[] {
  return [
    { id: 'overview', label: 'Overview', position: [-0.7, 3.8, 9.1], target: [0.05, 1.5, 0], fov: 42 },
    { id: 'teardown', label: 'Taken apart', position: [0.2, 3.9, 8.0], target: [0.0, 1.95, 0], fov: 42 },
    { id: 'blades', label: 'Moving blades', position: [-0.5, 2.75, 3.6], target: [0.15, 1.75, 0.2], fov: 40, partIds: ['moving_blades', 'still_blades'] },
    { id: 'last', label: 'Last blades', position: [2.6, 2.7, 3.2], target: [1.2, 1.75, 0.3], fov: 40, partIds: ['last_blades'] },
    { id: 'governor', label: 'Governor valve', position: [-2.1, 3.5, 3.3], target: [-1.75, 2.6, 0], fov: 42, partIds: ['governor_valve', 'stop_valve'] },
    { id: 'bearing', label: 'Bearings', position: [-3.4, 2.35, 3.3], target: [-2.45, 1.35, 0.2], fov: 42, partIds: ['bearings', 'oil_pump'] },
    { id: 'exhaust', label: 'Exhaust', position: [3.6, 2.9, 4.6], target: [1.95, 1.9, 0.1], fov: 42, partIds: ['exhaust', 'vacuum_gauge'] },
    { id: 'grid', label: 'Coupling', position: [4.1, 2.6, 3.1], target: [2.9, 1.65, 0], fov: 42, partIds: ['coupling'] },
  ];
}
