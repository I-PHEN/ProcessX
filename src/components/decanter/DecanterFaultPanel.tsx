'use client';

import { CheckCircle2, ChevronRight, Compass, Eye, Search, Wrench, XCircle } from 'lucide-react';
import type { WorkbenchControls } from '@/components/arena/MachineLab';
import { checkDecanterRecovery, DECANTER_CASES, type DecanterFaultCase } from '@/data/decanter/autopsyCases';
import type { DecanterInput, DecanterResult } from '@/lib/decanter/schema';
import { C } from '@/lib/design/tokens';

type Faults = WorkbenchControls<DecanterInput, DecanterResult, string, DecanterFaultCase>['faults'];

const PILL = 'focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium';
const raised = { borderColor: C.glassBorder, backgroundColor: C.bgElevated };

/** Fault cases: read the trouble, look for clues, name the culprit, then put the tank right. */
export function DecanterFaultPanel({
  active,
  diagnosed,
  result,
  faults,
  onLeaveCase,
  onFix,
}: {
  active: DecanterFaultCase | null;
  diagnosed: boolean;
  result: DecanterResult;
  faults: Faults;
  onLeaveCase: () => void;
  onFix: (c: DecanterFaultCase) => void;
}) {
  const { autopsySolvedIds: solvedIds } = faults;
  return (
    <section className="space-y-2 rounded-[16px] border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }} aria-label="Fault cases">
      <div className="flex items-center justify-between text-[12px] font-medium">
        <span style={{ color: C.accentPrimary }}>
          Fault cases ({solvedIds.length}/{DECANTER_CASES.length} solved)
        </span>
        {active && (
          <button type="button" onClick={onLeaveCase} className={PILL} style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
            All cases
          </button>
        )}
      </div>
      {active ? (
        <OpenCase c={active} diagnosed={diagnosed} result={result} faults={faults} onFix={onFix} />
      ) : (
        DECANTER_CASES.map((c) => {
          const solved = solvedIds.includes(c.id);
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => faults.onLoadAutopsyCase(c)}
              className="focus-ring hover-band flex w-full items-start justify-between gap-2 rounded-xl border p-2.5 text-left"
              style={raised}
            >
              <span>
                <span className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: solved ? C.statusSuccess : C.statusWarning }}>
                  {c.caseNumber}
                  {solved && <CheckCircle2 className="h-3 w-3" aria-label="Solved" />}
                </span>
                <span className="block text-[12.5px] font-bold" style={{ color: C.textPrimary }}>
                  {c.title}
                </span>
                <span className="mt-0.5 block text-[11px]" style={{ color: C.textSecondary }}>
                  {c.symptomHeadline}
                </span>
              </span>
              <ChevronRight className="mt-1 h-4 w-4 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />
            </button>
          );
        })
      )}
    </section>
  );
}

