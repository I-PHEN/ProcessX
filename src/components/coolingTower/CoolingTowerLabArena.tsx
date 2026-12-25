'use client';

import { useMemo } from 'react';
import { defineMachineLab, MachineLab, StageLegend } from '@/components/arena/MachineLab';
import { type Control, makePowerWorkbench, POWER_TABS, type Provenance } from '@/components/power/PowerWorkbench';
import { COOLING_TOWER_FIX } from '@/data/cooling-tower/fix';
import { COOLING_TOWER_GUIDE } from '@/data/cooling-tower/guide';
import overviewAudioJson from '@/data/cooling-tower/overview-audio-manifest.json';
import { COOLING_TOWER_OVERVIEW } from '@/data/cooling-tower/overview';
import { COOLING_TOWER_PROVE } from '@/data/cooling-tower/prove';
import provenanceJson from '@/data/cooling-tower/provenance.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { COOLING_TOWER_PARTS } from '@/lib/coolingTower/parts';
import { getCoolingTowerPresets } from '@/lib/coolingTower/presets';
import { BASELINE_COOLING_TOWER_INPUT, COOLING_TOWER_INPUT_LIMITS as LIM, type CoolingTowerInput, type CoolingTowerResult, type TowerRegime } from '@/lib/coolingTower/schema';
import { CT101, solveCoolingTower } from '@/lib/coolingTower/solver';
import { C } from '@/lib/design/tokens';
import { universalChannelsToPhysicsAudio } from '@/lib/machine/acousticChannels';
import { COOLING_TOWER_MACHINE_BLOCK } from '@/lib/machine/blocks/coolingTowerBlock';
import { COOLING_TOWER_MISSIONS } from '@/lib/missions/coolingTower';
import { COOLING_TOWER_MODEL_ENTRY } from '@/lib/three/types';

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const slider = (key: keyof typeof LIM, name: string, unit: string, step: number, tag?: string): Control<CoolingTowerInput> => ({ kind: 'slider', key, name, unit, min: LIM[key][0], max: LIM[key][1], step, tag });

