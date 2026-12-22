'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Compass,
  Eye,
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
} from 'lucide-react';
import autopsyCatalogJson from '@/data/heat-exchanger/autopsy-cases.json';
import guideCatalogJson from '@/data/heat-exchanger/guide-chapters.json';
import provenanceCatalogJson from '@/data/heat-exchanger/provenance.json';
import quizCatalogJson from '@/data/heat-exchanger/quiz-items.json';
import { FailureConsequencePanel } from '@/components/arena/FailureConsequencePanel';
import { OperateSlider } from '@/components/lab/OperateSlider';
import { EquationBlock, formatSciNotation, MathText } from '@/components/ui/MathText';
import { SliderLabel } from '@/components/ui/SliderLabel';
import { Tex } from '@/components/ui/Tex';
import type { DirectorPlaybackStatus } from '@/lib/arena/directorTypes';
import type { ArenaMode } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';
import { HEAT_EXCHANGER_MACHINE_BLOCK } from '@/lib/machine/blocks/heatExchangerBlock';
import {
  compareHeatExchangerRuns,
  HX_SPEC_MAX_SHELL_DP,
  HX_SPEC_MAX_TH_OUT,
  HX_SPEC_MAX_TUBE_DP,
  HX_SPEC_MIN_FT,
} from '@/lib/heatExchanger/compare';
import {
  type HeatExchangerInput,
  type HeatExchangerResult,
  type HxAutopsyCase,
  type HxAutopsyCasesCatalog,
  type HxGuideChapter,
  type HxGuideChaptersCatalog,
  type HxProvenanceCatalog,
  type HxQuizItem,
  type HxQuizItemsCatalog,
  type HxWarningCode,
} from '@/lib/heatExchanger/schema';
import { AxialTempChart } from './AxialTempChart';

const HX_WARNING_META: Record<HxWarningCode, { label: string; severity: 'critical' | 'warning' }> = {
  HIGH_FOULING: { label: 'Heavy tube fouling', severity: 'warning' },
  SHELL_DP_HIGH: { label: 'Shell ΔP above spec', severity: 'critical' },
  TUBE_DP_HIGH: { label: 'Tube ΔP above spec', severity: 'critical' },
  TEMP_CROSS_PENALTY: { label: 'Temperature cross (LMTD penalty)', severity: 'warning' },
  LOW_REYNOLDS: { label: 'Low tube-side flow', severity: 'warning' },
  PLUGGED_TUBES: { label: 'Plugged tubes losing area', severity: 'warning' },
  COCURRENT_PINCH: { label: 'Co-current pinch', severity: 'warning' },
  OFF_SPEC_OUTLET: { label: 'Outlet above 70 °C spec', severity: 'critical' },
};

export type HxWorkbenchTab = 'operate' | 'profile' | 'hydraulics' | 'provenance';

const autopsyCatalog = autopsyCatalogJson as HxAutopsyCasesCatalog;
const guideCatalog = guideCatalogJson as HxGuideChaptersCatalog;
const provenanceCatalog = provenanceCatalogJson as HxProvenanceCatalog;
const quizCatalog = quizCatalogJson as HxQuizItemsCatalog;

