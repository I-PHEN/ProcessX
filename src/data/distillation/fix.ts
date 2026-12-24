import type { DistillationInput, DistillationResult } from '@/lib/distillation/schema';
import type { FixSet, RecoveryRow } from '@/lib/fix/types';
import { DISTILLATION_MACHINE_BLOCK } from '@/lib/machine/blocks/distillationBlock';

const pure: RecoveryRow<DistillationResult> = { label: 'Product pure enough', value: (r) => `${(r.xD * 100).toFixed(1)} %`, ok: (r) => r.xD >= 0.95 };
const kept: RecoveryRow<DistillationResult> = { label: 'Benzene lost at the bottom', value: (r) => `${(r.xB * 100).toFixed(1)} %`, ok: (r) => r.xB <= 0.05 };
const feedIs = (kmolH: number): RecoveryRow<DistillationResult> => ({ label: 'Feed taken', value: (r) => `${r.inputs.feedFlow.toFixed(0)} kmol/h`, ok: (r) => Math.abs(r.inputs.feedFlow - kmolH) < 1 });

export const DISTILLATION_FIX: FixSet<DistillationInput, DistillationResult> = {
  hour: { tonnes: (r) => r.distillateTpd / 24, of: 'benzene', usdPerTonne: 60 },
  inside: [],
  failures: DISTILLATION_MACHINE_BLOCK.evaluateFailures,
  cases: [
    {
      id: 'case_01_reflux_collapse',
      title: 'Cheaper, and worse',
      headline: 'The steam bill fell. So did the product.',
      story: ({ seen, well, n }) =>
        `The accountant is delighted: the column is using far less steam this week. The customer is not. The product has gone from ${n(well.xD * 100, 1)} to ${n(seen.xD * 100, 1)} % pure, and a tanker is on its way back.`,
      fault: { refluxRatio: 1.15 },
      repair: { refluxRatio: 2.5 },
      suspects: [
        { id: 'feed-tray', label: 'The feed goes in at the wrong tray', wouldBe: { feedStage: 2 }, why: () => 'The feed pipe was moved, and then moved back. It had been at the right tray all along.' },
        { id: 'reflux', label: 'Too little liquid is sent back down the column' },
        { id: 'poor-feed', label: 'The feed has less benzene in it', wouldBe: { zFeed: 0.32 }, why: ({ seen, n }) => `The laboratory tested the feed: ${n(seen.inputs.zFeed * 100, 0)} % benzene, the same as ever.` },
      ],
      culprit: 'reflux',
      diagnosis: ({ seen, well, n }) =>
        `A valve slipped, and the liquid sent back down fell from ${n(well.L, 0)} to ${n(seen.L, 0)} kmol an hour. That liquid is what washes the toluene out of the rising vapour. Less washing takes less steam, which is why the bill looked so good.`,
      todo: () => 'Bring the Reflux ratio back up.',
      recovery: [pure, kept],
    },
    {
      id: 'case_02_cold_feed_shock',
      title: 'Perfect product, terrible bill',
      headline: 'The product is as good as ever. The steam is not.',
      story: ({ seen, well, n }) =>
        `Nobody in the control room is worried: the product is ${n(seen.xD * 100, 1)} % pure. Then the steam bill comes in. The column is burning ${n(seen.QrMW, 1)} MW at the bottom instead of ${n(well.QrMW, 1)}, for exactly the same product.`,
      fault: { feedTempC: 30 },
      repair: { feedTempC: 103 },
      suspects: [
        { id: 'greedy', label: 'Someone has turned the reflux up', wouldBe: { refluxRatio: 3.3 }, why: ({ seen, n }) => `The reflux was cut, and the product went bad. It had been at ${n(seen.inputs.refluxRatio, 1)}, where it belongs.` },
        { id: 'more-feed', label: 'More feed is coming in', wouldBe: { feedFlow: 650 }, why: ({ seen, n }) => `The feed was cut to match. It had never moved from ${n(seen.inputs.feedFlow, 0)} kmol an hour.` },
        { id: 'heater', label: 'The feed heater has stopped' },
      ],
      culprit: 'heater',
      diagnosis: ({ seen, well, n }) =>
        `The feed heater tripped, so the feed arrives at ${n(seen.inputs.feedTempC, 0)} °C instead of ${n(well.inputs.feedTempC, 0)}. The column does not mind. It simply makes up the heat at the bottom, where heat costs more. A column that copes can hide a fault for months.`,
      todo: () => 'Bring the Feed temperature back up.',
      recovery: [pure, kept, { label: 'Heat at the bottom', value: (r) => `${r.QrMW.toFixed(1)} MW`, ok: (r) => r.QrMW <= 6.8 }],
    },
    {
      id: 'case_03_misplaced_feed',
      title: 'After the maintenance week',
      headline: 'Same settings as before. Different product.',
      story: ({ seen, well, n }) =>
        `The column came back from maintenance on Monday. Every setting was copied from the old sheet. Yet the product is ${n(seen.xD * 100, 1)} % pure instead of ${n(well.xD * 100, 1)}, and good benzene is running out at the bottom: ${n(seen.xB * 100, 0)} % of what leaves there.`,
      fault: { feedStage: 2 },
      repair: { feedStage: 7 },
      suspects: [
        { id: 'reflux', label: 'Too little liquid is sent back down the column', wouldBe: { refluxRatio: 1.15 }, why: ({ seen, n }) => `The reflux pump was changed. The old one had been sending back ${n(seen.L, 0)} kmol an hour, exactly right.` },
        { id: 'feed-tray', label: 'The feed goes in at the wrong tray' },
        { id: 'flooded', label: 'The trays are flooding', wouldBe: { feedFlow: 820, refluxRatio: 3.2 }, why: ({ seen, n }) => `The load was cut in half. The trays had only been at ${n(seen.hydraulics.maxJetFloodFrac * 100, 0)} % of what they can take.` },
      ],
      culprit: 'feed-tray',
      diagnosis: ({ seen, well, n }) =>
        `When the pipes went back on, the feed was joined to the upper inlet: tray ${n(seen.inputs.feedStage, 0)} instead of tray ${n(well.inputs.feedStage, 0)}. Up there everything is already nearly pure, and half-and-half feed poured on top spoils it. The settings sheet had no line for which pipe.`,
      todo: () => 'Move the Feed tray back down to where the column expects it.',
      recovery: [pure, kept],
    },
    {
      id: 'case_04_lean_feed_balance',
      title: 'The wall at seventy',
      headline: 'They turned it all the way up. It would not budge.',
      story: ({ seen, well, n }) =>
        `The product fell from ${n(well.xD * 100, 0)} to ${n(seen.xD * 100, 0)} % pure overnight. So they sent more liquid back, and more, until the pump could give no more. It never got past ${n(seen.xDMaxMassBalance * 100, 0)}. It was as if there were a wall there.`,
      fault: { zFeed: 0.32 },
      repair: { distillateFrac: 0.31, refluxRatio: 3.4 },
      suspects: [
        { id: 'poor-feed', label: 'There is not enough benzene in the feed' },
        { id: 'flooded', label: 'The trays are flooding', wouldBe: { feedFlow: 820, refluxRatio: 3.2 }, why: ({ seen, n }) => `The load was cut, and nothing changed. The trays were at ${n(seen.hydraulics.maxJetFloodFrac * 100, 0)} %, with room to spare.` },
        { id: 'feed-tray', label: 'The feed goes in at the wrong tray', wouldBe: { feedStage: 2 }, why: () => 'The feed pipe was right where it should be.' },
      ],
      culprit: 'poor-feed',
      diagnosis: ({ seen, well, n }) =>
        `The tanker brought feed with ${n(seen.inputs.zFeed * 100, 0)} % benzene instead of ${n(well.inputs.zFeed * 100, 0)}. But the column still draws off ${n(seen.inputs.distillateFrac * 100, 0)} % of it at the top. There is not that much benzene to draw, so the rest is toluene. No amount of reflux can make what never came in.`,
      todo: () => 'You cannot change the feed, so ask for less: bring the Distillate split down, and then polish with a little more Reflux ratio.',
      finds: { bottoms_valve: () => 'There is hardly any benzene left down here. The column is already sending up everything it was given.' },
      recovery: [pure, kept],
    },
    {
      id: 'case_05_column_flooding',
      title: 'Record week',
      headline: 'More feed, more steam, more everything. Except product.',
      story: ({ seen, well, n }) =>
        `It was going to be a record week. They pushed the feed up and gave it twice the steam. By Thursday the product was ${n(seen.xD * 100, 0)} % pure instead of ${n(well.xD * 100, 0)}. The more they give it, the worse it gets, so they are about to give it more.`,
      fault: { feedFlow: 820, refluxRatio: 3.2 },
      repair: { feedFlow: 500, refluxRatio: 2.5 },
      suspects: [
        { id: 'poor-feed', label: 'There is not enough benzene in the feed', wouldBe: { zFeed: 0.32, feedFlow: 820 }, why: ({ seen, n }) => `The feed was tested: ${n(seen.inputs.zFeed * 100, 0)} % benzene, as good as ever.` },
        { id: 'weeping', label: 'The trays are leaking', wouldBe: { feedFlow: 210, refluxRatio: 1.6 }, why: () => 'The column was opened. The trays were sound, and very, very wet.' },
        { id: 'flooded', label: 'The trays are flooding' },
      ],
      culprit: 'flooded',
      diagnosis: ({ seen, n }) =>
        `The trays are at ${n(seen.hydraulics.maxJetFloodFrac * 100, 0)} % of what they can take. The vapour is rushing up so fast that it throws the liquid back up with it, and the whole column fills with froth. Nothing is separated in a froth. Pushing harder only makes more of it.`,
      todo: () => 'Ease off: bring the Feed flow and the Reflux ratio back to normal.',
      recovery: [pure, kept, { label: 'Trays have room', value: (r) => `${(r.hydraulics.maxJetFloodFrac * 100).toFixed(0)} % full`, ok: (r) => r.hydraulics.maxJetFloodFrac <= 0.85 }],
    },
    {
      id: 'case_06_tray_weeping',
      title: 'Too quiet',
      headline: 'Half the work, and it cannot even do that.',
      story: ({ seen, well, n }) =>
        `The tanks downstream are nearly full, so the feed has been cut to ${n(seen.inputs.feedFlow, 0)} kmol an hour, and it has to stay there. An easy week, you would think. But the product has slid from ${n(well.xD * 100, 0)} to ${n(seen.xD * 100, 0)} % pure, and the column is strangely quiet.`,
      fault: { feedFlow: 210, refluxRatio: 1.6 },
      repair: { refluxRatio: 4.6 },
      suspects: [
        { id: 'feed-tray', label: 'The feed goes in at the wrong tray', wouldBe: { feedFlow: 210, feedStage: 2, refluxRatio: 2.5 }, why: () => 'The feed pipe was right where it should be.' },
        { id: 'weeping', label: 'The trays are leaking' },
        { id: 'heater', label: 'The feed heater has stopped', wouldBe: { feedFlow: 210, refluxRatio: 1.6, feedTempC: 30 }, why: ({ seen, n }) => `The heater was fine. The feed came in at ${n(seen.inputs.feedTempC, 0)} °C.` },
      ],
      culprit: 'weeping',
      diagnosis: () =>
        'A tray is a plate full of holes, and only the rush of vapour keeps the liquid from falling through. At this gentle pace there is no rush. The liquid rains straight down through the holes and never meets the vapour properly.',
      todo: () => 'The feed must stay low, so make the vapour busy another way: turn the Reflux ratio well up.',
      finds: { tower_shell: () => 'Put an ear to the wall. You can hear it raining in there.' },
      recovery: [pure, kept, { label: 'Trays hold their liquid', value: (r) => (r.hydraulics.maxWeepRatio <= 1 ? 'yes' : 'leaking'), ok: (r) => r.hydraulics.maxWeepRatio <= 1 }, feedIs(210)],
    },
  ],
};
