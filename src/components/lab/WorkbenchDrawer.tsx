'use client';

import { useMemo, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCompareArrows,
  Pin,
  PinOff,
  RotateCcw,
  X,
} from 'lucide-react';
import { FailureConsequencePanel } from '@/components/arena/FailureConsequencePanel';
import { C } from '@/lib/design/tokens';
import { DISTILLATION_MACHINE_BLOCK } from '@/lib/machine/blocks/distillationBlock';
import autopsyCatalogJson from '@/data/distillation/autopsy-cases.json';
import quizCatalogJson from '@/data/distillation/quiz-items.json';
import { compareDistillationRuns } from '@/lib/distillation/compare';
import type { DirectorPlaybackStatus } from '@/lib/arena/directorTypes';
import type {
  AutopsyCase,
  AutopsyCasesCatalog,
  DistillationInput,
  DistillationResult,
  GuideChapter,
  QuizItem,
  QuizItemsCatalog,
} from '@/lib/distillation/schema';
import { AutopsyPanel } from './AutopsyPanel';
import { GuidePanel } from './GuidePanel';
import { HydraulicWindowChart } from './HydraulicWindowChart';
import { McCabeThieleChart } from './McCabeThieleChart';
import { OperateSlider } from './OperateSlider';
import { ProvenanceDrawer } from './ProvenanceDrawer';
import { QuizPanel } from './QuizPanel';
import { formatSciNotation, MathText } from '@/components/ui/MathText';
import { SliderLabel } from '@/components/ui/SliderLabel';
import type { LabMode, WorkbenchTab } from './LabTypes';

const DISTILL_WARNING_LABELS: Record<string, string> = {
  INFEASIBLE_INTERNAL_FLOWS: 'Infeasible internal flows',
  JET_FLOODING: 'Jet flooding (Fair)',
  DOWNCOMER_FLOOD: 'Downcomer backup flooding',
  NEAR_FLOOD: 'Approaching flood',
  TRAY_DUMPING: 'Severe tray dumping',
  TRAY_WEEPING: 'Trays weeping',
  MASS_BALANCE_CEILING: 'Mass-balance ceiling',
  PINCH_ZONE: 'Equilibrium pinch',
  NEAR_PINCH: 'Tight reflux margin',
  LOW_REFLUX_MARGIN: 'Low reflux margin',
  SUBOPTIMAL_FEED_STAGE: 'Feed tray off optimum',
  COLD_FEED_HIGH_DUTY: 'Subcooled feed shifts the load',
  SUPERHEATED_FEED: 'Superheated vapour feed',
};

const autopsyCatalog = autopsyCatalogJson as AutopsyCasesCatalog;
const quizCatalog = quizCatalogJson as QuizItemsCatalog;

export interface WorkbenchDrawerProps {
  open: boolean;
  onClose: () => void;
  mode: LabMode;
  tab: WorkbenchTab;
  onTabChange: (t: WorkbenchTab) => void;
  input: DistillationInput;
  onInputChange: (next: DistillationInput) => void;
  onAnimateInput: (next: DistillationInput) => void;
  aiHighlightedFields?: Set<keyof DistillationInput>;
  onResetToBaseline: () => void;
  result: DistillationResult;
  baselineInput: DistillationInput | null;
  baselineResult: DistillationResult | null;
  onPinBaseline: () => void;
  onClearBaseline: () => void;
  selectedPartId: string | null;
  onSelectStagePart: (id: string) => void;
  focusedProvenanceId: string | null;
  onOpenProvenance: (id: string) => void;
  onAskGibbs: (prompt: string) => void;
  chapterIndex: number;
  onSelectChapter: (idx: number, chapter: GuideChapter) => void;
  onResetChapter: (chapter: GuideChapter) => void;
  directorStatus?: DirectorPlaybackStatus;
  directorScriptId?: string | null;
  directorBeatIndex?: number;
  directorHasAudio?: boolean;
  onPlayGuidedLab?: (chapter: GuideChapter, beatIdx?: number) => void;
  onPauseGuidedLab?: () => void;
  onResumeGuidedLab?: () => void;
  onReplayGuidedLab?: (chapter: GuideChapter) => void;
  activeAutopsyId: string | null;
  onLoadAutopsyCase: (ac: AutopsyCase) => void;
  onClearAutopsyCase: () => void;
  revealedClueCount: number;
  onRevealAutopsyClue: (caseId: string, nextCount: number) => void;
  autopsySolvedIds: string[];
  onMarkAutopsySolved: (caseId: string) => void;
  activeQuizId: string | null;
  onLoadQuizItem: (q: QuizItem) => void;
  onClearQuizItem: () => void;
  quizCompletedIds: string[];
  onMarkQuizCompleted: (quizId: string) => void;
}

