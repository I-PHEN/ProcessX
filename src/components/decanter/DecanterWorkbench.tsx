'use client';

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { AlertTriangle, GitCompareArrows, Pin, PinOff, RotateCcw, ShieldAlert, Sparkles, X } from 'lucide-react';
import { FailureConsequencePanel } from '@/components/arena/FailureConsequencePanel';
import type { WorkbenchControls } from '@/components/arena/MachineLab';
import { OperateSlider } from '@/components/lab/OperateSlider';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { DECANTER_CASES, panelAlerts, type DecanterFaultCase } from '@/data/decanter/autopsyCases';
import { DECANTER_PROVENANCE } from '@/lib/decanter/knowledge';
import type { DecanterInput, DecanterResult, LevelValveState } from '@/lib/decanter/schema';
import { D101, DECANTER_SPEC, lognormalUndersize } from '@/lib/decanter/solver';
import { C } from '@/lib/design/tokens';
import { DECANTER_MACHINE_BLOCK as BLOCK } from '@/lib/machine/blocks/decanterBlock';
import { DecanterFaultPanel } from './DecanterFaultPanel';
import { restoresMachine } from './leavingMode';

export type DecanterWorkbenchTab = 'operate' | 'separation' | 'provenance';
const TABS: ReadonlyArray<readonly [DecanterWorkbenchTab, string]> = [
  ['operate', 'Operate'],
  ['separation', 'Separation'],
  ['provenance', 'Sources'],
];

const PILL = 'focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium';
const cardStyle = { borderColor: C.glassBorder, backgroundColor: C.bgBase };

function Kpi({ label, value, ok = true }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="truncate" style={{ color: C.textMuted }}>
        {label}
      </div>
      <strong style={{ color: ok ? C.textPrimary : C.statusError }}>{value}</strong>
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <div className="pt-1 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: C.textMuted }}>
      {children}
    </div>
  );
}

function StatTile({ label, value, unit, note, bad = false }: { label: string; value: string; unit: string; note: string; bad?: boolean }) {
  return (
    <div className="rounded-xl border p-2.5" style={cardStyle}>
      <div className="text-[11px]" style={{ color: C.textMuted }}>
        {label}
      </div>
      <div className="mt-0.5 font-mono text-[18px] font-semibold leading-tight" style={{ color: bad ? C.statusError : C.textPrimary }}>
        {value}
        <span className="ml-1 text-[11px] font-normal" style={{ color: C.textSecondary }}>
          {unit}
        </span>
      </div>
      <div className="mt-0.5 text-[10.5px] leading-snug" style={{ color: C.textSecondary }}>
        {note}
      </div>
    </div>
  );
}

