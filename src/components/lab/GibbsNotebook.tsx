'use client';

/** "You and Gibbs": what they asked, by machine, and a way to have it shown again. */
import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, RotateCcw, X } from 'lucide-react';
import { MathText } from '@/components/ui/MathText';
import { getEquipmentBySlug } from '@/lib/arena/equipmentRegistry';
import { C } from '@/lib/design/tokens';
import { pagesFor, type NotebookNote } from '@/lib/gibbs/notebook';

/** The whole plants; everything else is a lab. */
const PLANTS: Readonly<Record<string, { name: string; href: string }>> = { plant: { name: 'The plant', href: '/plant' }, power: { name: 'The power station', href: '/power' } };
const nameOf = (machine: string) => PLANTS[machine]?.name ?? getEquipmentBySlug(machine)?.shortTitle ?? machine;
const placeOf = (machine: string) => PLANTS[machine]?.href ?? getEquipmentBySlug(machine)?.href ?? '/labs';

export function GibbsNotebook({
  notes,
  here,
  onShowAgain,
  onForget,
  onClose,
}: {
  notes: NotebookNote[];
  /** The machine in front of the student. */
  here: string;
  onShowAgain: (note: NotebookNote) => void;
  onForget: () => void;
  onClose: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const pages = pagesFor(notes, here);

  return (
    <section
      aria-label="You and Gibbs"
      className="glass-strong pointer-events-auto flex max-h-[min(52dvh,460px)] w-full flex-col overflow-hidden rounded-[22px]"
      style={{ color: C.textPrimary }}
    >
      <header className="flex items-center justify-between gap-2 px-4 pb-1 pt-3">
        <h2 className="font-display m-0 text-[17px] font-medium">You and Gibbs</h2>
        <button type="button" onClick={onClose} aria-label="Close the notebook" className="focus-ring hover-band -mr-1.5 flex h-9 w-9 items-center justify-center rounded-full" style={{ color: C.textSecondary }}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3">
        {pages.map((page) => (
          <div key={page.machine} className="pt-2">
            <div className="flex items-center justify-between gap-2 pb-0.5 text-[12px] font-semibold" style={{ color: C.accentPrimary }}>
              <span>{nameOf(page.machine)}</span>
              {page.machine !== here && (
                <Link href={placeOf(page.machine)} className="focus-ring inline-flex items-center gap-1 rounded-full py-1 font-medium" style={{ color: C.textSecondary }}>
                  Go there <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              )}
            </div>
            {page.notes.map((n) => {
              const open = openId === n.id;
              return (
                <article key={n.id} className="border-t py-2" style={{ borderColor: C.glassBorder }}>
                  <button type="button" onClick={() => setOpenId(open ? null : n.id)} aria-expanded={open} className="focus-ring block w-full rounded-lg text-left">
                    <span className="block text-[14px] font-medium leading-snug">{n.question}</span>
                    <span className={`mt-0.5 block text-[13px] leading-snug ${open ? '' : 'line-clamp-1'}`} style={{ color: C.textSecondary }}>
                      <MathText text={n.answer.replace(/[*`]/g, '')} mode="prose" />
                    </span>
                  </button>
                  {open && page.machine === here && (
                    <button
                      type="button"
                      onClick={() => onShowAgain(n)}
                      className="focus-ring hover-band mt-2 inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold"
                      style={{ borderColor: C.glassBorder }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" style={{ color: C.accentPrimary }} aria-hidden="true" />
                      Show me again
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        ))}
      </div>

      <footer className="flex items-center justify-between gap-3 border-t px-4 py-2 text-[11.5px] leading-snug" style={{ borderColor: C.glassBorder, color: C.textMuted }}>
        <span>Kept on this device. Numbers are from when you asked.</span>
        <button
          type="button"
          onClick={() => (sure ? onForget() : setSure(true))}
          onBlur={() => setSure(false)}
          className="focus-ring shrink-0 rounded-full py-1 font-semibold"
          style={{ color: sure ? C.statusError : C.textSecondary }}
        >
          {sure ? 'Tap again to erase' : 'Forget everything'}
        </button>
      </footer>
    </section>
  );
}
