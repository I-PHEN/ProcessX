'use client';

import { defineMachineLab, MachineLab, StageLegend } from '@/components/arena/MachineLab';
import { type Control, makePowerWorkbench, POWER_TABS, type Provenance } from '@/components/power/PowerWorkbench';
import { TURBINE_FIX } from '@/data/turbine/fix';
import { TURBINE_GUIDE } from '@/data/turbine/guide';
import overviewAudioJson from '@/data/turbine/overview-audio-manifest.json';
import { TURBINE_OVERVIEW } from '@/data/turbine/overview';
import { TURBINE_PROVE } from '@/data/turbine/prove';
import provenanceJson from '@/data/turbine/provenance.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { C } from '@/lib/design/tokens';
import { universalChannelsToPhysicsAudio } from '@/lib/machine/acousticChannels';
import { TURBINE_MACHINE_BLOCK } from '@/lib/machine/blocks/turbineBlock';
import { TURBINE_MISSIONS } from '@/lib/missions/turbine';
import { STEAM_TURBINE_MODEL_ENTRY } from '@/lib/three/types';
import { TURBINE_PARTS } from '@/lib/turbine/parts';
import { getTurbinePresets } from '@/lib/turbine/presets';
import { BASELINE_TURBINE_INPUT, TURBINE_INPUT_LIMITS as LIM, type TurbineInput, type TurbineRegime, type TurbineResult } from '@/lib/turbine/schema';
import { solveTurbine } from '@/lib/turbine/solver';

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const slider = (key: keyof typeof LIM, name: string, unit: string, step: number, tag?: string): Control<TurbineInput> => ({ kind: 'slider', key, name, unit, min: LIM[key][0], max: LIM[key][1], step, tag });

const W = 340, H = 190, L = 28, B = 24;
/** What each row of blades takes out of the steam, and how wet the steam is by then. */
function RowsChart({ result, baseline }: { input: TurbineInput; result: TurbineResult; baseline: TurbineResult | null }) {
  const top = 180;
  const y = (v: number) => H - B - (v / top) * (H - B - 14);
  const w = (W - L - 8) / 9;
  return (
    <figure>
      <div className="text-[12px] font-semibold" style={{ color: C.textPrimary }}>What each row takes out of a kilo of steam, kJ</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full" role="img" aria-label={`Work of the nine rows, from ${result.rows[0].workKJkg.toFixed(0)} to ${result.rows[8].workKJkg.toFixed(0)} kilojoules a kilo. By the last row ${result.exhaustWetPct.toFixed(1)} per cent is water.`}>
        {[0, 50, 100, 150].map((t) => (
          <g key={t}>
            <line x1={L} x2={W - 8} y1={y(t)} y2={y(t)} stroke={C.glassBorder} strokeWidth={0.6} />
            <text x={L - 4} y={y(t) + 3} textAnchor="end" fontSize="8" fill={C.textMuted} fontFamily="monospace">{t}</text>
          </g>
        ))}
        {result.rows.map((r, i) => {
          const h = Math.max(0, H - B - y(r.workKJkg));
          const wet = Math.min(1, r.wetPct / 16);
          return (
            <g key={i}>
              {baseline && <rect x={L + i * w + 2} y={y(baseline.rows[i].workKJkg)} width={w - 4} height={H - B - y(baseline.rows[i].workKJkg)} fill="none" stroke={C.textMuted} strokeDasharray="3 2" />}
              <rect x={L + i * w + 4} y={y(r.workKJkg)} width={w - 8} height={h} rx={2} fill={C.accentPrimary} />
              <rect x={L + i * w + 4} y={H - B - h * wet} width={w - 8} height={h * wet} rx={2} fill="#38bdf8" opacity={0.85} />
              <text x={L + i * w + w / 2} y={H - B + 10} textAnchor="middle" fontSize="8" fill={C.textMuted} fontFamily="monospace">{i + 1}</text>
            </g>
          );
        })}
        <text x={W - 8} y={H - 3} textAnchor="end" fontSize="8" fill={C.textMuted}>row, from the inlet to the exhaust</text>
      </svg>
      <figcaption className="mt-1 text-[11px] leading-snug" style={{ color: C.textSecondary }}>Blue shows how close the steam in that row is to raining too hard: a full blue bar is 16 % water. The limit is 12 %.</figcaption>
    </figure>
  );
}

