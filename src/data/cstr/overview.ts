/** "Start with Gibbs" for R-100. Every number is a live readout; every claim is checked by validate:overviews. */
import type { LabOverview, OverviewScript } from '@/lib/arena/labOverview';
import { formatReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import { BASELINE_CSTR_INPUT, type CstrInput, type CstrResult } from '@/lib/cstr/schema';
import { solveCstrSteadyState as solve } from '@/lib/cstr/solver';
import { CSTR_MACHINE_BLOCK } from '@/lib/machine/blocks/cstrBlock';

const READOUTS = {
  conversion: { label: 'Conversion', unit: 'fraction_pct', read: (r) => r.conversion },
  tempC: { label: 'Reactor', unit: 'degC', read: (r) => r.tempC },
  boilsAtC: { label: 'Boils at', unit: 'degC', read: (r) => r.safety.bubblePointC },
  heatMadeKW: { label: 'Heat made', unit: 'kW', read: (r) => r.qGenKW },
  jacketKW: { label: 'Jacket removes', unit: 'kW', read: (r) => r.qJacketKW },
  residenceS: { label: 'Time in tank', unit: 's', read: (r) => r.residenceTimeSec },
  blendS: { label: 'Blend time', unit: 's', read: (r) => r.mixing.blendTime95Sec },
  pressureBar: { label: 'Pressure', unit: 'bar', read: (r) => r.safety.vesselPressureBar },
} satisfies Record<string, ReadoutDef<CstrResult>>;
type K = keyof typeof READOUTS;
type Script = OverviewScript<CstrInput, CstrResult, K>;

const B = BASELINE_CSTR_INPUT;
const PATCH: Partial<CstrInput> = { coolantFlowKgS: 0.45 };
const say = (k: K, r: CstrResult) => formatReadout<CstrResult, K>(READOUTS, k, r).text;
const base = solve(B);

const STORY = 'cstr_overview';
const story: Script = {
  id: STORY,
  title: 'The reactor in two minutes',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job',
      title: 'A tank trying to boil itself',
      audioKey: `${STORY}/stop_01_job`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [{ at: 'vessel_shell', readout: 'conversion' }],
      inputPatch: { ...B },
      buildNarration: ({ result }) =>
        `This tank is trying to boil itself. Inside, propylene oxide meets water and becomes glycol, and every second of it gives off heat. Right now ${say('conversion', result)} of the propylene oxide is reacting, and everything looks calm. So what is keeping it calm? Let's open it up.`,
    },
    {
      id: 'stop_02_inside',
      title: 'Four guards',
      audioKey: `${STORY}/stop_02_inside`,
      cameraPreset: 'teardown',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: false, heatPath: false, explode: 0.72 },
      viewMode: 'ghost',
      spotlights: [
        { phrase: 'The motor', part: 'agitator_drive', name: 'Motor' },
        { phrase: 'The impellers', part: 'impellers', name: 'Impellers' },
        { phrase: 'The baffles', part: 'wall_baffles', name: 'Baffles' },
        { phrase: 'a jacket', part: 'cooling_jacket', name: 'Cooling jacket' },
      ],
      buildNarration: () =>
        'Four things stand between you and trouble. The motor. The impellers it spins. The baffles, which stop the liquid swirling like a whirlpool. And wrapped around all of it, a jacket of cooling water. Remember the jacket.',
    },
    {
      id: 'stop_03_mixing',
      title: 'Nowhere to hide',
      audioKey: `${STORY}/stop_03_mixing`,
      cameraPreset: 'internals',
      targetPartId: 'impellers',
      viewMode: 'isolate',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      overlays: { flowPath: true, heatPath: false, explode: 0 },
      labels: [
        { at: 'impellers', readout: 'blendS' },
        { at: 'vessel_shell', readout: 'residenceS' },
      ],
      buildNarration: ({ result }) =>
        `Watch the impellers. Fresh feed lands, and in about ${say('blendS', result)} it is mixed through the whole tank. The liquid stays ${say('residenceS', result)}. So nothing can hide in a corner. This tank gets hot together, or stays cool together.`,
    },
    {
      id: 'stop_04_balance',
      title: 'The balancing act',
      audioKey: `${STORY}/stop_04_balance`,
      cameraPreset: 'jacket',
      targetPartId: 'cooling_jacket',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: false, heatPath: true, explode: 0 },
      labels: [
        { at: 'vessel_shell', readout: 'tempC' },
        { at: 'impellers', readout: 'heatMadeKW' },
        { at: 'cooling_jacket', readout: 'jacketKW' },
      ],
      buildNarration: ({ result }) =>
        `Now the secret. This reaction makes ${say('heatMadeKW', result)} of heat. That is hundreds of kettles, all boiling at once. Cold feed soaks up most of it. The jacket carries off the last ${say('jacketKW', result)}. Perfect balance, and the tank sits at ${say('tempC', result)}.`,
    },
    {
      id: 'stop_05_risk',
      title: 'The trap',
      audioKey: `${STORY}/stop_05_risk`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: false, heatPath: true, explode: 0 },
      labels: [
        { at: 'vessel_shell', readout: 'tempC' },
        { at: 'psv_relief', readout: 'boilsAtC' },
      ],
      buildNarration: ({ result }) =>
        `But here is the trap. Hotter liquid reacts faster. Faster makes more heat. More heat makes it hotter still. At ${say('boilsAtC', result)}, it boils. All that holds it back is cooling water. And the water has just slowed to a trickle. What happens next? You call it.`,
    },
  ],
};

