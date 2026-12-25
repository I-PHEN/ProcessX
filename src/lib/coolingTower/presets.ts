import type { CameraPreset } from '@/lib/three/types';

/** Camera views for the cooling tower lab. The shell is opened toward +Z. */
export function getCoolingTowerPresets(): CameraPreset[] {
  return [
    { id: 'overview', label: 'Overview', position: [2.9, 4.1, 13.0], target: [0.1, 2.85, 0], fov: 42 },
    { id: 'teardown', label: 'Taken apart', position: [2.6, 4.8, 14.4], target: [0, 3.3, 0.3], fov: 42 },
    { id: 'packing', label: 'Packing', position: [1.2, 1.9, 4.7], target: [0, 1.25, 0.4], fov: 42, partIds: ['packing', 'sprays'] },
    { id: 'rim', label: 'Drop catcher', position: [0.9, 3.2, 4.6], target: [0, 1.95, 0.3], fov: 42, partIds: ['drop_catcher'] },
    { id: 'pool', label: 'Pool', position: [1.8, 2.1, 5.0], target: [0.1, 0.35, 0.9], fov: 42, partIds: ['pool', 'legs'] },
    { id: 'drain', label: 'Drain valve', position: [2.2, 1.35, 5.2], target: [1.1, 0.35, 2.6], fov: 40, partIds: ['drain_valve'] },
    { id: 'warm', label: 'Warm water gauge', position: [-3.6, 2.9, 4.6], target: [-2.55, 1.85, 1.2], fov: 40, partIds: ['warm_gauge'] },
    { id: 'air', label: 'Weather station', position: [4.9, 2.0, 3.6], target: [3.3, 1.15, 0.3], fov: 42, partIds: ['weather_station'] },
  ];
}
