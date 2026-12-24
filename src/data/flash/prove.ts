import type { FlashInput, FlashResult } from '@/lib/flash/schema';
import type { ProveSet } from '@/lib/prove/types';

const recovered = { label: 'Raw material boiled off', unit: '%', decimals: 0, read: (r: FlashResult) => r.poRecoveryPct };

export const FLASH_PROVE: ProveSet<FlashInput, FlashResult> = [
  {
    kind: 'call',
    id: 'hot-but-weak',
    title: 'One helps, one hurts',
    view: 'vacuum',
    change: { feedTempC: 70, drumPressureBar: 0.3 },
    scene: ({ from, to, n }) => `The vacuum weakens, from ${n(from.drumPressureBar, 2)} to ${n(to.drumPressureBar, 2)} bar. To make up for it, the feed is heated from ${n(from.feedTempC, 0)} to ${n(to.feedTempC, 0)} °C.`,
    ask: 'How much of the leftover raw material boils off now?',
    gauge: { ...recovered, range: [0, 60], close: 4 },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `The same: ${before} then, ${after} now. A weaker vacuum means the liquid must be hotter before it boils, and hotter is just what you gave it. But look at the drum: it runs at ${n(now.core.tempC, 0)} °C instead of ${n(was.core.tempC, 0)}, and somebody pays for that heat.`,
    holds: (was, now) => Math.abs(now.poRecoveryPct - was.poRecoveryPct) < 1 && now.core.tempC > was.core.tempC + 10,
  },
  {
    kind: 'call',
    id: 'smaller-drum',
    title: 'A smaller drum',
    view: 'overview',
    change: { drumDiameterM: 0.8 },
    scene: ({ from, to, n }) => `To save steel, the next plant gets a drum ${n(to.drumDiameterM, 1)} m wide instead of ${n(from.drumDiameterM, 1)}. The same feed goes in.`,
    ask: 'How much liquid does the vapour carry up as spray?',
    gauge: { label: 'Spray', unit: 'kg/h', decimals: 1, range: [0, 8], close: 0.5, read: (r) => r.entrainedKgH },
    why: ({ was, now, before, after, n }) =>
      `Over ten times as much: ${after} instead of ${before}. A third off the width takes more than half off the area, so the vapour rises at ${n(now.vapourVelocityMs, 1)} m/s instead of ${n(was.vapourVelocityMs, 1)}. Drops that used to fall back now go up with it.`,
    holds: (was, now) => now.entrainedKgH > was.entrainedKgH * 10 && now.vapourVelocityMs / was.vapourVelocityMs > 2.2,
  },
  {
    kind: 'call',
    id: 'cooler-feed',
    title: 'Eight degrees cooler',
    view: 'inlet',
    change: { feedTempC: 44 },
    scene: ({ from, to, n }) => `The cooler before the drum works a little too well. The feed arrives at ${n(to.feedTempC, 0)} °C instead of ${n(from.feedTempC, 0)}.`,
    ask: 'How much of the raw material still boils off?',
    gauge: { ...recovered, range: [0, 60], close: 4 },
    why: ({ was, now, before, after, n }) =>
      `About half of what it was: ${before} drops to ${after}. The drum settles at nearly the same temperature either way, ${n(now.core.tempC, 0)} °C against ${n(was.core.tempC, 0)}. Only what the feed brings above that can be spent on boiling, and you have just taken away half of it.`,
    holds: (was, now) => now.poRecoveryPct / was.poRecoveryPct > 0.45 && now.poRecoveryPct / was.poRecoveryPct < 0.6 && Math.abs(now.core.tempC - was.core.tempC) < 1 && Math.abs(now.flashCoolingC / was.flashCoolingC - 0.5) < 0.05,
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
    id: 'busy-and-full',
    title: 'Busier, and fuller',
    view: 'liquid',
    change: { feedFlowKgH: 20000, levelSetPct: 75 },
    scene: ({ from, to, n }) => `The plant runs harder: ${n(to.feedFlowKgH, 0)} kg of feed an hour instead of ${n(from.feedFlowKgH, 0)}. To keep some time in hand, the drum is run fuller, at ${n(to.levelSetPct, 0)} % instead of ${n(from.levelSetPct, 0)}.`,
    ask: 'How long does the liquid stay in the drum now?',
    gauge: { label: 'Time in the drum', unit: 'min', decimals: 1, range: [0, 12], close: 0.6, read: (r) => r.residenceMin },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `Nearly as long as before: ${after} against ${before}. Half as much again flows through, but the fuller drum holds a third more. The price is at the top. The vapour is faster, and the spray it lifts goes from ${n(was.entrainedKgH, 1)} to ${n(now.entrainedKgH, 1)} kg/h.`,
    holds: (was, now) => Math.abs(now.residenceMin - was.residenceMin) < 0.6 && now.entrainedKgH > was.entrainedKgH * 4 && Math.abs(now.liquidM3h / was.liquidM3h - 1.48) < 0.05 && Math.abs((now.residenceMin * now.liquidM3h) / (was.residenceMin * was.liquidM3h) - 1.33) < 0.05,
  },
  {
    kind: 'job',
    id: 'cold-and-busy',
    title: 'Cold and busy',
    view: 'overview',
    start: { feedTempC: 44, feedFlowKgH: 15000 },
    scene: 'The feed is coming in cold and there is more of it than usual. Neither will change this week. Too little raw material is coming back.',
    ask: 'Use only the drum pressure and the level setpoint (how full the drum is).',
    goals: [
      { ...recovered, min: 27 },
      { label: 'Time in the drum', unit: 'min', decimals: 1, read: (r) => r.residenceMin, min: 6 },
      { label: 'Force of the jet at the inlet', unit: 'Pa', decimals: 0, read: (r) => r.inletMomentumPa, max: 6000 },
    ],
    mayMove: ['drumPressureBar', 'levelSetPct'],
    solution: { drumPressureBar: 0.1, levelSetPct: 75 },
    why: ({ was, now, n }) =>
      `${n(now.poRecoveryPct, 0)} % back instead of ${n(was.poRecoveryPct, 0)} %. Cold liquid still boils if you pull hard enough on it. Pull much harder than this, though, and the thin vapour takes up so much room that the feed bursts in too fast for the vanes.`,
  },
];