/** The arriving drops by size, with everything finer than the cut size shaded: that part escapes. */
function DropSizeChart({ result, baseline }: { result: DecanterResult; baseline: DecanterResult | null }) {
  const W = 320;
  const H = 118;
  const lo = Math.log(8);
  const hi = Math.log(1200);
  const x = (d: number) => ((Math.log(Math.max(8, Math.min(1200, d))) - lo) / (hi - lo)) * W;
  const curve = useMemo(() => {
    const n = 60;
    const pts = Array.from({ length: n + 1 }, (_, i) => {
      const a = Math.exp(lo + ((hi - lo) * i) / n);
      const b = Math.exp(lo + ((hi - lo) * (i + 1)) / n);
      return { d: a, v: lognormalUndersize(b, result.inputs.dropletMicron) - lognormalUndersize(a, result.inputs.dropletMicron) };
    });
    const peak = Math.max(...pts.map((p) => p.v));
    return pts.map((p) => ({ d: p.d, y: H - 6 - (p.v / peak) * (H - 24) }));
  }, [hi, lo, result.inputs.dropletMicron]);
  const area = (pts: typeof curve) =>
    pts.length < 2 ? '' : `M${x(pts[0].d)},${H - 6} ${pts.map((p) => `L${x(p.d).toFixed(1)},${p.y.toFixed(1)}`).join(' ')} L${x(pts[pts.length - 1].d)},${H - 6} Z`;
  const cut = result.cutMicron;
  return (
    <figure className="rounded-xl border p-2.5" style={cardStyle}>
      <figcaption className="text-[12px] font-semibold" style={{ color: C.textPrimary }}>
        Which drops land in time
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H + 16}`} className="mt-1 w-full" role="img" aria-label={`Drops finer than ${cut.toFixed(0)} micrometres do not land in time`}>
        <path d={area(curve)} fill={C.accentPrimary} opacity={0.28} />
        <path d={area(curve.filter((p) => p.d <= cut))} fill={C.statusError} opacity={0.7} />
        {baseline && <line x1={x(baseline.cutMicron)} x2={x(baseline.cutMicron)} y1={8} y2={H - 6} stroke={C.textMuted} strokeDasharray="3 3" />}
        <line x1={x(cut)} x2={x(cut)} y1={8} y2={H - 6} stroke={C.textPrimary} strokeWidth={1.5} />
        <text x={Math.min(W - 92, x(cut) + 5)} y={16} fontSize={10} fill={C.textPrimary}>
          cut size {cut.toFixed(0)} µm
        </text>
        {[10, 30, 100, 300, 1000].map((d) => (
          <text key={d} x={x(d)} y={H + 9} fontSize={9} textAnchor="middle" fill={C.textMuted}>
            {d}
          </text>
        ))}
      </svg>
      <p className="text-[10.5px] leading-snug" style={{ color: C.textSecondary }}>
        Drop width in µm, by volume. The red part is too fine to land and leaves with the biodiesel.
      </p>
    </figure>
  );
}

export function DecanterWorkbench({
  open,
  onClose,
  mode,
  tab,
  onTabChange,
  input,
  onInputChange,
  highlighted,
  onResetToBaseline,
  result,
  baselineResult,
  onPinBaseline,
  onClearBaseline,
  focusedProvenanceId,
  onOpenProvenance,
  onAskGibbs,
  modeSlot,
  faults,
}: WorkbenchControls<DecanterInput, DecanterResult, DecanterWorkbenchTab, DecanterFaultCase>) {
  const activeCase = faults.activeAutopsyId ? (DECANTER_CASES.find((c) => c.id === faults.activeAutopsyId) ?? null) : null;
  const diagnosed = Boolean(activeCase?.suspects.find((x) => x.id === faults.suspectPicks[activeCase.id])?.correct);
  /** The case is open and the student has not named the culprit: the panel must not name it for them. */
  const hideCause = mode === 'autopsy' && Boolean(activeCase) && !diagnosed;

  const leaveCase = () => {
    faults.onClearAutopsyCase();
    onClearBaseline();
    onResetToBaseline();
  };
  // `highlighted` is a new set each time something moves the controls, so a change of mode that brings
  // a new one has already set the machine.
  const last = useRef({ mode, highlighted });
  useEffect(() => {
    const was = last.current;
    last.current = { mode, highlighted };
    if (was.mode === mode) return;
    if (was.mode === 'autopsy' && faults.activeAutopsyId) {
      faults.onClearAutopsyCase();
      onClearBaseline();
    }
    if (restoresMachine(was.mode, mode, was.highlighted !== highlighted)) onResetToBaseline();
  });

  // What a new mode, case or tab has to say is at the top.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [mode, tab, faults.activeAutopsyId]);

  const report = useMemo(() => BLOCK.evaluateFailures(result), [result]);
  if (!open) return null;

  const spec = DECANTER_SPEC;
  const alerts = panelAlerts(result, hideCause);
  const critical = alerts.some((w) => w.severity === 'critical');
  const sliders = (group: 'operating' | 'fault') =>
    BLOCK.controls
      .filter((c) => c.kind === 'number' && c.group === group)
      .map((c) => {
        const key = c.key as Exclude<keyof DecanterInput, 'levelValve'>;
        const step = c.step ?? 1;
        const digits = step < 1 ? 1 : 0;
        return (
          <div key={key} title={c.description}>
            <OperateSlider
              label={c.label}
              value={input[key]}
              unit={c.unit}
              min={c.min!}
              max={c.max!}
              step={step}
              fmt={(v) => v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}
              aiHighlighted={highlighted.has(key)}
              onChange={(v) => onInputChange({ ...input, [key]: Number(v.toFixed(digits)) })}
            />
          </div>
        );
      });
  const valve = BLOCK.controls.find((c) => c.key === 'levelValve')!;

  return (
    <aside
      className="glass-strong absolute inset-x-2 bottom-2 top-[94px] z-30 flex flex-col overflow-hidden rounded-[22px] sm:top-[56px] md:inset-x-auto md:bottom-3 md:right-3 md:top-[58px] md:w-[372px] xl:w-[392px]"
      aria-label="D-101 workbench"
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

      <div className="grid grid-cols-4 gap-1 border-b px-3 py-2 font-mono text-[10px]" style={cardStyle}>
        <Kpi label="In the fuel" value={`${result.glycerolInBiodieselPct.toFixed(2)} %`} ok={result.glycerolInBiodieselPct <= spec.maxGlycerolInBiodieselPct} />
        <Kpi label="Fuel lost" value={`${result.biodieselLossKgH.toFixed(1)} kg/h`} ok={result.biodieselInGlycerolPct <= spec.maxBiodieselInGlycerolPct} />
        <Kpi label="Interface" value={`${result.interfacePct.toFixed(0)} %`} ok={result.regime !== 'interface_lost' && result.regime !== 'glycerol_over_weir'} />
        <Kpi label="Emulsion" value={`${(result.bandM * 100).toFixed(1)} cm`} ok={result.bandM <= 0.2} />
      </div>

      {/* On a phone the dock and the part sheet cover the bottom, so the last control must scroll clear of them. */}
      <div ref={scroller} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 pb-[36dvh] md:pb-3">
        {tab === 'operate' && (
          <>
            {modeSlot}
            {mode === 'autopsy' && (
              <DecanterFaultPanel
                active={activeCase}
                diagnosed={diagnosed}
                result={result}
                faults={faults}
                onLeaveCase={leaveCase}
                onFix={(c) => onInputChange({ ...input, ...c.fixInput })}
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={baselineResult ? onClearBaseline : onPinBaseline}
                  className={PILL}
                  style={{ borderColor: baselineResult ? C.accentPrimary : C.glassBorder, color: baselineResult ? C.accentPrimary : C.textSecondary }}
                >
                  {baselineResult ? <PinOff className="h-3 w-3" aria-hidden="true" /> : <Pin className="h-3 w-3" aria-hidden="true" />}
                  {baselineResult ? 'Unpin' : 'Pin baseline'}
                </button>
                <button type="button" onClick={onResetToBaseline} className={PILL} style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset
                </button>
              </div>
              <button
                type="button"
                onClick={() => onAskGibbs('How is the decanter doing right now, and what should I watch?')}
                className={PILL}
                style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Diagnose
              </button>
            </div>

            {baselineResult && (
              <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-[10px]" style={{ ...cardStyle, color: C.textSecondary }}>
                <span className="inline-flex items-center gap-1 font-bold" style={{ color: C.accentPrimary }}>
                  <GitCompareArrows className="h-3 w-3" aria-hidden="true" />
                  Baseline
                </span>
                <span>
                  glycerol {baselineResult.glycerolInBiodieselPct.toFixed(2)} → {result.glycerolInBiodieselPct.toFixed(2)} % · emulsion{' '}
                  {(baselineResult.bandM * 100).toFixed(1)} → {(result.bandM * 100).toFixed(1)} cm
                </span>
              </div>
            )}

            {mode === 'lab' && (
              <FailureConsequencePanel
                unitTag="D-101"
                baselineInput={BLOCK.baselineInput}
                stressPresets={BLOCK.stressPresets}
                report={report}
                onApplyInput={onInputChange}
                onResetToBaseline={onResetToBaseline}
                onAskGibbs={onAskGibbs}
              />
            )}

            <SectionTitle>Run it</SectionTitle>
            <div className="space-y-2.5">{sliders('operating')}</div>
            {!hideCause && (
              <>
                <SectionTitle>{activeCase ? 'Put it right' : 'Upset it'}</SectionTitle>
                <div className="space-y-2.5">{sliders('fault')}</div>
                <div>
                  <div className="mb-1 text-[11.5px]" style={{ color: C.textSecondary }}>
                    {valve.label}
                  </div>
                  <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label={valve.label}>
                    {valve.options!.map((o) => {
                      const on = input.levelValve === o.value;
                      const tone = o.value === 'auto' ? C.accentPrimary : C.statusError;
                      return (
                        <button
                          key={o.value}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => onInputChange({ ...input, levelValve: o.value as LevelValveState })}
                          className="focus-ring rounded-full border py-1 text-[11px] font-medium"
                          style={{
                            borderColor: on ? tone : C.glassBorder,
                            backgroundColor: on ? C.chipBg : C.bgElevated,
                            color: on ? tone : C.textPrimary,
                            outline: on && highlighted.has('levelValve') ? `2px solid ${C.accentPrimary}` : undefined,
                          }}
                        >
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {alerts.length > 0 && (
              <div
                className="rounded-2xl border p-2.5"
                role="alert"
                style={{ borderColor: critical ? 'rgba(239,68,68,0.28)' : 'rgba(245,158,11,0.3)', backgroundColor: critical ? 'rgba(239,68,68,0.06)' : 'rgba(245,158,11,0.07)' }}
              >
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: C.textPrimary }}>
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: critical ? C.statusError : C.statusWarning }} aria-hidden="true" />
                  Alerts ({alerts.length})
                </div>
                <ul className="mt-1.5 space-y-1 text-[11px] leading-snug" style={{ color: C.textPrimary }}>
                  {alerts.map((w) => (
                    <li key={w.code}>
                      <span className="sr-only">{w.severity}: </span>
                      {w.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {tab === 'separation' && (
          <div className="space-y-2.5">
            <DropSizeChart result={result} baseline={baselineResult} />
            <div className="grid grid-cols-2 gap-1.5">
              <StatTile label="Time to settle" value={result.residenceLightMin.toFixed(0)} unit="min" note={`${result.clearLightVolM3.toFixed(2)} m³ of clear biodiesel`} bad={result.residenceLightMin < 15} />
              <StatTile label="Median drop falls" value={result.medianSettleMmS.toFixed(2)} unit="mm/s" note={`${input.dropletMicron.toFixed(0)} µm wide`} />
              <StatTile label="Emulsion band" value={(result.bandM * 100).toFixed(1)} unit="cm" note={`${(result.clearLightM * 100).toFixed(0)} cm of room to the weir`} bad={result.bandM > 0.2} />
              <StatTile label="Glycerol valve" value={result.valveOpeningPct.toFixed(0)} unit="% open" note={`passes ${D101.valveMaxM3h.toFixed(1)} m³/h wide open`} />
              <StatTile label="If that valve shut now" value={result.minutesToWeir.toFixed(0)} unit="min" note="until glycerol reaches the weir" bad={result.minutesToWeir < 60} />
              <StatTile label="Valve-free leg" value={result.heavyLegM.toFixed(2)} unit="m" note="open pipe height that holds this interface" />
            </div>
            <div className="rounded-xl border p-2.5" style={cardStyle}>
              <table className="w-full font-mono text-[10.5px]" style={{ color: C.textPrimary }}>
                <caption className="pb-1 text-left font-sans text-[12px] font-semibold">What goes where (kg/h)</caption>
                <thead style={{ color: C.textMuted }}>
                  <tr>
                    <th className="text-left font-normal">Stream</th>
                    <th className="text-right font-normal">Biodiesel</th>
                    <th className="text-right font-normal">Glycerol</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['Feed', result.streams.feed],
                      ['Over the weir', result.streams.light],
                      ['Out of the bottom', result.streams.heavy],
                    ] as const
                  ).map(([label, s]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td className="text-right">{s.oilKgH.toFixed(1)}</td>
                      <td className="text-right">{s.glycerolKgH.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'provenance' && (
          <div className="space-y-2">
            <div className="rounded-xl border p-2.5" style={cardStyle}>
              <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: C.statusWarning }}>
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                What the model leaves out
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]" style={{ color: C.textSecondary }}>
                {DECANTER_PROVENANCE.modelBoundaries.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
            {DECANTER_PROVENANCE.entries.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => onOpenProvenance(e.id)}
                className="focus-ring w-full rounded-xl border p-2.5 text-left"
                style={{ borderColor: focusedProvenanceId === e.id ? C.accentPrimary : C.glassBorder, backgroundColor: C.bgBase }}
              >
                <div className="text-[12px] font-bold" style={{ color: C.textPrimary }}>
                  {e.label}
                </div>
                <EquationBlock equation={e.equation} compact className="mt-1.5" />
                <p className="mt-1.5 text-[11px]" style={{ color: C.textSecondary }}>
                  <MathText text={e.scope} />
                </p>
                <p className="mt-0.5 font-mono text-[9.5px]" style={{ color: C.textMuted }}>
                  {e.citation}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
