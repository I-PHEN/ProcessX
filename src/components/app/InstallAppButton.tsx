'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Download, X } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { currentInstallPlatform, openInstallSheet, promptNativeInstall, subscribeInstall } from '@/lib/frontDoor/install';

type Platform = 'prompt' | 'ios' | 'mac-safari' | null;

/**
 * The install prompt is kept in one place (install.ts), shared with the install sheet, so a prompt
 * used by one is never offered again by the other. Safari on a Mac cannot be told apart there (it
 * is "unsupported"), so it is recognised here to show the Add to Dock steps.
 */
function detectPlatform(): Platform {
  const p = currentInstallPlatform();
  if (p === 'native') return 'prompt';
  if (p === 'ios') return 'ios';
  if (p !== 'unsupported') return null;
  const ua = navigator.userAgent;
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg\//.test(ua);
  return safari && ua.includes('Macintosh') && navigator.maxTouchPoints <= 1 ? 'mac-safari' : null;
}

/**
 * "Install app" in the header. Chrome, Edge and Android get the browser's own install prompt;
 * iPhone and iPad get the install sheet with the Add to Home Screen steps; Safari on a Mac gets the
 * two steps to add ProcessX to the Dock. Hidden when ProcessX is already running as an installed
 * app, and in browsers that cannot install.
 */
export function InstallAppButton() {
  const platform = useSyncExternalStore(subscribeInstall, detectPlatform, () => null);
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

  const onClick = () => {
    if (platform === 'prompt') {
      void promptNativeInstall();
      return;
    }
    if (platform === 'ios') {
      openInstallSheet();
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
        aria-expanded={platform === 'mac-safari' ? open : undefined}
        title="Install app"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && platform === 'mac-safari' && (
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
            <li>In Safari&apos;s menu bar, open File.</li>
            <li>Choose Add to Dock, then Add.</li>
          </ol>
          <p className="mt-2 text-[12.5px]" style={{ color: C.textMuted }}>
            ProcessX then opens in its own window, one click from your Dock.
          </p>
        </div>
      )}
    </div>
  );
}
