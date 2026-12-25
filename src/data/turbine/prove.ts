/** Five calls and one job on the steam turbine. `validate:prove` fails if a lesson already shows one of them. */
import type { ProveSet } from '@/lib/prove/types';
import type { TurbineInput, TurbineResult } from '@/lib/turbine/schema';

const power = { label: 'Power', unit: 'MW', decimals: 1, read: (r: TurbineResult) => r.powerKW / 1000 };

export const TURBINE_PROVE: ProveSet<TurbineInput, TurbineResult> = [
  {
    kind: 'call', id: 'tired-boiler', title: 'A tired boiler', view: 'overview', change: { steamBar: 60 },
    scene: ({ from, to, n }) => `One burner fails, and the steam arrives at ${n(to.steamBar, 0)} bar instead of ${n(from.steamBar, 0)}. It is just as hot, and the valve stays where it is.`,
    ask: 'How much power is left?',
    gauge: { ...power, range: [15, 55], close: 2.2 },
    why: ({ was, now, before, after, n }) => `From ${before} to ${after}. Lower pressure hurts twice: less steam gets through, ${n(now.steamKgS, 0)} kilos a second instead of ${n(was.steamKgS, 0)}, and each kilo has a shorter way to fall.`,
    holds: (was, now) => now.steamKgS < was.steamKgS * 0.8 && now.powerKW / now.steamKgS < was.powerKW / was.steamKgS,
  },
  {
    kind: 'call', id: 'winter-river', title: 'The river in winter', view: 'exhaust', change: { exhaustBar: 0.05, valvePct: 70 },
    scene: ({ from, to, n }) => `Ice-cold cooling water pulls the condenser down to ${n(to.exhaustBar, 2)} bar. To save gas, someone closes the valve from ${n(from.valvePct, 0)} to ${n(to.valvePct, 0)} %.`,
    ask: 'What does the power gauge read now?',
    gauge: { ...power, range: [25, 50], close: 1.4 }, hardlyMoves: true,
    why: ({ was, now, before, after, n }) => `Almost the same: ${after}, against ${before}. Less steam, ${n(now.steamKgS, 0)} kilos a second instead of ${n(was.steamKgS, 0)}, but the deeper vacuum gets more out of every kilo. The river paid for part of the gas.`,
    holds: (was, now) => now.steamKgS < was.steamKgS - 0.8 && now.powerKW / now.steamKgS > was.powerKW / was.steamKgS,
  },
  {
    kind: 'call', id: 'light-load-lost', title: 'Lost at half load', view: 'last', start: { valvePct: 35, governor: 'stuck' }, change: { load: 'lost' },
    scene: ({ from, n }) => `The governor valve is stuck again, but only ${n(from.valvePct, 0)} % open. Then the grid lets go.`,
    ask: 'How fast does the shaft get before the last valve shuts?',
    gauge: { label: 'Fastest speed', unit: 'turns a minute', decimals: 0, range: [2900, 3900], close: 55, read: (r) => r.peakRpm },
    why: ({ now, after, n }) => `${after}, nearly as fast as at full load. The steam was weaker, so it took ${n(now.runawayS, 1)} seconds to get there. But it still had nothing to stop it. Half the push only means you have a little longer to notice.`,
    holds: (_, now) => now.trip === 'overspeed' && now.peakRpm > 3300 && now.runawayS > 2.4,
  },
  {
    kind: 'call', id: 'hot-and-high', title: 'Hotter and harder', view: 'last', change: { steamBar: 95, steamC: 550 },
    scene: ({ from, to, n }) => `A better boiler. The steam comes at ${n(to.steamBar, 0)} bar instead of ${n(from.steamBar, 0)}, and at ${n(to.steamC, 0)} °C instead of ${n(from.steamC, 0)}.`,
    ask: 'How much of the steam is water by the last row?',
    gauge: { label: 'Water in the last row', unit: '%', decimals: 1, range: [6, 18], close: 0.6, read: (r) => r.exhaustWetPct }, hardlyMoves: true,
    why: ({ was, now, before, after, n }) => `About as much as before: ${after}, against ${before}. More pressure makes it rain sooner, and more heat keeps it dry longer. They cancel. And you got ${n(now.powerKW / 1000, 0)} MW where you had ${n(was.powerKW / 1000, 0)}.`,
    holds: (was, now) => Math.abs(now.exhaustWetPct - was.exhaustWetPct) < 0.6 && now.powerKW > was.powerKW * 1.15,
  },
  {
    kind: 'call', id: 'three-quarters', title: 'A pinched hose', view: 'bearing', change: { oilPct: 65, valvePct: 55 },
    scene: ({ to, n }) => `A hose is pinched, and the bearings get ${n(to.oilPct, 0)} % of their oil. To spare them, someone cuts the steam and closes the governor valve to ${n(to.valvePct, 0)} %.`,
    ask: 'What does the bearing settle at?',
    gauge: { label: 'Bearing', unit: '°C', decimals: 0, range: [50, 130], close: 3.5, read: (r) => r.bearingC },
    why: ({ was, now, before, after, n }) => `From ${before} to ${after}. Warm, and inside its limit. But cutting the steam did nothing for it. You gave up ${n((was.powerKW - now.powerKW) / 1000, 0)} MW, and the shaft is as heavy as before and turns as fast. A bearing does not feel the steam. It only feels the oil.`,
    holds: (was, now) => now.bearingC - was.bearingC < 14 && now.trip === null && now.rpm === was.rpm && now.powerKW < was.powerKW,
  },
  {
    kind: 'job', id: 'evening-peak', title: 'The evening peak', view: 'overview', start: { steamBar: 72, steamC: 470 },
    scene: 'The boiler is not at its best, and the city wants its evening. You need more power, without making it rain on the last blades.',
    ask: 'Use only Governor valve, Steam temperature and Condenser pressure.',
    goals: [{ ...power, min: 37 }, { label: 'Water in the last row', unit: '%', decimals: 1, read: (r) => r.exhaustWetPct, max: 11.5 }],
    mayMove: ['valvePct', 'steamC', 'exhaustBar'], solution: { valvePct: 100, steamC: 530, exhaustBar: 0.07 },
    why: ({ was, now, n }) => `${n(was.powerKW / 1000, 0)} MW has become ${n(now.powerKW / 1000, 0)}. The open valve let more steam in, and the heat kept it dry: ${n(now.exhaustWetPct, 1)} % water at the end, where it was ${n(was.exhaustWetPct, 1)} %. A deeper vacuum alone would have made it rain.`,
  },
];
