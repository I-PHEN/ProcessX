'use client';

import { useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronUp, Eye, Layers, Maximize2, Sparkles, X } from 'lucide-react';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { C } from '@/lib/design/tokens';
import type { HxComponentRecord } from '@/lib/heatExchanger/schema';

const HX_TIER_STYLE: Record<HxComponentRecord['tier'], { label: string; bg: string; text: string }> = {
  core: { label: 'CORE SHELL/BUNDLE', bg: 'rgba(245, 158, 11, 0.14)', text: C.accentPrimary },
  hydraulic: { label: 'HYDRAULICS', bg: 'rgba(14, 165, 233, 0.14)', text: '#38bdf8' },
  instrumentation: { label: 'INSTRUMENT', bg: 'rgba(22, 163, 74, 0.14)', text: C.statusSuccess },
};

const HX_TELEMETRY_LABELS: Record<string, string> = {
  dutyMW: 'Duty Q (MW)',
  uOverallWm2K: 'Overall Uo (W/(m²·K))',
  shellDpKPa: 'Shell ΔPs (kPa)',
  tubeDpKPa: 'Tube ΔPt (kPa)',
  reShell: 'Shell Re_s',
  reTube: 'Tube Re_t',
  hoWm2K: 'Shell h_o (W/(m²·K))',
  hiWm2K: 'Tube h_i (W/(m²·K))',
  tHotInC: 'Hot In (°C)',
  tHotOutC: 'Hot Out (°C)',
  tColdInC: 'CW In (°C)',
  tColdOutC: 'CW Out (°C)',
  targetMaxC: 'Spec Max (°C)',
  activeTubes: 'Active Tubes',
  pluggedPct: 'Plugged (%)',
  foulingPct: 'Rf Share (%)',
  cleanlinessPct: 'Cleanliness (%)',
  vTubeMs: 'Tube Vel (m/s)',
  vShellMs: 'Shell Vel (m/s)',
  baffleCount: 'Baffles Nb',
  baffleCutPct: 'Baffle Cut (%)',
  baffleSpacingMm: 'Spacing (mm)',
  Jc: 'Bell Jc',
  Jb: 'Bypass Jb',
  Jl: 'Leakage Jl',
  bypassPct: 'Bypass (%)',
  tubePasses: 'Tube Passes',
  arrangement: 'Flow',
  ftFactor: 'Bowman Ft',
  tubesPerPass: 'Tubes / Pass',
  areaActiveM2: 'Active Ao (m²)',
  mHotKgS: 'Toluene Flow (kg/s)',
  mColdKgS: 'CW Flow (kg/s)',
  shellFilmPct: 'Shell Film (%)',
  lmtdC: 'LMTD (°C)',
  effectiveDtC: 'Ft·LMTD (°C)',
  effectivenessPct: 'Effectiveness ε (%)',
  shellPressureBar: 'Shell P (bar)',
  tubePressureBar: 'Tube P (bar)',
};

export interface HeatExchangerInspectorProps {
  record: HxComponentRecord | null;
  open: boolean;
  onClose: () => void;
  onFocusCamera: (presetId: string) => void;
  onOpenProvenance: (provenanceId: string) => void;
  ghostActive?: boolean;
  isolateActive?: boolean;
  onToggleGhost?: () => void;
  onToggleIsolate?: () => void;
  onAskGibbs?: (prompt: string) => void;
}

