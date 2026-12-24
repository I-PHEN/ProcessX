/** "Start with Gibbs" for D-101. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { BASELINE_DECANTER_INPUT, type DecanterInput, type DecanterResult } from '@/lib/decanter/schema';
import { D101, DECANTER_SPEC, solveDecanter as solve } from '@/lib/decanter/solver';
import { DECANTER_MACHINE_BLOCK } from '@/lib/machine/blocks/decanterBlock';

const READOUTS = {
  feed: { label: 'Feed', unit: 'm3_h', read: (r) => r.inputs.feedFlowM3h },
  glycerolInFuel: { label: 'Glycerol in the fuel', unit: 'pct', read: (r) => r.glycerolInBiodieselPct },
  fallSpeed: { label: 'A typical drop falls', unit: 'mm_s', read: (r) => r.medianSettleMmS },
  settleTime: { label: 'Time to settle', unit: 'min', read: (r) => r.residenceLightMin },
  gauge: { label: 'Gauge', unit: 'pct', read: (r) => r.interfacePct },
  cloud: { label: 'Cloudy strip', unit: 'cm', read: (r) => r.bandM * 100 },
  room: { label: 'Room left', unit: 'cm', read: (r) => r.clearLightM * 100 },
  fuelOut: { label: 'Fuel out', unit: 'm3_h', read: (r) => r.streams.light.volM3h },
} satisfies Record<string, ReadoutDef<DecanterResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<DecanterInput, DecanterResult, K>;

const B = BASELINE_DECANTER_INPUT;
/** Enough soap to float the emulsion band up to the weir; a third of it is survivable. */
const PATCH: Partial<DecanterInput> = { soapPpm: 6000 };
const say = (k: K, r: DecanterResult) => formatReadout<DecanterResult, K>(READOUTS, k, r).text;
const base = solve(B);

const STORY = 'decanter_overview';
const story: Script = {
  id: STORY,
  title: 'The decanter in two minutes',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job',
      title: 'The machine that does nothing',
      audioKey: `${STORY}/stop_01_job`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'inlet_diverter', readout: 'feed' },
        { at: 'biodiesel_outlet', readout: 'glycerolInFuel' },
      ],
      inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `Two liquids arrive, shaken up like salad dressing. One is fuel. The other is glycerol, and it clogs engines. Now look around. Nothing in this tank spins. Nothing heats. Nothing filters. Yet the fuel leaves with just ${say('glycerolInFuel', result)} glycerol in it. So what is doing the work?`,
    },
    {
      id: 'stop_02_inside',
      title: 'Under the lid',
      audioKey: `${STORY}/stop_02_inside`,
      cameraPreset: 'teardown',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, explode: 0.85 },
      viewMode: 'ghost',
      spotlights: [
        { phrase: 'The diverter', part: 'inlet_diverter', name: 'Diverter' },
        { phrase: 'The plates', part: 'plate_pack', name: 'Plates' },
        { phrase: 'The weir', part: 'weir', name: 'Weir' },
      ],
      buildNarration: ({ result }) =>
        `Lift the lid, and there is hardly anything here. The diverter calms the feed. The plates catch falling drops. The weir lets only the top layer out. And the real machine? Gravity, and patience. ${say('settleTime', result)} of it.`,
    },
    {
      id: 'stop_03_plates',
      title: 'A shorter fall',
      audioKey: `${STORY}/stop_03_plates`,
      cameraPreset: 'plates',
      targetPartId: 'plate_pack',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [{ at: 'plate_pack', readout: 'fallSpeed' }],
      buildNarration: () =>
        'Glycerol is heavier, so its drops sink. Slowly. The finest ones would never reach the bottom in time. So the plates bring the bottom to them. A drop falls a few centimetres, lands, joins the others and slides away. Block these plates, and the fuel fails its limit.',
    },
    {
      id: 'stop_04_line',
      title: 'The line that matters',
      audioKey: `${STORY}/stop_04_line`,
      cameraPreset: 'interface',
      targetPartId: 'emulsion_band',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'emulsion_band', readout: 'cloud' },
        { at: 'emulsion_band', readout: 'gauge' },
      ],
      buildNarration: ({ result }) =>
        `Fuel on top. Glycerol below. A gauge watches the line between them, and one valve holds it at ${say('gauge', result)} of the height. Now look closer. See that cloudy strip? Those drops have landed, but they haven't merged. It is ${say('cloud', result)} thick. Remember it.`,
    },
    {
      id: 'stop_05_risk',
      title: 'What beats patience?',
      audioKey: `${STORY}/stop_05_risk`,
      cameraPreset: 'weir',
      targetPartId: 'weir',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [{ at: 'weir', readout: 'room' }],
      buildNarration: ({ result }) =>
        `So how do you beat a tank with no moving parts? With soap. A little water in the oil upstream is enough to make it. Soap wraps each drop, and wrapped drops won't merge. The cloudy strip has ${say('room', result)} to go before it reaches this weir. The gauge is on watch. Let the soap in. You call it.`,
    },
  ],
};

