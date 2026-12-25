'use client';

import { useEffect } from 'react';

const WARM_SESSION_KEY = 'px_offline_warmed_v2';

type ConnectionWithSaveData = { saveData?: boolean };

function shouldWarmOffline(): boolean {
  if (typeof window === 'undefined' || !navigator.onLine) return false;
  try {
    if (window.sessionStorage.getItem(WARM_SESSION_KEY) === '1') return false;
  } catch {
    return false;
  }
  const conn = (navigator as Navigator & { connection?: ConnectionWithSaveData }).connection;
  if (conn?.saveData) return false;
  return true;
}

/** Hands the worker every file this page has loaded so far. Those already kept cost nothing. */
function keepWhatIsLoaded(): void {
  const urls = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('/_next/static/'));
  if (urls.length === 0) return;
  void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: 'PX_KEEP', urls })).catch(() => undefined);
}
/** The 3D engine arrives a little after the page, on a slow line much later. */
const KEEP_AT_MS = [2_000, 8_000, 25_000];

/**
 * Registers public/sw.js in production after load, then quietly asks the active worker
 * during browser idle time to warm core lab routes + static JS/CSS chunks for Airplane Mode.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;

    let cancelled = false;
    let idleHandle: number | null = null;
    let timeoutHandle: number | null = null;
    const keepTimers = KEEP_AT_MS.map((ms) => window.setTimeout(keepWhatIsLoaded, ms));
    const onHide = () => {
      if (document.visibilityState === 'hidden') keepWhatIsLoaded();
    };
    document.addEventListener('visibilitychange', onHide);

    const scheduleWarm = () => {
      if (cancelled || !shouldWarmOffline()) return;
      const fire = () => {
        if (cancelled || !shouldWarmOffline()) return;
        void navigator.serviceWorker.ready
          .then((reg) => {
            if (cancelled || !reg.active) return;
            reg.active.postMessage({ type: 'PX_WARM_OFFLINE' });
            try {
              window.sessionStorage.setItem(WARM_SESSION_KEY, '1');
            } catch {
              // ignore restricted session storage
            }
          })
          .catch(() => undefined);
      };

      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === 'function') {
        idleHandle = win.requestIdleCallback(fire, { timeout: 3500 });
      } else {
        timeoutHandle = window.setTimeout(fire, 2500);
      }
    };

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then(() => scheduleWarm())
        .catch(() => {
          // An app that cannot install still works as a website.
        });
    };

    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });

    return () => {
      cancelled = true;
      window.removeEventListener('load', register);
      document.removeEventListener('visibilitychange', onHide);
      keepTimers.forEach((t) => window.clearTimeout(t));
      if (timeoutHandle !== null) window.clearTimeout(timeoutHandle);
      const win = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idleHandle !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleHandle);
      }
    };
  }, []);
  return null;
}
