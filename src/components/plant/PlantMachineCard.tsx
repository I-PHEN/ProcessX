'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight, X } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { plantMachineCard, tankReading, type PlantMachineId } from '@/lib/plant/machineCards';
import type { PlantResult } from '@/lib/plant/schema';
import type { TankSimRunner } from '@/lib/plant/tankRunner';

const GO = 'focus-ring inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold';

/** The machine you tapped: what it is, what it reads now, and the way into its lab. */
export function PlantMachineCard({
  machine,
  result,
  runner,
  onClose,
  onOpenControls,
}: {
  machine: PlantMachineId;
  result: PlantResult;
  runner: TankSimRunner;
  onClose: () => void;
  onOpenControls: () => void;
}) {
  const level = useSyncExternalStore(
    runner.subscribe,
    () => (machine === 't100' || machine === 't102' ? tankReading(machine, runner.state) : ''),
    () => '',
  );
  const card = plantMachineCard(machine, result, level);
  return (
    <section
      data-testid="machine-card"
      aria-label={`About the ${card.name.toLowerCase()}`}
      className="pointer-events-auto w-full max-w-[460px] rounded-[20px] md:absolute md:bottom-12 md:left-0 md:max-w-[340px] border px-4 py-3 shadow-lg"
      // Solid, not glass: it sits over live 3D on every tap.
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      <div className="flex items-start gap-3">
        <h2 className="min-w-0 flex-1 text-[17px] font-bold leading-snug">{card.name}</h2>
        <button type="button" onClick={onClose} aria-label="Show the full plant" className="focus-ring hover-band -mr-1.5 -mt-0.5 rounded-full p-1.5" style={{ color: C.textSecondary }}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-0.5 text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>
        {card.line}
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-[13px]" style={{ color: C.textSecondary }}>
          {card.reading.label}{' '}
          <strong className="whitespace-nowrap text-[15px] tabular-nums" style={{ color: C.textPrimary }}>
            {card.reading.value}
          </strong>
        </p>
        {card.lab ? (
          <Link href={card.lab} className={GO} style={{ backgroundColor: C.accentPrimary, color: C.onAccentPrimary }}>
            Open its lab
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        ) : (
          <button type="button" onClick={onOpenControls} className={GO} style={{ backgroundColor: C.accentPrimary, color: C.onAccentPrimary }}>
            Open its controls
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
