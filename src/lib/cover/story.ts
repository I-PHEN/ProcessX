import type { CameraPreset } from '@/lib/three/types';

export type StoryStepId = 'overview' | 'r100' | 'e100' | 'v102' | 't101';

export const STORY_STEPS: StoryStepId[] = ['overview', 'r100', 'e100', 'v102', 't101'];

/**
 * Hero camera poses for the full-bleed cover stage (1 world unit = 1 m, see
 * PLANT_BAY_MODEL_ENTRY). Wide screens keep each unit between ~45% and ~90% of
 * the width so the copy on the left and the step rail on the right stay clear.
 * Fitted with a projection search, then checked by screenshot at 1440×900.
 */
export const HERO_CAMERA_PRESETS: CameraPreset[] = [
  { id: 'overview', label: 'Full Plant', position: [-14.7, 8.2, 15.5], target: [-3.7, 2.6, 0], fov: 38 },
  { id: 'r100', label: 'R-100 Reactor', position: [-9.8, 3.3, 7.4], target: [-6.6, 2.0, 0], fov: 40 },
  { id: 'e100', label: 'E-100 Cooler', position: [-4.25, 3.71, 6.66], target: [-0.4, 1.5, 0], fov: 36 },
  { id: 'v102', label: 'V-102 Flash Drum', position: [4.9, 4.4, 9.4], target: [1.7, 2.8, 2.1], fov: 40 },
  { id: 't101', label: 'T-101 Column', position: [0.4, 4.25, 10.0], target: [3.9, 2.75, 0], fov: 40 },
];

/**
 * Squarer landscape screens (iPad landscape, 4:3 and 5:4 monitors) give the copy
 * more of the width, so the units sit further right and a little smaller.
 */
export const HERO_CAMERA_PRESETS_NARROW: CameraPreset[] = [
  { id: 'overview', label: 'Full Plant', position: [-19.3, 9.5, 16.0], target: [-4.3, 3.3, 0], fov: 38 },
  { id: 'r100', label: 'R-100 Reactor', position: [-10.65, 4.03, 7.52], target: [-6.54, 2.21, 0], fov: 40 },
  { id: 'e100', label: 'E-100 Cooler', position: [-4.6, 3.9, 7.4], target: [-1.2, 1.4, 0], fov: 38 },
  { id: 'v102', label: 'V-102 Flash Drum', position: [4.4, 4.6, 10.2], target: [1.3, 2.9, 2.1], fov: 40 },
  { id: 't101', label: 'T-101 Column', position: [-1.0, 4.71, 9.25], target: [3.89, 2.87, 0], fov: 40 },
];

/**
 * Below the lg breakpoint the copy sits at the bottom of the screen, so these
 * poses put each unit in the top ~45% of a phone-shaped (390×844) frame.
 */
export const HERO_CAMERA_PRESETS_PORTRAIT: CameraPreset[] = [
  { id: 'overview', label: 'Full Plant', position: [-17.4, 9.0, 15.4], target: [2.0, -4.0, 0], fov: 66 },
  { id: 'r100', label: 'R-100 Reactor', position: [-8.5, 3.4, 13.5], target: [-5.2, -0.6, 0], fov: 50 },
  { id: 'e100', label: 'E-100 Cooler', position: [-2.6, 2.6, 9.5], target: [-0.6, -1.0, 0], fov: 50 },
  { id: 'v102', label: 'V-102 Flash Drum', position: [5.9, 4.2, 16.5], target: [2.0, 0.0, 2.1], fov: 50 },
  { id: 't101', label: 'T-101 Column', position: [4.4, 2.6, 16.5], target: [5.3, 0.0, 0], fov: 50 },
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
