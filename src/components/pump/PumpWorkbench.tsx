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
import autopsyCatalogJson from '@/data/pump/autopsy-cases.json';
import provenanceCatalogJson from '@/data/pump/provenance.json';
import { FailureConsequencePanel } from '@/components/arena/FailureConsequencePanel';
import { OperateSlider } from '@/components/lab/OperateSlider';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { SliderLabel } from '@/components/ui/SliderLabel';
import type { ArenaMode } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';
import { PUMP_MACHINE_BLOCK } from '@/lib/machine/blocks/pumpBlock';
import {
  checkPumpRecovery,
  comparePumpRuns,
  PUMP_SPEC_MAX_VIBRATION,
  PUMP_SPEC_MIN_FLOW,
  PUMP_SPEC_MIN_NPSH_RATIO,
} from '@/lib/pump/compare';
import type {
  PumpAutopsyCase,
  PumpAutopsyCatalog,
  PumpAutopsyClue,
  PumpInput,
  PumpProvenanceCatalog,
  PumpRegion,
  PumpResult,
} from '@/lib/pump/schema';
import {
  PUMP_D_MAX_MM,
  PUMP_D_MIN_MM,
  PUMP_SPEED_MAX_RPM,
  PUMP_SPEED_MIN_RPM,
} from '@/lib/pump/solver';
import { PumpCurveChart } from './PumpCurveChart';

export type PumpWorkbenchTab = 'operate' | 'curves' | 'energy' | 'provenance';

const autopsyCatalog = autopsyCatalogJson as PumpAutopsyCatalog;
const provenanceCatalog = provenanceCatalogJson as PumpProvenanceCatalog;

export const PUMP_REGION_LABEL: Record<PumpRegion, string> = {
  no_flow: 'No flow',
  deadhead: 'Deadheaded',
  below_mcsf: 'Below minimum flow',
  recirculation: 'Suction recirculation',
  aor_low: 'Allowable, low side',
  por: 'Preferred range',
  aor_high: 'Allowable, high side',
  runout: 'Runout',
};

export interface PumpWorkbenchProps {
  open: boolean;
  onClose: () => void;
  mode: ArenaMode;
  tab: PumpWorkbenchTab;
  onTabChange: (tab: PumpWorkbenchTab) => void;
  input: PumpInput;
  onInputChange: (next: PumpInput) => void;
  aiHighlightedFields?: Set<keyof PumpInput>;
  onResetToBaseline: () => void;
  result: PumpResult;
  baselineInput: PumpInput | null;
  baselineResult: PumpResult | null;
  onPinBaseline: () => void;
  onClearBaseline: () => void;
  focusedProvenanceId: string | null;
  onOpenProvenance: (id: string) => void;
  onAskGibbs: (prompt: string) => void;
  activeAutopsyId: string | null;
  onLoadAutopsyCase: (c: PumpAutopsyCase) => void;
  onClearAutopsyCase: () => void;
  revealedClueCount: number;
  onRevealAutopsyClue: (caseId: string, count: number) => void;
  onFocusAutopsyClue: (clue: PumpAutopsyClue) => void;
  suspectPicks: Record<string, string>;
  onPickSuspect: (caseId: string, suspectId: string) => void;
  autopsySolvedIds: string[];
  onMarkAutopsySolved: (caseId: string) => void;
  /** Guide chapters or the quiz card, shown at the top of the Operate tab in those modes. */
  modeSlot?: React.ReactNode;
}

