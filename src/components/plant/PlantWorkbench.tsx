'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  Flame,
  Pin,
  PinOff,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { SavePlantButton } from '@/components/account/SavePlantButton';
import { OperateSlider } from '@/components/lab/OperateSlider';
import { EquationBlock, formatSciNotation, MathText } from '@/components/ui/MathText';
import { SliderLabel } from '@/components/ui/SliderLabel';
import autopsyCatalogJson from '@/data/plant/autopsy-cases.json';
import { MODE_NAME } from '@/lib/arena/modes';
import type { ArenaMode } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';
import {
  BASELINE_V102_INPUT,
  PLANT_MW,
  PLANT_SPEC,
  type PlantAutopsyCase,
  type PlantAutopsyCasesCatalog,
  type PlantFocusId,
  type PlantInput,
  type PlantResult,
} from '@/lib/plant/schema';
import type { TankSimRunner } from '@/lib/plant/tankRunner';
import { standingAlarms, type TankId } from '@/lib/plant/tanks';
import { PlantTanksPanel } from './PlantTanksPanel';

export type PlantWorkbenchTab = 'operate' | 'tanks' | 'streams' | 'autopsy' | 'sources';

const autopsyCatalog = autopsyCatalogJson as PlantAutopsyCasesCatalog;

export function checkPlantAutopsyRecovery(
  ac: PlantAutopsyCase,
  res: PlantResult,
): { passed: boolean; checks: Array<{ label: string; ok: boolean; value: string }> } {
  const c = ac.recoveryCriteria;
  const checks: Array<{ label: string; ok: boolean; value: string }> = [];

  if (c.maxS3TempC !== undefined) {
    checks.push({
      label: `T(S-3) ≤ ${c.maxS3TempC.toFixed(0)} °C`,
      ok: res.streams.s3.tempC <= c.maxS3TempC,
      value: `${res.streams.s3.tempC.toFixed(1)} °C`,
    });
  }
  if (c.maxFloodFrac !== undefined) {
    checks.push({
      label: `T-101 Flood ≤ ${(c.maxFloodFrac * 100).toFixed(0)}%`,
      ok: res.t101.maxFloodFrac <= c.maxFloodFrac,
      value: `${(res.t101.maxFloodFrac * 100).toFixed(1)}%`,
    });
  }
  if (c.minR100Conv !== undefined) {
    checks.push({
      label: `R-100 Conv X_A ≥ ${(c.minR100Conv * 100).toFixed(0)}%`,
      ok: res.r100.conversion >= c.minR100Conv,
      value: `${(res.r100.conversion * 100).toFixed(1)}%`,
    });
  }
  if (c.maxR100PressureBar !== undefined) {
    checks.push({
      label: `R-100 P ≤ ${c.maxR100PressureBar.toFixed(1)} bar`,
      ok: res.r100.safety.vesselPressureBar <= c.maxR100PressureBar,
      value: `${res.r100.safety.vesselPressureBar.toFixed(2)} bar`,
    });
  }
  if (c.maxPoSlipKgH !== undefined) {
    checks.push({
      label: `PO Slip ≤ ${c.maxPoSlipKgH.toFixed(0)} kg/h`,
      ok: res.t101.poSlipOverheadKgH <= c.maxPoSlipKgH,
      value: `${res.t101.poSlipOverheadKgH.toFixed(0)} kg/h`,
    });
  }
  if (c.minPgProdKgH !== undefined) {
    checks.push({
      label: `PG Output ≥ ${c.minPgProdKgH.toFixed(0)} kg/h`,
      ok: res.pgProdKgH >= c.minPgProdKgH,
      value: `${res.pgProdKgH.toFixed(0)} kg/h`,
    });
  }
  if (c.minXd !== undefined) {
    checks.push({
      label: `Distillate xD ≥ ${(c.minXd * 100).toFixed(0)}%`,
      ok: res.t101.xD >= c.minXd,
      value: `${(res.t101.xD * 100).toFixed(1)}%`,
    });
  }

  return {
    passed: checks.length > 0 && checks.every((x) => x.ok),
    checks,
  };
}

export interface PlantWorkbenchProps {
  open: boolean;
  onClose: () => void;
  mode: ArenaMode;
  tab: PlantWorkbenchTab;
  onTabChange: (tab: PlantWorkbenchTab) => void;
  focusedUnit: PlantFocusId;
  onFocusUnit: (unit: PlantFocusId) => void;
  input: PlantInput;
  onInputChange: (next: PlantInput) => void;
  result: PlantResult;
  baselineInput: PlantInput | null;
  onPinBaseline: () => void;
  onClearBaseline: () => void;
  onTriggerScenario: (id: 'baseline' | 'foul_flood' | 'quench_po' | 'runaway') => void;
  onResetToBaseline: () => void;
  activeAutopsyId: string | null;
  onLoadAutopsyCase: (ac: PlantAutopsyCase) => void;
  onClearAutopsyCase: () => void;
  revealedClueCount: number;
  onRevealAutopsyClue: (caseId: string, nextCount: number) => void;
  autopsySolvedIds: string[];
  onMarkAutopsySolved: (caseId: string) => void;
  onAskGibbs: (prompt: string) => void;
  /** Running tank farm behind the Tanks tab. */
  tankRunner?: TankSimRunner;
  /** Shown above the tank farm controls (the shift of the day). */
  tanksTopSlot?: React.ReactNode;
  onViewTank?: (id: TankId) => void;
  /** Fly the camera to V-102. */
  onViewV102?: () => void;
}

/** Re-renders only when the count of alarms an operator has not acknowledged changes. */
function useUnackedTankAlarms(runner?: TankSimRunner): number {
  return useSyncExternalStore(
    runner?.subscribe ?? noopSubscribe,
    () => (runner ? standingAlarms(runner.state).filter((a) => !a.acked).length : 0),
    () => 0,
  );
}
const noopSubscribe = () => () => {};

