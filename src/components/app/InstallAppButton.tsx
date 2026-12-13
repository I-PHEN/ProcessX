'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Download, X } from 'lucide-react';
import { C } from '@/lib/design/tokens';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type Platform = 'prompt' | 'ios' | 'mac-safari' | null;

// Chrome and Edge fire beforeinstallprompt once, often before React mounts, so it is caught here.
let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((fn) => fn());
  });
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function detectPlatform(): Platform {
  if (isStandalone()) return null;
  if (deferred) return 'prompt';
  const ua = navigator.userAgent;
  const iOS = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg\//.test(ua);
  if (iOS && safari) return 'ios';
  if (!iOS && safari && ua.includes('Macintosh')) return 'mac-safari';
  return null;
}

/**
 * "Install app" in the header. Chrome, Edge and Android get the browser's own install prompt;
 * Safari, which has no prompt, gets the two steps to add ProcessX to the Home Screen or the Dock.
 * Hidden when ProcessX is already running as an installed app, and in browsers that cannot install.
 */
export function InstallAppButton() {
  const platform = useSyncExternalStore(subscribe, detectPlatform, () => null);
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  if (!platform) return null;

  const onClick = async () => {
    if (platform === 'prompt' && deferred) {
      const ev = deferred;
      await ev.prompt();
      await ev.userChoice.catch(() => undefined);
      deferred = null;
      listeners.forEach((fn) => fn());
      return;
    }
    setOpen((v) => !v);
  };

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={onClick}
        className="px-icon-btn focus-ring"
        aria-label="Install ProcessX as an app"
        aria-expanded={platform === 'prompt' ? undefined : open}
        title="Install app"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && platform !== 'prompt' && (
        <div
          role="dialog"
          aria-label="Install ProcessX"
          className="glass-strong absolute right-0 top-[calc(100%+8px)] z-50 w-[272px] rounded-2xl p-4 text-[13.5px] leading-relaxed"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold" style={{ color: C.textPrimary }}>
              Install ProcessX
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="focus-ring rounded-full p-1"
              aria-label="Close"
              style={{ color: C.textMuted }}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <ol className="list-decimal space-y-1 pl-4" style={{ color: C.textSecondary }}>
            {platform === 'ios' ? (
              <>
                <li>Tap the Share button in Safari.</li>
                <li>Choose Add to Home Screen, then Add.</li>
              </>
            ) : (
              <>
                <li>In Safari&apos;s menu bar, open File.</li>
                <li>Choose Add to Dock, then Add.</li>
              </>
            )}
          </ol>
          <p className="mt-2 text-[12.5px]" style={{ color: C.textMuted }}>
            ProcessX then opens in its own window, one tap from your {platform === 'ios' ? 'home screen' : 'Dock'}.
          </p>
        </div>
      )}
    </div>
  );
}
