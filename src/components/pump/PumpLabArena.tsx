'use client';

import { defineMachineLab, MachineLab, type PartAction, StageLegend } from '@/components/arena/MachineLab';
import { PUMP_GUIDE } from '@/data/pump/guide';
import overviewAudioManifestJson from '@/data/pump/overview-audio-manifest.json';
import { PUMP_OVERVIEW } from '@/data/pump/overview';
import { PUMP_FIX } from '@/data/pump/fix';
import { PUMP_PARTS } from '@/data/pump/partNotes';
import { PUMP_PROVE } from '@/data/pump/prove';
import provenanceCatalogJson from '@/data/pump/provenance.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { pumpResultToAudioParams } from '@/lib/audio/physicsAudioParams';
import { pumpInSpec, PUMP_SPEC_MIN_FLOW, PUMP_SPEC_MIN_NPSH_RATIO } from '@/lib/pump/compare';
import { getPumpComponentRecord, resultToPump3dState } from '@/lib/pump/knowledge';
import { PUMP_TELEMETRY_LABELS } from '@/lib/pump/partLabels';
import { getPumpPresets } from '@/lib/pump/presets';
import { samplePumpProbe } from '@/lib/pump/probe';
import { BASELINE_PUMP_INPUT, onSpare, type PumpAutopsyCatalog, type PumpInput, type PumpResult } from '@/lib/pump/schema';
import { solvePump } from '@/lib/pump/solver';
import { C } from '@/lib/design/tokens';
import { PUMP_MISSIONS } from '@/lib/missions/catalog';
import { buildPumpSpatialTargets } from '@/lib/three/pumpSpatial';
import { PUMP_MODEL_ENTRY } from '@/lib/three/types';
import { PUMP_REGION_LABEL, PumpWorkbench, type PumpWorkbenchTab } from './PumpWorkbench';

function pumpStatus(r: PumpResult): { label: string; tone: 'ok' | 'warning' | 'critical' } {
  if (r.region === 'deadhead' || r.region === 'no_flow') return { label: PUMP_REGION_LABEL[r.region], tone: 'critical' };
  if (r.cavitation === 'cavitating' || r.cavitation === 'breakdown') return { label: 'Cavitating', tone: 'critical' };
  if (r.inputs.reverseRotation) return { label: 'Running backwards', tone: 'critical' };
  if (pumpInSpec(r)) return { label: 'In spec', tone: 'ok' };
  return { label: r.flowM3h < PUMP_SPEC_MIN_FLOW ? 'Feed short' : 'Off spec', tone: 'warning' };
}

const KIND = { core: 'Pump and drive', hydraulic: 'Piping and valves', instrumentation: 'Instruments' } as const;
const TABS: readonly PumpWorkbenchTab[] = ['operate', 'curves', 'energy', 'provenance'];
const num = (v: string | number | boolean) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));

/** Tap a valve to work it, or a pump to choose which one runs. */
function pumpActions(partId: string, i: PumpInput): PartAction<PumpInput>[] {
  const valve = (key: 'valveOpeningPct' | 'suctionValveOpeningPct', steps: Array<[string, number]>) =>
    steps.map(([label, pct]) => ({ label, patch: { [key]: pct }, on: i[key] === pct }));
  if (partId === 'fv100') return valve('valveOpeningPct', [['Shut it', 0], ['As designed', BASELINE_PUMP_INPUT.valveOpeningPct], ['Open it fully', 100]]);
  // The model needs a trickle: a gate valve is never tested fully shut on a running pump.
  if (partId === 'hv101') return valve('suctionValveOpeningPct', [['Nearly shut', 2], ['Half open', 50], ['Open it fully', 100]]);
  if (partId === 'casing' || partId === 'impeller' || partId === 'motor' || partId === 'p100b') {
    return [
      { label: 'Run pump A', patch: { pumpsRunning: 1, dutyPump: 'A' }, on: i.pumpsRunning === 1 && !onSpare(i) },
      { label: 'Run the spare', patch: { pumpsRunning: 1, dutyPump: 'B' }, on: onSpare(i) },
      { label: 'Run both', patch: { pumpsRunning: 2 }, on: i.pumpsRunning === 2 },
    ];
  }
  return [];
}

