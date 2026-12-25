'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { labsByJob, namesOf } from '@/lib/arena/equipmentRegistry';
import type { EquipmentCatalogEntry, MachineJob } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';

const ROW = 'focus-ring hover-band flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left';

/** The menu in a lab's corner: the whole plant, then machines by what they do, with this one's group open. */
export function LabSwitcher({ plantPage, current, onClose }: { plantPage: boolean; current?: EquipmentCatalogEntry; onClose: () => void }) {
  const [open, setOpen] = useState<MachineJob | null>(current?.job ?? null);
  return (
    <nav
      aria-label="Other machines"
      className="pointer-events-auto absolute left-0 top-[44px] z-50 max-h-[min(70dvh,520px)] w-[272px] overflow-y-auto rounded-[18px] border p-1.5 shadow-lg"
      // Solid, not glass: it opens over live 3D.
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      <Link href="/plant" onClick={onClose} aria-current={plantPage ? 'page' : undefined} className={`${ROW} text-[14px] font-bold`} style={{ color: plantPage ? C.accentPrimary : C.textPrimary }}>
        The whole plant
      </Link>
      <Link href="/power" onClick={onClose} className={`${ROW} text-[14px] font-bold`}>
        The power station
      </Link>
      <div className="mx-3 my-1 border-t" style={{ borderColor: C.glassBorder }} />
      {labsByJob().map((g) => {
        const isOpen = open === g.id;
        return (
          <div key={g.id}>
            <button type="button" onClick={() => setOpen(isOpen ? null : g.id)} aria-expanded={isOpen} className={ROW}>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold leading-tight">{g.title}</span>
                {!isOpen && (
                  <span className="mt-0.5 block truncate text-[12.5px]" style={{ color: C.textSecondary }}>
                    {namesOf(g.labs)}
                  </span>
                )}
              </span>
              <ChevronDown className={`h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`} style={{ color: C.textMuted }} aria-hidden="true" />
            </button>
            {isOpen &&
              g.labs.map((lab) => {
                const here = lab.id === current?.id;
                return (
                  <Link key={lab.id} href={lab.href} onClick={onClose} aria-current={here ? 'page' : undefined} className={`${ROW} !py-1.5 pl-3.5 text-[14px]`} style={{ color: here ? C.accentPrimary : C.textPrimary }}>
                    <span className={`px-card-art px-lab-art h-8 w-11 shrink-0 rounded-md px-lab-art-${lab.slug}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{lab.shortTitle}</span>
                    {here && <span className="text-[12px] font-semibold">You are here</span>}
                  </Link>
                );
              })}
          </div>
        );
      })}
      <div className="mx-3 my-1 border-t" style={{ borderColor: C.glassBorder }} />
      <Link href="/labs" onClick={onClose} className={`${ROW} text-[13.5px] font-semibold`} style={{ color: C.accentPrimary }}>
        <span className="flex-1">See all machines</span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </nav>
  );
}
