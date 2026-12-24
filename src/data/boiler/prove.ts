import type { BoilerInput, BoilerResult } from '@/lib/boiler/schema';
import { B101 } from '@/lib/boiler/solver';
import type { ProveSet } from '@/lib/prove/types';

const fuel = { label: 'Fuel burned', unit: 'kg/h', decimals: 0, read: (r: BoilerResult) => r.fuelKgH };
const FUEL_TODAY = 529;

/** The lessons cover scale on the steel, blowdown, extra air, the trips and low water. These ask what follows from that. */
export const BOILER_PROVE: ProveSet<BoilerInput, BoilerResult> = [
  {
    kind: 'call',
    id: 'gentler-steam',
    title: 'Gentler steam',
    view: 'drum',
    change: { pressureSetBarG: 7 },
    scene: ({ from, to, n }) => `The pressure is turned down from ${n(from.pressureSetBarG, 0)} to ${n(to.pressureSetBarG, 0)} bar. The plant takes as much steam as before.`,
    ask: 'How hot is the steam now?',
    gauge: { label: 'Steam', unit: '°C', decimals: 0, range: [100, 220], close: 5, read: (r) => r.steamTempC },
    why: ({ was, now, before, after, n }) =>
      `Only a little cooler: ${before} becomes ${after}. Pressure decides how hot water must be before it boils, but it has only a weak grip. Nearly a third less pressure takes off just ${n(was.steamTempC - now.steamTempC, 0)} °C.`,
    holds: (was, now) => was.steamTempC - now.steamTempC < 16 && now.steamTempC < was.steamTempC && Math.abs(now.steamKgH - was.steamKgH) < 1,
  },
  {
    kind: 'call',
    id: 'scale-fuel',
    title: 'Would you notice?',
    view: 'burner',
    change: { scaleMm: 1 },
    scene: ({ to, n }) => `A crust of scale ${n(to.scaleMm, 0)} mm thick has grown inside the tubes. The steel is running close to its limit, but nobody has opened the boiler to look.`,
    ask: 'What does the fuel meter show?',
    gauge: { ...fuel, range: [400, 800], close: 20 },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `Almost nothing: ${before} becomes ${after}. The steel is ${n(now.tubeMetalC - was.tubeMetalC, 0)} °C hotter and the fuel bill barely knows. You find scale by testing the water, not by waiting for the meter.`,
    holds: (was, now) => now.fuelKgH / was.fuelKgH < 1.02 && now.tubeMetalC - was.tubeMetalC > 150 && now.tubeMetalC < B101.metalLimitC && now.tubeMetalC > B101.metalLimitC - 80,
  },
  {
    kind: 'call',
    id: 'quiet-chimney',
    title: 'A quiet night',
    view: 'overview',
    change: { steamDemandKgH: 5000 },
    scene: ({ from, to, n }) => `At night the plant takes ${n(to.steamDemandKgH, 0)} kg of steam an hour instead of ${n(from.steamDemandKgH, 0)}, and the fire turns itself down.`,
    ask: 'How hot is the gas going up the chimney?',
    gauge: { label: 'Chimney gas', unit: '°C', decimals: 0, range: [100, 350], close: 14, read: (r) => r.stackTempC },
    why: ({ was, before, after, n }) =>
      `Cooler: ${before} falls to ${after}. Half the fire makes half the hot gas, but the tubes are as big as ever, so each bit of gas gives up more of its heat. It can never get colder than the ${n(was.steamTempC, 0)} °C water inside them.`,
    holds: (was, now) => now.stackTempC < was.stackTempC && now.stackTempC > now.steamTempC && Math.abs(now.fuelKgH / was.fuelKgH - 0.5) < 0.01,
  },
  {
    kind: 'call',
    id: 'softener-fails',
    title: 'The softener fails',
    view: 'drum',
    change: { feedTdsPpm: 400 },
    scene: ({ from, to, n }) => `The water treatment breaks down. The feedwater carries ${n(to.feedTdsPpm, 0)} ppm of salts instead of ${n(from.feedTdsPpm, 0)}, and nobody touches the drain.`,
    ask: 'How much water does the steam now carry with it?',
    gauge: { label: 'Water in the steam', unit: '%', decimals: 2, range: [0, 3], close: 0.22, read: (r) => r.moisturePct },
    why: ({ was, now, before, after, n }) =>
      `${after}, up from ${before}. The salts stay behind when the steam leaves, so the drum climbs from ${n(was.drumTdsPpm, 0)} to ${n(now.drumTdsPpm, 0)} ppm. Water that salty foams, and the steam drags the foam into the pipes.`,
    holds: (was, now) => now.moisturePct > was.moisturePct * 10 && now.drumTdsPpm > was.drumTdsPpm * 2.5,
  },
  {
    kind: 'call',
    id: 'worst-morning',
    title: 'The worst morning',
    view: 'burner',
    change: { steamDemandKgH: 12000, feedwaterTempC: 40 },
    scene: ({ from, to, n }) => `The feedwater heater fails, so the water arrives at ${n(to.feedwaterTempC, 0)} °C instead of ${n(from.feedwaterTempC, 0)}. That same morning the plant asks for ${n(to.steamDemandKgH, 0)} kg of steam an hour, not ${n(from.steamDemandKgH, 0)}.`,
    ask: 'Where does the pressure settle?',
    gauge: { label: 'Steam pressure', unit: 'bar', decimals: 1, range: [5, 15], close: 0.38, read: (r) => r.pressureBarG },
    why: ({ now, before, after, n }) =>
      `It sags from ${before} to ${after}. The fire is flat out at ${n(now.firingPct, 0)} %, and part of it now goes on warming cold water. It can only make ${n(now.steamKgH, 0)} kg an hour, so the pressure falls until the plant's valves pass no more than that.`,
    holds: (was, now) => now.firingPct > 99.9 && now.steamKgH < now.inputs.steamDemandKgH && was.firingPct < 90 && now.trip === null,
  },
  {
    kind: 'job',
    id: 'hard-water',
    title: 'A week of hard water',
    view: 'overview',
    start: { feedTdsPpm: 300 },
    scene: 'Hard water is coming in for a week. Keep the drum clean, and do not burn more fuel than now.',
    ask: 'Use only the drain (blowdown) and the feedwater temperature.',
    goals: [
      { label: 'Salts in the drum', unit: 'ppm', decimals: 0, read: (r) => r.drumTdsPpm, max: 3500 },
      { ...fuel, max: FUEL_TODAY },
      { label: 'Steam to the plant', unit: 'kg/h', decimals: 0, read: (r) => r.steamKgH, min: 9900 },
    ],
    mayMove: ['blowdownPct', 'feedwaterTempC'],
    solution: { blowdownPct: 9, feedwaterTempC: 120 },
    why: ({ was, now, n }) =>
      `The salts are down from ${n(was.drumTdsPpm, 0)} to ${n(now.drumTdsPpm, 0)} ppm, and the fire burns ${n(now.fuelKgH, 0)} kg an hour. Draining more throws hot water away, and that costs fuel. Warmer feedwater wins it back.`,
  },
];
