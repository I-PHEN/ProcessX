'use client';

import { useSyncExternalStore } from 'react';
import { UserRound } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import {
  ACCOUNTS_ENABLED,
  accountHint,
  accountHintServer,
  initials,
  openAccountPanel,
  subscribeAccountHint,
} from '@/lib/account/state';

const prefetchPanel = () => void import('./AccountPanel');

/**
 * The account entry in a header: "Sign in" for visitors, the person's initials once signed in.
 * Costs nothing on first paint: no request, no auth code. The panel loads when it is wanted.
 */
export function AccountButton({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  if (!ACCOUNTS_ENABLED) return null;
  const dim = size === 'md' ? 'h-[40px] min-w-[40px]' : 'h-8 min-w-8';

  if (hint) {
    return (
      <button
        type="button"
        onClick={() => openAccountPanel('header')}
        onPointerEnter={prefetchPanel}
        onFocus={prefetchPanel}
        aria-label={`Your account, ${hint.name}`}
        title="Your account"
        className={`focus-ring inline-flex ${dim} shrink-0 items-center justify-center rounded-full text-[12px] font-semibold`}
        style={{ background: C.accentPrimary, color: C.onAccentPrimary }}
      >
        {initials(hint.name)}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => openAccountPanel('header')}
      onPointerEnter={prefetchPanel}
      onFocus={prefetchPanel}
      title="Sign in to keep your progress on every device"
      className={`focus-ring hover-band inline-flex ${dim} shrink-0 items-center justify-center gap-1.5 rounded-full border px-2.5 text-[12.5px] font-medium sm:px-3`}
      style={{ borderColor: C.glassBorder, background: C.bgElevated, color: C.textPrimary }}
    >
      <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="hidden sm:inline">Sign in</span>
      <span className="sr-only sm:hidden">Sign in</span>
    </button>
  );
}
