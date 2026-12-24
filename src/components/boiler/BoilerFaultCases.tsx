'use client';

import { useMemo } from 'react';
import { CheckCircle2, ChevronRight, Compass, Eye, Search, XCircle } from 'lucide-react';
import type { WorkbenchControls } from '@/components/arena/MachineLab';
import { BOILER_FAULT_CASES, type BoilerFaultCase } from '@/data/boiler/faultCases';
import { BASELINE_BOILER_INPUT, type BoilerInput, type BoilerResult } from '@/lib/boiler/schema';
import { solveBoiler } from '@/lib/boiler/solver';
import { C } from '@/lib/design/tokens';

export type BoilerFaultControls = WorkbenchControls<BoilerInput, BoilerResult, string, BoilerFaultCase>['faults'];

/** The open case, and whether its culprit has been named. */
export function openFaultCase(f: BoilerFaultControls): { open: BoilerFaultCase | null; named: boolean } {
  const open = BOILER_FAULT_CASES.find((c) => c.id === f.activeAutopsyId) ?? null;
  return { open, named: Boolean(open?.suspects.find((s) => s.id === f.suspectPicks[open.id])?.correct) };
}

/** On a phone this panel covers the machine. */
const coversMachine = () => window.matchMedia('(max-width: 767px)').matches;

const card = { borderColor: C.glassBorder, backgroundColor: C.bgElevated };

