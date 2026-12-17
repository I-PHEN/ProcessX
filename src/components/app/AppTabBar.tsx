'use client';

import Link from 'next/link';
import { CircleUser, Home, LayoutGrid } from 'lucide-react';
import { C } from '@/lib/design/tokens';

const TABS = [
  { id: 'home', href: '/home', label: 'Home', Icon: Home },
  { id: 'plants', href: '/plants', label: 'Plants', Icon: LayoutGrid },
  { id: 'me', href: '/me', label: 'Me', Icon: CircleUser },
] as const;

export type AppTab = (typeof TABS)[number]['id'];

/** Home · Plants · Me: the three places a signed-in student moves between. */
export function AppTabBar({ active }: { active: AppTab }) {
  return (
    <nav
      aria-label="ProcessX sections"
      className="fixed inset-x-0 bottom-0 z-40 border-t"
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
