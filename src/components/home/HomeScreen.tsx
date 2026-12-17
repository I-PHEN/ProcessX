'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { AccountButton } from '@/components/account/AccountButton';
import { AppTabBar } from '@/components/app/AppTabBar';
import { ProcessXMark, ProcessXName } from '@/components/brand/ProcessXMark';
import { HomePlantCard } from '@/components/home/HomePlantCard';
import { TodayCard } from '@/components/home/TodayCard';
import {
  ACCOUNTS_ENABLED,
  accountHint,
  accountHintServer,
  setAccountHint,
  subscribeAccountHint,
  syncHomeCookie,
} from '@/lib/account/state';
import { C } from '@/lib/design/tokens';

/**
 * Home for someone signed in: today's one thing, and their plant. The cookie that brought them
 * here is only a hint, so the real session is checked once; an expired one goes back to the cover.
 */
export function HomeScreen() {
  const router = useRouter();
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);

  useEffect(() => {
    if (!ACCOUNTS_ENABLED || !accountHint()) {
      // Clear the cookie first, or the proxy would send "/" straight back here.
      syncHomeCookie(false);
      router.replace('/');
      return;
    }
    let cancelled = false;
    void fetch('/api/account', { credentials: 'same-origin' })
      .then((res) => {
        if (!cancelled && res.status === 401) setAccountHint(null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [router]);

  // Signed out (here, in the account panel, or the session check above): back to the cover.
  useEffect(() => {
    return subscribeAccountHint(() => {
      if (!accountHint()) {
        syncHomeCookie(false);
        router.replace('/');
      }
    });
  }, [router]);

  const firstName = hint?.name.split(/\s+/)[0] ?? '';

  return (
    <div className="min-h-dvh pb-24" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <header className="mx-auto flex max-w-md items-center justify-between px-5 pb-2 pt-4">
        <span className="flex items-center gap-2.5">
          <ProcessXMark size={24} />
          <span className="font-display text-lg font-medium tracking-tight">
            <ProcessXName />
          </span>
        </span>
        <AccountButton />
      </header>
      <main className="mx-auto max-w-md px-5">
        <h1 className="mb-4 mt-3 text-[24px] font-bold tracking-tight">{firstName ? `Hi ${firstName}` : 'Hi'}</h1>
        <TodayCard />
        <HomePlantCard />
      </main>
      <AppTabBar active="home" />
    </div>
  );
}