export function HeatExchangerInspector({
  record,
  open,
  onClose,
  onFocusCamera,
  onOpenProvenance,
  ghostActive = false,
  isolateActive = false,
  onToggleGhost,
  onToggleIsolate,
  onAskGibbs,
}: HeatExchangerInspectorProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (!open) return null;

  if (!record) {
    return (
      <aside
        className="glass-strong absolute inset-x-2 bottom-2 top-auto z-40 rounded-[20px] p-3.5 md:inset-x-auto md:bottom-auto md:left-3 md:top-[104px] md:z-20 md:w-[280px] md:p-4"
        aria-label="Heat exchanger hardware overview"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11.5px] font-medium" style={{ color: C.textMuted }}>
              Click to inspect
            </div>
            <h2 className="mt-0.5 text-[14.5px] font-bold" style={{ color: C.textPrimary }}>
              TEMA-AES Cooler E-100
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
          Click the copper tube bundle, segmental baffles, front channel head, tubesheets, nozzles,
          or <code className="font-mono">TI-201 / PI-201</code> gauges — or use <strong style={{ color: C.textPrimary }}>PARTS</strong>{' '}
          — to inspect live Bell–Delaware and ε–NTU telemetry.
        </p>
      </aside>
    );
  }

  const tierStyle = HX_TIER_STYLE[record.tier] ?? HX_TIER_STYLE.core;
  const entries = Object.entries(record.liveValues).slice(0, 6);
  const mobileExpanded = expandedId === record.id;

  return (
    <aside
      className={`glass-strong absolute inset-x-2 bottom-2 top-auto z-40 overflow-y-auto rounded-[20px] md:inset-x-auto md:bottom-auto md:left-3 md:top-[104px] md:z-20 md:max-h-[calc(100vh-195px)] md:w-[292px] md:p-4 ${
        mobileExpanded ? 'max-h-[54dvh] p-3' : 'max-h-[30dvh] p-2.5'
      }`}
      aria-label={`Hardware inspector for ${record.title}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="rounded-full border px-2 py-0.5 text-[10px] font-medium md:text-[11.5px]"
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.accentPrimary }}
            >
              {record.tag}
            </span>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-medium md:text-[11.5px]"
              style={{ backgroundColor: tierStyle.bg, color: tierStyle.text }}
            >
              {tierStyle.label}
            </span>
          </div>
          <h2 className="mt-0.5 truncate text-[14px] font-bold leading-snug md:mt-1.5 md:whitespace-normal md:text-[14.5px]" style={{ color: C.textPrimary }}>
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
            aria-label="Hide hardware inspector"
            className="focus-ring hover-band rounded-md border p-1"
            style={{ borderColor: C.glassBorder, color: C.textSecondary }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <p
        className={`mt-1.5 text-[11.5px] leading-relaxed md:text-[12px] ${
          mobileExpanded ? '' : 'line-clamp-2 md:line-clamp-none'
        }`}
        style={{ color: C.textSecondary }}
      >
        <MathText text={record.summary} />
      </p>

      {entries.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-1.5 md:mt-2.5">
          {entries.map(([k, val], idx) => (
            <div
              key={k}
              className={`rounded-xl border px-2 py-1 md:py-1.5 ${!mobileExpanded && idx >= 2 ? 'hidden md:block' : ''}`}
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
            >
              <div className="truncate font-mono text-[10px] tracking-wider" style={{ color: C.textMuted }}>
                <MathText text={HX_TELEMETRY_LABELS[k] ?? k} />
              </div>
              <div className="mt-0.5 font-mono text-[11.5px] font-bold md:text-[12px]" style={{ color: C.textPrimary }}>
                {String(val)}
              </div>
            </div>
          ))}
        </div>
      )}

      <EquationBlock
        equation={record.equation}
        label="Governing Model"
        compact
        className={`mt-2.5 ${mobileExpanded ? 'block' : 'hidden md:block'}`}
      />

      <div className="mt-2 flex flex-wrap items-center gap-1.5 md:mt-2.5">
        {onToggleGhost && (
          <button
            type="button"
            onClick={onToggleGhost}
            aria-pressed={ghostActive}
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold"
            style={{
              borderColor: ghostActive ? C.accentPrimary : C.glassBorder,
              backgroundColor: ghostActive ? C.chipBg : C.bgBase,
              color: ghostActive ? C.accentPrimary : C.textPrimary,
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
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold"
            style={{
              borderColor: isolateActive ? C.accentPrimary : C.glassBorder,
              backgroundColor: isolateActive ? C.chipBg : C.bgBase,
              color: isolateActive ? C.accentPrimary : C.textPrimary,
            }}
          >
            <Eye className="h-3 w-3" aria-hidden="true" />
            {isolateActive ? 'Show all' : 'Isolate'}
          </button>
        )}
        <button
          type="button"
          onClick={() => onFocusCamera(record.cameraPreset)}
          className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold"
          style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textPrimary }}
        >
          <Maximize2 className="h-3 w-3" aria-hidden="true" />
          Frame part
        </button>

        {onAskGibbs && (
          <button
            type="button"
            onClick={() =>
              onAskGibbs(`Explain ${record.tag} (${record.title}) in the current E-100 operating state.`)
            }
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold"
            style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            Ask Gibbs
          </button>
        )}

        {record.provenanceIds.map((pid) => (
          <button
            key={pid}
            type="button"
            onClick={() => onOpenProvenance(pid)}
            className={`focus-ring hover-band items-center gap-0.5 rounded-full border px-2 py-1 font-mono text-[10px] font-bold ${
              mobileExpanded ? 'inline-flex' : 'hidden md:inline-flex'
            }`}
            style={{ borderColor: C.glassBorder, color: C.textSecondary }}
          >
            {pid}
            <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
          </button>
        ))}
      </div>
    </aside>
  );
}
