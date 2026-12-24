import type { FixSet, RecoveryRow } from '@/lib/fix/types';
import { PUMP_MACHINE_BLOCK } from '@/lib/machine/blocks/pumpBlock';
import type { PumpInput, PumpResult } from '@/lib/pump/schema';

const flows: RecoveryRow<PumpResult> = { label: 'The reactor gets its water', value: (r) => `${r.flowM3h.toFixed(1)} m³/h`, ok: (r) => r.flowM3h >= 13.5 };
const calm: RecoveryRow<PumpResult> = { label: 'Safe from boiling inside', value: (r) => `${r.npshMarginM.toFixed(1)} m to spare`, ok: (r) => r.npshMarginRatio >= 1.5 };

export const PUMP_FIX: FixSet<PumpInput, PumpResult> = {
  hour: { tonnes: () => 3.1, of: 'glycol from the reactor this pump feeds', usdPerTonne: 300 },
  inside: ['impeller', 'wear_rings', 'strainer'],
  failures: PUMP_MACHINE_BLOCK.evaluateFailures,
  cases: [
    {
      id: 'p100-hot-lift',
      title: 'Gravel in the casing',
      headline: 'It sounds as if it is pumping stones.',
      story: ({ seen, well, n }) =>
        `Since Tuesday the pump crackles as if it were full of gravel, and the outlet needle shivers. The reactor gets ${n(seen.flowM3h, 1)} m³ an hour instead of ${n(well.flowM3h, 1)}. Someone opened it up last year and found no stones.`,
      fault: { liquidTempC: 88, tankLevelM: -2 },
      repair: { liquidTempC: 40 },
      suspects: [
        { id: 'rings', label: 'The wear rings are worn out', wouldBe: { wearRingClearanceMm: 1.3 }, why: () => 'The new rings went in, the pump was closed up, and it crackled just the same. The old rings were still tight.' },
        { id: 'hot', label: 'The water boils inside the pump' },
        { id: 'reverse', label: 'The motor is turning backwards', wouldBe: { reverseRotation: true }, why: () => 'The electrician swapped the wires, and the flow got worse. It had been turning the right way all along.' },
      ],
      culprit: 'hot',
      diagnosis: ({ seen, n }) =>
        `The feed now comes in at ${n(seen.inputs.liquidTempC, 0)} °C and has to be sucked up from a tank below the pump. That little drop in pressure is enough to make it boil. The gravel is steam: bubbles that form at the impeller and slam shut against the metal.`,
      todo: () => 'Bring the Liquid temperature down until the bubbles stop. Raising the tank would work too.',
      finds: {
        t100: ({ seen, n }) => `The water stands ${n(-seen.inputs.tankLevelM, 0)} m below the pump, and the tank wall is too hot to lean on.`,
        pi101: () => 'The needle is on the wrong side of zero: the pump is sucking hard.',
      },
      recovery: [flows, calm],
    },
    {
      id: 'p100-strainer',
      title: 'Fading a little every week',
      headline: 'Less water each week. Now it rattles.',
      story: ({ seen, well, n }) =>
        `It began after the tank was cleaned. Every week the reactor got a little less water, and nobody minded. Today it gets ${n(seen.flowM3h, 1)} m³ an hour instead of ${n(well.flowM3h, 1)}, and the pump has started to rattle.`,
      fault: { strainerBlockagePct: 94, liquidTempC: 65, tankLevelM: 0.5 },
      repair: { strainerBlockagePct: 0 },
      suspects: [
        { id: 'strainer', label: 'Something is blocking the strainer' },
        { id: 'valve', label: 'The flow valve is sticking shut', wouldBe: { valveOpeningPct: 45, liquidTempC: 65, tankLevelM: 0.5 }, why: () => 'A new valve went in, and the flow stayed where it was. The old one had been open as far as it should be.' },
        { id: 'impeller', label: 'The impeller was cut too small', wouldBe: { impellerDiaMm: 175, liquidTempC: 65, tankLevelM: 0.5 }, why: () => 'A full-size impeller arrived by van. The old one measured exactly the same.' },
      ],
      culprit: 'strainer',
      diagnosis: ({ seen, n }) =>
        `The clean-out stirred up years of dirt, and the strainer caught it, as it should. It is now ${n(seen.inputs.strainerBlockagePct, 0)} % blocked. The pump is starving, and a starving pump lets the water boil and rattle.`,
      todo: () => 'Clean it: take Strainer blocked down to nothing. Then clean it again next month.',
      finds: { suction_line: () => 'The pipe is quiet. Whatever is coming through it, there is not much of it.' },
      recovery: [flows, calm, { label: 'Strainer clear', value: (r) => `${r.inputs.strainerBlockagePct.toFixed(0)} % blocked`, ok: (r) => r.inputs.strainerBlockagePct <= 25 }],
    },
    {
      id: 'p100-reverse',
      title: 'New motor, weak pump',
      headline: 'A brand new motor, and half the water.',
      story: ({ seen, well, n }) =>
        `The old motor burned out on Friday. The new one went in on Sunday, and it hums nicely. But the reactor gets only ${n(seen.flowM3h, 1)} m³ an hour instead of ${n(well.flowM3h, 1)}, and the shop swears the motor is perfect.`,
      fault: { reverseRotation: true },
      repair: { reverseRotation: false },
      suspects: [
        { id: 'boiling', label: 'The water boils inside the pump', wouldBe: { liquidTempC: 95, tankLevelM: -1.5 }, why: () => 'The feed was cooled for a day, and nothing changed. There was never a bubble in there.' },
        { id: 'reverse', label: 'The motor is turning backwards' },
        { id: 'rings', label: 'The wear rings are worn out', wouldBe: { wearRingClearanceMm: 1.8 }, why: () => 'New rings, same weak pump. The old ones still had years in them.' },
      ],
      culprit: 'reverse',
      diagnosis: () =>
        'Two of its three wires were swapped, so the new motor runs perfectly, the wrong way round. The impeller still flings some water outwards, enough to fool a gauge and not enough to feed a reactor.',
      todo: () => 'Swap two wires: turn off Motor wired backwards. Next time, bump the motor and watch the fan before you walk away.',
      finds: { coupling: () => 'There is an arrow on the casing. It is worth watching which way the shaft goes past it.' },
      recovery: [{ label: 'Turning the right way', value: (r) => (r.inputs.reverseRotation ? 'backwards' : 'yes'), ok: (r) => !r.inputs.reverseRotation }, flows],
    },
    {
      id: 'p100-rings',
      title: 'Same feed, bigger bill',
      headline: 'Nothing is wrong, except the electricity.',
      story: ({ seen, well, n }) =>
        `The reactor gets its ${n(seen.flowM3h, 1)} m³ an hour. No noise, no alarm. But the meter shows ${n(seen.electricalPowerKW, 1)} kW for a job that used to take ${n(well.electricalPowerKW, 1)}. In five years nobody has opened this pump.`,
      fault: { wearRingClearanceMm: 1.3, valveOpeningPct: 66 },
      repair: { wearRingClearanceMm: 0.3 },
      suspects: [
        { id: 'rings', label: 'The wear rings are worn out' },
        { id: 'strainer', label: 'The strainer is blocking up', wouldBe: { strainerBlockagePct: 85, valveOpeningPct: 66 }, why: () => 'The strainer came out as clean as it went in, and the bill did not move.' },
        { id: 'air', label: 'Air is getting into the water', wouldBe: { gasVolPct: 5, valveOpeningPct: 66 }, why: () => 'Every joint was sealed again. There had been no air: with air in it, the pump would have made less pressure.' },
      ],
      culprit: 'rings',
      diagnosis: ({ seen, well, n }) =>
        `The gap round the impeller has grown from ${n(well.inputs.wearRingClearanceMm, 1)} to ${n(seen.inputs.wearRingClearanceMm, 1)} mm. Water the pump has just pushed up slips back through it and has to be pushed again. You pay for it twice.`,
      todo: () => 'Fit new rings: bring Wear-ring clearance back to where it was when new.',
      recovery: [{ label: 'Rings tight again', value: (r) => `${r.inputs.wearRingClearanceMm.toFixed(2)} mm`, ok: (r) => r.inputs.wearRingClearanceMm <= 0.4 }, flows],
    },
    {
      id: 'p100-suction-throttle',
      title: 'Throttled on the wrong side',
      headline: 'They asked for less water. They got a rattle.',
      story: ({ seen, n }) =>
        `The reactor wanted less water for a trial, so a new operator turned a wheel until the flow came down to ${n(seen.flowM3h, 1)} m³ an hour. It worked. Then the pump began to rattle and shake, and the operator went home.`,
      fault: { suctionValveOpeningPct: 8, liquidTempC: 60, tankLevelM: 0 },
      repair: { suctionValveOpeningPct: 100 },
      suspects: [
        { id: 'flow-valve', label: 'The flow valve was closed too far', wouldBe: { valveOpeningPct: 35, liquidTempC: 60, tankLevelM: 0 }, why: () => 'The flow valve was stripped and rebuilt. It had been sitting exactly where it was that morning.' },
        { id: 'inlet-valve', label: 'The inlet valve was turned down' },
        { id: 'reverse', label: 'The motor is turning backwards', wouldBe: { reverseRotation: true, liquidTempC: 60, tankLevelM: 0 }, why: () => 'The wires were swapped, and the pump got weaker. Nobody had touched the motor.' },
      ],
      culprit: 'inlet-valve',
      diagnosis: ({ seen, n }) =>
        `The valve before the pump is only ${n(seen.inputs.suctionValveOpeningPct, 0)} % open. Squeeze a pump at its mouth and it sucks so hard that the water boils. Squeeze it at the outlet and it just pushes. Same flow, very different noise.`,
      todo: () => 'Open the Suction valve all the way and leave it there. To cut the flow, use the discharge valve.',
      recovery: [{ label: 'Inlet valve wide open', value: (r) => `${r.inputs.suctionValveOpeningPct.toFixed(0)} %`, ok: (r) => r.inputs.suctionValveOpeningPct >= 95 }, calm],
    },
    {
      id: 'p100-both-pumps',
      title: 'Two pumps, hot casings',
      headline: 'Twice the pumps, and still not enough water.',
      story: ({ seen, well, n }) =>
        `The reactor was short of water, so somebody started the spare pump to help. Now both casings are hot to the touch, both are shaking, and the reactor gets ${n(seen.flowM3h, 1)} m³ an hour. It needs ${n(well.flowM3h, 1)}.`,
      fault: { pumpsRunning: 2, valveOpeningPct: 30 },
      repair: { pumpsRunning: 1, valveOpeningPct: 63 },
      suspects: [
        { id: 'boiling', label: 'The water boils inside both pumps', wouldBe: { pumpsRunning: 2, liquidTempC: 95, tankLevelM: -2 }, why: () => 'The feed was cooled and the casings stayed hot. The heat was coming from the pumps, not the water.' },
        { id: 'choked', label: 'Both pumps are pushing at a nearly shut valve' },
        { id: 'strainer', label: 'The strainer is blocked', wouldBe: { pumpsRunning: 2, strainerBlockagePct: 94 }, why: () => 'The strainer was spotless.' },
      ],
      culprit: 'choked',
      diagnosis: ({ seen, n }) =>
        `The valve is only ${n(seen.inputs.valveOpeningPct, 0)} % open, so two pumps share a trickle: ${n(seen.flowPerPumpM3h, 1)} m³ an hour each. The rest of their power just churns the same water round and round, and that is the heat.`,
      todo: () => 'Stop the spare pump, then open the Discharge valve until the reactor has its water.',
      recovery: [{ label: 'One pump running', value: (r) => String(r.inputs.pumpsRunning), ok: (r) => r.inputs.pumpsRunning === 1 }, flows],
    },
    {
      id: 'p100-air',
      title: 'The surging needle',
      headline: 'It rushes, it gasps, it rushes again.',
      story: ({ seen, well, n }) =>
        `The flow has dropped to ${n(seen.flowM3h, 1)} m³ an hour from ${n(well.flowM3h, 1)}. The outlet needle swings, the pump gasps, then carries on. The last time it made a noise the water was boiling, so everybody already knows the answer.`,
      fault: { gasVolPct: 6, tankLevelM: 0.4 },
      repair: { gasVolPct: 0, tankLevelM: 2.5 },
      suspects: [
        { id: 'boiling', label: 'The water boils inside the pump again', wouldBe: { liquidTempC: 96, tankLevelM: 0.4 }, why: ({ seen, n }) => `The feed was cooled, and the pump went on gasping. It had ${n(seen.npshMarginM, 1)} m of margin before it could boil.` },
        { id: 'air', label: 'The tank is so low that air is sucked in' },
        { id: 'rings', label: 'The wear rings are worn out', wouldBe: { wearRingClearanceMm: 1.8, tankLevelM: 0.4 }, why: () => 'New rings, same gasping. Worn rings waste power quietly. They do not make a needle swing.' },
      ],
      culprit: 'air',
      diagnosis: ({ seen, n }) =>
        `There is only ${n(seen.inputs.tankLevelM, 1)} m of water over the outlet, and it spins like a bath emptying. Down the middle of the whirlpool comes air, ${n(seen.inputs.gasVolPct, 0)} % of what the pump swallows. An impeller cannot throw air.`,
      todo: () => 'Fill the tank back up with Tank level above pump, and clear the Entrained gas.',
      finds: { suction_line: () => 'Put a hand on the pipe and you can feel it: smooth, then a flutter, then smooth again.' },
      recovery: [{ label: 'No air in the water', value: (r) => `${r.inputs.gasVolPct.toFixed(0)} %`, ok: (r) => r.inputs.gasVolPct <= 1 }, flows],
    },
  ],
};
