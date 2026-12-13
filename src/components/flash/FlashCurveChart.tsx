'use client';

/**
 * V-102's flash curve: what the drum would do at every other pressure, as three small charts on
 * one pressure axis. PO and methanol taken overhead share one percent scale; drum temperature and
 * vapour load each get their own. Hovering any chart moves one crosshair across all three.
 */

import { useCallback, useMemo, useState, type PointerEvent } from 'react';
import { C } from '@/lib/design/tokens';
import type { FlashCurvePoint, FlashResult } from '@/lib/flash/schema';

export interface FlashCurveChartProps {
  result: FlashResult;
  baselineResult?: FlashResult | null;
}

const W = 340;
const PAD_L = 34;
const PAD_R = 12;
const PW = W - PAD_L - PAD_R;
const P_MIN = 0.1;
const P_MAX = 1.0;

type NumKey = Exclude<keyof FlashCurvePoint, never>;

interface Series {
  key: NumKey;
  label: string;
  color: string;
  dash?: string;
}

interface Panel {
  id: string;
  title: string;
  unit: string;
  height: number;
  series: Series[];
  yMin: number;
  yMax: number;
  ticks: number[];
  op: Array<{ y: number }>;
  limit?: { y: number; label: string };
}

function interp(points: FlashCurvePoint[], p: number, key: NumKey): number {
  if (points.length === 0) return 0;
  if (p <= points[0].pressureBar) return points[0][key];
  for (let i = 1; i < points.length; i++) {
    if (points[i].pressureBar >= p) {
      const a = points[i - 1];
      const b = points[i];
      const f = (p - a.pressureBar) / Math.max(1e-9, b.pressureBar - a.pressureBar);
      return a[key] + (b[key] - a[key]) * f;
    }
  }
  return points[points.length - 1][key];
}