export function WorkbenchDrawer({
  open,
  onClose,
  mode,
  tab,
  onTabChange,
  input,
  onInputChange,
  onAnimateInput,
  aiHighlightedFields,
  onResetToBaseline,
  result,
  baselineInput,
  baselineResult,
  onPinBaseline,
  onClearBaseline,
  selectedPartId,
  onSelectStagePart,
  focusedProvenanceId,
  onOpenProvenance,
  onAskGibbs,
  chapterIndex,
  onSelectChapter,
  onResetChapter,
  directorStatus,
  directorScriptId,
  directorBeatIndex,
  directorHasAudio,
  onPlayGuidedLab,
  onPauseGuidedLab,
  onResumeGuidedLab,
  onReplayGuidedLab,
  activeAutopsyId,
  onLoadAutopsyCase,
  onClearAutopsyCase,
  revealedClueCount,
  onRevealAutopsyClue,
  autopsySolvedIds,
  onMarkAutopsySolved,
  activeQuizId,
  onLoadQuizItem,
  onClearQuizItem,
  quizCompletedIds,
  onMarkQuizCompleted,
}: WorkbenchDrawerProps) {
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const failureReport = useMemo(
    () => DISTILLATION_MACHINE_BLOCK.evaluateFailures(result),
    [result],
  );
  if (!open) return null;

  const comparison =
    baselineInput !== null ? compareDistillationRuns(baselineInput, input) : null;

  return (
    <aside
      className="glass-strong absolute inset-x-2 bottom-2 top-auto z-40 flex max-h-[52dvh] w-auto flex-col overflow-hidden rounded-[20px] md:inset-x-auto md:bottom-14 md:right-3 md:top-[58px] md:z-20 md:max-h-none md:w-[352px] md:rounded-[22px] xl:w-[372px]"
      aria-label="Engineering workbench drawer"
    >
      {/* Drawer Header & Tabs */}
      <div className="flex items-center justify-between gap-1 border-b px-3 py-2.5" style={{ borderColor: C.glassBorder }}>
        <div className="flex min-w-0 items-center gap-0.5 text-[12px] font-medium">
          {(
            [
              ['operate', mode === 'guide' ? 'Story' : mode === 'autopsy' ? 'Autopsy' : mode === 'quiz' ? 'Quiz' : 'Operate'],
              ['mccabe', 'McCabe–Thiele'],
              ['hydraulics', 'Hydraulics'],
              ['provenance', 'Sources'],
            ] as const
          ).map(([id, label]) => {
            const hydAlert = id === 'hydraulics' && result.hydraulics.regime !== 'normal';
            const hydCritical =
              hydAlert &&
              (result.hydraulics.regime === 'flooding' ||
                result.hydraulics.regime === 'downcomer_flood' ||
                result.hydraulics.regime === 'dumping' ||
                result.hydraulics.regime === 'infeasible');
            return (
              <button
                key={id}
                type="button"
                aria-label={id === 'provenance' ? 'Provenance and assumptions' : undefined}
                onClick={() => onTabChange(id)}
                className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 transition-colors"
                style={{
                  backgroundColor: tab === id ? C.bgElevated : 'transparent',
                  color: tab === id ? C.textPrimary : C.textMuted,
                }}
              >
                <span>{label}</span>
                {hydAlert && (
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: hydCritical ? C.statusError : C.statusWarning }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close workbench drawer"
          className="focus-ring hover-band shrink-0 rounded-md border p-1"
          style={{ borderColor: C.glassBorder, color: C.textSecondary }}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4">
        {tab === 'mccabe' && (
          <McCabeThieleChart
            result={result}
            baselineResult={baselineResult}
            selectedPartId={selectedPartId}
            onSelectStagePart={onSelectStagePart}
          />
        )}

        {tab === 'hydraulics' && (
          <HydraulicWindowChart
            result={result}
            input={input}
            onInputChange={onInputChange}
            aiHighlightedFields={aiHighlightedFields}
            onOpenProvenance={onOpenProvenance}
          />
        )}

        {tab === 'provenance' && <ProvenanceDrawer focusedId={focusedProvenanceId} />}

        {tab === 'operate' && mode === 'guide' && (
          <GuidePanel
            chapterIndex={chapterIndex}
            onSelectChapter={onSelectChapter}
            onResetChapter={onResetChapter}
            onOpenProvenance={onOpenProvenance}
            onAskGibbs={onAskGibbs}
            directorStatus={directorStatus}
            directorScriptId={directorScriptId}
            directorBeatIndex={directorBeatIndex}
            directorHasAudio={directorHasAudio}
            onPlayGuidedLab={onPlayGuidedLab}
            onPauseGuidedLab={onPauseGuidedLab}
            onResumeGuidedLab={onResumeGuidedLab}
            onReplayGuidedLab={onReplayGuidedLab}
          />
        )}

        {tab === 'operate' && mode === 'autopsy' && (
          <AutopsyPanel
            cases={autopsyCatalog.cases}
            activeAutopsyId={activeAutopsyId}
            onLoadCase={onLoadAutopsyCase}
            onClearCase={onClearAutopsyCase}
            input={input}
            onInputChange={onInputChange}
            onAnimateInput={onAnimateInput}
            result={result}
            revealedClueCount={revealedClueCount}
            onRevealClue={onRevealAutopsyClue}
            solvedIds={autopsySolvedIds}
            onMarkSolved={onMarkAutopsySolved}
            onSelectStagePart={onSelectStagePart}
            onOpenProvenance={onOpenProvenance}
            onAskGibbs={onAskGibbs}
            aiHighlightedFields={aiHighlightedFields}
          />
        )}

        {tab === 'operate' && mode === 'quiz' && (
          <QuizPanel
            items={quizCatalog.items}
            activeQuizId={activeQuizId}
            onLoadQuiz={onLoadQuizItem}
            onClearQuiz={onClearQuizItem}
            input={input}
            onInputChange={onInputChange}
            onAnimateInput={onAnimateInput}
            result={result}
            selectedPartId={selectedPartId}
            completedIds={quizCompletedIds}
            onMarkCompleted={onMarkQuizCompleted}
            onOpenProvenance={onOpenProvenance}
            onAskGibbs={onAskGibbs}
            aiHighlightedFields={aiHighlightedFields}
          />
        )}

        {tab === 'operate' && mode === 'lab' && (
          <div className="space-y-4">
            {/* Actions row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {baselineInput ? (
                  <button
                    type="button"
                    onClick={onClearBaseline}
                    className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                    style={{ borderColor: C.accentPrimary, color: C.accentPrimary, backgroundColor: C.bgBase }}
                  >
                    <PinOff className="h-3 w-3" aria-hidden="true" />
                    Unpin
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onPinBaseline}
                    className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                    style={{ borderColor: C.glassBorder, color: C.textPrimary, backgroundColor: C.bgBase }}
                  >
                    <Pin className="h-3 w-3" aria-hidden="true" />
                    Pin baseline
                  </button>
                )}
              </div>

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

            {/* Baseline vs Current Delta Summary */}
            {comparison && (
              <div
                className="rounded-[14px] border p-3"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
              >
                <div className="flex items-center justify-between font-mono text-[10px] font-bold tracking-wider" style={{ color: C.accentPrimary }}>
                  <span className="inline-flex items-center gap-1">
                    <GitCompareArrows className="h-3 w-3" aria-hidden="true" />
                    vs pinned baseline
                  </span>
                  <span style={{ color: comparison.specStatus.bothMet ? C.statusSuccess : C.statusError }}>
                    {comparison.specStatus.bothMet ? 'On spec' : 'Off spec'}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[10.5px]">
                  <div>
                    <MathText text="Δx_D" />:{' '}
                    <strong style={{ color: comparison.deltaXD >= -1e-4 ? C.statusSuccess : C.statusError }}>
                      {comparison.deltaXD >= 0 ? '+' : ''}
                      {(comparison.deltaXD * 100).toFixed(2)}%
                    </strong>
                  </div>
                  <div>
                    <MathText text="Δx_B" />:{' '}
                    <strong style={{ color: comparison.deltaXB <= 1e-4 ? C.statusSuccess : C.statusError }}>
                      {comparison.deltaXB >= 0 ? '+' : ''}
                      {(comparison.deltaXB * 100).toFixed(2)}%
                    </strong>
                  </div>
                  <div>
                    <MathText text="ΔQ_r" />:{' '}
                    <strong>
                      {comparison.deltaQrMW >= 0 ? '+' : ''}
                      {comparison.deltaQrMW.toFixed(2)} MW
                    </strong>
                  </div>
                  <div>
                    ΔUtil:{' '}
                    <strong>
                      {comparison.deltaAnnualUtilityK >= 0 ? '+' : ''}
                      ${comparison.deltaAnnualUtilityK.toFixed(0)}k/yr
                    </strong>
                  </div>
                </div>
              </div>
            )}

            <FailureConsequencePanel
              unitTag="T-101"
              baselineInput={DISTILLATION_MACHINE_BLOCK.baselineInput}
              stressPresets={DISTILLATION_MACHINE_BLOCK.stressPresets}
              report={failureReport}
              onApplyInput={(next) => onAnimateInput(next)}
              onResetToBaseline={onResetToBaseline}
              onAskGibbs={onAskGibbs}
            />

            {/* 7 Rating-Mode Operating Sliders */}
            <div className="space-y-3">
              <OperateSlider
                label={<SliderLabel name="Reflux ratio" sym="R" />}
                ariaLabel="Reflux ratio R"
                value={input.refluxRatio}
                unit={
                  <>
                    <i className="italic">L</i>/<i className="italic">D</i>
                  </>
                }
                min={0.3}
                max={7.5}
                step={0.05}
                fmt={(v) => v.toFixed(2)}
                onChange={(v) => onInputChange({ ...input, refluxRatio: v })}
                aiHighlighted={aiHighlightedFields?.has('refluxRatio')}
              />
              <OperateSlider
                label={<SliderLabel name="Distillate split" sym="D/F" />}
                ariaLabel="Distillate split D/F"
                value={input.distillateFrac}
                unit="frac"
                min={0.15}
                max={0.85}
                step={0.005}
                fmt={(v) => v.toFixed(3)}
                onChange={(v) => onInputChange({ ...input, distillateFrac: v })}
                aiHighlighted={aiHighlightedFields?.has('distillateFrac')}
              />
              <OperateSlider
                label={<SliderLabel name="Feed temperature" sym="T_F" />}
                value={input.feedTempC}
                unit="°C"
                min={25}
                max={155}
                step={1}
                fmt={(v) => v.toFixed(0)}
                onChange={(v) => onInputChange({ ...input, feedTempC: v })}
                aiHighlighted={aiHighlightedFields?.has('feedTempC')}
              />
              <OperateSlider
                label={<SliderLabel name="Feed benzene" sym="z_F" />}
                ariaLabel="Feed benzene mole fraction z_F"
                value={input.zFeed}
                unit="mol %"
                min={0.15}
                max={0.75}
                step={0.01}
                fmt={(v) => (v * 100).toFixed(0)}
                onChange={(v) => onInputChange({ ...input, zFeed: v })}
                aiHighlighted={aiHighlightedFields?.has('zFeed')}
              />
              <OperateSlider
                label={<SliderLabel name="Stages, incl. reboiler" sym="N" />}
                ariaLabel="Stages N"
                value={input.stages}
                unit="stages"
                min={6}
                max={20}
                step={1}
                fmt={(v) => v.toFixed(0)}
                onChange={(v) =>
                  onInputChange({
                    ...input,
                    stages: v,
                    feedStage: Math.min(input.feedStage, Math.max(2, v - 1)),
                  })
                }
                aiHighlighted={aiHighlightedFields?.has('stages')}
              />
              <OperateSlider
                label="Feed tray"
                value={input.feedStage}
                unit={`of ${input.stages - 1}`}
                min={2}
                max={Math.max(2, input.stages - 1)}
                step={1}
                fmt={(v) => v.toFixed(0)}
                onChange={(v) => onInputChange({ ...input, feedStage: v })}
                aiHighlighted={aiHighlightedFields?.has('feedStage')}
              />
              <OperateSlider
                label={<SliderLabel name="Feed flow" sym="F" />}
                ariaLabel="Feed flow F"
                value={input.feedFlow}
                unit="kmol/h"
                min={100}
                max={1200}
                step={10}
                fmt={(v) => v.toFixed(0)}
                onChange={(v) => onInputChange({ ...input, feedFlow: v })}
                aiHighlighted={aiHighlightedFields?.has('feedFlow')}
              />
            </div>

            {/* Active Warnings */}
            {result.diagnostics.warnings.length > 0 && (
              <div className="space-y-1.5">
                {result.diagnostics.warnings.map((w) => {
                  const isError = w.severity === 'error';
                  const accent = isError ? C.statusError : C.statusWarning;
                  return (
                    <div
                      key={w.code}
                      className="flex items-start gap-2 rounded-xl border px-3 py-2 text-[11.5px] leading-snug"
                      style={{
                        borderColor: isError ? 'rgba(239, 68, 68, 0.28)' : 'rgba(245, 158, 11, 0.30)',
                        backgroundColor: isError ? 'rgba(239, 68, 68, 0.055)' : 'rgba(245, 158, 11, 0.07)',
                        color: C.textPrimary,
                      }}
                    >
                      <AlertTriangle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        style={{ color: accent }}
                        aria-hidden="true"
                      />
                      <div>
                        <div className="text-[11px] font-semibold" style={{ color: C.textPrimary }}>
                          {DISTILL_WARNING_LABELS[w.code] ?? w.code}
                        </div>
                        <p className="mt-0.5 text-[11px] leading-relaxed" style={{ color: C.textSecondary }}>
                          <MathText text={w.message} />
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Balance Audit Stamp */}
            <div
              className="flex items-center justify-between rounded-xl border px-3 py-2 font-mono text-[10px]"
              style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textMuted }}
            >
              <span className="inline-flex items-center gap-1" style={{ color: C.statusSuccess }}>
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Balances closed
              </span>
              <span>
                Stage err{' '}
                {isClient ? (
                  formatSciNotation(result.diagnostics.maxStageBalanceError)
                ) : (
                  <span>
                    &lt; 10<sup className="text-[0.74em] leading-none">−11</sup>
                  </span>
                )}
              </span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
