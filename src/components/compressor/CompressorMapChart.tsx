'use client';

import { useMemo } from 'react';
import type { CompressorInput, CompressorResult } from '@/lib/compressor/schema';
import { pressureCurve } from '@/lib/compressor/solver';
import { C } from '@/lib/design/tokens';

const W = 340;
const H = 232;
const PAD = { l: 30, r: 10, t: 12, b: 26 };
const M3H = [0, 9000] as const;
const BAR = [35, 95] as const;
const SPEEDS = [9500, 10500, 11500, 12600] as const;

/** Reverse flow in surge runs off the left edge, so the axis opens up for it. */
const x = (m3h: number, lo: number) => PAD.l + ((m3h - lo) / (M3H[1] - lo)) * (W - PAD.l - PAD.r);
const y = (bar: number) => PAD.t + (1 - (bar - BAR[0]) / (BAR[1] - BAR[0])) * (H - PAD.t - PAD.b);

const path = (pts: Array<{ m3h: number; bar: number }>, lo: number) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.m3h, lo).toFixed(1)},${y(p.bar).toFixed(1)}`).join('');
/** The part of a curve a compressor can run on: right of its top. */
const running = (pts: Array<{ m3h: number; bar: number }>) => pts.slice(pts.indexOf(pts.reduce((a, b) => (b.bar > a.bar ? b : a))));

/** The cliff, the wall, and where the machine stands between them. In surge it draws the loop it is stuck in. */
export function CompressorMapChart({ input, result, baseline }: { input: CompressorInput; result: CompressorResult; baseline: CompressorResult | null }) {
  const now = useMemo(() => pressureCurve(input, 30), [input]);
  const was = useMemo(() => (baseline ? running(pressureCurve(baseline.inputs, 24)) : null), [baseline]);
  const others = useMemo(() => SPEEDS.map((speedRpm) => ({ speedRpm, pts: running(pressureCurve({ ...input, speedRpm }, 22)) })), [input]);
  const cycle = result.surge;
  const lo = cycle ? -4000 : M3H[0];
  const perTonne = 1000 / result.suctionRho;
  const loop = cycle && cycle.flow.map((f, i) => ({ m3h: f * Math.max(cycle.maxTph, -cycle.minTph) * perTonne, bar: cycle.minBar + cycle.pressure[i] * (cycle.maxBar - cycle.minBar) }));
  const cliff = others.map((o) => o.pts[0]);
  const wall = others.map((o) => o.pts[o.pts.length - 1]);
  const label = cycle
    ? `Pressure against flow. The machine is surging: flow swings from ${Math.round(cycle.minTph)} to ${Math.round(cycle.maxTph)} tonnes an hour.`
    : `Pressure against flow. The machine makes ${result.dischargeBar.toFixed(1)} bar at ${Math.round(result.inletM3h)} cubic metres an hour; surge begins at ${Math.round(result.surgeM3h)}.`;

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
        <path d={`${path(cliff, lo)}L${x(lo, lo)},${y(cliff[cliff.length - 1].bar)}L${x(lo, lo)},${y(cliff[0].bar)}Z`} fill={C.statusError} opacity={0.1} />
        {[40, 50, 60, 70, 80, 90].map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={C.glassBorder} strokeWidth={0.6} />
            <text x={PAD.l - 4} y={y(t) + 3} textAnchor="end" fontSize="8" fill={C.textMuted} fontFamily="monospace">{t}</text>
          </g>
        ))}
        {[...(cycle ? [-3000] : []), 0, 3000, 6000, 9000].map((t) => (
          <text key={t} x={x(t, lo)} y={H - 13} textAnchor={t === M3H[1] ? 'end' : 'middle'} fontSize="8" fill={C.textMuted} fontFamily="monospace">{t.toLocaleString('en-US')}</text>
        ))}
        <text x={W - PAD.r} y={H - 3} textAnchor="end" fontSize="8" fill={C.textMuted}>gas going in, m³/h</text>
        <text x={PAD.l} y={8} fontSize="8.5" fontWeight="600" fill={C.textSecondary}>Pressure, bar</text>

        {others.map((o) => (
          <path key={o.speedRpm} d={path(o.pts, lo)} fill="none" stroke={C.textMuted} strokeWidth={0.8} opacity={0.45} />
        ))}
        <path d={path(cliff, lo)} fill="none" stroke={C.statusError} strokeWidth={1.6} />
        <path d={path(wall, lo)} fill="none" stroke={C.statusWarning} strokeWidth={1.6} />
        <text x={x(cliff[3].m3h, lo) - 4} y={y(cliff[3].bar) - 5} textAnchor="end" fontSize="8.5" fontWeight="600" fill={C.statusError}>surge</text>
        <text x={x(wall[0].m3h, lo) - 6} y={y(wall[0].bar) - 2} textAnchor="end" fontSize="8.5" fontWeight="600" fill={C.statusWarning}>stonewall</text>

        <line x1={PAD.l} x2={W - PAD.r} y1={y(input.linePressureBar)} y2={y(input.linePressureBar)} stroke={C.textSecondary} strokeDasharray="3 3" strokeWidth={0.9} />
        <text x={PAD.l + 3} y={y(input.linePressureBar) + 9} fontSize="8" fill={C.textSecondary}>pipeline</text>
        {was && <path d={path(was, lo)} fill="none" stroke={C.textMuted} strokeWidth={1.6} strokeDasharray="4 3" />}
        <path d={path(running(now), lo)} fill="none" stroke={C.accentPrimary} strokeWidth={2.4} strokeLinecap="round" />
        {loop && <path d={`${path(loop, lo)}Z`} fill="none" stroke={C.statusError} strokeWidth={2.2} strokeLinejoin="round" />}
        {baseline && !baseline.surge && !baseline.trip && <circle cx={x(baseline.inletM3h, lo)} cy={y(baseline.dischargeBar)} r={3.4} fill="none" stroke={C.textMuted} strokeWidth={1.5} />}
        {!cycle && !result.trip && <circle cx={x(result.inletM3h, lo)} cy={y(result.dischargeBar)} r={4.8} fill={C.textPrimary} stroke={C.bgBase} strokeWidth={2} />}
      </svg>
      <figcaption className="mt-1 text-[11px] leading-snug" style={{ color: C.textSecondary }}>
        {cycle
          ? 'The red loop is one beat of surge, from the flow model. There is no steady point to draw.'
          : result.trip
            ? 'The machine has stopped, so there is no point to draw.'
            : 'The blue line is what these wheels can do at this speed; the thin lines are other speeds. The dot is now.'}
      </figcaption>
    </figure>
  );
}
