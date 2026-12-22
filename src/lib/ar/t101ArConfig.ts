/**
 * Pure TypeScript configuration & geometry helpers for T-101 Tabletop WebXR AR.
 * Strictly free of DOM / React / R3F imports so Bun CLI validators run cleanly.
 */

import { BASELINE_INPUT, type DistillationInput } from '@/lib/distillation/schema';

/** Native full-scale T-101 pilot skid dimensions in metres [width, height, depth]. */
export const T101_FULL_DIMS_M: readonly [number, number, number] = [5.1, 5.85, 2.1];

/** Base tabletop scale: 1:10.5 engineering model (~56 cm tall on a desk). */
export const T101_AR_BASE_SCALE = 0.095;

/** Shifts T-101 horizontally so the full skid balances cleanly over the placement reticle. */
export const T101_AR_CENTER_OFFSET_X = -0.38;

export const T101_AR_SCALE_PRESETS = [
  { id: 'compact', label: '0.6×', multiplier: 0.6 },
  { id: 'desk', label: '1×', multiplier: 1.0 },
  { id: 'large', label: '1.5×', multiplier: 1.5 },
] as const;

export type T101ArScaleMultiplier = (typeof T101_AR_SCALE_PRESETS)[number]['multiplier'];

export function clampArScaleMultiplier(v: number): number {
  if (!Number.isFinite(v)) return 1.0;
  return Math.max(0.4, Math.min(2.0, v));
}

export function t101TabletopScale(multiplier = 1.0): number {
  return T101_AR_BASE_SCALE * clampArScaleMultiplier(multiplier);
}

export function t101TabletopDimensionsM(multiplier = 1.0): {
  widthM: number;
  heightM: number;
  depthM: number;
} {
  const s = t101TabletopScale(multiplier);
  return {
    widthM: Number((T101_FULL_DIMS_M[0] * s).toFixed(3)),
    heightM: Number((T101_FULL_DIMS_M[1] * s).toFixed(3)),
    depthM: Number((T101_FULL_DIMS_M[2] * s).toFixed(3)),
  };
}

/**
 * Computes the Y-axis rotation (radians) so T-101's front cutaway (+Z face)
 * points directly toward the user's phone camera when placed on a desk.
 */
export function computeFacingYaw(
  cameraPos: readonly [number, number, number],
  targetPos: readonly [number, number, number],
): number {
  const dx = cameraPos[0] - targetPos[0];
  const dz = cameraPos[2] - targetPos[2];
  if (Math.hypot(dx, dz) < 1e-4) return 0;
  return Math.atan2(dx, dz);
}

/** 1-tap AR scenarios so anyone inspecting T-101 on a desk can test real hydraulic boundaries. */
export const T101_AR_SCENARIOS: Readonly<{
  design: DistillationInput;
  flood: DistillationInput;
  weep: DistillationInput;
}> = {
  design: BASELINE_INPUT,
  flood: {
    ...BASELINE_INPUT,
    feedFlow: 820,
    refluxRatio: 3.2,
  },
  weep: {
    ...BASELINE_INPUT,
    feedFlow: 210,
    feedTempC: 103,
    feedPressureBar: 1.3,
    refluxRatio: 1.6,
    stages: 14,
    feedStage: 7,
  },
};

export type WebXrArStatus = 'checking' | 'supported' | 'ios' | 'desktop' | 'unsupported';
export type T101ArSessionMode = 'webxr' | 'camera-passthrough';

export interface DeviceSignals {
  userAgent: string;
  maxTouchPoints: number;
  xrImmersiveArSupported: boolean;
  cameraPassthroughAvailable?: boolean;
}

/** Pure helper: decides if a mobile phone without ARCore can use live rear-camera passthrough AR. */
export function canUseCameraPassthrough(opts: {
  isMobileDevice: boolean;
  hasGetUserMedia: boolean;
}): boolean {
  return Boolean(opts.isMobileDevice && opts.hasGetUserMedia);
}

/** Translates low-level WebXR / camera DOMExceptions into clear, human guidance. */
export function friendlyArErrorMessage(rawError: string): string {
  const msg = (rawError || '').trim();
  if (/session configuration is not supported|NotSupportedError|ARCore/i.test(msg)) {
    return 'This phone does not support ARCore surface tracking (WebXR hit-test), so we switched to live camera passthrough AR — pinch and drag to place T-101 on your desk.';
  }
  if (/NotAllowedError|Permission denied|permission/i.test(msg)) {
    return 'Camera access was blocked. Allow camera permission for this site in your browser settings and tap Place in AR again.';
  }
  if (/NotFoundError|Requested device not found|no camera/i.test(msg)) {
    return 'No rear camera was detected on this device. Open the lab in full-screen interactive 3D cutaway instead.';
  }
  if (/NotReadableError|in use|TrackStartError/i.test(msg)) {
    return 'Your camera is currently busy in another app. Close it and tap Place in AR again.';
  }
  return msg || 'Could not start AR camera session. Check camera permissions in your browser.';
}

/** Pure, deterministic environment classifier for honest cross-device AR UX. */
export function classifyArEnvironment(signals: DeviceSignals): Exclude<WebXrArStatus, 'checking'> {
  if (signals.xrImmersiveArSupported) return 'supported';
  const ua = signals.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && signals.maxTouchPoints > 1);
  if (isIos) return 'ios';
  const isMobile = /Android|Mobile|Silk|Kindle|Opera Mini|IEMobile/i.test(ua);
  if (!isMobile) return 'desktop';
  return 'unsupported';
}

export function arFallbackCopy(status: Exclude<WebXrArStatus, 'checking'>): {
  badge: string;
  headline: string;
  body: string;
} {
  if (status === 'supported') {
    return {
      badge: 'Live AR on Android Chrome',
      headline: 'Place T-101 on your desk',
      body: 'Scan a flat surface, tap to anchor the live cutaway column, drag reflux and feed sliders, and hear real tray flooding in WebXR.',
    };
  }
  if (status === 'ios') {
    return {
      badge: 'Live AR on Android Chrome',
      headline: 'WebXR tabletop AR runs on Android Chrome today',
      body: 'Safari on iPhone does not support live WebXR camera hit-testing yet (native iPhone AR is next on our roadmap). Right now you can explore the exact same live T-101 cutaway in full-screen interactive 3D.',
    };
  }
  if (status === 'desktop') {
    return {
      badge: 'Live AR on Android Chrome',
      headline: 'Open this lab on an Android phone for tabletop AR',
      body: 'Copy this link and open it in Chrome on Android to place a live 56 cm T-101 cutaway on your desk with live sliders and flooding audio — or launch full-screen interactive 3D cutaway here right now.',
    };
  }
  return {
    badge: 'Live AR on Android Chrome',
    headline: 'Open in Chrome on Android for tabletop AR',
    body: 'This browser does not expose WebXR ARCore hit-testing. Open this page in Google Chrome on an ARCore-capable Android phone, or explore the full interactive 3D cutaway here.',
  };
}
