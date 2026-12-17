'use client';

import { useCallback, useRef } from 'react';
import { C } from '@/lib/design/tokens';

const W = 320;
const H = 190;
const PAD = { left: 44, right: 16, top: 16, bottom: 28 };
const X0 = PAD.left;
const X1 = W - PAD.right;

export function PredictGraph({
  range,
  decimals,
  unit,
  label,
  before,
  guess,
  onGuess,
  truth,
}: {
  range: readonly [number, number];
  decimals: number;
  unit: string;
  label: string;
  before: number;
  guess: number;
  /** Absent in reveal mode. */
  onGuess?: (v: number) => void;
  /** Present in reveal mode. */
  truth?: number;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [lo, hi] = range;
  const y = (v: number) => PAD.top + ((hi - v) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const step = 10 ** -decimals;
  const clamp = (v: number) => Math.min(hi, Math.max(lo, Math.round(v / step) * step));
  const fmt = (v: number) => `${v.toFixed(decimals)} ${unit}`;

  const fromPointer = useCallback(
    (clientY: number) => {
      const box = svgRef.current?.getBoundingClientRect();
      if (!box || !onGuess) return;
      const sy = ((clientY - box.top) / box.height) * H;
      const v = hi - ((sy - PAD.top) / (H - PAD.top - PAD.bottom)) * (hi - lo);
      onGuess(clamp(v));
    },
    // clamp depends only on lo, hi and step
    [onGuess, lo, hi, step],
  );

  const interactive = Boolean(onGuess) && truth === undefined;

  return (
    <figure className="mt-3">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-none select-none"
        role="img"
        aria-label={`${label}: now ${fmt(before)}${truth !== undefined ? `, your guess ${fmt(guess)}, real answer ${fmt(truth)}` : ''}`}
        onPointerDown={(e) => {
          if (!interactive) return;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          fromPointer(e.clientY);
        }}
        onPointerMove={(e) => {
          if (interactive && e.buttons) fromPointer(e.clientY);
        }}
      >
        <line x1={X0} x2={X1} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke={C.glassBorder} />
        <line x1={X0} x2={X0} y1={PAD.top} y2={H - PAD.bottom} stroke={C.glassBorder} />
        <text x={X0 - 6} y={y(hi) + 4} textAnchor="end" fontSize="10" fill={C.textMuted}>{hi.toFixed(decimals > 1 ? 1 : decimals)}</text>
        <text x={X0 - 6} y={y(lo) + 4} textAnchor="end" fontSize="10" fill={C.textMuted}>{lo.toFixed(decimals > 1 ? 1 : decimals)}</text>
        <text x={X0} y={H - 8} fontSize="10" fill={C.textMuted}>now</text>
        <text x={X1} y={H - 8} textAnchor="end" fontSize="10" fill={C.textMuted}>after the change</text>

        <circle cx={X0} cy={y(before)} r="4" fill={C.textPrimary} />
        <text x={X0 + 8} y={y(before) - 8} fontSize="11" fill={C.textSecondary}>{fmt(before)}</text>

        <line x1={X0} y1={y(before)} x2={X1} y2={y(guess)} stroke={C.accentPrimary} strokeWidth="2.5" strokeDasharray="6 5" />
        <circle cx={X1} cy={y(guess)} r={interactive ? 9 : 6} fill={C.accentPrimary} />
        <text x={X1 - 10} y={y(guess) + (truth !== undefined && truth > guess ? 18 : -10)} textAnchor="end" fontSize="11" fontWeight="700" fill={C.accentPrimary}>
          {truth !== undefined ? `you ${fmt(guess)}` : fmt(guess)}
        </text>

        {truth !== undefined && (
          <>
            <line
              x1={X0}
              y1={y(before)}
              x2={X1}
              y2={y(truth)}
              stroke={C.textPrimary}
              strokeWidth="3"
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset="1"
              className="px-predict-draw"
            />
            <circle cx={X1} cy={y(truth)} r="5" fill={C.textPrimary} />
            <text x={X1 - 10} y={y(truth) + (truth > guess ? -10 : 18)} textAnchor="end" fontSize="11" fontWeight="700" fill={C.textPrimary}>
              real {fmt(truth)}
            </text>
          </>
        )}
      </svg>
      {interactive && (
        <label className="mt-1 block text-[12px]" style={{ color: C.textSecondary }}>
          <span className="sr-only">{label}, your guess</span>
          <input
            type="range"
            min={lo}
            max={hi}
            step={step}
            value={guess}
            onChange={(e) => onGuess?.(clamp(Number(e.target.value)))}
            className="w-full"
            aria-valuetext={fmt(guess)}
          />
          Drag the end of the line, or use this slider.
        </label>
      )}
      <style>{`.px-predict-draw{animation:px-predict-draw 900ms ease-out forwards}@keyframes px-predict-draw{to{stroke-dashoffset:0}}@media (prefers-reduced-motion: reduce){.px-predict-draw{animation:none;stroke-dashoffset:0}}`}</style>
    </figure>
  );
}