export function checkHxAutopsyRecovery(
  ac: HxAutopsyCase,
  result: HeatExchangerResult,
): { passed: boolean; checks: Array<{ label: string; ok: boolean; value: string }> } {
  const c = ac.recoveryCriteria;
  const checks: Array<{ label: string; ok: boolean; value: string }> = [];

  if (c.maxTHotOutC !== undefined) {
    checks.push({
      label: `T_h,out ≤ ${c.maxTHotOutC.toFixed(0)} °C`,
      ok: result.tHotOutC <= c.maxTHotOutC,
      value: `${result.tHotOutC.toFixed(1)} °C`,
    });
  }
  if (c.maxFoulingSharePct !== undefined) {
    checks.push({
      label: `Fouling share ≤ ${c.maxFoulingSharePct}%`,
      ok: result.resistances.foulingPct <= c.maxFoulingSharePct,
      value: `${result.resistances.foulingPct.toFixed(1)}%`,
    });
  }
  if (c.minBypassJcJb !== undefined) {
    const prod = result.bellDelaware.Jc * result.bellDelaware.Jb;
    checks.push({
      label: `Jc·Jb ≥ ${c.minBypassJcJb.toFixed(2)}`,
      ok: prod >= c.minBypassJcJb,
      value: prod.toFixed(2),
    });
  }
  if (c.maxShellDpKPa !== undefined) {
    checks.push({
      label: `Shell ΔPs ≤ ${c.maxShellDpKPa} kPa`,
      ok: result.bellDelaware.deltaPShellKPa <= c.maxShellDpKPa,
      value: `${result.bellDelaware.deltaPShellKPa.toFixed(1)} kPa`,
    });
  }
  if (c.maxTubeDpKPa !== undefined) {
    checks.push({
      label: `Tube ΔPt ≤ ${c.maxTubeDpKPa} kPa`,
      ok: result.tubeSide.deltaPTubeKPa <= c.maxTubeDpKPa,
      value: `${result.tubeSide.deltaPTubeKPa.toFixed(1)} kPa`,
    });
  }
  if (c.requireArrangement !== undefined) {
    checks.push({
      label: `Flow = ${c.requireArrangement}`,
      ok: result.inputs.flowArrangement === c.requireArrangement,
      value: result.inputs.flowArrangement,
    });
  }
  if (c.minFt !== undefined) {
    checks.push({
      label: `Ft ≥ ${c.minFt.toFixed(2)}`,
      ok: result.ftCorrection >= c.minFt,
      value: result.ftCorrection.toFixed(3),
    });
  }

  return { passed: checks.every((it) => it.ok), checks };
}

export interface HeatExchangerWorkbenchProps {
  open: boolean;
  onClose: () => void;
  mode: ArenaMode;
  tab: HxWorkbenchTab;
  onTabChange: (t: HxWorkbenchTab) => void;
  input: HeatExchangerInput;
  onInputChange: (next: HeatExchangerInput) => void;
  aiHighlightedFields?: Set<keyof HeatExchangerInput>;
  onResetToBaseline: () => void;
  result: HeatExchangerResult;
  baselineInput: HeatExchangerInput | null;
  baselineResult: HeatExchangerResult | null;
  onPinBaseline: () => void;
  onClearBaseline: () => void;
  onSelectStagePart: (id: string) => void;
  focusedProvenanceId: string | null;
  onOpenProvenance: (id: string) => void;
  onAskGibbs: (prompt: string) => void;
  chapterIndex: number;
  onSelectChapter: (idx: number, chapter: HxGuideChapter) => void;
  directorStatus?: DirectorPlaybackStatus;
  directorScriptId?: string | null;
  directorBeatIndex?: number;
  directorHasAudio?: boolean;
  onPlayGuidedLab?: (chapter: HxGuideChapter, beatIdx?: number) => void;
  onPauseGuidedLab?: () => void;
  onResumeGuidedLab?: () => void;
  activeAutopsyId: string | null;
  onLoadAutopsyCase: (ac: HxAutopsyCase) => void;
  onClearAutopsyCase: () => void;
  revealedClueCount: number;
  onRevealAutopsyClue: (caseId: string, nextCount: number) => void;
  onFocusAutopsyClue: (clue: HxAutopsyCase['clues'][number]) => void;
  autopsySolvedIds: string[];
  onMarkAutopsySolved: (caseId: string) => void;
  activeQuizId: string | null;
  onLoadQuizItem: (q: HxQuizItem) => void;
  quizCompletedIds: string[];
  onMarkQuizCompleted: (quizId: string) => void;
}