function CaseList({ faults }: { faults: BoilerFaultControls }) {
  return (
    <div className="space-y-1.5">
      {BOILER_FAULT_CASES.map((c) => {
        const solved = faults.autopsySolvedIds.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => faults.onLoadAutopsyCase(c)}
            className="focus-ring hover-band flex w-full items-start justify-between gap-2 rounded-xl border p-2.5 text-left"
            style={card}
          >
            <span className="block min-w-0">
              <span className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: solved ? C.statusSuccess : C.statusWarning }}>
                {c.caseNumber}
                {solved && <CheckCircle2 className="h-3 w-3" aria-label="Solved" />}
              </span>
              <span className="block text-[12.5px] font-bold" style={{ color: C.textPrimary }}>{c.title}</span>
              <span className="mt-0.5 block text-[11px]" style={{ color: C.textSecondary }}>{c.headline}</span>
            </span>
            <ChevronRight className="mt-1 h-4 w-4 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

function OpenCase({ c, named, faults, result, onClose }: { c: BoilerFaultCase; named: boolean; faults: BoilerFaultControls; result: BoilerResult; onClose: () => void }) {
  // The clues describe the boiler as it was found, whatever the student has changed since.
  const [seen, well] = useMemo(() => [solveBoiler({ ...BASELINE_BOILER_INPUT, ...c.faultyInput }), solveBoiler(BASELINE_BOILER_INPUT)], [c]);
  const picked = c.suspects.find((s) => s.id === faults.suspectPicks[c.id]);
  const solved = faults.autopsySolvedIds.includes(c.id);
  const mended = c.recovery.every((k) => k.ok(result));
  const shown = faults.revealedClueCount;

  return (
    <div className="space-y-2">
      <div className="rounded-xl border p-2" style={{ borderColor: C.statusWarning, backgroundColor: 'rgba(245,158,11,0.08)' }}>
        <div className="text-[12px] font-medium" style={{ color: C.statusWarning }}>{c.caseNumber} · {c.title}</div>
        <p className="mt-0.5 text-[11.5px] leading-snug" style={{ color: C.textPrimary }}>{c.summary(seen, well)}</p>
      </div>

      <div className="space-y-1">
        {c.clues.slice(0, shown).map((k) => (
          <button key={k.id} type="button" onClick={() => { faults.onFocusAutopsyClue(k); if (coversMachine()) onClose(); }} className="focus-ring hover-band w-full rounded-xl border p-2 text-left" style={card}>
            <span className="flex items-center justify-between text-[12px] font-medium" style={{ color: C.accentPrimary }}>
              {k.title}
              <Compass className="h-3 w-3" aria-hidden="true" />
            </span>
            <span className="mt-0.5 block text-[11px] leading-snug" style={{ color: C.textSecondary }}>{k.detail(seen, well)}</span>
          </button>
        ))}
        {shown < c.clues.length && (
          <button
            type="button"
            onClick={() => {
              faults.onRevealAutopsyClue(c.id, shown + 1);
              if (!coversMachine()) faults.onFocusAutopsyClue(c.clues[shown]);
            }}
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
            style={{ borderColor: C.glassBorder, color: C.textPrimary }}
          >
            <Eye className="h-3 w-3" aria-hidden="true" />
            Look for a clue ({shown + 1}/{c.clues.length})
          </button>
        )}
      </div>

      <div className="space-y-1">
        <div className="inline-flex items-center gap-1 text-[11.5px] font-semibold" style={{ color: C.textPrimary }}>
          <Search className="h-3 w-3" aria-hidden="true" />
          Who did it?
        </div>
        {c.suspects.map((s) => {
          const mine = picked?.id === s.id;
          return (
            <button
              key={s.id}
              type="button"
              disabled={named}
              onClick={() => faults.onPickSuspect(c.id, s.id)}
              className="focus-ring hover-band flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11.5px]"
              style={{ ...card, borderColor: mine ? (s.correct ? C.statusSuccess : C.statusError) : C.glassBorder, color: C.textPrimary }}
            >
              <span>{s.label}</span>
              {mine && s.correct && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: C.statusSuccess }} aria-label="Correct" />}
              {mine && !s.correct && <XCircle className="h-3.5 w-3.5 shrink-0" style={{ color: C.statusError }} aria-label="Not this one" />}
            </button>
          );
        })}
        <div role="status">
          {picked && !picked.correct && (
            <p className="px-1 pt-0.5 text-[11.5px] leading-snug" style={{ color: C.textSecondary }}>
              <strong style={{ color: C.statusError }}>Not this one. </strong>
              {picked.ruledOut.says(seen, well)}
            </p>
          )}
          {!named && <p className="px-1 pt-0.5 text-[11px]" style={{ color: C.textMuted }}>Name the culprit and the controls open, so you can put it right.</p>}
        </div>
      </div>

      {named && (
        <>
          <div className="space-y-1.5 rounded-xl border p-2 text-[11.5px] leading-snug" style={card}>
            <div className="text-[12px] font-semibold" style={{ color: C.textPrimary }}>{c.culprit}</div>
            <p style={{ color: C.textSecondary }}>{c.diagnosis(seen, well)}</p>
            <p style={{ color: C.textPrimary }}><strong>Now fix it. </strong>{c.fix(seen, well)}</p>
          </div>
          <div className="space-y-1">
            {c.recovery.map((k) => {
              const ok = k.ok(result);
              return (
                <div key={k.label} className="flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-[11px]" style={{ ...card, borderColor: ok ? C.statusSuccess : C.glassBorder }}>
                  <span style={{ color: C.textSecondary }}>{k.label}</span>
                  <strong className="font-mono" style={{ color: ok ? C.statusSuccess : C.statusError }}>{k.value(result)}</strong>
                </div>
              );
            })}
          </div>
          {/* A solved case can be opened and mended again: it only claims health when the boiler is healthy. */}
          {mended && (solved ? (
            <div className="flex items-center gap-1.5 rounded-xl border p-2 text-[12px] font-medium" style={{ borderColor: C.statusSuccess, color: C.statusSuccess, backgroundColor: 'rgba(22,163,74,0.08)' }}>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Solved. The boiler is healthy again.
            </div>
          ) : (
            <button
              type="button"
              onClick={() => faults.onMarkAutopsySolved(c.id)}
              className="focus-ring flex w-full items-center justify-center gap-1.5 rounded-full py-1.5 text-[12px] font-semibold"
              style={{ backgroundColor: C.statusSuccess, color: '#ffffff' }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Confirm the fix
            </button>
          ))}
        </>
      )}
    </div>
  );
}

/** Fault cases: read the clues, name the culprit, put it right. */
export function BoilerFaultCases({ faults, result, onClose }: { faults: BoilerFaultControls; result: BoilerResult; onClose: () => void }) {
  const { open, named } = openFaultCase(faults);
  return (
    <div className="space-y-2 rounded-[16px] border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
      <div className="flex items-center justify-between text-[12px] font-medium">
        <span style={{ color: C.accentPrimary }}>Fault cases ({faults.autopsySolvedIds.length}/{BOILER_FAULT_CASES.length} solved)</span>
        {open && (
          <button type="button" onClick={faults.onClearAutopsyCase} className="focus-ring hover-band rounded-full border px-2 py-0.5 text-[11px]" style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
            All cases
          </button>
        )}
      </div>
      {open ? <OpenCase c={open} named={named} faults={faults} result={result} onClose={onClose} /> : <CaseList faults={faults} />}
    </div>
  );
}
