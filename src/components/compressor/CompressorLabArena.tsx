'use client';

import { defineMachineLab, MachineLab, StageLegend } from '@/components/arena/MachineLab';
import { COMPRESSOR_GUIDE } from '@/data/compressor/guide';
import overviewAudioManifestJson from '@/data/compressor/overview-audio-manifest.json';
import { COMPRESSOR_OVERVIEW } from '@/data/compressor/overview';
import { COMPRESSOR_FIX } from '@/data/compressor/fix';
import { COMPRESSOR_PARTS } from '@/data/compressor/partNotes';
import { COMPRESSOR_PROVE } from '@/data/compressor/prove';
import provenanceJson from '@/data/compressor/provenance.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { getCompressorComponent } from '@/lib/compressor/knowledge';
import { getCompressorPresets } from '@/lib/compressor/presets';
import { BASELINE_COMPRESSOR_INPUT, type CompressorRegime } from '@/lib/compressor/schema';
import { solveCompressor } from '@/lib/compressor/solver';
import { resultToCompressor3dState } from '@/lib/compressor/state3d';
import { universalChannelsToPhysicsAudio } from '@/lib/machine/acousticChannels';
import { COMPRESSOR_MACHINE_BLOCK } from '@/lib/machine/blocks/compressorBlock';
import { COMPRESSOR_MISSIONS } from '@/lib/missions/compressor';
import { buildCompressorSpatialTargets } from '@/lib/three/compressorSpatial';
import { COMPRESSOR_MODEL_ENTRY } from '@/lib/three/types';
import { CompressorWorkbench, type CompressorWorkbenchTab } from './CompressorWorkbench';

const KIND = { core: 'Inside the compressor', hydraulic: 'Drive and pipework', instrumentation: 'Instruments and safety' } as const;
const CHIPS = ['What is surge?', 'What is the recycle valve for?', 'Why does lighter gas make it weak?'];
const STATUS: Record<CompressorRegime, { label: string; tone: 'ok' | 'warning' | 'critical' }> = {
  stable: { label: 'Running well', tone: 'ok' },
  recycling: { label: 'Recycling', tone: 'warning' },
  stonewall: { label: 'Stonewall', tone: 'critical' },
  surge: { label: 'Surging', tone: 'critical' },
  stopped: { label: 'Tripped', tone: 'critical' },
};
const TABS: readonly CompressorWorkbenchTab[] = ['operate', 'map', 'provenance'];

const COMPRESSOR_LAB = defineMachineLab({
  equipment: 'compressor',
  tag: 'K-101',
  title: 'Gas Compressor',
  loading: 'Spinning up the compressor...',
  baseline: BASELINE_COMPRESSOR_INPUT,
  solve: solveCompressor,
  overview: COMPRESSOR_OVERVIEW,
  narration: overviewAudioManifestJson as GuideAudioManifest,
  catalog: COMPRESSOR_GUIDE,
  fix: COMPRESSOR_FIX,
  missions: COMPRESSOR_MISSIONS,
  model: COMPRESSOR_MODEL_ENTRY,
  stage: (r) => ({ compressorState: resultToCompressor3dState(r) }),
  frameAspect: 2.25,
  views: getCompressorPresets(),
  takesApart: { view: 'teardown', explode: 0.85 },
  targets: (explode) => buildCompressorSpatialTargets({ explode }),
  colors: [
    { id: 'realistic', label: 'Real' },
    { id: 'temperature', label: 'Temperature' },
  ],
  teardown: {
    title: 'Take apart',
    stages: [
      { maxProgress: 0.05, label: 'Assembled' },
      { maxProgress: 0.35, label: 'Stage 1: Casing off' },
      { maxProgress: 0.7, label: 'Stage 2: Still parts up' },
      { maxProgress: 1.0, label: 'Stage 3: Shaft and wheels out' },
    ],
    presets: [
      { label: 'Closed', value: 0 },
      { label: 'Casing off', value: 0.35 },
      { label: 'All apart', value: 1.0 },
    ],
  },
  // The gas is the story, so it shows from the start.
  startOverlays: { flowPath: true },
  part: (id, r) => {
    const rec = getCompressorComponent(id, r);
    return rec && { ...rec, kind: KIND[rec.tier] };
  },
  noPart: {
    title: 'Gas compressor',
    hint: 'Tap the wheels, the bearings, the recycle valve overhead or the pressure gauge to see what each one does and what it reads now.',
  },
  notes: COMPRESSOR_PARTS,
  prove: COMPRESSOR_PROVE,
  sound: (r) => universalChannelsToPhysicsAudio(COMPRESSOR_MACHINE_BLOCK.toAcousticChannels(r)),
  strip: (r) => ({
    ...STATUS[r.regime],
    ...(r.regime === 'stable' && COMPRESSOR_MACHINE_BLOCK.evaluateFailures(r).severity !== 'normal' ? { tone: 'warning' as const, label: 'Caution' } : {}),
    readings: (
      <>
        <strong>{r.dischargeBar.toFixed(1)} bar</strong>
        <strong>{Math.round(r.deliveredTph)} t/h</strong>
        <strong className="hidden 2xl:inline">{r.surge ? `turns back ${Math.round(60 * r.surge.hz)}/min` : `room ${r.roomPct.toFixed(0)} %`}</strong>
      </>
    ),
  }),
  legend: (_r, o) => (
    // On a phone it would sit under "Start with Gibbs", and blue and orange speak for themselves.
    <div className="hidden sm:contents">
      <StageLegend items={[o.flowPath && { color: '#38a9f0', label: 'Cool gas' }, o.flowPath && { color: '#ff8a2a', label: 'Hot from squeezing' }]} />
    </div>
  ),
  tabs: TABS,
  Workbench: CompressorWorkbench,
  sources: provenanceJson.entries,
  chips: {
    guide: CHIPS,
    lab: CHIPS,
    autopsy: ['Give me a hint without spoiling it', 'Which part should I check first?', 'What would a healthy compressor read here?'],
    quiz: ['Give me a hint without the answer', 'Show me the part this is about'],
  },
});

export function CompressorLabArena() {
  return <MachineLab spec={COMPRESSOR_LAB} />;
}
