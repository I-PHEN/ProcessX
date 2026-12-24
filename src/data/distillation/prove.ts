import type { DistillationInput, DistillationResult } from '@/lib/distillation/schema';
import type { ProveSet } from '@/lib/prove/types';

const purity = { label: 'Purity of the top product', unit: '%', decimals: 1, read: (r: DistillationResult) => r.xD * 100 };
const heat = { label: 'Heat at the bottom', unit: 'MW', decimals: 1, read: (r: DistillationResult) => r.QrMW };

export const DISTILLATION_PROVE: ProveSet<DistillationInput, DistillationResult> = [
  {
    kind: 'call',
    id: 'double-reflux',
    title: 'Twice the reflux',
    view: 'trays',
    change: { refluxRatio: 5 },
    scene: ({ from, to, n }) => `More liquid sent back down the column usually means a purer product. So the reflux is doubled, from ${n(from.refluxRatio, 1)} to ${n(to.refluxRatio, 1)}.`,
    ask: 'How pure is the top product now?',
    gauge: { ...purity, range: [60, 100], close: 3 },
    why: ({ was, now, before, after, n }) =>
      `Worse: ${before} falls to ${after}. The trays are now at ${n(now.hydraulics.maxJetFloodFrac * 100, 0)} % of what they can take, up from ${n(was.hydraulics.maxJetFloodFrac * 100, 0)} %. They flood, and rising vapour carries liquid up with it instead of cleaning it.`,
    holds: (was, now) => now.xD < was.xD && now.hydraulics.maxJetFloodFrac > 1 && was.hydraulics.maxJetFloodFrac < 0.85,
  },
  {
    kind: 'call',
    id: 'more-trays',
    title: 'Six more trays',
    view: 'reboiler',
    change: { stages: 20 },
    scene: ({ from, to, n }) => `The column is rebuilt with ${n(to.stages, 0)} trays instead of ${n(from.stages, 0)}. The product gets purer.`,
    ask: 'What does that cost in heat?',
    gauge: { ...heat, range: [3, 12], close: 0.5 },
    hardlyMoves: true,
    why: ({ was, now, after, n }) =>
      `Nothing: it still needs ${after}. The heat pays for the vapour, and there is no more of that than before. The purity goes from ${n(was.xD * 100, 1)} to ${n(now.xD * 100, 1)} % because the same vapour gets cleaned more times on the way up. You pay in steel, once.`,
    holds: (was, now) => Math.abs(now.QrMW - was.QrMW) < 0.05 && now.xD > was.xD,
  },
  {
    kind: 'call',
    id: 'greedy-top',
    title: 'Too much off the top',
    view: 'condenser',
    change: { distillateFrac: 0.6 },
    scene: ({ from, to, n }) => `Sales wants more product, so ${n(to.distillateFrac * 100, 0)} % of the feed is drawn off at the top instead of ${n(from.distillateFrac * 100, 0)} %.`,
    ask: 'How pure is it now?',
    gauge: { ...purity, range: [50, 100], close: 4 },
    why: ({ was, before, after, n }) =>
      `${before} falls to ${after}. The column was already catching ${n(was.benzeneRecovery * 100, 0)} % of the benzene in the feed. There is no more to take, so the extra is toluene.`,
    holds: (was, now) => was.benzeneRecovery > 0.95 && now.xD < was.xD - 0.15 && now.xDMaxMassBalance < 0.76,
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
    id: 'cold-feed',
    title: 'Cold feed',
    view: 'reboiler',
    change: { feedTempC: 30 },
    scene: ({ from, to, n }) => `The heater on the feed fails. It arrives at ${n(to.feedTempC, 0)} °C instead of ${n(from.feedTempC, 0)}.`,
    ask: 'How much heat does the bottom of the column need now?',
    gauge: { ...heat, range: [3, 12], close: 0.6 },
    why: ({ was, now, before, after, n }) =>
      `${after}, up from ${before}. The heat the feed used to bring now has to come from the bottom. The purity hardly notices, ${n(was.xD * 100, 1)} to ${n(now.xD * 100, 1)} %, so the steam bill is where you would see it.`,
    holds: (was, now) => now.QrMW > was.QrMW * 1.2 && Math.abs(now.xD - was.xD) < 0.01,
  },
  {
    kind: 'job',
    id: 'poor-feed',
    title: 'A poorer feed',
    view: 'overview',
    start: { zFeed: 0.32 },
    scene: 'A tanker brings feed with much less benzene in it, and the top product goes off spec.',
    ask: 'Use only the distillate split (the share drawn off at the top) and the reflux.',
    goals: [
      { ...purity, min: 95 },
      { label: 'Benzene lost at the bottom', unit: '%', decimals: 1, read: (r) => r.xB * 100, max: 5 },
    ],
    mayMove: ['distillateFrac', 'refluxRatio'],
    solution: { distillateFrac: 0.31, refluxRatio: 3.5 },
    why: ({ was, now, n }) =>
      `From ${n(was.xD * 100, 1)} to ${n(now.xD * 100, 1)} %. There was simply not enough benzene in the feed to fill that much product. Take less off the top first, and only then does reflux have something to polish.`,
  },
];
