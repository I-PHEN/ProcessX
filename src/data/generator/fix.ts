/** Five generators that somebody else upset. Every digit goes through `n`; `validate:fix` proves each case. */
import type { FixSet, RecoveryRow } from '@/lib/fix/types';
import { READ } from '@/lib/generator/parts';
import type { GeneratorInput, GeneratorResult } from '@/lib/generator/schema';
import { GENERATOR_MACHINE_BLOCK } from '@/lib/machine/blocks/generatorBlock';

type Row = RecoveryRow<GeneratorResult>;
const coolCoils: Row = { label: 'Coils cool', value: READ.coil, ok: (r) => r.coilC < 100 };
const safeLean: Row = { label: 'A firm grip', value: READ.lean, ok: (r) => r.trip === null && r.leanDeg < 45 };
const power: Row = { label: 'Sending its power', value: READ.power, ok: (r) => r.powerMW > 38.5 };
const helps: Row = { label: 'Helping the grid', value: READ.support, ok: (r) => r.supportMVAr > 22 };

export const GENERATOR_FIX: FixSet<GeneratorInput, GeneratorResult> = {
  // Power counted as the steam behind it: about 3.35 tonnes a megawatt-hour, at a hundred dollars a megawatt-hour.
  hour: { tonnes: (r) => r.powerMW * 3.35, of: 'steam turned into light', usdPerTonne: 8 },
  inside: ['magnet', 'magnet_coil', 'coils', 'iron', 'fan'],
  failures: GENERATOR_MACHINE_BLOCK.evaluateFailures,
  cases: [
    {
      id: 'g101-saver', title: 'The energy-saving award', headline: 'It runs cooler than ever. The new manager is delighted.',
      story: ({ seen, well, n }) => `The coils used to sit at ${n(well.coilC, 0)} °C. Now it is ${n(seen.coilC, 0)}, at the same power, and there is talk of an award. Only the oldest operator is unhappy. Last night a big motor started up in town, and she swears the whole machine wobbled.`,
      fault: { fieldPct: 63 }, repair: { fieldPct: 100 }, culprit: 'field',
      suspects: [
        { id: 'push', label: 'The turbine is pushing less than it says', wouldBe: { shaftMW: 33 }, why: ({ seen, n }) => `They spent a day on the turbine. It gives ${n(seen.inputs.shaftMW, 0)} MW, exactly what it says.` },
        { id: 'field', label: 'Somebody turned the magnet down' },
        { id: 'short', label: 'The magnet’s coil has shorted turns', wouldBe: { shortedPct: 25 }, why: ({ seen, well, n }) => `They pulled the magnet out and found it perfect. A shorted coil runs hot, and this one was at ${n(seen.magnetC, 0)} °C, cooler than its usual ${n(well.magnetC, 0)}.` },
      ],
      diagnosis: ({ seen, well, n }) => `Less field, less heat: that part is true. But the magnet could hold ${n(well.gripMW, 0)} MW before, and now ${n(seen.gripMW, 0)}, with ${n(seen.inputs.shaftMW, 0)} pushing on it. It leans ${n(seen.leanDeg, 0)} degrees. One bump on the grid and it would have let go. The wobble was the warning.`,
      todo: () => 'Bring Field current back to its design value. Then explain to the manager, gently, what a grip is.',
      finds: { field_supply: () => 'A sticky note on the dial: "Please leave it here, saves energy!" With a smiley.' },
      recovery: [safeLean, helps, power],
    },
    {
      id: 'g101-summer-fever', title: 'A fever', headline: 'The coils are getting hotter every week. Nobody changed the load.',
      story: ({ seen, well, n }) => `Coils at ${n(seen.coilC, 0)} °C. In spring it was ${n(well.coilC, 0)}. The river is no warmer, the load is the same, and the coolers were serviced a month ago. The next step is to run at half power until autumn.`,
      fault: { dustPct: 50 }, repair: { dustPct: 0 }, culprit: 'dust',
      suspects: [
        { id: 'dust', label: 'The air passages are full of dust' },
        { id: 'water', label: 'Too little water runs through the coolers', wouldBe: { coolingPct: 28 }, why: ({ seen, n }) => `They bled every pipe. ${n(seen.inputs.coolingPct, 0)} % of the water was getting through before, and it still is.` },
        { id: 'load', label: 'It is carrying too much', wouldBe: { shaftMW: 48, fieldPct: 112 }, why: ({ seen, n }) => `They cut the load for a week. The coils carried ${n(seen.currentKA * 1000, 0)} amps, which is an ordinary day for them.` },
      ],
      diagnosis: ({ seen, n }) => `The cold is there. It just cannot reach the copper. Dust has closed ${n(seen.inputs.dustPct, 0)} % of the gaps in the iron, so the air slides past instead of going through. It is a coat, and somebody has to take it off.`,
      todo: () => 'Stop it, open it and clean it: bring Dust in the air passages down to nothing.',
      finds: { iron: () => 'A grey felt in every gap. You could knit with it.', fan: () => 'It is blowing hard, against a closed door.' },
      recovery: [coolCoils, power],
    },
    {
      id: 'g101-valve', title: 'After the painters left', headline: 'The hall looks beautiful. The needle does not.',
      story: ({ seen, well, n }) => `The painters finished on Friday. On Saturday the coils were at ${n(seen.coilC, 0)} °C instead of ${n(well.coilC, 0)}, and the magnet’s coil had climbed as well. The first idea was that paint had got into the air passages.`,
      fault: { coolingPct: 26 }, repair: { coolingPct: 100 }, culprit: 'water',
      suspects: [
        { id: 'dust', label: 'Paint and dust are blocking the air', wouldBe: { dustPct: 48 }, why: ({ seen, n }) => `They opened it up and found the passages clean: ${n(seen.inputs.dustPct, 0)} % blocked. Three days gone.` },
        { id: 'weather', label: 'The cooling water is arriving warm', wouldBe: { coolantC: 42 }, why: ({ seen, n }) => `It arrives at ${n(seen.inputs.coolantC, 0)} °C, the same as every other week this month.` },
        { id: 'water', label: 'A water valve was left half shut' },
      ],
      diagnosis: ({ seen, n }) => `Somebody closed a valve to paint the pipe, and painted the handle too. Only ${n(seen.inputs.coolingPct, 0)} % of the water gets through. The air goes round and round and never cools down, so everything inside is warmer by the same amount.`,
      todo: () => 'Open Cooling water fully. Then scrape the paint off the handle.',
      finds: { air_coolers: () => 'The outlet pipe is hot enough to notice. Fresh green paint on the valve, and a thumbprint in it.' },
      recovery: [coolCoils, power],
    },
    {
      id: 'g101-appetite', title: 'A growing appetite', headline: 'The same field as ever. A little less machine every month.',
      story: ({ seen, well, n }) => `The field dial has not moved in a year. Yet the magnet could once hold ${n(well.gripMW, 0)} MW, and now it can hold ${n(seen.gripMW, 0)}. It gives the grid less help, and the neighbours complain of dim lights. The plan is to turn the dial up and forget about it.`,
      fault: { shortedPct: 20 }, repair: { shortedPct: 0 }, culprit: 'short',
      suspects: [
        { id: 'dial', label: 'The field supply is giving less than it shows', wouldBe: { fieldPct: 80 }, why: ({ seen, n }) => `They fitted a new one. It gives ${n(seen.inputs.fieldPct, 0)} %, and so did the old one. And a weak supply would have made the magnet’s coil cooler, not hotter.` },
        { id: 'short', label: 'Turns inside the magnet’s coil are touching' },
        { id: 'dust', label: 'Dust is smothering the magnet', wouldBe: { dustPct: 30 }, why: ({ seen, n }) => `They cleaned a clean machine: ${n(seen.inputs.dustPct, 0)} % blocked. And dust would have warmed the copper coils too.` },
      ],
      diagnosis: ({ seen, n }) => `Current is going into the magnet, and part of it takes a short cut. ${n(seen.inputs.shortedPct, 0)} % of the turns do nothing, and the rest are at ${n(seen.magnetC, 0)} °C. Turning up the dial would have hidden it, and cooked what was left.`,
      todo: () => 'Plan a stop and have the coil re-insulated: bring Shorted turns down to nothing.',
      finds: { bearings: () => 'A faint shiver, once every turn. One side of the magnet is warmer than the other.' },
      recovery: [safeLean, helps, { label: 'Magnet coil sound', value: READ.magnetC, ok: (r) => r.magnetC < 100 }],
    },
    {
      id: 'g101-good-neighbour', title: 'Too good a neighbour', headline: 'The town’s lights have never been brighter. Something smells of varnish.',
      story: ({ seen, well, n }) => `A line went down on the other side of town, and the voltage sagged. This generator has been holding it up for two days. The magnet’s coil is at ${n(seen.magnetC, 0)} °C, up from ${n(well.magnetC, 0)}. It is sending no more power than usual, so everyone is looking for a fault in the cooling.`,
      fault: { fieldPct: 127 }, repair: { fieldPct: 100 }, culprit: 'field',
      suspects: [
        { id: 'water', label: 'The cooling water is running low', wouldBe: { coolingPct: 24 }, why: ({ seen, n }) => `They took the coolers apart. ${n(seen.inputs.coolingPct, 0)} % of the water runs through them, as it should.` },
        { id: 'push', label: 'The turbine is pushing too hard', wouldBe: { shaftMW: 48 }, why: ({ seen, n }) => `The turbine gives ${n(seen.inputs.shaftMW, 0)} MW, an ordinary evening. They slowed it down for nothing.` },
        { id: 'field', label: 'The field has been turned up too far' },
      ],
      diagnosis: ({ seen, well, n }) => `Holding up the neighbours’ voltage takes no power, but it fills the copper: ${n(seen.currentKA * 1000, 0)} amps instead of ${n(well.currentKA * 1000, 0)}. The field is at ${n(seen.inputs.fieldPct, 0)} %. It was a kind thing to do, for an hour. After two days it is slowly cooking itself.`,
      todo: () => 'Bring Field current back to its design value, and ask another station to share the help.',
      finds: { magnet_coil: () => 'That sweet, burnt smell. That is insulation getting old in a hurry.' },
      recovery: [coolCoils, { label: 'Magnet coil cool', value: READ.magnetC, ok: (r) => r.magnetC < 105 }, power],
    },
  ],
};
