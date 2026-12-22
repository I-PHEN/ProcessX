'use client';

import { useEffect, useState } from 'react';
import { classifyArEnvironment, type WebXrArStatus } from './t101ArConfig';

export interface MinimalXrSystem {
  isSessionSupported: (mode: 'immersive-ar' | 'immersive-vr' | 'inline') => Promise<boolean>;
  requestSession: (
    mode: 'immersive-ar',
    init?: {
      requiredFeatures?: string[];
      optionalFeatures?: string[];
      domOverlay?: { root: HTMLElement };
    },
  ) => Promise<XRSession>;
}

export function getWebXrSystem(): MinimalXrSystem | null {
  if (typeof navigator === 'undefined') return null;
  const xr = (navigator as unknown as { xr?: MinimalXrSystem }).xr;
  if (!xr || typeof xr.isSessionSupported !== 'function' || typeof xr.requestSession !== 'function') {
    return null;
  }
  return xr;
}

/**
 * Non-blocking WebXR immersive-ar capability probe.
 * Runs asynchronously after mount so initial page paint and 3D FPS stay untouched.
 */
export function useWebXrArSupport(): WebXrArStatus {
  const [status, setStatus] = useState<WebXrArStatus>('checking');

  useEffect(() => {
    let cancelled = false;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0;
    const xr = getWebXrSystem();

    if (!xr) {
      const next = classifyArEnvironment({
        userAgent: ua,
        maxTouchPoints,
        xrImmersiveArSupported: false,
      });
      queueMicrotask(() => {
        if (!cancelled) setStatus(next);
      });
      return () => {
        cancelled = true;
      };
    }

    xr.isSessionSupported('immersive-ar')
      .then((supported) => {
        if (cancelled) return;
        setStatus(
          classifyArEnvironment({
            userAgent: ua,
            maxTouchPoints,
            xrImmersiveArSupported: Boolean(supported),
          }),
        );
      })
      .catch(() => {
        if (cancelled) return;
        setStatus(
          classifyArEnvironment({
            userAgent: ua,
            maxTouchPoints,
            xrImmersiveArSupported: false,
          }),
        );
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return status;
}

/**
 * Requests an Android Chrome WebXR `immersive-ar` session synchronously inside a user
 * click gesture so browser user-activation never expires before hit-test startup.
 */
export async function requestTabletopArSession(
  domOverlayRoot: HTMLElement | null,
): Promise<{ ok: true; session: XRSession; hasDomOverlay: boolean } | { ok: false; error: string }> {
  const xr = getWebXrSystem();
  if (!xr) {
    return { ok: false, error: 'WebXR is not available in this browser.' };
  }

  try {
    if (domOverlayRoot) {
      try {
        const session = await xr.requestSession('immersive-ar', {
          requiredFeatures: ['hit-test'],
          optionalFeatures: ['dom-overlay'],
          domOverlay: { root: domOverlayRoot },
        });
        const hasDomOverlay = Boolean((session as unknown as { domOverlayState?: unknown }).domOverlayState);
        return { ok: true, session, hasDomOverlay };
      } catch {
        // Fallback without dom-overlay if an older ARCore/Chromium build rejects it
      }
    }

    const session = await xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['local'],
    });
    return { ok: true, session, hasDomOverlay: false };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Could not start AR camera session. Check camera permissions in Chrome.';
    return { ok: false, error: msg };
  }
}
