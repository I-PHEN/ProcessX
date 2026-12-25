/** Four experiments on the generator. Answers are checked by `validate:power-labs`. */
import type { GeneratorInput, GeneratorResult } from '@/lib/generator/schema';
import type { MissionDef, MissionMetric } from './types';

type M = MissionMetric<GeneratorResult>;
const POWER: M = { key: 'power', label: 'Power', unit: 'MW', digits: 1, read: (r) => r.powerMW };
const SPEED: M = { key: 'speed', label: 'Speed', unit: 'rpm', digits: 0, read: (r) => r.rpm };
const LEAN: M = { key: 'lean', label: 'Lean', unit: '°', digits: 0, read: (r) => r.leanDeg };
const CURRENT: M = { key: 'current', label: 'Coil current', unit: 'A', digits: 0, read: (r) => r.currentKA * 1000 };
const COIL: M = { key: 'coil', label: 'Coils', unit: '°C', digits: 0, read: (r) => r.coilC };
const GRIP: M = { key: 'grip', label: 'Can hold', unit: 'MW', digits: 0, read: (r) => r.gripMW };

export const GENERATOR_MISSIONS: Array<MissionDef<GeneratorInput, GeneratorResult>> = [
  {
    id: 'g101-push', title: 'Push harder', goal: 'See what gives way when nothing may speed up.',
    predict: { question: 'The turbine pushes with 46 MW instead of 40. The magnet…', options: [{ id: 'a', label: 'Turns a little faster' }, { id: 'b', label: 'Turns just as fast, and leans further ahead' }, { id: 'c', label: 'Leans back' }], correct: 'b' },
    run: { instruction: 'Raise Push from the turbine to 46 MW.', target: { shaftMW: 46 }, isDone: (i) => i.shaftMW >= 45.5 },
    metrics: [SPEED, LEAN, POWER],
    explain: 'The grid holds the speed and will not let go. The only freedom the magnet has is its angle. It slides a few degrees ahead, and that lean is what carries the extra power across the gap.',
    takeaway: 'On the grid, power is an angle.',
    verify: (solve) => { const a = solve({}); const b = solve({ shaftMW: 46 }); return b.rpm === a.rpm && b.leanDeg > a.leanDeg + 5 && b.powerMW > a.powerMW + 5 && b.trip === null; },
  },
  {
    id: 'g101-cooler', title: 'The tempting dial', goal: 'Find out why anybody ever turns the field down.',
    predict: { question: 'You turn the field from 100 down to 76 %, with the same push. The copper coils get…', options: [{ id: 'a', label: 'Cooler, by about 15 °C' }, { id: 'b', label: 'Hotter: they have to work harder' }, { id: 'c', label: 'Neither' }], correct: 'a' },
    run: { instruction: 'Bring Field current down to 76 %.', target: { fieldPct: 76 }, isDone: (i) => i.fieldPct <= 76.5 && i.fieldPct > 62 },
    metrics: [COIL, CURRENT, LEAN, GRIP],
    explain: 'With less field the generator stops helping the grid with its voltage, and that current disappears from the coils. Everything runs cooler, and the power is the same. It looks like a free gift. The price is on the gauge nobody looks at: it leans further, with less to hold on to.',
    takeaway: 'The dial that makes it cooler is the dial that lets it go.',
    verify: (solve) => { const a = solve({}); const b = solve({ fieldPct: 76 }); return Math.abs(a.coilC - b.coilC - 15) < 2.5 && Math.abs(b.powerMW - a.powerMW) < 0.3 && b.leanDeg > a.leanDeg + 10 && b.trip === null; },
  },
  {
    id: 'g101-water', title: 'Half the water', goal: 'Learn how forgiving the cooling is, and where that stops.',
    predict: { question: 'You close the cooling water to half. The coils warm up by about…', options: [{ id: 'a', label: '45 °C' }, { id: 'b', label: '25 °C' }, { id: 'c', label: '10 °C' }], correct: 'c' },
    run: { instruction: 'Bring Cooling water down to 50 %.', target: { coolingPct: 50 }, isDone: (i) => i.coolingPct <= 51 },
    metrics: [COIL, POWER],
    explain: 'The water only sets how warm the air is. Most of the climb, from air to copper, stays the same. So half the water costs little. Take half of that away again, and again, and each step costs more than the last.',
    takeaway: 'The first half is cheap. Do not learn the wrong lesson from it.',
    verify: (solve) => { const a = solve({}); const b = solve({ coolingPct: 50 }); return Math.abs(b.coilC - a.coilC - 10) < 1.5 && b.trip === null && solve({ coolingPct: 12 }).trip !== null; },
  },
  {
    id: 'g101-rescue', title: 'It is about to let go', goal: 'Make the right move first.', setup: { fieldPct: 62 },
    predict: { question: 'It leans far over and the grip is nearly gone. You have one move. Which one saves it and keeps the power?', options: [{ id: 'a', label: 'More field' }, { id: 'b', label: 'More cooling water' }, { id: 'c', label: 'More push from the turbine' }], correct: 'a' },
    run: { instruction: 'Raise Field current to 95 %.', target: { fieldPct: 95 }, isDone: (i) => i.fieldPct >= 94 },
    metrics: [LEAN, GRIP, POWER],
    explain: 'A stronger magnet tightens the band at once. The lean shrinks and the power does not change. More push would have thrown it off, and more water would have kept it nice and cool on the way out.',
    takeaway: 'When it leans, feed the magnet.',
    verify: (solve) => { const a = solve({}); const b = solve({ fieldPct: 95 }); return a.leanDeg > 62 && b.leanDeg < 45 && Math.abs(b.powerMW - a.powerMW) < 0.3 && solve({ shaftMW: 45 }).trip === 'slip'; },
  },
];
