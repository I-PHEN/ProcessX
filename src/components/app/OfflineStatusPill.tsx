'use client';

import { useState, useSyncExternalStore } from 'react';
import { WifiOff, X } from 'lucide-react';

function subscribeOnline(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

function getOnlineSnapshot(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine;
}

function getServerOnlineSnapshot(): boolean {
  return true;
}

/**
 * Lightweight zero-blur indicator shown only when the browser goes offline.
 * Zero DOM/layout cost while online.
 */
export function OfflineStatusPill() {
  const online = useSyncExternalStore(subscribeOnline, getOnlineSnapshot, getServerOnlineSnapshot);
  const [dismissed, setDismissed] = useState(false);

  if (online || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-status-pill"
      className="pointer-events-auto fixed bottom-3 left-3 z-50 inline-flex max-w-[calc(100vw-24px)] items-center gap-2 rounded-full border border-amber-400/45 bg-[#121926] px-3 py-1.5 text-[11.5px] font-medium text-amber-100 shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
      <span className="truncate">Offline mode · 3D labs, solvers &amp; sound running locally</span>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss offline notice"
        className="ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-amber-200/80 hover:bg-white/10 hover:text-white"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  );
}
