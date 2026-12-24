/** The decanter's missions. Every claim is checked against the solver by scripts/validate-decanter.ts. */
import { SAY, decanterAt } from '@/data/decanter/say';
import type { DecanterInput, DecanterResult } from '@/lib/decanter/schema';
import { D101, DECANTER_SPEC, lognormalUndersize } from '@/lib/decanter/solver';
import type { MissionDef, MissionMetric } from './types';

const LIMIT = DECANTER_SPEC.maxGlycerolInBiodieselPct;
const passes = (r: DecanterResult) => r.glycerolInBiodieselPct <= LIMIT;
const base = decanterAt();

const FUEL: MissionMetric<DecanterResult> = { key: 'fuel', label: 'Glycerol in the fuel', unit: '%', digits: 2, read: (r) => r.glycerolInBiodieselPct };

const RUSH = { feedFlowM3h: 8 } satisfies Partial<DecanterInput>;
const rushed = decanterAt(RUSH);

const COLD = { tempC: 25, feedFlowM3h: 6 } satisfies Partial<DecanterInput>;
const COLD_SLOW = { ...COLD, feedFlowM3h: 4 } satisfies Partial<DecanterInput>;
const cold = decanterAt(COLD);
const coldSlow = decanterAt(COLD_SLOW);
const warmed = decanterAt({ ...COLD, tempC: 55 });

/** The first line height, in whole percent, at which the fuel fails with everything else normal. */
let failLine: number = base.inputs.interfaceSetPct;
while (passes(decanterAt({ interfaceSetPct: failLine }))) failLine += 1;
const FAILS_AT = { interfaceSetPct: failLine } satisfies Partial<DecanterInput>;
const failsAt = decanterAt(FAILS_AT);
/** How long a shut valve takes to lift the line from its set point to there. */
const hoursToFail = (base.minutesToWeir - failsAt.minutesToWeir) / 60;

const SOAPY = { soapPpm: 5000 } satisfies Partial<DecanterInput>;
const LOWER = { interfaceSetPct: 22 } satisfies Partial<DecanterInput>;
const TOO_LOW = { ...SOAPY, interfaceSetPct: 10 } satisfies Partial<DecanterInput>;
const soapy = decanterAt(SOAPY);
const lowered = decanterAt({ ...SOAPY, ...LOWER });
const tooLow = decanterAt(TOO_LOW);

/** Other states an explanation quotes, for the number check. */
export const DECANTER_MISSION_ASIDES: Record<string, Array<Partial<DecanterInput>>> = {
  'd101-cold': [COLD_SLOW],
  'd101-shut': [FAILS_AT],
  'd101-lower-line': [TOO_LOW],
};

