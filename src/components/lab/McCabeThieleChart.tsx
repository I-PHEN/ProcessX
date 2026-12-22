'use client';

import { useState } from 'react';
import { C } from '@/lib/design/tokens';
import type {
  DistillationResult,
  McCabeThieleData,
  StaircaseStep,
} from '@/lib/distillation/schema';
import { colorComposition } from '@/lib/three/colormaps';

const PAD = 34;
const SIZE = 320;
const PLOT = SIZE - PAD * 2;

const sx = (x: number) => PAD + Math.max(0, Math.min(1, x)) * PLOT;
const sy = (y: number) => SIZE - PAD - Math.max(0, Math.min(1, y)) * PLOT;

function buildStaircaseFromSteps(steps: StaircaseStep[]): string {
  if (steps.length === 0) return '';
  const cmds: string[] = [`M ${sx(steps[0].y).toFixed(1)} ${sy(steps[0].y).toFixed(1)}`];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    cmds.push(`L ${sx(st.x).toFixed(1)} ${sy(st.y).toFixed(1)}`);
    if (i < steps.length - 1) {
      cmds.push(`L ${sx(st.x).toFixed(1)} ${sy(st.toNextY).toFixed(1)}`);
    } else {
      // Final vertical drop to bottoms xB on diagonal
      cmds.push(`L ${sx(st.x).toFixed(1)} ${sy(st.x).toFixed(1)}`);
    }
  }
  return cmds.join(' ');
}

function buildStaircasePath(mt: McCabeThieleData): string {
  return buildStaircaseFromSteps(mt.staircase);
}

export interface McCabeThieleChartProps {
  result: DistillationResult;
  baselineResult?: DistillationResult | null;
  selectedPartId: string | null;
  onSelectStagePart: (componentId: string) => void;
}

