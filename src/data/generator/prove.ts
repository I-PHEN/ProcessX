/** Five calls and one job on the generator. `validate:prove` fails if a lesson already shows one of them. */
import type { GeneratorInput, GeneratorResult } from '@/lib/generator/schema';
import type { ProveSet } from '@/lib/prove/types';

const lean = { label: 'Lean ahead of the grid', unit: 'degrees', decimals: 0, read: (r: GeneratorResult) => r.leanDeg };

export const GENERATOR_PROVE: ProveSet<GeneratorInput, GeneratorResult> = [
  {
    kind: 'call', id: 'both-up', title: 'Both at once', view: 'lean', change: { shaftMW: 46, fieldPct: 120 },
    scene: ({ from, to, n }) => `A cold evening. The turbine pushes with ${n(to.shaftMW, 0)} MW instead of ${n(from.shaftMW, 0)}, and the operator turns the field up from ${n(from.fieldPct, 0)} to ${n(to.fieldPct, 0)} %.`,
    ask: 'How far does the magnet lean now?', gauge: { ...lean, range: [10, 80], close: 3 }, hardlyMoves: true,
    why: ({ was, now, before, after, n }) => `As far as before: ${after}, against ${before}. More push leans it over, and a stronger magnet pulls it back up. It can hold ${n(now.gripMW, 0)} MW now, where it was ${n(was.gripMW, 0)}. A good operator moves both hands.`,
    holds: (was, now) => Math.abs(now.leanDeg - was.leanDeg) < 3 && now.gripMW > was.gripMW + 5,
  },
  {
    kind: 'call', id: 'quiet-night', title: 'A quiet night', view: 'coils', change: { shaftMW: 6, fieldPct: 95 },
    scene: ({ from, to, n }) => `Everybody is asleep. The turbine drops from ${n(from.shaftMW, 0)} to ${n(to.shaftMW, 0)} MW. The operator turns the field down a touch, to ${n(to.fieldPct, 0)} %, and goes for a coffee.`,
    ask: 'How much current is left in the copper coils?', gauge: { label: 'Current in the coils', unit: 'amps', decimals: 0, range: [0, 3000], close: 170, read: (r) => r.currentKA * 1000 },
    why: ({ was, now, before, after, n }) => `Still ${after}, down from ${before}. The power fell to ${n((100 * now.powerMW) / was.powerMW, 0)} % of what it was, and the current hardly followed. With the field still up, the coils stay busy helping the grid. Working hard, and carrying nothing.`,
    holds: (was, now) => now.currentKA > 0.7 * was.currentKA && now.powerMW < 0.2 * was.powerMW,
  },
  {
    kind: 'call', id: 'warm-river', title: 'A warm river', view: 'cooling', change: { coolantC: 38, shaftMW: 30 },
    scene: ({ from, to, n }) => `A heatwave. The river water arrives at ${n(to.coolantC, 0)} °C instead of ${n(from.coolantC, 0)}. To be safe, the load is cut to ${n(to.shaftMW, 0)} MW.`,
    ask: 'What does the coil thermometer settle at?', gauge: { label: 'Copper coils', unit: '°C', decimals: 0, range: [40, 140], close: 4.5, read: (r) => r.coilC }, hardlyMoves: true,
    why: ({ was, now, before, after, n }) => `About where it was: ${after}, against ${before}. Water that arrives ${n(now.inputs.coolantC - was.inputs.coolantC, 0)} degrees warmer lifts everything by as much. Less current in the copper takes nearly the same away again. The summer cost you a quarter of the power.`,
    holds: (was, now) => Math.abs(now.coilC - was.coilC) < 4.5 && now.currentKA < was.currentKA * 0.95 && now.inputs.shaftMW === 0.75 * was.inputs.shaftMW,
  },
  {
    kind: 'call', id: 'how-far-down', title: 'A lighter load', view: 'field', change: { shaftMW: 24, fieldPct: 42 },
    scene: ({ from, to, n }) => `The load falls to ${n(to.shaftMW, 0)} MW, and the field goes down with it, from ${n(from.fieldPct, 0)} to ${n(to.fieldPct, 0)} %. That sounds fair.`,
    ask: 'How far does the magnet lean now?', gauge: { ...lean, range: [10, 100], close: 4 },
    why: ({ was, now, before, after, n }) => `From ${before} to ${after}. The load dropped by a bit less than half, and the grip by more: it can hold only ${n(now.gripMW, 0)} MW, where it was ${n(was.gripMW, 0)}. Turning both down together feels safe. The gauge says it is not.`,
    holds: (was, now) => now.trip === null && now.leanDeg > was.leanDeg + 12 && now.gripMW < 0.5 * was.gripMW,
  },
  {
    kind: 'call', id: 'dusty-help', title: 'Dusty, and helping less', view: 'magnet', change: { dustPct: 30, fieldPct: 87 },
    scene: ({ to, n }) => `Dust has closed ${n(to.dustPct, 0)} % of the air passages. Until it can be cleaned, the field is turned down to ${n(to.fieldPct, 0)} %.`,
    ask: 'How hot does the magnet’s own coil run?', gauge: { label: 'Magnet coil', unit: '°C', decimals: 0, range: [50, 150], close: 4.5, read: (r) => r.magnetC }, hardlyMoves: true,
    why: ({ was, now, before, after, n }) => `No worse than before: ${after}, against ${before}. Heat goes with the square of the current, so a little less field makes a lot less heat, enough to make up for the dust. The price is grip: ${n(now.gripMW, 0)} MW instead of ${n(was.gripMW, 0)}.`,
    holds: (was, now) => Math.abs(now.magnetC - was.magnetC) < 4.5 && now.gripMW < was.gripMW - 5,
  },
  {
    kind: 'job', id: 'full-house', title: 'A full house', view: 'overview', start: { shaftMW: 34, fieldPct: 72, coolantC: 34 },
    scene: 'The whole city is awake, the river is warm, and the grid needs power and help. Give both, without cooking the copper or losing your grip.',
    ask: 'Use only Push from the turbine and Field current.',
    goals: [
      { label: 'Power', unit: 'MW', decimals: 1, read: (r) => r.powerMW, min: 40 },
      { label: 'Copper coils', unit: '°C', decimals: 0, read: (r) => r.coilC, max: 102 },
      { label: 'Lean ahead of the grid', unit: 'degrees', decimals: 0, read: (r) => r.leanDeg, max: 42 },
    ],
    mayMove: ['shaftMW', 'fieldPct'], solution: { shaftMW: 42, fieldPct: 98 },
    why: ({ was, now, n }) => `${n(was.powerMW, 0)} MW has become ${n(now.powerMW, 0)}. The extra push would have leaned it far over, so the field had to rise with it, and it now leans only ${n(now.leanDeg, 0)} degrees. Too much field, and the coils pay: they are at ${n(now.coilC, 0)} °C.`,
  },
];
