'use client';

import { useSyncExternalStore } from 'react';
import { getEquipmentBySlug } from '@/lib/arena/equipmentRegistry';
import { C } from '@/lib/design/tokens';
import { nextLine, type MachineTotals } from '@/lib/home/carryOn';
import { useMachineProgress } from '@/lib/home/useMachineProgress';

const noopSubscribe = () => () => undefined;

function hello(): string {
  const h = new Date().getHours();
  if (h >= 4 && h < 12) return 'Good morning';
  return h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Their name, and the one most useful thing left to do. */
export function Greeting({ name, totals }: { name: string; totals: readonly MachineTotals[] }) {
  const word = useSyncExternalStore(noopSubscribe, hello, () => 'Hi');
  const progress = useMachineProgress(totals);
  return (
    <div className="mt-3 lg:mb-4 lg:mt-0">
      <h1 className="text-[24px] font-bold tracking-tight lg:text-[30px] lg:leading-none">{name ? `${word}, ${name}` : word}</h1>
      {/* Keeps its line while the device's memory is read, so nothing below moves. */}
      <p className="mt-1 min-h-[1.5em] text-[14px] lg:mt-2.5 lg:text-[15px]" style={{ color: C.textSecondary }}>
        {progress ? nextLine(progress, (slug) => getEquipmentBySlug(slug)?.shortTitle ?? 'machine') : ''}
      </p>
    </div>
  );
}
