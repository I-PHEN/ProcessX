'use client';

import { useState } from 'react';
import { ArrowUpRight, Box, ChevronDown, ChevronUp, Eye, EyeOff, Layers, Maximize2, Sparkles, X } from 'lucide-react';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { C } from '@/lib/design/tokens';
import type { ComponentRecord } from '@/lib/distillation/schema';
import { TIER_STYLE } from './LabTypes';

const TELEMETRY_LABELS: Record<string, string> = {
  stageIndex: 'Stage #',
  section: 'Section',
  liquidBenzenePct: 'Liquid x (C6H6 %)',
  vaporBenzenePct: 'Vapor y (C6H6 %)',
  tempC: 'Temp (°C)',
  pressureBar: 'Pressure (bar)',
  stages: 'Stages N',
  feedStage: 'Feed Tray',
  alpha: 'Rel. Vol. α',
  Nmin: 'Fenske Nmin',
  topPressureBar: 'Top P (bar)',
  bottomPressureBar: 'Bot P (bar)',
  feedPressureBar: 'Column Top P (bar)',
  dischargePressureBar: 'Discharge P (bar)',
  columnDeltaPBar: 'Column ΔP (bar)',
  maxFloodPct: 'Max Flood (%)',
  effectiveEfficiencyPct: 'Eff. Ea (%)',
  hydraulicRegime: 'Regime',
  trayDeltaPMbar: 'Tray ΔP (mbar)',
  sectionFloodPct: 'Sec Flood (%)',
  sectionWeepRatio: 'Weep Ratio',
  stageEfficiencyPct: 'Stage Ea (%)',
  feedFlowKmolH: 'Feed (kmol/h)',
  zFeedPct: 'Feed C6H6 (%)',
  feedTempC: 'Feed T (°C)',
  feedQualityQ: 'Quality q',
  optimalFeedStage: 'Optimal Tray',
  condenserDutyMW: 'Qc (MW)',
  overheadVaporKmolH: 'Vapor V (kmol/h)',
  topLiquidTempC: 'Top T (°C)',
  overheadDewTempC: 'Dew T (°C)',
  cwCostPerHrUsd: 'CW ($/h)',
  refluxRatio: 'Reflux R',
  Rmin: 'Rmin',
  distillateKmolH: 'Distillate D',
  distillateSplitDF: 'Split D/F',
  distillateTpd: 'Distillate (t/d)',
  refluxKmolH: 'Reflux L',
  distillateBenzenePct: 'Distillate xD (%)',
  reboilerDutyMW: 'Qr (MW)',
  boilupVaporKmolH: 'Boilup V̄',
  boilupRatio: 'Boilup V̄/B',
  strippingLiquidKmolH: 'Liquid L̄',
  bottomsKmolH: 'Bottoms B',
  bottomsTpd: 'Bottoms (t/d)',
  bottomsBenzenePct: 'Bottoms xB (%)',
  reboilerTempC: 'Reboiler T (°C)',
  steamCostPerHrUsd: 'Steam ($/h)',
};

export interface ComponentInspectorProps {
  record: ComponentRecord | null;
  open: boolean;
  onClose: () => void;
  onFocusCamera: (presetId: string) => void;
  onOpenProvenance: (provenanceId: string) => void;
  trayExtractEnabled: boolean;
  onToggleTrayExtract: () => void;
  ghostActive?: boolean;
  isolateActive?: boolean;
  onToggleGhost?: () => void;
  onToggleIsolate?: () => void;
  onAskGibbs?: (prompt: string) => void;
}

