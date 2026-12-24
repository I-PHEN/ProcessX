import type { HeatExchangerInput, HeatExchangerResult } from '@/lib/heatExchanger/schema';
import { HX_SPEC_MAX_SHELL_DP, HX_SPEC_MAX_TH_OUT, HX_SPEC_MAX_TUBE_DP } from '@/lib/heatExchanger/compare';
import type { ProveSet } from '@/lib/prove/types';

const out = { label: 'Hot side, leaving', unit: '°C', decimals: 0, read: (r: HeatExchangerResult) => r.tHotOutC };

export const HX_PROVE: ProveSet<HeatExchangerInput, HeatExchangerResult> = [
  {
    kind: 'call',
    id: 'double-water',
    title: 'Twice the water',
    view: 'overview',
    change: { mColdKgS: 24 },
    scene: ({ from, to, n }) => `The cooling water is doubled, from ${n(from.mColdKgS, 0)} to ${n(to.mColdKgS, 0)} kg a second.`,
    ask: 'How warm is the toluene when it leaves?',
    gauge: { ...out, range: [25, 90], close: 1.9 },
    why: ({ was, now, before, after, n }) =>
      `Only a little cooler: ${before} becomes ${after}. The water was never the slow part. Most of what holds the heat back, ${n(was.resistances.shellFilmPct, 0)} %, is on the toluene side of the tubes, and the pump now loses ${n(now.tubeSide.deltaPTubeKPa, 0)} kPa instead of ${n(was.tubeSide.deltaPTubeKPa, 0)}.`,
    holds: (was, now) => now.tHotOutC < was.tHotOutC && was.tHotOutC - now.tHotOutC < 7 && was.resistances.shellFilmPct > 60,
  },
  {
    kind: 'call',
    id: 'little-but-cold',
    title: 'Little, but cold',
    view: 'nozzles',
    change: { mColdKgS: 6, tColdInC: 12 },
    scene: ({ from, to, n }) => `In winter one of the two water pumps is switched off: ${n(to.mColdKgS, 0)} kg a second instead of ${n(from.mColdKgS, 0)}. But the river is now ${n(to.tColdInC, 0)} °C, not ${n(from.tColdInC, 0)}.`,
    ask: 'How warm is the toluene when it leaves?',
    gauge: { ...out, range: [30, 110], close: 3 },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `About the same: ${after}, against ${before}. Half the water leaves much warmer than it did, ${n(now.tColdOutC, 0)} °C instead of ${n(was.tColdOutC, 0)}, but it started colder. This winter the river does the second pump's work for free.`,
    holds: (was, now) => Math.abs(now.tHotOutC - was.tHotOutC) < 3 && now.tColdOutC > was.tColdOutC,
  },
  {
    kind: 'call',
    id: 'double-toluene',
    title: 'Twice the toluene',
    view: 'bundle',
    change: { mHotKgS: 14.4 },
    scene: ({ from, to, n }) => `Production doubles, and so does the toluene: ${n(to.mHotKgS, 1)} kg a second through the shell instead of ${n(from.mHotKgS, 1)}.`,
    ask: 'How much push does the toluene lose on the way through?',
    gauge: { label: 'Push lost in the shell', unit: 'kPa', decimals: 0, range: [0, 80], close: 5, read: (r) => r.bellDelaware.deltaPShellKPa },
    why: ({ was, now, before, after, n }) =>
      `Four times as much, not twice: ${after} instead of ${before}. Push a liquid through the same gaps twice as fast, and each turn round a baffle costs four times as much. The cooling falls behind too: it now leaves at ${n(now.tHotOutC, 0)} °C, not ${n(was.tHotOutC, 0)}.`,
    holds: (was, now) => Math.abs(now.bellDelaware.deltaPShellKPa / was.bellDelaware.deltaPShellKPa - 4) < 0.15 && now.tHotOutC > was.tHotOutC + 10,
  },
  {
    kind: 'call',
    id: 'double-everything',
    title: 'Twice of everything',
    view: 'overview',
    change: { mHotKgS: 14.4, mColdKgS: 24 },
    scene: () => 'Twice the toluene, and this time twice the water to go with it. The cooler itself is the same size.',
    ask: 'How much heat does it move now?',
    gauge: { label: 'Heat moved', unit: 'MW', decimals: 2, range: [0, 3], close: 0.15, read: (r) => r.dutyMW },
    why: ({ was, now, before, after, n }) =>
      `More, but not twice as much: ${before} becomes ${after}. Both liquids rush through the same tubes with half the time to trade heat, so the toluene leaves at ${n(now.tHotOutC, 0)} °C instead of ${n(was.tHotOutC, 0)}. To do twice the work, you need more steel as well.`,
    holds: (was, now) => now.dutyMW / was.dutyMW > 1.6 && now.dutyMW / was.dutyMW < 1.9 && now.tHotOutC > was.tHotOutC,
  },
  {
    kind: 'call',
    id: 'summer',
    title: 'A hot summer',
    view: 'nozzles',
    change: { tColdInC: 35 },
    scene: ({ from, to, n }) => `The river warms up, and the cooling water comes in at ${n(to.tColdInC, 0)} °C instead of ${n(from.tColdInC, 0)}.`,
    ask: 'How warm is the toluene when it leaves?',
    gauge: { ...out, range: [30, 100], close: 2 },
    why: ({ was, now, before, after, n }) =>
      `${before} becomes ${after}. Not degree for degree: the water warmed by ${n(now.tColdOutC - now.dutyW / now.cColdWK - (was.tColdOutC - was.dutyW / was.cColdWK), 0)} °C and the toluene by ${n(now.tHotOutC - was.tHotOutC, 0)}. But a cooler with little to spare in winter can miss its target in summer.`,
    holds: (was, now) => now.tHotOutC - was.tHotOutC > 5 && now.tHotOutC - was.tHotOutC < 8,
  },
  {
    kind: 'job',
    id: 'busy-summer',
    title: 'A busy summer',
    view: 'overview',
    start: { tColdInC: 32, mHotKgS: 9.5 },
    scene: 'The river is warm, the plant is busy, and the toluene is leaving too hot for the tank it goes to.',
    ask: 'Use only the cooling water flow and the segmental baffles.',
    goals: [
      { ...out, decimals: 1, max: HX_SPEC_MAX_TH_OUT - 5 },
      { label: 'Push lost in the tubes', unit: 'kPa', decimals: 0, read: (r) => r.tubeSide.deltaPTubeKPa, max: HX_SPEC_MAX_TUBE_DP },
      { label: 'Push lost in the shell', unit: 'kPa', decimals: 0, read: (r) => r.bellDelaware.deltaPShellKPa, max: HX_SPEC_MAX_SHELL_DP },
    ],
    mayMove: ['mColdKgS', 'baffleCount'],
    solution: { mColdKgS: 20, baffleCount: 14 },
    why: ({ was, now, n }) =>
      `Down from ${n(was.tHotOutC, 1)} to ${n(now.tHotOutC, 1)} °C. More water helps until the tubes run out of push to give. More baffles make the toluene weave faster across the tubes, and the toluene side is where most of the heat gets stuck.`,
  },
];
