'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ChevronRight, Download, MessageSquare, PlayCircle, UserRound } from 'lucide-react';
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
import { WeekSettingsPanel } from '@/components/week/WeekSettingsPanel';
import { C } from '@/lib/design/tokens';
import { currentInstallPlatform, openInstallSheet, subscribeInstall } from '@/lib/frontDoor/install';

const rowClass = 'focus-ring flex w-full items-center gap-3 rounded-2xl px-4 py-3.5 text-left text-[14.5px] font-semibold';

/** The student's corner: account, install, the intro again, and a way to tell us something. */
export function MeScreen() {
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  const platform = useSyncExternalStore(subscribeInstall, currentInstallPlatform, () => 'unsupported' as const);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <div className="min-h-dvh pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-12" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <AppHeader active="me" />
      <main className="mx-auto max-w-md px-5 pt-6 lg:grid lg:max-w-[1040px] lg:grid-cols-2 lg:items-start lg:gap-x-10 lg:px-8 lg:pt-10">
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
              {hint ? 'Your plant and progress follow you to any device.' : 'Sign up free to keep your plant and progress.'}
            </p>
          </div>
        </div>

        {ACCOUNTS_ENABLED && hint && (
          <div className="lg:order-2">
            <WeekSettingsPanel />
          </div>
        )}

        <div className="mt-6 grid gap-2 lg:order-1">
          {ACCOUNTS_ENABLED && (
            <button type="button" className={rowClass} style={{ backgroundColor: C.bgElevated }} onClick={() => openAccountPanel('header')}>
              <UserRound className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
              <span className="flex-1">{hint ? 'Account, saved plants and sign out' : 'Sign up or sign in'}</span>
              <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
            </button>
          )}
          {platform !== 'installed' && platform !== 'unsupported' && (
            <button type="button" className={rowClass} style={{ backgroundColor: C.bgElevated }} onClick={openInstallSheet}>
              <Download className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
              <span className="flex-1">Install ProcessX</span>
              <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
            </button>
          )}
          <Link href="/?intro=1" className={rowClass} style={{ backgroundColor: C.bgElevated }}>
            <PlayCircle className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
            <span className="flex-1">Watch the intro</span>
            <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
          </Link>
          <button type="button" className={rowClass} style={{ backgroundColor: C.bgElevated }} onClick={() => setFeedbackOpen(true)}>
            <MessageSquare className="h-5 w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
            <span className="flex-1">Send feedback</span>
            <ChevronRight className="h-4 w-4" style={{ color: C.textMuted }} aria-hidden="true" />
          </button>
        </div>
      </main>
      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} equipmentTag="HOME" />
      <AppTabBar active="me" />
    </div>
  );
}
