'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Compass,
  Eye,
  GitCompareArrows,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import autopsyCatalogJson from '@/data/flash/autopsy-cases.json';
import provenanceCatalogJson from '@/data/flash/provenance.json';
import { FailureConsequencePanel } from '@/components/arena/FailureConsequencePanel';
import { OperateSlider } from '@/components/lab/OperateSlider';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { SliderLabel } from '@/components/ui/SliderLabel';
import type { ArenaMode } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';
import { FLASH_MACHINE_BLOCK } from '@/lib/machine/blocks/flashBlock';
import { checkFlashRecovery, compareFlashRuns, FLASH_SPEC } from '@/lib/flash/compare';
import {
  FLASH_INPUT_LIMITS,
  type DemisterState,
  type FlashAutopsyCase,
  type FlashAutopsyCatalog,
  type FlashAutopsyClue,
  type FlashInput,
  type FlashProvenanceCatalog,
  type FlashResult,
} from '@/lib/flash/schema';
import { V102 } from '@/lib/flash/solver';
import { FLASH_SPECIES, SPECIES_DATA } from '@/lib/flash/thermo';
import { FlashCurveChart } from './FlashCurveChart';

export type FlashWorkbenchTab = 'operate' | 'flash' | 'separation' | 'provenance';

const autopsyCatalog = autopsyCatalogJson as FlashAutopsyCatalog;
const provenanceCatalog = provenanceCatalogJson as FlashProvenanceCatalog;
const LIM = FLASH_INPUT_LIMITS;

const SPECIES_LABEL: Record<(typeof FLASH_SPECIES)[number], string> = {
  po: 'PO',
  meoh: 'Methanol',
  h2o: 'Water',
  pg: 'PG',
};

export const DEMISTER_OPTIONS: Array<{ id: DemisterState; label: string }> = [
  { id: 'mesh', label: 'Clean' },
  { id: 'plugged', label: 'Plugged' },
  { id: 'damaged', label: 'Torn' },
  { id: 'none', label: 'Removed' },
];

export const FLASH_REGIME_LABEL: Record<FlashResult['core']['regime'], string> = {
  subcooled: 'Not flashing',
  two_phase: 'Flashing',
  all_vapour: 'All vapour',
};

export interface FlashWorkbenchProps {
  open: boolean;
  onClose: () => void;
  mode: ArenaMode;
  tab: FlashWorkbenchTab;
  onTabChange: (tab: FlashWorkbenchTab) => void;
  input: FlashInput;
  onInputChange: (next: FlashInput) => void;
  aiHighlightedFields?: Set<keyof FlashInput>;
  onResetToBaseline: () => void;
  result: FlashResult;
  baselineInput: FlashInput | null;
  baselineResult: FlashResult | null;
  onPinBaseline: () => void;
  onClearBaseline: () => void;
  focusedProvenanceId: string | null;
  onOpenProvenance: (id: string) => void;
  onAskGibbs: (prompt: string) => void;
  activeAutopsyId: string | null;
  onLoadAutopsyCase: (c: FlashAutopsyCase) => void;
  onClearAutopsyCase: () => void;
  revealedClueCount: number;
  onRevealAutopsyClue: (caseId: string, count: number) => void;
  onFocusAutopsyClue: (clue: FlashAutopsyClue) => void;
  suspectPicks: Record<string, string>;
  onPickSuspect: (caseId: string, suspectId: string) => void;
  autopsySolvedIds: string[];
  onMarkAutopsySolved: (caseId: string) => void;
  /** Guide chapters or the quiz card, shown at the top of the Operate tab in those modes. */
  modeSlot?: React.ReactNode;
}

function Kpi({ label, value, ok = true }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="truncate" style={{ color: C.textMuted }}>
        <MathText text={label} />
      </div>
      <strong style={{ color: ok ? C.textPrimary : C.statusError }}>{value}</strong>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="pt-1 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: C.textMuted }}>
      {children}
    </div>
  );
}

function StatTile({ label, value, unit, note, tone }: { label: string; value: string; unit: string; note?: string; tone?: string }) {
  return (
    <div className="rounded-xl border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
      <div className="text-[11px]" style={{ color: C.textMuted }}>
        <MathText text={label} />
      </div>
      <div className="mt-0.5 font-mono text-[18px] font-semibold leading-tight" style={{ color: tone ?? C.textPrimary }}>
        {value}
        <span className="ml-1 text-[11px] font-normal" style={{ color: C.textSecondary }}>
          {unit}
        </span>
      </div>
      {note && (
        <div className="mt-0.5 text-[10.5px] leading-snug" style={{ color: C.textSecondary }}>
          {note}
        </div>
      )}
    </div>
  );
}

