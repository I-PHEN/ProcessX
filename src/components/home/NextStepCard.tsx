'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getEquipmentBySlug } from '@/lib/arena/equipmentRegistry';
import { walkthroughOffered } from '@/lib/arena/walkthroughSeen';
import { C } from '@/lib/design/tokens';
import type { MachineTotals } from '@/lib/home/carryOn';
import { nextStep } from '@/lib/home/nextStep';
import { useMachineProgress } from '@/lib/home/useMachineProgress';

const noopSubscribe = () => () => undefined;
const SIZE = 'relative flex h-[300px] flex-col justify-end overflow-hidden rounded-3xl p-5 lg:h-[clamp(300px,calc(100dvh-400px),460px)] lg:p-8';

/** The one thing to do now: a picture, a line and a button. */
export function NextStepCard({ totals }: { totals: readonly MachineTotals[] }) {
  const progress = useMachineProgress(totals);
  const metPlant = useSyncExternalStore(noopSubscribe, () => walkthroughOffered('pg'), () => true);
  if (!progress) return <div className={SIZE} style={{ backgroundColor: C.bgElevated }} aria-hidden="true" />;
  const step = nextStep({
    progress,
    metPlant,
    machine: (slug) => {
      const lab = getEquipmentBySlug(slug);
      return { name: lab?.shortTitle ?? 'Machine', href: lab?.href ?? '/labs' };
    },
  });
  return (
    <Link href={step.href} aria-labelledby="next-title" className={`px-lab-card focus-ring group ${SIZE}`}>
      <span className={`px-card-art absolute inset-0 ${step.art}`} aria-hidden="true" />
      <span className="px-card-shade absolute inset-0" aria-hidden="true" />
      <span className="relative block text-[13px] font-semibold lg:text-[14px]" style={{ color: C.accentPrimary }}>{step.over}</span>
      <span id="next-title" className="font-display relative mt-1 block text-[26px] font-medium leading-tight lg:text-[38px]">{step.title}</span>
      <span className="relative mt-1.5 block text-[14.5px] lg:text-[16px]" style={{ color: C.textSecondary }}>{step.line}</span>
      <span className="relative mt-4 inline-flex h-12 items-center gap-2 self-start rounded-full px-6 text-[15px] font-extrabold" style={{ backgroundColor: C.accentPrimary, color: C.onAccentPrimary }}>
        {step.action}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </span>
    </Link>
  );
}
