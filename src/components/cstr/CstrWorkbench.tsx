'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Compass,
  Eye,
  Flame,
  GitCompareArrows,
  Pause,
  Pin,
  PinOff,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import autopsyCatalogJson from '@/data/cstr/autopsy-cases.json';
import guideCatalogJson from '@/data/cstr/guide-chapters.json';
import provenanceCatalogJson from '@/data/cstr/provenance.json';
import quizCatalogJson from '@/data/cstr/quiz-items.json';
import { FailureConsequencePanel } from '@/components/arena/FailureConsequencePanel';
import { OperateSlider } from '@/components/lab/OperateSlider';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { SliderLabel } from '@/components/ui/SliderLabel';
import type { DirectorPlaybackStatus } from '@/lib/arena/directorTypes';
import type { ArenaMode } from '@/lib/arena/types';
import { CSTR_MACHINE_BLOCK } from '@/lib/machine/blocks/cstrBlock';
import {
  compareCstrRuns,
  CSTR_SPEC_MAX_PRESSURE,
  CSTR_SPEC_MAX_TEMP,
  CSTR_SPEC_MIN_CONV,
  CSTR_SPEC_MIN_TEMP,
} from '@/lib/cstr/compare';
import {
  type CstrAutopsyCase,
  type CstrAutopsyCasesCatalog,
  type CstrDynamicPoint,
  type CstrGuideChapter,
  type CstrGuideChaptersCatalog,
  type CstrInput,
  type CstrProvenanceCatalog,
  type CstrQuizItem,
  type CstrQuizItemsCatalog,
  type CstrResult,
  type CstrWarningCode,
} from '@/lib/cstr/schema';
import { C } from '@/lib/design/tokens';
import { CstrTrendChart } from './CstrTrendChart';
import { VanHeerdenChart } from './VanHeerdenChart';

const CSTR_WARNING_META: Record<CstrWarningCode, { label: string; severity: 'critical' | 'warning' }> = {
  EXTINGUISHED_BRANCH: { label: 'Reactor extinguished (cold branch)', severity: 'critical' },
  HIGH_TEMPERATURE: { label: 'Temperature above spec', severity: 'warning' },
  THERMAL_RUNAWAY: { label: 'Heading for thermal runaway', severity: 'critical' },
  NUCLEATE_BOILING: { label: 'Bulk boiling', severity: 'critical' },
  PSV_RELIEF_OPEN: { label: 'PSV-100 venting', severity: 'critical' },
  AGITATOR_TRIP: { label: 'Agitator stalled (under 20 rpm)', severity: 'critical' },
  UNBAFFLED_VORTEX: { label: 'Deep vortex, no baffles', severity: 'warning' },
  JACKET_FOULING_HIGH: { label: 'Heavy jacket fouling', severity: 'warning' },
  VALVE_SATURATED: { label: 'TV-100 at its limit', severity: 'warning' },
  LOW_CONVERSION: { label: 'Conversion below spec', severity: 'warning' },
  PID_OSCILLATION: { label: 'PID loop hunting', severity: 'warning' },
};

export type CstrWorkbenchTab = 'operate' | 'van_heerden' | 'trends' | 'provenance';

const autopsyCatalog = autopsyCatalogJson as CstrAutopsyCasesCatalog;
const guideCatalog = guideCatalogJson as CstrGuideChaptersCatalog;
const provenanceCatalog = provenanceCatalogJson as CstrProvenanceCatalog;
const quizCatalog = quizCatalogJson as CstrQuizItemsCatalog;

export function checkCstrAutopsyRecovery(
  ac: CstrAutopsyCase,
  result: CstrResult,
): { passed: boolean; checks: Array<{ label: string; ok: boolean; value: string }> } {
  const c = ac.recoveryCriteria;
  const checks: Array<{ label: string; ok: boolean; value: string }> = [];

  if (c.minTempC !== undefined) {
    checks.push({
      label: `T_bulk ≥ ${c.minTempC.toFixed(0)} °C`,
      ok: result.tempC >= c.minTempC,
      value: `${result.tempC.toFixed(1)} °C`,
    });
  }
  if (c.maxTempC !== undefined) {
    checks.push({
      label: `T_bulk ≤ ${c.maxTempC.toFixed(0)} °C`,
      ok: result.tempC <= c.maxTempC,
      value: `${result.tempC.toFixed(1)} °C`,
    });
  }
  if (c.minConversion !== undefined) {
    checks.push({
      label: `Conv X_A ≥ ${(c.minConversion * 100).toFixed(0)}%`,
      ok: result.conversion >= c.minConversion,
      value: `${(result.conversion * 100).toFixed(1)}%`,
    });
  }
  if (c.maxPressureBar !== undefined) {
    checks.push({
      label: `P_vessel ≤ ${c.maxPressureBar.toFixed(1)} bar`,
      ok: result.safety.vesselPressureBar <= c.maxPressureBar,
      value: `${result.safety.vesselPressureBar.toFixed(2)} bar`,
    });
  }
  if (c.maxFoulingSharePct !== undefined) {
    checks.push({
      label: `Fouling Rf ≤ ${c.maxFoulingSharePct.toFixed(0)}%`,
      ok: result.heatTransfer.resistances.foulingPct <= c.maxFoulingSharePct,
      value: `${result.heatTransfer.resistances.foulingPct.toFixed(1)}%`,
    });
  }
  if (c.minEffectiveMixFrac !== undefined) {
    checks.push({
      label: `Active Mix ≥ ${(c.minEffectiveMixFrac * 100).toFixed(0)}%`,
      ok: result.mixing.effectiveMixFrac >= c.minEffectiveMixFrac,
      value: `${(result.mixing.effectiveMixFrac * 100).toFixed(0)}%`,
    });
  }
  if (c.maxVortexDepthNorm !== undefined) {
    checks.push({
      label: `Vortex ≤ ${(c.maxVortexDepthNorm * 55).toFixed(0)} cm`,
      ok: result.mixing.vortexDepthNorm <= c.maxVortexDepthNorm,
      value: `${(result.mixing.vortexDepthM * 100).toFixed(1)} cm`,
    });
  }
  if (c.maxOscillationAmpC !== undefined) {
    const stableLoop =
      !result.warnings.includes('PID_OSCILLATION') &&
      result.oscillationAmpC <= c.maxOscillationAmpC;
    checks.push({
      label: `PID Swing ≤ ${c.maxOscillationAmpC.toFixed(1)} °C`,
      ok: stableLoop,
      value: result.warnings.includes('PID_OSCILLATION')
        ? 'Hunting'
        : `${result.oscillationAmpC.toFixed(2)} °C`,
    });
  }

  return { passed: checks.every((it) => it.ok), checks };
}

