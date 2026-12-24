/** Four experiments on the boiler. Answers and every number are checked by `validate:boiler`. */
import type { BoilerInput, BoilerResult } from '@/lib/boiler/schema';
import { B101 } from '@/lib/boiler/solver';
import type { MissionDef, MissionMetric } from './types';

type M = MissionMetric<BoilerResult>;
const GAS: M = { key: 'gas', label: 'Gas burned', unit: 'kg/h', digits: 0, read: (r) => r.fuelKgH };
const STEAM: M = { key: 'steam', label: 'Steam', unit: 'kg/h', digits: 0, read: (r) => r.steamKgH };
const PRESSURE: M = { key: 'pressure', label: 'Pressure', unit: 'bar', digits: 1, read: (r) => r.pressureBarG };
const STEEL: M = { key: 'steel', label: 'Hottest steel', unit: '°C', digits: 0, read: (r) => r.tubeMetalC };
const STACK: M = { key: 'stack', label: 'Chimney', unit: '°C', digits: 0, read: (r) => r.stackTempC };
const FIRE: M = { key: 'fire', label: 'Fire', unit: '%', digits: 0, read: (r) => r.firingPct };
const SCALE_DROP: M = { key: 'drop', label: 'Lost in the scale', unit: '°C', digits: 0, read: (r) => r.scaleDropC };

export const BOILER_MISSIONS: Array<MissionDef<BoilerInput, BoilerResult>> = [
  {
    id: 'b101-pressure',
    title: 'Save gas by dropping the pressure',
    goal: 'Test an idea that sounds obvious.',
    predict: {
      question: 'The plant only needs 7 bar, and you are holding 10 bar. You turn it down and make just as much steam. How much gas do you save?',
      options: [
        { id: 'a', label: 'About a third, like the pressure' },
        { id: 'b', label: 'About a tenth' },
        { id: 'c', label: 'About 1 %' },
      ],
      correct: 'c',
    },
    run: {
      instruction: 'Bring Pressure set point down to 7 bar.',
      target: { pressureSetBarG: 7 },
      isDone: (i) => i.pressureSetBarG <= 7.05,
    },
    metrics: [PRESSURE, GAS, STACK],
    explain:
      'Pressure is cheap. What costs is turning water into steam, and a kilo of water needs nearly the same heat for that at either pressure. The little you do save comes from a cooler drum, which lets the chimney run a bit cooler too.',
    takeaway: 'You pay for the boiling, not for the squeezing.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ pressureSetBarG: 7 });
      const saved = 1 - b.fuelKgH / a.fuelKgH;
      return saved > 0.005 && saved < 0.015 && Math.abs(a.steamKgH - b.steamKgH) < 1 && b.stackTempC < a.stackTempC && b.steamTempC < a.steamTempC;
    },
  },
  {
    id: 'b101-cold-feed',
    title: 'Lose the hot water',
    goal: 'Find out what warm feedwater is worth.',
    predict: {
      question: 'The heater that warms the incoming water breaks. It now arrives at 60 °C instead of 105 °C. The plant wants the same steam. The gas bill…',
      options: [
        { id: 'a', label: 'Goes up by about 9 %' },
        { id: 'b', label: 'Hardly moves: the fire is a thousand degrees anyway' },
        { id: 'c', label: 'Nearly doubles' },
      ],
      correct: 'a',
    },
    run: {
      instruction: 'Bring Feedwater temperature down to 60 °C.',
      target: { feedwaterTempC: 60 },
      isDone: (i) => i.feedwaterTempC <= 60.5,
    },
    metrics: [GAS, FIRE, STACK],
    explain:
      'Every litre has to be brought to the boil before it can become steam. Those missing degrees used to come free, from heat the plant was going to throw away. Now the burner buys them back, all day and all night.',
    takeaway: 'The cheapest heat in a factory is the heat you already have.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ feedwaterTempC: 60 });
      const extra = b.fuelKgH / a.fuelKgH - 1;
      return extra > 0.08 && extra < 0.1 && Math.abs(a.steamKgH - b.steamKgH) < 1 && a.furnaceExitC > 1000;
    },
  },
  {
    id: 'b101-scaled-half',
    title: 'Get it to Sunday',
    goal: 'Keep a scaled boiler alive until the cleaners come.',
    setup: { scaleMm: 1.6 },
    predict: {
      question: 'Scale has the tube steel at 488 °C, past its 454 °C limit. The cleaners come on Sunday. You cut the steam in half and touch nothing else. The steel…',
      options: [
        { id: 'a', label: 'Stays too hot: the scale is still there' },
        { id: 'b', label: 'Drops well below its limit' },
        { id: 'c', label: 'Gets hotter: less steam to cool it' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Bring Steam the plant wants down to 5,000 kg/h.',
      target: { steamDemandKgH: 5000 },
      isDone: (i) => i.steamDemandKgH <= 5050,
    },
    metrics: [STEEL, SCALE_DROP, STEAM],
    explain:
      'Scale does not make heat. It makes heat push. Halve the fire and far less heat has to squeeze through the crust, so the steel does not have to run so hot to push it. The scale has not moved. You have only bought time.',
    takeaway: 'If you cannot clean it today, ask less of it today.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ steamDemandKgH: 5000 });
      return a.tubeMetalC > B101.metalLimitC && b.tubeMetalC < B101.metalLimitC - 50 && b.scaleDropC < 0.7 * a.scaleDropC && b.inputs.scaleMm === a.inputs.scaleMm;
    },
  },
  {
    id: 'b101-too-much',
    title: 'Ask for more than it has',
    goal: 'Learn to tell a tired boiler from a broken one.',
    predict: {
      question: 'The plant opens its valves and asks for 13,000 kg/h. The boiler…',
      options: [
        { id: 'a', label: 'Burns harder and delivers it' },
        { id: 'b', label: 'Tops out near 12,200 kg/h, and the pressure sags' },
        { id: 'c', label: 'Trips to protect itself' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Push Steam the plant wants up to 13,000 kg/h.',
      target: { steamDemandKgH: 13000 },
      isDone: (i) => i.steamDemandKgH >= 12950,
    },
    metrics: [STEAM, PRESSURE, FIRE],
    explain:
      'The burner is already flat out, so the fire can boil no more water. The plant keeps pulling, the pressure slips, and at lower pressure its valves let less steam through. The two meet in the middle. Nothing is broken, nothing alarms, and everyone downstream complains.',
    takeaway: 'Full fire and falling pressure is not a fault. It is a boiler being asked for too much.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ steamDemandKgH: 13000 });
      return b.firingPct > 99.9 && b.trip === null && b.steamKgH > a.steamKgH && b.steamKgH < 12500 && b.pressureBarG < a.pressureBarG - 0.3 && !b.warnings.some((w) => w.severity === 'critical');
    },
  },
];