const PLANT_PROVENANCE_CARDS = [
  {
    id: 'r100_fogler',
    title: 'R-100 kinetics and multiple steady states',
    source: 'Fogler Ch. 11–12 · PO + H2O -> PG (0.05 wt% H2SO4)',
    equation: 'k(T) = (8.48×10¹²/3600)·exp(−75,360 / R·T),   Q_gen = F₀·C_A0·X_A·(−ΔH_rxn)',
    detail:
      'Solved via solveCstrSteadyState(): Arrhenius hydrolysis, Nagata/Rushton agitation & Rankine vortex, Chilton–Drew–Jebens film transfer, and API 520 PSV-100 relief.',
  },
  {
    id: 'e100_bell_delaware',
    title: 'E-100 Bell–Delaware and Kays–London',
    source: 'Taborek Bell–Delaware · Gnielinski · ε–NTU (80 tubes × 2.4 m)',
    equation: '1/U_o = 1/h_o + R_w + R_f + (d_o/d_i)/h_i,   Q = ε·C_min·(T_h,in − T_c,in)',
    detail:
      'Accepts live S-2 effluent flow and temperature directly from R-100; computes Jc, Jl, Jb, Jr, Js crossflow, fouling share, and conditions S-3 temperature before T-101.',
  },
  {
    id: 'v102_flash',
    title: 'V-102 vacuum flash and Souders–Brown',
    source: 'Modified Raoult (NIST Antoine, γ) · Rachford–Rice · GPSA Souders–Brown with mesh pad',
    equation: 'Σ z_i(K_i − 1)/(1 + V(K_i − 1)) = 0,   u_max = K·√[(ρ_L − ρ_V)/ρ_V]',
    detail:
      'Flashes S-3 adiabatically at the PIC-105 setpoint, sends S-6 vapour to E-106 and S-7 liquid through P-101 to T-101; checks vapour load, carry-over, residence time and P-101 NPSH.',
  },
  {
    id: 't101_vacuum_fair',
    title: 'T-101 equilibrium and Fair vacuum hydraulics',
    source: 'NIST Antoine (PO/MeOH/H2O/PG) · Lewis–Sorel CMO · Fair (1961) & Kister',
    equation: 'q = (H_V − H_F)/λ_avg,   u_f = C_sb·F_sys·(σ/0.020)^0.2·√[(ρ_L − ρ_V)/ρ_V]',
    detail:
      'Computes feed bubble point T_bub and quality q from S-7 enthalpy, plus Fair sieve-tray jet flooding with Kister glycol foaming F_sys = 0.85 and flash-feed derating.',
  },
  {
    id: 'plant_closure',
    title: 'Exact four-species plant closure',
    source: 'MW(PO) + MW(H2O) = 58.080 + 18.015 = 76.095 g/mol = MW(PG)',
    equation: 'm_S1 = m_S4 + m_S5 + m_S6 + m_vent,   ΣH_in + ΣQ_in = ΣH_out + ΣQ_out',
    detail:
      'Sequential conservation verified every solve: S-1 → S-4 + S-5 + S-6 + S-VENT (<1e-10 relative mass and energy closure).',
  },
];

interface CascadeStep {
  unit: string;
  severity: 'critical' | 'warning';
  title: string;
  detail: string;
}

function buildCascadeSteps(res: PlantResult): CascadeStep[] {
  const steps: CascadeStep[] = [];
  if (res.r100.safety.psvLiftFrac > 0.01 || res.r100.tempC >= 95) {
    steps.push({
      unit: 'R-100 → E-100',
      severity: 'critical',
      title: 'Thermal runaway',
      detail: `Reactor reached ${res.r100.tempC.toFixed(1)} °C (${res.r100.safety.vesselPressureBar.toFixed(2)} bar), saturating E-100 and pushing S-3 to ${res.streams.s3.tempC.toFixed(1)} °C.`,
    });
  }
  if (res.r100.conversion < PLANT_SPEC.r100MinConv) {
    steps.push({
      unit: 'R-100 → T-101',
      severity: 'warning',
      title: 'Conversion collapses, PO slips through',
      detail: `Conversion fell to ${(res.r100.conversion * 100).toFixed(1)}%, sweeping ${res.t101.poSlipOverheadKgH.toFixed(0)} kg/h unreacted PO through S-2/S-3 into T-101 overhead.`,
    });
  }
  if (res.v102) {
    const v = res.v102;
    if (res.warnings.includes('V102_VACUUM_LOST')) {
      steps.push({
        unit: 'V-102',
        severity: 'critical',
        title: 'Vacuum lost, drum stops flashing',
        detail: `With no vacuum V-102 floats to ${v.actualPressureBar.toFixed(2)} bar, so only ${v.poRecoveryPct.toFixed(0)}% of the PO flashes off and ${v.poToColumnKgH.toFixed(0)} kg/h goes on to T-101 in S-7.`,
      });
    } else if (res.warnings.includes('V102_PO_SLIP')) {
      steps.push({
        unit: 'V-102 → S-7',
        severity: 'warning',
        title: 'Too much PO reaches the column',
        detail: `V-102 at ${v.actualPressureBar.toFixed(2)} bar and ${v.core.tempC.toFixed(1)} °C leaves ${v.poToColumnKgH.toFixed(0)} kg/h PO in S-7 for T-101 to strip.`,
      });
    }
    if (res.warnings.includes('V102_CARRY_OVER')) {
      steps.push({
        unit: 'V-102 → S-6',
        severity: 'warning',
        title: 'Liquid carries over to the vacuum system',
        detail: `${v.carryOverKgH.toFixed(1)} kg/h of drum liquid leaves with the vapour (load ${(v.loadFrac * 100).toFixed(0)}% of Souders–Brown), taking ${v.pgLossKgH.toFixed(1)} kg/h PG with it.`,
      });
    }
    if (res.warnings.includes('V102_NPSH_LOW')) {
      steps.push({
        unit: 'V-102 → P-101',
        severity: 'critical',
        title: 'P-101 short of NPSH',
        detail: `Saturated drum liquid gives P-101 only ${v.npshaM.toFixed(2)} m NPSHa against ${v.npshrM.toFixed(2)} m required.`,
      });
    }
  }
  const colFeed = res.streams.s7;
  if (colFeed.vaporFrac > 0.005) {
    steps.push({
      unit: res.v102 ? 'V-102 → S-7' : 'E-100 → S-3',
      severity: 'critical',
      title: 'Feed flashes to vapour',
      detail: `Column feed (${colFeed.tempC.toFixed(1)} °C) exceeds T_bub (${res.t101.bubblePointFeedC.toFixed(1)} °C), flashing ${(colFeed.vaporFrac * 100).toFixed(1)}% vapor into T-101.`,
    });
  }
  if (res.t101.hydraulicRegime === 'jet_flooding') {
    steps.push({
      unit: 'T-101',
      severity: 'critical',
      title: 'Trays jet flooding',
      detail: `Rectifying and stripping vapor traffic hit ${(res.t101.maxFloodFrac * 100).toFixed(0)}% of Fair flooding capacity.`,
    });
  } else if (res.t101.hydraulicRegime === 'downcomer_flooding') {
    steps.push({
      unit: 'T-101',
      severity: 'critical',
      title: 'Downcomer backup flooding',
      detail: `Liquid froth height in tray downcomers exceeded ${(res.t101.downcomerBackupFrac * 100).toFixed(0)}% clearance.`,
    });
  }
  if (steps.length === 0 && res.cascadeChain.length > 0) {
    return res.cascadeChain.map((msg, i) => ({
      unit: `Step ${i + 1}`,
      severity: 'critical',
      title: 'Upset spreads downstream',
      detail: msg,
    }));
  }
  return steps;
}

