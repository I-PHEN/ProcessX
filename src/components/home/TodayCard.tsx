'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { C } from '@/lib/design/tokens';
import { shiftForDay, utcDayKey } from '@/lib/plant/shift';

const noopSubscribe = () => () => undefined;

/**
 * Today's one thing to do. Until Daily Predict (phase 3, piece 3) lands, that is the shift of the
 * day: the same shift for everyone, read on the device because the server does not know its day.
 */
export function TodayCard() {
  const day = useSyncExternalStore(noopSubscribe, () => utcDayKey(Date.now()), () => null);
  if (!day) return <div className="h-[188px] rounded-3xl" style={{ backgroundColor: C.bgElevated }} aria-hidden="true" />;
  const scenario = shiftForDay(day);
  return (
    <section className="rounded-3xl p-5" style={{ backgroundColor: C.bgElevated }} aria-labelledby="today-title">
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        Today · shift of the day
      </div>
      <h2 id="today-title" className="mt-1.5 text-[19px] font-bold leading-snug">
        {scenario.title}
      </h2>
      <p className="mt-1.5 line-clamp-3 text-[13.5px] leading-relaxed" style={{ color: C.textSecondary }}>
        {scenario.handover}
      </p>
      <Link
        href="/plant?open=shift"
        className="focus-ring mt-4 block rounded-full py-3 text-center text-sm font-extrabold"
        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
      >
        Run today&rsquo;s shift
      </Link>
    </section>
  );
}
