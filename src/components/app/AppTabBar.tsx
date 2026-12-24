'use client';

import Link from 'next/link';
import { CircleUser, Home, LayoutGrid } from 'lucide-react';
import { AccountButton } from '@/components/account/AccountButton';
import { ProcessXMark, ProcessXName } from '@/components/brand/ProcessXMark';
import { C } from '@/lib/design/tokens';

const TABS = [
  { id: 'home', href: '/home', label: 'Home', Icon: Home },
  { id: 'plants', href: '/plants', label: 'Plants', Icon: LayoutGrid },
  { id: 'me', href: '/me', label: 'Me', Icon: CircleUser },
] as const;

export type AppTab = (typeof TABS)[number]['id'];

/** The same three places along the top, for screens wide enough that a bar at the bottom looks lost. */
export function AppHeader({ active }: { active: AppTab }) {
  return (
    <header className="sticky top-0 z-40 hidden border-b lg:block" style={{ backgroundColor: C.bgBase, borderColor: C.glassBorder }}>
      <div className="mx-auto flex h-16 max-w-[1240px] items-center gap-10 px-8">
        <Link href="/home" className="focus-ring flex items-center gap-2.5 rounded-lg" aria-label="ProcessX home">
          <ProcessXMark size={26} />
          <span className="font-display text-[1.4rem] font-medium leading-none tracking-tight">
            <ProcessXName />
          </span>
        </Link>
        <nav aria-label="ProcessX sections" className="flex items-center gap-1">
          {TABS.map(({ id, href, label }) => {
            const on = id === active;
            return (
              <Link
                key={id}
                href={href}
                aria-current={on ? 'page' : undefined}
                className="focus-ring relative rounded-full px-4 py-2 text-[14.5px] font-semibold transition-colors"
                style={{ color: on ? C.textPrimary : C.textSecondary, backgroundColor: on ? C.bgElevated : 'transparent' }}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto">
          <AccountButton size="md" />
        </div>
      </div>
    </header>
  );
}

/** Home · Plants · Me: the three places a signed-in student moves between. */
export function AppTabBar({ active }: { active: AppTab }) {
  return (
    <nav
      aria-label="ProcessX sections"
      className="fixed inset-x-0 bottom-0 z-40 border-t lg:hidden"
      style={{ backgroundColor: C.bgBase, borderColor: C.glassBorder, paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <ul className="mx-auto flex max-w-md justify-around">
        {TABS.map(({ id, href, label, Icon }) => {
          const on = id === active;
          return (
            <li key={id}>
              <Link
                href={href}
                aria-current={on ? 'page' : undefined}
                className="focus-ring flex min-w-[72px] flex-col items-center gap-0.5 px-3 py-2.5 text-[11px] font-semibold"
                style={{ color: on ? C.accentPrimary : C.textMuted }}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
