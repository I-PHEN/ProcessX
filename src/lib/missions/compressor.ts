/** Four experiments on the compressor. Answers and every number are checked by `validate:compressor`. */
import type { CompressorInput, CompressorResult } from '@/lib/compressor/schema';
import type { MissionDef, MissionMetric } from './types';

type M = MissionMetric<CompressorResult>;
const GAS: M = { key: 'gas', label: 'Gas delivered', unit: 'tonnes/h', digits: 0, read: (r) => r.deliveredTph };
const PRESSURE: M = { key: 'pressure', label: 'Pressure', unit: 'bar', digits: 1, read: (r) => r.dischargeBar };
const ROOM: M = { key: 'room', label: 'Room before surge', unit: '%', digits: 0, read: (r) => r.roomPct };
const MOTOR: M = { key: 'motor', label: 'Motor', unit: 'MW', digits: 1, read: (r) => r.motorKW / 1000 };
const BLOWS: M = { key: 'blows', label: 'Gas turns back', unit: 'times/min', digits: 0, read: (r) => (r.surge ? 60 * r.surge.hz : 0) };

export const COMPRESSOR_MISSIONS: Array<MissionDef<CompressorInput, CompressorResult>> = [
  {
    id: 'k101-cold',
    title: 'A cold morning',
    goal: 'Find out what the weather does to a compressor.',
    predict: {
      question: 'Overnight the gas arrives at 5 °C instead of 30 °C. Nobody touches a thing. The compressor…',
      options: [
        { id: 'a', label: 'Delivers about 16 % more, and the motor works harder' },
        { id: 'b', label: 'Delivers just the same: same speed, same wheels' },
        { id: 'c', label: 'Struggles: cold gas is stiffer to squeeze' },
      ],
      correct: 'a',
    },
    run: {
      instruction: 'Bring Gas temperature down to 5 °C.',
      target: { suctionTempC: 5 },
      isDone: (i) => i.suctionTempC <= 5.5,
    },
    metrics: [GAS, PRESSURE, MOTOR],
    explain:
      'The wheels swallow about the same volume every second. Cold gas packs more into that volume, so each turn moves more of it. It is also easier to squeeze when it is cold. The motor pays for the extra, and it is now close to its limit.',
    takeaway: 'A compressor counts litres. Your customer counts kilos.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ suctionTempC: 5 });
      const more = b.deliveredTph / a.deliveredTph - 1;
      return more > 0.15 && more < 0.17 && b.motorKW > a.motorKW * 1.1 && b.motorLoadPct > 90 && b.trip === null && b.dischargeBar > a.dischargeBar;
    },
  },
  {
    id: 'k101-edge',
    title: 'Walk to the edge',
    goal: 'See which gauge warns you, and which one flatters you.',
    setup: { recycleMode: 'manual' },
    predict: {
      question: 'The recycle is held shut by hand, so nothing will catch you. You close the outlet from 60 % down to 26 %. What does the pressure gauge do?',
      options: [
        { id: 'a', label: 'Falls: less gas, less pressure' },
        { id: 'b', label: 'Shakes, to warn you' },
        { id: 'c', label: 'Climbs, and looks better than ever' },
      ],
      correct: 'c',
    },
    run: {
      instruction: 'Bring Outlet valve down to 26 %, and no further.',
      target: { valvePct: 26 },
      isDone: (i) => i.valvePct <= 26.5,
    },
    metrics: [PRESSURE, ROOM, GAS],
    explain:
      'Less gas gives the wheels more time to throw each bit of it, so the pressure climbs. It keeps climbing until the moment they lose their grip. The needle is happiest right beside the cliff. The flow is what tells you how close you are.',
    takeaway: 'Watch the flow. The pressure gauge will smile all the way to the edge.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ valvePct: 26 });
      return b.surge === null && b.dischargeBar > a.dischargeBar + 3 && b.roomPct < 8 && b.roomPct > 0 && a.roomPct > 20 && b.deliveredTph < a.deliveredTph;
    },
  },
  {
    id: 'k101-wash',
    title: 'Wash it, or push it?',
    goal: 'Price a shortcut that everybody takes.',
    setup: { foulingPct: 60 },
    predict: {
      question: 'Dirt on the wheels has cost you gas. There is no time to wash them, so you turn the speed right up and win it all back. The motor now…',
      options: [
        { id: 'a', label: 'Works about the same: it moves the same gas' },
        { id: 'b', label: 'Works about 18 % harder than before' },
        { id: 'c', label: 'Trips' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Push Shaft speed up to 12,600.',
      target: { speedRpm: 12600 },
      isDone: (i) => i.speedRpm >= 12575,
    },
    metrics: [GAS, MOTOR, ROOM],
    explain:
      'You have your gas back, and it looks like a win. But caked wheels waste more of what they are given, and you are now giving them a lot more. You also used up the speed you had in reserve. The next bit of dirt has nothing left to cover it.',
    takeaway: 'Speed hides dirt. It does not remove it, and it sends you the bill.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ speedRpm: 12600 });
      const clean = solve({ foulingPct: 0 });
      const harder = b.motorKW / a.motorKW - 1;
      return harder > 0.17 && harder < 0.195 && a.deliveredTph < clean.deliveredTph - 10 && b.deliveredTph >= clean.deliveredTph - 1 && b.trip === null && b.efficiencyPct < a.efficiencyPct;
    },
  },
  {
    id: 'k101-rescue',
    title: 'One move to save it',
    goal: 'Stop a surge with your own hand.',
    setup: { valvePct: 12, recycleMode: 'manual' },
    predict: {
      question: 'It is surging right now, about once a second. You have time for one move. Which one stops it?',
      options: [
        { id: 'a', label: 'Speed it up, so it can push harder' },
        { id: 'b', label: 'Open the recycle valve' },
        { id: 'c', label: 'Close the outlet the rest of the way' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Open Recycle valve opening to 50 %.',
      target: { recycleManualPct: 50 },
      isDone: (i) => i.recycleManualPct >= 49.5,
    },
    metrics: [BLOWS, PRESSURE, ROOM],
    explain:
      'Surge is hunger. The wheels cannot hold on to so little gas. Open the recycle and gas pours back in at the front, and they get their grip back at once. More speed only makes them hungrier, and closing the outlet takes away the last of their food.',
    takeaway: 'When it bangs, feed it.',
    verify: (solve) => {
      const a = solve({});
      return a.surge !== null && solve({ recycleManualPct: 50 }).surge === null && solve({ speedRpm: 12600 }).surge !== null && solve({ valvePct: 0 }).surge !== null && Math.abs(a.surge.hz - 1) < 0.25;
    },
  },
];
