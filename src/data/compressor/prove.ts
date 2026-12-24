import type { CompressorInput, CompressorResult } from '@/lib/compressor/schema';
import type { ProveSet } from '@/lib/prove/types';

const delivered = { label: 'Gas to the pipeline', unit: 'tonnes an hour', decimals: 0, read: (r: CompressorResult) => r.deliveredTph };

/** `validate:prove` fails if any of these is something the lab's lessons already show. */
export const COMPRESSOR_PROVE: ProveSet<CompressorInput, CompressorResult> = [
  {
    kind: 'call',
    id: 'hot-day',
    title: 'A hot day',
    view: 'wheels',
    change: { suctionTempC: 50 },
    scene: ({ from, to, n }) => `A heatwave. The gas now arrives at ${n(to.suctionTempC, 0)} °C instead of ${n(from.suctionTempC, 0)}. Speed and valves stay as they are.`,
    ask: 'How hot does it leave the wheels?',
    gauge: { label: 'Gas leaving the wheels', unit: '°C', decimals: 0, range: [40, 180], close: 5, read: (r) => r.dischargeTempC },
    why: ({ was, now, before, after, n }) =>
      `It goes from ${before} to ${after}. The wheels put in about as much heat as before, so whatever comes in extra goes out extra. And hot gas is thin: ${n(was.deliveredTph, 0)} tonnes an hour has become ${n(now.deliveredTph, 0)}.`,
    holds: (was, now) => Math.abs((now.dischargeTempC - now.suctionTempC) - (was.dischargeTempC - was.suctionTempC)) < 3 && now.deliveredTph < was.deliveredTph - 10,
  },
  {
    kind: 'call',
    id: 'feather-and-frost',
    title: 'Lighter, but colder',
    view: 'suction',
    change: { hydrogenPct: 8, suctionTempC: 12 },
    scene: ({ from, to, n }) => `Winter. The gas comes in at ${n(to.suctionTempC, 0)} °C instead of ${n(from.suctionTempC, 0)}. The same week, ${n(to.hydrogenPct, 0)} % hydrogen is blended in.`,
    ask: 'How much gas reaches the pipeline now?',
    gauge: { ...delivered, range: [0, 300], close: 8 },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `Hardly any change: ${after}, against ${before}. Hydrogen makes the gas thinner, and the cold packs it tighter again. The wheels feel ${n(now.suctionRho, 1)} kilos in every cubic metre, where it was ${n(was.suctionRho, 1)}. They never knew the difference. Wait for spring, though.`,
    holds: (was, now) => Math.abs(now.suctionRho / was.suctionRho - 1) < 0.02 && now.gasMw < was.gasMw - 1 && now.suctionTempC < was.suctionTempC - 15,
  },
  {
    kind: 'call',
    id: 'fast-and-tight',
    title: 'Faster, and tighter',
    view: 'gauge',
    change: { speedRpm: 12500, valvePct: 35 },
    scene: ({ from, to, n }) => `Someone speeds the shaft up from ${n(from.speedRpm, 0)} to ${n(to.speedRpm, 0)} turns a minute, and closes the outlet from ${n(from.valvePct, 0)} to ${n(to.valvePct, 0)} %.`,
    ask: 'Where does the pressure gauge settle?',
    gauge: { label: 'Pressure gauge', unit: 'bar', decimals: 1, range: [55, 95], close: 1.5, read: (r) => r.dischargeBar },
    why: ({ was, now, before, after, n }) =>
      `It climbs from ${before} to ${after}. Both changes push it up. And the gas? ${n(now.deliveredTph, 0)} tonnes an hour, against ${n(was.deliveredTph, 0)}. The motor went from ${n(was.motorKW / 1000, 1)} to ${n(now.motorKW / 1000, 1)} MW to make pressure that the outlet valve throws away.`,
    holds: (was, now) => now.dischargeBar > was.dischargeBar + 3 && Math.abs(now.deliveredTph - was.deliveredTph) < 3 && now.motorKW > was.motorKW * 1.08,
  },
  {
    kind: 'call',
    id: 'thirsty-pipeline',
    title: 'A thirsty pipeline',
    view: 'overview',
    change: { linePressureBar: 57 },
    scene: ({ from, to, n }) => `A power station starts up, and the pressure in the pipeline drops from ${n(from.linePressureBar, 0)} to ${n(to.linePressureBar, 0)} bar. The compressor gets rid of far more gas.`,
    ask: 'How hard does the motor work now?',
    gauge: { label: 'Motor load', unit: '%', decimals: 0, range: [40, 120], close: 4, read: (r) => r.motorLoadPct },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `As hard as before: ${after}, against ${before}. It moves more gas, ${n(now.deliveredTph, 0)} tonnes an hour instead of ${n(was.deliveredTph, 0)}. But each tonne only has to be lifted to ${n(now.dischargeBar, 0)} bar, not ${n(was.dischargeBar, 0)}. More gas, less lift, same bill.`,
    holds: (was, now) => now.deliveredTph > was.deliveredTph * 1.08 && now.dischargeBar < was.dischargeBar - 5 && Math.abs(now.motorLoadPct - was.motorLoadPct) < 3,
  },
  {
    kind: 'call',
    id: 'generous-supplier',
    title: 'A generous supplier',
    view: 'suction',
    change: { suctionPressureBar: 39 },
    scene: ({ from, to, n }) => `The supplier raises the pressure of the gas coming in, from ${n(from.suctionPressureBar, 0)} to ${n(to.suctionPressureBar, 0)} bar. That is about a tenth more.`,
    ask: 'How much gas reaches the pipeline?',
    gauge: { ...delivered, range: [0, 300], close: 9 },
    why: ({ was, now, before, after, n }) =>
      `Far more than a tenth: ${before} becomes ${after}. Every turn picks up denser gas. And the climb is shorter now, ${n(now.pressureRatio, 2)} times instead of ${n(was.pressureRatio, 2)}, so the wheels swallow more of it too. You win twice.`,
    holds: (was, now) => now.deliveredTph > was.deliveredTph * 1.18 && now.inletM3h > was.inletM3h * 1.05 && now.suctionRho > was.suctionRho * 1.1 && now.trip === null,
  },
  {
    kind: 'job',
    id: 'full-pipe',
    title: 'A full pipeline',
    view: 'overview',
    start: { linePressureBar: 70, hydrogenPct: 5 },
    scene: 'The pipeline is fuller than usual, and there is a little hydrogen in the gas. Too little gets through, and some only goes round in circles.',
    ask: 'Use only the shaft speed and the outlet valve.',
    goals: [
      { ...delivered, min: 150 },
      { label: 'Motor load', unit: '%', decimals: 0, read: (r) => r.motorLoadPct, max: 95 },
      { label: 'Room before surge', unit: '%', decimals: 0, read: (r) => r.roomPct, min: 15 },
    ],
    mayMove: ['speedRpm', 'valvePct'],
    solution: { speedRpm: 12500, valvePct: 100 },
    why: ({ was, now, n }) =>
      `${n(was.deliveredTph, 0)} tonnes an hour has become ${n(now.deliveredTph, 0)}. Speed gave it the push to beat the pipeline, and the open valve stopped it wasting that push. The motor is at ${n(now.motorLoadPct, 0)} %, and there is room again: ${n(now.roomPct, 0)} % before surge.`,
  },
];
