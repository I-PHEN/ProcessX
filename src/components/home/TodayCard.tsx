'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { C } from '@/lib/design/tokens';
import { PREDICT_BANK } from '@/lib/predict/bank';
import { dailyQuestions, TOPIC_LABELS, weekTopic } from '@/lib/predict/schedule';
import { squares } from '@/lib/predict/scoring';
import { readRecord } from '@/lib/predict/store';
import { utcDayKey } from '@/lib/plant/shift';

const noopSubscribe = () => () => undefined;

/** Today's one thing: Daily Predict. No solver loads here; the page it opens does that. */
export function TodayCard() {
  const day = useSyncExternalStore(noopSubscribe, () => utcDayKey(Date.now()), () => null);
  const done = useSyncExternalStore(noopSubscribe, () => (day ? readRecord(day)?.completedAt != null : false), () => false);
  const bands = useSyncExternalStore(noopSubscribe, () => (day ? (readRecord(day)?.bands ?? []).join(',') : ''), () => '');
  if (!day) return <div className="h-[188px] rounded-3xl lg:h-full" style={{ backgroundColor: C.bgElevated }} aria-hidden="true" />;
  const first = dailyQuestions(day)[0];
  const template = PREDICT_BANK.find((t) => t.id === first.templateId)!;
  const bandList = bands.split(',').filter(Boolean);
  return (
    <section className="flex h-full flex-col rounded-3xl p-5 lg:p-7" style={{ backgroundColor: C.bgElevated }} aria-labelledby="today-title">
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        Today · {TOPIC_LABELS[weekTopic(day)]} · 3 min
      </div>
      {done ? (
        <>
          <h2 id="today-title" className="mt-1.5 text-[19px] font-bold leading-snug">Done for today</h2>
          {bandList.length > 0 && (
            <p className="mt-2 text-[28px] leading-none">{squares(bandList as Parameters<typeof squares>[0])}</p>
          )}
          <Link href="/predict" className="focus-ring mt-4 block text-[13px] underline underline-offset-4" style={{ color: C.textSecondary }}>
            See today&rsquo;s answers again
          </Link>
        </>
      ) : (
        <>
          <h2 id="today-title" className="mt-1.5 text-[19px] font-bold leading-snug lg:mt-3 lg:text-[23px]">{template.change(first.value)}</h2>
          <p className="mt-1.5 text-[13.5px] leading-relaxed lg:mt-3 lg:text-[15.5px]" style={{ color: C.textSecondary }}>
            {template.question}
          </p>
          <Link
            href="/predict"
            className="focus-ring mt-4 block rounded-full py-3 text-center text-sm font-extrabold lg:mt-auto lg:py-3.5 lg:text-[15px]"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Predict
          </Link>
        </>
      )}
      <Link href="/plant?open=shift" className={`focus-ring mt-3 block text-center text-[12.5px] lg:text-[13.5px] ${done ? 'lg:mt-auto' : ''}`} style={{ color: C.textMuted }}>
        Or run today&rsquo;s shift
      </Link>
    </section>
  );
}
