'use client';

import { defineMachineLab, MachineLab, StageLegend } from '@/components/arena/MachineLab';
import { BOILER_GUIDE } from '@/data/boiler/guide';
import overviewAudioManifestJson from '@/data/boiler/overview-audio-manifest.json';
import { BOILER_OVERVIEW } from '@/data/boiler/overview';
import { BOILER_FIX } from '@/data/boiler/fix';
import { BOILER_PARTS } from '@/data/boiler/partNotes';
import { BOILER_PROVE } from '@/data/boiler/prove';
import provenanceJson from '@/data/boiler/provenance.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { getBoilerComponent } from '@/lib/boiler/knowledge';
import { getBoilerPresets } from '@/lib/boiler/presets';
import { BASELINE_BOILER_INPUT } from '@/lib/boiler/schema';
import { solveBoiler } from '@/lib/boiler/solver';
import { resultToBoiler3dState } from '@/lib/boiler/state3d';
import { universalChannelsToPhysicsAudio } from '@/lib/machine/acousticChannels';
import { BOILER_MACHINE_BLOCK } from '@/lib/machine/blocks/boilerBlock';
import { BOILER_MISSIONS } from '@/lib/missions/boiler';
import { buildBoilerSpatialTargets } from '@/lib/three/boilerSpatial';
import { BOILER_MODEL_ENTRY } from '@/lib/three/types';
import { BoilerWorkbench, type BoilerWorkbenchTab } from './BoilerWorkbench';

const KIND = { core: 'Pressure parts', hydraulic: 'Fire and water', instrumentation: 'Instruments and safety' } as const;
const CHIPS = ['Why does scale overheat the tubes?', 'What happens if the water runs low?', 'Where does the heat go?'];
const TABS: readonly BoilerWorkbenchTab[] = ['operate', 'heat', 'provenance'];

const BOILER_LAB = defineMachineLab({
  equipment: 'boiler',
  tag: 'B-101',
  title: 'Steam Boiler',
  loading: 'Lighting the boiler...',
  baseline: BASELINE_BOILER_INPUT,
  solve: solveBoiler,
  overview: BOILER_OVERVIEW,
  narration: overviewAudioManifestJson as GuideAudioManifest,
  catalog: BOILER_GUIDE,
  fix: BOILER_FIX,
  missions: BOILER_MISSIONS,
  model: BOILER_MODEL_ENTRY,
  stage: (r) => ({ boilerState: resultToBoiler3dState(r) }),
  frameAspect: 1.35,
  views: getBoilerPresets(),
  takesApart: { view: 'teardown', explode: 0.85 },
  targets: (explode) => buildBoilerSpatialTargets({ explode }),
  colors: [
    { id: 'realistic', label: 'Real' },
    { id: 'temperature', label: 'Metal temperature' },
  ],
  teardown: {
    title: 'Take apart',
    stages: [
      { maxProgress: 0.05, label: 'Assembled' },
      { maxProgress: 0.35, label: 'Stage 1: Casing off' },
      { maxProgress: 0.7, label: 'Stage 2: Tube wall forward' },
      { maxProgress: 1.0, label: 'Stage 3: Steam drum lifted' },
    ],
    presets: [
      { label: 'Closed', value: 0 },
      { label: 'Casing off', value: 0.35 },
      { label: 'All apart', value: 1.0 },
    ],
  },
  part: (id, r) => {
    const rec = getBoilerComponent(id, r);
    return rec && { ...rec, kind: KIND[rec.tier] };
  },
  noPart: {
    title: 'Steam boiler',
    hint: 'Tap a drum, the tube wall, the burner, the gauge glass or the relief valve to see what each one does and what it reads now.',
  },
  notes: BOILER_PARTS,
  prove: BOILER_PROVE,
  sound: (r) => universalChannelsToPhysicsAudio(BOILER_MACHINE_BLOCK.toAcousticChannels(r)),
  strip: (r) => {
    const { severity } = BOILER_MACHINE_BLOCK.evaluateFailures(r);
    return {
      tone: severity === 'normal' ? 'ok' : severity === 'caution' ? 'warning' : 'critical',
      label: severity === 'normal' ? 'In spec' : severity === 'caution' ? 'Caution' : r.trip ? 'Tripped' : 'Damage',
      readings: (
        <>
          <strong>{r.pressureBarG.toFixed(1)} bar</strong>
          <strong>{Math.round(r.steamKgH).toLocaleString('en-US')} kg/h</strong>
          <strong className="hidden 2xl:inline">steel {r.tubeMetalC.toFixed(0)} °C</strong>
        </>
      ),
    };
  },
  legend: (_r, o) => (
    <StageLegend items={[o.flowPath && { color: '#38bdf8', label: 'Water' }, o.flowPath && { color: '#fbbf24', label: 'Steam' }, o.heatPath && { color: '#fb923c', label: 'Hot gas' }]} />
  ),
  tabs: TABS,
  Workbench: BoilerWorkbench,
  sources: provenanceJson.entries,
  chips: {
    guide: CHIPS,
    lab: CHIPS,
    autopsy: ['Give me a hint without spoiling it', 'Which gauge should I read first?', 'What would a healthy boiler read here?'],
    quiz: ['Give me a hint without the answer', 'Show me the part this is about'],
  },
});

export function BoilerLabArena() {
  return <MachineLab spec={BOILER_LAB} />;
}