function V102Toggle({
  label,
  on,
  onText,
  offText,
  onChange,
}: {
  label: string;
  on: boolean;
  onText: string;
  offText: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-[11px]">
      <span style={{ color: C.textSecondary }}>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
        className="focus-ring rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-extrabold"
        style={{ borderColor: C.glassBorder, color: on ? C.accentPrimary : C.statusWarning }}
      >
        {on ? onText : offText}
      </button>
    </div>
  );
}

export function PlantWorkbench({
  open,
  onClose,
  mode,
  tab,
  onTabChange,
  focusedUnit,
  onFocusUnit,
  input,
  onInputChange,
  result,
  baselineInput,
  onPinBaseline,
  onClearBaseline,
  onTriggerScenario,
  onResetToBaseline,
  activeAutopsyId,
  onLoadAutopsyCase,
  onClearAutopsyCase,
  revealedClueCount,
  onRevealAutopsyClue,
  autopsySolvedIds,
  onMarkAutopsySolved,
  onAskGibbs,
  tankRunner,
  tanksTopSlot,
  onViewTank,
  onViewV102,
}: PlantWorkbenchProps) {
  const unackedTankAlarms = useUnackedTankAlarms(tankRunner);
  // V-102 is not a camera focus unit (it views like a tank), so its control pick is local.
  const [v102Picked, setV102Picked] = useState(false);
  if (!open) return null;

  const activeAutopsy = activeAutopsyId
    ? autopsyCatalog.cases.find((c) => c.id === activeAutopsyId) ?? null
    : null;
  const showV102 = v102Picked && focusedUnit === 'overview';
  const controlUnit: 'r100' | 'e100' | 'v102' | 't101' = showV102
    ? 'v102'
    : focusedUnit === 'overview'
      ? 'r100'
      : focusedUnit;
  const v102In = input.v102 ?? BASELINE_V102_INPUT;
  const updateV102 = <K extends keyof typeof v102In>(k: K, v: (typeof v102In)[K]) => {
    onInputChange({ ...input, v102: { ...v102In, [k]: v } });
  };

  const updateR100 = <K extends keyof PlantInput['r100']>(k: K, v: PlantInput['r100'][K]) => {
    onInputChange({ ...input, r100: { ...input.r100, [k]: v } });
  };
  const updateE100 = <K extends keyof PlantInput['e100']>(k: K, v: PlantInput['e100'][K]) => {
    onInputChange({ ...input, e100: { ...input.e100, [k]: v } });
  };
  const updateT101 = <K extends keyof PlantInput['t101']>(k: K, v: PlantInput['t101'][K]) => {
    const nextT = { ...input.t101, [k]: v };
    if (nextT.feedStage >= nextT.stages) {
      nextT.feedStage = Math.max(2, nextT.stages - 1);
    }
    onInputChange({ ...input, t101: nextT });
  };

  return (
    <aside
      className="glass-strong absolute inset-x-2 bottom-2 top-auto z-40 flex max-h-[58dvh] flex-col overflow-hidden rounded-[22px] md:inset-x-auto md:bottom-4 md:right-3 md:top-[62px] md:z-20 md:max-h-none md:w-[348px] xl:w-[368px]"
      aria-label="Connected Plant Engineering Workbench"
    >
      {/* Tab Header */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2.5"
        style={{ borderColor: C.glassBorder }}
      >
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Plant workbench tabs">
          {(
            [
              ['operate', 'Operate'],
              ['tanks', 'Tanks'],
              ['streams', 'Streams'],
              ['autopsy', MODE_NAME.autopsy],
              ['sources', 'Sources'],
            ] as const
          ).map(([id, label]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(id)}
                className="focus-ring rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors"
                style={{
                  backgroundColor: active ? C.accentPrimary : 'transparent',
                  color: active ? C.onAccentPrimary : C.textSecondary,
                }}
              >
                {label}
                {id === 'tanks' && unackedTankAlarms > 0 && (
                  <span
                    className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[9.5px] font-bold"
                    style={{ backgroundColor: C.statusError, color: '#fff' }}
                    aria-label={`${unackedTankAlarms} unacknowledged tank alarms`}
                  >
                    {unackedTankAlarms}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close plant workbench"
          className="focus-ring hover-band rounded-lg border p-1"
          style={{ borderColor: C.glassBorder, color: C.textSecondary }}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Top 4-KPI Strip */}
      <div
        className="grid shrink-0 grid-cols-4 gap-1 border-b px-3 py-2 font-mono"
        style={{ borderColor: C.glassBorder }}
      >
        <div>
          <div className="text-[10px] uppercase" style={{ color: C.textMuted }}>
            PG Output
          </div>
          <div className="text-[12px] font-extrabold" style={{ color: C.statusSuccess }}>
            {result.pgProdKgH.toFixed(0)} <span className="text-[10px] font-normal">kg/h</span>
          </div>
        </div>
        <div>
          <div className="text-[10px]" style={{ color: C.textMuted }}>
            R-100 <MathText text="T / X_A" />
          </div>
          <div className="text-[12px] font-extrabold" style={{ color: C.textPrimary }}>
            {result.r100.tempC.toFixed(0)}°/{(result.r100.conversion * 100).toFixed(0)}%
          </div>
        </div>
        <div>
          <div className="text-[10px]" style={{ color: C.textMuted }}>
            S-7 <MathText text="T / q" mode="equation" />
          </div>
          <div
            className="text-[12px] font-extrabold"
            style={{ color: result.streams.s7.vaporFrac > 0.005 ? C.statusWarning : C.textPrimary }}
          >
            {result.streams.s7.tempC.toFixed(0)}°/{result.streams.s7.q.toFixed(2)}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase" style={{ color: C.textMuted }}>
            T-101 Flood
          </div>
          <div
            className="text-[12px] font-extrabold"
            style={{ color: result.t101.maxFloodFrac >= 0.85 ? C.statusError : C.textPrimary }}
          >
            {(result.t101.maxFloodFrac * 100).toFixed(0)}%
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3">
        {mode === 'autopsy' && activeAutopsy && (
          <div
            className="mb-3 rounded-[14px] border p-2.5 text-[11.5px]"
            style={{ borderColor: C.statusWarning, backgroundColor: C.bgElevated }}
          >
            <div className="flex items-center justify-between font-mono text-[10px] font-extrabold" style={{ color: C.statusWarning }}>
              <span>{activeAutopsy.caseNumber} ACTIVE</span>
              <button
                type="button"
                onClick={() => onTabChange('autopsy')}
                className="underline"
              >
                View case
              </button>
            </div>
            <div className="mt-0.5 font-semibold" style={{ color: C.textPrimary }}>
              <MathText text={activeAutopsy.title} />
            </div>
          </div>
        )}

        {tab === 'operate' && (
          <div className="space-y-3.5">
            {/* Active Cross-Unit Cascade Chain Card */}
            {result.cascadeChain.length > 0 && (() => {
              const steps = buildCascadeSteps(result);
              return (
                <div
                  className="rounded-2xl border p-3"
                  role="alert"
                  style={{
                    borderColor: 'rgba(239, 68, 68, 0.28)',
                    backgroundColor: 'rgba(239, 68, 68, 0.055)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                        style={{ backgroundColor: 'rgba(239, 68, 68, 0.14)', color: C.statusError }}
                      >
                        <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <span className="text-[12px] font-semibold tracking-tight" style={{ color: C.textPrimary }}>
                        Process Upset Cascade
                      </span>
                    </div>
                    <span
                      className="rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em]"
                      style={{
                        borderColor: 'rgba(239, 68, 68, 0.35)',
                        backgroundColor: 'rgba(239, 68, 68, 0.12)',
                        color: C.statusError,
                      }}
                    >
                      {steps.length} Active
                    </span>
                  </div>

                  <div className="mt-2.5 space-y-2.5">
                    {steps.map((step, idx) => (
                      <div key={`${step.unit}-${idx}`} className="relative flex gap-2.5">
                        <div className="flex flex-col items-center pt-1">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: step.severity === 'critical' ? C.statusError : C.statusWarning,
                            }}
                          />
                          {idx < steps.length - 1 && (
                            <span
                              className="mt-1 w-px flex-1"
                              style={{ backgroundColor: 'rgba(239, 68, 68, 0.28)' }}
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 pb-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold"
                              style={{
                                borderColor: C.glassBorder,
                                backgroundColor: C.bgBase,
                                color: C.textSecondary,
                              }}
                            >
                              {step.unit}
                            </span>
                            <span className="text-[11.5px] font-semibold" style={{ color: C.textPrimary }}>
                              {step.title}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] leading-relaxed" style={{ color: C.textSecondary }}>
                            <MathText text={step.detail} />
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* 1-Click Cascading Plant Scenarios */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[12px] font-medium tracking-[0.12em]" style={{ color: C.textMuted }}>
                  Try a scenario
                </span>
                <div className="flex items-center gap-1">
                  <SavePlantButton input={input} />
                  <button
                    type="button"
                    onClick={baselineInput ? onClearBaseline : onPinBaseline}
                    className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium"
                    style={{ borderColor: C.glassBorder, color: baselineInput ? C.accentPrimary : C.textSecondary }}
                  >
                    {baselineInput ? <PinOff className="h-2.5 w-2.5" /> : <Pin className="h-2.5 w-2.5" />}
                    {baselineInput ? 'Unpin' : 'Pin'}
                  </button>
                  <button
                    type="button"
                    onClick={onResetToBaseline}
                    className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium"
                    style={{ borderColor: C.glassBorder, color: C.textSecondary }}
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    Reset
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[12px] font-medium">
                <button
                  type="button"
                  onClick={() => onTriggerScenario('baseline')}
                  className="focus-ring hover-band rounded-xl border px-2 py-1.5 text-left"
                  style={{ borderColor: C.glassBorder, color: C.textPrimary }}
                >
                  Design point
                </button>
                <button
                  type="button"
                  onClick={() => onTriggerScenario('foul_flood')}
                  className="focus-ring hover-band rounded-xl border px-2 py-1.5 text-left"
                  style={{ borderColor: C.glassBorder, color: C.statusWarning }}
                >
                  Foul E-100
                </button>
                <button
                  type="button"
                  onClick={() => onTriggerScenario('quench_po')}
                  className="focus-ring hover-band rounded-xl border px-2 py-1.5 text-left"
                  style={{ borderColor: C.glassBorder, color: C.statusWarning }}
                >
                  Quench R-100
                </button>
                <button
                  type="button"
                  onClick={() => onTriggerScenario('runaway')}
                  className="focus-ring hover-band rounded-xl border px-2 py-1.5 text-left"
                  style={{ borderColor: C.glassBorder, color: C.statusError }}
                >
                  R-100 runaway
                </button>
              </div>
            </div>

            {/* Unit Selector Synced With 3D Focus */}
            <div className="border-t pt-3" style={{ borderColor: C.glassBorder }}>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12px] font-medium tracking-[0.12em]" style={{ color: C.textMuted }}>
                  Unit controls
                </span>
                <Link
                  href={
                    controlUnit === 'r100'
                      ? '/lab/cstr'
                      : controlUnit === 'e100'
                        ? '/lab/heat-exchanger'
                        : controlUnit === 'v102'
                          ? '/lab/flash-drum'
                          : '/lab/distillation'
                  }
                  className="inline-flex items-center gap-1 text-[12px] font-medium hover:underline"
                  style={{ color: C.accentPrimary }}
                >
                  Open unit lab <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>

              <div
                className="grid grid-cols-4 overflow-hidden rounded-full border font-mono text-[10px] font-extrabold"
                style={{ borderColor: C.glassBorder }}
                role="group"
                aria-label="Select plant unit controls"
              >
                {(
                  [
                    ['r100', 'R-100'],
                    ['e100', 'E-100'],
                    ['v102', 'V-102'],
                    ['t101', 'T-101'],
                  ] as const
                ).map(([uid, label], idx) => (
                  <button
                    key={uid}
                    type="button"
                    aria-pressed={controlUnit === uid}
                    onClick={() => {
                      if (uid === 'v102') {
                        setV102Picked(true);
                        if (onViewV102) onViewV102();
                        else onFocusUnit('overview');
                      } else {
                        setV102Picked(false);
                        onFocusUnit(uid);
                      }
                    }}
                    className={`focus-ring py-1.5 transition-colors ${idx > 0 ? 'border-l' : ''}`}
                    style={{
                      borderColor: C.glassBorder,
                      backgroundColor: controlUnit === uid ? C.bgElevated : 'transparent',
                      color: controlUnit === uid ? C.accentPrimary : C.textSecondary,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* R-100 Sliders */}
            {controlUnit === 'r100' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span style={{ color: C.textSecondary }}>Steady-state branch</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateR100(
                        'branchPreference',
                        input.r100.branchPreference === 'ignited' ? 'extinguished' : 'ignited',
                      )
                    }
                    className="focus-ring rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-extrabold"
                    style={{
                      borderColor: C.glassBorder,
                      color: input.r100.branchPreference === 'ignited' ? C.accentPrimary : C.statusWarning,
                    }}
                  >
                    {input.r100.branchPreference.toUpperCase()}
                  </button>
                </div>

                <OperateSlider
                  label={<SliderLabel name="Jacket coolant" tag="TV-100" />}
                  value={input.r100.coolantFlowKgS}
                  unit="kg/s"
                  min={0.05}
                  max={12.0}
                  step={0.05}
                  fmt={(v) => v.toFixed(2)}
                  onChange={(v) => updateR100('coolantFlowKgS', v)}
                />
                <OperateSlider
                  label={<SliderLabel name="S-1 feed flow" tag="FV-100" />}
                  value={input.r100.feedFlowM3s * 1000}
                  unit="L/s"
                  min={1.5}
                  max={8.0}
                  step={0.1}
                  fmt={(v) => v.toFixed(1)}
                  onChange={(v) => updateR100('feedFlowM3s', v / 1000)}
                />
                <OperateSlider
                  label={<SliderLabel name="Feed PO concentration" sym="C_A0" />}
                  ariaLabel="Feed PO Concentration C_A0"
                  value={input.r100.feedConcMolM3}
                  unit="mol/m³"
                  min={1500}
                  max={5500}
                  step={50}
                  fmt={(v) => Math.round(v).toString()}
                  onChange={(v) => updateR100('feedConcMolM3', Math.round(v))}
                />
                <OperateSlider
                  label={<SliderLabel name="Feed temperature" sym="T_0" />}
                  ariaLabel="Feed Temperature T_0"
                  value={input.r100.feedTempC}
                  unit="°C"
                  min={10}
                  max={45}
                  step={0.5}
                  fmt={(v) => v.toFixed(1)}
                  onChange={(v) => updateR100('feedTempC', v)}
                />
                <OperateSlider
                  label={<SliderLabel name="Agitator speed" tag="M-100" />}
                  value={input.r100.agitatorRpm}
                  unit="RPM"
                  min={0}
                  max={240}
                  step={5}
                  fmt={(v) => Math.round(v).toString()}
                  onChange={(v) => updateR100('agitatorRpm', Math.round(v))}
                />
              </div>
            )}

            {/* E-100 Sliders */}
            {controlUnit === 'e100' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span style={{ color: C.textSecondary }}>Flow Piping Mode</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateE100(
                        'flowArrangement',
                        input.e100.flowArrangement === 'counter-current'
                          ? 'co-current'
                          : 'counter-current',
                      )
                    }
                    className="focus-ring rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-extrabold"
                    style={{
                      borderColor: C.glassBorder,
                      color:
                        input.e100.flowArrangement === 'counter-current'
                          ? C.accentPrimary
                          : C.statusWarning,
                    }}
                  >
                    {input.e100.flowArrangement.toUpperCase()}
                  </button>
                </div>

                <OperateSlider
                  label={<SliderLabel name="Tube fouling" sym="R_f × 10^4" />}
                  ariaLabel="Tube Fouling Resistance R_f"
                  value={input.e100.foulingFactor * 1e4}
                  unit="m²·K/W"
                  min={0}
                  max={30}
                  step={0.5}
                  fmt={(v) => v.toFixed(1)}
                  onChange={(v) => updateE100('foulingFactor', v * 1e-4)}
                />
                <OperateSlider
                  label={<SliderLabel name="Cooling water flow" sym="ṁ_cw" />}
                  ariaLabel="Cooling Water Flowrate"
                  value={input.e100.mColdKgS}
                  unit="kg/s"
                  min={1.0}
                  max={15.0}
                  step={0.1}
                  fmt={(v) => v.toFixed(1)}
                  onChange={(v) => updateE100('mColdKgS', v)}
                />
                <OperateSlider
                  label={<SliderLabel name="Cooling water inlet" sym="T_cw,in" />}
                  ariaLabel="Cooling Water Inlet Temperature"
                  value={input.e100.tColdInC}
                  unit="°C"
                  min={10}
                  max={36}
                  step={0.5}
                  fmt={(v) => v.toFixed(1)}
                  onChange={(v) => updateE100('tColdInC', v)}
                />
                <OperateSlider
                  label="Plugged tubes"
                  value={input.e100.pluggedTubePct}
                  unit="%"
                  min={0}
                  max={60}
                  step={2}
                  fmt={(v) => Math.round(v).toString()}
                  onChange={(v) => updateE100('pluggedTubePct', v)}
                />
                <OperateSlider
                  label="Segmental baffles"
                  value={input.e100.baffleCount}
                  unit="baffles"
                  min={3}
                  max={14}
                  step={1}
                  fmt={(v) => Math.round(v).toString()}
                  onChange={(v) => updateE100('baffleCount', Math.round(v))}
                />
              </div>
            )}

            {/* V-102 Controls */}
            {controlUnit === 'v102' && (
              <div className="space-y-3">
                <V102Toggle
                  label="V-102 in service"
                  on={v102In.inService}
                  onText="IN SERVICE"
                  offText="BYPASSED"
                  onChange={(v) => updateV102('inService', v)}
                />
                {v102In.inService && (
                  <>
                    <V102Toggle
                      label="Vacuum system (E-106)"
                      on={v102In.vacuumOn}
                      onText="ON"
                      offText="TRIPPED"
                      onChange={(v) => updateV102('vacuumOn', v)}
                    />
                    <OperateSlider
                      label={<SliderLabel name="Drum pressure" tag="PIC-105" />}
                      ariaLabel="V-102 drum pressure set point"
                      value={v102In.drumPressureBar}
                      unit="bar a"
                      min={0.1}
                      max={1.0}
                      step={0.01}
                      fmt={(v) => v.toFixed(2)}
                      onChange={(v) => updateV102('drumPressureBar', Math.round(v * 100) / 100)}
                    />
                    <OperateSlider
                      label={<SliderLabel name="Drum level" tag="LIC-105" />}
                      ariaLabel="V-102 level set point"
                      value={v102In.levelSetPct}
                      unit="%"
                      min={10}
                      max={95}
                      step={1}
                      fmt={(v) => Math.round(v).toString()}
                      onChange={(v) => updateV102('levelSetPct', Math.round(v))}
                    />
                    <OperateSlider
                      label={<SliderLabel name="Foaming tendency" />}
                      ariaLabel="V-102 foaming tendency"
                      value={v102In.foamingPct}
                      unit="%"
                      min={0}
                      max={100}
                      step={1}
                      fmt={(v) => Math.round(v).toString()}
                      onChange={(v) => updateV102('foamingPct', Math.round(v))}
                    />
                    <div className="space-y-1.5 text-[11px]">
                      <span style={{ color: C.textSecondary }}>Mist eliminator</span>
                      <div
                        className="grid grid-cols-4 overflow-hidden rounded-full border font-mono text-[9.5px] font-extrabold"
                        style={{ borderColor: C.glassBorder }}
                        role="radiogroup"
                        aria-label="V-102 mist eliminator condition"
                      >
                        {(
                          [
                            ['mesh', 'MESH'],
                            ['plugged', 'PLUGGED'],
                            ['damaged', 'TORN'],
                            ['none', 'NONE'],
                          ] as const
                        ).map(([id, text], idx) => (
                          <button
                            key={id}
                            type="button"
                            role="radio"
                            aria-checked={v102In.demister === id}
                            onClick={() => updateV102('demister', id)}
                            className={`focus-ring py-1 transition-colors ${idx > 0 ? 'border-l' : ''}`}
                            style={{
                              borderColor: C.glassBorder,
                              backgroundColor: v102In.demister === id ? C.bgElevated : 'transparent',
                              color:
                                v102In.demister === id
                                  ? id === 'mesh'
                                    ? C.accentPrimary
                                    : C.statusWarning
                                  : C.textSecondary,
                            }}
                          >
                            {text}
                          </button>
                        ))}
                      </div>
                    </div>
                    {result.v102 && (
                      <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px]" style={{ color: C.textSecondary }}>
                        <span>
                          T drum <b style={{ color: C.textPrimary }}>{result.v102.core.tempC.toFixed(1)} °C</b>
                        </span>
                        <span>
                          PO → T-101 <b style={{ color: C.textPrimary }}>{result.v102.poToColumnKgH.toFixed(0)} kg/h</b>
                        </span>
                        <span>
                          Load <b style={{ color: C.textPrimary }}>{(result.v102.loadFrac * 100).toFixed(0)}%</b>
                        </span>
                        <span>
                          NPSH ratio <b style={{ color: C.textPrimary }}>{result.v102.npshMarginRatio.toFixed(2)}</b>
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* T-101 Sliders */}
            {controlUnit === 't101' && (
              <div className="space-y-3">
                <OperateSlider
                  label={<SliderLabel name="Reboiler boilup" sym="V_strip" />}
                  ariaLabel="Reboiler Boilup V_strip"
                  value={input.t101.boilupKmolH}
                  unit="kmol/h"
                  min={140}
                  max={520}
                  step={5}
                  fmt={(v) => Math.round(v).toString()}
                  onChange={(v) => updateT101('boilupKmolH', v)}
                />
                <OperateSlider
                  label="Top pressure"
                  value={input.t101.topPressureBar}
                  unit="bar"
                  min={0.3}
                  max={1.2}
                  step={0.02}
                  fmt={(v) => v.toFixed(2)}
                  onChange={(v) => updateT101('topPressureBar', v)}
                />
                <OperateSlider
                  label={<SliderLabel name="Distillate cut" sym="D/F" />}
                  value={input.t101.distillateFrac}
                  unit="mol/mol"
                  min={0.12}
                  max={0.55}
                  step={0.005}
                  fmt={(v) => v.toFixed(3)}
                  onChange={(v) => updateT101('distillateFrac', v)}
                />
                <OperateSlider
                  label={<SliderLabel name="Column diameter" sym="D_c" />}
                  ariaLabel="Column Diameter D_c"
                  value={input.t101.columnDiameterM}
                  unit="m"
                  min={1.0}
                  max={3.0}
                  step={0.05}
                  fmt={(v) => v.toFixed(2)}
                  onChange={(v) => updateT101('columnDiameterM', v)}
                />
                <OperateSlider
                  label={<SliderLabel name="Feed stage" sym="N_F" />}
                  ariaLabel="Feed Stage N_F"
                  value={input.t101.feedStage}
                  unit={`/ ${input.t101.stages}`}
                  min={2}
                  max={input.t101.stages - 1}
                  step={1}
                  fmt={(v) => Math.round(v).toString()}
                  onChange={(v) => updateT101('feedStage', Math.round(v))}
                />
              </div>
            )}
          </div>
        )}

        {tab === 'tanks' && tankRunner && (
          <PlantTanksPanel runner={tankRunner} onViewTank={(id) => onViewTank?.(id)} topSlot={tanksTopSlot} />
        )}

        {tab === 'streams' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium">
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5"
                style={{ borderColor: C.glassBorder, color: C.statusSuccess }}
              >
                <CheckCircle2 className="h-3 w-3" />
                Mass Err {formatSciNotation(result.massBalanceErrRel)}
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5"
                style={{ borderColor: C.glassBorder, color: C.statusSuccess }}
              >
                <CheckCircle2 className="h-3 w-3" />
                Energy Err {formatSciNotation(result.energyBalanceErrRel)}
              </span>
            </div>

            <div className="space-y-2">
              {[
                result.streams.s1,
                result.streams.s2,
                result.streams.s3,
                ...(result.streams.s6.massFlowKgH > 0.1 ? [result.streams.s6] : []),
                result.streams.s7,
                result.streams.s4,
                result.streams.s5,
                ...(result.streams.sVent.massFlowKgH > 0.1 ? [result.streams.sVent] : []),
              ].map((st) => (
                <div
                  key={st.id}
                  className="rounded-[14px] border p-2.5 text-[11px]"
                  style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}
                >
                  <div className="flex items-center justify-between font-mono text-[10px] font-extrabold">
                    <span style={{ color: C.accentPrimary }}>{st.label}</span>
                    <span style={{ color: st.vaporFrac > 0.005 ? C.statusWarning : C.textSecondary }}>
                      {st.phase.toUpperCase()}
                    </span>
                  </div>
                  <div className="mt-1 grid grid-cols-3 gap-1 font-mono text-[10px]" style={{ color: C.textPrimary }}>
                    <span>
                      <i className="italic">T</i>: {st.tempC.toFixed(1)} °C
                    </span>
                    <span>
                      <i className="italic">P</i>: {st.pressureBar.toFixed(2)} bar
                    </span>
                    <span>{st.massFlowKgH.toFixed(0)} kg/h</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2 font-mono text-[9.5px]" style={{ color: C.textMuted }}>
                    <span>PO {(st.speciesKmolH.po * PLANT_MW.po).toFixed(0)}</span>
                    <span>MeOH {(st.speciesKmolH.meoh * PLANT_MW.meoh).toFixed(0)}</span>
                    <span>
                      H<sub className="text-[0.74em]">2</sub>O {(st.speciesKmolH.h2o * PLANT_MW.h2o).toFixed(0)}
                    </span>
                    <span style={{ color: st.id === 'S-5' ? C.statusSuccess : C.textMuted }}>
                      PG {(st.speciesKmolH.pg * PLANT_MW.pg).toFixed(0)} kg/h
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'autopsy' && (
          <div className="space-y-2.5">
            {autopsyCatalog.cases.map((ac) => {
              const selected = activeAutopsyId === ac.id;
              const solved = autopsySolvedIds.includes(ac.id);
              const recovery = selected ? checkPlantAutopsyRecovery(ac, result) : null;

              return (
                <div
                  key={ac.id}
                  className="rounded-[16px] border p-3 transition-colors"
                  style={{
                    borderColor: selected ? C.accentPrimary : C.glassBorder,
                    backgroundColor: selected ? C.bgElevated : 'transparent',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-medium" style={{ color: ac.severity === 'critical' ? C.statusError : C.statusWarning }}>
                      {ac.caseNumber} · {ac.faultUnit === 'r100' ? 'R-100' : ac.faultUnit === 'e100' ? 'E-100' : 'T-101'}
                    </span>
                    {solved && (
                      <span className="inline-flex items-center gap-1 text-[12px] font-medium" style={{ color: C.statusSuccess }}>
                        <CheckCircle2 className="h-3 w-3" />
                        Solved
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[12.5px] font-bold" style={{ color: C.textPrimary }}>
                    <MathText text={ac.title} />
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed" style={{ color: C.textSecondary }}>
                    <MathText text={ac.symptomSummary} />
                  </p>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => (selected ? onClearAutopsyCase() : onLoadAutopsyCase(ac))}
                      className="focus-ring rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-extrabold"
                      style={{
                        borderColor: C.accentPrimary,
                        backgroundColor: selected ? 'transparent' : C.accentPrimary,
                        color: selected ? C.accentPrimary : C.onAccentPrimary,
                      }}
                    >
                      {selected ? 'Clear case' : 'Load upset'}
                    </button>
                    {selected && (
                      <button
                        type="button"
                        onClick={() => onAskGibbs(`Give me a diagnostic clue for ${ac.caseNumber} without spoiling the root fault.`)}
                        className="focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                        style={{ borderColor: C.glassBorder, color: C.textPrimary }}
                      >
                        <Sparkles className="h-3 w-3" style={{ color: C.accentPrimary }} />
                        Ask Gibbs
                      </button>
                    )}
                  </div>

                  {selected && (
                    <div className="mt-2.5 space-y-2 border-t pt-2.5 text-[11px]" style={{ borderColor: C.glassBorder }}>
                      <div className="space-y-1">
                        {ac.clues.slice(0, revealedClueCount).map((cl, ci) => (
                          <div key={ci} className="rounded-lg border px-2 py-1.5" style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
                            <strong style={{ color: C.textPrimary }}>Clue {ci + 1}:</strong>{' '}
                            <MathText text={cl} />
                          </div>
                        ))}
                        {revealedClueCount < ac.clues.length && (
                          <button
                            type="button"
                            onClick={() => onRevealAutopsyClue(ac.id, revealedClueCount + 1)}
                            className="focus-ring inline-flex items-center gap-1 text-[12px] font-medium"
                            style={{ color: C.accentPrimary }}
                          >
                            <Eye className="h-3 w-3" />
                            REVEAL CLUE ({revealedClueCount}/{ac.clues.length})
                          </button>
                        )}
                      </div>

                      {recovery && (
                        <div className="space-y-1">
                          <div className="text-[12px] font-medium" style={{ color: C.textMuted }}>
                            Recovery targets
                          </div>
                          {recovery.checks.map((chk, idx) => (
                            <div key={idx} className="flex items-center justify-between font-mono text-[10px]">
                              <span style={{ color: chk.ok ? C.statusSuccess : C.textSecondary }}>
                                {chk.ok ? '✓' : '○'} <MathText text={chk.label} />
                              </span>
                              <span style={{ color: chk.ok ? C.statusSuccess : C.statusWarning }}>
                                {chk.value}
                              </span>
                            </div>
                          ))}
                          {recovery.passed && !solved && (
                            <button
                              type="button"
                              onClick={() => onMarkAutopsySolved(ac.id)}
                              className="focus-ring mt-1 inline-flex items-center gap-1 rounded-full px-3 py-1 font-mono text-[9.5px] font-extrabold"
                              style={{ backgroundColor: C.statusSuccess, color: '#0B0D11' }}
                            >
                              <Wrench className="h-3 w-3" />
                              Confirm recovery and see the diagnosis
                            </button>
                          )}
                          {recovery.passed && (
                            <div className="mt-1 rounded-lg border p-2 text-[11px]" style={{ borderColor: C.statusSuccess, color: C.textPrimary }}>
                              <div className="font-mono text-[9.5px] font-extrabold" style={{ color: C.statusSuccess }}>
                                ROOT CAUSE UNLOCKED: {ac.faultLabel}
                              </div>
                              <p className="mt-0.5">
                                <MathText text={ac.faultDiagnosis} />
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'sources' && (
          <div className="space-y-2.5">
            {PLANT_PROVENANCE_CARDS.map((card) => (
              <div
                key={card.id}
                className="rounded-[14px] border p-2.5 text-[11px]"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}
              >
                <div className="font-mono text-[10px] font-extrabold" style={{ color: C.accentPrimary }}>
                  {card.title}
                </div>
                <div className="mt-0.5 font-mono text-[9.5px]" style={{ color: C.textMuted }}>
                  <MathText text={card.source} />
                </div>
                <EquationBlock equation={card.equation} compact className="mt-1.5" />
                <p className="mt-1.5 leading-relaxed" style={{ color: C.textSecondary }}>
                  <MathText text={card.detail} />
                </p>
              </div>
            ))}
            <div className="rounded-[14px] border p-2.5 text-[11px]" style={{ borderColor: C.glassBorder }}>
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold" style={{ color: C.statusWarning }}>
                {result.overallStatus === 'in_spec' ? (
                  <CheckCircle2 className="h-3.5 w-3.5" style={{ color: C.statusSuccess }} />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" />
                )}
                Model scope and idealizations
              </div>
              <p className="mt-1 leading-relaxed" style={{ color: C.textSecondary }}>
                Sequential open-train steady-state (R-100 → E-100 → T-101) with lumped CMO distillation stages and Bell–Delaware / Gnielinski shell-tube transport. Zero-recycle pass allows real-time &lt;3 ms updates across all 3 units.
              </p>
              <div className="mt-1.5 flex items-center gap-1 font-mono text-[9.5px]" style={{ color: C.textMuted }}>
                <AlertTriangle className="h-3 w-3" />
                VR-ready 1:1 metric stage layout on single 17.6 × 4.4 m bay.
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
