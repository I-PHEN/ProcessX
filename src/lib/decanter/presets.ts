import type { CameraPreset } from '@/lib/three/types';

/** Camera views for D-101. The vessel lies along X with its cutaway facing +Z. */
export function getDecanterPresets(): CameraPreset[] {
  return [
    { id: 'overview', label: 'Overview', position: [2.0, 3.1, 6.6], target: [0.05, 1.45, 0], fov: 40 },
    { id: 'teardown', label: 'Taken apart', position: [1.5, 3.6, 6.3], target: [-0.05, 2.1, 0], fov: 40 },
    { id: 'inlet', label: 'Feed & Diverter', position: [-2.7, 2.7, 2.9], target: [-1.4, 1.85, 0], fov: 38 },
    { id: 'plates', label: 'Plate Pack', position: [0.75, 2.35, 3.0], target: [0.05, 1.72, 0], fov: 36 },
    { id: 'interface', label: 'The Two Layers', position: [0.35, 1.95, 3.9], target: [-0.05, 1.62, 0], fov: 38 },
    { id: 'weir', label: 'Weir & Biodiesel Box', position: [2.15, 2.75, 2.7], target: [1.2, 1.8, 0], fov: 38 },
    { id: 'outlets', label: 'Outlets & LV-101', position: [3.0, 1.75, 3.9], target: [1.65, 0.95, 0.35], fov: 38 },
    { id: 'level', label: 'Interface Gauge', position: [-3.3, 2.05, 2.6], target: [-2.15, 1.62, 0.2], fov: 36 },
  ];
}
