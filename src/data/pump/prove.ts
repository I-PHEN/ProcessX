import type { ProveSet } from '@/lib/prove/types';
import type { PumpInput, PumpResult } from '@/lib/pump/schema';

const flow = { label: 'Water to the reactor', unit: 'm³/h', decimals: 1, read: (r: PumpResult) => r.flowM3h };

export const PUMP_PROVE: ProveSet<PumpInput, PumpResult> = [
  {
    kind: 'call',
    id: 'second-pump',
    title: 'A second pump',
    view: 'discharge',
    change: { pumpsRunning: 2 },
    scene: () => 'The spare pump is switched on to help. The flow valve stays where it is.',
    ask: 'Where does the flow settle?',
    gauge: { ...flow, range: [0, 32], close: 1.5 },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `Two pumps, and the flow only goes from ${before} to ${after}. The valve is what holds the water back, so the pumps just push harder against it. The power climbs from ${n(was.electricalPowerKW, 1)} to ${n(now.electricalPowerKW, 1)} kW for almost nothing.`,
    holds: (was, now) => now.flowM3h < was.flowM3h * 1.1 && now.dischargePressureBarG > was.dischargePressureBarG && now.electricalPowerKW > was.electricalPowerKW * 1.4,
  },
  {
    kind: 'call',
    id: 'half-speed',
    title: 'Half speed',
    view: 'drive',
    change: { speedRpm: 1475 },
    scene: ({ from, to, n }) => `The motor is slowed from ${n(from.speedRpm, 0)} to ${n(to.speedRpm, 0)} rpm: half speed.`,
    ask: 'How much water reaches the reactor now?',
    gauge: { ...flow, range: [0, 20], close: 1.5 },
    why: ({ was, now, n }) =>
      `None at all. Half the speed gives only a quarter of the push: enough to lift water ${n(now.shutoffHeadM, 0)} m instead of ${n(was.shutoffHeadM, 0)}. Getting into the reactor takes ${n(now.staticHeadM, 0)} m, so the check valve never opens.`,
    holds: (was, now) => now.flowM3h === 0 && Math.abs(now.shutoffHeadM / was.shutoffHeadM - 0.25) < 0.01 && now.shutoffHeadM < now.staticHeadM,
  },
  {
    kind: 'call',
    id: 'wide-open',
    title: 'Valve wide open',
    view: 'discharge',
    change: { valveOpeningPct: 100 },
    scene: ({ from, n }) => `The flow valve goes from ${n(from.valveOpeningPct, 0)} % open to fully open. The pump has nothing left to fight.`,
    ask: 'What happens to the power it draws?',
    gauge: { label: 'Power drawn', unit: 'kW', decimals: 1, range: [0, 10], close: 0.6, read: (r) => r.electricalPowerKW },
    why: ({ was, now, before, after, n }) =>
      `It goes up, from ${before} to ${after}. The open valve lets ${n(now.flowM3h, 0)} m³/h through instead of ${n(was.flowM3h, 0)}, and it is moving the water that costs power. Squeezing the valve makes this pump draw less, not more.`,
    holds: (was, now) => now.electricalPowerKW > was.electricalPowerKW && now.flowM3h > was.flowM3h * 1.5,
  },
  {
    kind: 'call',
    id: 'backwards',
    title: 'Wired backwards',
    view: 'impeller',
    change: { reverseRotation: true },
    scene: () => 'An electrician swaps two wires, and the motor turns the wrong way.',
    ask: 'How much water still comes out?',
    gauge: { ...flow, range: [0, 20], close: 1.5 },
    why: ({ before, after }) =>
      `About half: ${after} instead of ${before}. The blades still fling water outwards, just badly. So a pump that is running and showing pressure can still be turning the wrong way.`,
    holds: (was, now) => now.flowM3h / was.flowM3h > 0.42 && now.flowM3h / was.flowM3h < 0.6 && now.dischargePressureBarG > 1,
  },
  {
    kind: 'call',
    id: 'hot-water',
    title: 'Nearly boiling water',
    view: 'suction',
    change: { liquidTempC: 95 },
    scene: ({ from, to, n }) => `The water arrives at ${n(to.liquidTempC, 0)} °C instead of ${n(from.liquidTempC, 0)}. Same tank, same pump.`,
    ask: 'How much is left of the margin that stops it boiling inside the pump?',
    gauge: { label: 'Margin before it boils', unit: 'm of water', decimals: 1, range: [0, 14], close: 1.2, read: (r) => r.npshMarginM },
    why: ({ before, after }) =>
      `Only ${after} of the ${before}. Hot water is always close to boiling, so a small drop in pressure at the inlet is enough to start bubbles. When those bubbles collapse, they eat the impeller.`,
    holds: (was, now) => now.npshMarginM < was.npshMarginM * 0.3 && now.vapourPressureKPa > was.vapourPressureKPa * 10,
  },
  {
    kind: 'job',
    id: 'half-the-bill',
    title: 'Halve the power bill',
    view: 'overview',
    scene: 'The reactor needs the same water as today, but the power bill has to come down.',
    ask: 'Use only the pump speed and the discharge valve.',
    goals: [
      { ...flow, min: 14, max: 15.5 },
      { label: 'Power drawn', unit: 'kW', decimals: 1, read: (r) => r.electricalPowerKW, max: 2.5 },
    ],
    mayMove: ['speedRpm', 'valveOpeningPct'],
    solution: { speedRpm: 2200, valveOpeningPct: 100 },
    why: ({ was, now, n }) =>
      `The same water for ${n(now.electricalPowerKW, 1)} kW instead of ${n(was.electricalPowerKW, 1)}. The half-closed valve was burning off push the motor had just paid for. Slow the motor instead, and that push is never made.`,
  },
];