function OpenCase({ c, diagnosed, result, faults, onFix }: { c: DecanterFaultCase; diagnosed: boolean; result: DecanterResult; faults: Faults; onFix: (c: DecanterFaultCase) => void }) {
  const shown = faults.revealedClueCount;
  const pick = c.suspects.find((s) => s.id === faults.suspectPicks[c.id]);
  const { checks, recovered } = checkDecanterRecovery(c, result);
  const solved = faults.autopsySolvedIds.includes(c.id);
  return (
    <div className="space-y-2">
      <div className="rounded-xl border p-2" style={{ borderColor: C.statusWarning, backgroundColor: 'rgba(245,158,11,0.08)' }}>
        <div className="text-[12px] font-medium" style={{ color: C.statusWarning }}>
          {c.caseNumber} · {c.title}
        </div>
        <p className="mt-0.5 text-[11.5px]" style={{ color: C.textPrimary }}>
          {c.symptomSummary}
        </p>
      </div>

      <div className="space-y-1">
        {c.clues.slice(0, shown).map((cl) => (
          <button key={cl.id} type="button" onClick={() => faults.onFocusAutopsyClue(cl)} className="focus-ring w-full rounded-xl border p-2 text-left" style={raised}>
            <span className="flex items-center justify-between text-[12px] font-medium" style={{ color: C.accentPrimary }}>
              Clue: {cl.title}
              <Compass className="h-3 w-3 shrink-0" aria-label="Show me" />
            </span>
            <span className="mt-0.5 block text-[11px]" style={{ color: C.textSecondary }}>
              {cl.detail}
            </span>
          </button>
        ))}
        {shown < c.clues.length && (
          <button type="button" onClick={() => faults.onRevealAutopsyClue(c.id, shown + 1)} className={PILL} style={{ borderColor: C.glassBorder, color: C.textPrimary }}>
            <Eye className="h-3 w-3" aria-hidden="true" />
            Show a clue ({shown + 1}/{c.clues.length})
          </button>
        )}
      </div>

      <div className="space-y-1" role="group" aria-label="Suspects">
        <div className="inline-flex items-center gap-1 text-[11.5px] font-semibold" style={{ color: C.textPrimary }}>
          <Search className="h-3 w-3" aria-hidden="true" />
          Who did it?
        </div>
        {c.suspects.map((s) => {
          const picked = pick?.id === s.id;
          return (
            <button
              key={s.id}
              type="button"
              disabled={diagnosed}
              onClick={() => faults.onPickSuspect(c.id, s.id)}
              className="focus-ring hover-band flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11.5px]"
              style={{ borderColor: picked ? (s.correct ? C.statusSuccess : C.statusError) : C.glassBorder, backgroundColor: C.bgElevated, color: C.textPrimary }}
            >
              {s.label}
              {picked && s.correct && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: C.statusSuccess }} aria-label="Correct" />}
              {picked && !s.correct && <XCircle className="h-3.5 w-3.5 shrink-0" style={{ color: C.statusError }} aria-label="Not this one" />}
            </button>
          );
        })}
        <p className="text-[11px]" style={{ color: C.textSecondary }} aria-live="polite">
          {pick && !pick.correct && <>Not this one. {pick.why}</>}
        </p>
      </div>

      {diagnosed && (
        <>
          <div className="space-y-1.5 rounded-xl border p-2 text-[11px]" style={raised}>
            <p style={{ color: C.textSecondary }}>{c.faultDiagnosis}</p>
            <p style={{ color: C.textPrimary }}>
              <strong>Now put it right. </strong>
              {c.recommendedFix}
            </p>
          </div>
          <ul className="space-y-1">
            {checks.map((k) => (
              <li key={k.label} className="flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-[10.5px]" style={{ borderColor: k.ok ? C.statusSuccess : C.glassBorder, backgroundColor: C.bgElevated }}>
                <span style={{ color: C.textSecondary }}>{k.label}</span>
                <strong className="shrink-0 font-mono" style={{ color: k.ok ? C.statusSuccess : C.statusError }}>
                  {k.value}
                </strong>
              </li>
            ))}
          </ul>
          {solved ? (
            <div className="flex items-center gap-1.5 rounded-xl border p-2 text-[12px] font-medium" style={{ borderColor: C.statusSuccess, color: C.statusSuccess, backgroundColor: 'rgba(22,163,74,0.08)' }}>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Case closed.
            </div>
          ) : recovered ? (
            <button
              type="button"
              onClick={() => faults.onMarkAutopsySolved(c.id)}
              className="focus-ring flex w-full items-center justify-center gap-1.5 rounded-full py-1.5 text-[12px] font-semibold"
              style={{ backgroundColor: C.statusSuccess, color: '#ffffff' }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Both products pass. Close the case
            </button>
          ) : (
            <button type="button" onClick={() => onFix(c)} className={PILL} style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
              <Wrench className="h-3 w-3" aria-hidden="true" />
              Do it for me
            </button>
          )}
        </>
      )}
    </div>
  );
}
