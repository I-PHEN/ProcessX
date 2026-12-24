import type { HeatExchangerInput, HeatExchangerResult } from '@/lib/heatExchanger/schema';
import { HX_SPEC_MAX_SHELL_DP, HX_SPEC_MAX_TH_OUT, HX_SPEC_MAX_TUBE_DP } from '@/lib/heatExchanger/compare';
import type { ProveSet } from '@/lib/prove/types';

const out = { label: 'Hot side, leaving', unit: '°C', decimals: 0, read: (r: HeatExchangerResult) => r.tHotOutC };
const drop = { label: 'Push lost in the tubes', unit: 'kPa', decimals: 0, read: (r: HeatExchangerResult) => r.tubeSide.deltaPTubeKPa };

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
    id: 'scale',
    title: 'Scale on the tubes',
    view: 'bundle',
    change: { foulingFactor: 0.0015 },
    scene: () => 'Nobody cleans it for a year, and the scale on the tubes grows to ten times what it was.',
    ask: 'How warm is the toluene when it leaves?',
    gauge: { ...out, range: [40, 125], close: 4 },
    why: ({ was, now, before, after, n }) =>
      `${after}, up from ${before}. The crust is thin, but heat has to cross it. It was ${n(was.resistances.foulingPct, 0)} % of what holds the heat back, and now it is ${n(now.resistances.foulingPct, 0)} %.`,
    holds: (was, now) => now.tHotOutC > was.tHotOutC + 12 && now.resistances.foulingPct > 45,
  },
  {
    kind: 'call',
    id: 'plugged',
    title: 'Half the tubes shut',
    view: 'bonnet',
    change: { pluggedTubePct: 50 },
    scene: () => 'Leaking tubes are plugged until only half are left. The same water has to fit through them.',
    ask: 'How much push does the water lose on the way through?',
    gauge: { ...drop, range: [0, 80], close: 5 },
    why: ({ was, now, before, after, n }) =>
      `Nearly five times as much: ${after}, not ${before}. In half the tubes the water must run twice as fast, ${n(now.tubeSide.vTubeMs, 1)} m/s instead of ${n(was.tubeSide.vTubeMs, 1)}, and the loss grows much faster than the speed.`,
    holds: (was, now) => {
      const ratio = now.tubeSide.deltaPTubeKPa / was.tubeSide.deltaPTubeKPa;
      return ratio > 4.5 && ratio < 5 && Math.abs(now.tubeSide.vTubeMs / was.tubeSide.vTubeMs - 2) < 0.03;
    },
  },
  {
    kind: 'call',
    id: 'few-baffles',
    title: 'Too few baffles',
    view: 'baffles',
    change: { baffleCount: 3 },
    scene: ({ from, to, n }) => `The bundle is rebuilt with ${n(to.baffleCount, 0)} baffles instead of ${n(from.baffleCount, 0)}. The tubes are as good as new.`,
    ask: 'How warm is the toluene when it leaves?',
    gauge: { ...out, range: [40, 125], close: 4 },
    why: ({ was, now, before, after, n }) =>
      `${after}, up from ${before}. The baffles make the toluene weave across the tubes. With so few it drifts along at ${n(now.bellDelaware.vShellMs, 2)} m/s instead of ${n(was.bellDelaware.vShellMs, 2)}, and lazy liquid gives up its heat slowly.`,
    holds: (was, now) => now.tHotOutC > was.tHotOutC + 12 && now.bellDelaware.vShellMs < was.bellDelaware.vShellMs * 0.5,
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
    id: 'until-the-clean',
    title: 'Hold on until the clean',
    view: 'overview',
    start: { foulingFactor: 0.0007 },
    scene: 'The tubes have scaled up and the toluene is leaving too warm. The clean is a month away.',
    ask: 'Use only the cooling water flow and the segmental baffles.',
    goals: [
      { ...out, decimals: 1, max: HX_SPEC_MAX_TH_OUT - 5 },
      { ...drop, max: HX_SPEC_MAX_TUBE_DP },
      { label: 'Push lost in the shell', unit: 'kPa', decimals: 0, read: (r) => r.bellDelaware.deltaPShellKPa, max: HX_SPEC_MAX_SHELL_DP },
    ],
    mayMove: ['mColdKgS', 'baffleCount'],
    solution: { mColdKgS: 20, baffleCount: 14 },
    why: ({ was, now, n }) =>
      `Down from ${n(was.tHotOutC, 1)} to ${n(now.tHotOutC, 1)} °C. Water alone runs out of help, and the tubes run out of push to give. More baffles speed up the toluene, which was the slow side all along.`,
  },
];