const W = 340, H = 200, L = 28, B = 24;
const AIR = [-10, 40] as const;
const x = (c: number) => L + ((c - AIR[0]) / (AIR[1] - AIR[0])) * (W - L - 8);
const y = (c: number) => H - B - (Math.max(0, Math.min(55, c)) / 55) * (H - B - 12);
/** The water and its floor, over every air temperature at this dampness. */
function WeatherChart({ input, result, baseline }: { input: CoolingTowerInput; result: CoolingTowerResult; baseline: CoolingTowerResult | null }) {
  const sweep = useMemo(() => {
    const at = (base: CoolingTowerInput) => Array.from({ length: 21 }, (_, i) => { const airC = AIR[0] + i * 2.5; return { airC, r: solveCoolingTower({ ...base, airC }) }; });
    return { now: at(input), was: baseline ? at(baseline.inputs) : null };
  }, [input, baseline]);
  const path = (pts: typeof sweep.now, read: (r: CoolingTowerResult) => number) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.airC).toFixed(1)},${y(read(p.r)).toFixed(1)}`).join('');
  const air = Math.max(AIR[0], Math.min(AIR[1], input.airC));
  return (
    <figure>
      <div className="text-[12px] font-semibold" style={{ color: C.textPrimary }}>Water temperature through the year, °C</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full" role="img" aria-label={`In air at ${input.airC} degrees the water goes back at ${result.coldC.toFixed(1)}, and no tower could get it below ${result.wetBulbC.toFixed(1)}.`}>
        {[0, 10, 20, 30, 40, 50].map((t) => (
          <g key={t}>
            <line x1={L} x2={W - 8} y1={y(t)} y2={y(t)} stroke={C.glassBorder} strokeWidth={0.6} />
            <text x={L - 4} y={y(t) + 3} textAnchor="end" fontSize="8" fill={C.textMuted} fontFamily="monospace">{t}</text>
          </g>
        ))}
        {[-10, 0, 10, 20, 30, 40].map((t) => <text key={t} x={x(t)} y={H - B + 10} textAnchor="middle" fontSize="8" fill={C.textMuted} fontFamily="monospace">{t}</text>)}
        <text x={W - 8} y={H - 3} textAnchor="end" fontSize="8" fill={C.textMuted}>air outside, °C</text>
        <path d={`${path(sweep.now, (r) => r.wetBulbC)}L${x(AIR[1])},${y(0)}L${x(AIR[0])},${y(0)}Z`} fill="#38bdf8" opacity={0.1} />
        <path d={path(sweep.now, (r) => r.wetBulbC)} fill="none" stroke="#38bdf8" strokeWidth={1.6} strokeDasharray="4 3" />
        {sweep.was && <path d={path(sweep.was, (r) => r.coldC)} fill="none" stroke={C.textMuted} strokeWidth={1.4} strokeDasharray="4 3" />}
        <path d={path(sweep.now, (r) => r.hotC)} fill="none" stroke={C.statusError} strokeWidth={1.8} />
        <path d={path(sweep.now, (r) => r.coldC)} fill="none" stroke={C.accentPrimary} strokeWidth={2.4} />
        <circle cx={x(air)} cy={y(result.hotC)} r={3.6} fill={C.statusError} stroke={C.bgBase} strokeWidth={1.5} />
        <circle cx={x(air)} cy={y(result.coldC)} r={4.8} fill={C.textPrimary} stroke={C.bgBase} strokeWidth={2} />
      </svg>
      <figcaption className="mt-1 text-[11px] leading-snug" style={{ color: C.textSecondary }}>Red: warm water in. Orange: cold water out. The blue dashes are the coldest anyone could make it in this air.</figcaption>
    </figure>
  );
}

const Workbench = makePowerWorkbench<CoolingTowerInput, CoolingTowerResult>({
  tag: 'CT-101',
  chartTab: 'The weather',
  block: COOLING_TOWER_MACHINE_BLOCK,
  kpis: (r) => [
    { label: 'Water out', value: `${r.coldC.toFixed(1)} °C`, ok: r.coldC <= CT101.warmLimitC && r.regime !== 'icing' },
    { label: 'Floor', value: `${r.wetBulbC.toFixed(1)} °C`, ok: true },
    { label: 'Salt', value: `${(r.saltPpm / 1000).toFixed(1)} g/L`, ok: r.saltPpm < CT101.crustPpm },
    { label: 'Turbine', value: `${r.turbineMW.toFixed(1)} MW`, ok: r.turbineMW > 38 },
  ],
  sections: [
    { title: 'Weather', controls: [slider('airC', 'Air outside', '°C', 1, 'WT-101'), slider('humidityPct', 'Dampness of the air', '%', 5, 'WT-101')] },
    { title: 'Water', controls: [slider('heatMW', 'Heat from the station', 'MW', 1), slider('waterKgS', 'Water going round', 'kg/s', 50), slider('drainKgS', 'Drain', 'kg/s', 0.5, 'BD-101')] },
    { title: 'Air', controls: [slider('boardsPct', 'Frost boards', '% closed', 5)] },
  ],
  faults: [{ kind: 'switch', key: 'catcher', name: 'Drop catcher', good: { value: 'in place', label: 'In place' }, bad: { value: 'missing', label: 'Missing' } }, slider('spraysBlockedPct', 'Blocked sprays', '%', 5)],
  Chart: WeatherChart,
  figures: (r) => [
    { label: 'Above the floor by', value: `${r.gapC.toFixed(1)} °C` }, { label: 'Air drawn up', value: `${n0(r.airKgS)} kg/s` },
    { label: 'Gone as cloud', value: `${r.cloudKgS.toFixed(1)} kg/s` }, { label: 'River water needed', value: `${r.topUpKgS.toFixed(1)} kg/s` },
    { label: 'Flying drops', value: `${r.driftKgS.toFixed(2)} kg/s`, ok: r.driftKgS < 0.5 }, { label: 'Packing closed', value: `${r.crustPct.toFixed(0)} %`, ok: r.crustPct < 6 },
  ],
  provenance: provenanceJson as Provenance,
  diagnose: 'Diagnose the cooling tower right now: is it as cold as the weather allows, and is the pool clean?',
});

const KIND = { core: 'What cools the water', hydraulic: 'Tower and pool', instrumentation: 'Valves and gauges' } as const;
const CHIPS = ['Is that smoke?', 'Why can’t it get colder?', 'Why throw good water away?'];
const STATUS: Record<TowerRegime, { label: string; tone: 'ok' | 'warning' | 'critical' }> = {
  cooling: { label: 'Cooling well', tone: 'ok' }, struggling: { label: 'Water too warm', tone: 'warning' }, crusted: { label: 'Salt crust', tone: 'warning' }, icing: { label: 'Icing up', tone: 'critical' },
};

const COOLING_TOWER_LAB = defineMachineLab({
  equipment: 'cooling-tower',
  tag: 'CT-101',
  title: 'Cooling Tower',
  loading: 'Filling the pool...',
  baseline: BASELINE_COOLING_TOWER_INPUT,
  solve: solveCoolingTower,
  overview: COOLING_TOWER_OVERVIEW,
  narration: overviewAudioJson as GuideAudioManifest,
  catalog: COOLING_TOWER_GUIDE,
  fix: COOLING_TOWER_FIX,
  missions: COOLING_TOWER_MISSIONS,
  model: COOLING_TOWER_MODEL_ENTRY,
  stage: (r) => ({ labResult: r }),
  frameAspect: 1.35,
  views: getCoolingTowerPresets(),
  takesApart: { view: 'teardown', explode: 0.9 },
  targets: (explode) => COOLING_TOWER_PARTS.targets(explode),
  colors: [{ id: 'realistic', label: 'Real' }, { id: 'temperature', label: 'Temperature' }],
  teardown: {
    title: 'Take apart',
    stages: [{ maxProgress: 0.05, label: 'Assembled' }, { maxProgress: 0.35, label: 'Stage 1: Shell lifted' }, { maxProgress: 0.7, label: 'Stage 2: Sprays up' }, { maxProgress: 1, label: 'Stage 3: Packing out' }],
    presets: [{ label: 'Closed', value: 0 }, { label: 'Shell lifted', value: 0.35 }, { label: 'All apart', value: 1 }],
  },
  startOverlays: { flowPath: true },
  part: (id, r) => {
    const rec = COOLING_TOWER_PARTS.record(id, r);
    return rec && { ...rec, kind: KIND[rec.tier] };
  },
  noPart: { title: 'Cooling tower', hint: 'Tap the shell, the packing, the small drain valve in front or the weather station to see what each one does and what it reads now.' },
  notes: COOLING_TOWER_PARTS.notes,
  prove: COOLING_TOWER_PROVE,
  sound: (r) => universalChannelsToPhysicsAudio(COOLING_TOWER_MACHINE_BLOCK.toAcousticChannels(r)),
  strip: (r) => ({
    ...STATUS[r.regime],
    ...(r.regime === 'cooling' && COOLING_TOWER_MACHINE_BLOCK.evaluateFailures(r).severity !== 'normal' ? { tone: 'warning' as const, label: 'Caution' } : {}),
    readings: (<><strong>{r.hotC.toFixed(0)} → {r.coldC.toFixed(0)} °C</strong><strong>{n0(r.cloudKgS)} kg/s cloud</strong></>),
  }),
  legend: (_r, o, colour) => (
    <div className="hidden sm:contents">
      <StageLegend items={colour === 'temperature' ? [{ color: '#ef4444', label: 'Warm water' }, { color: '#2563eb', label: 'Cold water' }] : [o.flowPath && { color: '#f59e0b', label: 'Warm water' }, o.flowPath && { color: '#38bdf8', label: 'Cold water' }, o.flowPath && { color: '#dcecff', label: 'Air' }]} />
    </div>
  ),
  tabs: POWER_TABS,
  Workbench,
  sources: provenanceJson.entries,
  chips: { guide: CHIPS, lab: CHIPS, autopsy: ['Give me a hint without spoiling it', 'Which part should I check first?', 'What would a healthy tower read here?'], quiz: ['Give me a hint without the answer', 'Show me the part this is about'] },
});

export function CoolingTowerLabArena() {
  return <MachineLab spec={COOLING_TOWER_LAB} />;
}
