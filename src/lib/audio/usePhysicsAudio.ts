'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { physicsAudio } from './physicsAudio';
import type { PhysicsAudioAlertLevel, PhysicsSoundParams } from './physicsAudioParams';

export interface PhysicsAudioControl {
  enabled: boolean;
  onToggle: () => void;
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
      unmount();
    };
  }, []);

  useEffect(() => {
    physicsAudio.updateParams(params);
  }, [params, enabled]);

  const onToggle = useCallback(() => {
    physicsAudio.toggle();
  }, []);

  return {
    enabled,
    onToggle,
    activeSignature: params.activeSignature,
    alertLevel: params.alertLevel,
  };
}
