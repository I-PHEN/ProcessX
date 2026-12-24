/** "Start with Gibbs" for T-101. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { BASELINE_INPUT, type DistillationInput, type DistillationResult } from '@/lib/distillation/schema';
import { solveDistillation as solve } from '@/lib/distillation/solver';
import { DISTILLATION_MACHINE_BLOCK } from '@/lib/machine/blocks/distillationBlock';

const READOUTS = {
  topPurity: { label: 'Benzene at top', unit: 'fraction_pct', read: (r) => r.xD },
  bottomPurity: { label: 'Toluene at bottom', unit: 'fraction_pct', read: (r) => 1 - r.xB },
  topC: { label: 'Top', unit: 'degC', read: (r) => r.TtopC },
  bottomC: { label: 'Bottom', unit: 'degC', read: (r) => r.TbotC },
  trayC: { label: 'This tray', unit: 'degC', read: (r) => r.stages[6]?.tempC ?? null },
  reboilerMW: { label: 'Reboiler heat', unit: 'MW', read: (r) => r.QrMW },
  flooding: { label: 'Of flood limit', unit: 'fraction_pct', read: (r) => r.hydraulics.maxJetFloodFrac },
} satisfies Record<string, ReadoutDef<DistillationResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<DistillationInput, DistillationResult, K>;

const B = BASELINE_INPUT;
const PATCH: Partial<DistillationInput> = { refluxRatio: 5.5 };
const say = (k: K, r: DistillationResult) => formatReadout<DistillationResult, K>(READOUTS, k, r).text;
const base = solve(B);

const STORY = 'distillation_overview';
const story: Script = {
  id: STORY,
  title: 'The column in two minutes',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job',
      title: 'Two liquids, one tower',
      audioKey: `${STORY}/stop_01_job`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [
        { at: 'condenser', readout: 'topPurity' },
        { at: 'reboiler', readout: 'bottomPurity' },
      ],
      inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `Benzene and toluene. Two clear liquids, mixed together. How do you unmix them? You can't filter it. You can't pick them apart. This tower does it with heat and gravity, and the benzene comes out the top ${say('topPurity', result)} pure. Let's see how.`,
    },
    {
      id: 'stop_02_inside',
      title: 'Up against down',
      audioKey: `${STORY}/stop_02_inside`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, heatPath: false, explode: 0.72 },
      viewMode: 'ghost',
      spotlights: [
        { phrase: 'a boiler', part: 'reboiler', name: 'Boiler' },
        { phrase: 'a cooler', part: 'condenser', name: 'Cooler' },
        { phrase: 'a stack of trays', part: 'tray_07', name: 'Trays' },
      ],
      buildNarration: () =>
        'Pull it open. At the bottom, a boiler. At the top, a cooler. In between, a stack of trays. Vapour fights its way up. Liquid falls back down. And on every single tray, the two of them meet.',
    },
    {
      id: 'stop_03_tray',
      title: 'The trade',
      audioKey: `${STORY}/stop_03_tray`,
      cameraPreset: 'trays',
      targetPartId: 'tray_07',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [
        { at: 'tray_07', readout: 'trayC' },
      ],
      buildNarration: ({ result }) =>
        `This is where it happens. Vapour bubbles through the liquid, and they trade. Benzene escapes upward. Toluene gets dragged down. Tray after tray, the same trade, until it is ${say('bottomC', result)} at the bottom and only ${say('topC', result)} at the top.`,
    },
    {
      id: 'stop_04_reflux',
      title: 'The lever',
      audioKey: `${STORY}/stop_04_reflux`,
      cameraPreset: 'overview',
      targetPartId: 'reflux_drum',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [
        { at: 'reflux_drum', readout: 'topPurity' },
        { at: 'reboiler', readout: 'reboilerMW' },
      ],
      buildNarration: ({ result }) =>
        `Here is the lever. Take some of that clean liquid from the top, and pour it back down. It's called reflux, and it washes the rising vapour. A little more, and the product gets purer. The price is heat: ${say('reboilerMW', result)} of it.`,
    },
    {
      id: 'stop_05_risk',
      title: 'Getting greedy',
      audioKey: `${STORY}/stop_05_risk`,
      cameraPreset: 'trays',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [{ at: 'tray_07', readout: 'flooding' }],
      buildNarration: ({ result }) =>
        `So if more is better, why not pour in a lot more? Because the trays have a limit, and this tower is already at ${say('flooding', result)} of it. Let's be greedy anyway. More than double the reflux. Purer product, or something worse? You call it.`,
    },
  ],
};

const FOLLOW = 'distillation_your_turn';
const followUp: Script = {
  id: FOLLOW,
  title: 'Your turn: too much reflux',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_trays',
      title: 'The tower drowns',
      audioKey: `${FOLLOW}/beat_01_trays`,
      cameraPreset: 'trays',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [
        { at: 'tray_07', readout: 'flooding' },
      ],
      inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `All that extra liquid has to be boiled again, so the heat jumps from ${say('reboilerMW', base)} to ${say('reboilerMW', result)}. Vapour comes roaring up the tower. The trays can't drain against it. They hit ${say('flooding', result)} of their limit. The column is flooding.`,
    },
    {
      id: 'beat_02_purity',
      title: 'The price of greed',
      audioKey: `${FOLLOW}/beat_02_purity`,
      cameraPreset: 'overview',
      targetPartId: 'reflux_drum',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [{ at: 'reflux_drum', readout: 'topPurity' }],
      buildNarration: ({ result }) =>
        `Now look at the top product. It was ${say('topPurity', base)} pure. You wanted better. You got ${say('topPurity', result)}. The vapour is dragging liquid up with it and undoing the work the trays did. Twice the heat, for a worse product.`,
    },
    {
      id: 'beat_03_back',
      title: 'Know when to stop',
      audioKey: `${FOLLOW}/beat_03_back`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [
        { at: 'condenser', readout: 'topPurity' },
        { at: 'reboiler', readout: 'reboilerMW' },
      ],
      buildNarration: () =>
        "That's the trap in this machine. The thing that helped you a moment ago is the thing that sank you. More reflux works, right up until it drowns the trays. Good operators know when to stop. Put it back, and let the tower breathe.",
    },
  ],
};

export const DISTILLATION_OVERVIEW: LabOverview<DistillationInput, DistillationResult, K> = {
  slug: 'distillation',
  tag: 'T-101',
  name: 'column',
  invite: {
    heading: 'How do you unmix two clear liquids?',
    blurb: 'Gibbs opens the tower and shows you the trade that does it. Then you get greedy, and find out what it costs.',
  },
  baseline: B,
  solve,
  evaluateFailures: DISTILLATION_MACHINE_BLOCK.evaluateFailures,
  readouts: READOUTS,
  story,
  followUp,
  claims: {
    stop_01_job: [
      { says: 'Benzene is the more volatile', holds: ({ result: r }) => r.alpha > 1, shows: ({ result: r }) => `relative volatility ${r.alpha.toFixed(2)}` },
      { says: 'Benzene leaves the top, toluene the bottom', holds: ({ result: r }) => r.xD > 0.9 && r.xB < 0.1, shows: ({ result: r }) => `xD ${r.xD.toFixed(3)}, xB ${r.xB.toFixed(3)}` },
    ],
    stop_02_inside: [
      { says: 'Every extra tray separates more', holds: ({ base: b }) => solve({ ...B, stages: B.stages + 2, feedStage: B.feedStage + 1 }).xD > b.xD, shows: ({ base: b }) => `two more: ${solve({ ...B, stages: B.stages + 2, feedStage: B.feedStage + 1 }).xD.toFixed(4)} vs ${b.xD.toFixed(4)}` },
      { says: 'The reboiler adds heat and the condenser removes it', holds: ({ result: r }) => r.QrMW > 0 && r.QcMW > 0, shows: ({ result: r }) => `${r.QrMW.toFixed(2)} / ${r.QcMW.toFixed(2)} MW` },
    ],
    stop_03_tray: [
      { says: 'Hottest at the bottom, coolest at the top', holds: ({ result: r }) => r.TbotC > r.TtopC + 20, shows: ({ result: r }) => `${r.TbotC.toFixed(1)} / ${r.TtopC.toFixed(1)} °C` },
    ],
    stop_04_reflux: [
      { says: 'More reflux is purer and costs more heat', holds: ({ base: b }) => { const m = solve({ ...B, refluxRatio: B.refluxRatio * 1.2 }); return m.xD > b.xD && m.QrMW > b.QrMW; }, shows: ({ base: b }) => { const m = solve({ ...B, refluxRatio: B.refluxRatio * 1.2 }); return `xD ${m.xD.toFixed(3)} vs ${b.xD.toFixed(3)}, ${m.QrMW.toFixed(2)} vs ${b.QrMW.toFixed(2)} MW`; } },
    ],
    stop_05_risk: [
      { says: 'It is not flooding now', holds: ({ result: r }) => r.hydraulics.regime === 'normal', shows: ({ result: r }) => r.hydraulics.regime },
      { says: 'The challenge more than doubles the reflux', holds: () => PATCH.refluxRatio! > 2 * B.refluxRatio, shows: () => `${B.refluxRatio} to ${PATCH.refluxRatio}` },
    ],
    beat_01_trays: [
      { says: 'The column is flooding', holds: ({ result: r }) => r.hydraulics.regime === 'flooding' && r.hydraulics.maxJetFloodFrac > 1, shows: ({ result: r }) => `${r.hydraulics.regime} ${r.hydraulics.maxJetFloodFrac.toFixed(2)}` },
      { says: 'Far more vapour rises', holds: ({ result: r, base: b }) => r.V > 1.5 * b.V, shows: ({ result: r, base: b }) => `${r.V.toFixed(0)} vs ${b.V.toFixed(0)} kmol/h` },
    ],
    beat_02_purity: [
      { says: 'The top product gets worse', holds: ({ result: r, base: b }) => r.xD < b.xD - 0.1, shows: ({ result: r }) => r.xD.toFixed(3) },
      { says: 'The reboiler uses about twice the heat', holds: ({ result: r, base: b }) => Math.abs(r.QrMW / b.QrMW - 2) < 0.15, shows: ({ result: r, base: b }) => `${(r.QrMW / b.QrMW).toFixed(2)}x` },
    ],
    beat_03_back: [
      { says: 'A smaller increase still helps', holds: ({ base: b }) => solve({ ...B, refluxRatio: 3.5 }).xD > b.xD, shows: () => `xD at 3.5: ${solve({ ...B, refluxRatio: 3.5 }).xD.toFixed(3)}` },
    ],
  },
  challenge: {
    prompt: 'The reflux is more than doubled. What happens in the column?',
    detail: 'Call all three, then raise it and watch.',
    runLabel: 'Lock in and raise the reflux',
    patch: PATCH,
    predictions: [
      { id: 'purer', prompt: 'The top product gets purer', readout: 'topPurity', happened: (b, a) => a.xD > b.xD },
      { id: 'floods', prompt: 'The trays flood', readout: 'flooding', happened: (_, a) => a.hydraulics.regime === 'flooding' },
      { id: 'more_heat', prompt: 'The reboiler uses more heat', readout: 'reboilerMW', happened: (b, a) => a.QrMW > b.QrMW },
    ],
    restoreLabel: 'Put the reflux back',
    restoredText: 'The trays have drained and the top product is back on purity. The chapters in Learn go deeper on every part.',
  },
};
