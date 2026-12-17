'use client';

import { useCallback, useEffect, useState } from 'react';
import { InstallSheet } from '@/components/app/InstallSheet';
import { accountHint, SIGNED_IN_EVENT } from '@/lib/account/state';
import { track } from '@/lib/analytics/track';
import {
  currentInstallPlatform,
  onOpenInstallSheet,
  promptNativeInstall,
} from '@/lib/frontDoor/install';
import { readInstallAsk, todayKey, writeInstallAsk } from '@/lib/frontDoor/memory';
import { recordSignedInVisit, shouldOfferInstall, type InstallPlatform, type InstallTrigger } from '@/lib/frontDoor/rules';

type SheetPlatform = Exclude<InstallPlatform, 'installed' | 'unsupported'>;

/**
 * One per page, in the providers. Keeps the browser's install prompt for later, and offers to
 * install right after sign-in and once more on the third signed-in visit (never twice in one day).
 * The Me page and the header's install button can open the sheet any time.
 */
export function InstallHost() {
  const [open, setOpen] = useState<SheetPlatform | null>(null);

  const show = useCallback((platform: InstallPlatform = currentInstallPlatform()) => {
    if (platform === 'installed' || platform === 'unsupported') return false;
    track('install_prompt_shown', { platform });
    setOpen(platform);
    return true;
  }, []);

  // Stable, so the sheet's focus effect runs once per opening, not on every render.
  const close = useCallback(() => setOpen(null), []);
  const install = useCallback(() => {
    // Whatever the browser's prompt ends in (installed, dismissed, or it failed), the sheet is done.
    void promptNativeInstall().finally(() => setOpen(null));
  }, []);

  useEffect(() => {
    let disposed = false;
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };
    const modalOpen = () => document.querySelector('[role="dialog"][data-state="open"]') !== null;

    // Wait (up to ~60 s) for any open modal dialog, such as the account panel, to close first.
    const maybeAsk = (trigger: InstallTrigger, waited = 0) => {
      const wait = () => {
        if (waited < 60000) later(() => maybeAsk(trigger, waited + 500), 500);
      };
      if (modalOpen()) return wait();
      const today = todayKey();
      if (!shouldOfferInstall(readInstallAsk(), trigger, currentInstallPlatform(), today)) return;
      // One frame later, check again right before opening: a dialog that was about to mount (the
      // account panel after a sign-in) would otherwise open on top of the sheet and cover it.
      window.requestAnimationFrame(() => {
        if (disposed) return;
        if (modalOpen()) return wait();
        const state = readInstallAsk();
        const platform = currentInstallPlatform();
        if (!shouldOfferInstall(state, trigger, platform, today)) return;
        if (show(platform)) writeInstallAsk({ ...state, asks: state.asks + 1, lastAskDay: today });
      });
    };

    // The prompt itself is captured at module scope (install.ts); here we only react to installs.
    const onInstalled = () => {
      track('installed');
      setOpen(null);
    };
    // After sign-in, give the account panel a moment to close first.
    const onSignedIn = () => later(() => maybeAsk('signed-in'), 1200);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener(SIGNED_IN_EVENT, onSignedIn);
    const offOpen = onOpenInstallSheet(() => void show());

    // A signed-in visit (once per day): the third one gets a second offer.
    if (accountHint()) {
      writeInstallAsk(recordSignedInVisit(readInstallAsk(), todayKey()));
      later(() => maybeAsk('visit'), 4000);
    }

    return () => {
      disposed = true;
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener(SIGNED_IN_EVENT, onSignedIn);
      offOpen();
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, [show]);

  if (!open) return null;
  return <InstallSheet platform={open} onInstall={install} onClose={close} />;
}
