import type { CameraPreset } from '@/lib/three/types';

/** Camera views for D-101. The vessel lies along X with its cutaway facing +Z. */
export function getDecanterPresets(): CameraPreset[] {
  return [
    { id: 'overview', label: 'Overview', position: [2.0, 3.1, 6.6], target: [0.05, 1.45, 0], fov: 40 },
    { id: 'teardown', label: 'Taken apart', position: [1.5, 3.6, 6.3], target: [-0.05, 2.1, 0], fov: 40 },
    { id: 'inlet', label: 'Inlet diverter', position: [-2.7, 2.7, 2.9], target: [-1.4, 1.85, 0], fov: 38, partIds: ['inlet_diverter'] },
    { id: 'plates', label: 'Plate pack', position: [0.75, 2.35, 3.0], target: [0.05, 1.72, 0], fov: 36, partIds: ['plate_pack'] },
    { id: 'interface', label: 'Cloudy band', position: [0.35, 1.95, 3.9], target: [-0.05, 1.62, 0], fov: 38, partIds: ['emulsion_band'] },
    { id: 'weir', label: 'Weir', position: [2.15, 2.75, 2.7], target: [1.2, 1.8, 0], fov: 38, partIds: ['weir'] },
    { id: 'outlets', label: 'Glycerol valve', position: [3.0, 1.75, 3.9], target: [1.65, 0.95, 0.35], fov: 38, partIds: ['lv101'] },
    { id: 'level', label: 'Level gauge', position: [-3.3, 2.05, 2.6], target: [-2.15, 1.62, 0.2], fov: 36, partIds: ['lt101'] },
  ];
}
