'use client';

import { useMemo } from 'react';
import { defineMachineLab, MachineLab, StageLegend } from '@/components/arena/MachineLab';
import { type Control, makePowerWorkbench, POWER_TABS, type Provenance } from '@/components/power/PowerWorkbench';
import { GENERATOR_FIX } from '@/data/generator/fix';
import { GENERATOR_GUIDE } from '@/data/generator/guide';
import overviewAudioJson from '@/data/generator/overview-audio-manifest.json';
import { GENERATOR_OVERVIEW } from '@/data/generator/overview';
import { GENERATOR_PROVE } from '@/data/generator/prove';
import provenanceJson from '@/data/generator/provenance.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { C } from '@/lib/design/tokens';
import { GENERATOR_PARTS, supportPct } from '@/lib/generator/parts';
import { getGeneratorPresets } from '@/lib/generator/presets';
import { BASELINE_GENERATOR_INPUT, GENERATOR_INPUT_LIMITS as LIM, type GeneratorInput, type GeneratorRegime, type GeneratorResult } from '@/lib/generator/schema';
import { G101, leanCurve, solveGenerator } from '@/lib/generator/solver';
import { universalChannelsToPhysicsAudio } from '@/lib/machine/acousticChannels';
import { GENERATOR_MACHINE_BLOCK } from '@/lib/machine/blocks/generatorBlock';
import { GENERATOR_MISSIONS } from '@/lib/missions/generator';
import { GENERATOR_MODEL_ENTRY } from '@/lib/three/types';

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const slider = (key: keyof typeof LIM, name: string, unit: string, step: number, tag?: string): Control<GeneratorInput> => ({ kind: 'slider', key, name, unit, min: LIM[key][0], max: LIM[key][1], step, tag });

