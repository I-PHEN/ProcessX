import type { CameraPreset } from '@/lib/three/types';

/** Camera views for the generator lab. The cutaway faces +Z; the turbine drives it from the left. */
export function getGeneratorPresets(): CameraPreset[] {
  return [
    { id: 'overview', label: 'Overview', position: [-0.5, 3.6, 8.4], target: [0.2, 1.65, 0], fov: 42 },
    { id: 'teardown', label: 'Taken apart', position: [0.4, 4.2, 8.6], target: [0.2, 2.0, 0], fov: 42 },
    { id: 'magnet', label: 'Magnet', position: [-1.2, 2.7, 3.7], target: [-0.05, 1.65, 0.1], fov: 40, partIds: ['magnet', 'magnet_coil'] },
    { id: 'coils', label: 'Copper coils', position: [2.4, 2.9, 3.4], target: [0.75, 1.75, 0], fov: 42, partIds: ['coils', 'iron'] },
    { id: 'cooling', label: 'Air coolers', position: [0.9, 1.7, 4.3], target: [0.25, 0.75, 0.6], fov: 42, partIds: ['air_coolers', 'fan'] },
    { id: 'field', label: 'Field supply', position: [4.6, 2.7, 2.9], target: [3.0, 1.65, 0], fov: 42, partIds: ['field_supply'] },
    { id: 'switch', label: 'Grid switch', position: [5.0, 2.9, 2.2], target: [3.3, 1.75, -1.1], fov: 44, partIds: ['grid_switch'] },
    { id: 'lean', label: 'Lean gauge', position: [-0.6, 3.6, 3.0], target: [-0.95, 3.0, 0.1], fov: 42, partIds: ['lean_gauge'] },
  ];
}
