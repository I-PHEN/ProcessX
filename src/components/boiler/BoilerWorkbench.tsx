'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronRight, Pin, PinOff, RotateCcw, ShieldAlert, Sparkles, X } from 'lucide-react';
import { FailureConsequencePanel } from '@/components/arena/FailureConsequencePanel';
import type { WorkbenchControls } from '@/components/arena/MachineLab';
import { OperateSlider } from '@/components/lab/OperateSlider';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { SliderLabel } from '@/components/ui/SliderLabel';
import type { BoilerFaultCase } from '@/data/boiler/faultCases';
import provenanceJson from '@/data/boiler/provenance.json';
import { BOILER_INPUT_LIMITS as LIM, type BoilerInput, type BoilerNumericKey, type BoilerProvenanceCatalog, type BoilerResult } from '@/lib/boiler/schema';
import { B101 } from '@/lib/boiler/solver';
import { C } from '@/lib/design/tokens';
import { BOILER_MACHINE_BLOCK } from '@/lib/machine/blocks/boilerBlock';
import { BoilerFaultCases, openFaultCase } from './BoilerFaultCases';

export type BoilerWorkbenchTab = 'operate' | 'heat' | 'provenance';
const provenance = provenanceJson as BoilerProvenanceCatalog;
const TABS: ReadonlyArray<readonly [BoilerWorkbenchTab, string]> = [['operate', 'Operate'], ['heat', 'Heat & Water'], ['provenance', 'Sources']];
const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

export type BoilerWorkbenchProps = WorkbenchControls<BoilerInput, BoilerResult, BoilerWorkbenchTab, BoilerFaultCase>;

/**
 * Every mode opens on a healthy boiler, whatever an episode, a fault case or a mission did to it, so it
 * never looks broken for no reason. Prove sets its own machine and, but for Learn, puts back what it found.
 */
function useCleanStart({ mode, highlighted, faults, onResetToBaseline, onClearBaseline }: BoilerWorkbenchProps) {
  const before = useRef({ mode, highlighted });
  useEffect(() => {
    const was = before.current;
    before.current = { mode, highlighted };
    if (was.mode === mode || mode === 'quiz' || (was.mode === 'quiz' && mode !== 'guide')) return;
    if (was.mode !== 'lab') {
      faults.onClearAutopsyCase();
      onClearBaseline();
    }
    // New highlights in the same breath: a story or Gibbs is already setting the machine for what comes next.
    if (was.highlighted === highlighted) onResetToBaseline();
  });
}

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

const HEAT_ROWS: ReadonlyArray<readonly [keyof BoilerResult['heat'], string, string]> = [
  ['steam', 'Into the steam', '#0ea5e9'],
  ['dryFlue', 'Hot flue gas', '#f97316'],
  ['flueMoisture', 'Water vapour in the flue', '#eab308'],
  ['unburned', 'Unburned gas (CO)', '#ef4444'],
  ['blowdown', 'Blowdown', '#8b5cf6'],
  ['casing', 'Casing', '#64748b'],
];

/** Every kilowatt of gas, and where it went. The bars add up to the fuel. */
function HeatSplit({ result, baseline }: { result: BoilerResult; baseline: BoilerResult | null }) {
  if (result.fuelKW <= 0) {
    return <p className="text-[11.5px]" style={{ color: C.textSecondary }}>The burner is off, so there is no heat to share out.</p>;
  }
  return (
    <div className="space-y-1.5" role="list" aria-label="Where the fuel heat goes">
      {HEAT_ROWS.map(([key, label, color]) => {
        const pct = (100 * result.heat[key]) / result.fuelKW;
        const was = baseline && baseline.fuelKW > 0 ? (100 * baseline.heat[key]) / baseline.fuelKW : null;
        return (
          <div key={key} role="listitem">
            <div className="flex justify-between text-[11px]" style={{ color: C.textSecondary }}>
              <span>{label}</span>
              <span className="font-mono" style={{ color: C.textPrimary }}>
                {pct.toFixed(1)} %{was !== null && <span style={{ color: C.textMuted }}> (was {was.toFixed(1)})</span>}
              </span>
            </div>
            <div className="mt-0.5 h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: C.glassBorder }}>
              <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: color }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** From the boiling water out to the hottest steel, one resistance at a time. */
function TubeLadder({ result }: { result: BoilerResult }) {
  const film = result.peakFluxKWm2 / B101.boilingH;
  const wall = (result.peakFluxKWm2 * B101.tubeWallM * 1000) / B101.steelK;
  const rows: Array<[string, string]> =
    result.dryTubePct > 0
      ? [['Boiling water', `${result.steamTempC.toFixed(0)} °C`], ['Tubes with no water', `${result.dryTubePct.toFixed(0)} %`]]
      : [
          ['Boiling water', `${result.steamTempC.toFixed(0)} °C`],
          ['Boiling film', `+ ${film.toFixed(0)} °C`],
          [`Scale, ${result.inputs.scaleMm.toFixed(1)} mm`, `+ ${result.scaleDropC.toFixed(0)} °C`],
          ['Tube wall', `+ ${wall.toFixed(0)} °C`],
        ];
  const hot = result.tubeMetalC > B101.metalLimitC;
  return (
    <div className="space-y-1 rounded-[14px] border p-2.5 font-mono text-[11px]" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textSecondary }}>
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between"><span>{label}</span><span>{value}</span></div>
      ))}
      <div className="flex justify-between border-t pt-1 font-bold" style={{ borderColor: C.glassBorder, color: hot ? C.statusError : C.textPrimary }}>
        <span>Hottest steel</span><span>{result.tubeMetalC.toFixed(0)} °C</span>
      </div>
      <div className="flex justify-between"><span>Limit</span><span>{B101.metalLimitC} °C</span></div>
    </div>
  );
}

