'use client';

import { Fragment, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, Lock } from 'lucide-react';
import { ACCOUNTS_ENABLED, accountHint, accountHintServer, subscribeAccountHint } from '@/lib/account/state';
import { labsByJob, liveLabs, namesOf } from '@/lib/arena/equipmentRegistry';
import type { EquipmentCatalogEntry, MachineJob } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';
import { anyStarted, carryLine, carryOn, type MachineTotals } from '@/lib/home/carryOn';
import { useMachineProgress } from '@/lib/home/useMachineProgress';
import { LabCard } from './LabCard';

/** The group left open, kept for this visit: coming back from a lab finds the page as it was. */
const OPEN_KEY = 'processx.machines.open';
const listeners = new Set<() => void>();
const readOpen = (): string | null => {
  try {
    return sessionStorage.getItem(OPEN_KEY);
  } catch {
    return null;
  }
};
function writeOpen(job: MachineJob | null) {
  try {
    if (job) sessionStorage.setItem(OPEN_KEY, job);
    else sessionStorage.removeItem(OPEN_KEY);
  } catch {
    // Private mode without storage: the groups still open, they just are not remembered.
  }
  listeners.forEach((l) => l());
}
const subscribeOpen = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** A group opens under the row, which can be below the screen: slide just far enough to show it. */
function bringUp(id: string) {
  requestAnimationFrame(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
  });
}

/** A machine on a phone: a small picture and its name on one line. */
function MachineRow({ lab, note, locked }: { lab: EquipmentCatalogEntry; note?: string; locked: boolean }) {
  return (
    <Link href={lab.href} className="focus-ring hover-band flex items-center gap-3.5 rounded-2xl p-2 sm:hidden">
      <span className={`px-card-art px-lab-art h-14 w-[74px] shrink-0 rounded-xl px-lab-art-${lab.slug}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-bold leading-tight">{lab.shortTitle}</span>
        {(note || locked) && (
          <span className="mt-0.5 block truncate text-[13px]" style={{ color: C.textSecondary }}>
            {locked ? 'Free with sign-in' : note}
          </span>
        )}
      </span>
      {locked ? <Lock className="h-4 w-4 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" /> : <ChevronRight className="h-4 w-4 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />}
    </Link>
  );
}

function Machines({ labs, notes, wide }: { labs: readonly EquipmentCatalogEntry[]; notes: ReadonlyMap<string, string>; wide: string }) {
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  return (
    <div className={`grid gap-1 sm:grid-cols-2 sm:gap-3 ${wide}`}>
      {labs.map((lab) => {
        const locked = ACCOUNTS_ENABLED && !hint && lab.access === 'account';
        return (
          <Fragment key={lab.id}>
            <MachineRow lab={lab} note={notes.get(lab.slug)} locked={locked} />
            <LabCard lab={lab} note={notes.get(lab.slug)} locked={locked} arrives={false} className="!hidden sm:!flex" />
          </Fragment>
        );
      })}
    </div>
  );
}

/**
 * Three machines to go on with, then every other one behind what it does. However many machines there
 * are, the page opens at the same size: a group shows its machines only when it is tapped.
 */
export function MachinePicker({ totals }: { totals: readonly MachineTotals[] }) {
  const open = useSyncExternalStore(subscribeOpen, readOpen, () => null);
  const progress = useMachineProgress(totals);
  const labs = liveLabs();
  const groups = labsByJob(labs);
  const started = progress ? anyStarted(progress) : false;
  const picks = carryOn(progress ?? totals.map((t) => ({ ...t, solved: 0, answered: 0, openedAt: null })), 3).flatMap((p) => labs.filter((l) => l.slug === p.slug));
  // "New to you" under everything says nothing: only machines they have opened get a line.
  const notes = new Map((progress ?? []).filter((p) => p.openedAt !== null || p.solved > 0 || p.answered > 0).map((p) => [p.slug, carryLine(p)]));

  return (
    <>
      <section aria-labelledby="picks-title">
        <h2 id="picks-title" className="mb-2 text-[17px] font-bold sm:mb-3">
          {started ? 'Carry on' : 'Start here'}
        </h2>
        <Machines labs={picks} notes={notes} wide="sm:!grid-cols-3" />
      </section>

      <section aria-labelledby="jobs-title" className="mt-8 sm:mt-10">
        <h2 id="jobs-title" className="mb-2 text-[17px] font-bold sm:mb-3">
          All {labs.length} machines, by what they do
        </h2>
        {/* On a phone a group opens right under its own button; on wider screens under the whole row. */}
        <div className="grid gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
          {groups.map((g) => {
            const isOpen = open === g.id;
            return (
              <Fragment key={g.id}>
                <button
                  type="button"
                  onClick={() => {
                    writeOpen(isOpen ? null : g.id);
                    if (!isOpen) bringUp(`job-${g.id}`);
                  }}
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? `job-${g.id}` : undefined}
                  className="focus-ring hover-band flex items-center gap-3 rounded-[20px] border px-4 py-3.5 text-left transition-colors sm:items-start sm:px-5 sm:py-4"
                  style={{ borderColor: isOpen ? C.accentPrimary : C.glassBorder, backgroundColor: C.bgElevated, color: C.textPrimary }}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-bold leading-tight">{g.title}</span>
                    <span className="mt-1 block text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>
                      {namesOf(g.labs)}
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`}
                    style={{ color: isOpen ? C.accentPrimary : C.textMuted }}
                    aria-hidden="true"
                  />
                </button>
                {isOpen && (
                  <div id={`job-${g.id}`} role="region" aria-label={g.title} className="scroll-mb-24 pb-2 sm:order-last sm:col-span-2 sm:pb-0 sm:pt-1 lg:col-span-4">
                    <Machines labs={g.labs} notes={notes} wide="lg:grid-cols-3" />
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
      </section>
    </>
  );
}