function Toggle({
  on,
  onClick,
  label,
  onText,
  offText,
  bad,
  highlighted,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  onText: string;
  offText: string;
  bad: boolean;
  highlighted?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className="focus-ring flex w-full items-center justify-between rounded-full border px-3 py-1.5 text-[11.5px] font-medium"
      style={{
        borderColor: bad ? C.statusError : C.glassBorder,
        backgroundColor: bad ? 'rgba(239,68,68,0.08)' : C.bgElevated,
        color: C.textPrimary,
        outline: highlighted ? `2px solid ${C.accentPrimary}` : undefined,
      }}
    >
      <span>{label}</span>
      <strong style={{ color: bad ? C.statusError : C.textPrimary }}>{on ? onText : offText}</strong>
    </button>
  );
}

/** The flash worked by hand: K values, the split and the Rachford–Rice steps. */
function FlashHandCalc({ result }: { result: FlashResult }) {
  const core = result.core;
  const steps = core.rrTrace;
  return (
    <div className="space-y-2 rounded-[14px] border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
      <div className="text-[12px] font-semibold" style={{ color: C.textPrimary }}>
        Worked by hand at {result.actualPressureBar.toFixed(3)} bar and {core.tempC.toFixed(1)} °C
      </div>
      <EquationBlock equation="Kᵢ = γᵢ·Pᵢˢᵃᵗ(T)/P ;  Σ zᵢ(Kᵢ − 1)/(1 + β(Kᵢ − 1)) = 0" compact />
      <table className="w-full font-mono text-[10px]" style={{ color: C.textPrimary }}>
        <thead style={{ color: C.textMuted }}>
          <tr>
            <th className="text-left font-normal">Species</th>
            <th className="text-right font-normal">z</th>
            <th className="text-right font-normal">γ</th>
            <th className="text-right font-normal">K</th>
            <th className="text-right font-normal">x</th>
            <th className="text-right font-normal">y</th>
          </tr>
        </thead>
        <tbody>
          {FLASH_SPECIES.map((sp) => (
            <tr key={sp}>
              <td>{SPECIES_LABEL[sp]}</td>
              <td className="text-right">{core.z[sp].toFixed(4)}</td>
              <td className="text-right">{SPECIES_DATA[sp].gamma.toFixed(2)}</td>
              <td className="text-right">{core.k[sp] >= 0.01 ? core.k[sp].toFixed(2) : core.k[sp].toExponential(1)}</td>
              <td className="text-right">{core.x[sp].toFixed(4)}</td>
              <td className="text-right">{core.y[sp].toFixed(4)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {steps.length > 0 ? (
        <div>
          <div className="text-[11px] font-medium" style={{ color: C.textSecondary }}>
            Newton on Rachford–Rice from β = 0.5
          </div>
          <table className="mt-1 w-full font-mono text-[10px]" style={{ color: C.textPrimary }}>
            <thead style={{ color: C.textMuted }}>
              <tr>
                <th className="text-left font-normal">Step</th>
                <th className="text-right font-normal">β</th>
                <th className="text-right font-normal">f(β)</th>
                <th className="text-right font-normal">f′(β)</th>
              </tr>
            </thead>
            <tbody>
              {steps.slice(0, 8).map((s) => (
                <tr key={s.iter}>
                  <td>{s.iter}</td>
                  <td className="text-right">{s.beta.toFixed(5)}</td>
                  <td className="text-right">{s.f.toExponential(2)}</td>
                  <td className="text-right">{s.dfdBeta.toExponential(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[11px]" style={{ color: C.textSecondary }}>
          The feed is below its bubble point at this pressure, so β = 0 and there is nothing to iterate.
        </p>
      )}
      <div className="grid grid-cols-2 gap-1 font-mono text-[10px]" style={{ color: C.textPrimary }}>
        <span>β = {(core.beta * 100).toFixed(3)} mol %</span>
        <span>
          T_bub {core.bubbleTempC.toFixed(1)} °C · T_dew {core.dewTempC.toFixed(0)} °C
        </span>
        <span>Latent duty {core.latentDutyKW.toFixed(0)} kW</span>
        <span>Feed cools {result.flashCoolingC.toFixed(1)} °C</span>
      </div>
      <p className="text-[10.5px] leading-snug" style={{ color: C.textSecondary }}>
        The drum temperature is where the heat the feed gives up as it cools equals the latent heat of the vapour it
        makes. The solver finds β by bisection, which cannot miss; Newton is shown because it is what you would do by
        hand.
      </p>
    </div>
  );
}

export function FlashWorkbench({
  open,
  onClose,
  mode,
  tab,
  onTabChange,
  input,
  onInputChange,
  aiHighlightedFields,
  onResetToBaseline,
  result,
  baselineInput,
  baselineResult,
  onPinBaseline,
  onClearBaseline,
  focusedProvenanceId,
  onOpenProvenance,
  onAskGibbs,
  activeAutopsyId,
  onLoadAutopsyCase,
  onClearAutopsyCase,
  revealedClueCount,
  onRevealAutopsyClue,
  onFocusAutopsyClue,
  suspectPicks,
  onPickSuspect,
  autopsySolvedIds,
  onMarkAutopsySolved,
  modeSlot,
}: FlashWorkbenchProps) {
  const [faultsOpen, setFaultsOpen] = useState(false);
  const comparison = useMemo(() => (baselineResult ? compareFlashRuns(baselineResult, result) : null), [baselineResult, result]);
  const failureReport = useMemo(() => FLASH_MACHINE_BLOCK.evaluateFailures(result), [result]);

  if (!open) return null;

  const activeAutopsy = activeAutopsyId ? autopsyCatalog.cases.find((c) => c.id === activeAutopsyId) ?? null : null;
  const recovery = activeAutopsy ? checkFlashRecovery(activeAutopsy, result) : null;
  const pickedSuspectId = activeAutopsy ? suspectPicks[activeAutopsy.id] : undefined;
  const pickedSuspect = activeAutopsy?.suspects.find((s) => s.id === pickedSuspectId);
  const diagnosed = Boolean(pickedSuspect?.correct);

  const patch = <K extends keyof FlashInput>(key: K, val: FlashInput[K]) => onInputChange({ ...input, [key]: val });
  const hl = (k: keyof FlashInput) => aiHighlightedFields?.has(k);

  const poOk = result.poToColumnKgH <= FLASH_SPEC.maxPoToColumnKgH;
  const loadOk = result.loadFrac <= FLASH_SPEC.maxLoadFrac;
  const critical = result.warnings.filter((w) => w.severity === 'critical');
  const flashing = result.core.regime !== 'subcooled' && result.vapourKmolH > 1e-3;

  return (
    <aside
      className="glass-strong absolute inset-x-2 bottom-2 top-[94px] z-30 flex flex-col overflow-hidden rounded-[22px] sm:top-[56px] md:inset-x-auto md:bottom-3 md:right-3 md:top-[58px] md:w-[372px] xl:w-[392px]"
      aria-label="V-102 workbench"
    >
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2" style={{ borderColor: C.glassBorder }}>
        <div className="flex items-center gap-0.5 text-[11.5px] font-medium" role="tablist" aria-label="Workbench tabs">
          {(
            [
              ['operate', 'Operate'],
              ['flash', 'Flash'],
              ['separation', 'Separation'],
              ['provenance', 'Sources'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => onTabChange(id)}
              className="focus-ring rounded-full px-2 py-1 transition-colors"
              style={{
                backgroundColor: tab === id ? C.accentPrimary : 'transparent',
                color: tab === id ? C.onAccentPrimary : C.textSecondary,
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close workbench"
          className="focus-ring hover-band rounded-md border p-1"
          style={{ borderColor: C.glassBorder, color: C.textSecondary }}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div
        className="grid grid-cols-4 gap-1 border-b px-3 py-2 font-mono text-[10px]"
        style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
      >
        <Kpi label="Drum P" value={`${result.actualPressureBar.toFixed(3)} bar`} ok={input.vacuumOn} />
        <Kpi label="Drum T" value={`${result.core.tempC.toFixed(1)} °C`} />
        <Kpi label="PO → T-101" value={`${Math.round(result.poToColumnKgH)} kg/h`} ok={poOk} />
        <Kpi label="Load" value={`${(result.loadFrac * 100).toFixed(0)} %`} ok={loadOk} />
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {tab === 'operate' && (
          <>
            {modeSlot}
            {mode === 'autopsy' && (
              <div className="space-y-2 rounded-[16px] border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
                <div className="flex items-center justify-between text-[12px] font-medium">
                  <span style={{ color: C.accentPrimary }}>
                    V-102 fault cases ({autopsySolvedIds.length}/{autopsyCatalog.cases.length} solved)
                  </span>
                  {activeAutopsy && (
                    <button
                      type="button"
                      onClick={onClearAutopsyCase}
                      className="focus-ring hover-band rounded-full border px-2 py-0.5 text-[11px]"
                      style={{ borderColor: C.glassBorder, color: C.textSecondary }}
                    >
                      All cases
                    </button>
                  )}
                </div>

                {!activeAutopsy ? (
                  <div className="space-y-1.5">
                    {autopsyCatalog.cases.map((ac) => {
                      const solved = autopsySolvedIds.includes(ac.id);
                      return (
                        <button
                          key={ac.id}
                          type="button"
                          onClick={() => onLoadAutopsyCase(ac)}
                          className="focus-ring hover-band flex w-full items-start justify-between gap-2 rounded-xl border p-2.5 text-left"
                          style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}
                        >
                          <div>
                            <div
                              className="flex items-center gap-1.5 text-[12px] font-medium"
                              style={{ color: solved ? C.statusSuccess : C.statusWarning }}
                            >
                              <span>{ac.caseNumber}</span>
                              {solved && <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
                            </div>
                            <div className="text-[12.5px] font-bold" style={{ color: C.textPrimary }}>
                              {ac.title}
                            </div>
                            <div className="mt-0.5 text-[11px]" style={{ color: C.textSecondary }}>
                              {ac.symptomHeadline}
                            </div>
                          </div>
                          <ChevronRight className="mt-1 h-4 w-4 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="rounded-xl border p-2" style={{ borderColor: C.statusWarning, backgroundColor: 'rgba(245,158,11,0.08)' }}>
                      <div className="text-[12px] font-medium" style={{ color: C.statusWarning }}>
                        {activeAutopsy.caseNumber} · {activeAutopsy.title}
                      </div>
                      <p className="mt-0.5 text-[11.5px]" style={{ color: C.textPrimary }}>
                        {activeAutopsy.symptomSummary}
                      </p>
                    </div>

                    <div className="space-y-1">
                      {activeAutopsy.clues.slice(0, revealedClueCount).map((cl) => (
                        <button
                          key={cl.id}
                          type="button"
                          onClick={() => onFocusAutopsyClue(cl)}
                          className="focus-ring w-full rounded-xl border p-2 text-left"
                          style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}
                        >
                          <div className="flex items-center justify-between text-[12px] font-medium" style={{ color: C.accentPrimary }}>
                            <span>Clue · {cl.title}</span>
                            <Compass className="h-3 w-3" aria-hidden="true" />
                          </div>
                          <p className="mt-0.5 text-[11px]" style={{ color: C.textSecondary }}>
                            {cl.detail}
                          </p>
                        </button>
                      ))}
                      {revealedClueCount < activeAutopsy.clues.length && (
                        <button
                          type="button"
                          onClick={() => onRevealAutopsyClue(activeAutopsy.id, revealedClueCount + 1)}
                          className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                          style={{ borderColor: C.glassBorder, color: C.textPrimary }}
                        >
                          <Eye className="h-3 w-3" aria-hidden="true" />
                          Reveal clue ({revealedClueCount + 1}/{activeAutopsy.clues.length})
                        </button>
                      )}
                    </div>

                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1 text-[11.5px] font-semibold" style={{ color: C.textPrimary }}>
                        <Search className="h-3 w-3" aria-hidden="true" />
                        What is wrong?
                      </div>
                      {activeAutopsy.suspects.map((s) => {
                        const picked = pickedSuspectId === s.id;
                        const showWrong = picked && !s.correct;
                        const showRight = picked && s.correct;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            disabled={diagnosed}
                            onClick={() => onPickSuspect(activeAutopsy.id, s.id)}
                            className="focus-ring hover-band flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11.5px]"
                            style={{
                              borderColor: showRight ? C.statusSuccess : showWrong ? C.statusError : C.glassBorder,
                              backgroundColor: C.bgElevated,
                              color: C.textPrimary,
                            }}
                          >
                            <span>{s.label}</span>
                            {showRight && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: C.statusSuccess }} aria-label="Correct" />}
                            {showWrong && <XCircle className="h-3.5 w-3.5 shrink-0" style={{ color: C.statusError }} aria-label="Not this one" />}
                          </button>
                        );
                      })}
                      {pickedSuspect && !pickedSuspect.correct && (
                        <p className="text-[11px]" style={{ color: C.textSecondary }}>
                          Not this one. Check the clues against the instruments and the flash curve, then try again.
                        </p>
                      )}
                    </div>

                    {diagnosed && (
                      <div className="space-y-1.5 rounded-xl border p-2 text-[11px]" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
                        <div className="text-[12px] font-medium" style={{ color: C.textPrimary }}>
                          {activeAutopsy.faultLabel}
                        </div>
                        <p style={{ color: C.textSecondary }}>{activeAutopsy.faultDiagnosis}</p>
                        <p style={{ color: C.textPrimary }}>
                          <strong>Now fix it: </strong>
                          {activeAutopsy.recommendedFix}
                        </p>
                      </div>
                    )}

                    {diagnosed && recovery && (
                      <div className="space-y-1">
                        {recovery.checks.map((chk) => (
                          <div
                            key={chk.label}
                            className="flex items-center justify-between rounded-lg border px-2 py-1 font-mono text-[10px]"
                            style={{ borderColor: chk.ok ? C.statusSuccess : C.glassBorder, backgroundColor: C.bgElevated }}
                          >
                            <span style={{ color: C.textSecondary }}>{chk.label}</span>
                            <strong style={{ color: chk.ok ? C.statusSuccess : C.statusError }}>{chk.value}</strong>
                          </div>
                        ))}
                      </div>
                    )}

                    {diagnosed && recovery?.recovered && !autopsySolvedIds.includes(activeAutopsy.id) && (
                      <button
                        type="button"
                        onClick={() => onMarkAutopsySolved(activeAutopsy.id)}
                        className="focus-ring flex w-full items-center justify-center gap-1.5 rounded-full py-1.5 text-[12px] font-semibold"
                        style={{ backgroundColor: C.statusSuccess, color: '#ffffff' }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Confirm the fix
                      </button>
                    )}
                    {autopsySolvedIds.includes(activeAutopsy.id) && (
                      <div
                        className="flex items-center gap-1.5 rounded-xl border p-2 text-[12px] font-medium"
                        style={{ borderColor: C.statusSuccess, color: C.statusSuccess, backgroundColor: 'rgba(22,163,74,0.08)' }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Solved. V-102 is back in spec.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                {baselineInput ? (
                  <button
                    type="button"
                    onClick={onClearBaseline}
                    className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                    style={{ borderColor: C.accentPrimary, color: C.accentPrimary }}
                  >
                    <PinOff className="h-3 w-3" aria-hidden="true" />
                    Unpin
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onPinBaseline}
                    className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                    style={{ borderColor: C.glassBorder, color: C.textSecondary }}
                  >
                    <Pin className="h-3 w-3" aria-hidden="true" />
                    Pin baseline
                  </button>
                )}
                <button
                  type="button"
                  onClick={onResetToBaseline}
                  className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                  style={{ borderColor: C.glassBorder, color: C.textSecondary }}
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset
                </button>
              </div>
              <button
                type="button"
                onClick={() => onAskGibbs('Diagnose V-102 right now: how much PO is it stripping, how close is it to carrying liquid over, and is P-101 safe?')}
                className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Diagnose
              </button>
            </div>

            {comparison && (
              <div
                className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-[10px]"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textSecondary }}
              >
                <span className="inline-flex items-center gap-1 font-bold" style={{ color: C.accentPrimary }}>
                  <GitCompareArrows className="h-3 w-3" aria-hidden="true" />
                  vs baseline
                </span>
                <span>
                  ΔPO→T-101 {comparison.poToColumnDeltaKgH >= 0 ? '+' : ''}
                  {comparison.poToColumnDeltaKgH.toFixed(0)} kg/h · ΔMeOH {comparison.meohToVapourDeltaPts >= 0 ? '+' : ''}
                  {comparison.meohToVapourDeltaPts.toFixed(1)} pts
                </span>
              </div>
            )}

            {mode === 'lab' && (
              <FailureConsequencePanel
                unitTag="V-102"
                baselineInput={FLASH_MACHINE_BLOCK.baselineInput}
                stressPresets={FLASH_MACHINE_BLOCK.stressPresets}
                report={failureReport}
                onApplyInput={(next) => onInputChange(next)}
                onResetToBaseline={onResetToBaseline}
                onAskGibbs={onAskGibbs}
              />
            )}

            <div
              className="flex items-center justify-between rounded-xl border px-2.5 py-1.5 text-[11.5px]"
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
            >
              <span style={{ color: C.textSecondary }}>{FLASH_REGIME_LABEL[result.core.regime]}</span>
              <strong style={{ color: !flashing ? C.statusWarning : poOk ? C.statusSuccess : C.statusWarning }}>
                {flashing
                  ? `${result.vapourMolPct.toFixed(2)} mol % vapour · PO off ${result.poRecoveryPct.toFixed(0)} %`
                  : `boils at ${result.feedBubbleAtDrumC.toFixed(1)} °C here`}
              </strong>
            </div>

            <SectionTitle>Vacuum</SectionTitle>
            <div className="space-y-2.5">
              <OperateSlider
                label={<SliderLabel name="Drum pressure set point" sym="P" tag="PIC-105" />}
                value={input.drumPressureBar}
                unit="bar abs"
                min={LIM.drumPressureBar[0]}
                max={LIM.drumPressureBar[1]}
                step={0.005}
                fmt={(v) => v.toFixed(3)}
                aiHighlighted={hl('drumPressureBar')}
                onChange={(v) => patch('drumPressureBar', Number(v.toFixed(3)))}
              />
              <Toggle
                on={input.vacuumOn}
                onClick={() => patch('vacuumOn', !input.vacuumOn)}
                label="Vacuum system (E-106, VP-106)"
                onText="Running"
                offText="Tripped"
                bad={!input.vacuumOn}
                highlighted={hl('vacuumOn')}
              />
            </div>

            <SectionTitle>Feed (S-3 from E-100)</SectionTitle>
            <div className="space-y-2.5">
              <OperateSlider
                label={<SliderLabel name="Feed temperature" sym="T_f" tag="TI-300" />}
                value={input.feedTempC}
                unit="°C"
                min={LIM.feedTempC[0]}
                max={LIM.feedTempC[1]}
                step={0.5}
                fmt={(v) => v.toFixed(1)}
                aiHighlighted={hl('feedTempC')}
                onChange={(v) => patch('feedTempC', Number(v.toFixed(1)))}
              />
              <OperateSlider
                label={<SliderLabel name="Feed rate" sym="F" tag="FV-300" />}
                value={input.feedFlowKgH}
                unit="kg/h"
                min={LIM.feedFlowKgH[0]}
                max={LIM.feedFlowKgH[1]}
                step={100}
                fmt={(v) => Math.round(v).toLocaleString('en-US')}
                aiHighlighted={hl('feedFlowKgH')}
                onChange={(v) => patch('feedFlowKgH', Math.round(v))}
              />
              <OperateSlider
                label={<SliderLabel name="Unreacted PO" sym="z_PO" />}
                value={input.feedPoMolPct}
                unit="mol %"
                min={LIM.feedPoMolPct[0]}
                max={LIM.feedPoMolPct[1]}
                step={0.05}
                fmt={(v) => v.toFixed(2)}
                aiHighlighted={hl('feedPoMolPct')}
                onChange={(v) => patch('feedPoMolPct', Number(v.toFixed(2)))}
              />
            </div>

            <SectionTitle>Liquid</SectionTitle>
            <div className="space-y-2.5">
              <OperateSlider
                label={<SliderLabel name="Level set point" tag="LIC-105" />}
                value={input.levelSetPct}
                unit="%"
                min={LIM.levelSetPct[0]}
                max={LIM.levelSetPct[1]}
                step={1}
                fmt={(v) => Math.round(v).toString()}
                aiHighlighted={hl('levelSetPct')}
                onChange={(v) => patch('levelSetPct', Math.round(v))}
              />
            </div>

            <button
              type="button"
              onClick={() => setFaultsOpen((v) => !v)}
              aria-expanded={faultsOpen || mode === 'autopsy'}
              className="focus-ring flex w-full items-center justify-between pt-1 text-[11px] font-semibold uppercase tracking-[0.08em]"
              style={{ color: C.textMuted }}
            >
              <span>Internals, faults and what-ifs</span>
              <ChevronRight
                className="h-3.5 w-3.5 transition-transform"
                style={{ transform: faultsOpen || mode === 'autopsy' ? 'rotate(90deg)' : undefined }}
                aria-hidden="true"
              />
            </button>
            {(faultsOpen || mode === 'autopsy') && (
              <div className="space-y-2.5">
                <div>
                  <div className="mb-1 text-[11.5px]" style={{ color: C.textSecondary }}>
                    Mesh pad
                  </div>
                  <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Mesh pad condition">
                    {DEMISTER_OPTIONS.map((o) => {
                      const on = input.demister === o.id;
                      return (
                        <button
                          key={o.id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => patch('demister', o.id)}
                          className="focus-ring rounded-full border py-1 text-[11px] font-medium"
                          style={{
                            borderColor: on ? (o.id === 'mesh' ? C.accentPrimary : C.statusError) : C.glassBorder,
                            backgroundColor: on ? C.chipBg : C.bgElevated,
                            color: on ? (o.id === 'mesh' ? C.accentPrimary : C.statusError) : C.textPrimary,
                            outline: hl('demister') && on ? `2px solid ${C.accentPrimary}` : undefined,
                          }}
                        >
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Toggle
                  on={input.inletDevice === 'vane'}
                  onClick={() => patch('inletDevice', input.inletDevice === 'vane' ? 'none' : 'vane')}
                  label="Inlet device"
                  onText="Vane inlet"
                  offText="Bare nozzle"
                  bad={input.inletDevice !== 'vane'}
                  highlighted={hl('inletDevice')}
                />
                <OperateSlider
                  label={<SliderLabel name="Foaming tendency" sym="f" />}
                  value={input.foamingPct}
                  unit="%"
                  min={LIM.foamingPct[0]}
                  max={LIM.foamingPct[1]}
                  step={1}
                  fmt={(v) => Math.round(v).toString()}
                  aiHighlighted={hl('foamingPct')}
                  onChange={(v) => patch('foamingPct', Math.round(v))}
                />
                <OperateSlider
                  label={<SliderLabel name="Drum diameter (what-if)" sym="D" />}
                  value={input.drumDiameterM}
                  unit="m"
                  min={LIM.drumDiameterM[0]}
                  max={LIM.drumDiameterM[1]}
                  step={0.05}
                  fmt={(v) => v.toFixed(2)}
                  aiHighlighted={hl('drumDiameterM')}
                  onChange={(v) => patch('drumDiameterM', Number(v.toFixed(2)))}
                />
                {Math.abs(input.drumDiameterM - 1.2) > 0.01 && (
                  <p className="text-[10.5px] leading-snug" style={{ color: C.textSecondary }}>
                    The 3D drum stays at its built 1.2 m; the numbers use your diameter.
                  </p>
                )}
              </div>
            )}

            {result.warnings.length > 0 && (
              <div
                className="rounded-2xl border p-2.5"
                role="alert"
                style={{
                  borderColor: critical.length > 0 ? 'rgba(239,68,68,0.28)' : 'rgba(245,158,11,0.3)',
                  backgroundColor: critical.length > 0 ? 'rgba(239,68,68,0.06)' : 'rgba(245,158,11,0.07)',
                }}
              >
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: C.textPrimary }}>
                  <AlertTriangle
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: critical.length > 0 ? C.statusError : C.statusWarning }}
                    aria-hidden="true"
                  />
                  Alerts ({result.warnings.length})
                </div>
                <ul className="mt-1.5 space-y-1">
                  {result.warnings.map((w) => (
                    <li key={w.code} className="flex items-start gap-1.5 text-[11px] leading-snug" style={{ color: C.textPrimary }}>
                      <span
                        className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            w.severity === 'critical' ? C.statusError : w.severity === 'warning' ? C.statusWarning : C.textMuted,
                        }}
                        aria-hidden="true"
                      />
                      <span>
                        <span className="sr-only">{w.severity}: </span>
                        {w.message}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {tab === 'flash' && (
          <div className="space-y-2.5">
            <FlashCurveChart result={result} baselineResult={baselineResult} />
            <FlashHandCalc result={result} />
          </div>
        )}

        {tab === 'separation' && (
          <div className="space-y-2.5">
            <SectionTitle>Gravity section</SectionTitle>
            <div className="grid grid-cols-2 gap-1.5">
              <StatTile
                label="Vapour velocity"
                value={result.vapourVelocityMs.toFixed(2)}
                unit="m/s"
                note={`allowed ${result.vMaxMs.toFixed(2)} m/s (K = ${result.kSbMs.toFixed(3)})`}
              />
              <StatTile
                label="Load v / v_max"
                value={(result.loadFrac * 100).toFixed(0)}
                unit="%"
                note={`design limit ${Math.round(FLASH_SPEC.maxLoadFrac * 100)} %`}
                tone={result.loadFrac > 1 ? C.statusError : result.loadFrac > FLASH_SPEC.maxLoadFrac ? C.statusWarning : undefined}
              />
              <StatTile
                label="Smallest drum that works"
                value={result.minDiameterM.toFixed(2)}
                unit="m"
                note={`V-102 is ${input.drumDiameterM.toFixed(2)} m`}
                tone={result.minDiameterM > input.drumDiameterM ? C.statusError : undefined}
              />
              <StatTile
                label="Feed nozzle ρv²"
                value={Math.round(result.inletMomentumPa).toLocaleString('en-US')}
                unit="Pa"
                note={`limit ${result.inletMomentumLimitPa.toLocaleString('en-US')} Pa with ${input.inletDevice === 'vane' ? 'the vane inlet' : 'a bare nozzle'}`}
                tone={result.inletMomentumPa > result.inletMomentumLimitPa ? C.statusWarning : undefined}
              />
            </div>

            <SectionTitle>Mist elimination</SectionTitle>
            <div className="grid grid-cols-2 gap-1.5">
              <StatTile label="Droplets lifted" value={result.entrainedKgH.toFixed(1)} unit="kg/h" note={`froth top ${result.frothTopM.toFixed(2)} m above BTL`} />
              <StatTile
                label="Mesh pad catches"
                value={(result.demisterEfficiency * 100).toFixed(1)}
                unit="%"
                note={`ΔP ${result.meshDpMbar.toFixed(2)} mbar`}
                tone={result.demisterEfficiency < 0.9 ? C.statusWarning : undefined}
              />
              <StatTile
                label="Carry-over to S-6"
                value={result.carryOverKgH.toFixed(2)}
                unit="kg/h"
                note={`limit ${FLASH_SPEC.maxCarryOverKgH} kg/h`}
                tone={result.carryOverKgH > FLASH_SPEC.maxCarryOverKgH ? C.statusError : undefined}
              />
              <StatTile label="PG lost overhead" value={result.pgLossKgH.toFixed(2)} unit="kg/h" note="as vapour and as droplets" />
            </div>

            <SectionTitle>Liquid and P-101</SectionTitle>
            <div className="grid grid-cols-2 gap-1.5">
              <StatTile
                label="Residence time"
                value={Number.isFinite(result.residenceMin) ? result.residenceMin.toFixed(1) : '—'}
                unit="min"
                note={`${result.liquidHoldupM3.toFixed(2)} m³ held at ${result.levelPct.toFixed(0)} %`}
                tone={result.residenceMin < FLASH_SPEC.minResidenceMin ? C.statusWarning : undefined}
              />
              <StatTile
                label="Surge to LAH, outlet shut"
                value={Number.isFinite(result.surgeToHighMin) ? result.surgeToHighMin.toFixed(1) : '—'}
                unit="min"
                note={`LAH at ${V102.alarms.lah} %, LAL at ${V102.alarms.lal} %`}
              />
              <StatTile
                label="P-101 NPSHa / NPSHr"
                value={result.npshMarginRatio.toFixed(2)}
                unit="×"
                note={`${result.npshaM.toFixed(2)} m over ${result.npshrM.toFixed(2)} m`}
                tone={result.npshMarginRatio < FLASH_SPEC.minNpshMarginRatio ? C.statusError : undefined}
              />
              <StatTile
                label="Valves"
                value={`${Math.round(result.pv105OpeningPct)} / ${Math.round(result.lv105OpeningPct)}`}
                unit="% open"
                note="PV-105 / LV-105"
                tone={result.pv105OpeningPct >= 99 ? C.statusWarning : undefined}
              />
            </div>

            {comparison && (
              <div className="rounded-xl border p-2.5 font-mono text-[10.5px]" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textPrimary }}>
                <div className="mb-1 inline-flex items-center gap-1 font-sans text-[12px] font-semibold" style={{ color: C.accentPrimary }}>
                  <GitCompareArrows className="h-3 w-3" aria-hidden="true" />
                  Against your pinned baseline
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <span>
                    PO → T-101 {comparison.poToColumnDeltaKgH >= 0 ? '+' : ''}
                    {comparison.poToColumnDeltaKgH.toFixed(0)} kg/h
                  </span>
                  <span>
                    Vapour {comparison.vapourDeltaKgH >= 0 ? '+' : ''}
                    {comparison.vapourDeltaKgH.toFixed(0)} kg/h
                  </span>
                  <span>
                    Load {comparison.loadDeltaPts >= 0 ? '+' : ''}
                    {comparison.loadDeltaPts.toFixed(0)} pts
                  </span>
                  <span>
                    Carry-over {comparison.carryOverDeltaKgH >= 0 ? '+' : ''}
                    {comparison.carryOverDeltaKgH.toFixed(1)} kg/h
                  </span>
                </div>
              </div>
            )}

            <p className="px-1 text-[11px] leading-relaxed" style={{ color: C.textSecondary }}>
              Gravity settles the big drops, the vane inlet keeps the feed from making fine mist, and the mesh pad
              catches what is left. Each has a limit; the drum is only as good as the first one you exceed.
            </p>
          </div>
        )}

        {tab === 'provenance' && (
          <div className="space-y-3">
            <div className="rounded-xl border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
              <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: C.statusWarning }}>
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                Model boundaries
              </div>
              <ul className="mt-1.5 space-y-1 text-[11px]" style={{ color: C.textSecondary }}>
                {provenanceCatalog.modelBoundaries.map((b, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span style={{ color: C.textMuted }}>•</span>
                    <span>
                      <MathText text={b} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              {provenanceCatalog.entries.map((entry) => {
                const focused = focusedProvenanceId === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onOpenProvenance(entry.id)}
                    className="focus-ring w-full rounded-xl border p-2.5 text-left"
                    style={{ borderColor: focused ? C.accentPrimary : C.glassBorder, backgroundColor: focused ? C.bgElevated : C.bgBase }}
                  >
                    <span
                      className="rounded-full border px-2 py-0.5 text-[11px] uppercase tracking-[0.06em]"
                      style={{ borderColor: C.glassBorder, color: C.accentPrimary }}
                    >
                      {entry.category}
                    </span>
                    <div className="mt-1 text-[12px] font-bold" style={{ color: C.textPrimary }}>
                      {entry.label}
                    </div>
                    <EquationBlock equation={entry.equation} compact className="mt-1.5" />
                    <p className="mt-1.5 text-[11px]" style={{ color: C.textSecondary }}>
                      <MathText text={entry.scope} />
                    </p>
                    <p className="mt-0.5 font-mono text-[9.5px]" style={{ color: C.textMuted }}>
                      {entry.citation}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div
        className="flex items-center justify-between border-t px-3 py-1.5 font-mono text-[9.5px]"
        style={{ borderColor: C.glassBorder, color: C.textMuted }}
      >
        <span className="inline-flex items-center gap-1">
          <Wrench className="h-3 w-3" aria-hidden="true" />
          V-102 · 1.2 × 3.0 m T/T
        </span>
        <span>Full vacuum · 1.8 m skirt</span>
      </div>
    </aside>
  );
}
