/** Four experiments on the cooling tower. Answers are checked by `validate:power-labs`. */
import type { CoolingTowerInput, CoolingTowerResult } from '@/lib/coolingTower/schema';
import type { MissionDef, MissionMetric } from './types';

type M = MissionMetric<CoolingTowerResult>;
const COLD: M = { key: 'cold', label: 'Cold water', unit: '°C', digits: 1, read: (r) => r.coldC };
const HOT: M = { key: 'hot', label: 'Warm water', unit: '°C', digits: 1, read: (r) => r.hotC };
const FLOOR: M = { key: 'floor', label: 'Coldest possible', unit: '°C', digits: 1, read: (r) => r.wetBulbC };
const AIR: M = { key: 'air', label: 'Air', unit: 'kg/s', digits: 0, read: (r) => r.airKgS };
const POWER: M = { key: 'power', label: 'Turbine', unit: 'MW', digits: 1, read: (r) => r.turbineMW };
const SALT: M = { key: 'salt', label: 'Salt', unit: 'g/L', digits: 1, read: (r) => r.saltPpm / 1000 };
const TOPUP: M = { key: 'topup', label: 'River water', unit: 'kg/s', digits: 1, read: (r) => r.topUpKgS };

export const COOLING_TOWER_MISSIONS: Array<MissionDef<CoolingTowerInput, CoolingTowerResult>> = [
  {
    id: 'ct101-damp', title: 'After the rain', goal: 'Find out which number in the weather report matters.',
    predict: { question: 'The temperature stays at 27 °C, but after a shower the air is 100 % damp instead of 70. The cold water…', options: [{ id: 'a', label: 'Stays as it was: the air is no hotter' }, { id: 'b', label: 'Gets about 3 °C warmer' }, { id: 'c', label: 'Gets colder: rain cools things' }], correct: 'b' },
    run: { instruction: 'Raise Dampness of the air to 100 %.', target: { humidityPct: 100 }, isDone: (i) => i.humidityPct >= 99 },
    metrics: [COLD, FLOOR, POWER],
    explain: 'The tower cools by letting water evaporate, and full air has no room for more. The wet thermometer climbed all the way up to the dry one. The tower still works, because the air warms up on its way and can then hold a little more. But the floor under it has risen.',
    takeaway: 'Ask how damp it is, not how hot.',
    verify: (solve) => { const a = solve({}); const b = solve({ humidityPct: 100 }); return Math.abs(b.coldC - a.coldC - 3) < 0.7 && Math.abs(b.wetBulbC - 27) < 0.1 && b.turbineMW < a.turbineMW; },
  },
  {
    id: 'ct101-slow', title: 'Half the water', goal: 'See what the cooling pumps really buy.',
    predict: { question: 'To save pumping, you send only 1,000 kg/s round instead of 1,900. The water that goes back is…', options: [{ id: 'a', label: 'Much warmer' }, { id: 'b', label: 'Exactly the same' }, { id: 'c', label: 'A little colder, and still the turbine loses' }], correct: 'c' },
    run: { instruction: 'Bring Water going round down to 1,000 kg/s.', target: { waterKgS: 1000 }, isDone: (i) => i.waterKgS <= 1025 },
    metrics: [COLD, HOT, POWER],
    explain: 'Less water meets the same air, so each drop is cooled better. That looks like a win on the cold gauge. But now half the water has to carry all the heat, so it comes back much hotter, and the last tubes in the condenser are bathing in it. The turbine cares about both ends.',
    takeaway: 'A good-looking gauge can hide a bad day.',
    verify: (solve) => { const a = solve({}); const b = solve({ waterKgS: 1000 }); return b.coldC < a.coldC - 1.5 && b.hotC > a.hotC + 4 && b.turbineMW < a.turbineMW - 0.4; },
  },
  {
    id: 'ct101-drain', title: 'A kinder saving', goal: 'Find how far the drain can really be closed.',
    predict: { question: 'You close the drain from 7 kg/s to 4, not all the way. In a few weeks…', options: [{ id: 'a', label: 'The pool is saltier, and nothing is harmed' }, { id: 'b', label: 'Crust closes the packing' }, { id: 'c', label: 'The water gets colder' }], correct: 'a' },
    run: { instruction: 'Bring Drain down to 4 kg/s.', target: { drainKgS: 4 }, isDone: (i) => i.drainKgS <= 4.2 && i.drainKgS >= 3.8 },
    metrics: [SALT, TOPUP, COLD],
    explain: 'The salt rose by more than half, and stayed just below the point where it starts to settle. You saved three kilos of water a second, for good. The drain is not all or nothing. The trick is to know where the edge is, and to measure the pool instead of guessing.',
    takeaway: 'Save water up to the edge. Then stop.',
    verify: (solve) => { const a = solve({}); const b = solve({ drainKgS: 4 }); return b.saltPpm > 1.5 * a.saltPpm && b.crustPct < 0.5 && Math.abs(a.topUpKgS - b.topUpKgS - 3) < 0.1 && solve({ drainKgS: 1 }).crustPct > 25; },
  },
  {
    id: 'ct101-blind', title: 'Half blind', goal: 'Learn why a dry patch costs more than its share.',
    predict: { question: 'Half the sprays are blocked. The gap between the cold water and the coldest possible grows by about…', options: [{ id: 'a', label: '70 %' }, { id: 'b', label: '10 %' }, { id: 'c', label: 'Nothing: the air still flows' }], correct: 'a' },
    run: { instruction: 'Open Faults and set Blocked sprays to 50 %.', target: { spraysBlockedPct: 50 }, isDone: (i) => i.spraysBlockedPct >= 49 },
    metrics: [COLD, FLOOR, AIR],
    explain: 'The air still comes, as much as before. But half of it now goes up through a dry patch and meets nobody. The water that is left has to do all the giving, over half the area. The tower looks busy, and half of it is only scenery.',
    takeaway: 'Air is lazy. It will always take the way without work.',
    verify: (solve) => { const a = solve({}); const b = solve({ spraysBlockedPct: 50 }); return Math.abs(b.gapC / a.gapC - 1.7) < 0.12 && Math.abs(b.airKgS / a.airKgS - 1) < 0.02; },
  },
];