const Workbench = makePowerWorkbench<TurbineInput, TurbineResult>({
  tag: 'ST-101',
  chartTab: 'Row by row',
  block: TURBINE_MACHINE_BLOCK,
  kpis: (r) => [
    { label: 'Power', value: `${(r.powerKW / 1000).toFixed(1)} MW`, ok: r.powerKW > 0 },
    { label: 'Speed', value: `${n0(r.rpm)} rpm`, ok: r.trip === null },
    { label: 'Fastest', value: n0(r.peakRpm), ok: r.peakRpm < 3250 },
    { label: 'Water', value: `${r.exhaustWetPct.toFixed(1)} %`, ok: r.exhaustWetPct <= 12 },
  ],
  sections: [
    { title: 'Steam', controls: [slider('steamBar', 'Steam pressure', 'bar', 1), slider('steamC', 'Steam temperature', '°C', 5), slider('valvePct', 'Governor valve', '% open', 1, 'GV-101')] },
    { title: 'Condenser and grid', controls: [slider('exhaustBar', 'Condenser pressure', 'bar', 0.01, 'PI-102'), { kind: 'switch', key: 'load', name: 'Grid', good: { value: 'grid', label: 'Holding on' }, bad: { value: 'lost', label: 'Gone' } }] },
  ],
  faults: [
    { kind: 'switch', key: 'governor', name: 'Governor valve movement', good: { value: 'working', label: 'Moves freely' }, bad: { value: 'stuck', label: 'Stuck' } },
    slider('saltPct', 'Salt on the blades', '%', 5), slider('oilPct', 'Oil to the bearings', '%', 5, 'OP-101'),
  ],
  Chart: RowsChart,
  figures: (r) => [
    { label: 'Steam through it', value: `${r.steamKgS.toFixed(1)} kg/s` }, { label: 'Work kept', value: `${r.efficiencyPct.toFixed(1)} %` },
    { label: 'Steam swells', value: `${n0(r.swell)} times` }, { label: 'Leaves at', value: `${n0(r.exhaustMs)} m/s` },
    { label: 'Tips move at', value: `${n0(r.tipMs)} m/s` }, { label: 'Pull on a last blade', value: `${r.bladePullT.toFixed(0)} t`, ok: r.bladePullT < 27 },
  ],
  provenance: provenanceJson as Provenance,
  diagnose: 'Diagnose the turbine right now: is it safe, and is any power being wasted?',
});

const KIND = { core: 'What turns', hydraulic: 'What carries steam and oil', instrumentation: 'Valves and gauges' } as const;
const CHIPS = ['Why doesn’t it speed up?', 'What happens if the grid lets go?', 'Why is there a vacuum under it?'];
const STATUS: Record<TurbineRegime, { label: string; tone: 'ok' | 'warning' | 'critical' }> = {
  running: { label: 'Running well', tone: 'ok' }, wet: { label: 'Steam too wet', tone: 'warning' }, idling: { label: 'Idling, no load', tone: 'warning' }, tripped: { label: 'Tripped', tone: 'critical' },
};

const TURBINE_LAB = defineMachineLab({
  equipment: 'turbine',
  tag: 'ST-101',
  title: 'Steam Turbine',
  loading: 'Warming the turbine...',
  baseline: BASELINE_TURBINE_INPUT,
  solve: solveTurbine,
  overview: TURBINE_OVERVIEW,
  narration: overviewAudioJson as GuideAudioManifest,
  catalog: TURBINE_GUIDE,
  fix: TURBINE_FIX,
  missions: TURBINE_MISSIONS,
  model: STEAM_TURBINE_MODEL_ENTRY,
  stage: (r) => ({ labResult: r }),
  frameAspect: 2.1,
  views: getTurbinePresets(),
  takesApart: { view: 'teardown', explode: 0.9 },
  targets: (explode) => TURBINE_PARTS.targets(explode),
  colors: [{ id: 'realistic', label: 'Real' }, { id: 'temperature', label: 'Temperature' }],
  teardown: {
    title: 'Take apart',
    stages: [{ maxProgress: 0.05, label: 'Assembled' }, { maxProgress: 0.35, label: 'Stage 1: Lid off' }, { maxProgress: 0.7, label: 'Stage 2: Still blades up' }, { maxProgress: 1, label: 'Stage 3: Shaft out' }],
    presets: [{ label: 'Closed', value: 0 }, { label: 'Lid off', value: 0.35 }, { label: 'All apart', value: 1 }],
  },
  startOverlays: { flowPath: true },
  part: (id, r) => {
    const rec = TURBINE_PARTS.record(id, r);
    return rec && { ...rec, kind: KIND[rec.tier] };
  },
  noPart: { title: 'Steam turbine', hint: 'Tap the blades, the governor valve on top, the bearings or the gauges to see what each one does and what it reads now.' },
  notes: TURBINE_PARTS.notes,
  prove: TURBINE_PROVE,
  sound: (r) => universalChannelsToPhysicsAudio(TURBINE_MACHINE_BLOCK.toAcousticChannels(r)),
  strip: (r) => ({
    ...STATUS[r.regime],
    ...(r.regime === 'running' && TURBINE_MACHINE_BLOCK.evaluateFailures(r).severity !== 'normal' ? { tone: 'warning' as const, label: 'Caution' } : {}),
    readings: (<><strong>{(r.powerKW / 1000).toFixed(1)} MW</strong><strong>{n0(r.rpm)} rpm</strong></>),
  }),
  legend: (_r, o, colour) => (
    <div className="hidden sm:contents">
      <StageLegend items={colour === 'temperature' ? [{ color: '#ef4444', label: 'Hot steam' }, { color: '#2563eb', label: 'Cool steam' }] : [o.flowPath && { color: '#fbbf24', label: 'Steam in' }]} />
    </div>
  ),
  tabs: POWER_TABS,
  Workbench,
  sources: provenanceJson.entries,
  chips: { guide: CHIPS, lab: CHIPS, autopsy: ['Give me a hint without spoiling it', 'Which part should I check first?', 'What would a healthy turbine read here?'], quiz: ['Give me a hint without the answer', 'Show me the part this is about'] },
});

export function TurbineLabArena() {
  return <MachineLab spec={TURBINE_LAB} />;
}
