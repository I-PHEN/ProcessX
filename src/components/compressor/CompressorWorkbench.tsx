'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight, Pin, PinOff, RotateCcw, ShieldAlert, Sparkles, X } from 'lucide-react';
import { FailureConsequencePanel } from '@/components/arena/FailureConsequencePanel';
import type { WorkbenchControls } from '@/components/arena/MachineLab';
import { CompressorMapChart } from './CompressorMapChart';
import { OperateSlider } from '@/components/lab/OperateSlider';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { SliderLabel } from '@/components/ui/SliderLabel';
import provenanceJson from '@/data/compressor/provenance.json';
import { COMPRESSOR_INPUT_LIMITS as LIM, type CompressorInput, type CompressorNumericKey, type CompressorProvenanceCatalog, type CompressorResult } from '@/lib/compressor/schema';
import { K101 } from '@/lib/compressor/solver';
import { C } from '@/lib/design/tokens';
import { COMPRESSOR_MACHINE_BLOCK } from '@/lib/machine/blocks/compressorBlock';

export type CompressorWorkbenchTab = 'operate' | 'map' | 'provenance';
const provenance = provenanceJson as CompressorProvenanceCatalog;
const TABS: ReadonlyArray<readonly [CompressorWorkbenchTab, string]> = [['operate', 'Operate'], ['map', 'Cliff & Wall'], ['provenance', 'Sources']];
const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

export type CompressorWorkbenchProps = WorkbenchControls<CompressorInput, CompressorResult, CompressorWorkbenchTab>;

