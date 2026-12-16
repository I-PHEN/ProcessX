import type { CameraPreset } from '@/lib/three/types';

export type StoryStepId = 'overview' | 'r100' | 'e100' | 'v102' | 't101';

export const STORY_STEPS: StoryStepId[] = ['overview', 'r100', 'e100', 'v102', 't101'];

/**
 * Hero camera poses for the full-bleed cover stage (1 world unit = 1 m, see
 * PLANT_BAY_MODEL_ENTRY). Wide screens keep each unit between ~45% and ~90% of
 * the width so the copy on the left and the step rail on the right stay clear.
 * The overview looks in from the front right, so the long two-row site runs away
 * from the camera with the tank farm smallest, next to the copy.
 * Fitted with a projection search, then checked by screenshot at 1440×900.
 */
export const HERO_CAMERA_PRESETS: CameraPreset[] = [
  { id: 'overview', label: 'Full Plant', position: [22.0, 9.0, 18.3], target: [-1.25, 0.5, 0], fov: 38 },
  { id: 'r100', label: 'R-100 Reactor', position: [-4.53, 5.84, 8.24], target: [-7.12, 2.2, 0.21], fov: 40 },
  { id: 'e100', label: 'E-100 Cooler', position: [-0.27, 3.24, 7.88], target: [-2.12, 0.68, 0.08], fov: 40 },
  { id: 'v102', label: 'V-102 Flash Drum', position: [1.52, 7.05, 11.85], target: [-0.51, 2.58, 1.47], fov: 40 },
  { id: 't101', label: 'T-101 Column', position: [4.6, 7.88, 11.5], target: [2.33, 2.96, -0.04], fov: 40 },
];

/**
 * Squarer landscape screens (iPad landscape, 4:3 and 5:4 monitors) give the copy
 * more of the width, so the units sit further right and a little smaller.
 */
export const HERO_CAMERA_PRESETS_NARROW: CameraPreset[] = [
  { id: 'overview', label: 'Full Plant', position: [26.8, 12.3, 24.0], target: [-2.15, 0.37, 1.06], fov: 38 },
  { id: 'r100', label: 'R-100 Reactor', position: [-4.58, 6.69, 7.83], target: [-6.8, 2.21, 0.19], fov: 40 },
  { id: 'e100', label: 'E-100 Cooler', position: [-0.7, 4.16, 9.16], target: [-2.11, 0.64, 0.03], fov: 40 },
  { id: 'v102', label: 'V-102 Flash Drum', position: [1.52, 7.14, 12.08], target: [-0.17, 2.55, 1.49], fov: 40 },
  { id: 't101', label: 'T-101 Column', position: [4.6, 7.98, 11.73], target: [2.7, 2.92, -0.02], fov: 40 },
];

/**
 * Below the lg breakpoint the copy sits at the bottom of the screen, so these
 * poses put each unit in the top ~45% of a phone-shaped (390×844) frame.
 */
export const HERO_CAMERA_PRESETS_PORTRAIT: CameraPreset[] = [
  { id: 'overview', label: 'Full Plant', position: [22.8, 18.0, 19.0], target: [4.2, -7.9, 0.66], fov: 60 },
  { id: 'r100', label: 'R-100 Reactor', position: [-4.03, 9.6, 13.05], target: [-5.24, -0.41, 1.49], fov: 50 },
  { id: 'e100', label: 'E-100 Cooler', position: [-0.73, 4.76, 10.8], target: [-0.56, -1.49, 0.84], fov: 50 },
  { id: 'v102', label: 'V-102 Flash Drum', position: [1.38, 9.23, 19.59], target: [1.68, -1.12, 2.85], fov: 50 },
  { id: 't101', label: 'T-101 Column', position: [4.45, 10.35, 20.2], target: [4.77, -1.19, 1.5], fov: 50 },
];

/** Which framing the cover uses; mirrors the poster media queries in globals.css. */
export type HeroFrame = 'wide' | 'narrow' | 'portrait';

export const HERO_FRAME_QUERIES = {
  portrait: '(max-width: 1023px)',
  narrow: '(min-width: 1024px) and (max-aspect-ratio: 3/2)',
} as const;

export const HERO_PRESETS_BY_FRAME: Record<HeroFrame, CameraPreset[]> = {
  wide: HERO_CAMERA_PRESETS,
  narrow: HERO_CAMERA_PRESETS_NARROW,
  portrait: HERO_CAMERA_PRESETS_PORTRAIT,
};

export interface CoverStats {
  conversionPct: number;
  reactorTempC: number;
  dutyKW: number;
  coolerOutC: number;
  /** V-102 drum pressure (bar abs) and the PO it sends on to T-101 (kg/h). */
  flashBar: number;
  poToColumnKgH: number;
  poFlashedPct: number;
  pgKgH: number;
  floodPct: number;
}

export interface CoverCase {
  id: string;
  caseNumber: string;
  severity: 'critical' | 'high' | 'moderate';
  title: string;
  symptom: string;
}
