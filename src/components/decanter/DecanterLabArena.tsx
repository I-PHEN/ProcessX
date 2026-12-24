'use client';

import { defineMachineLab, MachineLab, StageLegend } from '@/components/arena/MachineLab';
import { DECANTER_CASES } from '@/data/decanter/autopsyCases';
import { DECANTER_GUIDE } from '@/data/decanter/guide';
import overviewAudioManifestJson from '@/data/decanter/overview-audio-manifest.json';
import { DECANTER_OVERVIEW } from '@/data/decanter/overview';
import { DECANTER_PARTS } from '@/data/decanter/partNotes';
import { DECANTER_PROVE } from '@/data/decanter/prove';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { DECANTER_PROVENANCE, getDecanterComponentRecord, resultToDecanter3dState } from '@/lib/decanter/knowledge';
import { getDecanterPresets } from '@/lib/decanter/presets';
import { sampleDecanterProbe } from '@/lib/decanter/probe';
import { BASELINE_DECANTER_INPUT, type DecanterRegime } from '@/lib/decanter/schema';
import { solveDecanter } from '@/lib/decanter/solver';
import { universalChannelsToPhysicsAudio } from '@/lib/machine/acousticChannels';
import { DECANTER_MACHINE_BLOCK } from '@/lib/machine/blocks/decanterBlock';
import { DECANTER_MISSIONS } from '@/lib/missions/decanter';
import { buildDecanterSpatialTargets } from '@/lib/three/decanterSpatial';
import { DECANTER_MODEL_ENTRY } from '@/lib/three/types';
import { DecanterWorkbench, type DecanterWorkbenchTab } from './DecanterWorkbench';

const KIND = { core: 'Vessel and internals', hydraulic: 'Outlets and supports', instrumentation: 'Instruments' } as const;
const STATUS: Record<DecanterRegime, { label: string; tone: 'ok' | 'warning' | 'critical' }> = {
  separating: { label: 'In spec', tone: 'ok' },
  off_spec: { label: 'Off spec', tone: 'warning' },
  emulsion_carryover: { label: 'Emulsion over the weir', tone: 'critical' },
  glycerol_over_weir: { label: 'Glycerol over the weir', tone: 'critical' },
  interface_lost: { label: 'Interface lost', tone: 'critical' },
};
const CHIPS = ['Why does soap ruin the split?', 'Show me the emulsion band', 'What if the glycerol valve sticks shut?'];
const TABS: readonly DecanterWorkbenchTab[] = ['operate', 'separation', 'provenance'];

const DECANTER_LAB = defineMachineLab({
  equipment: 'decanter',
  tag: 'D-101',
  title: 'Gravity Decanter',
  loading: 'Filling the decanter...',
  baseline: BASELINE_DECANTER_INPUT,
  solve: solveDecanter,
  overview: DECANTER_OVERVIEW,
  narration: overviewAudioManifestJson as GuideAudioManifest,
  catalog: DECANTER_GUIDE,
  faultCases: DECANTER_CASES,
  missions: DECANTER_MISSIONS,
  model: DECANTER_MODEL_ENTRY,
  stage: (r) => ({ decanterState: resultToDecanter3dState(r) }),
  frameAspect: 2,
  views: getDecanterPresets(),
  targets: (explode, r) => buildDecanterSpatialTargets({ explode, interfaceM: r.interfaceM }),
  colors: [
    { id: 'realistic', label: 'Real' },
    { id: 'composition', label: 'Layers' },
  ],
  teardown: {
    title: 'Take apart',
    stages: [
      { maxProgress: 0.05, label: 'Assembled' },
      { maxProgress: 0.35, label: 'Stage 1: Top shell and diverter up' },
      { maxProgress: 0.7, label: 'Stage 2: Plate pack out' },
      { maxProgress: 1.0, label: 'Stage 3: Weir out' },
    ],
    presets: [
      { label: 'Closed', value: 0 },
      { label: 'Plates out', value: 0.7 },
      { label: 'All apart', value: 1.0 },
    ],
  },
  // Falling drops are the point of a decanter, so they show from the start.
  startOverlays: { flowPath: true },
  part: (id, r) => {
    const rec = getDecanterComponentRecord(id, r);
    return rec && { ...rec, kind: KIND[rec.tier], live: Object.entries(rec.liveValues).map(([label, value]) => ({ label, value })) };
  },
  noPart: {
    title: 'Gravity decanter',
    hint: 'Tap the plate pack, the cloudy strip between the layers, the weir or the gauge to see what each one does and what it reads now.',
  },
  notes: DECANTER_PARTS,
  prove: DECANTER_PROVE,
  probe: { sample: sampleDecanterProbe, hint: 'Click anywhere on the decanter to drop a probe: either liquid, the plates, the weir or the outlets.' },
  sound: (r) => universalChannelsToPhysicsAudio(DECANTER_MACHINE_BLOCK.toAcousticChannels(r)),
  strip: (r) => ({
    ...STATUS[r.regime],
    readings: (
      <>
        <span>
          Glycerol in fuel <strong>{r.glycerolInBiodieselPct.toFixed(2)} %</strong>
        </span>
        <span className="hidden 2xl:inline">
          Interface <strong>{r.interfacePct.toFixed(0)} %</strong>
        </span>
      </>
    ),
  }),
  legend: (_r, _o, color) => (
    <StageLegend
      items={[
        { color: color === 'composition' ? '#fbbf24' : '#e3ab35', label: 'Biodiesel' },
        { color: '#f5efe0', label: 'Emulsion' },
        { color: color === 'composition' ? '#2563eb' : '#7a3414', label: 'Glycerol' },
      ]}
    />
  ),
  tabs: TABS,
  Workbench: DecanterWorkbench,
  sources: DECANTER_PROVENANCE.entries,
  chips: {
    guide: ['Why do small drops fall so slowly?', 'What do the plates do?', 'Pause and explain this step'],
    lab: CHIPS,
    autopsy: ['Give me a hint without spoiling it', 'Which reading should I check first?', 'What does a good day look like?'],
    quiz: ['Give me a hint without the answer', 'Show me the part this is about'],
  },
});

export function DecanterLabArena() {
  return <MachineLab spec={DECANTER_LAB} />;
}