export function BoilerWorkbench(props: BoilerWorkbenchProps) {
  const {
    open, onClose, mode, tab, onTabChange, input, onInputChange, highlighted, onResetToBaseline, result, baselineResult,
    onPinBaseline, onClearBaseline, focusedProvenanceId, onOpenProvenance, onAskGibbs, modeSlot, faults,
  } = props;
  useCleanStart(props);
  const [faultsOpen, setFaultsOpen] = useState(false);
  const report = useMemo(() => BOILER_MACHINE_BLOCK.evaluateFailures(result), [result]);
  if (!open) return null;

  const patch = (p: Partial<BoilerInput>) => onInputChange({ ...input, ...p });
  const slider = (key: BoilerNumericKey, name: string, unit: string, step: number, digits: number, tag?: string, disabled = false) => (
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
  const manual = input.burnerMode === 'manual';
  const { open: openCase, named } = openFaultCase(faults);
  /** Until the culprit is named, nothing on this panel may name it: no sliders (below), no alerts, no steel reading. */
  const unsolved = mode === 'autopsy' && openCase !== null && !named;
  const showFaults = faultsOpen || (mode === 'autopsy' && named);
  const pill = 'focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium';

  return (
    <aside
      className="glass-strong absolute inset-x-2 bottom-2 top-[94px] z-30 flex flex-col overflow-hidden rounded-[22px] sm:top-[56px] md:inset-x-auto md:bottom-3 md:right-3 md:top-[58px] md:w-[372px] xl:w-[392px]"
      aria-label="B-101 workbench"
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
        <Kpi label="Pressure" value={`${result.pressureBarG.toFixed(1)} bar`} ok={result.pressureBarG <= B101.highPressureTripBarG} />
        <Kpi label="Steam" value={`${n0(result.steamKgH)} kg/h`} ok={result.trip === null} />
        <Kpi label="Level" value={`${result.levelPct.toFixed(0)} %`} ok={result.levelPct > B101.lowWaterTripPct} />
        {unsolved ? (
          <Kpi label="Chimney" value={`${n0(result.stackTempC)} °C`} />
        ) : (
          <Kpi label="Tube steel" value={`${n0(result.tubeMetalC)} °C`} ok={result.tubeMetalC <= B101.metalLimitC} />
        )}
      </div>

      {/* On a phone the part sheet slides over the bottom of a lesson: leave room to scroll clear of it. */}
      <div className={`min-h-0 flex-1 space-y-3 overflow-y-auto p-3 ${mode === 'lab' ? '' : 'pb-[34dvh] md:pb-3'}`}>
        {tab === 'operate' && (
          <>
            {modeSlot}
            {mode === 'autopsy' && (
              <BoilerFaultCases
                faults={{
                  ...faults,
                  onClearAutopsyCase: () => {
                    faults.onClearAutopsyCase();
                    onClearBaseline();
                    onResetToBaseline();
                  },
                }}
                result={result}
                onClose={onClose}
              />
            )}
          </>
        )}
        {tab === 'operate' && (mode !== 'autopsy' || named) && (
          <>
            {!openCase && (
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
                <button type="button" onClick={() => onAskGibbs('Diagnose the boiler right now: is the tube steel safe, and where is the fuel going?')} className={pill} style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}>
                  <Sparkles className="h-3 w-3" aria-hidden="true" /> Diagnose
                </button>
              </div>
            )}

            {mode === 'lab' && (
              <FailureConsequencePanel
                unitTag="B-101"
                baselineInput={BOILER_MACHINE_BLOCK.baselineInput}
                stressPresets={BOILER_MACHINE_BLOCK.stressPresets}
                report={report}
                onApplyInput={onInputChange}
                onResetToBaseline={onResetToBaseline}
                onAskGibbs={onAskGibbs}
              />
            )}

            <SectionTitle>Steam</SectionTitle>
            <div className="space-y-2.5">
              {slider('steamDemandKgH', 'Steam the plant wants', 'kg/h', 100, 0)}
              {slider('pressureSetBarG', 'Pressure set point', 'bar g', 0.1, 1, 'PI-110')}
            </div>

            <SectionTitle>Fire</SectionTitle>
            <div className="space-y-2.5">
              {slider('excessAirPct', 'Excess air', '%', 1, 0, 'FD-110')}
              <Toggle label="Burner control" text={manual ? 'Manual' : 'Automatic'} bad={manual} highlighted={highlighted.has('burnerMode')} onClick={() => patch({ burnerMode: manual ? 'auto' : 'manual' })} />
              {manual && slider('manualFiringPct', 'Firing rate', '%', 1, 0, 'BR-110')}
            </div>

            <SectionTitle>Water</SectionTitle>
            <div className="space-y-2.5">
              {slider('feedwaterTempC', 'Feedwater temperature', '°C', 1, 0)}
              {slider('blowdownPct', 'Drain valve', '% of feed', 0.5, 1, 'BD-110')}
              {slider('feedTdsPpm', 'Solids in the feedwater', 'ppm', 10, 0)}
            </div>

            <button type="button" onClick={() => setFaultsOpen((v) => !v)} aria-expanded={showFaults} className="focus-ring flex w-full items-center justify-between pt-1 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: C.textMuted }}>
              <span>Faults</span>
              <ChevronRight className="h-3.5 w-3.5 transition-transform" style={{ transform: showFaults ? 'rotate(90deg)' : undefined }} aria-hidden="true" />
            </button>
            {showFaults && (
              <div className="space-y-2.5">
                {slider('scaleMm', 'Scale in the tubes', 'mm', 0.1, 1)}
                {slider('feedwaterAvailPct', 'Feed pump capacity', '%', 1, 0, 'FV-110')}
                {slider('reliefBlockedPct', 'Relief valve blocked', '%', 5, 0, 'PSV-110')}
                <Toggle label="Safety trips" text={input.tripsBypassed ? 'Jumpered out' : 'Working'} bad={input.tripsBypassed} highlighted={highlighted.has('tripsBypassed')} onClick={() => patch({ tripsBypassed: !input.tripsBypassed })} />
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

        {tab === 'heat' && (
          <>
            <SectionTitle>Where the gas goes: {n0(result.fuelKW)} kW</SectionTitle>
            <HeatSplit result={result} baseline={baselineResult} />
            <p className="text-[11px]" style={{ color: C.textSecondary }}>
              Efficiency {result.efficiencyPct.toFixed(1)} % (higher heating value). Stack {result.stackTempC.toFixed(0)} °C, oxygen {result.o2DryPct.toFixed(1)} %.
            </p>
            {!unsolved && (
              <>
                <SectionTitle>How hot is the steel?</SectionTitle>
                <TubeLadder result={result} />
              </>
            )}
            <SectionTitle>Water and solids</SectionTitle>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
              <Kpi label="Feedwater" value={`${n0(result.feedKgH)} kg/h`} />
              <Kpi label="Blowdown" value={`${n0(result.blowdownKgH)} kg/h`} />
              <Kpi label="Solids in the drum" value={`${n0(result.drumTdsPpm)} ppm`} ok={result.drumTdsPpm <= B101.tdsLimitPpm} />
              <Kpi label="Water in the steam" value={`${result.moisturePct.toFixed(2)} %`} ok={result.moisturePct < 0.2} />
              {result.minutesToLowWater !== null && result.minutesToBareTubes !== null && (
                <>
                  <Kpi label="To the low-water trip" value={`${result.minutesToLowWater.toFixed(1)} min`} ok={false} />
                  <Kpi label="To an empty glass" value={`${result.minutesToBareTubes.toFixed(1)} min`} ok={false} />
                </>
              )}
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
