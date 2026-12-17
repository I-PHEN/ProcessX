'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  ACCOUNTS_ENABLED,
  accountHint,
  AUTH_ERROR_PARAM,
  AUTH_RETURN_PARAM,
  onOpenAccountPanel,
  type PanelReason,
  setAccountHint,
  syncHomeCookie,
} from '@/lib/account/state';
import { FIRST_WIN_EVENT } from '@/lib/capture/firstWin';
import { track } from '@/lib/analytics/track';
import { readWinAsk, writeWinAsk } from '@/lib/frontDoor/memory';
import { shouldAskSignInAfterWin } from '@/lib/frontDoor/rules';

const AccountPanel = dynamic(() => import('./AccountPanel').then((m) => m.AccountPanel), { ssr: false });

function whenIdle(fn: () => void): () => void {
  if ('requestIdleCallback' in window) {
    const id = window.requestIdleCallback(fn, { timeout: 4_000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 1_500);
  return () => clearTimeout(id);
}

/**
 * One per page, mounted in the providers. Owns the account panel and starts cloud sync for people
 * who signed in on this device before, once the page is idle. Visitors who never signed in pay
 * nothing: no request and no sync code.
 */
export function AccountHost() {
  const [reason, setReason] = useState<PanelReason | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!ACCOUNTS_ENABLED) return;
    // People who signed in before the cookie existed get it now, so their next visit skips the cover.
    syncHomeCookie(accountHint() !== null);
    const off = onOpenAccountPanel((r) => setReason(r));
    // Right after a win, while it still feels like one: offer to keep it. Three asks at most.
    const onWin = () => {
      const state = readWinAsk();
      if (!shouldAskSignInAfterWin(state, accountHint() !== null, ACCOUNTS_ENABLED)) return;
      writeWinAsk({ asks: state.asks + 1 });
      track('signin_prompt_shown', { after: 'win' });
      setReason('win');
    };
    window.addEventListener(FIRST_WIN_EVENT, onWin);

    const url = new URL(window.location.href);
    if (url.searchParams.has(AUTH_ERROR_PARAM)) {
      // An emailed link that expired or was already used: say so and offer a fresh one.
      // Better Auth adds its own error code; neither belongs in the address bar.
      for (const p of [AUTH_ERROR_PARAM, AUTH_RETURN_PARAM, 'error']) url.searchParams.delete(p);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      // Opened once the page has finished hydrating, so the dialog never races React's first render.
      const cancelNotice = whenIdle(() => {
        setNotice('That sign-in link has expired or was already used. Send yourself a new one.');
        setReason('header');
      });
      return () => {
        off();
        window.removeEventListener(FIRST_WIN_EVENT, onWin);
        cancelNotice();
      };
    }
    const returning = url.searchParams.get(AUTH_RETURN_PARAM);
    if (returning) {
      url.searchParams.delete(AUTH_RETURN_PARAM);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      // Fetch the panel's code alongside the session check, so it opens promptly after sign-in.
      void import('./AccountPanel').catch(() => undefined);
      void (async () => {
        const res = await fetch('/api/account', { credentials: 'same-origin' }).catch(() => null);
        if (!res?.ok) return;
        const me = (await res.json()) as { user: { name: string } };
        setAccountHint({ name: me.user.name });
        // Open the panel now, not after the sync: InstallHost waits for open dialogs, and a panel
        // that opened later would land on top of the install sheet.
        setReason('header');
        const sync = await import('@/lib/account/sync');
        await sync.startCloudSync();
      })();
      return () => {
        off();
        window.removeEventListener(FIRST_WIN_EVENT, onWin);
      };
    }

    const cancel = accountHint()
      ? whenIdle(() => void import('@/lib/account/sync').then((m) => m.startCloudSync()))
      : () => undefined;
    return () => {
      off();
      window.removeEventListener(FIRST_WIN_EVENT, onWin);
      cancel();
    };
  }, []);

  if (!ACCOUNTS_ENABLED || !reason) return null;
  return (
    <AccountPanel
      reason={reason}
      notice={notice}
      onClose={() => {
        setReason(null);
        setNotice(null);
      }}
    />
  );
}
