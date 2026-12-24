import type { DecanterInput, DecanterResult } from '@/lib/decanter/schema';
import { D101, DECANTER_SPEC } from '@/lib/decanter/solver';
import type { ProveSet } from '@/lib/prove/types';

const left = { label: 'Glycerol left in the fuel', unit: '%', decimals: 2, read: (r: DecanterResult) => r.glycerolInBiodieselPct };

/** `validate:prove` fails if any of these is something the lab's lessons already show. */
export const DECANTER_PROVE: ProveSet<DecanterInput, DecanterResult> = [
  {
    kind: 'call',
    id: 'gentle-pump',
    title: 'A gentler pump',
    view: 'inlet',
    change: { dropletMicron: 360 },
    scene: ({ from, to, n }) => `The old pump upstream is swapped for a gentle one. The glycerol drops now arrive ${n(to.dropletMicron, 0)} thousandths of a millimetre wide instead of ${n(from.dropletMicron, 0)}.`,
    ask: 'How fast do they fall?',
    gauge: { label: 'Speed of a falling drop', unit: 'mm/s', decimals: 2, range: [0, 8], close: 0.35, read: (r) => r.medianSettleMmS },
    why: ({ before, after }) => `Four times as fast, not twice: ${before} becomes ${after}. A drop twice as wide is eight times as heavy, and the fuel holds it back only twice as hard.`,
    holds: (was, now) => Math.abs(now.medianSettleMmS / was.medianSettleMmS - 4) < 0.01 && now.inputs.dropletMicron === 2 * was.inputs.dropletMicron,
  },
  {
    kind: 'call',
    id: 'pump-pays',
    title: 'Pushing your luck',
    view: 'weir',
    change: { feedFlowM3h: 8, dropletMicron: 360 },
    scene: ({ from, to, n }) => `The gentle pump goes so well that the boss doubles the feed as well, from ${n(from.feedFlowM3h, 0)} to ${n(to.feedFlowM3h, 0)} m³ an hour.`,
    ask: 'Against the old pump at the old feed, how much glycerol is left in the fuel?',
    gauge: { ...left, range: [0, 1], close: 0.08 },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `Even less than before: ${after}, against ${before}. The fuel gets ${n(now.residenceLightMin, 0)} minutes instead of ${n(was.residenceLightMin, 0)}, but the drops fall four times as fast. Half the time, and still a win.`,
    holds: (was, now) => now.glycerolInBiodieselPct < was.glycerolInBiodieselPct && now.medianSettleMmS / was.medianSettleMmS > 3.9 && now.residenceLightMin / was.residenceLightMin > 0.45,
  },
  {
    kind: 'call',
    id: 'twice-the-glycerol',
    title: 'Twice the glycerol',
    view: 'outlets',
    change: { glycerolVolPct: 24 },
    scene: ({ from, to, n }) => `A new recipe brings twice the glycerol: ${n(to.glycerolVolPct, 0)} % of the feed instead of ${n(from.glycerolVolPct, 0)}. The controls keep the line between the layers where it is.`,
    ask: 'How far open is the glycerol valve now?',
    gauge: { label: 'Glycerol valve open', unit: '%', decimals: 0, range: [0, 100], close: 6, read: (r) => r.valveOpeningPct },
    why: ({ before, after }) => `Only from ${before} to ${after}, for twice the glycerol. This valve lets a little more through with each turn at first, and a lot more near the end. So it looks nearly wide open, and it is still passing only about half of what it can.`,
    holds: (was, now) => now.heavyFeedM3h / was.heavyFeedM3h > 1.99 && now.valveOpeningPct / was.valveOpeningPct < 1.35 && Math.abs(now.interfacePct - was.interfacePct) < 0.01 && Math.abs(now.streams.heavy.volM3h / D101.valveMaxM3h - 0.5) < 0.06,
  },
  {
    kind: 'call',
    id: 'higher-line',
    title: 'A higher line',
    view: 'interface',
    change: { interfaceSetPct: 50 },
    scene: ({ from, to, n }) => `Someone raises the line between the layers, from ${n(from.interfaceSetPct, 0)} % of the tank to ${n(to.interfaceSetPct, 0)} %. The flow stays the same.`,
    ask: 'How long does the fuel get to clear?',
    gauge: { label: 'Time for the fuel', unit: 'min', decimals: 0, range: [0, 60], close: 4, read: (r) => r.residenceLightMin },
    why: ({ was, now, before, after, n }) =>
      `It drops from ${before} to ${after}. The fuel now has less of the tank to itself, so the same flow has to hurry through. What is left in it climbs from ${n(was.glycerolInBiodieselPct, 2)} to ${n(now.glycerolInBiodieselPct, 2)} %.`,
    holds: (was, now) => now.clearLightVolM3 < was.clearLightVolM3 * 0.75 && now.glycerolInBiodieselPct > was.glycerolInBiodieselPct * 2,
  },
  {
    kind: 'call',
    id: 'cold-but-gentle',
    title: 'Cold, but gentle',
    view: 'inlet',
    change: { tempC: 25, dropletMicron: 255 },
    scene: ({ from, to, n }) => `The heater fails, and the feed comes in at ${n(to.tempC, 0)} °C instead of ${n(from.tempC, 0)}. Luckily somebody has just slowed the pump, so the drops are ${n(to.dropletMicron, 0)} thousandths of a millimetre wide, not ${n(from.dropletMicron, 0)}.`,
    ask: 'How fast does a drop fall now?',
    gauge: { label: 'Speed of a falling drop', unit: 'mm/s', decimals: 2, range: [0, 3], close: 0.15, read: (r) => r.medianSettleMmS },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `As fast as ever: ${after}, against ${before}. Cold fuel is ${n(now.props.muLightPaS / was.props.muLightPaS, 1)} times as thick, but drops ${n(now.inputs.dropletMicron / was.inputs.dropletMicron, 1)} times as wide make up for all of it. Width counts twice over.`,
    holds: (was, now) => Math.abs(now.medianSettleMmS - was.medianSettleMmS) < 0.1 && Math.abs((now.inputs.dropletMicron / was.inputs.dropletMicron) ** 2 - now.props.muLightPaS / was.props.muLightPaS) < 0.12,
  },
  {
    kind: 'job',
    id: 'cheap-recipe',
    title: 'The cheap recipe',
    view: 'overview',
    start: { glycerolVolPct: 20, dropletMicron: 130 },
    scene: 'A cheaper recipe brings more glycerol, in finer drops, and the fuel has started to fail. The recipe stays.',
    ask: 'Use only the interface (the line between the layers) and the feed temperature.',
    goals: [
      { ...left, max: DECANTER_SPEC.maxGlycerolInBiodieselPct },
      { label: 'Fuel lost with the glycerol', unit: '%', decimals: 1, read: (r) => r.biodieselInGlycerolPct, max: DECANTER_SPEC.maxBiodieselInGlycerolPct },
    ],
    mayMove: ['interfaceSetPct', 'tempC'],
    solution: { interfaceSetPct: 22, tempC: 62 },
    why: ({ was, now, n }) =>
      `From ${n(was.glycerolInBiodieselPct, 2)} to ${n(now.glycerolInBiodieselPct, 2)} %. You could not change the drops, so you changed what they fall through and how long they have: thinner, warmer fuel, and ${n(now.residenceLightMin, 0)} minutes to clear instead of ${n(was.residenceLightMin, 0)}.`,
  },
];
