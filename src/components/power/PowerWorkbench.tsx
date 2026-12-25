'use client';

/** The workbench of the power station's machines: one screen, filled in by each machine's own controls, readings and chart. */
import { type ComponentType, type ReactNode, useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight, Pin, PinOff, RotateCcw, ShieldAlert, Sparkles, X } from 'lucide-react';
import { FailureConsequencePanel } from '@/components/arena/FailureConsequencePanel';
import type { WorkbenchControls } from '@/components/arena/MachineLab';
import { OperateSlider } from '@/components/lab/OperateSlider';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { SliderLabel } from '@/components/ui/SliderLabel';
import { C } from '@/lib/design/tokens';
import type { MachineBlockSpec } from '@/lib/machine/blockSpec';

export type PowerTab = 'operate' | 'chart' | 'provenance';
export const POWER_TABS: readonly PowerTab[] = ['operate', 'chart', 'provenance'];

export type Control<I> =
  | { kind: 'slider'; key: keyof I & string; name: string; unit: string; min: number; max: number; step: number; tag?: string; when?: (i: I) => boolean }
  | { kind: 'switch'; key: keyof I & string; name: string; good: { value: unknown; label: string }; bad: { value: unknown; label: string } };

export interface Provenance {
  entries: Array<{ id: string; label: string; category: string; citation: string; equation: string; scope: string }>;
  modelBoundaries: string[];
}

export interface PowerWorkbenchConfig<I extends object, R extends { warnings: ReadonlyArray<{ code: string; severity: string; message: string }> }> {
  tag: string;
  chartTab: string;
  block: MachineBlockSpec<I & Record<string, unknown>, R>;
  kpis: (r: R) => ReadonlyArray<{ label: string; value: string; ok: boolean }>;
  sections: ReadonlyArray<{ title: string; controls: ReadonlyArray<Control<I>> }>;
  faults: ReadonlyArray<Control<I>>;
  Chart: ComponentType<{ input: I; result: R; baseline: R | null }>;
  /** Figures under the chart. */
  figures: (r: R) => ReadonlyArray<{ label: string; value: string; ok?: boolean }>;
  provenance: Provenance;
  diagnose: string;
}

function Kpi({ label, value, ok = true }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="truncate" style={{ color: C.textMuted }}>{label}</div>
      <strong style={{ color: ok ? C.textPrimary : C.statusError }}>{value}</strong>
    </div>
  );
}
const SectionTitle = ({ children }: { children: ReactNode }) => (
  <div className="pt-1 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: C.textMuted }}>{children}</div>
);

