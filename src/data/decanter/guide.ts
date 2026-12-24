/**
 * The decanter's four short episodes, told like its story. Every number is read from the solved tank
 * at that step, and `DECANTER_EPISODE_CLAIMS` proves what each step says (scripts/validate-decanter.ts).
 */
import type { DirectorBeat, DirectorScript } from '@/lib/arena/directorTypes';
import type { LabGuideCatalog, LabGuideChapter } from '@/lib/arena/labGuide';
import type { OverviewClaim } from '@/lib/arena/labOverview';
import { BASELINE_DECANTER_INPUT as B, type DecanterInput, type DecanterResult } from '@/lib/decanter/schema';
import { D101, DECANTER_SPEC } from '@/lib/decanter/solver';
import { DECANTER_QUIZ } from './quiz';
import { SAY, decanterAt } from './say';

type Tab = 'operate' | 'separation' | 'provenance';
type Script = DirectorScript<DecanterInput, DecanterResult>;
type Beat = DirectorBeat<DecanterInput, DecanterResult>;

const LIMIT = DECANTER_SPEC.maxGlycerolInBiodieselPct;
const passes = (r: DecanterResult) => r.glycerolInBiodieselPct <= LIMIT;
const base = decanterAt();
const soapy = decanterAt({ soapPpm: 5000 });

/** Every step sets its whole picture, so nothing leaks into the next one. */
const step = (id: string, title: string, cameraPreset: string, targetPartId: string, inputPatch: Partial<DecanterInput>, narration: (r: DecanterResult) => string): Beat => ({
  id,
  title,
  cameraPreset,
  targetPartId,
  inputPatch,
  viewMode: 'ghost',
  shellMode: 'cutaway',
  colorMode: 'realistic',
  overlays: { flowPath: true, explode: 0 },
  workbenchTab: 'operate',
  buildNarration: ({ result }) => narration(result),
});

interface Episode {
  id: string;
  title: string;
  tagline: string;
  narrative: string;
  targetPartId: string;
  cameraPreset: string;
  suggestedInput?: Partial<DecanterInput>;
  keyTakeaways: string[];
  provenanceIds: string[];
  beats: Beat[];
}

