/** Five turbines that somebody else upset. Every digit goes through `n`; `validate:fix` proves each case. */
import type { FixSet, RecoveryRow } from '@/lib/fix/types';
import { TURBINE_MACHINE_BLOCK } from '@/lib/machine/blocks/turbineBlock';
import { READ } from '@/lib/turbine/parts';
import type { TurbineInput, TurbineResult } from '@/lib/turbine/schema';

type Row = RecoveryRow<TurbineResult>;
const mw = (r: TurbineResult) => r.powerKW / 1000;
const powerBack: Row = { label: 'Full power again', value: READ.power, ok: (r) => mw(r) > 38.5 };
const cool: Row = { label: 'Bearings cool', value: READ.bearing, ok: (r) => r.bearingC < 85 };
const dry: Row = { label: 'Dry enough for the blades', value: READ.wet, ok: (r) => r.exhaustWetPct <= 12 };
const free: Row = { label: 'Governor valve moves', value: READ.governor, ok: (r) => r.inputs.governor === 'working' };

export const TURBINE_FIX: FixSet<TurbineInput, TurbineResult> = {
  // What the electricity of the steam it uses is worth: about a hundred dollars a megawatt-hour, counted per tonne of steam.
  hour: { tonnes: (r) => r.steamKgS * 3.6, of: 'steam put to work', usdPerTonne: 12 },
  inside: ['moving_blades', 'still_blades', 'last_blades', 'shaft'],
  failures: TURBINE_MACHINE_BLOCK.evaluateFailures,
  cases: [
    {
      id: 'st101-hot-summer', title: 'It always gets lazy in August', headline: 'Same fire, same steam, less power. Every summer, they say.',
      story: ({ seen, well, n }) => `The turbine makes ${n(mw(seen), 1)} MW instead of ${n(mw(well), 1)}. The boiler crew swears the steam is as good as ever. The night shift shrugs: it always gets lazy in August. But last August it lost half as much.`,
      fault: { exhaustBar: 0.17 }, repair: { exhaustBar: 0.08 }, culprit: 'vacuum',
      suspects: [
        { id: 'steam', label: 'The boiler is sending cooler steam', wouldBe: { steamC: 445 }, why: ({ seen, n }) => `The crew turned the boiler inside out. The steam arrives at ${n(seen.inputs.steamC, 0)} °C, exactly as it should.` },
        { id: 'vacuum', label: 'Air is leaking into the condenser' },
        { id: 'salt', label: 'The blades are caked with salt', wouldBe: { saltPct: 45 }, why: ({ seen, n }) => `They opened it and found clean blades. With salt on them the first gauge would have climbed, and it reads ${n(seen.inletBar, 0)} bar, as on any good day.` },
      ],
      diagnosis: ({ seen, well, n }) => `The heat of August gets the blame every year. But the vacuum gauge says ${n(seen.inputs.exhaustBar, 2)} bar where it should say ${n(well.inputs.exhaustBar, 2)}. Air is getting in through a seal. The steam now stops pushing too early, and the last rows do almost nothing.`,
      todo: ({ well, n }) => `Find the leak, then bring Condenser pressure back to ${n(well.inputs.exhaustBar, 2)} bar.`,
      finds: { exhaust: () => 'There is a faint whistle by the flange. Air going in, not steam coming out.' },
      recovery: [powerBack, { label: 'Deep vacuum', value: READ.out, ok: (r) => r.inputs.exhaustBar < 0.1 }],
    },
    {
      id: 'st101-quiet-valve', title: 'Everything reads perfect', headline: 'A routine test. Every gauge is green. One thing did not move.',
      story: ({ seen, n }) => `Full power, ${n(mw(seen), 1)} MW, every needle where it belongs. The new operator ran the weekly test anyway, and says something felt wrong. The shift leader wants to sign the sheet and go home. What did the new one notice?`,
      fault: { governor: 'stuck' }, repair: { governor: 'working' }, culprit: 'stuck',
      suspects: [
        { id: 'bearing', label: 'A bearing is running short of oil', wouldBe: { oilPct: 45 }, why: ({ seen, n }) => `They changed a good filter. The bearing was at ${n(seen.bearingC, 0)} °C before, and it is at ${n(seen.bearingC, 0)} °C now.` },
        { id: 'vacuum', label: 'The vacuum is slowly going', wouldBe: { exhaustBar: 0.13 }, why: ({ seen, n }) => `They hunted for leaks half the night. The condenser is at ${n(seen.inputs.exhaustBar, 2)} bar. There was never a leak.` },
        { id: 'stuck', label: 'The governor valve no longer moves' },
      ],
      diagnosis: () => 'Nothing is wrong today. That is the trap. The governor valve holds its place perfectly, because it cannot do anything else. If the grid had let go tonight, the turbine would have run away in about two seconds, and every gauge would have been green until then.',
      todo: () => 'Free it: set Governor valve movement back to Moves freely. Then buy the new operator a drink.',
      finds: { governor_valve: () => 'White crust round the stem. When you push it, it does not even creak.' },
      recovery: [free, powerBack],
    },
    {
      id: 'st101-cheap-heat', title: 'We saved fuel this month', headline: 'The office is pleased with the gas bill. The turbine is not.',
      story: ({ seen, well, n }) => `The gas bill is down, and there is a cake in the office. The turbine makes ${n(mw(seen), 1)} MW, not ${n(mw(well), 1)}. And someone standing near the far end says it sounds different. Like rain on a tin roof.`,
      fault: { steamC: 415 }, repair: { steamC: 510 }, culprit: 'cool',
      suspects: [
        { id: 'cool', label: 'The steam is not hot enough any more' },
        { id: 'pressure', label: 'The boiler pressure has dropped', wouldBe: { steamBar: 72 }, why: ({ seen, n }) => `They raised a pressure that was never low. It arrives at ${n(seen.inputs.steamBar, 0)} bar.` },
        { id: 'salt', label: 'Salt is blocking the blades', wouldBe: { saltPct: 75 }, why: ({ seen, n }) => `They washed clean blades. ${n(seen.steamKgS, 1)} kilos of steam get through every second. Nothing is blocked.` },
      ],
      diagnosis: ({ seen, well, n }) => `Cooler steam saves gas, and then it rains. ${n(seen.exhaustWetPct, 0)} % of it is water by the last row, where it used to be ${n(well.exhaustWetPct, 0)} %. That sound is drops hitting blades that move as fast as sound. The cake was paid for with a set of blades.`,
      todo: ({ well, n }) => `Bring Steam temperature back to ${n(well.inputs.steamC, 0)} °C.`,
      finds: { last_blades: () => 'The front edges feel rough already, like a file.' },
      recovery: [dry, powerBack],
    },
    {
      id: 'st101-argue', title: 'Two gauges, one lie?', headline: 'Pressure up, power down. Somebody wants to replace a gauge.',
      story: ({ seen, well, n }) => `Power has sunk to ${n(mw(seen), 1)} MW over the winter. Yet the first row gauge has climbed from ${n(well.inletBar, 0)} to ${n(seen.inletBar, 0)} bar. More pressure and less power: one of them must be lying. There is a new gauge on order.`,
      fault: { saltPct: 85 }, repair: { saltPct: 0 }, culprit: 'salt',
      suspects: [
        { id: 'valve', label: 'The governor valve has drifted shut', wouldBe: { valvePct: 42 }, why: ({ seen, n }) => `It stands at ${n(seen.inputs.valvePct, 0)} % open, where it was left. And if it had closed, that gauge would have fallen, not climbed.` },
        { id: 'vacuum', label: 'The vacuum is failing', wouldBe: { exhaustBar: 0.2 }, why: ({ seen, n }) => `The condenser reads ${n(seen.inputs.exhaustBar, 2)} bar. It is as empty as it should be.` },
        { id: 'salt', label: 'Something is baked on to the blades' },
      ],
      diagnosis: ({ seen, well, n }) => `Neither gauge lied. Salt from the boiler has narrowed the gaps between the blades. Steam queues up in front of them, so the pressure rises, and only ${n(seen.steamKgS, 0)} kilos a second get through instead of ${n(well.steamKgS, 0)}.`,
      todo: () => 'Wash them: bring Salt on the blades down to nothing. Then check the boiler water.',
      finds: { moving_blades: () => 'A white crust. Somebody licked a finger to be sure. Do not do that.', still_blades: () => 'The gaps are furred up like an old kettle.' },
      recovery: [powerBack, { label: 'Clean blades', value: READ.salt, ok: (r) => r.inputs.saltPct < 10 }],
    },
    {
      id: 'st101-warm', title: 'Warm to the touch', headline: 'The left bearing used to be too dull to mention.',
      story: ({ seen, well, n }) => `The bearing at the front runs at ${n(seen.bearingC, 0)} °C. Last month it was ${n(well.bearingC, 0)}. Power is perfect. Someone suggests a fan. Someone else says to slow the turbine down for a while and see.`,
      fault: { oilPct: 38 }, repair: { oilPct: 100 }, culprit: 'oil',
      suspects: [
        { id: 'hot', label: 'The steam is too hot', wouldBe: { steamC: 548 }, why: ({ seen, n }) => `The steam comes in at ${n(seen.inputs.steamC, 0)} °C. That is what it was built for.` },
        { id: 'oil', label: 'Too little oil is reaching it' },
        { id: 'load', label: 'The turbine is overloaded', wouldBe: { valvePct: 100, steamBar: 92 }, why: ({ seen, n }) => `They cut the load for a day. It was making ${n(mw(seen), 1)} MW, which is its ordinary work, and the bearing stayed just as hot.` },
      ],
      diagnosis: ({ seen, n }) => `The oil filter is full. Only ${n(seen.inputs.oilPct, 0)} % of the oil gets through, and oil is what carries the heat away. A fan cools the outside. The trouble is in a film thinner than a hair. A little less, and the soft lining melts.`,
      todo: () => 'Change the filter: bring Oil to the bearings back to full.',
      finds: { oil_pump: () => 'The pump sounds strained, as if it were drinking through a pinched straw.' },
      recovery: [cool, powerBack],
    },
  ],
};
