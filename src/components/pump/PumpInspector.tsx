'use client';

import { ArrowUpRight, Maximize2, Sparkles, X } from 'lucide-react';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { C } from '@/lib/design/tokens';
import type { PumpComponentRecord } from '@/lib/pump/schema';

const PUMP_TIER_STYLE: Record<PumpComponentRecord['tier'], { label: string; bg: string; text: string }> = {
  core: { label: 'PUMP & DRIVE', bg: 'rgba(245, 158, 11, 0.14)', text: C.accentPrimary },
  hydraulic: { label: 'PIPING & VALVES', bg: 'rgba(14, 165, 233, 0.14)', text: '#38bdf8' },
  instrumentation: { label: 'INSTRUMENTS', bg: 'rgba(22, 163, 74, 0.14)', text: C.statusSuccess },
};

const PUMP_TELEMETRY_LABELS: Record<string, string> = {
  flowM3h: 'Flow (m³/h)',
  flowLs: 'Flow (L/s)',
  totalFlowM3h: 'Total flow (m³/h)',
  flowPerPumpM3h: 'Per pump (m³/h)',
  headM: 'Head (m)',
  shutoffHeadM: 'Shut-off head (m)',
  bepRatio: 'Q / Q_BEP',
  region: 'Region',
  radialLoadN: 'Radial load (N)',
  dischargeBarG: 'Discharge (barg)',
  suctionBarG: 'Suction (barg)',
  diameterMm: 'Impeller Ø (mm)',
  speedRpm: 'Speed (rpm)',
  rotation: 'Rotation',
  tipSpeedMs: 'Tip speed (m/s)',
  efficiencyPct: 'Efficiency η (%)',
  nq: 'Specific speed n_q',
  clearanceMm: 'Clearance (mm)',
  extraLeakageM3h: 'Extra leakage (m³/h)',
  efficiencyLossPts: 'η lost (points)',
  sealChamberBarG: 'Seal chamber (barg)',
  liquidTempC: 'Liquid T (°C)',
  flushPlan: 'Flush',
  vibrationMmS: 'Vibration (mm/s)',
  zone: 'ISO zone',
  shaftPowerKW: 'Shaft power (kW)',
  motorLoadPct: 'Motor load (%)',
  motorCurrentA: 'Current (A)',
  motorEfficiencyPct: 'Motor η (%)',
  frequencyHz: 'Frequency (Hz)',
  electricalKW: 'Electrical (kW)',
  annualMWh: 'Energy (MWh/yr)',
  levelM: 'Level (m)',
  pressureKPa: 'Gas space (kPa abs)',
  vapourPressureKPa: 'Vapour P (kPa)',
  gasVolPct: 'Free gas (%)',
  hv101Pct: 'HV-101 (%)',
  strainerBlockedPct: 'Strainer blocked (%)',
  strainerDpKPa: 'Strainer ΔP (kPa)',
  suctionFrictionM: 'Suction losses (m)',
  velocityMs: 'Velocity (m/s)',
  npshaM: 'NPSHa (m)',
  npshrM: 'NPSHr (m)',
  marginRatio: 'NPSHa / NPSHr',
  cavitation: 'Cavitation',
  openingPct: 'Opening (%)',
  valveDpBar: 'Valve ΔP (bar)',
  valveLossKW: 'Burnt in valve (kW)',
  vfdAltSavingKW: 'VFD saving (kW)',
  pumpsRunning: 'Pumps running',
};

export interface PumpInspectorProps {
  record: PumpComponentRecord | null;
  open: boolean;
  onClose: () => void;
  onFocusCamera: (presetId: string) => void;
  onOpenProvenance: (provenanceId: string) => void;
  onAskGibbs?: (prompt: string) => void;
}

export function PumpInspector({
  record,
  open,
  onClose,
  onFocusCamera,
  onOpenProvenance,
  onAskGibbs,
}: PumpInspectorProps) {
  if (!open) return null;

  if (!record) {
    return (
      <aside
        className="glass-strong cstr-inspector-aside absolute inset-x-2 bottom-2 top-auto z-40 rounded-[20px] p-3.5 md:inset-x-auto md:bottom-auto md:left-3 md:z-20 md:w-[280px] md:p-4"
        aria-label="Pump hardware overview"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11.5px] font-medium" style={{ color: C.textMuted }}>
              Click to inspect
            </div>
            <h2 className="mt-0.5 text-[14.5px] font-bold" style={{ color: C.textPrimary }}>
              Feed pump skid P-100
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
          Click the volute, impeller, strainer, <code className="font-mono">HV-101</code>, the gauges or{' '}
          <code className="font-mono">FV-100</code>, or use <strong style={{ color: C.textPrimary }}>PARTS</strong>, to see
          live pump values for that part.
        </p>
      </aside>
    );
  }

  const tierStyle = PUMP_TIER_STYLE[record.tier] ?? PUMP_TIER_STYLE.core;
  const entries = Object.entries(record.liveValues).slice(0, 6);

  return (
    <aside
      className="glass-strong cstr-inspector-aside absolute inset-x-2 bottom-2 top-auto z-40 max-h-[42dvh] overflow-y-auto rounded-[20px] p-3.5 md:inset-x-auto md:bottom-auto md:left-3 md:z-20 md:w-[292px] md:p-4"
      aria-label={`Hardware inspector for ${record.title}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="rounded-full border px-2 py-0.5 text-[11.5px] font-medium"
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
          <h2 className="mt-1 text-[14px] font-bold leading-snug" style={{ color: C.textPrimary }}>
            {record.title}
          </h2>
        </div>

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

      <p className="mt-2 text-[11.5px] leading-relaxed" style={{ color: C.textSecondary }}>
        <MathText text={record.summary} />
      </p>
      <p className="mt-1 text-[11px] leading-relaxed" style={{ color: C.textMuted }}>
        <MathText text={record.detail} />
      </p>

      <EquationBlock equation={record.equation} label="Governing Model" compact className="mt-2.5" />

      {entries.length > 0 && (
        <div className="mt-2.5 grid grid-cols-2 gap-1.5 font-mono text-[10px]">
          {entries.map(([k, v]) => (
            <div
              key={k}
              className="rounded-lg border px-2 py-1"
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
            >
              <div className="truncate text-[10px]" style={{ color: C.textMuted }}>
                <MathText text={PUMP_TELEMETRY_LABELS[k] ?? k} />
              </div>
              <strong style={{ color: C.textPrimary }}>
                {typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}
              </strong>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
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
              onAskGibbs(`Explain ${record.tag} (${record.title}) and what it is doing at P-100's current operating point.`)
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
        <div className="mt-2.5 flex flex-wrap gap-1 border-t pt-2" style={{ borderColor: C.glassBorder }}>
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
