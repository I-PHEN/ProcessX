'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft, Fingerprint, Lock } from 'lucide-react';
import { StageLoader } from '@/components/three/StageLoader';
import {
  ACCOUNTS_ENABLED,
  accountHint,
  accountHintServer,
  openAccountPanel,
  subscribeAccountHint,
} from '@/lib/account/state';
import type { EquipmentCatalogEntry } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';

const noop = () => () => {};

/**
 * Labs marked `access: 'account'` open after a free sign-in. Visitors who are not signed in see the
 * unit's picture and one button instead of the lab; the 3D stage is not even loaded. Signing in
 * opens the lab in place. While accounts are switched off on a deployment, every lab is open.
 */
export function LabAccessGate({ lab, children }: { lab: EquipmentCatalogEntry; children: React.ReactNode }) {
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  if (!ACCOUNTS_ENABLED || lab.access === 'free' || lab.status !== 'live') return <>{children}</>;
  // The sign-in hint lives in this browser only; show the loader until it has been read.
  if (!hydrated) return <StageLoader visible label={`Loading ${lab.tag} ${lab.shortTitle}...`} />;
  if (hint) return <>{children}</>;

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden px-5 py-16" style={{ background: C.bgBase }}>
      <span className={`px-card-art px-lab-art px-lab-art-${lab.slug} absolute inset-0 scale-105 opacity-60 blur-[2px]`} aria-hidden="true" />
      <span className="px-card-shade absolute inset-0" aria-hidden="true" />
      <div className="glass-strong relative w-full max-w-[440px] rounded-3xl p-6 text-center" style={{ color: C.textPrimary }}>
        <span
          className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full border"
          style={{ borderColor: C.glassBorder, color: C.accentPrimary }}
        >
          <Lock className="h-5 w-5" aria-hidden="true" />
        </span>
        <p className="mt-3 font-mono text-[12px] font-semibold tracking-[0.14em]" style={{ color: C.accentPrimary }}>
          {lab.tag}
        </p>
        <h1 className="font-display mt-1 text-[1.9rem] font-medium leading-tight">{lab.shortTitle}</h1>
        <p className="mt-2 text-[14px] leading-relaxed" style={{ color: C.textSecondary }}>
          {lab.physicsSummary}. Sign in free to open this lab: one tap with a passkey or Google, no password.
        </p>
        <button
          type="button"
          onClick={() => openAccountPanel('lab')}
          className="px-btn-primary focus-ring mt-5 h-11 w-full px-4 text-[14px]"
        >
          <Fingerprint className="h-4 w-4" aria-hidden="true" />
          Sign in to open the lab
        </button>
        <Link
          href="/labs"
          className="focus-ring mt-3 inline-flex items-center gap-1.5 rounded-md text-[13px]"
          style={{ color: C.textSecondary }}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          See the labs that are open to everyone
        </Link>
      </div>
    </main>
  );
}
