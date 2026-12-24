'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Flame,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { C } from '@/lib/design/tokens';
import type {
  FailureEnvelopeReport,
  FailureSeverity,
  StressPresetSpec,
} from '@/lib/machine/blockSpec';

export interface FailureConsequencePanelProps<TInput extends Record<string, unknown>> {
  unitTag: string;
  baselineInput: TInput;
  stressPresets: ReadonlyArray<StressPresetSpec<TInput>>;
  report: FailureEnvelopeReport;
  onApplyInput: (next: TInput) => void;
  onResetToBaseline: () => void;
  onAskGibbs?: (prompt: string) => void;
}

const SEVERITY_STYLE: Record<
  FailureSeverity,
  { label: string; color: string; bg: string; border: string }
> = {
  normal: {
    label: 'In envelope',
    color: C.statusSuccess,
    bg: 'rgba(22,163,74,0.08)',
    border: 'rgba(22,163,74,0.35)',
  },
  caution: {
    label: 'Caution',
    color: C.statusWarning,
    bg: 'rgba(245,158,11,0.10)',
    border: 'rgba(245,158,11,0.45)',
  },
  trip: {
    label: 'Interlock trip',
    color: C.statusError,
    bg: 'rgba(239,68,68,0.10)',
    border: 'rgba(239,68,68,0.50)',
  },
  damage: {
    label: 'Damage risk',
    color: C.statusError,
    bg: 'rgba(239,68,68,0.14)',
    border: C.statusError,
  },
};

/**
 * Compact, zero-blur Break-It stress strip and deterministic failure-economics card
 * driven directly by a unit's MachineBlockSpec.
 */
export function FailureConsequencePanel<TInput extends Record<string, unknown>>({
  unitTag,
  baselineInput,
  stressPresets,
  report,
  onApplyInput,
  onResetToBaseline,
  onAskGibbs,
}: FailureConsequencePanelProps<TInput>) {
  const tone = SEVERITY_STYLE[report.severity];
  const isNormal = report.severity === 'normal';

  return (
    <div
      // The shell hides this in Prove: it names the fix.
      data-break-it
      className="space-y-2 rounded-[14px] border p-2.5"
      style={{
        borderColor: isNormal ? C.glassBorder : tone.border,
        backgroundColor: C.bgBase,
      }}
      aria-label={`${unitTag} stress test and failure cost`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-semibold" style={{ color: C.textPrimary }}>
          {isNormal ? (
            <Flame className="h-3.5 w-3.5 shrink-0" style={{ color: C.statusWarning }} aria-hidden="true" />
          ) : report.severity === 'caution' ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: tone.color }} aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" style={{ color: tone.color }} aria-hidden="true" />
          )}
          <span className="truncate">Break-It &amp; Failure Cost</span>
        </div>

        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold"
          style={{
            color: tone.color,
            backgroundColor: tone.bg,
            borderColor: tone.border,
          }}
        >
          {isNormal && <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />}
          {tone.label}
        </span>
      </div>

      {/* 1-tap Break-It stress triggers */}
      <div className="flex flex-wrap items-center gap-1.5">
        {stressPresets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            title={preset.tagline}
            onClick={() => onApplyInput({ ...baselineInput, ...preset.patch })}
            className="focus-ring hover-band rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition-colors"
            style={{
              borderColor: C.glassBorder,
              backgroundColor: C.bgElevated,
              color: C.textPrimary,
            }}
          >
            {preset.label}
          </button>
        ))}

        {!isNormal && (
          <button
            type="button"
            onClick={onResetToBaseline}
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-medium"
            style={{
              borderColor: C.accentPrimary,
              backgroundColor: C.bgElevated,
              color: C.accentPrimary,
            }}
          >
            <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
            Restore
          </button>
        )}
      </div>

      {/* Live failure consequence & economics readout when outside normal envelope */}
      {!isNormal && (
        <div className="space-y-2 pt-0.5">
          <div className="grid grid-cols-3 gap-1.5">
            <div
              className="rounded-lg border px-2 py-1.5"
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}
            >
              <div className="text-[9.5px]" style={{ color: C.textMuted }}>
                Est. repair
              </div>
              <div className="font-mono text-[12px] font-bold" style={{ color: tone.color }}>
                ${report.totalRepairUsd.toLocaleString()}
              </div>
            </div>
            <div
              className="rounded-lg border px-2 py-1.5"
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}
            >
              <div className="text-[9.5px]" style={{ color: C.textMuted }}>
                Downtime
              </div>
              <div className="font-mono text-[12px] font-bold" style={{ color: C.textPrimary }}>
                {report.totalDowntimeHrs} h
              </div>
            </div>
            <div
              className="rounded-lg border px-2 py-1.5"
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}
            >
              <div className="text-[9.5px]" style={{ color: C.textMuted }}>
                Interlock
              </div>
              <div
                className="font-mono text-[11px] font-bold"
                style={{ color: report.interlockTripped ? C.statusError : C.statusWarning }}
              >
                {report.interlockTripped ? 'Tripped' : 'Watch'}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            {report.consequences.slice(0, 2).map((item) => (
              <div
                key={item.code}
                className="rounded-lg border px-2.5 py-2 text-[10.5px] leading-snug"
                style={{
                  borderColor: item.severity === 'caution' ? C.glassBorder : tone.border,
                  backgroundColor: C.bgElevated,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: C.textPrimary }}>
                    {item.title}
                  </span>
                  <span className="shrink-0 font-mono text-[9.5px]" style={{ color: C.textMuted }}>
                    ${item.estimatedRepairUsd.toLocaleString()} · {item.estimatedDowntimeHrs}h
                  </span>
                </div>
                <p className="mt-0.5" style={{ color: C.textSecondary }}>
                  {item.mechanism} {item.damageState}
                </p>
                <p className="mt-0.5" style={{ color: C.textPrimary }}>
                  <span className="font-semibold">Fix:</span> {item.operatorAction}
                </p>
              </div>
            ))}
          </div>

          {onAskGibbs && (
            <button
              type="button"
              onClick={() =>
                onAskGibbs(
                  `${unitTag} is showing ${report.consequences[0]?.title ?? 'an active fault'} (est. $${report.totalRepairUsd.toLocaleString()} repair, ${report.totalDowntimeHrs} h downtime). Explain what is failing physically and how to recover safely.`,
                )
              }
              className="focus-ring hover-band inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-medium"
              style={{
                borderColor: C.accentPrimary,
                backgroundColor: C.bgElevated,
                color: C.accentPrimary,
              }}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Ask Gibbs how to recover
            </button>
          )}
        </div>
      )}
    </div>
  );
}