export function ComponentInspector({
  record,
  open,
  onClose,
  onFocusCamera,
  onOpenProvenance,
  trayExtractEnabled,
  onToggleTrayExtract,
  ghostActive = false,
  isolateActive = false,
  onToggleGhost,
  onToggleIsolate,
  onAskGibbs,
}: ComponentInspectorProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (!open) return null;

  if (!record) {
    return (
      <aside
        className="glass-strong absolute inset-x-2 bottom-2 top-auto z-40 rounded-[20px] p-3.5 md:inset-x-auto md:bottom-auto md:left-3 md:top-[104px] md:z-20 md:w-[280px] md:p-4"
        aria-label="Column hardware overview"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11.5px] font-medium" style={{ color: C.textMuted }}>
              Click to inspect
            </div>
            <h2 className="mt-0.5 text-[14.5px] font-bold" style={{ color: C.textPrimary }}>
              Benzene–Toluene Tower T-101
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide hardware inspector"
            className="focus-ring hover-band rounded-md border p-1"
            style={{ borderColor: C.glassBorder, color: C.textSecondary }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-2 text-[12px] leading-relaxed" style={{ color: C.textSecondary }}>
          Click any sieve tray (<code className="font-mono">tray_01..tray_N</code>), valve, pump,
          pressure gauge, sight glass, or vessel on stage — or use the{' '}
          <strong style={{ color: C.textPrimary }}>PARTS</strong> quick-jump menu — to frame it
          up close with live Peng–Robinson telemetry and equations.
        </p>
      </aside>
    );
  }

  const isTray = record.id.startsWith('tray_');
  const entries = Object.entries(record.liveValues).slice(0, 6);
  const mobileExpanded = expandedId === record.id;

  return (
    <aside
      className={`glass-strong absolute inset-x-2 bottom-2 top-auto z-40 w-auto overflow-y-auto rounded-[20px] md:inset-x-auto md:bottom-auto md:left-3 md:top-[104px] md:z-20 md:max-h-[calc(100dvh-230px)] md:w-[288px] md:p-4 ${
        mobileExpanded ? 'max-h-[54dvh] p-3' : 'max-h-[30dvh] p-2.5'
      }`}
      aria-label={record.title}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-medium md:text-[11.5px]" style={{ color: C.accentPrimary }}>
            {record.tag}
          </div>
          <h2 className="mt-0.5 truncate text-[14px] font-bold leading-tight md:whitespace-normal md:text-[15px]" style={{ color: C.textPrimary }}>
            {record.title}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setExpandedId(mobileExpanded ? null : record.id)}
            aria-expanded={mobileExpanded}
            className="focus-ring hover-band inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold md:hidden"
            style={{ borderColor: C.glassBorder, color: C.textSecondary, backgroundColor: C.bgBase }}
          >
            {mobileExpanded ? (
              <>
                Less <ChevronDown className="h-3 w-3" aria-hidden="true" />
              </>
            ) : (
              <>
                More <ChevronUp className="h-3 w-3" aria-hidden="true" />
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Clear component selection"
            className="focus-ring hover-band rounded-md border p-1"
            style={{ borderColor: C.glassBorder, color: C.textSecondary }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <p
        className={`mt-1.5 text-[12px] font-medium leading-snug md:mt-2 md:text-[12.5px] ${
          mobileExpanded ? '' : 'line-clamp-2 md:line-clamp-none'
        }`}
        style={{ color: C.textPrimary }}
      >
        <MathText text={record.summary} />
      </p>
      <p
        className={`mt-1.5 text-[11.5px] leading-relaxed ${mobileExpanded ? 'block' : 'hidden md:block'}`}
        style={{ color: C.textSecondary }}
      >
        <MathText text={record.detail} />
      </p>

      {/* Live Telemetry */}
      {entries.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-1.5 md:mt-2.5">
          {entries.map(([k, v], idx) => (
            <div
              key={k}
              className={`rounded-xl border px-2 py-1 md:px-2.5 md:py-1.5 ${
                !mobileExpanded && idx >= 2 ? 'hidden md:block' : ''
              }`}
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
            >
              <div className="truncate text-[10px]" style={{ color: C.textMuted }}>
                <MathText text={TELEMETRY_LABELS[k] ?? k} />
              </div>
              <div className="font-mono text-[11.5px] font-bold" style={{ color: C.textPrimary }}>
                {String(v)}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Governing Equation */}
      {record.equation && (
        <EquationBlock
          equation={record.equation}
          label="Governing Equation"
          compact
          className={`mt-2.5 ${mobileExpanded ? 'block' : 'hidden md:block'}`}
        />
      )}

      {/* 3-Tier Provenance Badges */}
      {record.provenance.length > 0 && (
        <div className={`mt-2.5 flex-wrap gap-1 ${mobileExpanded ? 'flex' : 'hidden md:flex'}`}>
          {record.provenance.map((p) => {
            const st = TIER_STYLE[p.tier];
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpenProvenance(p.id)}
                className="focus-ring inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: st.bg,
                  color: st.color,
                  borderColor: st.border,
                }}
              >
                {st.label} · {p.label}
                <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}

      {/* Actions */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 md:mt-3">
        {onToggleGhost && (
          <button
            type="button"
            onClick={onToggleGhost}
            aria-pressed={ghostActive}
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold tracking-wider"
            style={{
              borderColor: ghostActive ? C.accentPrimary : C.glassBorder,
              color: ghostActive ? C.accentPrimary : C.textPrimary,
              backgroundColor: ghostActive ? C.chipBg : C.bgElevated,
            }}
          >
            <Layers className="h-3 w-3" aria-hidden="true" />
            {ghostActive ? 'Ghosting' : 'Ghost'}
          </button>
        )}
        {onToggleIsolate && (
          <button
            type="button"
            onClick={onToggleIsolate}
            aria-pressed={isolateActive}
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold tracking-wider"
            style={{
              borderColor: isolateActive ? C.accentPrimary : C.glassBorder,
              color: isolateActive ? C.accentPrimary : C.textPrimary,
              backgroundColor: isolateActive ? C.chipBg : C.bgElevated,
            }}
          >
            <Eye className="h-3 w-3" aria-hidden="true" />
            {isolateActive ? 'Show all' : 'Isolate'}
          </button>
        )}
        <button
          type="button"
          onClick={() => onFocusCamera(record.presetId)}
          className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold tracking-wider md:px-3"
          style={{
            borderColor: C.glassBorder,
            color: C.textPrimary,
            backgroundColor: C.bgElevated,
          }}
        >
          <Maximize2 className="h-3 w-3" aria-hidden="true" />
          <span className="md:hidden">Frame</span>
          <span className="hidden md:inline">Focus camera</span>
        </button>

        {isTray && (
          <button
            type="button"
            onClick={onToggleTrayExtract}
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-3 py-1 font-mono text-[10px] font-bold tracking-wider"
            style={{
              borderColor: trayExtractEnabled ? C.accentPrimary : C.glassBorder,
              color: trayExtractEnabled ? C.accentPrimary : C.textSecondary,
              backgroundColor: C.bgElevated,
            }}
          >
            {trayExtractEnabled ? (
              <>
                <EyeOff className="h-3 w-3" aria-hidden="true" />
                Push tray back
              </>
            ) : (
              <>
                <Box className="h-3 w-3" aria-hidden="true" />
                Pull tray out
              </>
            )}
          </button>
        )}
        {onAskGibbs && (
          <button
            type="button"
            onClick={() =>
              onAskGibbs(`Explain ${record.tag} (${record.title}) and its live telemetry in this operating state.`)
            }
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-3 py-1 font-mono text-[10px] font-bold tracking-wider"
            style={{
              borderColor: C.chipBorder,
              color: C.chipText,
              backgroundColor: C.chipBg,
            }}
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            Ask Gibbs
          </button>
        )}
      </div>
    </aside>
  );
}