export function makePowerWorkbench<I extends object, R extends { warnings: ReadonlyArray<{ code: string; severity: string; message: string }> }>(cfg: PowerWorkbenchConfig<I, R>) {
  return function PowerWorkbench(props: WorkbenchControls<I, R, PowerTab>) {
    const {
      open, onClose, mode, tab, onTabChange, input, onInputChange, highlighted, onResetToBaseline, result, baselineResult,
      onPinBaseline, onClearBaseline, focusedProvenanceId, onOpenProvenance, onAskGibbs, modeSlot,
    } = props;
    const [faultsOpen, setFaultsOpen] = useState(false);
    const report = useMemo(() => cfg.block.evaluateFailures(result), [result]);
    if (!open) return null;

    const patch = (p: Partial<I>) => onInputChange({ ...input, ...p });
    const control = (c: Control<I>) => {
      if (c.kind === 'slider') {
        if (c.when && !c.when(input)) return null;
        const digits = c.step >= 1 ? 0 : c.step >= 0.1 ? 1 : 2;
        return (
          <OperateSlider
            key={c.key}
            label={<SliderLabel name={c.name} tag={c.tag} />}
            ariaLabel={c.name}
            value={input[c.key] as number}
            unit={c.unit}
            min={c.min}
            max={c.max}
            step={c.step}
            fmt={(v) => (digits === 0 ? Math.round(v).toLocaleString('en-US') : v.toFixed(digits))}
            aiHighlighted={highlighted.has(c.key)}
            onChange={(v) => patch({ [c.key]: Number(v.toFixed(digits)) } as unknown as Partial<I>)}
          />
        );
      }
      const bad = input[c.key] === c.bad.value;
      return (
        <button
          key={c.key}
          type="button"
          onClick={() => patch({ [c.key]: bad ? c.good.value : c.bad.value } as unknown as Partial<I>)}
          aria-pressed={bad}
          className="focus-ring flex w-full items-center justify-between rounded-full border px-3 py-1.5 text-[11.5px] font-medium"
          style={{ borderColor: bad ? C.statusError : C.glassBorder, backgroundColor: bad ? 'rgba(239,68,68,0.08)' : C.bgElevated, color: C.textPrimary, outline: highlighted.has(c.key) ? `2px solid ${C.accentPrimary}` : undefined }}
        >
          <span>{c.name}</span>
          <strong style={{ color: bad ? C.statusError : C.textPrimary }}>{bad ? c.bad.label : c.good.label}</strong>
        </button>
      );
    };
    const mending = mode === 'autopsy';
    const showFaults = faultsOpen || mending;
    const critical = result.warnings.some((w) => w.severity === 'critical');
    const pill = 'focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium';
    const Chart = cfg.Chart;
    const tabs: ReadonlyArray<readonly [PowerTab, string]> = [['operate', 'Operate'], ['chart', cfg.chartTab], ['provenance', 'Sources']];

    return (
      <aside
        className="glass-strong absolute inset-x-2 bottom-2 top-[94px] z-30 flex flex-col overflow-hidden rounded-[22px] sm:top-[56px] md:inset-x-auto md:bottom-3 md:right-3 md:top-[58px] md:w-[372px] xl:w-[392px]"
        aria-label={`${cfg.tag} workbench`}
      >
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2" style={{ borderColor: C.glassBorder }}>
          <div className="flex items-center gap-0.5 text-[11.5px] font-medium" role="tablist" aria-label="Workbench tabs">
            {tabs.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onTabChange(id)} className="focus-ring rounded-full px-2.5 py-1 transition-colors" style={{ backgroundColor: tab === id ? C.accentPrimary : 'transparent', color: tab === id ? C.onAccentPrimary : C.textSecondary }}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" onClick={onClose} aria-label="Close workbench" className="focus-ring hover-band rounded-md border p-1" style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1 border-b px-3 py-2 font-mono text-[10px]" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
          {cfg.kpis(result).map((k) => <Kpi key={k.label} {...k} />)}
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
                  <button type="button" onClick={() => onAskGibbs(cfg.diagnose)} className={pill} style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}>
                    <Sparkles className="h-3 w-3" aria-hidden="true" /> Diagnose
                  </button>
                </div>
              )}
              {mode === 'lab' && (
                <FailureConsequencePanel
                  unitTag={cfg.tag}
                  baselineInput={cfg.block.baselineInput}
                  stressPresets={cfg.block.stressPresets}
                  report={report}
                  onApplyInput={onInputChange}
                  onResetToBaseline={onResetToBaseline}
                  onAskGibbs={onAskGibbs}
                />
              )}
              {cfg.sections.map((s) => (
                <div key={s.title} className="space-y-2.5">
                  <SectionTitle>{s.title}</SectionTitle>
                  {s.controls.map(control)}
                </div>
              ))}
              <button type="button" onClick={() => setFaultsOpen((v) => !v)} aria-expanded={showFaults} className="focus-ring flex w-full items-center justify-between pt-1 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: C.textMuted }}>
                <span>Faults</span>
                <ChevronRight className="h-3.5 w-3.5 transition-transform" style={{ transform: showFaults ? 'rotate(90deg)' : undefined }} aria-hidden="true" />
              </button>
              {showFaults && <div className="space-y-2.5">{cfg.faults.map(control)}</div>}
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

          {tab === 'chart' && (
            <>
              <Chart input={input} result={result} baseline={baselineResult} />
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">{cfg.figures(result).map((f) => <Kpi key={f.label} {...f} />)}</div>
            </>
          )}

          {tab === 'provenance' && (
            <>
              <div className="rounded-xl border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
                <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: C.statusWarning }}>
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> What this model leaves out
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]" style={{ color: C.textSecondary }}>
                  {cfg.provenance.modelBoundaries.map((b) => <li key={b}>{b}</li>)}
                </ul>
              </div>
              {cfg.provenance.entries.map((e) => (
                <button key={e.id} type="button" onClick={() => onOpenProvenance(e.id)} className="focus-ring w-full rounded-xl border p-2.5 text-left" style={{ borderColor: focusedProvenanceId === e.id ? C.accentPrimary : C.glassBorder, backgroundColor: C.bgBase }}>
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
  };
}
