'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { C } from '@/lib/design/tokens';
import { utcDayKey } from '@/lib/plant/dayKey';
import { localShiftBest } from '@/lib/plant/shiftStore';
import { eveningForDay, readBest } from '@/lib/power/best';
import { PREDICT_BANK } from '@/lib/predict/bank';
import { dailyQuestions } from '@/lib/predict/schedule';
import { squares } from '@/lib/predict/scoring';
import { readRecord } from '@/lib/predict/store';

const noopSubscribe = () => () => undefined;

/** What today holds, as one string so an unchanged answer is the same value each time React asks. */
function today(): string {
  const now = Date.now();
  const day = utcDayKey(now);
  const record = readRecord(day);
  const first = dailyQuestions(day)[0];
  const template = PREDICT_BANK.find((t) => t.id === first.templateId)!;
  return JSON.stringify({
    question: `${template.change(first.value)} ${template.question}`,
    bands: record?.completedAt != null ? record.bands : null,
    light: readBest(eveningForDay(now)),
    shift: localShiftBest(day)?.score ?? null,
  });
}
interface Today {
  question: string;
  bands: Parameters<typeof squares>[0] | null;
  light: number | null;
  shift: number | null;
}

function Tile({ href, name, line, className = '' }: { href: string; name: string; line: string; className?: string }) {
  return (
    <Link href={href} className={`px-lab-card focus-ring flex min-h-[92px] flex-col justify-between gap-2 rounded-[20px] p-4 ${className}`}>
      <span className="text-[15px] font-bold">{name}</span>
      <span className="text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>{line}</span>
    </Link>
  );
}

/** Three things that are new every day, the same for everyone. */
export function TodayStrip() {
  const raw = useSyncExternalStore(noopSubscribe, today, () => null);
  const t = raw ? (JSON.parse(raw) as Today) : null;
  return (
    <section aria-labelledby="today-title" className="mt-6">
      <h2 id="today-title" className="text-[16px] font-bold">Only today</h2>
      <div className="mt-2 grid grid-cols-2 gap-2.5 lg:grid-cols-[1.4fr_1fr_1fr] lg:gap-4">
        <Tile href="/predict" name="Predict" line={!t ? '' : t.bands ? `Done ${squares(t.bands)}` : t.question} className="col-span-2 lg:col-span-1" />
        <Tile href="/power" name="Tonight’s city" line={!t ? '' : t.light === null ? 'Keep it lit' : `Your best: ${Math.round(t.light)} minutes of light`} />
        <Tile href="/plant?open=shift" name="The shift" line={!t ? '' : t.shift === null ? 'One upset at your plant' : `Your score: ${Math.round(t.shift)}`} />
      </div>
    </section>
  );
}
