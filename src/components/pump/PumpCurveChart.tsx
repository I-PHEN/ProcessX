'use client';

/**
 * Pump curves as three small charts on one flow axis: head against the system curve, efficiency,
 * and NPSH available against required. One y-scale per chart; hovering any chart moves one
 * crosshair across all three and reads every curve at that flow.
 */

import { useCallback, useMemo, useState, type PointerEvent } from 'react';
import { C } from '@/lib/design/tokens';
import type { PumpCurvePoint, PumpResult } from '@/lib/pump/schema';

export interface PumpCurveChartProps {
  result: PumpResult;
  baselineResult?: PumpResult | null;
}

const W = 340;
const PAD_L = 34;
const PAD_R = 12;
const PW = W - PAD_L - PAD_R;

interface Series {
  key: keyof PumpCurvePoint;
  label: string;
  color: string;
  dash?: string;
  width?: number;
}

interface Panel {
  id: string;
  title: string;
  unit: string;
  height: number;
  series: Series[];
  yMax: number;
  yMin: number;
  ticks: number[];
  op: { y: number; label: string };
}

function niceStep(range: number, targetTicks: number): number {
  const raw = range / targetTicks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}

function buildTicks(max: number, target = 3): number[] {
  const step = niceStep(max, target);
  const out: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

function interp(points: PumpCurvePoint[], q: number, key: keyof PumpCurvePoint): number {
  if (points.length === 0) return 0;
  if (q <= points[0].q) return points[0][key] as number;
  for (let i = 1; i < points.length; i++) {
    if (points[i].q >= q) {
      const a = points[i - 1];
      const b = points[i];
      const f = (q - a.q) / Math.max(1e-9, b.q - a.q);
      return (a[key] as number) + ((b[key] as number) - (a[key] as number)) * f;
    }
  }
  return points[points.length - 1][key] as number;
}

export function PumpCurveChart({ result, baselineResult = null }: PumpCurveChartProps) {
  const pts = result.curves;
  const qMax = pts[pts.length - 1]?.q ?? 30;
  const xMap = useCallback((q: number) => PAD_L + (Math.max(0, Math.min(qMax, q)) / qMax) * PW, [qMax]);
  const [hoverQ, setHoverQ] = useState<number | null>(null);

  const parallel = result.inputs.pumpsRunning === 2;
  const faulted = pts.some((p) => Math.abs(p.head - p.headDesign) > 0.3);

  const panels: Panel[] = useMemo(() => {
    const headMax = Math.max(result.shutoffHeadM, ...pts.map((p) => p.headDesign)) * 1.12;
    const headTicks = buildTicks(headMax, 3);
    const npshMax = Math.min(
      Math.max(result.npshaM * 1.25, result.npshrM * 1.6, 6),
      Math.max(...pts.map((p) => Math.max(p.npsha, p.npshr))) * 1.05,
    );
    const headSeries: Series[] = [
      { key: 'head', label: parallel ? 'Both pumps' : 'Pump', color: 'var(--viz-1)', width: 2 },
      { key: 'system', label: 'System', color: 'var(--viz-2)', width: 2 },
    ];
    if (faulted) headSeries.push({ key: 'headDesign', label: 'Healthy pump', color: 'var(--viz-1)', dash: '4 3', width: 1.25 });
    if (parallel) headSeries.push({ key: 'headSingle', label: 'One pump', color: 'var(--viz-3)', dash: '4 3', width: 1.25 });
    return [
      {
        id: 'head',
        title: 'Head',
        unit: 'm',
        height: 150,
        series: headSeries,
        yMin: 0,
        yMax: headTicks[headTicks.length - 1] < headMax ? headMax : headTicks[headTicks.length - 1],
        ticks: headTicks,
        op: { y: result.headM, label: `${result.headM.toFixed(1)} m` },
      },
      {
        id: 'eff',
        title: 'Efficiency',
        unit: '%',
        height: 92,
        series: [{ key: 'efficiencyPct', label: 'η', color: 'var(--viz-1)', width: 2 }],
        yMin: 0,
        yMax: 80,
        ticks: [0, 40, 80],
        op: { y: result.efficiencyPct, label: `${result.efficiencyPct.toFixed(0)}%` },
      },
      {
        id: 'npsh',
        title: 'NPSH',
        unit: 'm',
        height: 104,
        series: [
          { key: 'npsha', label: 'Available', color: 'var(--viz-3)', width: 2 },
          { key: 'npshr', label: 'Required', color: 'var(--viz-2)', width: 2 },
        ],
        yMin: 0,
        yMax: npshMax,
        ticks: buildTicks(npshMax, 2),
        op: { y: result.npshaM, label: `${result.npshaM.toFixed(1)} m` },
      },
    ];
  }, [faulted, parallel, pts, result.efficiencyPct, result.headM, result.npshaM, result.npshrM, result.shutoffHeadM]);

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const q = ((x - PAD_L) / PW) * qMax;
    setHoverQ(q < 0 || q > qMax ? null : q);
  };

  const opX = xMap(result.flowM3h);
  const porX0 = xMap(result.porM3h[0] * (parallel ? 2 : 1));
  const porX1 = xMap(result.porM3h[1] * (parallel ? 2 : 1));
  const bepX = xMap(result.bepFlowM3h * (parallel ? 2 : 1));
  const mcsfX = xMap(result.mcsfM3h * (parallel ? 2 : 1));

  return (
    <div className="space-y-2" data-testid="pump-curve-chart">
      <div className="rounded-[14px] border p-2.5" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}>
        <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px]" style={{ color: C.textSecondary }}>
          <LegendSwatch color="var(--viz-1)" label={parallel ? 'Both pumps' : 'Pump'} />
          <LegendSwatch color="var(--viz-2)" label="System / NPSHr" />
          <LegendSwatch color="var(--viz-3)" label={parallel ? 'NPSHa / one pump' : 'NPSHa'} />
          {faulted && <LegendSwatch color="var(--viz-1)" dashed label="Healthy pump" />}
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-3 rounded-sm" style={{ backgroundColor: 'var(--viz-por)' }} aria-hidden="true" />
            Preferred range
          </span>
        </div>

        {panels.map((panel, pi) => {
          const padT = 14;
          const padB = pi === panels.length - 1 ? 22 : 6;
          const ph = panel.height - padT - padB;
          const yMap = (v: number) => padT + ph - (Math.max(panel.yMin, Math.min(panel.yMax, v)) / panel.yMax) * ph;
          const lastPanel = pi === panels.length - 1;
          return (
            <svg
              key={panel.id}
              viewBox={`0 0 ${W} ${panel.height}`}
              className="block w-full touch-none select-none"
              role="img"
              aria-label={`${panel.title} against flow`}
              onPointerMove={onMove}
              onPointerDown={onMove}
              onPointerLeave={() => setHoverQ(null)}
            >
              <rect x={porX0} y={padT} width={Math.max(1, porX1 - porX0)} height={ph} fill="var(--viz-por)" />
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
              {panel.id === 'head' && (
                <>
                  <line x1={mcsfX} x2={mcsfX} y1={padT} y2={padT + ph} stroke={C.textMuted} strokeDasharray="2 3" strokeWidth={0.8} />
                  <text x={mcsfX + 2} y={padT + 8} fontSize="7.5" fill={C.textMuted} fontFamily="monospace">
                    min
                  </text>
                  <line x1={bepX} x2={bepX} y1={padT} y2={padT + ph} stroke={C.textMuted} strokeDasharray="2 3" strokeWidth={0.8} />
                  <text x={bepX + 2} y={padT + 8} fontSize="7.5" fill={C.textMuted} fontFamily="monospace">
                    BEP
                  </text>
                </>
              )}
              {baselineResult && panel.id === 'head' && (
                <polyline
                  points={baselineResult.curves.map((p) => `${xMap(p.q).toFixed(1)},${yMap(p.head).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke={C.textMuted}
                  strokeWidth={1}
                  strokeDasharray="1 2"
                />
              )}
              {panel.series.map((s) => (
                <polyline
                  key={s.key}
                  points={clippedPoints(pts, s.key, panel.yMax, xMap, yMap)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.width ?? 2}
                  strokeDasharray={s.dash}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ))}
              {/* Operating point: a ringed marker so it reads over both curves. */}
              {result.flowM3h > 0 && (
                <circle cx={opX} cy={yMap(panel.op.y)} r={4.5} fill={C.textPrimary} stroke={C.bgBase} strokeWidth={2} />
              )}
              {hoverQ !== null && (
                <line x1={xMap(hoverQ)} x2={xMap(hoverQ)} y1={padT} y2={padT + ph} stroke={C.textSecondary} strokeWidth={0.8} />
              )}
              {lastPanel && (
                <>
                  {buildTicks(qMax, 5).map((t) => (
                    <text key={t} x={xMap(t)} y={panel.height - 10} textAnchor="middle" fontSize="8" fill={C.textMuted} fontFamily="monospace">
                      {t}
                    </text>
                  ))}
                  <text x={W - PAD_R} y={panel.height - 1} textAnchor="end" fontSize="8" fill={C.textMuted}>
                    Flow (m³/h)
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
          {hoverQ === null ? (
            <>
              <Readout label="Q (now)" value={`${result.flowM3h.toFixed(1)}`} />
              <Readout label="H" value={`${result.headM.toFixed(1)} m`} />
              <Readout label="η" value={`${result.efficiencyPct.toFixed(0)}%`} />
              <Readout label="NPSHa/r" value={`${result.npshaM.toFixed(1)}/${result.npshrM.toFixed(1)}`} />
            </>
          ) : (
            <>
              <Readout label="Q" value={hoverQ.toFixed(1)} />
              <Readout label="H pump/sys" value={`${interp(pts, hoverQ, 'head').toFixed(0)}/${interp(pts, hoverQ, 'system').toFixed(0)}`} />
              <Readout label="η" value={`${interp(pts, hoverQ, 'efficiencyPct').toFixed(0)}%`} />
              <Readout
                label="NPSHa/r"
                value={`${interp(pts, hoverQ, 'npsha').toFixed(1)}/${interp(pts, hoverQ, 'npshr').toFixed(1)}`}
              />
            </>
          )}
        </div>
      </div>

      <p className="px-1 text-[11px] leading-relaxed" style={{ color: C.textSecondary }}>
        The pump runs where its curve crosses the system curve. Closing FV-100 steepens the system curve and moves
        the point left; slowing the VFD lowers the pump curve instead. Where NPSH available falls to NPSH required,
        the pump cavitates.
      </p>

      <details className="rounded-xl border px-2.5 py-1.5 text-[11px]" style={{ borderColor: C.glassBorder }}>
        <summary className="cursor-pointer font-medium" style={{ color: C.textSecondary }}>
          Table view
        </summary>
        <table className="mt-1.5 w-full font-mono text-[10px]" style={{ color: C.textPrimary }}>
          <thead style={{ color: C.textMuted }}>
            <tr>
              <th className="text-left font-normal">Q</th>
              <th className="text-right font-normal">H</th>
              <th className="text-right font-normal">Sys</th>
              <th className="text-right font-normal">η %</th>
              <th className="text-right font-normal">NPSHa</th>
              <th className="text-right font-normal">NPSHr</th>
            </tr>
          </thead>
          <tbody>
            {pts
              .filter((_, i) => i % 6 === 0)
              .map((p) => (
                <tr key={p.q}>
                  <td>{p.q.toFixed(1)}</td>
                  <td className="text-right">{p.head.toFixed(1)}</td>
                  <td className="text-right">{p.system.toFixed(1)}</td>
                  <td className="text-right">{p.efficiencyPct.toFixed(0)}</td>
                  <td className="text-right">{p.npsha.toFixed(1)}</td>
                  <td className="text-right">{p.npshr.toFixed(1)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** Polyline points for one curve, ending where it leaves the top of the chart instead of running flat along it. */
function clippedPoints(
  points: PumpCurvePoint[],
  key: keyof PumpCurvePoint,
  yMax: number,
  xMap: (q: number) => number,
  yMap: (v: number) => number,
): string {
  const out: string[] = [];
  for (let i = 0; i < points.length; i++) {
    const v = points[i][key] as number;
    if (v <= yMax) {
      out.push(`${xMap(points[i].q).toFixed(1)},${yMap(v).toFixed(1)}`);
      continue;
    }
    if (i > 0) {
      const pv = points[i - 1][key] as number;
      if (pv <= yMax) {
        const f = (yMax - pv) / Math.max(1e-9, v - pv);
        const q = points[i - 1].q + (points[i].q - points[i - 1].q) * f;
        out.push(`${xMap(q).toFixed(1)},${yMap(yMax).toFixed(1)}`);
      }
    }
    if (out.length > 0) break;
  }
  return out.join(' ');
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