const FOLLOW = 'cstr_your_turn';
const followUp: Script = {
  id: FOLLOW,
  title: 'Your turn: cooling water lost',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_jacket',
      title: 'Nowhere for the heat to go',
      audioKey: `${FOLLOW}/beat_01_jacket`,
      cameraPreset: 'jacket',
      targetPartId: 'cooling_jacket',
      viewMode: 'ghost',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: false, heatPath: true, explode: 0 },
      labels: [
        { at: 'cooling_jacket', readout: 'jacketKW' },
        { at: 'vessel_shell', readout: 'tempC' },
      ],
      inputPatch: PATCH,
      buildNarration: ({ result }) =>
        `The water is down to a trickle. The jacket was carrying away ${say('jacketKW', base)}. Now it manages ${say('jacketKW', result)}. The heat keeps coming, and it has nowhere to go. ${say('tempC', base)}. Climbing. Still climbing. ${say('tempC', result)}.`,
    },
    {
      id: 'beat_02_boiling',
      title: 'It boils',
      audioKey: `${FOLLOW}/beat_02_boiling`,
      cameraPreset: 'safety',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: false, heatPath: false, explode: 0 },
      labels: [
        { at: 'psv_relief', readout: 'pressureBar' },
      ],
      buildNarration: ({ result }) =>
        `It's boiling. Vapour pushes the pressure from ${say('pressureBar', base)} to ${say('pressureBar', result)}. Above it sits the relief valve, waiting. It hasn't opened. Not yet. And the reaction isn't slowing down. It's making more heat than ever: ${say('heatMadeKW', result)}.`,
    },
    {
      id: 'beat_03_back',
      title: 'The beautiful number',
      audioKey: `${FOLLOW}/beat_03_back`,
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      overlays: { flowPath: false, heatPath: false, explode: 0 },
      labels: [{ at: 'vessel_shell', readout: 'conversion' }],
      buildNarration: ({ result }) =>
        `Now the twist. Look at the conversion. It went up, from ${say('conversion', base)} to ${say('conversion', result)}. On paper, this reactor has never looked better. In real life, it's boiling. One beautiful number can hide a disaster. Quick, put the water back.`,
    },
  ],
};