function Kpi({ label, value, ok = true }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="truncate" style={{ color: C.textMuted }}>{label}</div>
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

function Toggle({ label, text, bad, highlighted, onClick }: { label: string; text: string; bad: boolean; highlighted?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={bad}
      className="focus-ring flex w-full items-center justify-between rounded-full border px-3 py-1.5 text-[11.5px] font-medium"
      style={{
        borderColor: bad ? C.statusError : C.glassBorder,
        backgroundColor: bad ? 'rgba(239,68,68,0.08)' : C.bgElevated,
        color: C.textPrimary,
        outline: highlighted ? `2px solid ${C.accentPrimary}` : undefined,
      }}
    >
      <span>{label}</span>
      <strong style={{ color: bad ? C.statusError : C.textPrimary }}>{text}</strong>
    </button>
  );
}

export function CompressorWorkbench(props: CompressorWorkbenchProps) {
  const {
    open, onClose, mode, tab, onTabChange, input, onInputChange, highlighted, onResetToBaseline, result, baselineResult,
    onPinBaseline, onClearBaseline, focusedProvenanceId, onOpenProvenance, onAskGibbs, modeSlot,
  } = props;
  const [faultsOpen, setFaultsOpen] = useState(false);
  const report = useMemo(() => COMPRESSOR_MACHINE_BLOCK.evaluateFailures(result), [result]);
  if (!open) return null;

  const patch = (p: Partial<CompressorInput>) => onInputChange({ ...input, ...p });
  const slider = (key: CompressorNumericKey, name: string, unit: string, step: number, digits: number, tag?: string, disabled = false) => (
    <OperateSlider
      label={<SliderLabel name={name} tag={tag} />}
      ariaLabel={name}
      value={input[key]}
      unit={unit}
      min={LIM[key][0]}
      max={LIM[key][1]}
      step={step}
      fmt={(v) => (digits === 0 ? n0(v) : v.toFixed(digits))}
      aiHighlighted={highlighted.has(key)}
      disabled={disabled}
      onChange={(v) => patch({ [key]: Number(v.toFixed(digits)) })}
    />
  );
  const critical = result.warnings.some((w) => w.severity === 'critical');
  const byHand = input.recycleMode === 'manual';
  const mending = mode === 'autopsy';
  const showFaults = faultsOpen || mending;
  const pill = 'focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium';

  return (
    <aside
      className="glass-strong absolute inset-x-2 bottom-2 top-[94px] z-30 flex flex-col overflow-hidden rounded-[22px] sm:top-[56px] md:inset-x-auto md:bottom-3 md:right-3 md:top-[58px] md:w-[372px] xl:w-[392px]"
      aria-label="K-101 workbench"
    >
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2" style={{ borderColor: C.glassBorder }}>
        <div className="flex items-center gap-0.5 text-[11.5px] font-medium" role="tablist" aria-label="Workbench tabs">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => onTabChange(id)}
              className="focus-ring rounded-full px-2.5 py-1 transition-colors"
              style={{ backgroundColor: tab === id ? C.accentPrimary : 'transparent', color: tab === id ? C.onAccentPrimary : C.textSecondary }}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} aria-label="Close workbench" className="focus-ring hover-band rounded-md border p-1" style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-4 gap-1 border-b px-3 py-2 font-mono text-[10px]" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
        <Kpi label="Delivered" value={`${n0(result.deliveredTph)} t/h`} ok={result.deliveredTph > 1} />
        <Kpi label="Pressure" value={`${result.dischargeBar.toFixed(1)} bar`} ok={!result.surge && !result.trip} />
        <Kpi label="Room" value={result.surge ? 'surging' : `${result.roomPct.toFixed(0)} %`} ok={result.roomPct >= K101.controlRoomPct - 0.5} />
        <Kpi label="Motor" value={`${result.motorLoadPct.toFixed(0)} %`} ok={result.trip === null && result.motorLoadPct <= 100} />
      </div>

      {/* On a phone the part sheet slides over the bottom of a lesson: leave room to scroll clear of it. */}
      <div className={`min-h-0 flex-1 space-y-3 overflow-y-auto p-3 ${mode === 'lab' ? '' : 'pb-[34dvh] md:pb-3'}`}>
        {tab === 'operate' && (
          <>
            {modeSlot}
            {!mending && (
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex gap-1.5">
                  <button type="button" onClick={baselineResult ? onClearBaseline : onPinBaseline} className={pill} style={{ borderColor: baselineResult ? C.accentPrimary : C.glassBorder, color: baselineResult ? C.accentPrimary : C.textSecondary }}>
                    {baselineResult ? <PinOff className="h-3 w-3" aria-hidden="true" /> : <Pin className="h-3 w-3" aria-hidden="true" />}
                    {baselineResult ? 'Unpin' : 'Pin baseline'}
                  </button>
                  <button type="button" onClick={onResetToBaseline} className={pill} style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
                    <RotateCcw className="h-3 w-3" aria-hidden="true" /> Reset
                  </button>
                </div>
                <button type="button" onClick={() => onAskGibbs('Diagnose the compressor right now: how close is it to surge, and is any power wasted?')} className={pill} style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}>
                  <Sparkles className="h-3 w-3" aria-hidden="true" /> Diagnose
                </button>
              </div>
            )}

            {mode === 'lab' && (
              <FailureConsequencePanel
                unitTag="K-101"
                baselineInput={COMPRESSOR_MACHINE_BLOCK.baselineInput}
                stressPresets={COMPRESSOR_MACHINE_BLOCK.stressPresets}
                report={report}
                onApplyInput={onInputChange}
                onResetToBaseline={onResetToBaseline}
                onAskGibbs={onAskGibbs}
              />
            )}

            <SectionTitle>Machine</SectionTitle>
            <div className="space-y-2.5">
              {slider('speedRpm', 'Shaft speed', 'rpm', 50, 0, 'KM-101')}
              {slider('valvePct', 'Outlet valve', '% open', 1, 0, 'PV-101')}
              <Toggle label="Recycle valve" text={byHand ? 'By hand' : 'Automatic'} bad={byHand} highlighted={highlighted.has('recycleMode')} onClick={() => patch({ recycleMode: byHand ? 'auto' : 'manual' })} />
              {byHand && slider('recycleManualPct', 'Recycle valve opening', '%', 1, 0, 'FV-101')}
            </div>

            <SectionTitle>Pipeline and supply</SectionTitle>
            <div className="space-y-2.5">
              {slider('linePressureBar', 'Pipeline pressure', 'bar', 0.5, 1)}
              {slider('suctionPressureBar', 'Supply pressure', 'bar', 0.5, 1)}
            </div>

            <SectionTitle>The gas</SectionTitle>
            <div className="space-y-2.5">
              {slider('suctionTempC', 'Gas temperature', '°C', 1, 0)}
              {slider('heaviesPct', 'Ethane and propane', '%', 1, 0, 'AT-101')}
              {slider('hydrogenPct', 'Hydrogen blended in', '%', 1, 0, 'AT-101')}
            </div>

            <button type="button" onClick={() => setFaultsOpen((v) => !v)} aria-expanded={showFaults} className="focus-ring flex w-full items-center justify-between pt-1 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: C.textMuted }}>
              <span>Faults</span>
              <ChevronRight className="h-3.5 w-3.5 transition-transform" style={{ transform: showFaults ? 'rotate(90deg)' : undefined }} aria-hidden="true" />
            </button>
            {showFaults && (
              <div className="space-y-2.5">
                {slider('strainerPct', 'Strainer blocked', '%', 1, 0, 'ST-101')}
                {slider('foulingPct', 'Dirt on the wheels', '%', 5, 0)}
              </div>
            )}

            {mode !== 'quiz' && result.warnings.length > 0 && (
              <div className="rounded-2xl border p-2.5" role="alert" style={{ borderColor: critical ? 'rgba(239,68,68,0.28)' : 'rgba(245,158,11,0.3)', backgroundColor: critical ? 'rgba(239,68,68,0.06)' : 'rgba(245,158,11,0.07)' }}>
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: C.textPrimary }}>
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: critical ? C.statusError : C.statusWarning }} aria-hidden="true" />
                  Alerts ({result.warnings.length})
                </div>
                <ul className="mt-1.5 space-y-1 text-[11px] leading-snug" style={{ color: C.textPrimary }}>
                  {result.warnings.map((w) => <li key={w.code}>{w.message}</li>)}
                </ul>
              </div>
            )}
          </>
        )}

        {tab === 'map' && (
          <>
            <SectionTitle>Between a cliff and a wall</SectionTitle>
            <CompressorMapChart input={input} result={result} baseline={baselineResult} />
            {result.surge && (
              <>
                <SectionTitle>The beat of surge</SectionTitle>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <Kpi label="Gas turns back" value={`${n0(60 * result.surge.hz)} times/min`} ok={false} />
                  <Kpi label="Deepest reverse flow" value={`${n0(-result.surge.minTph)} t/h`} ok={false} />
                  <Kpi label="Pressure swings" value={`${result.surge.minBar.toFixed(0)} to ${result.surge.maxBar.toFixed(0)} bar`} ok={false} />
                  <Kpi label="Greitzer’s number" value={result.surge.greitzerB.toFixed(2)} />
                </div>
              </>
            )}
            <SectionTitle>Where the gas goes</SectionTitle>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
              <Kpi label="Through the wheels" value={`${n0(result.throughTph)} t/h`} />
              <Kpi label="Only going round" value={`${n0(result.recycleTph)} t/h`} ok={result.recycleTph < 1} />
              <Kpi label="Surge begins at" value={`${n0(result.surgeM3h)} m³/h`} />
              <Kpi label="Stonewall at" value={`${n0(result.chokeM3h)} m³/h`} />
            </div>
            <SectionTitle>Where the power goes: {(result.motorKW / 1000).toFixed(1)} MW</SectionTitle>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
              <Kpi label="Turned into pressure" value={result.surge ? 'no steady value' : `${result.efficiencyPct.toFixed(1)} %`} ok={result.surge !== null || result.efficiencyPct > 70 || result.trip !== null} />
              <Kpi label="Spent on gas going round" value={`${(result.wastedKW / 1000).toFixed(1)} MW`} ok={result.wastedKW < 100} />
              <Kpi label="Gas leaves at" value={`${result.dischargeTempC.toFixed(0)} °C`} ok={result.dischargeTempC < 125} />
              <Kpi label="Cooler takes out" value={`${(result.coolerKW / 1000).toFixed(1)} MW`} />
            </div>
          </>
        )}

        {tab === 'provenance' && (
          <>
            <div className="rounded-xl border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
              <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: C.statusWarning }}>
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> What this model leaves out
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]" style={{ color: C.textSecondary }}>
                {provenance.modelBoundaries.map((b) => <li key={b}>{b}</li>)}
              </ul>
            </div>
            {provenance.entries.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => onOpenProvenance(e.id)}
                className="focus-ring w-full rounded-xl border p-2.5 text-left"
                style={{ borderColor: focusedProvenanceId === e.id ? C.accentPrimary : C.glassBorder, backgroundColor: C.bgBase }}
              >
                <div className="text-[12px] font-bold" style={{ color: C.textPrimary }}>{e.label}</div>
                {e.equation !== 'n/a' && <EquationBlock equation={e.equation} compact className="mt-1.5" />}
                <p className="mt-1.5 text-[11px]" style={{ color: C.textSecondary }}><MathText text={e.scope} /></p>
                <p className="mt-0.5 font-mono text-[9.5px]" style={{ color: C.textMuted }}>{e.citation}</p>
              </button>
            ))}
          </>
        )}
      </div>
    </aside>
  );
}