export function HeatExchangerWorkbench({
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
  onSelectStagePart,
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
}: HeatExchangerWorkbenchProps) {
  const [selectedQuizChoice, setSelectedQuizChoice] = useState<Record<string, 'a' | 'b' | 'c' | 'd'>>({});

  const comparison = useMemo(
    () => (baselineResult ? compareHeatExchangerRuns(baselineResult, result) : null),
    [baselineResult, result],
  );
  const failureReport = useMemo(
    () => HEAT_EXCHANGER_MACHINE_BLOCK.evaluateFailures(result),
    [result],
  );

  if (!open) return null;

  const activeAutopsy = activeAutopsyId
    ? autopsyCatalog.cases.find((c) => c.id === activeAutopsyId) ?? null
    : null;
  const recoveryCheck = activeAutopsy ? checkHxAutopsyRecovery(activeAutopsy, result) : null;
  const activeQuiz =
    quizCatalog.items.find((q) => q.id === activeQuizId) ?? quizCatalog.items[0];
  const activeQuizChoice = activeQuiz ? selectedQuizChoice[activeQuiz.id] : undefined;

  const patchInput = <K extends keyof HeatExchangerInput>(key: K, val: HeatExchangerInput[K]) => {
    const next = { ...input, [key]: val };
    if (key === 'tColdInC' && next.tHotInC <= (val as number) + 10) {
      next.tHotInC = Math.min(160, (val as number) + 15);
    }
    if (key === 'tHotInC' && (val as number) <= next.tColdInC + 10) {
      next.tColdInC = Math.max(10, (val as number) - 15);
    }
    onInputChange(next);
  };

  return (
    <aside
      className="glass-strong absolute inset-x-2 bottom-2 top-[94px] z-30 flex flex-col overflow-hidden rounded-[22px] sm:top-[56px] md:inset-x-auto md:bottom-3 md:right-3 md:top-[58px] md:w-[366px] xl:w-[386px]"
      aria-label="E-100 Engineering Workbench"
    >
      {/* Top 4 Workbench Tabs */}
      <div
        className="flex items-center justify-between gap-2 border-b px-3 py-2"
        style={{ borderColor: C.glassBorder }}
      >
        <div className="flex items-center gap-1 text-[11.5px] font-medium">
          {(
            [
              ['operate', 'Operate'],
              ['profile', 'Profile'],
              ['hydraulics', 'Hydraulics'],
              ['provenance', 'Sources'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              className="focus-ring rounded-full px-2.5 py-1 transition-colors"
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

      {/* Live Summary KPI Strip */}
      <div
        className="grid grid-cols-4 gap-1 border-b px-3 py-2 font-mono text-[10px]"
        style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
      >
        <div>
          <div style={{ color: C.textMuted }}>
            <MathText text="T_h,out" />
          </div>
          <strong style={{ color: result.tHotOutC <= HX_SPEC_MAX_TH_OUT ? C.statusSuccess : C.statusError }}>
            {result.tHotOutC.toFixed(1)} °C
          </strong>
        </div>
        <div>
          <div style={{ color: C.textMuted }}>
            Duty <i className="italic">Q</i>
          </div>
          <strong style={{ color: C.textPrimary }}>{result.dutyMW.toFixed(2)} MW</strong>
        </div>
        <div>
          <div style={{ color: C.textMuted }}>
            <MathText text="Uo" />
          </div>
          <strong style={{ color: C.textPrimary }}>{result.uOverallWm2K.toFixed(0)}</strong>
        </div>
        <div>
          <div style={{ color: C.textMuted }}>
            <MathText text="ΔPs / ΔPt" />
          </div>
          <strong
            style={{
              color:
                result.bellDelaware.deltaPShellKPa > HX_SPEC_MAX_SHELL_DP ||
                result.tubeSide.deltaPTubeKPa > HX_SPEC_MAX_TUBE_DP
                  ? C.statusWarning
                  : C.textPrimary,
            }}
          >
            {result.bellDelaware.deltaPShellKPa.toFixed(0)}/{result.tubeSide.deltaPTubeKPa.toFixed(0)} kPa
          </strong>
        </div>
      </div>

      {/* Scrollable Tab Content */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {tab === 'operate' && (
          <>
            {/* Mode-Specific Interactive Cards: Guide / Autopsy / Quiz */}
            {mode === 'guide' && (
              <div
                className="space-y-2 rounded-[16px] border p-2.5"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-extrabold tracking-wider" style={{ color: C.accentPrimary }}>
                    E-100 guided labs ({guideCatalog.chapters.length})
                  </span>
                  <span className="font-mono text-[9.5px]" style={{ color: C.textMuted }}>
                    Ch {chapterIndex + 1}/{guideCatalog.chapters.length}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {guideCatalog.chapters.map((ch, idx) => {
                    const selected = idx === chapterIndex;
                    const playingThis =
                      directorScriptId === ch.id && directorStatus === 'playing';
                    const pausedThis =
                      directorScriptId === ch.id && directorStatus === 'paused';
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
                    E-100 autopsy ({autopsySolvedIds.length}/{autopsyCatalog.cases.length})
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
                            <div className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: solved ? C.statusSuccess : C.statusWarning }}>
                              <span>{ac.caseNumber}</span>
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
                    <div className="rounded-xl border p-2" style={{ borderColor: C.statusWarning, backgroundColor: 'rgba(245,158,11,0.08)' }}>
                      <div className="text-[12px] font-medium" style={{ color: C.statusWarning }}>
                        {activeAutopsy.caseNumber} · {activeAutopsy.title}
                      </div>
                      <p className="mt-0.5 text-[11.5px]" style={{ color: C.textPrimary }}>
                        {activeAutopsy.symptomSummary}
                      </p>
                    </div>

                    {/* Recovery Checks Checklist */}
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

                    {/* Clues */}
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
                      <div className="rounded-xl border p-2 text-[11px]" style={{ borderColor: C.statusSuccess, backgroundColor: 'rgba(22,163,74,0.1)' }}>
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
                    E-100 quiz ({quizCompletedIds.length}/{quizCatalog.items.length})
                  </span>
                  <div className="flex gap-1">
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

            {/* Baseline Pin & Compare Strip */}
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
                    Unpin baseline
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
                onClick={() => onAskGibbs('Analyze the current E-100 operating point, resistance breakdown, and outlet margin.')}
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
                  ΔQ {comparison.dutyDeltaMW >= 0 ? '+' : ''}
                  {comparison.dutyDeltaMW.toFixed(2)} MW · ΔTh {comparison.tHotOutDeltaC >= 0 ? '+' : ''}
                  {comparison.tHotOutDeltaC.toFixed(1)}°C
                </span>
              </div>
            )}

            {mode === 'lab' && (
              <FailureConsequencePanel
                unitTag="E-100"
                baselineInput={HEAT_EXCHANGER_MACHINE_BLOCK.baselineInput}
                stressPresets={HEAT_EXCHANGER_MACHINE_BLOCK.stressPresets}
                report={failureReport}
                onApplyInput={(next) => onInputChange(next)}
                onResetToBaseline={onResetToBaseline}
                onAskGibbs={onAskGibbs}
              />
            )}

            {/* Arrangement & Tube Passes Toggles */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="text-[12px] font-medium" style={{ color: C.textMuted }}>
                  Flow arrangement
                </div>
                <div className="grid grid-cols-2 overflow-hidden rounded-full border font-mono text-[9.5px] font-extrabold" style={{ borderColor: C.glassBorder }}>
                  {(
                    [
                      ['counter-current', 'Counter'],
                      ['co-current', 'Co-current'],
                    ] as const
                  ).map(([val, lbl], idx) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => patchInput('flowArrangement', val)}
                      className={`focus-ring py-1 ${idx > 0 ? 'border-l' : ''}`}
                      style={{
                        borderColor: C.glassBorder,
                        backgroundColor: input.flowArrangement === val ? C.accentPrimary : 'transparent',
                        color: input.flowArrangement === val ? C.onAccentPrimary : C.textSecondary,
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[12px] font-medium" style={{ color: C.textMuted }}>
                  Tube passes
                </div>
                <div className="grid grid-cols-2 overflow-hidden rounded-full border font-mono text-[9.5px] font-extrabold" style={{ borderColor: C.glassBorder }}>
                  {([1, 2] as const).map((p, idx) => (
                    <button
                      key={p}
                      type="button"
                      disabled={input.flowArrangement === 'co-current' && p === 2}
                      onClick={() => patchInput('tubePasses', p)}
                      className={`focus-ring py-1 disabled:opacity-40 ${idx > 0 ? 'border-l' : ''}`}
                      style={{
                        borderColor: C.glassBorder,
                        backgroundColor: result.tubeSide.effectivePasses === p ? C.accentPrimary : 'transparent',
                        color: result.tubeSide.effectivePasses === p ? C.onAccentPrimary : C.textSecondary,
                      }}
                    >
                      {p}-pass
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Primary Thermal & Mechanical Sliders */}
            <div className="space-y-2.5">
              <OperateSlider
                label={<SliderLabel name="Hot toluene flow" sym="ṁ_h" />}
                ariaLabel="Hot Toluene Flow m_h"
                value={input.mHotKgS}
                unit="kg/s"
                min={2.0}
                max={20.0}
                step={0.2}
                fmt={(v) => v.toFixed(1)}
                aiHighlighted={aiHighlightedFields?.has('mHotKgS')}
                onChange={(v) => patchInput('mHotKgS', v)}
              />
              <OperateSlider
                label={<SliderLabel name="Hot inlet temperature" sym="T_h,in" />}
                ariaLabel="Hot Inlet Temperature T_h,in"
                value={input.tHotInC}
                unit="°C"
                min={80}
                max={160}
                step={1}
                fmt={(v) => v.toFixed(0)}
                aiHighlighted={aiHighlightedFields?.has('tHotInC')}
                onChange={(v) => patchInput('tHotInC', v)}
              />
              <OperateSlider
                label={<SliderLabel name="Cooling water flow" sym="ṁ_c" />}
                ariaLabel="Cooling Water Flow m_c"
                value={input.mColdKgS}
                unit="kg/s"
                min={3.0}
                max={25.0}
                step={0.2}
                fmt={(v) => v.toFixed(1)}
                aiHighlighted={aiHighlightedFields?.has('mColdKgS')}
                onChange={(v) => patchInput('mColdKgS', v)}
              />
              <OperateSlider
                label={<SliderLabel name="Cooling water inlet" sym="T_c,in" />}
                ariaLabel="Cooling Water Inlet Temperature T_c,in"
                value={input.tColdInC}
                unit="°C"
                min={10}
                max={40}
                step={1}
                fmt={(v) => v.toFixed(0)}
                aiHighlighted={aiHighlightedFields?.has('tColdInC')}
                onChange={(v) => patchInput('tColdInC', v)}
              />
              <OperateSlider
                label={<SliderLabel name="Fouling factor" sym="R_f × 10^4" />}
                ariaLabel="Fouling Factor R_f"
                value={Number((input.foulingFactor * 1e4).toFixed(2))}
                unit="m²·K/W"
                min={0}
                max={20}
                step={0.5}
                fmt={(v) => v.toFixed(1)}
                aiHighlighted={aiHighlightedFields?.has('foulingFactor')}
                onChange={(v) => patchInput('foulingFactor', v / 1e4)}
              />
              <OperateSlider
                label={<SliderLabel name="Segmental baffles" sym="N_b" />}
                ariaLabel="Segmental Baffles N_b"
                value={input.baffleCount}
                unit="plates"
                min={3}
                max={14}
                step={1}
                fmt={(v) => `${Math.round(v)}`}
                aiHighlighted={aiHighlightedFields?.has('baffleCount')}
                onChange={(v) => patchInput('baffleCount', Math.round(v))}
              />
              <OperateSlider
                label="Baffle window cut"
                value={input.baffleCutPct}
                unit="%"
                min={15}
                max={45}
                step={1}
                fmt={(v) => v.toFixed(0)}
                aiHighlighted={aiHighlightedFields?.has('baffleCutPct')}
                onChange={(v) => patchInput('baffleCutPct', v)}
              />
              <OperateSlider
                label="Plugged tubes"
                value={input.pluggedTubePct}
                unit="%"
                min={0}
                max={60}
                step={2}
                fmt={(v) => v.toFixed(0)}
                aiHighlighted={aiHighlightedFields?.has('pluggedTubePct')}
                onChange={(v) => patchInput('pluggedTubePct', v)}
              />
            </div>

            {result.warnings.length > 0 && (() => {
              const hasCritical = result.warnings.some((w) => HX_WARNING_META[w]?.severity === 'critical');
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
                      const meta = HX_WARNING_META[code] ?? { label: code, severity: 'warning' };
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
                          <MathText text={meta.label} />
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </>
        )}

        {tab === 'profile' && <AxialTempChart result={result} baselineResult={baselineResult} />}

        {tab === 'hydraulics' && (
          <div className="space-y-3">
            {/* Bell-Delaware Shell-Side Summary */}
            <div
              className="rounded-[14px] border p-2.5"
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-extrabold tracking-wider" style={{ color: C.textSecondary }}>
                  Bell–Delaware shell side
                </span>
                <button
                  type="button"
                  onClick={() => onSelectStagePart('baffles')}
                  className="focus-ring inline-flex items-center gap-1 text-[12px] font-medium"
                  style={{ color: C.accentPrimary }}
                >
                  Focus baffles
                  <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[10.5px]">
                <div className="rounded-lg border px-2 py-1.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
                  <div className="text-[10px]" style={{ color: C.textMuted }}>
                    Shell Film <MathText text="h_o" />
                  </div>
                  <strong style={{ color: C.textPrimary }}>{result.bellDelaware.hoWm2K.toFixed(1)} W/(m²·K)</strong>
                </div>
                <div className="rounded-lg border px-2 py-1.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
                  <div className="text-[10px]" style={{ color: C.textMuted }}>
                    Shell <MathText text="ΔPs" /> (≤ 70 kPa)
                  </div>
                  <strong style={{ color: result.bellDelaware.deltaPShellKPa > 70 ? C.statusError : C.textPrimary }}>
                    {result.bellDelaware.deltaPShellKPa.toFixed(1)} kPa
                  </strong>
                </div>
                <div className="rounded-lg border px-2 py-1.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
                  <div className="text-[10px]" style={{ color: C.textMuted }}>
                    <MathText text="Shell Re_s / v_s" />
                  </div>
                  <strong style={{ color: C.textPrimary }}>
                    {Math.round(result.bellDelaware.reShell)} · {result.bellDelaware.vShellMs.toFixed(2)} m/s
                  </strong>
                </div>
                <div className="rounded-lg border px-2 py-1.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
                  <div className="text-[10px]" style={{ color: C.textMuted }}>Bypass Fraction</div>
                  <strong style={{ color: result.bellDelaware.bypassFraction > 0.25 ? C.statusWarning : C.textPrimary }}>
                    {(result.bellDelaware.bypassFraction * 100).toFixed(0)}%
                  </strong>
                </div>
              </div>

              <div className="mt-2 grid grid-cols-5 gap-1 text-center font-mono text-[9.5px]">
                {(
                  [
                    ['Jc', result.bellDelaware.Jc],
                    ['Jl', result.bellDelaware.Jl],
                    ['Jb', result.bellDelaware.Jb],
                    ['Jr', result.bellDelaware.Jr],
                    ['Js', result.bellDelaware.Js],
                  ] as const
                ).map(([lbl, val]) => (
                  <div key={lbl} className="rounded-lg border py-1" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
                    <div style={{ color: C.textMuted }}>
                      <MathText text={lbl} />
                    </div>
                    <strong style={{ color: val < 0.8 ? C.statusWarning : C.textPrimary }}>{val.toFixed(2)}</strong>
                  </div>
                ))}
              </div>
            </div>

            {/* Gnielinski / Darcy-Weisbach Tube-Side Summary */}
            <div
              className="rounded-[14px] border p-2.5"
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-extrabold tracking-wider" style={{ color: C.textSecondary }}>
                  Tube side: Gnielinski and Darcy Δ<i className="italic">P</i>
                </span>
                <button
                  type="button"
                  onClick={() => onSelectStagePart('tubesheet_front')}
                  className="focus-ring inline-flex items-center gap-1 text-[12px] font-medium"
                  style={{ color: C.accentPrimary }}
                >
                  Tubesheet
                  <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[10.5px]">
                <div className="rounded-lg border px-2 py-1.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
                  <div className="text-[10px]" style={{ color: C.textMuted }}>
                    Tube Film <MathText text="h_i" />
                  </div>
                  <strong style={{ color: C.textPrimary }}>{Math.round(result.tubeSide.hiWm2K)} W/(m²·K)</strong>
                </div>
                <div className="rounded-lg border px-2 py-1.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
                  <div className="text-[10px]" style={{ color: C.textMuted }}>
                    Tube <MathText text="ΔPt" /> (≤ 35 kPa)
                  </div>
                  <strong style={{ color: result.tubeSide.deltaPTubeKPa > 35 ? C.statusError : C.textPrimary }}>
                    {result.tubeSide.deltaPTubeKPa.toFixed(1)} kPa
                  </strong>
                </div>
                <div className="rounded-lg border px-2 py-1.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
                  <div className="text-[10px]" style={{ color: C.textMuted }}>
                    <MathText text="Tube Re_t / v_t" />
                  </div>
                  <strong style={{ color: C.textPrimary }}>
                    {Math.round(result.tubeSide.reTube)} · {result.tubeSide.vTubeMs.toFixed(2)} m/s
                  </strong>
                </div>
                <div className="rounded-lg border px-2 py-1.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
                  <div className="text-[10px]" style={{ color: C.textMuted }}>Active Tubes</div>
                  <strong style={{ color: result.inputs.pluggedTubePct >= 20 ? C.statusWarning : C.textPrimary }}>
                    {result.tubeSide.activeTubes}/128 ({result.tubeSide.effectivePasses}P)
                  </strong>
                </div>
              </div>
            </div>

            {/* Process Spec Guardrails */}
            <div className="rounded-xl border px-2.5 py-2 font-mono text-[10px]" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
              <div className="flex items-center justify-between">
                <span style={{ color: C.textMuted }}>
                  Bowman <MathText text="Ft" /> (≥ {HX_SPEC_MIN_FT})
                </span>
                <strong style={{ color: result.ftCorrection < HX_SPEC_MIN_FT ? C.statusWarning : C.statusSuccess }}>
                  {result.ftCorrection.toFixed(3)}
                </strong>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span style={{ color: C.textMuted }}>Solve Time &amp; Energy Err</span>
                <strong style={{ color: C.textPrimary }}>
                  {result.solveTimeMs.toFixed(2)} ms · {formatSciNotation(result.energyBalanceErrRel)}
                </strong>
              </div>
            </div>
          </div>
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

      {/* Bottom Solve Integrity Footer */}
      <div
        className="flex items-center justify-between border-t px-3 py-1.5 font-mono text-[9.5px]"
        style={{ borderColor: C.glassBorder, color: C.textMuted }}
      >
        <span className="inline-flex items-center gap-1">
          <Wrench className="h-3 w-3" aria-hidden="true" />
          E-100 TEMA AES · 128 copper tubes
        </span>
        <span>
          <Tex
            notation="Q = U·A·F_t·ΔT_lm"
            className="px-tex-inline"
            fallback={<MathText text="Q = U·A·Ft·ΔTlm" mode="equation" />}
          />
        </span>
      </div>
    </aside>
  );
}
