'use client';

import { FLOW_COLORS, heatColor } from '@/lib/three/flowLines';
import { defineMachineLab, MachineLab, StageLegend } from '@/components/arena/MachineLab';
import { FLASH_GUIDE } from '@/data/flash/guide';
import overviewAudioManifestJson from '@/data/flash/overview-audio-manifest.json';
import { FLASH_OVERVIEW } from '@/data/flash/overview';
import { FLASH_FIX } from '@/data/flash/fix';
import { FLASH_PARTS } from '@/data/flash/partNotes';
import { FLASH_PROVE } from '@/data/flash/prove';
import provenanceCatalogJson from '@/data/flash/provenance.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { flashStatusBadge, FLASH_SPEC } from '@/lib/flash/compare';
import { getFlashComponentRecord, resultToFlash3dState } from '@/lib/flash/knowledge';
import { FLASH_TELEMETRY_LABELS } from '@/lib/flash/partLabels';
import { getFlashPresets } from '@/lib/flash/presets';
import { sampleFlashProbe } from '@/lib/flash/probe';
import { BASELINE_FLASH_INPUT, type FlashAutopsyCatalog } from '@/lib/flash/schema';
import { solveFlash } from '@/lib/flash/solver';
import { universalChannelsToPhysicsAudio } from '@/lib/machine/acousticChannels';
import { FLASH_MACHINE_BLOCK } from '@/lib/machine/blocks/flashBlock';
import { C } from '@/lib/design/tokens';
import { FLASH_MISSIONS } from '@/lib/missions/catalog';
import { buildFlashSpatialTargets } from '@/lib/three/flashSpatial';
import { FLASH_MODEL_ENTRY } from '@/lib/three/types';
import { FlashWorkbench, type FlashWorkbenchTab } from './FlashWorkbench';

const KIND = { core: 'Drum and internals', hydraulic: 'Piping and valves', instrumentation: 'Instruments' } as const;
const TABS: readonly FlashWorkbenchTab[] = ['operate', 'flash', 'separation', 'provenance'];
const num = (v: string | number | boolean) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));

const FLASH_LAB = defineMachineLab({
  equipment: 'flash-drum',
  tag: 'V-102',
  title: 'Vacuum Flash Drum',
  loading: 'Pulling the vacuum...',
  baseline: BASELINE_FLASH_INPUT,
  solve: solveFlash,
  overview: FLASH_OVERVIEW,
  narration: overviewAudioManifestJson as GuideAudioManifest,
  catalog: FLASH_GUIDE,
  fix: FLASH_FIX,
  missions: FLASH_MISSIONS,
  model: FLASH_MODEL_ENTRY,
  stage: (r) => ({ flashState: resultToFlash3dState(r) }),
  frameAspect: 1.05,
  views: getFlashPresets(),
  targets: (explode) => buildFlashSpatialTargets({ explode }),
  colors: [
    { id: 'realistic', label: 'Real' },
    { id: 'load', label: 'Vapour load' },
  ],
  teardown: {
    title: 'Open up',
    stages: [
      { maxProgress: 0.05, label: 'Closed' },
      { maxProgress: 0.35, label: 'Stage 1: Top head off' },
      { maxProgress: 0.7, label: 'Stage 2: Mesh pad lifted out' },
      { maxProgress: 1.0, label: 'Stage 3: Vane inlet pulled from N1' },
    ],
    presets: [
      { label: 'Closed', value: 0 },
      { label: 'Pad out', value: 0.7 },
      { label: 'All out', value: 1.0 },
    ],
  },
  part: (id, r) => {
    const rec = getFlashComponentRecord(id, r);
    return (
      rec && {
        ...rec,
        kind: KIND[rec.tier],
        live: Object.entries(rec.liveValues).map(([k, v]) => ({ label: FLASH_TELEMETRY_LABELS[k] ?? k, value: num(v) })),
      }
    );
  },
  noPart: {
    title: 'Vacuum flash drum',
    hint: 'Tap the drum, the mesh pad, the vane inlet, a valve or the level gauge to see what each one does and what it reads now.',
  },
  notes: FLASH_PARTS,
  prove: FLASH_PROVE,
  probe: { sample: sampleFlashProbe, hint: 'Click anywhere on the drum to drop a probe: the liquid, the vapour space, the mesh pad, the skirt, the valves.' },
  sound: (r) => universalChannelsToPhysicsAudio(FLASH_MACHINE_BLOCK.toAcousticChannels(r)),
  strip: (r) => ({
    ...flashStatusBadge(r),
    readings: (
      <>
        <span>
          <i className="italic">P</i>{' '}
          <strong style={{ color: r.inputs.vacuumOn ? C.textPrimary : C.statusError }}>{r.actualPressureBar.toFixed(3)} bar</strong>
        </span>
        <span>
          <i className="italic">T</i> <strong>{r.core.tempC.toFixed(1)} °C</strong>
        </span>
        <span className="hidden 2xl:inline">
          PO to column{' '}
          <strong style={{ color: r.poToColumnKgH <= FLASH_SPEC.maxPoToColumnKgH ? C.textPrimary : C.statusWarning }}>{Math.round(r.poToColumnKgH)} kg/h</strong>
        </span>
        <span className="hidden 2xl:inline">
          Load <strong style={{ color: r.loadFrac <= FLASH_SPEC.maxLoadFrac ? C.textPrimary : C.statusError }}>{(r.loadFrac * 100).toFixed(0)}%</strong>
        </span>
      </>
    ),
  }),
  legend: (r, o) => {
    const { flashing, entrainedKgH } = resultToFlash3dState(r);
    return (
      o.flowPath && (
        <StageLegend
          items={[
            { color: heatColor(r.inputs.feedTempC), label: 'Feed' },
            { color: FLOW_COLORS.liquid, label: 'Liquid' },
            flashing && { color: FLOW_COLORS.vapour, label: 'Vapour' },
            entrainedKgH > 0.5 && { color: '#0ea5e9', label: 'Droplets' },
          ]}
        />
      )
    );
  },
  tabs: TABS,
  Workbench: ({ highlighted, ...c }) => <FlashWorkbench {...c} aiHighlightedFields={highlighted} />,
  sources: provenanceCatalogJson.entries,
  chips: {
    guide: ['Why does the drum cool as it flashes?', 'What does the mesh pad catch?', 'Pause and explain this step'],
    lab: ['Why is the drum colder than its feed?', 'Why not just heat the feed more?', 'What does the mesh pad do?'],
    autopsy: ['Give me a hint without spoiling it', 'Which instrument should I read first?', 'Compare with the healthy drum'],
    quiz: ['Give me a hint without the answer', 'Show me this on the flash curve'],
  },
});

export function FlashLabArena() {
  return <MachineLab spec={FLASH_LAB} />;
}
