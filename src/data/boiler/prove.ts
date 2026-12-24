import type { BoilerInput, BoilerResult } from '@/lib/boiler/schema';
import { B101 } from '@/lib/boiler/solver';
import type { ProveSet } from '@/lib/prove/types';

const fuel = { label: 'Fuel burned', unit: 'kg/h', decimals: 0, read: (r: BoilerResult) => r.fuelKgH };
const FUEL_TODAY = 529;

/** `validate:prove` fails if any of these is something the lab's lessons already show. */
export const BOILER_PROVE: ProveSet<BoilerInput, BoilerResult> = [
  {
    kind: 'call',
    id: 'fire-too-low',
    title: 'Not enough fire',
    view: 'burner',
    change: { burnerMode: 'manual', manualFiringPct: 60 },
    scene: ({ to, n }) => `The burner is put on manual and left at ${n(to.manualFiringPct, 0)} %. On automatic it had been running a good deal harder. The plant's steam valves stay as they are.`,
    ask: 'Where does the pressure settle?',
    gauge: { label: 'Steam pressure', unit: 'bar', decimals: 1, range: [3, 17], close: 0.7, read: (r) => r.pressureBarG },
    why: ({ was, now, before, after, n }) =>
      `It falls from ${before} to ${after}, and stops there. Less fire makes less steam. But lower pressure also pushes less steam through the plant's valves, ${n(now.steamKgH, 0)} kg an hour instead of ${n(was.steamKgH, 0)}, and where the two meet, it holds.`,
    holds: (was, now) => now.pressureBarG < was.pressureBarG - 2 && now.steamKgH < was.steamKgH && now.trip === null && was.firingPct > 75,
  },
  {
    kind: 'call',
    id: 'cleaner-water',
    title: 'Cleaner water, smaller drain',
    view: 'drum',
    change: { feedTdsPpm: 40, blowdownPct: 1.6 },
    scene: ({ from, to, n }) => `New water treatment brings the salts in the feedwater down from ${n(from.feedTdsPpm, 0)} to ${n(to.feedTdsPpm, 0)} ppm. So the drain is closed down to match, from ${n(from.blowdownPct, 1)} to ${n(to.blowdownPct, 1)} %.`,
    ask: 'How salty is the water in the drum now?',
    gauge: { label: 'Salts in the drum', unit: 'ppm', decimals: 0, range: [0, 6000], close: 300, read: (r) => r.drumTdsPpm },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `As salty as ever: ${after}, against ${before}. What matters is how much salt comes in for each litre you drain, and both went down together. You did win something: ${n(was.blowdownKgH - now.blowdownKgH, 0)} kg an hour less hot water goes down the drain.`,
    holds: (was, now) => Math.abs(now.drumTdsPpm / was.drumTdsPpm - 1) < 0.05 && now.blowdownKgH < was.blowdownKgH * 0.5,
  },
  {
    kind: 'call',
    id: 'tired-pumps',
    title: 'Tired pumps, quiet night',
    view: 'overview',
    change: { feedwaterAvailPct: 55, steamDemandKgH: 5000 },
    scene: ({ from, to, n }) => `The feed pumps are worn, and can give only ${n(to.feedwaterAvailPct, 0)} % of what they should. But it is night, and the plant takes ${n(to.steamDemandKgH, 0)} kg of steam an hour instead of ${n(from.steamDemandKgH, 0)}.`,
    ask: 'What does the water level in the drum do?',
    gauge: { label: 'Water level', unit: '%', decimals: 0, range: [0, 100], close: 6, read: (r) => r.levelPct },
    hardlyMoves: true,
    why: ({ now, after, n }) =>
      `Nothing. It holds at ${after}. Tonight the boiler drinks only ${n(now.feedKgH, 0)} kg an hour, and even tired pumps can manage that. It is tomorrow morning you should worry about, when the plant wakes up and asks for all of it.`,
    holds: (was, now) => now.levelPct === was.levelPct && now.minutesToLowWater === null && now.feedKgH < was.feedKgH * 0.55,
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
