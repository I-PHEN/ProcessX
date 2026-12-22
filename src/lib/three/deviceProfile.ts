'use client';

import { useSyncExternalStore } from 'react';

export interface DeviceGraphicsProfile {
  isMobile: boolean;
  isConstrained: boolean;
  isLowEndMobile: boolean;
}

const SSR_PROFILE: DeviceGraphicsProfile = {
  isMobile: false,
  isConstrained: false,
  isLowEndMobile: false,
};

let cachedProfile: DeviceGraphicsProfile = SSR_PROFILE;

function computeProfile(): DeviceGraphicsProfile {
  if (typeof window === 'undefined') return SSR_PROFILE;

  const narrow = window.matchMedia?.('(max-width: 767px)').matches ?? false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const isMobile = narrow || coarse;

  const nav = navigator as Navigator & { deviceMemory?: number };
  const lowMem = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4;
  const lowCores =
    typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  const isConstrained = isMobile || lowMem || lowCores;
  const isLowEndMobile = isMobile && (lowMem || lowCores);

  if (
    cachedProfile !== SSR_PROFILE &&
    cachedProfile.isMobile === isMobile &&
    cachedProfile.isConstrained === isConstrained &&
    cachedProfile.isLowEndMobile === isLowEndMobile
  ) {
    return cachedProfile;
  }

  cachedProfile = { isMobile, isConstrained, isLowEndMobile };
  return cachedProfile;
}

export function getDeviceGraphicsProfile(): DeviceGraphicsProfile {
  return computeProfile();
}

function subscribeMediaQuery(mq: MediaQueryList, onChange: () => void): () => void {
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }
  mq.addListener(onChange);
  return () => mq.removeListener(onChange);
}

function subscribeProfile(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mqWidth = window.matchMedia('(max-width: 767px)');
  const mqPointer = window.matchMedia('(pointer: coarse)');
  const handleChange = () => onStoreChange();

  const unsubWidth = subscribeMediaQuery(mqWidth, handleChange);
  const unsubPointer = subscribeMediaQuery(mqPointer, handleChange);
  return () => {
    unsubWidth();
    unsubPointer();
  };
}

export function useDeviceGraphicsProfile(): DeviceGraphicsProfile {
  return useSyncExternalStore(subscribeProfile, computeProfile, () => SSR_PROFILE);
}