const EPISODES: Episode[] = [
  {
    id: 'ep1_escape',
    title: 'Which drops get away?',
    tagline: 'A race between falling and leaving.',
    narrative: 'Every drop of glycerol has to land before the fuel carries it over the weir. The small ones lose. Then a pump makes them all small.',
    targetPartId: 'plate_pack',
    cameraPreset: 'plates',
    keyTakeaways: ['A drop half as wide falls four times slower.', 'You cannot always wait your way out. Sometimes the fault is upstream, where the drops are made.'],
    provenanceIds: ['stokes', 'drop_sizes'],
    beats: [
      step(
        'beat_01_race',
        'The race',
        'plates',
        'plate_pack',
        { ...B },
        (r) =>
          `Every drop of glycerol in here is in a race. It has ${SAY.time(r)} to land before the fuel leaves over the weir. A typical drop sinks at ${SAY.fall(r)}. It makes it easily. But the finest ones barely sink at all. Anything under ${SAY.caught(r)} is still falling when its time runs out.`,
      ),
      step(
        'beat_02_half',
        'Half the size',
        'inlet',
        'inlet_diverter',
        { dropletMicron: 90 },
        (r) =>
          `Now a rough pump upstream beats the glycerol into drops half as wide. Half the size, so half the speed? No. A quarter. They sink at ${SAY.fall(r)} now. And the fuel goes from ${SAY.fuel(base)} glycerol to ${SAY.fuel(r)}. The limit is ${SAY.limit()}. Nothing in this tank has changed.`,
      ),
      step(
        'beat_03_patience',
        'Twice the patience',
        'plates',
        'plate_pack',
        { feedFlowM3h: 2 },
        (r) =>
          `So give them longer. Cut the feed in half, and every drop gets ${SAY.time(r)}. Twice the patience. The fuel? ${SAY.fuel(r)}. So close, and still a fail. You gave up half your output and got nothing you can sell. The fault was never in this tank. It was in that pump.`,
      ),
    ],
  },
  {
    id: 'ep2_plates',
    title: 'Could you do without the plates?',
    tagline: 'What a stack of thin sheets is really worth.',
    narrative: 'They never move and they catch nobody’s eye. So take them away, keep everything else, and see what it costs to pass without them.',
    targetPartId: 'plate_pack',
    cameraPreset: 'plates',
    keyTakeaways: ['Plates do not give a drop more time. They give it less far to fall.', 'You can swap plates for patience, but you pay in output.'],
    provenanceIds: ['plates', 'residence'],
    beats: [
      step(
        'beat_01_fall',
        'A long way down',
        'plates',
        'plate_pack',
        { ...B },
        (r) =>
          `Picture a tiny drop just under the surface. The cloudy band is ${SAY.room(r)} below it. At its speed, that is a very long way. So the plates bring a floor to within ${SAY.plateGap()}. Land, join the others, slide off. That is how this tank catches drops as fine as ${SAY.caught(r)}.`,
      ),
      step(
        'beat_02_blocked',
        'Now block them',
        'plates',
        'plate_pack',
        { plateFoulingPct: 100 },
        (r) =>
          `Block every channel. Same flow. Same ${SAY.time(r)} to settle. But now each drop has to fall the whole way. Everything under ${SAY.caught(r)} gets away, and the fuel goes from ${SAY.fuel(base)} to ${SAY.fuel(r)}. The drops never lacked time. They lacked a floor.`,
      ),
      step(
        'beat_03_price',
        'The price of patience',
        'weir',
        'weir',
        { feedFlowM3h: 1.5 },
        (r) =>
          `Can you pass without them? Yes. Slow down until enough of the fine drops can land. There: ${SAY.fuel(r)}, inside the limit. Now look at the feed. ${SAY.feed(r)}. It used to be ${SAY.feed(base)}. More than half the output, gone. That is what a stack of thin sheets is worth.`,
      ),
    ],
  },
  {
    id: 'ep3_line',
    title: 'Who decides where the line sits?',
    tagline: 'One valve, two products, and only so much room.',
    narrative: 'The line between fuel and glycerol looks like it belongs to nature. It does not. Someone chose it, and choosing badly ruins fuel that never touched the weir.',
    targetPartId: 'lv101',
    cameraPreset: 'outlets',
    keyTakeaways: ['Raise the line and you take room, and time, away from the fuel.', 'A bent pipe can hold one line for free. A valve can hold any line you choose.'],
    provenanceIds: ['interface_control', 'residence'],
    beats: [
      step(
        'beat_01_valve',
        'In equals out',
        'outlets',
        'lv101',
        { ...B },
        (r) =>
          `${SAY.glycerolIn(r)} of glycerol comes in with the feed. The valve lets ${SAY.glycerolOut(r)} out. In equals out, so the line stays put, at ${SAY.line(r)} of the height. Open the valve a touch and the line sinks. Close it a touch and the line climbs. So who picked ${SAY.line(r)}?`,
      ),
      step(
        'beat_02_high',
        'Too greedy',
        'weir',
        'weir',
        { interfaceSetPct: 70 },
        (r) =>
          `Somebody who tried this first. Raise the line to ${SAY.line(r)}. It is still under the weir, and nothing spills. But the fuel had ${SAY.room(base)} of room, and now it has ${SAY.room(r)}. It had ${SAY.time(base)}. Now it has ${SAY.time(r)}. It fails at ${SAY.fuel(r)}, and the glycerol never even reached the weir.`,
      ),
      step(
        'beat_03_pipe',
        'No valve at all',
        'outlets',
        'glycerol_outlet',
        { interfaceSetPct: 35 },
        (r) =>
          `Put it back. Now, could you hold this line with no valve at all? You could. Lead the glycerol out through a pipe that climbs to ${SAY.leg(r)} above the tank floor and spills over. The weight in the pipe balances the weight in the tank, and the line stays right here. No power. No signal. Nothing to stick.`,
      ),
    ],
  },
  {
    id: 'ep4_rescue',
    title: 'Can you save a soapy batch?',
    tagline: 'The soap is in. The heater is all you have.',
    narrative: 'You cannot get soap out of a tank in the middle of the night. But the same soap can ruin everything or almost nothing, and one dial decides which.',
    targetPartId: 'emulsion_band',
    cameraPreset: 'interface',
    suggestedInput: { soapPpm: 5000 },
    keyTakeaways: ['Warm liquid lets drops fall faster and merge faster, so the cloudy band shrinks.', 'Heat hides soap. It does not remove it.'],
    provenanceIds: ['soap', 'dispersion_band', 'properties'],
    beats: [
      step(
        'beat_01_soap',
        'The soap is in',
        'interface',
        'emulsion_band',
        { ...B, soapPpm: 5000 },
        (r) =>
          `Somebody let wet oil in, and now there is soap. The drops land, but they won't merge. The cloudy band was ${SAY.cloud(base)}. Now it is ${SAY.cloud(r)}, and the fuel fails at ${SAY.fuel(r)}. You can't take soap out of a full tank. But you do have a heater. Which way do you turn it?`,
      ),
      step(
        'beat_02_cold',
        'The wrong way',
        'weir',
        'weir',
        { tempC: 25 },
        (r) =>
          `Let it go cold, and watch. Cold fuel is thick, and in thick fuel the drops merge even more slowly. The cloudy band swells until it goes over the weir. The fuel is ${SAY.fuel(r)} glycerol now. That is all of it, everything that came in. Same tank. Same soap. Only the heater.`,
      ),
      step(
        'beat_03_warm',
        'The right way',
        'interface',
        'emulsion_band',
        { tempC: 62 },
        (r) =>
          `Now turn it up, to ${SAY.temp(r)}, as warm as this tank should go. Drops fall faster. Drops merge faster. The cloudy band shrinks to ${SAY.cloud(r)}, and the fuel passes at ${SAY.fuel(r)}. But don't celebrate. The soap is still in there. You haven't cured anything. You've bought time to go and find it.`,
      ),
    ],
  },
];