export function McCabeThieleChart({
  result,
  baselineResult,
  selectedPartId,
  onSelectStagePart,
}: McCabeThieleChartProps) {
  const [hoveredStage, setHoveredStage] = useState<number | null>(null);
  const mt = result.mccabeThiele;
  const baseMt = baselineResult?.mccabeThiele;

  const eqPath = mt.equilibriumCurve
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${sx(pt.x).toFixed(1)} ${sy(pt.y).toFixed(1)}`)
    .join(' ');
  const stairPath = buildStaircasePath(mt);
  const baseStairPath = baseMt ? buildStaircasePath(baseMt) : '';
  const idealDegraded = Boolean(mt.idealStaircase && result.hydraulics.efficiencyDegraded);
  const idealStairPath =
    idealDegraded && mt.idealStaircase ? buildStaircaseFromSteps(mt.idealStaircase) : '';

  const selectedStageMatch = /^tray_(\d{2})$/.exec(selectedPartId ?? '');
  const activeStageNum =
    hoveredStage ??
    (selectedPartId === 'reboiler'
      ? result.inputs.stages
      : selectedStageMatch
        ? Number.parseInt(selectedStageMatch[1], 10)
        : null);

  const activeStep = activeStageNum
    ? result.stages.find((s) => s.stageIndex === activeStageNum) ?? null
    : null;

  return (
    <div className="space-y-3">
      {/* Header legend */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-bold" style={{ color: C.textPrimary }}>
            McCabe–Thiele x–y Diagram
          </h3>
          <p className="text-[11px]" style={{ color: C.textMuted }}>
            Click any stage step to extract &amp; inspect that tray in 3D.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
          <span className="inline-flex items-center gap-1" style={{ color: C.accentPrimary }}>
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: C.accentPrimary }} />
            Actual E={(result.hydraulics.effectiveEfficiency * 100).toFixed(0)}%
          </span>
          {idealDegraded && (
            <span className="inline-flex items-center gap-1" style={{ color: C.statusWarning }}>
              <span className="h-0.5 w-3 border-b border-dashed" style={{ borderColor: C.statusWarning }} />
              Ideal E=100%
            </span>
          )}
          {baseMt && (
            <span className="inline-flex items-center gap-1" style={{ color: C.textMuted }}>
              <span className="h-0.5 w-3 border-b border-dashed" style={{ borderColor: C.textMuted }} />
              Baseline
            </span>
          )}
        </div>
      </div>

      {/* SVG Diagram */}
      <div
        className="relative overflow-hidden rounded-[14px] border p-1"
        style={{ backgroundColor: C.diagramWellBg, borderColor: C.diagramWellBorder }}
      >
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="w-full select-none" role="img" aria-label="McCabe-Thiele x-y equilibrium diagram">
          {/* Grid */}
          {[0.2, 0.4, 0.6, 0.8].map((tick) => (
            <g key={tick}>
              <line
                x1={sx(tick)}
                y1={sy(0)}
                x2={sx(tick)}
                y2={sy(1)}
                stroke="var(--fs-band-line)"
                strokeWidth="0.7"
                strokeDasharray="2 3"
              />
              <line
                x1={sx(0)}
                y1={sy(tick)}
                x2={sx(1)}
                y2={sy(tick)}
                stroke="var(--fs-band-line)"
                strokeWidth="0.7"
                strokeDasharray="2 3"
              />
              <text
                x={sx(tick)}
                y={SIZE - PAD + 13}
                textAnchor="middle"
                fontSize="8.5"
                fill="var(--fs-ink-faint)"
                fontFamily="var(--font-mono)"
              >
                {tick.toFixed(1)}
              </text>
              <text
                x={PAD - 6}
                y={sy(tick) + 3}
                textAnchor="end"
                fontSize="8.5"
                fill="var(--fs-ink-faint)"
                fontFamily="var(--font-mono)"
              >
                {tick.toFixed(1)}
              </text>
            </g>
          ))}

          {/* Plot frame */}
          <rect
            x={PAD}
            y={PAD}
            width={PLOT}
            height={PLOT}
            fill="none"
            stroke="var(--fs-band-line)"
            strokeWidth="1"
          />

          {/* y = x diagonal */}
          <line
            x1={sx(0)}
            y1={sy(0)}
            x2={sx(1)}
            y2={sy(1)}
            stroke="var(--fs-ink-faint)"
            strokeWidth="1"
            strokeOpacity="0.65"
          />

          {/* Ghost Baseline overlay */}
          {baseMt && (
            <g opacity="0.48">
              <line
                x1={sx(baseMt.rectifyingLine[0].x)}
                y1={sy(baseMt.rectifyingLine[0].y)}
                x2={sx(baseMt.rectifyingLine[1].x)}
                y2={sy(baseMt.rectifyingLine[1].y)}
                stroke="var(--fs-ink-soft)"
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />
              <line
                x1={sx(baseMt.strippingLine[0].x)}
                y1={sy(baseMt.strippingLine[0].y)}
                x2={sx(baseMt.strippingLine[1].x)}
                y2={sy(baseMt.strippingLine[1].y)}
                stroke="var(--fs-ink-soft)"
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />
              <path
                d={baseStairPath}
                fill="none"
                stroke="var(--fs-ink-soft)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            </g>
          )}

          {/* Equilibrium Curve */}
          <path d={eqPath} fill="none" stroke="var(--fs-gas)" strokeWidth="2" />

          {/* q-line */}
          <line
            x1={sx(mt.qLine[0].x)}
            y1={sy(mt.qLine[0].y)}
            x2={sx(mt.qLine[1].x)}
            y2={sy(mt.qLine[1].y)}
            stroke="var(--fs-feed)"
            strokeWidth="1.5"
            strokeDasharray="4 2"
          />

          {/* Rectifying & Stripping Operating Lines */}
          <line
            x1={sx(mt.rectifyingLine[0].x)}
            y1={sy(mt.rectifyingLine[0].y)}
            x2={sx(mt.rectifyingLine[1].x)}
            y2={sy(mt.rectifyingLine[1].y)}
            stroke="var(--fs-nh3)"
            strokeWidth="1.8"
          />
          <line
            x1={sx(mt.strippingLine[0].x)}
            y1={sy(mt.strippingLine[0].y)}
            x2={sx(mt.strippingLine[1].x)}
            y2={sy(mt.strippingLine[1].y)}
            stroke="var(--fs-energy)"
            strokeWidth="1.8"
          />

          {/* Ideal 100% Reference Staircase when hydraulic efficiency Ea < 1 */}
          {idealStairPath && (
            <path
              d={idealStairPath}
              fill="none"
              stroke="var(--status-warning)"
              strokeOpacity="0.65"
              strokeWidth="1.15"
              strokeDasharray="3 2.5"
            />
          )}

          {/* Active Stage Staircase */}
          <path d={stairPath} fill="none" stroke="var(--fs-ink)" strokeWidth="1.25" />

          {/* Pinch marker if near/pinched */}
          {mt.pinchPoint && (
            <circle
              cx={sx(mt.pinchPoint.x)}
              cy={sy(mt.pinchPoint.y)}
              r="5.5"
              fill="none"
              stroke="var(--status-warning)"
              strokeWidth="1.8"
            />
          )}

          {/* Clickable Stage Vertices */}
          {mt.staircase.map((st) => {
            const isSelected = activeStageNum === st.stageIndex;
            const isFeed = st.section === 'feed';
            return (
              <g
                key={st.stageIndex}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredStage(st.stageIndex)}
                onMouseLeave={() => setHoveredStage(null)}
                onClick={() => onSelectStagePart(st.componentId)}
              >
                <circle cx={sx(st.x)} cy={sy(st.y)} r="8" fill="transparent" />
                <circle
                  cx={sx(st.x)}
                  cy={sy(st.y)}
                  r={isSelected ? 4.8 : isFeed ? 3.8 : 2.8}
                  fill={
                    isSelected
                      ? '#f59e0b'
                      : isFeed
                        ? 'var(--fs-feed)'
                        : colorComposition(st.x)
                  }
                  stroke="var(--fs-paper)"
                  strokeWidth="1.1"
                />
              </g>
            );
          })}

          {/* Axis Labels */}
          <text
            x={PAD + PLOT / 2}
            y={SIZE - 7}
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="700"
            fill="var(--fs-ink-soft)"
            fontFamily="var(--font-mono)"
          >
            x (Liquid Benzene Mole Frac)
          </text>
          <text
            x={11}
            y={PAD + PLOT / 2}
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="700"
            fill="var(--fs-ink-soft)"
            fontFamily="var(--font-mono)"
            transform={`rotate(-90 11 ${PAD + PLOT / 2})`}
          >
            y (Vapor Benzene Mole Frac)
          </text>
        </svg>

        {/* Active Stage Readout Badge */}
        {activeStep && (
          <div
            className="mt-1 flex items-center justify-between rounded-lg px-2.5 py-1 font-mono text-[10.5px]"
            style={{ backgroundColor: C.bgElevated, color: C.textPrimary }}
          >
            <span>
              <strong>
                {activeStep.section === 'reboiler'
                  ? `Stage ${activeStep.stageIndex} (E-103)`
                  : `Tray ${activeStep.stageIndex}${activeStep.section === 'feed' ? ' (FEED)' : ''}`}
              </strong>
            </span>
            <span>
              x={(activeStep.x * 100).toFixed(1)}% · y={(activeStep.y * 100).toFixed(1)}% ·{' '}
              {activeStep.tempC.toFixed(1)} °C
            </span>
          </div>
        )}

        {/* Hydraulic Efficiency Penalty Summary */}
        {idealDegraded && mt.idealXD !== undefined && (
          <div
            className="mt-1 rounded-lg border px-2.5 py-1 font-mono text-[10px]"
            style={{
              borderColor: 'rgba(180, 83, 9, 0.32)',
              backgroundColor: 'rgba(180, 83, 9, 0.10)',
              color: C.statusWarning,
            }}
          >
            Hydraulic efficiency penalty (Ea = {(result.hydraulics.effectiveEfficiency * 100).toFixed(0)}%): ideal xD{' '}
            {(mt.idealXD * 100).toFixed(1)}% → actual {(result.xD * 100).toFixed(1)}%
          </div>
        )}
      </div>

      {/* Stage-by-Stage Composition & Temperature Strip */}
      <div>
        <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] font-bold tracking-wider" style={{ color: C.textMuted }}>
          <span>STAGE PROFILE (1 TOP → {result.inputs.stages} REBOILER)</span>
          <span>
            {result.TtopC.toFixed(0)}→{result.TbotC.toFixed(0)} °C
          </span>
        </div>
        <div className="space-y-1">
          {result.stages.map((st) => {
            const isSel = activeStageNum === st.stageIndex;
            return (
              <button
                key={st.stageIndex}
                type="button"
                onClick={() => onSelectStagePart(st.componentId)}
                onMouseEnter={() => setHoveredStage(st.stageIndex)}
                onMouseLeave={() => setHoveredStage(null)}
                className="focus-ring flex w-full items-center gap-2 rounded-md px-1.5 py-0.5 text-left font-mono text-[10px] transition-colors"
                style={{
                  backgroundColor: isSel ? C.chipBg : 'transparent',
                  color: isSel ? C.chipText : C.textSecondary,
                }}
              >
                <span className="w-8 shrink-0 font-bold">
                  {st.section === 'reboiler' ? 'REB' : `T${String(st.stageIndex).padStart(2, '0')}`}
                </span>
                <div
                  className="relative h-2 flex-1 overflow-hidden rounded-full"
                  style={{ backgroundColor: C.bandLine }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(3, st.x * 100)}%`,
                      backgroundColor: colorComposition(st.x),
                    }}
                  />
                </div>
                <span className="w-12 text-right font-bold">{(st.x * 100).toFixed(1)}%</span>
                <span className="w-12 text-right opacity-80">{st.tempC.toFixed(0)}°C</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