function Kpi({ label, value, ok = true, tone }: { label: string; value: string; ok?: boolean; tone?: string }) {
  return (
    <div className="min-w-0">
      <div className="truncate" style={{ color: C.textMuted }}>
        <MathText text={label} />
      </div>
      <strong style={{ color: tone ?? (ok ? C.textPrimary : C.statusError) }}>{value}</strong>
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
        {label}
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

export function PumpWorkbench({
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
}: PumpWorkbenchProps) {
  const [faultsOpen, setFaultsOpen] = useState(false);
  const comparison = useMemo(
    () => (baselineResult ? comparePumpRuns(baselineResult, result) : null),
    [baselineResult, result],
  );
  const failureReport = useMemo(
    () => PUMP_MACHINE_BLOCK.evaluateFailures(result),
    [result],
  );

  if (!open) return null;

  const activeAutopsy = activeAutopsyId ? autopsyCatalog.cases.find((c) => c.id === activeAutopsyId) ?? null : null;
  const recovery = activeAutopsy ? checkPumpRecovery(activeAutopsy, result) : null;
  const pickedSuspectId = activeAutopsy ? suspectPicks[activeAutopsy.id] : undefined;
  const pickedSuspect = activeAutopsy?.suspects.find((s) => s.id === pickedSuspectId);
  const diagnosed = Boolean(pickedSuspect?.correct);

  const patch = <K extends keyof PumpInput>(key: K, val: PumpInput[K]) => onInputChange({ ...input, [key]: val });
  const hl = (k: keyof PumpInput) => aiHighlightedFields?.has(k);

  const flowOk = result.flowM3h >= PUMP_SPEC_MIN_FLOW;
  const npshOk = result.npshMarginRatio >= PUMP_SPEC_MIN_NPSH_RATIO;
  const vibOk = result.vibrationMmS < PUMP_SPEC_MAX_VIBRATION;
  const critical = result.warnings.filter((w) => w.severity === 'critical');

  return (
    <aside
      className="glass-strong absolute inset-x-2 bottom-2 top-[94px] z-30 flex flex-col overflow-hidden rounded-[22px] sm:top-[56px] md:inset-x-auto md:bottom-3 md:right-3 md:top-[58px] md:w-[372px] xl:w-[392px]"
      aria-label="P-100 workbench"
    >
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2" style={{ borderColor: C.glassBorder }}>
        <div className="flex items-center gap-0.5 text-[11.5px] font-medium" role="tablist" aria-label="Workbench tabs">
          {(
            [
              ['operate', 'Operate'],
              ['curves', 'Curves'],
              ['energy', 'Energy'],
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
        <Kpi label="Flow" value={`${result.flowM3h.toFixed(1)} m³/h`} ok={flowOk} />
        <Kpi label="Head" value={`${result.headM.toFixed(1)} m`} />
        <Kpi label="NPSHa/r" value={`${result.npshMarginRatio.toFixed(2)}×`} ok={npshOk} />
        <Kpi label="Vibration" value={`${result.vibrationMmS.toFixed(1)} mm/s`} ok={vibOk} />
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {tab === 'operate' && (
          <>
            {modeSlot}
            {mode === 'autopsy' && (
              <div className="space-y-2 rounded-[16px] border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
                <div className="flex items-center justify-between text-[12px] font-medium">
                  <span style={{ color: C.accentPrimary }}>
                    P-100 fault cases ({autopsySolvedIds.length}/{autopsyCatalog.cases.length} solved)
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
                          Not this one. Check the clues against the gauges and the curves, then try again.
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
                        Solved. P-100 is back in spec.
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
                onClick={() => onAskGibbs('Diagnose P-100 right now: where is it on its curve, how is the NPSH margin, and is anything wasting energy?')}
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
                  ΔQ {comparison.flowDeltaM3h >= 0 ? '+' : ''}
                  {comparison.flowDeltaM3h.toFixed(1)} m³/h · ΔP {comparison.electricalDeltaKW >= 0 ? '+' : ''}
                  {comparison.electricalDeltaKW.toFixed(2)} kW
                </span>
              </div>
            )}

            {mode === 'lab' && (
              <FailureConsequencePanel
                unitTag="P-100"
                baselineInput={PUMP_MACHINE_BLOCK.baselineInput}
                stressPresets={PUMP_MACHINE_BLOCK.stressPresets}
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
              <span style={{ color: C.textSecondary }}>Operating region</span>
              <strong style={{ color: result.region === 'por' ? C.statusSuccess : result.region === 'aor_low' || result.region === 'aor_high' ? C.statusWarning : C.statusError }}>
                {PUMP_REGION_LABEL[result.region]} · {(result.bepRatio * 100).toFixed(0)}% of BEP
              </strong>
            </div>

            <SectionTitle>Drive and valves</SectionTitle>
            <div className="space-y-2.5">
              <OperateSlider
                label={<SliderLabel name="Pump speed" sym="N" tag="VFD-100" />}
                value={input.speedRpm}
                unit="rpm"
                min={PUMP_SPEED_MIN_RPM}
                max={PUMP_SPEED_MAX_RPM}
                step={10}
                fmt={(v) => Math.round(v).toString()}
                aiHighlighted={hl('speedRpm')}
                onChange={(v) => patch('speedRpm', Math.round(v))}
              />
              <OperateSlider
                label={<SliderLabel name="Discharge valve" tag="FV-100" />}
                value={input.valveOpeningPct}
                unit="% open"
                min={0}
                max={100}
                step={1}
                fmt={(v) => Math.round(v).toString()}
                aiHighlighted={hl('valveOpeningPct')}
                onChange={(v) => patch('valveOpeningPct', Math.round(v))}
              />
              <OperateSlider
                label={<SliderLabel name="Impeller diameter" sym="D_2" />}
                value={input.impellerDiaMm}
                unit="mm"
                min={PUMP_D_MIN_MM}
                max={PUMP_D_MAX_MM}
                step={1}
                fmt={(v) => Math.round(v).toString()}
                aiHighlighted={hl('impellerDiaMm')}
                onChange={(v) => patch('impellerDiaMm', Math.round(v))}
              />
              <div className="grid grid-cols-2 gap-1.5">
                {([1, 2] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => patch('pumpsRunning', n)}
                    className="focus-ring rounded-full border py-1 text-[11.5px] font-medium"
                    style={{
                      borderColor: input.pumpsRunning === n ? C.accentPrimary : C.glassBorder,
                      backgroundColor: input.pumpsRunning === n ? C.chipBg : C.bgElevated,
                      color: input.pumpsRunning === n ? C.accentPrimary : C.textPrimary,
                      outline: hl('pumpsRunning') ? `2px solid ${C.accentPrimary}` : undefined,
                    }}
                    aria-pressed={input.pumpsRunning === n}
                  >
                    {n === 1 ? 'P-100A only' : 'A + B in parallel'}
                  </button>
                ))}
              </div>
            </div>

            <SectionTitle>Suction side</SectionTitle>
            <div className="space-y-2.5">
              <OperateSlider
                label={<SliderLabel name="Tank level above pump" sym="z_s" tag="LI-100" />}
                value={input.tankLevelM}
                unit="m"
                min={-4}
                max={8}
                step={0.1}
                fmt={(v) => v.toFixed(1)}
                aiHighlighted={hl('tankLevelM')}
                onChange={(v) => patch('tankLevelM', Number(v.toFixed(1)))}
              />
              <OperateSlider
                label={<SliderLabel name="Liquid temperature" sym="T" />}
                value={input.liquidTempC}
                unit="°C"
                min={5}
                max={95}
                step={1}
                fmt={(v) => Math.round(v).toString()}
                aiHighlighted={hl('liquidTempC')}
                onChange={(v) => patch('liquidTempC', Math.round(v))}
              />
              <OperateSlider
                label={<SliderLabel name="Tank pressure" sym="p_tank" tag="kPa abs" />}
                value={input.tankPressureKPa}
                unit="kPa"
                min={40}
                max={300}
                step={1}
                fmt={(v) => Math.round(v).toString()}
                aiHighlighted={hl('tankPressureKPa')}
                onChange={(v) => patch('tankPressureKPa', Math.round(v))}
              />
              <OperateSlider
                label={<SliderLabel name="Suction valve" tag="HV-101" />}
                value={input.suctionValveOpeningPct}
                unit="% open"
                min={2}
                max={100}
                step={1}
                fmt={(v) => Math.round(v).toString()}
                aiHighlighted={hl('suctionValveOpeningPct')}
                onChange={(v) => patch('suctionValveOpeningPct', Math.round(v))}
              />
            </div>

            <SectionTitle>Destination</SectionTitle>
            <div className="space-y-2.5">
              <OperateSlider
                label={<SliderLabel name="R-100 pressure" sym="p_d" />}
                value={input.destPressureBarG}
                unit="barg"
                min={0}
                max={4}
                step={0.1}
                fmt={(v) => v.toFixed(1)}
                aiHighlighted={hl('destPressureBarG')}
                onChange={(v) => patch('destPressureBarG', Number(v.toFixed(1)))}
              />
              <OperateSlider
                label={<SliderLabel name="Static lift to R-100" sym="Δz" />}
                value={input.staticLiftM}
                unit="m"
                min={0}
                max={25}
                step={0.5}
                fmt={(v) => v.toFixed(1)}
                aiHighlighted={hl('staticLiftM')}
                onChange={(v) => patch('staticLiftM', Number(v.toFixed(1)))}
              />
            </div>

            <button
              type="button"
              onClick={() => setFaultsOpen((v) => !v)}
              aria-expanded={faultsOpen || mode === 'autopsy'}
              className="focus-ring flex w-full items-center justify-between pt-1 text-[11px] font-semibold uppercase tracking-[0.08em]"
              style={{ color: C.textMuted }}
            >
              <span>Faults to try</span>
              <ChevronRight
                className="h-3.5 w-3.5 transition-transform"
                style={{ transform: faultsOpen || mode === 'autopsy' ? 'rotate(90deg)' : undefined }}
                aria-hidden="true"
              />
            </button>
            {(faultsOpen || mode === 'autopsy') && (
              <div className="space-y-2.5">
                <OperateSlider
                  label={<SliderLabel name="Strainer blocked" tag="Y-100" />}
                  value={input.strainerBlockagePct}
                  unit="%"
                  min={0}
                  max={97}
                  step={1}
                  fmt={(v) => Math.round(v).toString()}
                  aiHighlighted={hl('strainerBlockagePct')}
                  onChange={(v) => patch('strainerBlockagePct', Math.round(v))}
                />
                <OperateSlider
                  label={<SliderLabel name="Wear-ring clearance" sym="c" />}
                  value={input.wearRingClearanceMm}
                  unit="mm"
                  min={0.3}
                  max={1.5}
                  step={0.05}
                  fmt={(v) => v.toFixed(2)}
                  aiHighlighted={hl('wearRingClearanceMm')}
                  onChange={(v) => patch('wearRingClearanceMm', Number(v.toFixed(2)))}
                />
                <OperateSlider
                  label={<SliderLabel name="Entrained gas" sym="α" />}
                  value={input.gasVolPct}
                  unit="% vol"
                  min={0}
                  max={12}
                  step={0.5}
                  fmt={(v) => v.toFixed(1)}
                  aiHighlighted={hl('gasVolPct')}
                  onChange={(v) => patch('gasVolPct', Number(v.toFixed(1)))}
                />
                <button
                  type="button"
                  onClick={() => patch('reverseRotation', !input.reverseRotation)}
                  aria-pressed={input.reverseRotation}
                  className="focus-ring flex w-full items-center justify-between rounded-full border px-3 py-1.5 text-[11.5px] font-medium"
                  style={{
                    borderColor: input.reverseRotation ? C.statusError : C.glassBorder,
                    backgroundColor: input.reverseRotation ? 'rgba(239,68,68,0.08)' : C.bgElevated,
                    color: C.textPrimary,
                    outline: hl('reverseRotation') ? `2px solid ${C.accentPrimary}` : undefined,
                  }}
                >
                  <span>Motor wiring</span>
                  <strong style={{ color: input.reverseRotation ? C.statusError : C.textPrimary }}>
                    {input.reverseRotation ? 'Two phases swapped: runs backwards' : 'Correct: runs forwards'}
                  </strong>
                </button>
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

        {tab === 'curves' && <PumpCurveChart result={result} baselineResult={baselineResult} />}

        {tab === 'energy' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              <StatTile label="Electrical input" value={result.electricalPowerKW.toFixed(2)} unit="kW" note={`${result.motorCurrentA.toFixed(1)} A at 400 V`} />
              <StatTile
                label="Motor load"
                value={result.motorLoadPct.toFixed(0)}
                unit="%"
                note={`of ${result.motorRatedKW} kW rating`}
                tone={result.motorLoadPct > 100 ? C.statusError : undefined}
              />
              <StatTile label="Pump efficiency" value={result.efficiencyPct.toFixed(1)} unit="%" note={`Motor ${result.motorEfficiencyPct.toFixed(1)}%`} />
              <StatTile label="Useful power" value={result.hydraulicPowerKW.toFixed(2)} unit="kW" note="ρ·g·Q·H, what reaches the liquid" />
              <StatTile
                label="Burnt in FV-100"
                value={result.valveLossKW.toFixed(2)}
                unit="kW"
                note={`${result.valveDpBar.toFixed(2)} bar dropped across the valve`}
                tone={result.valveLossKW > 1 ? C.statusWarning : undefined}
              />
              <StatTile
                label="Per year (8000 h)"
                value={result.annualEnergyMWh.toFixed(1)}
                unit="MWh"
                note={`about $${Math.round(result.annualCostUsd).toLocaleString('en-US')} at $0.12/kWh`}
              />
            </div>

            {result.vfdAlternative && (
              <div className="rounded-xl border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
                <div className="text-[12px] font-semibold" style={{ color: C.textPrimary }}>
                  Same flow, valve wide open, slower pump
                </div>
                {result.vfdAlternative.feasible ? (
                  <>
                    <p className="mt-1 text-[11.5px] leading-relaxed" style={{ color: C.textSecondary }}>
                      Open FV-100 fully and run the VFD at{' '}
                      <strong style={{ color: C.textPrimary }}>{Math.round(result.vfdAlternative.speedRpm)} rpm</strong> to deliver{' '}
                      {result.flowM3h.toFixed(1)} m³/h for{' '}
                      <strong style={{ color: C.textPrimary }}>{result.vfdAlternative.electricalPowerKW.toFixed(2)} kW</strong>, saving{' '}
                      <strong style={{ color: C.statusSuccess }}>{result.vfdAlternative.savingKW.toFixed(2)} kW</strong>.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onInputChange({ ...input, valveOpeningPct: 100, speedRpm: Math.round(result.vfdAlternative!.speedRpm) })
                      }
                      className="focus-ring hover-band mt-2 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                      style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}
                    >
                      Try it
                    </button>
                  </>
                ) : (
                  <p className="mt-1 text-[11.5px]" style={{ color: C.textSecondary }}>
                    Not possible here: even at full speed with FV-100 wide open the pump cannot deliver more than this.
                  </p>
                )}
              </div>
            )}

            {comparison && (
              <div className="rounded-xl border p-2.5 font-mono text-[10.5px]" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textPrimary }}>
                <div className="mb-1 inline-flex items-center gap-1 font-sans text-[12px] font-semibold" style={{ color: C.accentPrimary }}>
                  <GitCompareArrows className="h-3 w-3" aria-hidden="true" />
                  Against your pinned baseline
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <span>
                    Power {comparison.electricalDeltaKW >= 0 ? '+' : ''}
                    {comparison.electricalDeltaKW.toFixed(2)} kW ({comparison.electricalDeltaPct >= 0 ? '+' : ''}
                    {comparison.electricalDeltaPct.toFixed(0)}%)
                  </span>
                  <span>
                    Cost {comparison.annualCostDeltaUsd >= 0 ? '+' : '−'}${Math.abs(Math.round(comparison.annualCostDeltaUsd)).toLocaleString('en-US')}/yr
                  </span>
                  <span>
                    Flow {comparison.flowDeltaM3h >= 0 ? '+' : ''}
                    {comparison.flowDeltaM3h.toFixed(1)} m³/h
                  </span>
                  <span>
                    η {comparison.efficiencyDeltaPts >= 0 ? '+' : ''}
                    {comparison.efficiencyDeltaPts.toFixed(1)} pts
                  </span>
                </div>
              </div>
            )}

            <p className="px-1 text-[11px] leading-relaxed" style={{ color: C.textSecondary }}>
              Pump power falls roughly with the cube of speed, so slowing the pump is far cheaper than burning the extra
              pressure in a valve. Pin a baseline, then try both ways.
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
          P-100A/B · ISO 2858 40-200
        </span>
        <span>7.5 kW · 2950 rpm · Ø209</span>
      </div>
    </aside>
  );
}
