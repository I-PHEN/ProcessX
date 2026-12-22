'use client';

import { useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronUp, Eye, Layers, Maximize2, Sparkles, X } from 'lucide-react';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { C } from '@/lib/design/tokens';
import type { FlashComponentRecord } from '@/lib/flash/schema';

const FLASH_TIER_STYLE: Record<FlashComponentRecord['tier'], { label: string; bg: string; text: string }> = {
  core: { label: 'DRUM & INTERNALS', bg: 'rgba(245, 158, 11, 0.14)', text: C.accentPrimary },
  hydraulic: { label: 'PIPING & VALVES', bg: 'rgba(14, 165, 233, 0.14)', text: '#38bdf8' },
  instrumentation: { label: 'INSTRUMENTS', bg: 'rgba(22, 163, 74, 0.14)', text: C.statusSuccess },
};

const FLASH_TELEMETRY_LABELS: Record<string, string> = {
  pressureBar: 'Drum P (bar a)',
  setPointBar: 'PIC-105 SP (bar a)',
  tempC: 'Drum T (°C)',
  feedTempC: 'Feed T (°C)',
  flashCoolingC: 'Flash cooling (°C)',
  vapourMolPct: 'Vapour (mol %)',
  poRecoveryPct: 'PO overhead (%)',
  poToColumnKgH: 'PO to T-101 (kg/h)',
  loadPct: 'Load (% of v_max)',
  npshaM: 'NPSHa (m)',
  npshrM: 'NPSHr (m)',
  marginRatio: 'NPSHa / NPSHr',
  liquidM3h: 'Liquid (m³/h)',
  levelPct: 'Level (%)',
  feedKgH: 'Feed (kg/h)',
  bubblePressureBar: 'Feed bubble P (bar)',
  inletMomentumPa: 'Nozzle ρv² (Pa)',
  momentumLimitPa: 'ρv² limit (Pa)',
  device: 'Inlet',
  demister: 'Mesh pad',
  efficiencyPct: 'Capture η (%)',
  meshDpMbar: 'Pad ΔP (mbar)',
  entrainedKgH: 'Lifted (kg/h)',
  carryOverKgH: 'Carry-over (kg/h)',
  frothTopM: 'Froth top (m)',
  residenceMin: 'Residence (min)',
  surgeToHighMin: 'Surge to LAH (min)',
  lv105Pct: 'LV-105 (%)',
  pv105Pct: 'PV-105 (%)',
  vacuum: 'Vacuum',
  vapourKgH: 'Vapour (kg/h)',
  yPoPct: 'PO in vapour (mol %)',
  meohToVapourPct: 'MeOH overhead (%)',
  pgLossKgH: 'PG lost (kg/h)',
};

export interface FlashInspectorProps {
  record: FlashComponentRecord | null;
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

export function FlashInspector({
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
}: FlashInspectorProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (!open) return null;

  if (!record) {
    return (
      <aside
        className="glass-strong cstr-inspector-aside absolute inset-x-2 bottom-2 top-auto z-40 rounded-[20px] p-3.5 md:inset-x-auto md:bottom-auto md:left-3 md:z-20 md:w-[280px] md:p-4"
        aria-label="Flash drum hardware overview"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11.5px] font-medium" style={{ color: C.textMuted }}>
              Click to inspect
            </div>
            <h2 className="mt-0.5 text-[14.5px] font-bold" style={{ color: C.textPrimary }}>
              Vacuum flash drum V-102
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
          Click the drum, the mesh pad, the vane inlet, <code className="font-mono">PV-105</code>, the level bridle or{' '}
          <code className="font-mono">P-101</code>, or use <strong style={{ color: C.textPrimary }}>PARTS</strong>, to see
          live values for that part.
        </p>
      </aside>
    );
  }

  const tierStyle = FLASH_TIER_STYLE[record.tier] ?? FLASH_TIER_STYLE.core;
  const entries = Object.entries(record.liveValues).slice(0, 6);
  const mobileExpanded = expandedId === record.id;

