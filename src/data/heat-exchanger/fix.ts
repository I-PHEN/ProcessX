import type { FixSet, RecoveryRow } from '@/lib/fix/types';
import { HX_SPEC_MAX_SHELL_DP, HX_SPEC_MAX_TH_OUT, HX_SPEC_MAX_TUBE_DP } from '@/lib/heatExchanger/compare';
import type { HeatExchangerInput, HeatExchangerResult } from '@/lib/heatExchanger/schema';
import { HEAT_EXCHANGER_MACHINE_BLOCK } from '@/lib/machine/blocks/heatExchangerBlock';

const cool: RecoveryRow<HeatExchangerResult> = { label: 'Toluene leaves cool enough', value: (r) => `${r.tHotOutC.toFixed(1)} °C`, ok: (r) => r.tHotOutC <= HX_SPEC_MAX_TH_OUT };
const tubeSide: RecoveryRow<HeatExchangerResult> = { label: 'Push lost in the tubes', value: (r) => `${r.tubeSide.deltaPTubeKPa.toFixed(0)} kPa`, ok: (r) => r.tubeSide.deltaPTubeKPa <= HX_SPEC_MAX_TUBE_DP };
const shellSide: RecoveryRow<HeatExchangerResult> = { label: 'Push lost in the shell', value: (r) => `${r.bellDelaware.deltaPShellKPa.toFixed(0)} kPa`, ok: (r) => r.bellDelaware.deltaPShellKPa <= HX_SPEC_MAX_SHELL_DP };