function ticksFor(lo: number, hi: number, step: number): number[] {
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

export function FlashCurveChart({ result, baselineResult = null }: FlashCurveChartProps) {
  const pts = result.curve;
  const xMap = useCallback((p: number) => PAD_L + ((Math.max(P_MIN, Math.min(P_MAX, p)) - P_MIN) / (P_MAX - P_MIN)) * PW, []);
  const [hoverP, setHoverP] = useState<number | null>(null);
  const P = result.actualPressureBar;

  const panels: Panel[] = useMemo(() => {
    const tMin = Math.floor(Math.min(...pts.map((p) => p.tempC), result.core.tempC) / 5) * 5;
    const tMax = Math.max(Math.ceil((result.inputs.feedTempC + 1) / 5) * 5, tMin + 10);
    const loadMax = Math.max(100, Math.ceil((Math.max(...pts.map((p) => p.loadFrac)) * 100) / 50) * 50);
    const recMax = Math.max(40, Math.ceil(Math.max(...pts.map((p) => p.poRecoveryPct)) / 20) * 20);
    return [
      {
        id: 'split',
        title: 'Taken overhead',
        unit: '% of feed',
        height: 150,
        series: [
          { key: 'poRecoveryPct', label: 'PO', color: 'var(--viz-1)' },
          { key: 'meohToVapourPct', label: 'Methanol', color: 'var(--viz-2)' },
        ],
        yMin: 0,
        yMax: recMax,
        ticks: ticksFor(0, recMax, recMax > 60 ? 20 : 10),
        op: [{ y: result.poRecoveryPct }, { y: result.meohToVapourPct }],
      },
      {
        id: 'temp',
        title: 'Drum temperature',
        unit: '°C',
        height: 96,
        series: [{ key: 'tempC', label: 'T', color: 'var(--viz-3)' }],
        yMin: tMin,
        yMax: tMax,
        ticks: ticksFor(tMin, tMax, tMax - tMin > 20 ? 10 : 5),
        op: [{ y: result.core.tempC }],
        limit: { y: result.inputs.feedTempC, label: 'feed' },
      },
      {
        id: 'load',
        title: 'Vapour load',
        unit: '% of v_max',
        height: 104,
        series: [{ key: 'loadFrac', label: 'Load', color: 'var(--viz-1)' }],
        yMin: 0,
        yMax: loadMax,
        ticks: ticksFor(0, loadMax, loadMax > 150 ? 100 : 50),
        op: [{ y: result.loadFrac * 100 }],
        limit: { y: 85, label: '85 %' },
      },
    ];
  }, [pts, result.core.tempC, result.inputs.feedTempC, result.loadFrac, result.meohToVapourPct, result.poRecoveryPct]);

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const p = P_MIN + ((x - PAD_L) / PW) * (P_MAX - P_MIN);
    setHoverP(p < P_MIN || p > P_MAX ? null : p);
  };

  const scale = (panel: Panel, key: NumKey, v: number) => (panel.id === 'load' && key === 'loadFrac' ? v * 100 : v);
  const opX = xMap(P);

  return (
    <div className="space-y-2" data-testid="flash-curve-chart">
      <div className="rounded-[14px] border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
        <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px]" style={{ color: C.textSecondary }}>
          <LegendSwatch color="var(--viz-1)" label="PO / load" />
          <LegendSwatch color="var(--viz-2)" label="Methanol" />
          <LegendSwatch color="var(--viz-3)" label="Drum T" />
          {baselineResult && <LegendSwatch color={C.textMuted} dashed label="Pinned PO" />}
        </div>

        {panels.map((panel, pi) => {
          const padT = 14;
          const padB = pi === panels.length - 1 ? 22 : 6;
          const ph = panel.height - padT - padB;
          const yMap = (v: number) =>
            padT + ph - ((Math.max(panel.yMin, Math.min(panel.yMax, v)) - panel.yMin) / Math.max(1e-9, panel.yMax - panel.yMin)) * ph;
          const lastPanel = pi === panels.length - 1;
          return (
            <svg
              key={panel.id}
              viewBox={`0 0 ${W} ${panel.height}`}
              className="block w-full touch-none select-none"
              role="img"
              aria-label={`${panel.title} against drum pressure`}
              onPointerMove={onMove}
              onPointerDown={onMove}
              onPointerLeave={() => setHoverP(null)}
            >
              {panel.ticks.map((t) => (
                <g key={t}>
                  <line x1={PAD_L} x2={W - PAD_R} y1={yMap(t)} y2={yMap(t)} stroke={C.glassBorder} strokeWidth={0.6} />
                  <text x={PAD_L - 4} y={yMap(t) + 3} textAnchor="end" fontSize="8" fill={C.textMuted} fontFamily="monospace">
                    {t}
                  </text>
                </g>
              ))}
              <text x={PAD_L} y={9} fontSize="9" fontWeight="600" fill={C.textSecondary}>
                {panel.title} ({panel.unit})
              </text>
              {panel.limit && panel.limit.y <= panel.yMax && panel.limit.y >= panel.yMin && (
                <>
                  <line x1={PAD_L} x2={W - PAD_R} y1={yMap(panel.limit.y)} y2={yMap(panel.limit.y)} stroke={C.textMuted} strokeDasharray="2 3" strokeWidth={0.9} />
                  <text x={W - PAD_R - 2} y={yMap(panel.limit.y) - 3} textAnchor="end" fontSize="7.5" fill={C.textMuted} fontFamily="monospace">
                    {panel.limit.label}
                  </text>
                </>
              )}
              {baselineResult && panel.id === 'split' && (
                <polyline
                  points={baselineResult.curve.map((p) => `${xMap(p.pressureBar).toFixed(1)},${yMap(p.poRecoveryPct).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke={C.textMuted}
                  strokeWidth={1}
                  strokeDasharray="1 2"
                />
              )}
              {panel.series.map((s) => (
                <polyline
                  key={s.key}
                  points={pts.map((p) => `${xMap(p.pressureBar).toFixed(1)},${yMap(scale(panel, s.key, p[s.key])).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeDasharray={s.dash}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ))}
              {panel.op.map((o, k) => (
                <circle key={k} cx={opX} cy={yMap(o.y)} r={4.5} fill={C.textPrimary} stroke={C.bgBase} strokeWidth={2} />
              ))}
              {hoverP !== null && (
                <line x1={xMap(hoverP)} x2={xMap(hoverP)} y1={padT} y2={padT + ph} stroke={C.textSecondary} strokeWidth={0.8} />
              )}
              {lastPanel && (
                <>
                  {[0.1, 0.2, 0.4, 0.6, 0.8, 1.0].map((t) => (
                    <text key={t} x={xMap(t)} y={panel.height - 10} textAnchor="middle" fontSize="8" fill={C.textMuted} fontFamily="monospace">
                      {t.toFixed(1)}
                    </text>
                  ))}
                  <text x={W - PAD_R} y={panel.height - 1} textAnchor="end" fontSize="8" fill={C.textMuted}>
                    Drum pressure (bar abs)
                  </text>
                </>
              )}
            </svg>
          );
        })}

        <div
          className="mt-1.5 grid min-h-[34px] grid-cols-4 gap-1 rounded-lg border px-2 py-1 font-mono text-[10px]"
          style={{ borderColor: C.glassBorder, color: C.textPrimary }}
          aria-live="polite"
        >
          {hoverP === null ? (
            <>
              <Readout label="P (now)" value={`${P.toFixed(3)}`} />
              <Readout label="PO off" value={`${result.poRecoveryPct.toFixed(0)}%`} />
              <Readout label="T" value={`${result.core.tempC.toFixed(1)} °C`} />
              <Readout label="Load" value={`${(result.loadFrac * 100).toFixed(0)}%`} />
            </>
          ) : (
            <>
              <Readout label="P" value={hoverP.toFixed(2)} />
              <Readout label="PO / MeOH" value={`${interp(pts, hoverP, 'poRecoveryPct').toFixed(0)}/${interp(pts, hoverP, 'meohToVapourPct').toFixed(0)}%`} />
              <Readout label="T" value={`${interp(pts, hoverP, 'tempC').toFixed(1)} °C`} />
              <Readout label="Load" value={`${(interp(pts, hoverP, 'loadFrac') * 100).toFixed(0)}%`} />
            </>
          )}
        </div>
      </div>

      <p className="px-1 text-[11px] leading-relaxed" style={{ color: C.textSecondary }}>
        Lower pressure flashes more and cools the drum further, but the vapour gets lighter and bulkier, so the load
        on the mesh pad climbs. Above the feed&apos;s bubble pressure nothing flashes at all. A single stage takes
        methanol along with the PO: the two curves never separate cleanly.
      </p>

      <details className="rounded-xl border px-2.5 py-1.5 text-[11px]" style={{ borderColor: C.glassBorder }}>
        <summary className="cursor-pointer font-medium" style={{ color: C.textSecondary }}>
          Table view
        </summary>
        <table className="mt-1.5 w-full font-mono text-[10px]" style={{ color: C.textPrimary }}>
          <thead style={{ color: C.textMuted }}>
            <tr>
              <th className="text-left font-normal">P bar</th>
              <th className="text-right font-normal">T °C</th>
              <th className="text-right font-normal">V mol%</th>
              <th className="text-right font-normal">PO %</th>
              <th className="text-right font-normal">MeOH %</th>
              <th className="text-right font-normal">Load %</th>
            </tr>
          </thead>
          <tbody>
            {pts
              .filter((_, i) => i % 4 === 0)
              .map((p) => (
                <tr key={p.pressureBar}>
                  <td>{p.pressureBar.toFixed(2)}</td>
                  <td className="text-right">{p.tempC.toFixed(1)}</td>
                  <td className="text-right">{p.vapourMolPct.toFixed(2)}</td>
                  <td className="text-right">{p.poRecoveryPct.toFixed(1)}</td>
                  <td className="text-right">{p.meohToVapourPct.toFixed(1)}</td>
                  <td className="text-right">{(p.loadFrac * 100).toFixed(0)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function LegendSwatch({ color, label, dashed = false }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      <svg width="14" height="6" aria-hidden="true">
        <line x1="1" x2="13" y1="3" y2="3" stroke={color} strokeWidth="2" strokeDasharray={dashed ? '3 2' : undefined} strokeLinecap="round" />
      </svg>
      {label}
    </span>
  );
}

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="truncate" style={{ color: C.textMuted }}>
        {label}
      </div>
      <strong>{value}</strong>
    </div>
  );
}