  return (
    <aside
      className={`glass-strong cstr-inspector-aside absolute inset-x-2 bottom-2 top-auto z-40 overflow-y-auto rounded-[20px] md:inset-x-auto md:bottom-auto md:left-3 md:z-20 md:max-h-[calc(100dvh-230px)] md:w-[292px] md:p-4 ${
        mobileExpanded ? 'max-h-[54dvh] p-3' : 'max-h-[30dvh] p-2.5'
      }`}
      aria-label={`Hardware inspector for ${record.title}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="rounded-full border px-2 py-0.5 text-[10px] font-medium md:text-[11.5px]"
              style={{
                borderColor: C.glassBorder,
                backgroundColor: tierStyle.bg,
                color: tierStyle.text,
              }}
            >
              {tierStyle.label}
            </span>
            <span className="font-mono text-[10px] font-bold" style={{ color: C.textMuted }}>
              {record.tag}
            </span>
          </div>
          <h2 className="mt-0.5 truncate text-[14px] font-bold leading-snug md:mt-1 md:whitespace-normal" style={{ color: C.textPrimary }}>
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
            aria-label="Close inspector"
            className="focus-ring hover-band shrink-0 rounded-md border p-1"
            style={{ borderColor: C.glassBorder, color: C.textSecondary }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <p
        className={`mt-1.5 text-[11.5px] leading-relaxed md:mt-2 ${
          mobileExpanded ? '' : 'line-clamp-2 md:line-clamp-none'
        }`}
        style={{ color: C.textSecondary }}
      >
        <MathText text={record.summary} />
      </p>
      <p
        className={`mt-1 text-[11px] leading-relaxed ${mobileExpanded ? 'block' : 'hidden md:block'}`}
        style={{ color: C.textMuted }}
      >
        <MathText text={record.detail} />
      </p>

      <EquationBlock
        equation={record.equation}
        label="Governing Model"
        compact
        className={`mt-2.5 ${mobileExpanded ? 'block' : 'hidden md:block'}`}
      />

      {entries.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[10px] md:mt-2.5">
          {entries.map(([k, v], idx) => (
            <div
              key={k}
              className={`rounded-lg border px-2 py-1 ${!mobileExpanded && idx >= 2 ? 'hidden md:block' : ''}`}
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
            >
              <div className="truncate text-[10px]" style={{ color: C.textMuted }}>
                <MathText text={FLASH_TELEMETRY_LABELS[k] ?? k} />
              </div>
              <strong style={{ color: C.textPrimary }}>
                {typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}
              </strong>
            </div>
          ))}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5 md:mt-3">
        {onToggleGhost && (
          <button
            type="button"
            onClick={onToggleGhost}
            aria-pressed={ghostActive}
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold"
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
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold"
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
          onClick={() => onFocusCamera(record.cameraPreset)}
          className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold"
          style={{ borderColor: C.glassBorder, color: C.textPrimary }}
        >
          <Maximize2 className="h-3 w-3" aria-hidden="true" />
          Frame part
        </button>
        {onAskGibbs && (
          <button
            type="button"
            onClick={() =>
              onAskGibbs(`Explain ${record.tag} (${record.title}) and what it is doing in V-102 right now.`)
            }
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold"
            style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            Ask Gibbs
          </button>
        )}
      </div>

      {record.provenanceIds.length > 0 && (
        <div
          className={`mt-2.5 flex-wrap gap-1 border-t pt-2 ${mobileExpanded ? 'flex' : 'hidden md:flex'}`}
          style={{ borderColor: C.glassBorder }}
        >
          {record.provenanceIds.map((pid) => (
            <button
              key={pid}
              type="button"
              onClick={() => onOpenProvenance(pid)}
              className="focus-ring inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold"
              style={{ borderColor: C.glassBorder, color: C.accentPrimary }}
            >
              {pid}
              <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}
