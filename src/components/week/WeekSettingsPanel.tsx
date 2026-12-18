'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics/track';
import { C } from '@/lib/design/tokens';
import { openInstallSheet } from '@/lib/frontDoor/install';
import { fetchWeek, saveWeek } from '@/lib/week/client';
import { disablePush, enablePush, pushAvailability, pushSubscribedHere, type PushAvailability } from '@/lib/week/pushClient';
import { WEEK_GOALS, type WeekGoal } from '@/lib/week/rules';
import type { WeekSettings, WeekSummary } from '@/lib/week/types';

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className="focus-ring flex w-full items-center gap-3 rounded-2xl px-1 py-2.5 text-left text-[14px] font-semibold"
    >
      <span className="flex-1">
        {label}
        {hint && (
          <span className="block text-[12px] font-normal" style={{ color: C.textMuted }}>
            {hint}
          </span>
        )}
      </span>
      <span
        className="relative h-6 w-10 shrink-0 rounded-full transition-colors"
        style={{ backgroundColor: checked ? C.accentPrimary : C.chipBg }}
        aria-hidden="true"
      >
        <span className="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all" style={{ left: checked ? '1.125rem' : '0.125rem' }} />
      </span>
    </button>
  );
}

/** Me: the weekly goal, the Monday email, and the two notifications (each with its own switch). */
export function WeekSettingsPanel() {
  const [summary, setSummary] = useState<WeekSummary | null>(null);
  const [deviceOn, setDeviceOn] = useState(false);
  const [availability, setAvailability] = useState<PushAvailability | 'checking'>('checking');
  const [note, setNote] = useState('');

  useEffect(() => {
    let cancelled = false;
    void fetchWeek().then((s) => {
      if (!cancelled) setSummary(s);
    });
    void pushSubscribedHere().then((on) => {
      if (cancelled) return;
      setDeviceOn(on);
      setAvailability(pushAvailability());
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!summary) return null;
  const settings = summary.settings;

  /** Applies the change at once; on failure puts back only the keys this call changed. */
  const update = async (patch: Partial<WeekSettings>): Promise<boolean> => {
    setNote('');
    const keys = Object.keys(patch) as (keyof WeekSettings)[];
    const previous: Partial<WeekSettings> = {};
    for (const k of keys) (previous as Record<string, unknown>)[k] = settings[k];
    setSummary((cur) => (cur ? { ...cur, settings: { ...cur.settings, ...patch }, goal: patch.goal ?? cur.goal } : cur));
    const saved = await saveWeek(patch);
    if (!saved) {
      setSummary((cur) => (cur ? { ...cur, settings: { ...cur.settings, ...previous }, goal: previous.goal ?? cur.goal } : cur));
      setNote('Could not save that. Check your connection and try again.');
      return false;
    }
    setSummary((cur) => (cur ? { ...cur, settings: { ...cur.settings, ...saved }, goal: saved.goal } : cur));
    return true;
  };

  const pickGoal = (goal: WeekGoal) => void update({ goal, goalAsked: true });

  const toggleDevice = async () => {
    if (!summary.pushKey) return;
    setNote('');
    if (deviceOn) {
      try {
        await disablePush();
      } catch {
        // the device is switched off locally either way; the server forgets it on the next failed push
      }
      setDeviceOn(false);
      return;
    }
    let result: Awaited<ReturnType<typeof enablePush>>;
    try {
      result = await enablePush(summary.pushKey, 'me');
    } catch {
      setNote('Could not turn notifications on just now. Try again in a moment.');
      return;
    }
    setDeviceOn(result === 'on');
    if (result === 'denied') setNote('Notifications are blocked for this site. Allow them in your browser settings, then try again.');
    if (result === 'unavailable') setNote('Notifications are not available in this browser.');
  };

  const toggleKind = (kind: 'streak' | 'alarm') => {
    const next = kind === 'streak' ? !settings.pushStreak : !settings.pushAlarm;
    void update(kind === 'streak' ? { pushStreak: next } : { pushAlarm: next }).then((ok) => {
      if (ok) track(next ? 'push_opt_in' : 'push_opt_out', { kind });
    });
  };

  return (
    <section className="mt-6 rounded-3xl p-4" style={{ backgroundColor: C.bgElevated }} aria-labelledby="week-settings-title">
      <h2 id="week-settings-title" className="px-1 text-[15px] font-bold">
        Your week
      </h2>
      <div className="mt-3 px-1 text-[13px]" style={{ color: C.textSecondary }} id="goal-label">
        Weekly goal
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-labelledby="goal-label">
        {WEEK_GOALS.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={settings.goal === g}
            onClick={() => pickGoal(g)}
            className="focus-ring rounded-2xl py-2.5 text-center text-[13.5px] font-semibold"
            style={{
              backgroundColor: settings.goal === g ? C.accentPrimary : C.bgBase,
              color: settings.goal === g ? C.bgBase : C.textPrimary,
            }}
          >
            {g} {g === 1 ? 'day' : 'days'}
          </button>
        ))}
      </div>

      <div className="mt-3 border-t pt-2" style={{ borderColor: C.glassBorder }}>
        {summary.hasEmail && (
          <SwitchRow
            label="Monday report by email"
            hint="Your week, your accuracy and this week's topic."
            checked={settings.emailReport}
            onChange={() => void update({ emailReport: !settings.emailReport })}
          />
        )}
        {summary.pushKey && availability === 'ready' && (
          <SwitchRow
            label="Notifications on this device"
            hint="Only real news, at most one a day."
            checked={deviceOn}
            onChange={() => void toggleDevice()}
          />
        )}
        {summary.pushKey && availability === 'needs-install' && (
          <button
            type="button"
            onClick={openInstallSheet}
            className="focus-ring w-full px-1 py-2.5 text-left text-[13.5px]"
            style={{ color: C.textSecondary }}
          >
            On iPhone, notifications work in the installed app. <span className="underline underline-offset-4">Install ProcessX</span>
          </button>
        )}
        {summary.pushKey && availability === 'unsupported' && (
          <p className="px-1 py-2.5 text-[13px]" style={{ color: C.textMuted }}>
            This browser cannot show notifications.
          </p>
        )}
        {summary.pushKey && deviceOn && (
          <div className="pl-3">
            <SwitchRow
              label="Streak at risk"
              hint="Once a week at most, when your goal is still in reach."
              checked={settings.pushStreak}
              onChange={() => toggleKind('streak')}
            />
            <SwitchRow
              label="Alarm on my plant"
              hint="When your plant raises a new alarm while you are away."
              checked={settings.pushAlarm}
              onChange={() => toggleKind('alarm')}
            />
          </div>
        )}
      </div>
      {note && (
        <p role="status" className="mt-2 px-1 text-[12.5px]" style={{ color: C.statusWarning }}>
          {note}
        </p>
      )}
    </section>
  );
}