export interface CstrWorkbenchProps {
  open: boolean;
  onClose: () => void;
  mode: ArenaMode;
  tab: CstrWorkbenchTab;
  onTabChange: (t: CstrWorkbenchTab) => void;
  input: CstrInput;
  onInputChange: (next: CstrInput) => void;
  aiHighlightedFields?: Set<keyof CstrInput>;
  onResetToBaseline: () => void;
  result: CstrResult;
  baselineInput: CstrInput | null;
  baselineResult: CstrResult | null;
  onPinBaseline: () => void;
  onClearBaseline: () => void;
  dynamicMode: boolean;
  dynamicPlaying: boolean;
  simSpeed: number;
  dynamicTimeSec: number;
  trendPoints: CstrDynamicPoint[];
  onToggleDynamicMode: (next: boolean) => void;
  onToggleDynamicPlay: () => void;
  onChangeSimSpeed: (spd: number) => void;
  onTriggerUpset: (upset: 'coolant_loss' | 'agitator_trip' | 'feed_surge' | 'reset_steady') => void;
  onSelectStagePart: (id: string) => void;
  focusedProvenanceId: string | null;
  onOpenProvenance: (id: string) => void;
  onAskGibbs: (prompt: string) => void;
  chapterIndex: number;
  onSelectChapter: (idx: number, chapter: CstrGuideChapter) => void;
  directorStatus?: DirectorPlaybackStatus;
  directorScriptId?: string | null;
  directorBeatIndex?: number;
  directorHasAudio?: boolean;
  onPlayGuidedLab?: (chapter: CstrGuideChapter, beatIdx?: number) => void;
  onPauseGuidedLab?: () => void;
  onResumeGuidedLab?: () => void;
  activeAutopsyId: string | null;
  onLoadAutopsyCase: (ac: CstrAutopsyCase) => void;
  onClearAutopsyCase: () => void;
  revealedClueCount: number;
  onRevealAutopsyClue: (caseId: string, nextCount: number) => void;
  onFocusAutopsyClue: (clue: CstrAutopsyCase['clues'][number]) => void;
  autopsySolvedIds: string[];
  onMarkAutopsySolved: (caseId: string) => void;
  activeQuizId: string | null;
  onLoadQuizItem: (q: CstrQuizItem) => void;
  quizCompletedIds: string[];
  onMarkQuizCompleted: (quizId: string) => void;
}

