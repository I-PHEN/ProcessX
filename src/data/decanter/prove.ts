import type { DecanterInput, DecanterResult } from '@/lib/decanter/schema';
import { DECANTER_SPEC } from '@/lib/decanter/solver';
import type { ProveSet } from '@/lib/prove/types';

const left = { label: 'Glycerol left in the fuel', unit: '%', decimals: 2, read: (r: DecanterResult) => r.glycerolInBiodieselPct };
const fall = { label: 'Speed of a falling drop', unit: 'mm/s', decimals: 2, read: (r: DecanterResult) => r.medianSettleMmS };

export const DECANTER_PROVE: ProveSet<DecanterInput, DecanterResult> = [
  {
    kind: 'call',
    id: 'half-the-drop',
    title: 'Half the drop',
    view: 'inlet',
    change: { dropletMicron: 90 },
    scene: ({ from, to, n }) => `A rough pump upstream chops the glycerol drops from ${n(from.dropletMicron, 0)} to ${n(to.dropletMicron, 0)} thousandths of a millimetre: half as wide.`,
    ask: 'How fast do they fall now?',
    gauge: { ...fall, range: [0, 2], close: 0.12 },
    why: ({ before, after }) => `A quarter as fast, not half: ${before} becomes ${after}. That is why a gentle pump upstream is worth more here than a bigger tank.`,
    holds: (was, now) => Math.abs(now.medianSettleMmS / was.medianSettleMmS - 0.25) < 0.01,
  },
  {
    kind: 'call',
    id: 'cold-morning',
    title: 'A cold morning',
    view: 'overview',
    change: { tempC: 25 },
    scene: ({ from, to, n }) => `The heater trips, and the feed arrives at ${n(to.tempC, 0)} °C instead of ${n(from.tempC, 0)}.`,
    ask: 'How fast do the drops fall now?',
    gauge: { ...fall, range: [0, 2], close: 0.12 },
    why: ({ before, after }) => `About half as fast: ${before} becomes ${after}. The drops are as heavy as ever, but cold fuel is nearly twice as thick, and they have to push through it.`,
    holds: (was, now) => Math.abs(now.medianSettleMmS / was.medianSettleMmS - 0.5) < 0.05 && now.props.muLightPaS > was.props.muLightPaS * 1.8,
  },
  {
    kind: 'call',
    id: 'blocked-plates',
    title: 'Blocked plates',
    view: 'plates',
    change: { plateFoulingPct: 100 },
    scene: () => 'The plate pack is completely blocked. The tank is still full, and the flow is unchanged.',
    ask: 'How much glycerol stays in the fuel?',
    gauge: { ...left, range: [0, 3], close: 0.25 },
    why: ({ was, now, before, after, n }) =>
      `${after}, up from ${before}. Between the plates a drop only has to fall a few centimetres. Without them it must cross the whole layer of fuel, so every drop under ${n(now.cutMicron, 0)} thousandths of a millimetre can escape, not just those under ${n(was.cutMicron, 0)}.`,
    holds: (was, now) => now.glycerolInBiodieselPct > was.glycerolInBiodieselPct * 10 && now.cutMicron > was.cutMicron * 1.5,
  },
  {
    kind: 'call',
    id: 'soap',
    title: 'Soap gets in',
    view: 'interface',
    change: { soapPpm: 5000 },
    scene: ({ from, to, n }) => `A bad batch brings soap: ${n(to.soapPpm, 0)} parts per million instead of ${n(from.soapPpm, 0)}.`,
    ask: 'How thick does the cloudy band grow?',
    gauge: { label: 'Cloudy band', unit: 'cm', decimals: 0, range: [0, 80], close: 7, read: (r) => r.bandM * 100 },
    why: ({ before, after }) =>
      `From ${before} to ${after}. Drops have to merge before they can join the layer below. Soap coats each one so they will not, and they pile up instead of clearing.`,
    holds: (was, now) => now.bandM > was.bandM * 10 && Math.abs(now.medianSettleMmS - was.medianSettleMmS) < 1e-6,
  },
  {
    kind: 'call',
    id: 'double-flow',
    title: 'Twice the flow',
    view: 'weir',
    change: { feedFlowM3h: 8 },
    scene: ({ from, to, n }) => `The feed doubles, from ${n(from.feedFlowM3h, 0)} to ${n(to.feedFlowM3h, 0)} m³ an hour.`,
    ask: 'How much glycerol stays in the fuel?',
    gauge: { ...left, range: [0, 1], close: 0.08 },
    why: ({ was, now, before, after, n }) =>
      `Five times as much: ${before} becomes ${after}. The fuel gets ${n(now.residenceLightMin, 0)} minutes to clear instead of ${n(was.residenceLightMin, 0)}, and it is the finest drops that needed the longest.`,
    holds: (was, now) => Math.abs(now.glycerolInBiodieselPct / was.glycerolInBiodieselPct - 5) < 0.3 && now.residenceLightMin < was.residenceLightMin * 0.55,
  },
  {
    kind: 'job',
    id: 'save-the-batch',
    title: 'Save the soapy batch',
    view: 'interface',
    start: { soapPpm: 5000 },
    scene: 'The soapy batch is in the tank, and the fuel is leaving off spec.',
    ask: 'Use only the interface (the line between the layers) and the feed temperature.',
    goals: [
      { ...left, max: DECANTER_SPEC.maxGlycerolInBiodieselPct },
      { label: 'Fuel lost with the glycerol', unit: '%', decimals: 1, read: (r) => r.biodieselInGlycerolPct, max: DECANTER_SPEC.maxBiodieselInGlycerolPct },
    ],
    mayMove: ['interfaceSetPct', 'tempC'],
    solution: { interfaceSetPct: 20 },
    why: ({ was, now, n }) =>
      `The fuel is down from ${n(was.glycerolInBiodieselPct, 2)} to ${n(now.glycerolInBiodieselPct, 2)} % glycerol. The cloudy band was crowding the outlet. Lower the line and the band drops with it, which leaves the fuel more clear room to finish.`,
  },
];