export const DECANTER_GUIDE: LabGuideCatalog<DecanterInput, DecanterResult, Tab> = {
  tag: 'D-101',
  chapters: EPISODES.map(
    (e, i): LabGuideChapter<DecanterInput, Tab> => ({
      id: e.id,
      number: i + 1,
      title: e.title,
      tagline: e.tagline,
      durationHint: `1 min · ${e.beats.length} steps`,
      narrative: e.narrative,
      targetPartId: e.targetPartId,
      cameraPreset: e.cameraPreset,
      shellMode: 'cutaway',
      colorMode: 'realistic',
      flowPath: true,
      explode: 0,
      workbenchTab: 'operate',
      suggestedInput: e.suggestedInput ?? {},
      keyTakeaways: e.keyTakeaways,
      provenanceIds: e.provenanceIds,
    }),
  ),
  scripts: EPISODES.map((e, i): Script => ({ id: e.id, chapterIndex: i, title: e.title, source: 'guide', beats: e.beats })),
  quiz: DECANTER_QUIZ,
};

const about = (value: number, target: number, within: number) => Math.abs(value - target) <= within;

/** Keyed by episode and step: what the words claim, and the solver's verdict. */
export const DECANTER_EPISODE_CLAIMS: Readonly<Record<string, ReadonlyArray<OverviewClaim<DecanterResult>>>> = {
  'ep1_escape/beat_01_race': [
    { says: 'A typical drop makes it easily, the finest do not', holds: ({ result: r }) => r.inputs.dropletMicron > 3 * r.cutMicron && r.glycerolInBiodieselPct > 0, shows: ({ result: r }) => `${r.inputs.dropletMicron} vs ${r.cutMicron.toFixed(0)} µm` },
  ],
  'ep1_escape/beat_02_half': [
    { says: 'Half the width, a quarter of the speed', holds: ({ result: r, base: b }) => r.inputs.dropletMicron === b.inputs.dropletMicron / 2 && about(r.medianSettleMmS / b.medianSettleMmS, 0.25, 1e-9), shows: ({ result: r, base: b }) => `${r.medianSettleMmS / b.medianSettleMmS}` },
    { says: 'The fuel fails, and nothing in the tank has changed', holds: ({ result: r, base: b }) => !passes(r) && r.cutMicron === b.cutMicron && r.bandM === b.bandM && r.residenceLightMin === b.residenceLightMin, shows: ({ result: r }) => SAY.fuel(r) },
  ],
  'ep1_escape/beat_03_patience': [
    { says: 'Half the feed gives twice the time', holds: ({ result: r, base: b }) => r.inputs.feedFlowM3h === b.inputs.feedFlowM3h / 2 && about(r.residenceLightMin / b.residenceLightMin, 2, 0.05), shows: ({ result: r, base: b }) => `${r.residenceLightMin / b.residenceLightMin}` },
    { says: 'So close, and still a fail', holds: ({ result: r }) => !passes(r) && r.glycerolInBiodieselPct < 1.1 * LIMIT, shows: ({ result: r }) => SAY.fuel(r) },
  ],
  'ep2_plates/beat_01_fall': [
    { says: 'The plates bring a floor far closer', holds: ({ result: r }) => D101.plateGapM < r.clearLightM / 10, shows: ({ result: r }) => `${D101.plateGapM} vs ${r.clearLightM.toFixed(2)} m` },
  ],
  'ep2_plates/beat_02_blocked': [
    { says: 'Same flow and same time', holds: ({ result: r, base: b }) => r.inputs.feedFlowM3h === b.inputs.feedFlowM3h && r.residenceLightMin === b.residenceLightMin, shows: ({ result: r, base: b }) => `${r.residenceLightMin} vs ${b.residenceLightMin} min` },
    { says: 'Coarser drops get away and the fuel fails', holds: ({ result: r, base: b }) => r.cutMicron > 2 * b.cutMicron && !passes(r), shows: ({ result: r }) => `${r.cutMicron.toFixed(0)} µm, ${SAY.fuel(r)}` },
  ],
  'ep2_plates/beat_03_price': [
    { says: 'It passes without plates at this flow', holds: ({ result: r }) => r.inputs.plateFoulingPct === 100 && r.regime === 'separating', shows: ({ result: r }) => SAY.fuel(r) },
    { says: 'More than half the output is gone: even half the feed fails', holds: ({ base: b }) => !passes(decanterAt({ plateFoulingPct: 100, feedFlowM3h: b.inputs.feedFlowM3h / 2 })), shows: () => SAY.fuel(decanterAt({ plateFoulingPct: 100, feedFlowM3h: 2 })) },
  ],
  'ep3_line/beat_01_valve': [
    { says: 'In equals out, as shown', holds: ({ result: r }) => SAY.glycerolIn(r) === SAY.glycerolOut(r) && r.interfacePct === r.inputs.interfaceSetPct, shows: ({ result: r }) => `${SAY.glycerolIn(r)} in, ${SAY.glycerolOut(r)} out` },
    { says: 'Stuck open the line sinks, stuck shut it climbs', holds: ({ result: r }) => decanterAt({ levelValve: 'stuck_open' }).interfaceM < r.interfaceM && decanterAt({ levelValve: 'stuck_shut' }).interfaceM > r.interfaceM, shows: () => 'line height' },
  ],
  'ep3_line/beat_02_high': [
    { says: 'The glycerol has not reached the weir, nor has the cloudy band', holds: ({ result: r }) => r.bandTopM < D101.weirM && r.emulsionToLight < 0.02, shows: ({ result: r }) => `${r.bandTopM.toFixed(2)} m, ${r.emulsionToLight}` },
    { says: 'The fuel fails for want of room', holds: ({ result: r, base: b }) => !passes(r) && r.clearLightM < b.clearLightM / 3, shows: ({ result: r }) => SAY.fuel(r) },
  ],
  'ep3_line/beat_03_pipe': [
    { says: 'The line is back where it was', holds: ({ result: r, base: b }) => r.interfaceM === b.interfaceM, shows: ({ result: r }) => SAY.line(r) },
    {
      says: 'A pipe this high balances the tank',
      holds: ({ result: r }) => about(r.heavyLegM * r.props.rhoHeavyKgM3, r.interfaceM * r.props.rhoHeavyKgM3 + (D101.weirM - r.interfaceM) * r.props.rhoLightKgM3, 1e-6) && r.heavyLegM < D101.weirM,
      shows: ({ result: r }) => SAY.leg(r),
    },
  ],
  'ep4_rescue/beat_01_soap': [
    { says: 'The band is many times thicker and the fuel fails', holds: ({ result: r, base: b }) => r.bandM > 10 * b.bandM && !passes(r), shows: ({ result: r }) => `${SAY.cloud(r)}, ${SAY.fuel(r)}` },
  ],
  'ep4_rescue/beat_02_cold': [
    { says: 'Only the heater changed, and the band is over the weir', holds: ({ result: r }) => r.inputs.soapPpm === soapy.inputs.soapPpm && r.bandM > soapy.bandM && r.regime === 'emulsion_carryover', shows: ({ result: r }) => r.regime },
    { says: 'All the glycerol leaves with the fuel', holds: ({ result: r }) => about(r.streams.light.glycerolKgH, r.streams.feed.glycerolKgH, 1e-6), shows: ({ result: r }) => SAY.fuel(r) },
  ],
  'ep4_rescue/beat_03_warm': [
    { says: 'Drops fall faster and the band shrinks', holds: ({ result: r }) => r.medianSettleMmS > soapy.medianSettleMmS && r.bandM < soapy.bandM, shows: ({ result: r }) => SAY.cloud(r) },
    { says: 'It passes with the soap still in', holds: ({ result: r }) => r.regime === 'separating' && r.inputs.soapPpm === soapy.inputs.soapPpm, shows: ({ result: r }) => SAY.fuel(r) },
  ],
};
