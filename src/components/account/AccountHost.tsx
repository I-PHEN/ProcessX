'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  ACCOUNTS_ENABLED,
  accountHint,
  AUTH_RETURN_PARAM,
  onOpenAccountPanel,
  type PanelReason,
  setAccountHint,
} from '@/lib/account/state';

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

  useEffect(() => {
    if (!ACCOUNTS_ENABLED) return;
    const off = onOpenAccountPanel((r) => setReason(r));

    const url = new URL(window.location.href);
    const returning = url.searchParams.get(AUTH_RETURN_PARAM);
    if (returning) {
      url.searchParams.delete(AUTH_RETURN_PARAM);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      void (async () => {
        const res = await fetch('/api/account', { credentials: 'same-origin' }).catch(() => null);
        if (!res?.ok) return;
        const me = (await res.json()) as { user: { name: string } };
        setAccountHint({ name: me.user.name });
        const sync = await import('@/lib/account/sync');
        await sync.startCloudSync();
        setReason('header');
      })();
      return off;
    }

    const cancel = accountHint()
      ? whenIdle(() => void import('@/lib/account/sync').then((m) => m.startCloudSync()))
      : () => undefined;
    return () => {
      off();
      cancel();
    };
  }, []);

  if (!ACCOUNTS_ENABLED || !reason) return null;
  return <AccountPanel reason={reason} onClose={() => setReason(null)} />;
}