const W = 340, H = 200, L = 28, B = 24, TOP = 90;
const x = (deg: number) => L + (deg / 180) * (W - L - 8);
const y = (mw: number) => H - B - (mw / TOP) * (H - B - 14);
const path = (pts: Array<{ deg: number; mw: number }>) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.deg).toFixed(1)},${y(Math.min(TOP, p.mw)).toFixed(1)}`).join('');
/** The hill every operator carries in their head: how much the magnet can hold at each lean. */
function LeanChart({ input, result, baseline }: { input: GeneratorInput; result: GeneratorResult; baseline: GeneratorResult | null }) {
  const now = useMemo(() => leanCurve(input), [input]);
  const was = useMemo(() => (baseline ? leanCurve(baseline.inputs) : null), [baseline]);
  const push = input.shaftMW - G101.fixedKW / 1000;
  return (
    <figure>
      <div className="text-[12px] font-semibold" style={{ color: C.textPrimary }}>What the magnet can hold, MW</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full" role="img" aria-label={`The magnet can hold at most ${result.gripMW.toFixed(0)} megawatts, at ninety degrees of lean. It is asked for ${push.toFixed(0)} and leans ${result.leanDeg.toFixed(0)} degrees.`}>
        <rect x={x(90)} y={8} width={x(180) - x(90)} height={H - B - 8} fill={C.statusError} opacity={0.08} />
        {[0, 20, 40, 60, 80].map((t) => (
          <g key={t}>
            <line x1={L} x2={W - 8} y1={y(t)} y2={y(t)} stroke={C.glassBorder} strokeWidth={0.6} />
            <text x={L - 4} y={y(t) + 3} textAnchor="end" fontSize="8" fill={C.textMuted} fontFamily="monospace">{t}</text>
          </g>
        ))}
        {[0, 45, 90, 135, 180].map((d) => <text key={d} x={x(d)} y={H - B + 10} textAnchor="middle" fontSize="8" fill={C.textMuted} fontFamily="monospace">{d}°</text>)}
        <text x={W - 8} y={H - 3} textAnchor="end" fontSize="8" fill={C.textMuted}>how far it leans ahead of the grid</text>
        <text x={x(135)} y={20} textAnchor="middle" fontSize="8.5" fontWeight="600" fill={C.statusError}>no way back</text>
        {was && <path d={path(was)} fill="none" stroke={C.textMuted} strokeWidth={1.4} strokeDasharray="4 3" />}
        <path d={path(now)} fill="none" stroke={C.accentPrimary} strokeWidth={2.4} />
        <line x1={L} x2={W - 8} y1={y(push)} y2={y(push)} stroke={C.textSecondary} strokeDasharray="3 3" />
        <text x={L + 3} y={y(push) - 4} fontSize="8" fill={C.textSecondary}>the turbine’s push</text>
        {!result.trip && input.breaker === 'closed' && <circle cx={x(result.leanDeg)} cy={y(push)} r={5} fill={C.textPrimary} stroke={C.bgBase} strokeWidth={2} />}
      </svg>
      <figcaption className="mt-1 text-[11px] leading-snug" style={{ color: C.textSecondary }}>
        {result.trip === 'slip' ? 'The push is above the top of the hill. There is no lean at which the magnet could hold it.' : 'More push moves the dot up the hill. Less field makes the hill lower. Over the top, it slides down the other side.'}
      </figcaption>
    </figure>
  );
}

const Workbench = makePowerWorkbench<GeneratorInput, GeneratorResult>({
  tag: 'G-101',
  chartTab: 'The grip',
  block: GENERATOR_MACHINE_BLOCK,
  kpis: (r) => [
    { label: 'Power', value: `${r.powerMW.toFixed(1)} MW`, ok: r.powerMW > 0 },
    { label: 'Lean', value: r.trip === 'slip' ? 'let go' : `${r.leanDeg.toFixed(0)}°`, ok: r.trip === null && r.leanDeg < G101.leanAlarmDeg },
    { label: 'Coils', value: `${r.coilC.toFixed(0)} °C`, ok: r.coilC < G101.coilAlarmC },
    { label: 'Magnet', value: `${r.magnetC.toFixed(0)} °C`, ok: r.magnetC < G101.magnetAlarmC },
  ],
  sections: [
    { title: 'Turbine and magnet', controls: [slider('shaftMW', 'Push from the turbine', 'MW', 1), slider('fieldPct', 'Field current', '%', 1, 'EX-101')] },
    { title: 'Grid and cooling', controls: [{ kind: 'switch', key: 'breaker', name: 'Grid switch', good: { value: 'closed', label: 'Closed' }, bad: { value: 'open', label: 'Open' } }, slider('coolingPct', 'Cooling water', '%', 5, 'E-101'), slider('coolantC', 'Water temperature', '°C', 1)] },
  ],
  faults: [slider('shortedPct', 'Shorted turns in the magnet', '%', 1), slider('dustPct', 'Dust in the air passages', '%', 5)],
  Chart: LeanChart,
  figures: (r) => [
    { label: 'Could hold', value: `${r.gripMW.toFixed(0)} MW`, ok: r.trip !== 'slip' }, { label: 'Help for the grid', value: r.supportMVAr < 0 ? 'needs help' : `${supportPct(r).toFixed(0)} %` },
    { label: 'Current in the coils', value: `${n0(r.currentKA * 1000)} A` }, { label: 'Push kept', value: r.efficiencyPct > 0 ? `${r.efficiencyPct.toFixed(1)} %` : '0 %' },
  ],
  provenance: provenanceJson as Provenance,
  diagnose: 'Diagnose the generator right now: how firm is its grip on the grid, and is anything running hot?',
});

const KIND = { core: 'What makes the electricity', hydraulic: 'Casing and cooling', instrumentation: 'Controls and gauges' } as const;
const CHIPS = ['What is the lean?', 'Why does the field matter?', 'What happens if it slips?'];
const STATUS: Record<GeneratorRegime, { label: string; tone: 'ok' | 'warning' | 'critical' }> = {
  running: { label: 'Running well', tone: 'ok' }, leaning: { label: 'Close to slipping', tone: 'warning' }, open: { label: 'Switch open', tone: 'warning' }, tripped: { label: 'Tripped', tone: 'critical' },
};

const GENERATOR_LAB = defineMachineLab({
  equipment: 'generator',
  tag: 'G-101',
  title: 'Generator',
  loading: 'Waking the magnet...',
  baseline: BASELINE_GENERATOR_INPUT,
  solve: solveGenerator,
  overview: GENERATOR_OVERVIEW,
  narration: overviewAudioJson as GuideAudioManifest,
  catalog: GENERATOR_GUIDE,
  fix: GENERATOR_FIX,
  missions: GENERATOR_MISSIONS,
  model: GENERATOR_MODEL_ENTRY,
  stage: (r) => ({ labResult: r }),
  frameAspect: 2.1,
  views: getGeneratorPresets(),
  takesApart: { view: 'teardown', explode: 0.9 },
  targets: (explode) => GENERATOR_PARTS.targets(explode),
  colors: [{ id: 'realistic', label: 'Real' }, { id: 'temperature', label: 'Temperature' }],
  teardown: {
    title: 'Take apart',
    stages: [{ maxProgress: 0.05, label: 'Assembled' }, { maxProgress: 0.35, label: 'Stage 1: Shell off' }, { maxProgress: 0.7, label: 'Stage 2: Iron and copper up' }, { maxProgress: 1, label: 'Stage 3: Magnet out' }],
    presets: [{ label: 'Closed', value: 0 }, { label: 'Shell off', value: 0.35 }, { label: 'All apart', value: 1 }],
  },
  startOverlays: { flowPath: true },
  part: (id, r) => {
    const rec = GENERATOR_PARTS.record(id, r);
    return rec && { ...rec, kind: KIND[rec.tier] };
  },
  noPart: { title: 'Generator', hint: 'Tap the magnet, the copper coils, the field supply on the right or the gauges on top to see what each one does and what it reads now.' },
  notes: GENERATOR_PARTS.notes,
  prove: GENERATOR_PROVE,
  sound: (r) => universalChannelsToPhysicsAudio(GENERATOR_MACHINE_BLOCK.toAcousticChannels(r)),
  strip: (r) => ({
    ...STATUS[r.regime],
    ...(r.regime === 'running' && GENERATOR_MACHINE_BLOCK.evaluateFailures(r).severity !== 'normal' ? { tone: 'warning' as const, label: 'Caution' } : {}),
    readings: (<><strong>{r.powerMW.toFixed(1)} MW</strong><strong>{r.trip === 'slip' ? 'let go' : `leans ${r.leanDeg.toFixed(0)}°`}</strong></>),
  }),
  legend: (_r, o, colour) => (
    <div className="hidden sm:contents">
      <StageLegend items={colour === 'temperature' ? [{ color: '#ef4444', label: 'Hot copper' }, { color: '#2563eb', label: 'Cool copper' }] : [{ color: '#b6544c', label: 'North' }, { color: '#4a78b4', label: 'South' }, o.flowPath && { color: '#ffd45e', label: 'Electricity' }]} />
    </div>
  ),
  tabs: POWER_TABS,
  Workbench,
  sources: provenanceJson.entries,
  chips: { guide: CHIPS, lab: CHIPS, autopsy: ['Give me a hint without spoiling it', 'Which part should I check first?', 'What would a healthy generator read here?'], quiz: ['Give me a hint without the answer', 'Show me the part this is about'] },
});

export function GeneratorLabArena() {
  return <MachineLab spec={GENERATOR_LAB} />;
}
