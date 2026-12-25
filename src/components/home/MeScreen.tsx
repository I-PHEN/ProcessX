'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ChevronRight, Download, MessageSquare, UserRound } from 'lucide-react';
import { AppHeader, AppTabBar } from '@/components/app/AppTabBar';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import {
  ACCOUNTS_ENABLED,
  accountHint,
  accountHintServer,
  initials,
  openAccountPanel,
  subscribeAccountHint,
} from '@/lib/account/state';
import { LookSetting } from '@/components/home/LookSetting';
import { ProgressPanel } from '@/components/home/ProgressPanel';
import { WeekSettingsPanel } from '@/components/week/WeekSettingsPanel';
import { C } from '@/lib/design/tokens';
import type { MachineTotals } from '@/lib/home/carryOn';
import { currentInstallPlatform, openInstallSheet, subscribeInstall } from '@/lib/frontDoor/install';

const rowClass = 'focus-ring hover-band flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-[14.5px] font-semibold';

/** The student's corner: how far they have got, and every setting in one column. */
export function MeScreen({ totals }: { totals: readonly MachineTotals[] }) {
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  const platform = useSyncExternalStore(subscribeInstall, currentInstallPlatform, () => 'unsupported' as const);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <div className="min-h-dvh pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-12" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <AppHeader active="me" />
      <main className="mx-auto w-full max-w-md px-5 pt-6 lg:grid lg:max-w-[1080px] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start lg:gap-x-6 lg:px-8 lg:pt-10">
        <div className="flex items-center gap-3 lg:col-span-2">
          <span
            className="grid h-12 w-12 place-items-center rounded-full text-[15px] font-extrabold"
            style={{ backgroundColor: C.bgElevated, color: C.accentPrimary }}
            aria-hidden="true"
          >
            {hint ? initials(hint.name) : <UserRound className="h-5 w-5" />}
          </span>
          <div>
            <h1 className="text-[20px] font-bold tracking-tight">{hint ? hint.name : 'Not signed in'}</h1>
            <p className="text-[13px]" style={{ color: C.textSecondary }}>
              {hint ? 'Your plant follows you to any device. Your progress is kept on this one.' : 'Sign up free to keep your plant on any device.'}
            </p>
          </div>
        </div>

        <div className="mt-6">
          <ProgressPanel totals={totals} />
        </div>

        <div className="mt-3 grid gap-3 lg:mt-6">
          {ACCOUNTS_ENABLED && hint && <WeekSettingsPanel />}
          <LookSetting />
          <div className="grid gap-1 rounded-3xl p-2" style={{ backgroundColor: C.bgElevated }}>
          {ACCOUNTS_ENABLED && (
            <button type="button" className={rowClass} onClick={() => openAccountPanel('header')}>
              <UserRound className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
              <span className="flex-1">{hint ? 'Account, saved plants and sign out' : 'Sign up or sign in'}</span>
              <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
            </button>
          )}
          {platform !== 'installed' && platform !== 'unsupported' && (
            <button type="button" className={rowClass} onClick={openInstallSheet}>
              <Download className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
              <span className="flex-1">Install ProcessX</span>
              <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
            </button>
          )}
          <button type="button" className={rowClass} onClick={() => setFeedbackOpen(true)}>
            <MessageSquare className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
            <span className="flex-1">Send feedback</span>
            <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
          </button>
          </div>
        </div>
      </main>
      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} equipmentTag="HOME" />
      <AppTabBar active="me" />
    </div>
  );
}