export const HX_FIX: FixSet<HeatExchangerInput, HeatExchangerResult> = {
  hour: { tonnes: (r) => r.inputs.mHotKgS * 3.6, of: 'toluene cooled', usdPerTonne: 40 },
  inside: ['bundle', 'baffles', 'tubesheet_front', 'tubesheet_rear', 'bonnet', 'rear_head'],
  failures: HEAT_EXCHANGER_MACHINE_BLOCK.evaluateFailures,
  cases: [
    {
      id: 'case_01_tube_fouling',
      title: 'Six degrees a season',
      headline: 'Nobody noticed, because it never happened on one day.',
      story: ({ seen, well, n }) =>
        `When it was new, the toluene left at ${n(well.tHotOutC, 0)} °C. Six months on river water later, it leaves at ${n(seen.tHotOutC, 0)}. There was no bang and no bad day. The logbook just creeps upwards, page after page.`,
      fault: { foulingFactor: 0.0016 },
      repair: { foulingFactor: 0.0002 },
      suspects: [
        { id: 'plugged', label: 'Tubes have been plugged', wouldBe: { pluggedTubePct: 52 }, why: () => 'The head came off. Every tube was open from end to end, if a little rough inside.' },
        { id: 'baffles', label: 'The toluene is slipping past the baffles', wouldBe: { baffleCount: 3, baffleCutPct: 43 }, why: () => 'The bundle was pulled out. All the baffles were in place.' },
        { id: 'scale', label: 'Scale has grown inside the tubes' },
      ],
      culprit: 'scale',
      diagnosis: ({ seen, n }) =>
        `River water left a skin of stone inside every tube. It is thin, but it is now ${n(seen.resistances.foulingPct, 0)} % of what holds the heat back. The water still runs freely, and that is why no gauge complained.`,
      todo: () => 'Clean the tubes: bring Tube fouling right down.',
      recovery: [cool, { label: 'Tubes clean', value: (r) => `scale is ${r.resistances.foulingPct.toFixed(0)} % of the barrier`, ok: (r) => r.resistances.foulingPct <= 20 }, tubeSide, shellSide],
    },
    {
      id: 'case_02_baffle_bypass',
      title: 'Good as new',
      headline: 'It came back from the shop shining, and useless.',
      story: ({ seen, well, n }) =>
        `The bundle went away to be rebuilt and came back shining, with a certificate. It has never worked properly since. The toluene leaves at ${n(seen.tHotOutC, 0)} °C instead of ${n(well.tHotOutC, 0)}, and the shop says the tubes are perfect. They are right about the tubes.`,
      fault: { baffleCount: 3, baffleCutPct: 43 },
      repair: { baffleCount: 10, baffleCutPct: 25 },
      suspects: [
        { id: 'baffles', label: 'The toluene is slipping past the baffles' },
        { id: 'scale', label: 'Scale has grown inside the tubes', wouldBe: { foulingFactor: 0.0016 }, why: () => 'The tubes were blasted clean. They had been clean already: they were new.' },
        { id: 'backwards', label: 'The water was piped in at the wrong end', wouldBe: { flowArrangement: 'co-current', tubePasses: 1, mColdKgS: 6 }, why: () => 'The pipes were swapped over, and swapped back. They had been right.' },
      ],
      culprit: 'baffles',
      diagnosis: ({ seen, well, n }) =>
        `The shop fitted ${n(seen.inputs.baffleCount, 0)} baffles instead of ${n(well.inputs.baffleCount, 0)}, and cut them too short. Baffles make the toluene weave back and forth across the tubes. With these, it strolls straight past them to the exit.`,
      todo: () => 'Send it back. Here: put the Segmental baffles back in, and make the Baffle window cut smaller.',
      recovery: [cool, { label: 'Slipping past the baffles', value: (r) => `${(r.bellDelaware.bypassFraction * 100).toFixed(0)} %`, ok: (r) => r.bellDelaware.bypassFraction <= 0.35 }, tubeSide, shellSide],
    },
    {
      id: 'case_03_plugged_tubes',
      title: 'The pump that had to push',
      headline: 'The water pump is groaning, and nobody knows why.',
      story: ({ seen, well, n }) =>
        `The cooling-water pump has started to groan. It is losing ${n(seen.tubeSide.deltaPTubeKPa, 0)} kPa on the way through the cooler instead of ${n(well.tubeSide.deltaPTubeKPa, 0)}. At the other end, the toluene leaves at ${n(seen.tHotOutC, 0)} °C. Every leak this year was dealt with the same day.`,
      fault: { pluggedTubePct: 52 },
      repair: { pluggedTubePct: 5 },
      suspects: [
        { id: 'scale', label: 'Scale has grown inside the tubes', wouldBe: { foulingFactor: 0.0016 }, why: () => 'They went in to scrub the tubes, and found the ones that were open quite clean.' },
        { id: 'plugged', label: 'Too many tubes have been plugged' },
        { id: 'too-much', label: 'Too much water is being pumped through', wouldBe: { mColdKgS: 24 }, why: ({ seen, n }) => `The pump was turned down, and the toluene got hotter. It had been pumping ${n(seen.inputs.mColdKgS, 0)} kg a second, as always.` },
      ],
      culprit: 'plugged',
      diagnosis: ({ seen, n }) =>
        `Each time a tube leaked, someone hammered a plug into it. It works, once. Now ${n(seen.inputs.pluggedTubePct, 0)} % of them are plugged, so all the water has to squeeze through the rest. Half the tubes means half the cooling, and a pump that has to push far harder.`,
      todo: () => 'Fit new tubes: bring Plugged tubes back down.',
      finds: { tube_inlet: () => 'You can hear the water hissing in. It is in a hurry.' },
      recovery: [cool, { label: 'Tubes open', value: (r) => `${(100 - r.inputs.pluggedTubePct).toFixed(0)} %`, ok: (r) => r.inputs.pluggedTubePct <= 10 }, tubeSide, shellSide],
    },
    {
      id: 'case_04_cocurrent_piping',
      title: 'Side by side',
      headline: 'Clean, open, tight. And still too warm.',
      story: ({ seen, n }) =>
        `The water pipes were moved to make room for a stairway. Since then the toluene leaves at ${n(seen.tHotOutC, 0)} °C. They have cleaned it and they have tested it. By the book there is nothing wrong with this cooler, and by the thermometer there is.`,
      fault: { mColdKgS: 6.8, flowArrangement: 'co-current', tubePasses: 1 },
      repair: { flowArrangement: 'counter-current' },
      suspects: [
        { id: 'scale', label: 'Scale has grown inside the tubes', wouldBe: { foulingFactor: 0.0011, mColdKgS: 6.8, tubePasses: 1 }, clearedBy: { partIds: ['bundle'], holds: (seen) => seen.resistances.foulingPct < 15 }, why: () => 'They cleaned it again. The tubes were already spotless.' },
        { id: 'baffles', label: 'The toluene is slipping past the baffles', wouldBe: { baffleCount: 3, mColdKgS: 6.8, tubePasses: 1 }, why: () => 'The bundle was pulled out. The baffles were all there.' },
        { id: 'backwards', label: 'The water was piped in at the wrong end' },
      ],
      culprit: 'backwards',
      diagnosis: ({ seen, n }) =>
        `The new pipes bring the water in at the same end as the toluene, so the two run side by side. They meet in the middle and give up: by the exit the water is already ${n(seen.tColdOutC, 0)} °C, and it has nothing more to offer. The coldest water should meet the coolest toluene.`,
      todo: () => 'Swap the water pipes over: set the Flow arrangement back to counter-current.',
      finds: { bundle: () => 'Shine a torch down the tubes and you can see the other end. They are bright and clean.' },
      recovery: [cool, { label: 'Water meets toluene head-on', value: (r) => (r.inputs.flowArrangement === 'counter-current' ? 'yes' : 'no'), ok: (r) => r.inputs.flowArrangement === 'counter-current' }, tubeSide, shellSide],
    },
  ],
};