export const CSTR_OVERVIEW: LabOverview<CstrInput, CstrResult, K> = {
  slug: 'cstr',
  tag: 'R-100',
  name: 'reactor',
  invite: {
    heading: 'This tank is trying to boil itself.',
    blurb: 'Gibbs opens it up and shows you what keeps it calm. Then he takes that away, and you call what happens.',
  },
  baseline: B,
  solve,
  evaluateFailures: CSTR_MACHINE_BLOCK.evaluateFailures,
  readouts: READOUTS,
  story,
  followUp,
  claims: {
    stop_01_job: [
      {
        says: 'With nothing taking the heat away, the feed would be heated past boiling',
        holds: ({ base: b }) => b.inputs.feedTempC + b.adiabaticTempRiseK > b.safety.bubblePointC,
        shows: ({ base: b }) => `${(b.inputs.feedTempC + b.adiabaticTempRiseK).toFixed(0)} °C vs ${b.safety.bubblePointC.toFixed(0)} °C`,
      },
      {
        // More feed at fixed cooling also runs hotter, which hides this; so hold the temperature.
        says: 'At one temperature, half the time in the tank means less reacts',
        holds: ({ base: b }) => {
          const x = (da: number) => da / (1 + da);
          return Math.abs(x(b.damkohler) - b.conversion) < 0.01 && x(b.damkohler / 2) < b.conversion - 0.05;
        },
        shows: ({ base: b }) => `Da ${b.damkohler.toFixed(2)}, conversion ${b.conversion.toFixed(3)}`,
      },
      { says: 'The reaction needs good mixing', holds: ({ base: b }) => solve({ ...B, agitatorRpm: 0 }).mixing.effectiveMixFrac < b.mixing.effectiveMixFrac, shows: ({ base: b }) => `stopped ${solve({ ...B, agitatorRpm: 0 }).mixing.effectiveMixFrac.toFixed(2)} vs ${b.mixing.effectiveMixFrac.toFixed(2)}` },
    ],
    stop_02_inside: [
      { says: 'Without baffles the liquid forms a whirlpool', holds: ({ base: b }) => solve({ ...B, bafflesInstalled: false }).mixing.vortexDepthM > 3 * b.mixing.vortexDepthM, shows: ({ base: b }) => `vortex ${solve({ ...B, bafflesInstalled: false }).mixing.vortexDepthM.toFixed(2)} m vs ${b.mixing.vortexDepthM.toFixed(2)} m` },
    ],
    stop_03_mixing: [
      { says: 'Blending is far quicker than the time in the tank', holds: ({ result: r }) => r.mixing.blendTime95Sec < r.residenceTimeSec / 10, shows: ({ result: r }) => `${r.mixing.blendTime95Sec.toFixed(1)} s vs ${r.residenceTimeSec.toFixed(0)} s` },
      { says: 'Every corner sits at the same temperature (under 1 K)', holds: ({ result: r }) => r.mixing.hotspotDeltaC < 1, shows: ({ result: r }) => `hot spot ${r.mixing.hotspotDeltaC.toFixed(3)} K` },
    ],
    stop_04_balance: [
      { says: 'As much heat as hundreds of 3 kW kettles', holds: ({ result: r }) => r.qGenKW / 3 > 200, shows: ({ result: r }) => `${(r.qGenKW / 3).toFixed(0)} kettles` },
      { says: 'Warming the feed uses most of the heat', holds: ({ result: r }) => r.qSensibleFeedKW > 0.5 * r.qGenKW, shows: ({ result: r }) => `${r.qSensibleFeedKW.toFixed(0)} of ${r.qGenKW.toFixed(0)} kW` },
      { says: 'Heat made equals heat removed (within 2 %)', holds: ({ result: r }) => Math.abs(r.qGenKW - r.qSensibleFeedKW - r.qJacketKW) < 0.02 * r.qGenKW, shows: ({ result: r }) => `${r.qGenKW.toFixed(0)} vs ${(r.qSensibleFeedKW + r.qJacketKW).toFixed(0)} kW` },
    ],
    stop_05_risk: [
      { says: 'A hotter reactor makes more heat', holds: ({ base: b }) => { const h = solve({ ...B, coolantFlowKgS: B.coolantFlowKgS / 2 }); return h.tempC > b.tempC && h.qGenKW > b.qGenKW; }, shows: ({ base: b }) => `${b.qGenKW.toFixed(0)} kW at ${b.tempC.toFixed(0)} °C` },
      { says: 'It runs at least 15 K below boiling', holds: ({ result: r }) => r.safety.bubblePointC - r.tempC > 15, shows: ({ result: r }) => `${r.tempC.toFixed(1)} vs ${r.safety.bubblePointC.toFixed(1)} °C` },
    ],
    beat_01_jacket: [
      { says: 'The jacket removes less and the reactor is hotter', holds: ({ result: r, base: b }) => r.qJacketKW < b.qJacketKW && r.tempC > b.tempC, shows: ({ result: r }) => `${r.qJacketKW.toFixed(0)} kW, ${r.tempC.toFixed(1)} °C` },
    ],
    beat_02_boiling: [
      { says: 'It makes more heat than before', holds: ({ result: r, base: b }) => r.qGenKW > b.qGenKW, shows: ({ result: r, base: b }) => `${r.qGenKW.toFixed(0)} vs ${b.qGenKW.toFixed(0)} kW` },
      { says: 'The liquid boils', holds: ({ result: r }) => r.safety.regime === 'boiling', shows: ({ result: r }) => r.safety.regime },
      { says: 'Pressure rises but the relief valve stays shut', holds: ({ result: r, base: b }) => r.safety.vesselPressureBar > b.safety.vesselPressureBar && r.safety.psvLiftFrac === 0, shows: ({ result: r }) => `${r.safety.vesselPressureBar.toFixed(2)} bar, lift ${r.safety.psvLiftFrac}` },
    ],
    beat_03_back: [
      { says: 'Conversion went up', holds: ({ result: r, base: b }) => r.conversion > b.conversion, shows: ({ result: r }) => r.conversion.toFixed(3) },
    ],
  },
  challenge: {
    prompt: 'The cooling water almost stops. What happens in the reactor?',
    detail: 'Call all three, then cut the water and watch.',
    runLabel: 'Lock in and cut the water',
    patch: PATCH,
    predictions: [
      { id: 'boils', prompt: 'The liquid starts to boil', readout: 'tempC', happened: (_, a) => a.safety.regime === 'boiling' },
      { id: 'less_reacts', prompt: 'Less propylene oxide reacts', readout: 'conversion', happened: (b, a) => a.conversion < b.conversion },
      { id: 'relief_opens', prompt: 'The relief valve opens', readout: 'pressureBar', happened: (_, a) => a.safety.psvLiftFrac > 0 },
    ],
    restoreLabel: 'Put the cooling water back',
    restoredText: 'The reactor is back at its design temperature. The chapters in Learn go deeper on every part.',
  },
};