export function CstrWorkbench({
  open,
  onClose,
  mode,
  tab,
  onTabChange,
  input,
  onInputChange,
  aiHighlightedFields,
  onResetToBaseline,
  result,
  baselineInput,
  baselineResult,
  onPinBaseline,
  onClearBaseline,
  dynamicMode,
  dynamicPlaying,
  simSpeed,
  dynamicTimeSec,
  trendPoints,
  onToggleDynamicMode,
  onToggleDynamicPlay,
  onChangeSimSpeed,
  onTriggerUpset,
  focusedProvenanceId,
  onOpenProvenance,
  onAskGibbs,
  chapterIndex,
  onSelectChapter,
  directorStatus = 'idle',
  directorScriptId = null,
  directorBeatIndex = 0,
  directorHasAudio = false,
  onPlayGuidedLab,
  onPauseGuidedLab,
  onResumeGuidedLab,
  activeAutopsyId,
  onLoadAutopsyCase,
  onClearAutopsyCase,
  revealedClueCount,
  onRevealAutopsyClue,
  onFocusAutopsyClue,
  autopsySolvedIds,
  onMarkAutopsySolved,
  activeQuizId,
  onLoadQuizItem,
  quizCompletedIds,
  onMarkQuizCompleted,
}: CstrWorkbenchProps) {
  const [selectedQuizChoice, setSelectedQuizChoice] = useState<
    Record<string, 'a' | 'b' | 'c' | 'd'>
  >({});

  const comparison = useMemo(
    () => (baselineResult ? compareCstrRuns(baselineResult, result) : null),
    [baselineResult, result],
  );
  const failureReport = useMemo(
    () => CSTR_MACHINE_BLOCK.evaluateFailures(result),
    [result],
  );

  if (!open) return null;

  const activeAutopsy = activeAutopsyId
    ? autopsyCatalog.cases.find((c) => c.id === activeAutopsyId) ?? null
    : null;
  const recoveryCheck = activeAutopsy ? checkCstrAutopsyRecovery(activeAutopsy, result) : null;
  const activeQuiz =
    quizCatalog.items.find((q) => q.id === activeQuizId) ?? quizCatalog.items[0];
  const activeQuizChoice = activeQuiz ? selectedQuizChoice[activeQuiz.id] : undefined;

  const patchInput = <K extends keyof CstrInput>(key: K, val: CstrInput[K]) => {
    onInputChange({ ...input, [key]: val });
  };

  const tempOk = result.tempC >= CSTR_SPEC_MIN_TEMP && result.tempC <= CSTR_SPEC_MAX_TEMP;
  const convOk = result.conversion >= CSTR_SPEC_MIN_CONV;
  const pressOk = result.safety.vesselPressureBar <= CSTR_SPEC_MAX_PRESSURE;

  return (
    <aside
      className="glass-strong absolute inset-x-2 bottom-2 top-[94px] z-30 flex flex-col overflow-hidden rounded-[22px] sm:top-[56px] md:inset-x-auto md:bottom-3 md:right-3 md:top-[58px] md:w-[372px] xl:w-[392px]"
      aria-label="R-100 Engineering Workbench"
    >
      {/* Top 4 Workbench Tabs */}
      <div
        className="flex items-center justify-between gap-2 border-b px-3 py-2"
        style={{ borderColor: C.glassBorder }}
      >
        <div className="flex items-center gap-0.5 text-[11.5px] font-medium">
          {(
            [
              ['operate', 'Operate'],
              ['van_heerden', 'Van Heerden'],
              ['trends', 'Trends'],
              ['provenance', 'Sources'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              className="focus-ring rounded-full px-2 py-1 transition-colors"
              style={{
                backgroundColor: tab === id ? C.accentPrimary : 'transparent',
                color: tab === id ? C.onAccentPrimary : C.textSecondary,
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close workbench"
          className="focus-ring hover-band rounded-md border p-1"
          style={{ borderColor: C.glassBorder, color: C.textSecondary }}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Live KPI Summary Strip */}
      <div
        className="grid grid-cols-4 gap-1 border-b px-3 py-2 font-mono text-[10px]"
        style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
      >
        <div>
          <div style={{ color: C.textMuted }}>
            <MathText text="T_bulk" />
          </div>
          <strong style={{ color: tempOk ? C.statusSuccess : C.statusError }}>
            {result.tempC.toFixed(1)} °C
          </strong>
        </div>
        <div>
          <div style={{ color: C.textMuted }}>
            <MathText text="Conv X_A" />
          </div>
          <strong style={{ color: convOk ? C.textPrimary : C.statusWarning }}>
            {(result.conversion * 100).toFixed(1)}%
          </strong>
        </div>
        <div>
          <div style={{ color: C.textMuted }}>
            <i className="italic">P</i>
          </div>
          <strong style={{ color: pressOk ? C.textPrimary : C.statusError }}>
            {result.safety.vesselPressureBar.toFixed(2)} bar
          </strong>
        </div>
        <div>
          <div style={{ color: C.textMuted }}>
            <MathText text="Q_jacket" />
          </div>
          <strong style={{ color: C.textPrimary }}>{result.qJacketKW.toFixed(0)} kW</strong>
        </div>
      </div>

      {/* Scrollable Tab Content */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {tab === 'operate' && (
          <>
            {/* Mode-Specific Cards: Guide / Autopsy / Quiz */}
            {mode === 'guide' && (
              <div
                className="space-y-2 rounded-[16px] border p-2.5"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-extrabold tracking-wider" style={{ color: C.accentPrimary }}>
                    R-100 guided labs ({guideCatalog.chapters.length})
                  </span>
                  <span className="font-mono text-[9.5px]" style={{ color: C.textMuted }}>
                    Ch {chapterIndex + 1}/{guideCatalog.chapters.length}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {guideCatalog.chapters.map((ch, idx) => {
                    const selected = idx === chapterIndex;
                    const playingThis = directorScriptId === ch.id && directorStatus === 'playing';
                    const pausedThis = directorScriptId === ch.id && directorStatus === 'paused';
                    return (
                      <div
                        key={ch.id}
                        className="rounded-xl border p-2"
                        style={{
                          borderColor: selected ? C.accentPrimary : C.glassBorder,
                          backgroundColor: selected ? C.bgElevated : 'transparent',
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectChapter(idx, ch)}
                            className="focus-ring flex-1 text-left"
                          >
                            <div className="font-mono text-[10px] font-bold" style={{ color: C.textMuted }}>
                              CHAPTER {ch.number} · {ch.durationHint}
                            </div>
                            <div className="text-[12.5px] font-bold" style={{ color: C.textPrimary }}>
                              {ch.title}
                            </div>
                          </button>
                          {onPlayGuidedLab && (
                            <button
                              type="button"
                              onClick={() => {
                                if (playingThis) onPauseGuidedLab?.();
                                else if (pausedThis) onResumeGuidedLab?.();
                                else onPlayGuidedLab(ch, 0);
                              }}
                              className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                              style={{
                                borderColor: playingThis ? C.accentPrimary : C.ctaBorder,
                                backgroundColor: playingThis ? C.accentPrimary : C.ctaBg,
                                color: playingThis ? C.onAccentPrimary : C.ctaText,
                              }}
                            >
                              {playingThis ? (
                                <>
                                  <Pause className="h-3 w-3" aria-hidden="true" />
                                  BEAT {directorBeatIndex + 1}
                                </>
                              ) : pausedThis ? (
                                <>
                                  <Play className="h-3 w-3" aria-hidden="true" />
                                  Resume
                                </>
                              ) : (
                                <>
                                  <Play className="h-3 w-3" aria-hidden="true" />
                                  Play tour
                                </>
                              )}
                            </button>
                          )}
                        </div>
                        {selected && (
                          <div className="mt-1.5 space-y-1 text-[11px]" style={{ color: C.textSecondary }}>
                            <p>{ch.narrative}</p>
                            {directorScriptId === ch.id && directorHasAudio && (
                              <span className="inline-block font-mono text-[9.5px]" style={{ color: C.statusSuccess }}>
                                Studio narration + synced subtitles
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {mode === 'autopsy' && (
              <div
                className="space-y-2.5 rounded-[16px] border p-2.5"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-extrabold tracking-wider" style={{ color: C.statusWarning }}>
                    R-100 autopsy ({autopsySolvedIds.length}/{autopsyCatalog.cases.length})
                  </span>
                  {activeAutopsy && (
                    <button
                      type="button"
                      onClick={onClearAutopsyCase}
                      className="focus-ring text-[12px] font-medium"
                      style={{ color: C.textMuted }}
                    >
                      All cases
                    </button>
                  )}
                </div>

                {!activeAutopsy ? (
                  <div className="space-y-1.5">
                    {autopsyCatalog.cases.map((ac) => {
                      const solved = autopsySolvedIds.includes(ac.id);
                      return (
                        <button
                          key={ac.id}
                          type="button"
                          onClick={() => onLoadAutopsyCase(ac)}
                          className="focus-ring hover-band flex w-full items-start justify-between gap-2 rounded-xl border p-2.5 text-left"
                          style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}
                        >
                          <div>
                            <div
                              className="flex items-center gap-1.5 text-[12px] font-medium"
                              style={{ color: solved ? C.statusSuccess : C.statusWarning }}
                            >
                              <span>{ac.caseNumber}</span>
                              {ac.recommendedDynamicMode && (
                                <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[10px]">Live ODE</span>
                              )}
                              {solved && <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
                            </div>
                            <div className="text-[12.5px] font-bold" style={{ color: C.textPrimary }}>
                              {ac.title}
                            </div>
                            <div className="mt-0.5 text-[11px]" style={{ color: C.textSecondary }}>
                              {ac.symptomHeadline}
                            </div>
                          </div>
                          <ChevronRight className="mt-1 h-4 w-4 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div
                      className="rounded-xl border p-2"
                      style={{ borderColor: C.statusWarning, backgroundColor: 'rgba(245,158,11,0.08)' }}
                    >
                      <div className="text-[12px] font-medium" style={{ color: C.statusWarning }}>
                        {activeAutopsy.caseNumber} · {activeAutopsy.title}
                      </div>
                      <p className="mt-0.5 text-[11.5px]" style={{ color: C.textPrimary }}>
                        {activeAutopsy.symptomSummary}
                      </p>
                    </div>

                    {recoveryCheck && (
                      <div className="space-y-1">
                        {recoveryCheck.checks.map((chk) => (
                          <div
                            key={chk.label}
                            className="flex items-center justify-between rounded-lg border px-2 py-1 font-mono text-[10px]"
                            style={{ borderColor: chk.ok ? C.statusSuccess : C.glassBorder, backgroundColor: C.bgElevated }}
                          >
                            <span style={{ color: C.textSecondary }}>
                              <MathText text={chk.label} />
                            </span>
                            <strong style={{ color: chk.ok ? C.statusSuccess : C.statusError }}>{chk.value}</strong>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="space-y-1">
                      {activeAutopsy.clues.slice(0, revealedClueCount).map((cl) => (
                        <button
                          key={cl.id}
                          type="button"
                          onClick={() => onFocusAutopsyClue(cl)}
                          className="focus-ring w-full rounded-xl border p-2 text-left"
                          style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}
                        >
                          <div className="flex items-center justify-between text-[12px] font-medium" style={{ color: C.accentPrimary }}>
                            <span>Clue · {cl.title}</span>
                            <Compass className="h-3 w-3" aria-hidden="true" />
                          </div>
                          <p className="mt-0.5 text-[11px]" style={{ color: C.textSecondary }}>
                            {cl.hint}
                          </p>
                        </button>
                      ))}
                      {revealedClueCount < activeAutopsy.clues.length && (
                        <button
                          type="button"
                          onClick={() => onRevealAutopsyClue(activeAutopsy.id, revealedClueCount + 1)}
                          className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                          style={{ borderColor: C.glassBorder, color: C.textPrimary }}
                        >
                          <Eye className="h-3 w-3" aria-hidden="true" />
                          Reveal clue ({revealedClueCount + 1}/{activeAutopsy.clues.length})
                        </button>
                      )}
                    </div>

                    {recoveryCheck?.passed && !autopsySolvedIds.includes(activeAutopsy.id) && (
                      <button
                        type="button"
                        onClick={() => onMarkAutopsySolved(activeAutopsy.id)}
                        className="focus-ring flex w-full items-center justify-center gap-1.5 rounded-full py-1.5 font-mono text-[10.5px] font-extrabold"
                        style={{ backgroundColor: C.statusSuccess, color: '#ffffff' }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Verify the rescue
                      </button>
                    )}

                    {autopsySolvedIds.includes(activeAutopsy.id) && (
                      <div
                        className="rounded-xl border p-2 text-[11px]"
                        style={{ borderColor: C.statusSuccess, backgroundColor: 'rgba(22,163,74,0.1)' }}
                      >
                        <div className="text-[12px] font-medium" style={{ color: C.statusSuccess }}>
                          Solved · {activeAutopsy.faultLabel}
                        </div>
                        <p className="mt-0.5" style={{ color: C.textPrimary }}>
                          {activeAutopsy.faultDiagnosis}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {mode === 'quiz' && activeQuiz && (
              <div
                className="space-y-2 rounded-[16px] border p-2.5"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
              >
                <div className="flex items-center justify-between text-[12px] font-medium">
                  <span style={{ color: C.accentPrimary }}>
                    R-100 quiz ({quizCompletedIds.length}/{quizCatalog.items.length})
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {quizCatalog.items.map((q, idx) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => onLoadQuizItem(q)}
                        className="focus-ring h-5 w-5 rounded-full border text-[10px]"
                        style={{
                          borderColor: q.id === activeQuiz.id ? C.accentPrimary : C.glassBorder,
                          backgroundColor: quizCompletedIds.includes(q.id)
                            ? 'rgba(22,163,74,0.18)'
                            : q.id === activeQuiz.id
                              ? C.bgElevated
                              : 'transparent',
                          color: C.textPrimary,
                        }}
                      >
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="font-mono text-[9.5px] uppercase" style={{ color: C.textMuted }}>
                  {activeQuiz.topic}
                </div>
                <p className="text-[12px] font-semibold leading-snug" style={{ color: C.textPrimary }}>
                  <MathText text={activeQuiz.question} />
                </p>

                <div className="space-y-1">
                  {activeQuiz.options.map((opt) => {
                    const answered = Boolean(activeQuizChoice);
                    const isPicked = activeQuizChoice === opt.id;
                    const isCorrect = opt.id === activeQuiz.correctOptionId;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSelectedQuizChoice((p) => ({ ...p, [activeQuiz.id]: opt.id }));
                          if (opt.id === activeQuiz.correctOptionId) {
                            onMarkQuizCompleted(activeQuiz.id);
                          }
                        }}
                        className="focus-ring hover-band flex w-full items-start gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11px]"
                        style={{
                          borderColor:
                            answered && isCorrect
                              ? C.statusSuccess
                              : isPicked && !isCorrect
                                ? C.statusError
                                : C.glassBorder,
                          backgroundColor: C.bgElevated,
                          color: C.textPrimary,
                        }}
                      >
                        <strong className="font-mono uppercase">{opt.id}.</strong>
                        <span>
                          <MathText text={opt.label} />
                        </span>
                      </button>
                    );
                  })}
                </div>

                {activeQuizChoice && (
                  <p className="rounded-xl border px-2.5 py-2 text-[11px]" style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
                    <MathText text={activeQuiz.explanation} />
                  </p>
                )}
              </div>
            )}

            {/* Dynamic RK4 ODE Engine Toggle & Upset Injectors */}
            <div
              className="space-y-2 rounded-[14px] border p-2.5"
              style={{ borderColor: dynamicMode ? C.accentPrimary : C.glassBorder, backgroundColor: C.bgBase }}
            >
              <div className="flex items-center justify-between gap-2">
                <div
                  className="grid flex-1 grid-cols-2 overflow-hidden rounded-full border font-mono text-[9.5px] font-extrabold"
                  style={{ borderColor: C.glassBorder }}
                >
                  <button
                    type="button"
                    onClick={() => onToggleDynamicMode(false)}
                    className="focus-ring py-1"
                    style={{
                      backgroundColor: !dynamicMode ? C.accentPrimary : 'transparent',
                      color: !dynamicMode ? C.onAccentPrimary : C.textSecondary,
                    }}
                  >
                    Steady state
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleDynamicMode(true)}
                    className="focus-ring border-l py-1"
                    style={{
                      borderColor: C.glassBorder,
                      backgroundColor: dynamicMode ? C.accentPrimary : 'transparent',
                      color: dynamicMode ? C.onAccentPrimary : C.textSecondary,
                    }}
                  >
                    Live dynamic
                  </button>
                </div>

                {dynamicMode && (
                  <button
                    type="button"
                    onClick={onToggleDynamicPlay}
                    className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                    style={{ borderColor: C.glassBorder, color: C.textPrimary }}
                  >
                    {dynamicPlaying ? (
                      <>
                        <Pause className="h-3 w-3" aria-hidden="true" />
                        {(dynamicTimeSec / 60).toFixed(1)}m
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" aria-hidden="true" />
                        RUN
                      </>
                    )}
                  </button>
                )}
              </div>

              {dynamicMode && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1 font-mono text-[10px]">
                    <span style={{ color: C.textMuted }}>Sim speed</span>
                    <div className="flex gap-1">
                      {[1, 10, 30, 60].map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => onChangeSimSpeed(spd)}
                          className="focus-ring rounded-full border px-2 py-0.5 font-bold"
                          style={{
                            borderColor: simSpeed === spd ? C.accentPrimary : C.glassBorder,
                            backgroundColor: simSpeed === spd ? C.chipBg : 'transparent',
                            color: simSpeed === spd ? C.accentPrimary : C.textSecondary,
                          }}
                        >
                          {spd}×
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-1 text-[10px] font-semibold leading-tight">
                    <button
                      type="button"
                      onClick={() => onTriggerUpset('coolant_loss')}
                      className="focus-ring hover-band rounded-lg border py-1 text-center"
                      style={{ borderColor: C.glassBorder, color: C.statusError }}
                    >
                      Cut coolant
                    </button>
                    <button
                      type="button"
                      onClick={() => onTriggerUpset('agitator_trip')}
                      className="focus-ring hover-band rounded-lg border py-1 text-center"
                      style={{ borderColor: C.glassBorder, color: C.statusWarning }}
                    >
                      Trip agitator
                    </button>
                    <button
                      type="button"
                      onClick={() => onTriggerUpset('feed_surge')}
                      className="focus-ring hover-band rounded-lg border py-1 text-center"
                      style={{ borderColor: C.glassBorder, color: C.textPrimary }}
                    >
                      Surge feed
                    </button>
                    <button
                      type="button"
                      onClick={() => onTriggerUpset('reset_steady')}
                      className="focus-ring hover-band rounded-lg border py-1 text-center"
                      style={{ borderColor: C.glassBorder, color: C.statusSuccess }}
                    >
                      Back to steady
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Baseline Pin & Diagnose */}
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                {baselineInput ? (
                  <button
                    type="button"
                    onClick={onClearBaseline}
                    className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                    style={{ borderColor: C.accentPrimary, color: C.accentPrimary }}
                  >
                    <PinOff className="h-3 w-3" aria-hidden="true" />
                    Unpin
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onPinBaseline}
                    className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                    style={{ borderColor: C.glassBorder, color: C.textSecondary }}
                  >
                    <Pin className="h-3 w-3" aria-hidden="true" />
                    Pin baseline
                  </button>
                )}
                <button
                  type="button"
                  onClick={onResetToBaseline}
                  className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                  style={{ borderColor: C.glassBorder, color: C.textSecondary }}
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  onAskGibbs(
                    'Diagnose R-100 stability, van Heerden multiplicity margin, and mixing/jacket heat transfer right now.',
                  )
                }
                className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Diagnose
              </button>
            </div>

            {comparison && (
              <div
                className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-[10px]"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textSecondary }}
              >
                <span className="inline-flex items-center gap-1 font-bold" style={{ color: C.accentPrimary }}>
                  <GitCompareArrows className="h-3 w-3" aria-hidden="true" />
                  vs baseline
                </span>
                <span>
                  ΔT {comparison.tempDeltaC >= 0 ? '+' : ''}
                  {comparison.tempDeltaC.toFixed(1)}°C · ΔX {comparison.conversionDeltaPct >= 0 ? '+' : ''}
                  {comparison.conversionDeltaPct.toFixed(1)}%
                </span>
              </div>
            )}

            {mode === 'lab' && (
              <FailureConsequencePanel
                unitTag="R-100"
                baselineInput={CSTR_MACHINE_BLOCK.baselineInput}
                stressPresets={CSTR_MACHINE_BLOCK.stressPresets}
                report={failureReport}
                onApplyInput={(next) => onInputChange(next)}
                onResetToBaseline={onResetToBaseline}
                onAskGibbs={onAskGibbs}
              />
            )}

            {/* Toggle Row: Branch Preference, Control Mode, Wall Baffles */}
            <div className="grid grid-cols-3 gap-1.5">
              <div className="space-y-1">
                <div className="font-mono text-[10px] font-bold" style={{ color: C.textMuted }}>
                  Branch
                </div>
                <button
                  type="button"
                  onClick={() =>
                    patchInput(
                      'branchPreference',
                      input.branchPreference === 'ignited' ? 'extinguished' : 'ignited',
                    )
                  }
                  className="focus-ring flex w-full items-center justify-center gap-1 rounded-full border py-1 font-mono text-[10px] font-extrabold"
                  style={{
                    borderColor: input.branchPreference === 'ignited' ? C.accentPrimary : '#38bdf8',
                    backgroundColor: C.bgElevated,
                    color: input.branchPreference === 'ignited' ? C.accentPrimary : '#38bdf8',
                  }}
                >
                  <Flame className="h-2.5 w-2.5" aria-hidden="true" />
                  {input.branchPreference === 'ignited' ? 'Ignited' : 'Cold'}
                </button>
              </div>

              <div className="space-y-1">
                <div className="font-mono text-[10px] font-bold" style={{ color: C.textMuted }}>
                  TIC-100 loop
                </div>
                <button
                  type="button"
                  onClick={() =>
                    patchInput('controlMode', input.controlMode === 'manual' ? 'auto_pid' : 'manual')
                  }
                  className="focus-ring flex w-full items-center justify-center gap-1 rounded-full border py-1 font-mono text-[10px] font-extrabold"
                  style={{
                    borderColor: input.controlMode === 'auto_pid' ? C.statusSuccess : C.glassBorder,
                    backgroundColor: input.controlMode === 'auto_pid' ? C.statusSuccess : C.bgElevated,
                    color: input.controlMode === 'auto_pid' ? '#ffffff' : C.textPrimary,
                  }}
                >
                  <Zap className="h-2.5 w-2.5" aria-hidden="true" />
                  {input.controlMode === 'auto_pid' ? 'Auto PID' : 'Manual'}
                </button>
              </div>

              <div className="space-y-1">
                <div className="font-mono text-[10px] font-bold" style={{ color: C.textMuted }}>
                  BF-100 baffles
                </div>
                <button
                  type="button"
                  onClick={() => patchInput('bafflesInstalled', !input.bafflesInstalled)}
                  className="focus-ring flex w-full items-center justify-center rounded-full border py-1 font-mono text-[10px] font-extrabold"
                  style={{
                    borderColor: input.bafflesInstalled ? C.glassBorder : C.statusWarning,
                    backgroundColor: input.bafflesInstalled ? C.bgElevated : 'rgba(245,158,11,0.14)',
                    color: input.bafflesInstalled ? C.textPrimary : C.statusWarning,
                  }}
                >
                  {input.bafflesInstalled ? 'Baffled' : 'Unbaffled'}
                </button>
              </div>
            </div>

            {/* Process Operating Sliders */}
            <div className="space-y-2.5">
              {input.controlMode === 'manual' ? (
                <OperateSlider
                  label={<SliderLabel name="Coolant flow" tag="TV-100" />}
                  value={input.coolantFlowKgS}
                  unit="kg/s"
                  min={0.05}
                  max={12.0}
                  step={0.1}
                  fmt={(v) => v.toFixed(2)}
                  aiHighlighted={aiHighlightedFields?.has('coolantFlowKgS')}
                  onChange={(v) => patchInput('coolantFlowKgS', v)}
                />
              ) : (
                <>
                  <OperateSlider
                    label={<SliderLabel name="PID setpoint" sym="T_sp" />}
                    ariaLabel="PID Setpoint T_sp"
                    value={input.tempSetpointC}
                    unit="°C"
                    min={45}
                    max={95}
                    step={0.5}
                    fmt={(v) => v.toFixed(1)}
                    aiHighlighted={aiHighlightedFields?.has('tempSetpointC')}
                    onChange={(v) => patchInput('tempSetpointC', v)}
                  />
                  <OperateSlider
                    label={<SliderLabel name="PID gain" sym="K_c" />}
                    ariaLabel="PID Proportional Gain K_c"
                    value={input.pidKc}
                    unit="—"
                    min={0.02}
                    max={1.8}
                    step={0.02}
                    fmt={(v) => v.toFixed(2)}
                    aiHighlighted={aiHighlightedFields?.has('pidKc')}
                    onChange={(v) => patchInput('pidKc', v)}
                  />
                  <OperateSlider
                    label={<SliderLabel name="PID integral time" sym="τ_I" />}
                    ariaLabel="PID Integral Time tau_I"
                    value={input.pidTauISec}
                    unit="s"
                    min={8}
                    max={300}
                    step={2}
                    fmt={(v) => v.toFixed(0)}
                    aiHighlighted={aiHighlightedFields?.has('pidTauISec')}
                    onChange={(v) => patchInput('pidTauISec', v)}
                  />
                </>
              )}

              <OperateSlider
                label={<SliderLabel name="Agitator speed" tag="M-100" />}
                value={input.agitatorRpm}
                unit="RPM"
                min={0}
                max={240}
                step={5}
                fmt={(v) => Math.round(v).toString()}
                aiHighlighted={aiHighlightedFields?.has('agitatorRpm')}
                onChange={(v) => patchInput('agitatorRpm', Math.round(v))}
              />
              <OperateSlider
                label={<SliderLabel name="Feed flow" sym="F_0" tag="FV-100" />}
                ariaLabel="Feed Flow F_0"
                value={Number((input.feedFlowM3s * 1000).toFixed(2))}
                unit="L/s"
                min={1.5}
                max={8.0}
                step={0.1}
                fmt={(v) => v.toFixed(2)}
                aiHighlighted={aiHighlightedFields?.has('feedFlowM3s')}
                onChange={(v) => patchInput('feedFlowM3s', v / 1000)}
              />
              <OperateSlider
                label={<SliderLabel name="Feed PO concentration" sym="C_A0" />}
                ariaLabel="Feed PO Concentration C_A0"
                value={input.feedConcMolM3}
                unit="mol/m³"
                min={1500}
                max={5500}
                step={50}
                fmt={(v) => Math.round(v).toString()}
                aiHighlighted={aiHighlightedFields?.has('feedConcMolM3')}
                onChange={(v) => patchInput('feedConcMolM3', Math.round(v))}
              />
              <OperateSlider
                label={<SliderLabel name="Feed temperature" sym="T_0" />}
                ariaLabel="Feed Temperature T_0"
                value={input.feedTempC}
                unit="°C"
                min={10}
                max={45}
                step={0.5}
                fmt={(v) => v.toFixed(1)}
                aiHighlighted={aiHighlightedFields?.has('feedTempC')}
                onChange={(v) => patchInput('feedTempC', v)}
              />
              <OperateSlider
                label={<SliderLabel name="Coolant inlet temperature" sym="T_j,in" />}
                ariaLabel="Coolant Inlet Temperature"
                value={input.coolantInletTempC}
                unit="°C"
                min={5}
                max={38}
                step={0.5}
                fmt={(v) => v.toFixed(1)}
                aiHighlighted={aiHighlightedFields?.has('coolantInletTempC')}
                onChange={(v) => patchInput('coolantInletTempC', v)}
              />
              <OperateSlider
                label={<SliderLabel name="Jacket fouling" sym="R_f × 10^4" />}
                ariaLabel="Jacket Fouling R_f"
                value={Number((input.jacketFouling * 1e4).toFixed(2))}
                unit="m²·K/W"
                min={0}
                max={20}
                step={0.5}
                fmt={(v) => v.toFixed(1)}
                aiHighlighted={aiHighlightedFields?.has('jacketFouling')}
                onChange={(v) => patchInput('jacketFouling', v / 1e4)}
              />
            </div>

            {result.warnings.length > 0 && (() => {
              const hasCritical = result.warnings.some((w) => CSTR_WARNING_META[w]?.severity === 'critical');
              const accentColor = hasCritical ? C.statusError : C.statusWarning;
              return (
                <div
                  className="rounded-2xl border p-2.5"
                  role="alert"
                  style={{
                    borderColor: hasCritical ? 'rgba(239,68,68,0.28)' : 'rgba(245,158,11,0.3)',
                    backgroundColor: hasCritical ? 'rgba(239,68,68,0.06)' : 'rgba(245,158,11,0.07)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: C.textPrimary }}>
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                      Active alerts
                    </span>
                    <span
                      className="rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold"
                      style={{ borderColor: accentColor, color: accentColor }}
                    >
                      {result.warnings.length}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {result.warnings.map((code) => {
                      const meta = CSTR_WARNING_META[code] ?? { label: code, severity: 'warning' };
                      const clr = meta.severity === 'critical' ? C.statusError : C.statusWarning;
                      return (
                        <span
                          key={code}
                          className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium"
                          style={{
                            borderColor: C.glassBorder,
                            backgroundColor: C.bgBase,
                            color: C.textPrimary,
                          }}
                        >
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: clr }} aria-hidden="true" />
                          {meta.label}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </>
        )}

        {tab === 'van_heerden' && (
          <VanHeerdenChart result={result} baselineResult={baselineResult} />
        )}

        {tab === 'trends' && (
          <CstrTrendChart
            points={trendPoints}
            isLiveDynamic={dynamicMode}
            controlMode={input.controlMode}
            tempSetpointC={input.tempSetpointC}
          />
        )}

        {tab === 'provenance' && (
          <div className="space-y-3">
            <div className="rounded-xl border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-extrabold tracking-wider" style={{ color: C.statusWarning }}>
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                Model boundaries
              </div>
              <ul className="mt-1.5 space-y-1 text-[11px]" style={{ color: C.textSecondary }}>
                {provenanceCatalog.modelBoundaries.map((b, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span style={{ color: C.textMuted }}>•</span>
                    <span>
                      <MathText text={b} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              {provenanceCatalog.entries.map((entry) => {
                const focused = focusedProvenanceId === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onOpenProvenance(entry.id)}
                    className="focus-ring w-full rounded-xl border p-2.5 text-left"
                    style={{
                      borderColor: focused ? C.accentPrimary : C.glassBorder,
                      backgroundColor: focused ? C.bgElevated : C.bgBase,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px] font-medium">
                      <span
                        className="rounded-full border px-2 py-0.5 uppercase tracking-[0.06em]"
                        style={{ borderColor: C.glassBorder, color: C.accentPrimary }}
                      >
                        {entry.category}
                      </span>
                    </div>
                    <div className="mt-1 text-[12px] font-bold" style={{ color: C.textPrimary }}>
                      {entry.label}
                    </div>
                    <EquationBlock equation={entry.equation} compact className="mt-1.5" />
                    <p className="mt-1.5 text-[11px]" style={{ color: C.textSecondary }}>
                      <MathText text={entry.scope} />
                    </p>
                    <p className="mt-0.5 font-mono text-[9.5px]" style={{ color: C.textMuted }}>
                      {entry.citation}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Footer */}
      <div
        className="flex items-center justify-between border-t px-3 py-1.5 font-mono text-[9.5px]"
        style={{ borderColor: C.glassBorder, color: C.textMuted }}
      >
        <span className="inline-flex items-center gap-1">
          <Wrench className="h-3 w-3" aria-hidden="true" />
          R-100 · 2.50 m³ 316L/SA-516
        </span>
        <span>MAWP 4.5 bar · PSV 3.6 bar</span>
      </div>
    </aside>
  );
}