export const DECANTER_MISSIONS: Array<MissionDef<DecanterInput, DecanterResult>> = [
  {
    id: 'd101-rush',
    title: 'Double the feed',
    goal: 'Find out what speed really costs.',
    predict: {
      question: `You double the feed from ${SAY.feed(base)} to ${SAY.feed(rushed)}, so the liquid gets half the time to settle. What does the glycerol in the fuel do?`,
      options: [
        { id: 'a', label: 'It doubles' },
        { id: 'b', label: 'It goes up about five times' },
        { id: 'c', label: 'Hardly anything: the plates catch it' },
      ],
      correct: 'b',
    },
    run: {
      instruction: `Move Feed Flow to ${SAY.feed(rushed)}.`,
      target: RUSH,
      isDone: (i) => i.feedFlowM3h >= 7.9,
    },
    metrics: [
      FUEL,
      { key: 'time', label: 'Time to settle', unit: 'min', digits: 0, read: (r) => r.residenceLightMin },
      { key: 'cut', label: 'Smallest drop caught', unit: 'µm', digits: 0, read: (r) => r.cutMicron },
    ],
    probeHint: 'Probe the fuel above the cloudy band. It tells you which drops still land.',
    explain: `The time fell from ${SAY.time(base)} to ${SAY.time(rushed)}. The tank used to catch drops down to ${SAY.caught(base)}. Now it misses everything under ${SAY.caught(rushed)}. That thin slice in between holds far more glycerol than everything finer. So the fuel goes from ${SAY.fuel(base)} to ${SAY.fuel(rushed)}, past the ${SAY.limit()} limit.`,
    takeaway: 'Half the time is not twice the dirt. Here it is five times.',
    verify: (solve) => {
      const a = solve({});
      const b = solve(RUSH);
      const ratio = b.glycerolInBiodieselPct / a.glycerolInBiodieselPct;
      const finer = lognormalUndersize(a.cutMicron, a.inputs.dropletMicron);
      const slice = lognormalUndersize(b.cutMicron, a.inputs.dropletMicron) - finer;
      return slice > 3 * finer && ratio > 4.5 && ratio < 5.5 && !passes(b) && Math.abs(b.residenceLightMin / a.residenceLightMin - 0.5) < 0.03;
    },
  },
  {
    id: 'd101-cold',
    title: 'Slow down or warm up?',
    goal: 'Save a cold morning with one move.',
    setup: COLD,
    predict: {
      question: `A cold morning. The feed comes in at ${SAY.temp(cold)} and ${SAY.feed(cold)}, and the fuel fails at ${SAY.fuel(cold)}. You get one move. Which one brings it under ${SAY.limit()}?`,
      options: [
        { id: 'a', label: `Slow the feed to ${SAY.feed(coldSlow)}` },
        { id: 'b', label: `Warm the feed to ${SAY.temp(warmed)}` },
        { id: 'c', label: 'Either one will do' },
      ],
      correct: 'b',
    },
    run: {
      instruction: `Move Feed Temperature to ${SAY.temp(warmed)}. Try slowing Feed Flow first, if you want to see it fall short.`,
      target: { tempC: 55 },
      isDone: (i) => i.tempC >= 54.5,
    },
    metrics: [
      FUEL,
      { key: 'fall', label: 'A typical drop falls', unit: 'mm/s', digits: 2, read: (r) => r.medianSettleMmS },
      { key: 'mu', label: 'How thick the fuel is', unit: 'mPa·s', digits: 1, read: (r) => r.props.muLightPaS * 1000 },
    ],
    explain: `Slow down and each drop gets more time, but it is still wading through cold, thick fuel. You would end at ${SAY.fuel(coldSlow)}, and still fail. Warm fuel is about half as thick, so every drop falls about twice as fast. You pass at ${SAY.fuel(warmed)}, and you keep your output.`,
    takeaway: 'When the liquid is thick, heat buys more than patience.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ tempC: 55 });
      const slow = solve({ feedFlowM3h: 4 });
      const faster = b.medianSettleMmS / a.medianSettleMmS;
      const thinner = a.props.muLightPaS / b.props.muLightPaS;
      return !passes(a) && !passes(slow) && passes(b) && faster > 1.8 && faster < 2.2 && thinner > 1.8 && thinner < 2.2;
    },
  },
  {
    id: 'd101-shut',
    title: 'How long have you got?',
    goal: 'Time a fault that makes no noise.',
    predict: {
      question: 'The glycerol valve sticks shut. Glycerol keeps coming in and has nowhere to go. How long until it reaches the weir?',
      options: [
        { id: 'a', label: 'About ten minutes' },
        { id: 'b', label: 'About half an hour' },
        { id: 'c', label: 'About four hours' },
      ],
      correct: 'c',
    },
    run: {
      instruction: 'Set the glycerol valve to Stuck shut. The tank jumps to where it ends up.',
      target: { levelValve: 'stuck_shut' },
      isDone: (i) => i.levelValve === 'stuck_shut',
    },
    metrics: [
      { key: 'left', label: 'Time before the weir', unit: 'min', digits: 0, read: (r) => r.minutesToWeir },
      FUEL,
      { key: 'out', label: 'Glycerol leaving at the bottom', unit: 'm³/h', digits: 2, read: (r) => r.streams.heavy.volM3h },
    ],
    probeHint: 'Probe the glycerol valve, before and after.',
    explain: `It climbs slowly, so you have about ${SAY.hoursToWeir(base)}. But you cannot spend them all. As the line rises, the fuel loses its room, and it starts to fail when the line reaches ${SAY.lineSet(failsAt)}. That takes only about ${hoursToFail.toFixed(0)} hours. By the time glycerol reaches the weir, all of it leaves with the fuel.`,
    takeaway: 'Do not wait for the weir. The fuel goes bad at half time.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ levelValve: 'stuck_shut' });
      const share = (hoursToFail * 60) / a.minutesToWeir;
      return (
        a.minutesToWeir / 60 > 3.7 && a.minutesToWeir / 60 < 4.4 && share > 0.4 && share < 0.55 &&
        b.interfaceM === D101.weirM && Math.abs(b.streams.light.glycerolKgH - b.streams.feed.glycerolKgH) < 1e-6
      );
    },
  },
  {
    id: 'd101-lower-line',
    title: 'Make room for the cloud',
    goal: 'Rescue the fuel without touching the soap.',
    setup: SOAPY,
    predict: {
      question: `Soap has made the cloudy band ${SAY.cloud(soapy)} thick, and the fuel fails at ${SAY.fuel(soapy)}. You lower the line from ${SAY.lineSet(soapy)} to ${SAY.lineSet(lowered)}. The soap stays. What does the fuel do?`,
      options: [
        { id: 'a', label: 'It passes again' },
        { id: 'b', label: 'It gets worse: less glycerol below to catch the drops' },
        { id: 'c', label: 'Nothing: the cloud is as thick as before' },
      ],
      correct: 'a',
    },
    run: {
      instruction: `Move Interface Set Point to ${SAY.lineSet(lowered)}.`,
      target: LOWER,
      isDone: (i) => i.interfaceSetPct <= 23 && i.interfaceSetPct >= 18,
    },
    metrics: [
      FUEL,
      { key: 'room', label: 'Room under the weir', unit: 'cm', digits: 0, read: (r) => r.clearLightM * 100 },
      { key: 'band', label: 'Cloudy band', unit: 'cm', digits: 0, read: (r) => r.bandM * 100 },
      { key: 'lost', label: 'Fuel lost at the bottom', unit: 'kg/h', digits: 0, read: (r) => r.biodieselLossKgH },
    ],
    explain: `The cloud even grew, from ${SAY.cloud(soapy)} to ${SAY.cloud(lowered)}. But everything moved down, so the clear fuel on top has ${SAY.room(lowered)} instead of ${SAY.room(soapy)}. More room is more time, and the fuel passes at ${SAY.fuel(lowered)}. Do not get greedy: at ${SAY.lineSet(tooLow)} the outlet in the floor starts drinking the cloud, and ${SAY.fuelLost(tooLow)} of fuel goes with it.`,
    takeaway: 'Where you put the line decides which product gets the room.',
    verify: (solve) => {
      const a = solve({});
      const b = solve(LOWER);
      const low = solve({ interfaceSetPct: 10 });
      return !passes(a) && b.regime === 'separating' && b.bandM > a.bandM && b.clearLightM > a.clearLightM && low.biodieselLossKgH > 100 * b.biodieselLossKgH;
    },
  },
];