const PUMP_LAB = defineMachineLab({
  equipment: 'pump',
  tag: 'P-100',
  title: 'Centrifugal Pump',
  loading: 'Warming up the pump...',
  baseline: BASELINE_PUMP_INPUT,
  solve: solvePump,
  overview: PUMP_OVERVIEW,
  narration: overviewAudioManifestJson as GuideAudioManifest,
  catalog: PUMP_GUIDE,
  fix: PUMP_FIX,
  missions: PUMP_MISSIONS,
  model: PUMP_MODEL_ENTRY,
  stage: (r) => ({ pumpState: resultToPump3dState(r) }),
  frameAspect: 1.9,
  views: getPumpPresets(),
  targets: (explode) => buildPumpSpatialTargets({ explode }),
  colors: [
    { id: 'realistic', label: 'Real' },
    { id: 'pressure', label: 'Pressure' },
    { id: 'npsh', label: 'NPSH' },
  ],
  teardown: {
    title: 'Take apart',
    stages: [
      { maxProgress: 0.05, label: 'Assembled' },
      { maxProgress: 0.35, label: 'Stage 1: Coupling guard off' },
      { maxProgress: 0.7, label: 'Stage 2: Motor and rotor pulled back' },
      { maxProgress: 1.0, label: 'Stage 3: Impeller lifted out' },
    ],
    presets: [
      { label: 'Closed', value: 0 },
      { label: 'Rotor out', value: 0.7 },
      { label: 'All apart', value: 1.0 },
    ],
  },
  part: (id, r) => {
    const rec = getPumpComponentRecord(id, r);
    return (
      rec && {
        ...rec,
        kind: KIND[rec.tier],
        live: Object.entries(rec.liveValues).map(([k, v]) => ({ label: PUMP_TELEMETRY_LABELS[k] ?? k, value: num(v) })),
      }
    );
  },
  noPart: {
    title: 'Feed pump',
    hint: 'Tap the volute, the impeller, the strainer, a valve or a gauge to see what each one does and what it reads now.',
  },
  partActions: pumpActions,
  notes: PUMP_PARTS,
  prove: PUMP_PROVE,
  probe: { sample: samplePumpProbe, hint: 'Click anywhere on the pump to drop a probe: the tank, the suction line, the impeller, the valves.' },
  sound: pumpResultToAudioParams,
  strip: (r) => ({
    ...pumpStatus(r),
    readings: (
      <>
        <span>
          <i className="italic">Q</i>{' '}
          <strong style={{ color: r.flowM3h >= PUMP_SPEC_MIN_FLOW ? C.textPrimary : C.statusWarning }}>{r.flowM3h.toFixed(1)} m³/h</strong>
        </span>
        <span>
          <i className="italic">H</i> <strong>{r.headM.toFixed(1)} m</strong>
        </span>
        <span className="hidden 2xl:inline">
          NPSH <strong style={{ color: r.npshMarginRatio >= PUMP_SPEC_MIN_NPSH_RATIO ? C.textPrimary : C.statusError }}>{r.npshMarginRatio.toFixed(2)}×</strong>
        </span>
        <strong className="hidden 2xl:inline">{r.electricalPowerKW.toFixed(2)} kW</strong>
      </>
    ),
  }),
  legend: (r, o) => {
    const { cavitationIntensity, gasVolPct } = resultToPump3dState(r);
    return (
      o.flowPath && (
        <StageLegend
          items={[
            { color: '#38bdf8', label: 'Liquid flow' },
            cavitationIntensity > 0.05 && { color: '#ffffff', label: 'Vapour bubbles' },
            gasVolPct > 0.5 && { color: '#cbd5e1', label: 'Entrained gas' },
          ]}
        />
      )
    );
  },
  tabs: TABS,
  Workbench: ({ highlighted, ...c }) => <PumpWorkbench {...c} aiHighlightedFields={highlighted} />,
  sources: provenanceCatalogJson.entries,
  chips: {
    guide: ['Why does the volute make pressure?', 'Show me where it could cavitate', 'Pause and explain this step'],
    lab: ['Why does throttling waste energy?', 'Show me where it could cavitate', 'What are the affinity laws?'],
    autopsy: ['Give me a hint without spoiling it', 'Which gauge should I read first?', 'Compare with the healthy pump'],
    quiz: ['Give me a hint without the answer', 'Show me this on the curves'],
  },
});

export function PumpLabArena() {
  return <MachineLab spec={PUMP_LAB} />;
}
