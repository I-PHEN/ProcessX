import type { CameraPreset } from '@/lib/three/types';

export const TRAY_START_Y = 1.32;
export const TRAY_TOP_Y = 4.72;

export function trayElevation(idxZeroBased: number, trayCount: number): number {
  const spacing = (TRAY_TOP_Y - TRAY_START_Y) / Math.max(1, trayCount - 1);
  return TRAY_TOP_Y - idxZeroBased * spacing;
}

export function getDistillationPresets(
  feedStage = 7,
  stages = 14,
  selectedPartId?: string | null,
): CameraPreset[] {
  const totalStages = Math.max(6, Math.min(20, Math.round(stages)));
  const trayCount = totalStages - 1;
  const nf = Math.max(2, Math.min(trayCount, Math.round(feedStage)));
  const feedY = trayElevation(nf - 1, trayCount);

  const trayMatch = /^tray_(\d{2})$/.exec(selectedPartId ?? '');
  const focusTrayIdx = trayMatch
    ? Math.max(1, Math.min(trayCount, Number.parseInt(trayMatch[1], 10)))
    : Math.max(1, Math.min(trayCount, Math.round(trayCount / 2)));
  const focusTrayY = trayElevation(focusTrayIdx - 1, trayCount);

  return [
    {
      id: 'overview',
      label: 'Overview',
      position: [1.6, 3.4, 11.4],
      target: [0.45, 3.05, 0],
      fov: 35,
    },
    {
      id: 'trays',
      label: `Tray ${focusTrayIdx}`,
      partIds: [`tray_${String(focusTrayIdx).padStart(2, '0')}`],
      position: [0.42, focusTrayY + 0.12, 2.35],
      target: [0, focusTrayY, 0.12],
      fov: 32,
    },
    {
      id: 'feed',
      label: 'Feed inlet',
      partIds: ['feed_nozzle'],
      position: [-1.6, feedY + 0.35, 4.2],
      target: [-0.7, feedY - 0.35, 0],
      fov: 36,
    },
    {
      id: 'condenser',
      label: 'Condenser',
      partIds: ['condenser'],
      position: [2.35, 4.6, 3.9],
      target: [1.5, 4.25, 0],
      fov: 34,
    },
    {
      id: 'reboiler',
      label: 'Reboiler',
      partIds: ['reboiler'],
      position: [1.62, 1.05, 2.95],
      target: [1.38, 0.72, 0],
      fov: 33,
    },
  ];
}
