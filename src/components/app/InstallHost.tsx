'use client';

import { useCallback, useEffect, useState } from 'react';
import { InstallSheet } from '@/components/app/InstallSheet';
import { accountHint, SIGNED_IN_EVENT } from '@/lib/account/state';
import { track } from '@/lib/analytics/track';
import {
  captureInstallPrompt,
  currentInstallPlatform,
  markInstalled,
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

  const maybeAsk = useCallback(
    (trigger: InstallTrigger) => {
      const state = readInstallAsk();
      if (!shouldOfferInstall(state, trigger, currentInstallPlatform())) return;
      if (show()) writeInstallAsk({ ...state, asks: state.asks + 1 });
    },
    [show],
  );

  useEffect(() => {
    const onPrompt = (e: Event) => captureInstallPrompt(e);
    const onInstalled = () => {
      markInstalled();
      track('installed');
      setOpen(null);
    };
    // After sign-in, give the account panel a moment to close first.
    const onSignedIn = () => window.setTimeout(() => maybeAsk('signed-in'), 1200);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener(SIGNED_IN_EVENT, onSignedIn);
    const offOpen = onOpenInstallSheet(() => void show());

    // A signed-in visit (once per day): the third one gets a second offer.
    let visitTimer: number | undefined;
    if (accountHint()) {
      writeInstallAsk(recordSignedInVisit(readInstallAsk(), todayKey()));
      visitTimer = window.setTimeout(() => maybeAsk('visit'), 4000);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener(SIGNED_IN_EVENT, onSignedIn);
      offOpen();
      if (visitTimer) window.clearTimeout(visitTimer);
    };
  }, [maybeAsk, show]);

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
