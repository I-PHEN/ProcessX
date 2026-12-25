/** Five calls and one job on the cooling tower. `validate:prove` fails if a lesson already shows one of them. */
import type { CoolingTowerInput, CoolingTowerResult } from '@/lib/coolingTower/schema';
import type { ProveSet } from '@/lib/prove/types';

const cold = { label: 'Cold water', unit: '°C', decimals: 1, read: (r: CoolingTowerResult) => r.coldC };

export const COOLING_TOWER_PROVE: ProveSet<CoolingTowerInput, CoolingTowerResult> = [
  {
    kind: 'call', id: 'autumn', title: 'Autumn fog', view: 'air', change: { airC: 20, humidityPct: 100 },
    scene: ({ from, to, n }) => `Autumn. The air has cooled from ${n(from.airC, 0)} to ${n(to.airC, 0)} °C, but there is fog, and it is ${n(to.humidityPct, 0)} % damp instead of ${n(from.humidityPct, 0)}.`,
    ask: 'How cold does the water go back?', gauge: { ...cold, range: [15, 45], close: 1.1 },
    why: ({ was, now, before, after, n }) => `${after}, where it was ${before}. The fog hides what matters: the wet thermometer fell from ${n(was.wetBulbC, 0)} to ${n(now.wetBulbC, 0)} degrees. That is less than the dry one fell, because the fog took part of the gift back. The tower follows the wet one.`,
    holds: (was, now) => now.coldC < was.coldC - 1.3 && was.wetBulbC - now.wetBulbC < 5 && was.inputs.airC - now.inputs.airC > 6,
  },
  {
    kind: 'call', id: 'two-errands', title: 'More of both', view: 'warm', change: { heatMW: 100, waterKgS: 2400 },
    scene: ({ from, to, n }) => `The station adds a second unit. The heat rises from ${n(from.heatMW, 0)} to ${n(to.heatMW, 0)} MW, and the water going round from ${n(from.waterKgS, 0)} to ${n(to.waterKgS, 0)} kg/s.`,
    ask: 'What does the warm water gauge settle at?', gauge: { label: 'Warm water', unit: '°C', decimals: 1, range: [25, 55], close: 1.4, read: (r) => r.hotC }, hardlyMoves: true,
    why: ({ was, now, before, after, n }) => `Hardly a change: ${after}, against ${before}. More water shares out more heat, so each kilo carries what it did before. And the tower answered with more wind, ${n(now.airKgS, 0)} kilos a second instead of ${n(was.airKgS, 0)}. It grew to fit the job.`,
    holds: (was, now) => Math.abs(now.hotC - was.hotC) < 1.4 && now.airKgS > was.airKgS + 80,
  },
  {
    kind: 'call', id: 'leaky-catcher', title: 'Two wrongs', view: 'pool', change: { drainKgS: 1, catcher: 'missing' },
    scene: ({ from, to, n }) => `Two mistakes in one week. The drop catcher is left out, and the drain is closed from ${n(from.drainKgS, 0)} to ${n(to.drainKgS, 0)} kg/s.`,
    ask: 'After a few weeks, how salty is the pool?', gauge: { label: 'Salt in the pool', unit: 'grams a litre', decimals: 1, range: [0, 5], close: 0.14, read: (r) => r.saltPpm / 1000 },
    why: ({ now, before, after, n }) => `Only ${after}, up from ${before}. The salt found another door: ${n(now.driftKgS, 1)} kilos of drops a second fly out of the top and take it along. The pool is saved, by raining on the neighbours. The gauge calls that good news. It is not.`,
    holds: (was, now) => now.saltPpm > was.saltPpm * 1.15 && now.saltPpm < 1700 && now.driftKgS > 3,
  },
  {
    kind: 'call', id: 'river-water', title: 'A dry week', view: 'overview', change: { airC: 34, humidityPct: 30, drainKgS: 4.5 },
    scene: ({ from, to, n }) => `A dry week, with ${n(to.airC, 0)} °C and only ${n(to.humidityPct, 0)} % dampness, where it was ${n(from.airC, 0)} and ${n(from.humidityPct, 0)}. To spare the river, the drain is closed from ${n(from.drainKgS, 0)} to ${n(to.drainKgS, 1)} kg/s.`,
    ask: 'How much river water does the tower need now?', gauge: { label: 'River water', unit: 'kilos a second', decimals: 1, range: [20, 50], close: 1.6, read: (r) => r.topUpKgS }, hardlyMoves: true,
    why: ({ was, now, before, after, n }) => `About what it always took: ${after}, against ${before}. Dry air drinks more, so ${n(now.cloudKgS - was.cloudKgS, 1)} kilos a second more leave as cloud, and the drain gave up nearly as much. But look at the pool: ${n(now.saltPpm / 1000, 1)} grams of salt a litre, up from ${n(was.saltPpm / 1000, 1)}. That was the last bit of slack.`,
    holds: (was, now) => Math.abs(now.topUpKgS - was.topUpKgS) < 1.6 && now.cloudKgS > was.cloudKgS + 2 && now.saltPpm > 1.4 * was.saltPpm && now.crustPct < 1,
  },
  {
    kind: 'call', id: 'patchy-winter', title: 'Patchy, but winter', view: 'packing', change: { spraysBlockedPct: 45, airC: 14 },
    scene: ({ from, to, n }) => `${n(to.spraysBlockedPct, 0)} % of the sprays are blocked. Nobody has noticed, because winter is coming and the air is at ${n(to.airC, 0)} °C instead of ${n(from.airC, 0)}.`,
    ask: 'What does the cold water gauge say?', gauge: { ...cold, range: [10, 45], close: 1.6 },
    why: ({ was, now, before, after, n }) => `${after}, even better than the usual ${before}. That is why nobody noticed. But the water is ${n(now.gapC, 0)} degrees above the coldest possible, where it should be ${n(was.gapC, 0)} or so. The cold air is paying for the blocked sprays. In summer it will stop paying.`,
    holds: (was, now) => now.coldC < was.coldC - 1.6 && now.gapC > was.gapC + 3,
  },
  {
    kind: 'job', id: 'dry-river', title: 'The river is low', view: 'overview', start: { airC: 31, humidityPct: 55, drainKgS: 12 },
    scene: 'The river is low, and the town asks you to take less from it. The turbine still needs its cold water, and the packing must stay clean.',
    ask: 'Use only Drain and Water going round.',
    goals: [
      { label: 'River water', unit: 'kilos a second', decimals: 1, read: (r) => r.topUpKgS, max: 35 },
      { label: 'Salt in the pool', unit: 'grams a litre', decimals: 1, read: (r) => r.saltPpm / 1000, max: 1.6 },
      { label: 'The turbine makes', unit: 'MW', decimals: 1, read: (r) => r.turbineMW, min: 39 },
    ],
    mayMove: ['drainKgS', 'waterKgS'], solution: { drainKgS: 5, waterKgS: 2000 },
    why: ({ was, now, n }) => `The river gives ${n(now.topUpKgS, 0)} kilos a second instead of ${n(was.topUpKgS, 0)}. All of the saving came from the drain, and you stopped before the salt could settle, at ${n(now.saltPpm / 1000, 1)} grams a litre. The ${n(now.cloudKgS, 0)} kilos that leave as cloud are the price of the cold. Nobody can save those.`,
  },
];
