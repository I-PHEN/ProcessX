/** Five cooling towers in trouble. Every digit goes through `n`; `validate:fix` proves each case. */
import type { FixSet, RecoveryRow } from '@/lib/fix/types';
import { READ } from '@/lib/coolingTower/parts';
import type { CoolingTowerInput, CoolingTowerResult } from '@/lib/coolingTower/schema';
import { COOLING_TOWER_MACHINE_BLOCK } from '@/lib/machine/blocks/coolingTowerBlock';

type Row = RecoveryRow<CoolingTowerResult>;
const cold: Row = { label: 'Cold water again', value: READ.cold, ok: (r) => r.coldC < 29 };
const power: Row = { label: 'The turbine is happy', value: READ.power, ok: (r) => r.turbineMW > 39.2 };
const clean: Row = { label: 'No crust growing', value: READ.crust, ok: (r) => r.crustPct < 1 };
const quiet: Row = { label: 'Nothing raining on the town', value: READ.drift, ok: (r) => r.driftKgS < 0.5 };
const noIce: Row = { label: 'No ice', value: READ.cold, ok: (r) => r.regime !== 'icing' };

export const COOLING_TOWER_FIX: FixSet<CoolingTowerInput, CoolingTowerResult> = {
  // Water cooled, at what it is worth to the turbine: about fifteen cents a tonne.
  hour: { tonnes: (r) => r.inputs.waterKgS * 3.6, of: 'water cooled', usdPerTonne: 0.15 },
  inside: ['packing', 'sprays', 'drop_catcher'],
  failures: COOLING_TOWER_MACHINE_BLOCK.evaluateFailures,
  cases: [
    {
      id: 'ct101-green', title: 'The green certificate', headline: 'A prize for saving water hangs in the office. Out here, it is getting warm.',
      story: ({ seen, well, n }) => `Three months ago the site won a prize for using less river water. Since then the water has gone back a little warmer every week. It is at ${n(seen.coldC, 1)} °C now, from ${n(well.coldC, 1)}. The weather has been the same the whole time.`,
      fault: { drainKgS: 0.6 }, repair: { drainKgS: 7 }, culprit: 'drain',
      suspects: [
        { id: 'sprays', label: 'The sprays are blocked', wouldBe: { spraysBlockedPct: 55 }, why: ({ seen, n }) => `They took every nozzle out. ${n(seen.inputs.spraysBlockedPct, 0)} % were blocked. The rain was fine all along.` },
        { id: 'drain', label: 'The drain has been closed too far' },
        { id: 'heat', label: 'The station is sending more heat than it says', wouldBe: { heatMW: 100 }, why: ({ seen, n }) => `The station sends ${n(seen.inputs.heatMW, 0)} MW, as it always did. And this tower would only have blown harder.` },
      ],
      diagnosis: ({ seen, well, n }) => `The saving came from the drain. It lets out ${n(seen.inputs.drainKgS, 1)} kilos a second now, not ${n(well.inputs.drainKgS, 0)}. The salt has nowhere to go: ${n(seen.saltPpm / 1000, 0)} grams in every litre of the pool, and stone in ${n(seen.crustPct, 0)} % of the packing. The prize is real. So is the crust.`,
      todo: ({ well, n }) => `Open the Drain again, to ${n(well.inputs.drainKgS, 0)} kg/s, and let the pool wash itself clean.`,
      finds: { packing: () => 'White stone in the gaps. You can snap a piece off, and it rings.', drain_valve: () => 'A padlock, and a little sign with a green leaf on it.' },
      recovery: [cold, clean, power],
    },
    {
      id: 'ct101-half', title: 'It looks just as wet', headline: 'Plenty of water, plenty of wind, and not enough cold.',
      story: ({ seen, well, n }) => `The water leaves at ${n(seen.coldC, 1)} °C instead of ${n(well.coldC, 1)}. The pumps are fine and the cloud looks grand. From the ground it rains as hard as ever. Last month a truckload of leaves blew into the open channel, and nobody thought much of it.`,
      fault: { spraysBlockedPct: 55 }, repair: { spraysBlockedPct: 0 }, culprit: 'sprays',
      suspects: [
        { id: 'weather', label: 'The air has turned damp', wouldBe: { humidityPct: 100, airC: 30 }, why: ({ seen, n }) => `They waited a week for better weather. The wet thermometer was at ${n(seen.wetBulbC, 1)} °C all along, an ordinary reading.` },
        { id: 'sprays', label: 'Half the sprays are blocked' },
        { id: 'crust', label: 'Salt has closed the packing', wouldBe: { drainKgS: 0.5 }, why: ({ seen, n }) => `They opened the drain wide for nothing. The pool holds ${n(seen.saltPpm / 1000, 1)} grams of salt a litre, as clean as it ever is.` },
      ],
      diagnosis: ({ seen, n }) => `Leaves got into the pipes and stopped ${n(seen.inputs.spraysBlockedPct, 0)} % of the nozzles. All the water now comes down through the rest, in ropes instead of rain. And the air, given the choice, goes up through the dry half, where nothing is in its way.`,
      todo: () => 'Clean the nozzles: bring Blocked sprays down to nothing. Then put a screen on the channel.',
      finds: { sprays: () => 'Brown leaves, neatly folded into the nozzles, as if somebody had packed them for winter.' },
      recovery: [cold, power],
    },
    {
      id: 'ct101-crack', title: 'A crack at dawn', headline: 'The coldest night in ten years. Everything on the wall looked wonderful.',
      story: ({ seen, n }) => `It was ${n(-seen.inputs.airC, 0)} degrees below zero. The water came back beautifully cold, and the night shift wrote "record" in the book. At six in the morning there was a crack like a gunshot from inside the tower. The first guess was the concrete.`,
      fault: { airC: -11, heatMW: 34 }, repair: { boardsPct: 85 }, culprit: 'ice',
      suspects: [
        { id: 'shell', label: 'The shell has cracked in the frost', clearedBy: { partIds: ['shell'], holds: (seen, well) => seen.airKgS > 0.8 * well.airKgS }, why: ({ seen, n }) => `They sent up climbers. The shell is whole. With a crack it would lose its pull, and it was drawing ${n(seen.airKgS, 0)} kilos of air a second, more than on a good day.` },
        { id: 'salt', label: 'The packing broke under salt', wouldBe: { drainKgS: 0.3 }, why: ({ seen, n }) => `They tested the pool: ${n(seen.saltPpm / 1000, 1)} grams a litre. There was hardly any salt in it at all.` },
        { id: 'ice', label: 'The frost boards were never put up' },
      ],
      diagnosis: ({ seen, n }) => `The record was the problem. With only ${n(seen.inputs.heatMW, 0)} MW of heat and the feet wide open, the water came off the packing at ${n(seen.coldC, 1)} °C, and at the edge it froze. Tonnes of ice hung there until something let go. A cooling tower can be too good at its job.`,
      todo: () => 'Close most of the way in with the Frost boards, and leave them up until the frost is over.',
      finds: { legs: () => 'Icicles as thick as an arm, all the way round. The biggest one is missing.', packing: () => 'A slab of it lies in the pool, still frozen to its ice.' },
      recovery: [noIce, { label: 'The pool is safe', value: READ.cold, ok: (r) => r.coldC >= 9 }],
    },
    {
      id: 'ct101-letters', title: 'Letters from the neighbours', headline: 'The tower has never run better. The postbox is full.',
      story: ({ seen, n }) => `After the big spring clean the water goes back at ${n(seen.coldC, 1)} °C, right where it should be. But the houses to the east write that their windows are white, and that two people on one street have the same cough. The site manager answers that a cloud is only water.`,
      fault: { catcher: 'missing' }, repair: { catcher: 'in place' }, culprit: 'catcher',
      suspects: [
        { id: 'catcher', label: 'The drop catcher was never put back' },
        { id: 'salt', label: 'The pool is far too salty', wouldBe: { drainKgS: 0.8 }, why: ({ seen, n }) => `They drained the whole pool. It held ${n(seen.saltPpm / 1000, 1)} grams a litre, cleaner than usual. That should have been a clue: something else was carrying salt away.` },
        { id: 'air', label: 'The tower is drawing too much air', wouldBe: { airC: 6, heatMW: 105 }, why: ({ seen, n }) => `They measured it. ${n(seen.airKgS, 0)} kilos a second, the same wind as ever.` },
      ],
      diagnosis: ({ seen, n }) => `A cloud is only water. But this is not only cloud. ${n(seen.driftKgS, 1)} kilos of pool water fly out of the top every second, in drops, with the salt and whatever grows in a warm pool. The slats that stop them are leaning against the fence, washed and very clean.`,
      todo: () => 'Set Drop catcher back to In place today. Then have the pool tested, and answer those letters properly.',
      finds: { drop_catcher: () => 'There is nothing here. You can look straight up and see the sky.' },
      recovery: [quiet, cold],
    },
    {
      id: 'ct101-pumps', title: 'Cheaper pumping', headline: 'The cold water is colder. The turbine is weaker. Nobody believes both.',
      story: ({ seen, well, n }) => `The water now goes back at ${n(seen.coldC, 1)} °C, colder than the usual ${n(well.coldC, 1)}. Yet the turbine makes ${n(seen.turbineMW, 1)} MW, down from ${n(well.turbineMW, 1)}. The turbine crew says the tower must be at fault. The tower crew points at its gauge and laughs.`,
      fault: { waterKgS: 900 }, repair: { waterKgS: 1900 }, culprit: 'pump',
      suspects: [
        { id: 'pump', label: 'Too little water is going round' },
        { id: 'sprays', label: 'Some of the sprays are blocked', wouldBe: { spraysBlockedPct: 40 }, why: ({ seen, n }) => `They cleaned clean nozzles. ${n(seen.inputs.spraysBlockedPct, 0)} % were blocked, and blocked sprays would have made the water warmer, not colder.` },
        { id: 'heat', label: 'The station is throwing away more heat', wouldBe: { heatMW: 104 }, why: ({ seen, n }) => `It sends ${n(seen.inputs.heatMW, 0)} MW, the same as last month. The turbine crew was right about that.` },
      ],
      diagnosis: ({ seen, well, n }) => `Both crews are right. Somebody switched off a pump to save power, so only ${n(seen.inputs.waterKgS, 0)} kilos a second go round. Each one is cooled better, and then has to carry twice the heat. It arrives back here at ${n(seen.hotC, 0)} °C instead of ${n(well.hotC, 0)}, and the condenser gets a hot bath.`,
      todo: ({ well, n }) => `Start the pump again: bring Water going round back to ${n(well.inputs.waterKgS, 0)} kg/s.`,
      finds: { warm_gauge: () => 'The needle is further round than anyone remembers. Nobody from the tower crew ever looks at this one.' },
      recovery: [power, { label: 'All the water going round', value: READ.water, ok: (r) => r.inputs.waterKgS > 1700 }],
    },
  ],
};
