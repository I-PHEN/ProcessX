'use client';

import { useEffect, useState } from 'react';
import {
  canUseCameraPassthrough,
  classifyArEnvironment,
  friendlyArErrorMessage,
  type WebXrArStatus,
} from './t101ArConfig';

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

export function isMobileUserAgent(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIosDesktopUa = /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
  return /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Opera Mini|IEMobile/i.test(ua) || isIosDesktopUa;
}

export function hasRearCameraSupport(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
}

/**
 * True on mobile devices that can launch either WebXR ARCore hit-test OR
 * lightweight rear-camera passthrough AR (e.g. budget non-ARCore Android phones).
 */
export function useCanLaunchMobileAr(): boolean {
  const [canLaunch, setCanLaunch] = useState(false);

  useEffect(() => {
    const next = canUseCameraPassthrough({
      isMobileDevice: isMobileUserAgent(),
      hasGetUserMedia: hasRearCameraSupport(),
    });
    queueMicrotask(() => setCanLaunch(next));
  }, []);

  return canLaunch;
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

export type TabletopArSessionResult =
  | { ok: true; mode: 'webxr'; session: XRSession; hasDomOverlay: boolean }
  | { ok: true; mode: 'camera-passthrough'; stream: MediaStream }
  | { ok: false; error: string };

/**
 * Requests an Android Chrome WebXR `immersive-ar` session synchronously inside a user
 * click gesture. On mobile devices where ARCore hit-test isn't actually certified
 * (e.g. Samsung Galaxy A03s throwing "The specified session configuration is not supported"),
 * automatically falls back to lightweight rear-camera passthrough AR.
 */
export async function requestTabletopArSession(
  domOverlayRoot: HTMLElement | null,
): Promise<TabletopArSessionResult> {
  const xr = getWebXrSystem();
  let webXrError: string | null = null;

  if (xr) {
    try {
      if (domOverlayRoot) {
        try {
          const session = await xr.requestSession('immersive-ar', {
            requiredFeatures: ['hit-test'],
            optionalFeatures: ['dom-overlay', 'light-estimation'],
            domOverlay: { root: domOverlayRoot },
          });
          const hasDomOverlay = Boolean((session as unknown as { domOverlayState?: unknown }).domOverlayState);
          return { ok: true, mode: 'webxr', session, hasDomOverlay };
        } catch (err) {
          webXrError = err instanceof Error ? err.message : String(err);
          // Fallback without dom-overlay/light-estimation if an older ARCore/Chromium build rejects it
        }
      }

      const session = await xr.requestSession('immersive-ar', {
        requiredFeatures: ['hit-test'],
        optionalFeatures: ['local', 'light-estimation'],
      });
      return { ok: true, mode: 'webxr', session, hasDomOverlay: false };
    } catch (err) {
      webXrError = err instanceof Error ? err.message : String(err);
    }
  }

  // Automatic fallback for non-ARCore mobile phones (and browsers without WebXR hit-test)
  const canPassthrough = canUseCameraPassthrough({
    isMobileDevice: isMobileUserAgent(),
    hasGetUserMedia: hasRearCameraSupport(),
  });

  if (canPassthrough) {
    // Request iOS Safari motion permission inside user gesture without awaiting so getUserMedia keeps activation.
    if (typeof DeviceMotionEvent !== 'undefined') {
      const req = (
        DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }
      ).requestPermission;
      if (typeof req === 'function') {
        void req().catch(() => undefined);
      }
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 960 },
          height: { ideal: 540 },
        },
        audio: false,
      });
      return { ok: true, mode: 'camera-passthrough', stream };
    } catch (camErr) {
      const raw =
        camErr instanceof Error
          ? `${camErr.name}: ${camErr.message}`
          : String(camErr);
      return { ok: false, error: friendlyArErrorMessage(raw) };
    }
  }

  return {
    ok: false,
    error: friendlyArErrorMessage(webXrError ?? 'WebXR is not available in this browser.'),
  };
}
