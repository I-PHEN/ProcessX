'use client';

import { useMemo, type RefObject } from 'react';
import { PersistentStageViewport } from '@/components/three/PersistentStageProvider';
import { HERO_PRESETS_BY_FRAME, type HeroFrame, type StoryStepId } from '@/lib/cover/story';
import { BASELINE_PLANT_INPUT } from '@/lib/plant/schema';
import { resultToPlant3dStates, solvePlant } from '@/lib/plant/solver';
import { DEFAULT_OVERLAYS_3D, PLANT_BAY_MODEL_ENTRY } from '@/lib/three/types';

// Flow chevrons on the pipes, but no tracer particles in R-100: on the tour they read as clutter.
const HERO_OVERLAYS = { ...DEFAULT_OVERLAYS_3D, flowPath: true, reactorTracers: false };

export interface HeroStageProps {
  step: StoryStepId;
  focusNonce: number;
  /** Camera framing that matches the current layout and screen shape. */
  frame: HeroFrame;
  paused: boolean;
  lowPower: boolean;
  onReady: () => void;
  /** Continuous story position (0 = overview … 4 = T-101), updated on scroll. */
  progressRef: RefObject<number | null>;
}

/**
 * Live connected-plant stage for the cover. Loaded lazily after first paint so
 * the plant solver and three.js never block the headline.
 */
export default function HeroStage({
  step,
  focusNonce,
  frame,
  paused,
  lowPower,
  onReady,
  progressRef,
}: HeroStageProps) {
  const result = useMemo(() => solvePlant(BASELINE_PLANT_INPUT), []);
  // Every unit stays cut open on the tour, so a new step only moves the camera.
  const plantState = useMemo(
    // V-102 opens only on its own chapter, so the opening view keeps the draw calls it had.
    () => ({ ...resultToPlant3dStates(result, step === 'v102' ? 'overview' : step), revealAll: true, openV102: step === 'v102' }),
    [result, step],
  );

  return (
    <PersistentStageViewport
      model={PLANT_BAY_MODEL_ENTRY}
      preview
      paused={paused}
      hideDefaultLoader
      lowPower={lowPower}
      onReady={onReady}
      shellMode="cutaway"
      colorMode="temperature"
      overlays={HERO_OVERLAYS}
      plantState={plantState}
      cameraPresets={HERO_PRESETS_BY_FRAME[frame]}
      activePresetId={step}
      focusNonce={focusNonce}
      cameraProgressRef={progressRef}
    />
  );
}
