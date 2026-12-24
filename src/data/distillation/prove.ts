import type { DistillationInput, DistillationResult } from '@/lib/distillation/schema';
import type { ProveSet } from '@/lib/prove/types';

const purity = { label: 'Purity of the top product', unit: '%', decimals: 1, read: (r: DistillationResult) => r.xD * 100 };
const heat = { label: 'Heat at the bottom', unit: 'MW', decimals: 1, read: (r: DistillationResult) => r.QrMW };

export const DISTILLATION_PROVE: ProveSet<DistillationInput, DistillationResult> = [
  {
    kind: 'call',
    id: 'fair-swap',
    title: 'A fair swap',
    view: 'trays',
    change: { stages: 20, refluxRatio: 2 },
    scene: ({ from, to, n }) => `The column gets ${n(to.stages - from.stages, 0)} more trays, ${n(to.stages, 0)} in all. To save steam, less liquid is sent back down: a reflux of ${n(to.refluxRatio, 1)} instead of ${n(from.refluxRatio, 1)}.`,
    ask: 'How pure is the top product now?',
    gauge: { ...purity, range: [70, 100], close: 2 },
    hardlyMoves: true,
    why: ({ was, now, after, n }) =>
      `The same, ${after}. More trays wash the vapour more times, so each wash can be lighter. What did change is the heat at the bottom: ${n(now.QrMW, 1)} MW instead of ${n(was.QrMW, 1)}. You bought steel once and save steam every day.`,
    holds: (was, now) => Math.abs(now.xD - was.xD) < 0.005 && now.QrMW < was.QrMW * 0.9,
  },
  {
    kind: 'call',
    id: 'richer-feed',
    title: 'A gift of a feed',
    view: 'reboiler',
    change: { zFeed: 0.6 },
    scene: ({ from, to, n }) => `A supplier sends better feed at the same price: ${n(to.zFeed * 100, 0)} % benzene instead of ${n(from.zFeed * 100, 0)}. Nobody touches a setting.`,
    ask: 'How much of what leaves at the bottom is benzene?',
    gauge: { label: 'Benzene lost at the bottom', unit: '%', decimals: 0, range: [0, 50], close: 4, read: (r) => r.xB * 100 },
    why: ({ was, now, before, after, n }) =>
      `${after}, up from ${before}. The column still draws off the same amount at the top, and that is now too little to hold it all. The product hardly improves, ${n(was.xD * 100, 0)} to ${n(now.xD * 100, 0)} %, and the gift runs out at the bottom.`,
    holds: (was, now) => now.xB > was.xB * 8 && now.D === was.D && now.xD - was.xD < 0.03,
  },
  {
    kind: 'call',
    id: 'a-quarter-more',
    title: 'A quarter more',
    view: 'overview',
    change: { feedFlow: 625 },
    scene: ({ from, to, n }) => `Sales are good. The feed goes up by a quarter, from ${n(from.feedFlow, 0)} to ${n(to.feedFlow, 0)} kmol an hour, and everything else keeps its proportions. The product is as pure as ever.`,
    ask: 'How close to flooding are the trays now?',
    gauge: { label: 'How full the trays are', unit: '%', decimals: 0, range: [20, 120], close: 5, read: (r) => r.hydraulics.maxJetFloodFrac * 100 },
    why: ({ was, now, before, after, n }) =>
      `${after}, up from ${before}. A quarter more feed is a quarter more vapour through the same holes. The purity gives you no warning, ${n(was.xD * 100, 1)} then and ${n(now.xD * 100, 1)} now. It stays perfect right up to the day the trays flood.`,
    holds: (was, now) => Math.abs(now.hydraulics.maxJetFloodFrac / was.hydraulics.maxJetFloodFrac - 1.25) < 0.02 && Math.abs(now.xD - was.xD) < 0.002,
  },
  {
    kind: 'call',
    id: 'low-feed',
    title: 'Feed on the wrong tray',
    view: 'feed',
    change: { feedStage: 12 },
    scene: ({ from, to, n }) => `After a repair, the feed goes in at tray ${n(to.feedStage, 0)} instead of tray ${n(from.feedStage, 0)}, much nearer the bottom.`,
    ask: 'How pure is the top product now?',
    gauge: { ...purity, range: [70, 100], close: 2.5 },
    why: ({ was, now, before, after, n }) =>
      `${before} falls to ${after}, for the same heat. With so few trays left below the feed, benzene slips out at the bottom: ${n(now.xB * 100, 1)} % of what leaves there, up from ${n(was.xB * 100, 1)} %. What is lost below never reaches the top.`,
    holds: (was, now) => now.xD < was.xD - 0.05 && now.xB > was.xB * 2 && Math.abs(now.QrMW / was.QrMW - 1) < 0.03,
  },
  {
    kind: 'call',
    id: 'under-pressure',
    title: 'Under pressure',
    view: 'condenser',
    change: { feedPressureBar: 2.5 },
    scene: ({ from, to, n }) => `A vent valve sticks, and the whole column now runs at ${n(to.feedPressureBar, 1)} bar instead of ${n(from.feedPressureBar, 1)}.`,
    ask: 'How hot is it at the top now?',
    gauge: { label: 'Top of the column', unit: '°C', decimals: 0, range: [60, 140], close: 5, read: (r) => r.TtopC },
    why: ({ was, now, before, after, n }) =>
      `${after}, up from ${before}. Under more pressure everything boils hotter, the whole way up. It also brings benzene and toluene closer together, so they are harder to tell apart, and the purity slips from ${n(was.xD * 100, 1)} to ${n(now.xD * 100, 1)} %.`,
    holds: (was, now) => now.TtopC > was.TtopC + 15 && now.xD < was.xD - 0.01 && now.alpha < was.alpha,
  },
  {
    kind: 'job',
    id: 'keep-the-gift',
    title: 'Keep the gift',
    view: 'overview',
    start: { zFeed: 0.6 },
    scene: 'The better feed is here to stay, and good benzene is still running out at the bottom.',
    ask: 'Use only the distillate split (the share drawn off at the top) and the reflux.',
    goals: [
      { label: 'Benzene lost at the bottom', unit: '%', decimals: 1, read: (r) => r.xB * 100, max: 5 },
      { ...purity, min: 95 },
      { label: 'How full the trays are', unit: '%', decimals: 0, read: (r) => r.hydraulics.maxJetFloodFrac * 100, max: 85 },
    ],
    mayMove: ['distillateFrac', 'refluxRatio'],
    solution: { distillateFrac: 0.605 },
    why: ({ was, now, n }) =>
      `The loss is down from ${n(was.xB * 100, 0)} to ${n(now.xB * 100, 0)} %. There was more benzene to take, so you had to take more: ${n(now.inputs.distillateFrac * 100, 0)} % of the feed at the top instead of ${n(was.inputs.distillateFrac * 100, 0)}. Take much less than comes in and it is lost below. Take more, and toluene fills the gap.`,
  },
];
