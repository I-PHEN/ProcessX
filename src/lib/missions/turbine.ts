/** Four experiments on the steam turbine. Answers are checked by `validate:power-labs`. */
import type { TurbineInput, TurbineResult } from '@/lib/turbine/schema';
import type { MissionDef, MissionMetric } from './types';

type M = MissionMetric<TurbineResult>;
const POWER: M = { key: 'power', label: 'Power', unit: 'MW', digits: 1, read: (r) => r.powerKW / 1000 };
const SPEED: M = { key: 'speed', label: 'Speed', unit: 'rpm', digits: 0, read: (r) => r.rpm };
const PEAK: M = { key: 'peak', label: 'Fastest', unit: 'rpm', digits: 0, read: (r) => r.peakRpm };
const WET: M = { key: 'wet', label: 'Water at the end', unit: '%', digits: 1, read: (r) => r.exhaustWetPct };
const PULL: M = { key: 'pull', label: 'Pull on a blade', unit: 't', digits: 0, read: (r) => r.bladePullT };
const KEPT: M = { key: 'kept', label: 'Work kept', unit: '%', digits: 1, read: (r) => r.efficiencyPct };

export const TURBINE_MISSIONS: Array<MissionDef<TurbineInput, TurbineResult>> = [
  {
    id: 'st101-half', title: 'Half the steam', goal: 'Find out what the governor valve really controls.',
    predict: { question: 'You close the governor valve from 80 % to 40 %. What does the shaft do?', options: [{ id: 'a', label: 'Slows down to about half speed' }, { id: 'b', label: 'Turns just as fast, and makes less power' }, { id: 'c', label: 'Slows a little, then recovers' }], correct: 'b' },
    run: { instruction: 'Bring Governor valve down to 40 %.', target: { valvePct: 40 }, isDone: (i) => i.valvePct <= 41 },
    metrics: [POWER, SPEED, KEPT],
    explain: 'The grid holds the speed. The valve only sets how hard you help. You also threw some push away: squeezing steam through a half-shut valve drops its pressure and gives you nothing for it.',
    takeaway: 'On the grid, steam buys power. It cannot buy speed.',
    verify: (solve) => { const a = solve({}); const b = solve({ valvePct: 40 }); return b.rpm === a.rpm && b.powerKW < a.powerKW * 0.85 && b.efficiencyPct < a.efficiencyPct; },
  },
  {
    id: 'st101-catch', title: 'Catch it', goal: 'See what a valve that moves is worth.',
    predict: { question: 'The grid lets go, but this time the governor valve is free. How far does the speed jump?', options: [{ id: 'a', label: 'By about 3 %, and it comes back' }, { id: 'b', label: 'By about 13 %, and it trips' }, { id: 'c', label: 'Not at all' }], correct: 'a' },
    run: { instruction: 'Set Grid to Gone.', target: { load: 'lost' }, isDone: (i) => i.load === 'lost' },
    metrics: [PEAK, PULL, POWER],
    explain: 'The valve shut in a third of a second. In that time the steam had already put enough into the shaft to notice, but not to hurt. Now it idles, and the blades hardly felt it.',
    takeaway: 'A third of a second is the difference between a story and an accident.',
    verify: (solve) => { const b = solve({ load: 'lost' }); const c = solve({ load: 'lost', governor: 'stuck' }); return b.trip === null && Math.abs(b.peakRpm / 3000 - 1.03) < 0.01 && Math.abs(c.peakRpm / 3000 - 1.13) < 0.015; },
  },
  {
    id: 'st101-press', title: 'More pressure, more trouble', goal: 'Find the hidden price of pushing harder.',
    predict: { question: 'The boiler sends steam at 100 bar instead of 80, no hotter. You get more power. What else do you get?', options: [{ id: 'a', label: 'Drier steam at the last row' }, { id: 'b', label: 'Nothing else changes' }, { id: 'c', label: 'Wetter steam at the last row' }], correct: 'c' },
    run: { instruction: 'Raise Steam pressure to 100 bar.', target: { steamBar: 100 }, isDone: (i) => i.steamBar >= 99 },
    metrics: [POWER, WET],
    explain: 'Higher pressure means a longer fall, and the steam does more work on the way down. But at the same temperature it starts closer to turning back into water, so it begins to rain sooner. That is why pressure and temperature go up together, or not at all.',
    takeaway: 'If you raise the pressure, raise the heat with it.',
    verify: (solve) => { const a = solve({}); const b = solve({ steamBar: 100 }); return b.powerKW > a.powerKW * 1.15 && b.exhaustWetPct > a.exhaustWetPct + 1 && b.exhaustWetPct > 12 && a.exhaustWetPct < 12; },
  },
  {
    id: 'st101-oil', title: 'A clogged filter', goal: 'Find the edge of a bearing’s patience.',
    predict: { question: 'The oil filter clogs, and only half the oil gets through. The bearing now runs…', options: [{ id: 'a', label: 'About twice as hot, and trips' }, { id: 'b', label: 'About 16 °C hotter, and still safe' }, { id: 'c', label: 'Just the same' }], correct: 'b' },
    run: { instruction: 'Open Faults and bring Oil to the bearings down to 50 %.', target: { oilPct: 50 }, isDone: (i) => i.oilPct <= 51 },
    metrics: [{ key: 'bearing', label: 'Bearing', unit: '°C', digits: 0, read: (r) => r.bearingC }, POWER],
    explain: 'Oil does two jobs here: it keeps steel off steel, and it carries the heat away. With half of it the film still holds, and the bearing only gets warmer. That is a warning, and a generous one. Halve it again and there is no second warning.',
    takeaway: 'A warm bearing is the last polite message you will get.',
    verify: (solve) => { const a = solve({}); const b = solve({ oilPct: 50 }); return Math.abs(b.bearingC - a.bearingC - 16) < 2 && b.trip === null && solve({ oilPct: 25 }).trip === 'bearing'; },
  },
];
