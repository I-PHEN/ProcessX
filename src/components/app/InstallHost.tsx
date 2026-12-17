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
 * install right after sign-in and once more on the third signed-in visit. The Me page can open the
 * sheet any time.
 */
export function InstallHost() {
  const [open, setOpen] = useState<SheetPlatform | null>(null);

  const show = useCallback(() => {
    const platform = currentInstallPlatform();
    if (platform === 'installed' || platform === 'unsupported') return false;
    track('install_prompt_shown', { platform });
    setOpen(platform);
    return true;
  }, []);

  useEffect(() => {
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
      if (modalOpen()) {
        if (waited < 60000) later(() => maybeAsk(trigger, waited + 500), 500);
        return;
      }
      const state = readInstallAsk();
      if (!shouldOfferInstall(state, trigger, currentInstallPlatform())) return;
      if (show()) writeInstallAsk({ ...state, asks: state.asks + 1 });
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
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener(SIGNED_IN_EVENT, onSignedIn);
      offOpen();
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, [show]);

  if (!open) return null;
  return (
    <InstallSheet
      platform={open}
      onInstall={() => {
        void promptNativeInstall().then((outcome) => {
          if (outcome !== 'dismissed') setOpen(null);
        });
      }}
      onClose={() => setOpen(null)}
    />
  );
}
