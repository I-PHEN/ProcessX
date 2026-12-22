'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { physicsAudio } from './physicsAudio';
import type { PhysicsAudioAlertLevel, PhysicsSoundParams } from './physicsAudioParams';

export interface PhysicsAudioControl {
  enabled: boolean;
  onToggle: () => void;
  setEnabled: (next: boolean) => void;
  playImpactThud?: (intensity?: number) => void;
  activeSignature: string;
  alertLevel: PhysicsAudioAlertLevel;
}

const subscribe = (cb: () => void) => physicsAudio.subscribeEnabled(cb);
const getSnapshot = () => physicsAudio.isEnabled();
const getServerSnapshot = () => false;

/**
 * Connects a lab/plant arena's live solver sound parameters to the singleton
 * procedural Web Audio synthesizer with zero React re-renders per frame.
 */
export function usePhysicsAudio(params: PhysicsSoundParams): PhysicsAudioControl {
  const enabled = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    const unmount = physicsAudio.mountScene();
    const w = window as unknown as {
      __pxAudioMeter?: () => ReturnType<typeof physicsAudio.sampleMeter>;
    };
    w.__pxAudioMeter = () => physicsAudio.sampleMeter();
    const unlockPointer = (ev: PointerEvent) => {
      const target = ev.target instanceof Element ? ev.target : null;
      if (target?.closest('[data-physics-audio-toggle]')) return;
      physicsAudio.unlockFromGesture();
    };
    const unlockKey = () => physicsAudio.unlockFromGesture();
    window.addEventListener('pointerdown', unlockPointer, { passive: true, once: true });
    window.addEventListener('keydown', unlockKey, { passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockPointer);
      window.removeEventListener('keydown', unlockKey);
      delete w.__pxAudioMeter;
      unmount();
    };
  }, []);

  useEffect(() => {
    physicsAudio.updateParams(params);
  }, [params, enabled]);

  const onToggle = useCallback(() => {
    physicsAudio.toggle();
  }, []);

  const setEnabled = useCallback((next: boolean) => {
    physicsAudio.setEnabled(next);
  }, []);

  const playImpactThud = useCallback((intensity = 1) => {
    physicsAudio.playSkidLandingThud(intensity);
  }, []);

  return {
    enabled,
    onToggle,
    setEnabled,
    playImpactThud,
    activeSignature: params.activeSignature,
    alertLevel: params.alertLevel,
  };
}