const FOLLOW = 'decanter_your_turn';
const followUp: Script = {
  id: FOLLOW,
  title: 'Your turn: soap in the feed',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_cloud',
      title: 'The cloud rises',
      audioKey: `${FOLLOW}/beat_01_cloud`,
      cameraPreset: 'interface',
      targetPartId: 'emulsion_band',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'emulsion_band', readout: 'cloud' },
        { at: 'emulsion_band', readout: 'gauge' },
      ],
      inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `The soap is in. Watch the strip. Drops land on top of drops, and they hardly merge at all. It was ${say('cloud', base)} thick. Now it is ${say('cloud', result)}. And the gauge? ${say('gauge', result)}. Exactly what it said before.`,
    },
    {
      id: 'beat_02_over',
      title: 'Over the edge',
      audioKey: `${FOLLOW}/beat_02_over`,
      cameraPreset: 'weir',
      targetPartId: 'weir',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'weir', readout: 'glycerolInFuel' },
        { at: 'biodiesel_outlet', readout: 'fuelOut' },
      ],
      buildNarration: ({ result }) =>
        `The cloud reaches the weir, and the weir can't tell fuel from cloud. Over it goes. Glycerol in the fuel jumps from ${say('glycerolInFuel', base)} to ${say('glycerolInFuel', result)}. And it keeps flowing, ${say('fuelOut', result)} of it, straight into the product tank.`,
    },
    {
      id: 'beat_03_dial',
      title: 'The dial that told the truth',
      audioKey: `${FOLLOW}/beat_03_dial`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, explode: 0 },
      labels: [
        { at: 'lt101', readout: 'gauge' },
        { at: 'biodiesel_outlet', readout: 'glycerolInFuel' },
      ],
      buildNarration: () =>
        "Here is the twist. The feed is steady. The temperature is steady. The gauge is steady, and it isn't even wrong. It shows where the liquids meet, not how badly they are parting. The dials said fine while the fuel was ruined. So take a sample, and look at it. Now put it back.",
    },
  ],
};

