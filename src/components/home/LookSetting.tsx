'use client';

import { useSyncExternalStore } from 'react';
import { useTheme } from 'next-themes';
import { Monitor, Moon, Sun } from 'lucide-react';
import { C } from '@/lib/design/tokens';

const LOOKS = [
  { id: 'dark', label: 'Dark', Icon: Moon },
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'system', label: 'Like my device', Icon: Monitor },
] as const;

const noopSubscribe = () => () => undefined;

/** Me: how the whole app looks. */
export function LookSetting() {
  const { theme, setTheme } = useTheme();
  // The saved choice lives in this browser, so nothing is marked until the page is live.
  const live = useSyncExternalStore(noopSubscribe, () => true, () => false);
  return (
    <section aria-labelledby="look-title" className="rounded-3xl p-4" style={{ backgroundColor: C.bgElevated }}>
      <h2 id="look-title" className="px-1 text-[15px] font-bold">
        Look
      </h2>
      <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-labelledby="look-title">
        {LOOKS.map(({ id, label, Icon }) => {
          const on = live && theme === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => setTheme(id)}
              className="focus-ring flex flex-col items-center gap-1.5 rounded-2xl px-1 py-3 text-center text-[13px] font-semibold leading-tight"
              style={{ backgroundColor: on ? C.accentPrimary : C.bgBase, color: on ? C.onAccentPrimary : C.textPrimary }}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
