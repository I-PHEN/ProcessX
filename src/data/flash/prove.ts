import type { FlashInput, FlashResult } from '@/lib/flash/schema';
import type { ProveSet } from '@/lib/prove/types';

const recovered = { label: 'Raw material boiled off', unit: '%', decimals: 0, read: (r: FlashResult) => r.poRecoveryPct };

export const FLASH_PROVE: ProveSet<FlashInput, FlashResult> = [
  {
    kind: 'call',
    id: 'weak-vacuum',
    title: 'Half the vacuum',
    view: 'vacuum',
    change: { drumPressureBar: 0.3 },
    scene: ({ from, to, n }) => `The vacuum weakens, and the pressure in the drum rises from ${n(from.drumPressureBar, 2)} to ${n(to.drumPressureBar, 2)} bar.`,
    ask: 'How much of the leftover raw material still boils off?',
    gauge: { ...recovered, range: [0, 60], close: 4 },
    why: ({ now, before, after, n }) =>
      `Almost none: ${after}, down from ${before}. At this pressure the liquid only starts to boil at ${n(now.feedBubbleAtDrumC, 1)} °C, and it arrives at about that. The vacuum was doing all the work.`,
    holds: (was, now) => now.poRecoveryPct < 2 && now.feedBubbleAtDrumC > 51 && now.feedBubbleAtDrumC < 52 && was.feedBubbleAtDrumC < 40,
  },
  {
    kind: 'call',
    id: 'deeper-vacuum',
    title: 'A deeper vacuum',
    view: 'vacuum',
    change: { drumPressureBar: 0.1 },
    scene: ({ from, to, n }) => `The vacuum deepens, from ${n(from.drumPressureBar, 2)} to ${n(to.drumPressureBar, 2)} bar. Nobody heats or cools the drum.`,
    ask: 'What temperature does the drum settle at?',
    gauge: { label: 'Inside the drum', unit: '°C', decimals: 1, range: [20, 60], close: 2, read: (r) => r.core.tempC },
    why: ({ was, now, before, after, n }) =>
      `It gets colder: ${before} falls to ${after}. Boiling needs heat, and the only heat here is in the liquid itself. More boils now (${n(now.vapourKgH, 0)} kg an hour, not ${n(was.vapourKgH, 0)}), so more heat is taken.`,
    holds: (was, now) => now.core.tempC < was.core.tempC && now.vapourKgH > was.vapourKgH,
  },
  {
    kind: 'call',
    id: 'hot-feed',
    title: 'Hotter feed',
    view: 'inlet',
    change: { feedTempC: 70 },
    scene: ({ from, to, n }) => `The feed arrives at ${n(to.feedTempC, 0)} °C instead of ${n(from.feedTempC, 0)}.`,
    ask: 'How much of the raw material boils off now?',
    gauge: { ...recovered, range: [0, 100], close: 5 },
    why: ({ was, now, before, after, n }) =>
      `More, but not all: ${before} becomes ${after}. Hotter liquid has more heat to spend on boiling. The catch is what else boils: ${n(now.meohToVapourPct, 0)} % of the methanol now leaves too, up from ${n(was.meohToVapourPct, 0)} %.`,
    holds: (was, now) => now.poRecoveryPct > was.poRecoveryPct && now.meohToVapourPct > was.meohToVapourPct * 1.5,
  },
  {
    kind: 'call',
    id: 'no-vanes',
    title: 'No inlet vanes',
    view: 'inlet',
    change: { inletDevice: 'none' },
    scene: () => 'The vanes at the inlet are taken out, so the feed shoots straight in.',
    ask: 'How much liquid does the vapour tear loose as spray?',
    gauge: { label: 'Spray', unit: 'kg/h', decimals: 1, range: [0, 25], close: 2, read: (r) => r.entrainedKgH },
    why: ({ was, now, before, after, n }) =>
      `A lot more: ${after}, up from ${before}. The jet is no stronger than it was, ${n(now.inletMomentumPa, 0)} Pa. But a bare pipe can only take ${n(now.inletMomentumLimitPa, 0)} before the jet breaks into fine drops, and the vanes could take ${n(was.inletMomentumLimitPa, 0)}.`,
    holds: (was, now) => now.entrainedKgH > was.entrainedKgH * 10 && Math.abs(now.inletMomentumPa - was.inletMomentumPa) < 1 && now.inletMomentumPa > now.inletMomentumLimitPa,
  },
  {
    kind: 'call',
    id: 'low-level',
    title: 'Running it low',
    view: 'liquid',
    change: { levelSetPct: 15 },
    scene: ({ from, to, n }) => `The liquid level is set to ${n(to.levelSetPct, 0)} % instead of ${n(from.levelSetPct, 0)} %.`,
    ask: 'How long does the liquid now stay in the drum?',
    gauge: { label: 'Time in the drum', unit: 'min', decimals: 1, range: [0, 8], close: 0.5, read: (r) => r.residenceMin },
    why: ({ now, before, after, n }) =>
      `About half as long: ${after}, not ${before}. The gauge does not start at the bottom of the drum, so ${n(now.levelPct, 0)} % on the dial is still ${n(now.levelM, 2)} m of liquid. You have half the time to act if the pump stops.`,
    holds: (was, now) => Math.abs(now.residenceMin / was.residenceMin - 0.5) < 0.05 && now.levelM > 0.3,
  },
  {
    kind: 'job',
    id: 'more-back',
    title: 'Win more back',
    view: 'overview',
    scene: 'Every bit of raw material that boils off here is used again. The plant wants more of it back.',
    ask: 'Use only the feed temperature and the drum pressure.',
    goals: [
      { ...recovered, min: 40 },
      { label: 'Force of the jet at the inlet', unit: 'Pa', decimals: 0, read: (r) => r.inletMomentumPa, max: 6000 },
    ],
    mayMove: ['feedTempC', 'drumPressureBar'],
    solution: { feedTempC: 65 },
    why: ({ was, now, n }) =>
      `${n(now.poRecoveryPct, 0)} % back instead of ${n(was.poRecoveryPct, 0)} %. Heat and vacuum both boil off more, but thin vapour takes up more room and rushes in harder. Heat gets you there with the gentler jet.`,
  },
];