export const DECANTER_OVERVIEW: LabOverview<DecanterInput, DecanterResult, K> = {
  slug: 'decanter',
  tag: 'D-101',
  name: 'decanter',
  invite: {
    heading: 'The gauge can be right, and the fuel still ruined.',
    blurb: 'Gibbs opens a machine with no moving parts. Then you let one thing in, and call what happens.',
  },
  baseline: B,
  solve,
  evaluateFailures: DECANTER_MACHINE_BLOCK.evaluateFailures,
  readouts: READOUTS,
  story,
  followUp,
  claims: {
    stop_01_job: [
      { says: 'The fuel leaves far cleaner than the feed, and on spec', holds: ({ result: r }) => r.regime === 'separating' && r.glycerolInBiodieselPct < r.inputs.glycerolVolPct / 50, shows: ({ result: r }) => `${r.glycerolInBiodieselPct.toFixed(3)} % from ${r.inputs.glycerolVolPct} %` },
      { says: 'Nothing spins or heats: no shaft, power or heat goes in', holds: () => DECANTER_MACHINE_BLOCK.ports.every((p) => p.kind === 'material'), shows: () => DECANTER_MACHINE_BLOCK.ports.map((p) => p.kind).join(', ') },
    ],
    stop_02_inside: [
      { says: 'The weir takes only the top layer: the cloud stays below it', holds: ({ result: r }) => r.emulsionToLight === 0, shows: ({ result: r }) => `${(r.clearLightM * 100).toFixed(0)} cm clear` },
      { says: 'Patience does the work: hurry the flow and it fails', holds: () => solve({ ...B, feedFlowM3h: 9 }).regime !== 'separating', shows: () => solve({ ...B, feedFlowM3h: 9 }).regime },
    ],
    stop_03_plates: [
      { says: 'Glycerol is heavier', holds: ({ result: r }) => r.props.rhoHeavyKgM3 > r.props.rhoLightKgM3, shows: ({ result: r }) => `${r.props.rhoHeavyKgM3.toFixed(0)} vs ${r.props.rhoLightKgM3.toFixed(0)} kg/m³` },
      { says: 'With plates a drop falls a few centimetres, not half a tank', holds: ({ result: r }) => D101.plateGapM <= 0.05 && r.clearLightM > 10 * D101.plateGapM, shows: ({ result: r }) => `${D101.plateGapM} vs ${r.clearLightM.toFixed(2)} m` },
      { says: 'Block the plates and the fuel fails its limit', holds: () => solve({ ...B, plateFoulingPct: 100 }).glycerolInBiodieselPct > DECANTER_SPEC.maxGlycerolInBiodieselPct, shows: () => `${solve({ ...B, plateFoulingPct: 100 }).glycerolInBiodieselPct.toFixed(2)} %` },
    ],
    stop_04_line: [
      { says: 'One valve holds the line at its set point', holds: ({ result: r }) => r.interfacePct === r.inputs.interfaceSetPct && r.valveOpeningPct > 0 && r.valveOpeningPct < 100, shows: ({ result: r }) => `${r.interfacePct} %, valve ${r.valveOpeningPct.toFixed(0)} %` },
      { says: 'The strip is thin', holds: ({ result: r }) => r.bandM < 0.05, shows: ({ result: r }) => `${(r.bandM * 100).toFixed(1)} cm` },
    ],
    stop_05_risk: [
      { says: 'Soap slows merging, so the strip grows', holds: ({ base: b }) => solve({ ...B, soapPpm: 2000 }).bandM > 2 * b.bandM, shows: ({ base: b }) => `${solve({ ...B, soapPpm: 2000 }).bandM.toFixed(3)} vs ${b.bandM.toFixed(3)} m` },
      { says: 'It is well clear of the weir now', holds: ({ result: r }) => r.clearLightM > 0.4, shows: ({ result: r }) => `${r.clearLightM.toFixed(2)} m` },
    ],
    beat_01_cloud: [
      { says: 'The strip is many times thicker', holds: ({ result: r, base: b }) => r.bandM > 10 * b.bandM, shows: ({ result: r, base: b }) => `${r.bandM.toFixed(2)} vs ${b.bandM.toFixed(3)} m` },
      { says: 'The gauge reads exactly the same', holds: ({ result: r, base: b }) => r.interfacePct === b.interfacePct, shows: ({ result: r, base: b }) => `${r.interfacePct} vs ${b.interfacePct} %` },
    ],
    beat_02_over: [
      { says: 'The cloud goes over the weir', holds: ({ result: r }) => r.regime === 'emulsion_carryover' && r.emulsionToLight > 0.1, shows: ({ result: r }) => `${r.regime}, ${(r.emulsionToLight * 100).toFixed(0)} %` },
      { says: 'The fuel is far past its limit and still flowing', holds: ({ result: r, base: b }) => r.glycerolInBiodieselPct > 5 * DECANTER_SPEC.maxGlycerolInBiodieselPct && r.streams.light.volM3h >= b.streams.light.volM3h, shows: ({ result: r }) => `${r.glycerolInBiodieselPct.toFixed(2)} %, ${r.streams.light.volM3h.toFixed(2)} m³/h` },
    ],
    beat_03_dial: [
      { says: 'Feed, temperature and gauge are all unchanged', holds: ({ result: r, base: b }) => r.inputs.feedFlowM3h === b.inputs.feedFlowM3h && r.inputs.tempC === b.inputs.tempC && r.interfacePct === b.interfacePct, shows: ({ result: r }) => `${r.inputs.feedFlowM3h} m³/h, ${r.inputs.tempC} °C, ${r.interfacePct} %` },
      { says: 'The fuel is ruined', holds: ({ result: r }) => DECANTER_MACHINE_BLOCK.evaluateFailures(r).severity === 'damage', shows: ({ result: r }) => DECANTER_MACHINE_BLOCK.evaluateFailures(r).summary },
    ],
  },
  challenge: {
    prompt: 'Soap gets into the feed. What happens at the decanter?',
    detail: 'Call all three, then let the soap in and watch.',
    runLabel: 'Lock in and add the soap',
    patch: PATCH,
    predictions: [
      { id: 'fuel_fails', prompt: 'The fuel fails its glycerol limit', readout: 'glycerolInFuel', happened: (_, a) => a.glycerolInBiodieselPct > DECANTER_SPEC.maxGlycerolInBiodieselPct },
      { id: 'gauge_moves', prompt: 'The gauge moves', readout: 'gauge', happened: (b, a) => Math.abs(a.interfacePct - b.interfacePct) > 0.5 },
      { id: 'fuel_stops', prompt: 'The fuel stops flowing', readout: 'fuelOut', happened: (_, a) => a.streams.light.volM3h < 0.1 },
    ],
    restoreLabel: 'Clear the soap',
    restoredText: 'The drops are merging again and the cloudy strip is thin. Break it another way from the Workbench, or test yourself in Prove.',
  },
};
