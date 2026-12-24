import type { CstrInput, CstrResult } from '@/lib/cstr/schema';
import { CSTR_GEOMETRY } from '@/lib/cstr/schema';
import type { ProveSet } from '@/lib/prove/types';

const temp = { label: 'Inside the reactor', unit: '°C', decimals: 0, read: (r: CstrResult) => r.tempC };
const made = { label: 'Raw material turned into product', unit: '%', decimals: 0, read: (r: CstrResult) => r.conversion * 100 };

export const CSTR_PROVE: ProveSet<CstrInput, CstrResult> = [
  {
    kind: 'call',
    id: 'cold-feed',
    title: 'A cold night',
    view: 'overview',
    change: { feedTempC: 10 },
    scene: ({ from, to, n }) => `A cold night. The feed comes in at ${n(to.feedTempC, 0)} °C instead of ${n(from.feedTempC, 0)}. Nothing else changes.`,
    ask: 'Where does the temperature settle?',
    gauge: { ...temp, range: [0, 110], close: 6 },
    why: ({ was, now, before, after, n }) =>
      `The reaction goes out: ${before} falls to ${after}. It only runs because it keeps itself hot. A little cooler means a little slower, which means less heat, and it slides all the way down. Now ${n(now.conversion * 100, 0)} % turns into product, not ${n(was.conversion * 100, 0)} %.`,
    holds: (was, now) => now.tempC < 20 && now.conversion < 0.1 && was.conversion > 0.8,
  },
  {
    kind: 'call',
    id: 'half-cooling',
    title: 'Half the cooling',
    view: 'jacket',
    change: { coolantFlowKgS: 3.5 },
    scene: ({ from, to, n }) => `A cooling pump fails, and the water drops from ${n(from.coolantFlowKgS, 1)} to ${n(to.coolantFlowKgS, 1)} kg a second.`,
    ask: 'Where does the temperature settle?',
    gauge: { ...temp, range: [40, 130], close: 3 },
    why: ({ was, now, before, after, n }) =>
      `It rises from ${before} to ${after} and holds there. The slower water stays in the jacket longer and leaves warmer, at ${n(now.jacketOutletTempC, 0)} °C instead of ${n(was.jacketOutletTempC, 0)}, so half the water still carries most of the heat.`,
    holds: (was, now) => now.tempC > was.tempC && now.qJacketKW > was.qJacketKW * 0.8 && now.jacketOutletTempC > was.jacketOutletTempC,
  },
  {
    kind: 'call',
    id: 'stirrer-stops',
    title: 'The stirrer stops',
    view: 'internals',
    change: { agitatorRpm: 0 },
    scene: () => 'The stirrer trips. The cooling water keeps running at full flow.',
    ask: 'Where does the temperature settle?',
    gauge: { ...temp, range: [40, 130], close: 5 },
    why: ({ was, now, before, after, n }) =>
      `From ${before} to ${after}, with the cooling still on. Nothing sweeps the hot liquid against the wall any more, so the jacket only takes ${n(now.qJacketKW, 0)} kW instead of ${n(was.qJacketKW, 0)}. Losing the stirrer is losing the cooling.`,
    holds: (was, now) => now.tempC > was.tempC + 20 && now.qJacketKW < was.qJacketKW * 0.5,
  },
  {
    kind: 'call',
    id: 'slow-feed',
    title: 'Half the feed',
    view: 'discharge',
    change: { feedFlowM3s: 0.002 },
    scene: ({ from, to, n }) => `The feed is cut in half, from ${n(from.feedFlowM3s * 1000, 0)} to ${n(to.feedFlowM3s * 1000, 0)} litres a second. Everything stays inside twice as long.`,
    ask: 'How much turns into product now?',
    gauge: { ...made, range: [40, 100], close: 5 },
    why: ({ was, now, before, after, n }) =>
      `Less, not more: ${before} drops to ${after}. The feed is also the fuel. Half of it makes less heat, the reactor cools from ${n(was.tempC, 0)} to ${n(now.tempC, 0)} °C, and the slower reaction loses more than the extra time wins.`,
    holds: (was, now) => now.conversion < was.conversion && now.tempC < was.tempC - 20 && Math.abs(now.residenceTimeSec / was.residenceTimeSec - 2) < 0.02,
  },
  {
    kind: 'call',
    id: 'no-baffles',
    title: 'No baffles',
    view: 'internals',
    change: { bafflesInstalled: false },
    scene: ({ from, n }) => `The strips on the wall, the baffles, are left out after a clean. The stirrer still turns at ${n(from.agitatorRpm, 0)} rpm.`,
    ask: 'How long does it take to mix the tank?',
    gauge: { label: 'Time to mix', unit: 's', decimals: 0, range: [0, 60], close: 5, read: (r) => r.mixing.blendTime95Sec },
    why: ({ was, now, before, after, n }) =>
      `${after} instead of ${before}. Without the strips the liquid just spins round with the stirrer. The motor even works less, ${n(now.mixing.motorPowerKW, 1)} kW instead of ${n(was.mixing.motorPowerKW, 1)}, because it is no longer stirring, only swirling.`,
    holds: (was, now) => now.mixing.blendTime95Sec > was.mixing.blendTime95Sec * 2 && now.mixing.motorPowerKW < was.mixing.motorPowerKW,
  },
  {
    kind: 'job',
    id: 'scaled-jacket',
    title: 'Live with the scale',
    view: 'jacket',
    start: { jacketFouling: 0.00175 },
    scene: 'Scale on the cooling jacket has pushed the reactor too hot. The next clean is weeks away.',
    ask: 'Use only the coolant flow and the feed flow.',
    goals: [
      { ...temp, min: CSTR_GEOMETRY.specTempMinC, max: CSTR_GEOMETRY.specTempMaxC },
      { ...made, min: CSTR_GEOMETRY.specMinConversion * 100 },
    ],
    mayMove: ['coolantFlowKgS', 'feedFlowM3s'],
    solution: { feedFlowM3s: 0.002, coolantFlowKgS: 9 },
    why: ({ was, now, n }) =>
      `Down from ${n(was.tempC, 0)} to ${n(now.tempC, 0)} °C. More cooling water hardly helps, because the scale is what holds the heat in. Feed it less, and it makes less heat for the jacket to remove.`,
  },
];
