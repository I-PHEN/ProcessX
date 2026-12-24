import type { BoilerInput, BoilerResult } from '@/lib/boiler/schema';
import { B101 } from '@/lib/boiler/solver';
import type { ProveSet } from '@/lib/prove/types';

const fuel = { label: 'Fuel burned', unit: 'kg/h', decimals: 0, read: (r: BoilerResult) => r.fuelKgH };

export const BOILER_PROVE: ProveSet<BoilerInput, BoilerResult> = [
  {
    kind: 'call',
    id: 'scale-steel',
    title: 'A little scale',
    view: 'furnace',
    change: { scaleMm: 1 },
    scene: ({ to, n }) => `A crust of scale ${n(to.scaleMm, 0)} mm thick grows inside the furnace tubes.`,
    ask: 'How hot does the steel get?',
    gauge: { label: 'Tube steel', unit: '°C', decimals: 0, range: [150, 600], close: 30, read: (r) => r.tubeMetalC },
    why: ({ was, before, after, n }) =>
      `From ${before} to ${after}. The water is still only ${n(was.steamTempC, 0)} °C, but it cannot reach the steel to cool it. The heat has to push through the crust first, and the steel pays for it.`,
    holds: (was, now) => now.scaleDropC > 150 && Math.abs(now.steamTempC - was.steamTempC) < 0.1 && now.tubeMetalC - was.tubeMetalC > 150,
  },
  {
    kind: 'call',
    id: 'scale-fuel',
    title: 'Would you notice?',
    view: 'burner',
    change: { scaleMm: 1 },
    scene: ({ to, n }) => `The same ${n(to.scaleMm, 0)} mm of scale. The steel is running close to its limit, but nobody has opened the boiler to look.`,
    ask: 'What does the fuel meter show?',
    gauge: { ...fuel, range: [400, 800], close: 20 },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `Almost nothing: ${before} becomes ${after}. The steel is ${n(now.tubeMetalC - was.tubeMetalC, 0)} °C hotter and the fuel bill barely knows. You find scale by testing the water, not by waiting for the meter.`,
    holds: (was, now) => now.fuelKgH / was.fuelKgH < 1.02 && now.tubeMetalC - was.tubeMetalC > 150 && now.tubeMetalC < B101.metalLimitC && now.tubeMetalC > B101.metalLimitC - 80,
  },
  {
    kind: 'call',
    id: 'cold-feed',
    title: 'Cold water in',
    view: 'drum',
    change: { feedwaterTempC: 40 },
    scene: ({ from, to, n }) => `The feedwater comes in at ${n(to.feedwaterTempC, 0)} °C instead of ${n(from.feedwaterTempC, 0)}. The plant wants the same steam.`,
    ask: 'How much fuel does it burn now?',
    gauge: { ...fuel, range: [400, 800], close: 20 },
    why: ({ before, after }) =>
      `More, but less than you might fear: ${before} becomes ${after}. Warming the water is the cheap part. Most of the heat goes into turning it to steam, and that has not changed.`,
    holds: (was, now) => now.fuelKgH / was.fuelKgH > 1.08 && now.fuelKgH / was.fuelKgH < 1.2,
  },
  {
    kind: 'call',
    id: 'less-blowdown',
    title: 'Saving the wrong water',
    view: 'drum',
    change: { blowdownPct: 1 },
    scene: ({ from, to, n }) => `To save water, someone cuts the drain that carries salts away, from ${n(from.blowdownPct, 0)} % to ${n(to.blowdownPct, 0)} %.`,
    ask: 'How salty does the boiler water get?',
    gauge: { label: 'Salts in the drum', unit: 'ppm', decimals: 0, range: [0, 10000], close: 700, read: (r) => r.drumTdsPpm },
    why: ({ was, now, before, after, n }) =>
      `From ${before} to ${after}. Steam leaves pure, so every grain of salt stays behind until the drain takes it. The water starts to foam, and the steam carries ${n(now.moisturePct, 2)} % water with it instead of ${n(was.moisturePct, 2)} %.`,
    holds: (was, now) => now.drumTdsPpm > was.drumTdsPpm * 2 && now.moisturePct > was.moisturePct * 5,
  },
  {
    kind: 'call',
    id: 'left-at-full',
    title: 'Left at full fire',
    view: 'burner',
    change: { burnerMode: 'manual', manualFiringPct: 100 },
    scene: () => 'The fire is taken off automatic and left at full. Nobody opens another valve.',
    ask: 'Where does the pressure settle?',
    gauge: { label: 'Steam pressure', unit: 'bar', decimals: 1, range: [5, 20], close: 0.7, read: (r) => r.pressureBarG },
    why: ({ was, now, before, after, n }) =>
      `It climbs from ${before} and stops at ${after}. Higher pressure pushes more steam through the same valves, ${n(now.steamKgH, 0)} kg an hour instead of ${n(was.steamKgH, 0)}, until the steam leaving matches the fire.`,
    holds: (was, now) => now.pressureBarG > was.pressureBarG && now.steamKgH > was.steamKgH && !now.trip && now.reliefKgH === 0,
  },
  {
    kind: 'job',
    id: 'cut-the-fuel',
    title: 'Cut the fuel',
    view: 'overview',
    start: { excessAirPct: 45, blowdownPct: 9 },
    scene: 'The last shift ran with far too much air and the drain wide open. It is safe, and it wastes fuel all day.',
    ask: 'Use only the excess air and the drain (blowdown).',
    goals: [
      { ...fuel, max: 535 },
      { label: 'Carbon monoxide', unit: 'ppm', decimals: 0, read: (r) => r.coPpm, max: 100 },
      { label: 'Salts in the drum', unit: 'ppm', decimals: 0, read: (r) => r.drumTdsPpm, max: 3500 },
      { label: 'Steam to the plant', unit: 'kg/h', decimals: 0, read: (r) => r.steamKgH, min: 9900 },
    ],
    mayMove: ['excessAirPct', 'blowdownPct'],
    solution: { excessAirPct: 15, blowdownPct: 4 },
    why: ({ was, now, n }) =>
      `${n(now.fuelKgH, 0)} kg an hour instead of ${n(was.fuelKgH, 0)}, for the same steam. Extra air only goes up the chimney hot. But cut it too far and the flame starves, and close the drain too far and the salt builds up.`,
  },
];
