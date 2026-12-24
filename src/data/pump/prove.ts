import type { ProveSet } from '@/lib/prove/types';
import type { PumpInput, PumpResult } from '@/lib/pump/schema';

const flow = { label: 'Water to the reactor', unit: 'm³/h', decimals: 1, read: (r: PumpResult) => r.flowM3h };

export const PUMP_PROVE: ProveSet<PumpInput, PumpResult> = [
  {
    kind: 'call',
    id: 'two-slow-pumps',
    title: 'Two slow pumps',
    view: 'drive',
    change: { pumpsRunning: 2, speedRpm: 2360 },
    scene: ({ from, to, n }) => `To give the pump an easier life, the spare is started beside it and both are slowed down, from ${n(from.speedRpm, 0)} to ${n(to.speedRpm, 0)} rpm. Two pumps now share the work of one.`,
    ask: 'How much water reaches the reactor?',
    gauge: { ...flow, range: [0, 30], close: 1.7 },
    why: ({ was, now, before, after, n }) =>
      `Less than one pump gave alone: ${after} instead of ${before}. Side by side, pumps do not push any harder, they only bring more. Slowed down, each can lift water just ${n(now.shutoffHeadM, 0)} m instead of ${n(was.shutoffHeadM, 0)}, and it is the push that was needed here.`,
    holds: (was, now) => now.flowM3h < was.flowM3h * 0.8 && now.shutoffHeadM < was.shutoffHeadM * 0.7,
  },
  {
    kind: 'call',
    id: 'reactor-pushes-back',
    title: 'The reactor pushes back',
    view: 'discharge',
    change: { destPressureBarG: 3 },
    scene: ({ from, to, n }) => `The pressure inside the reactor doubles, from ${n(from.destPressureBarG, 1)} to ${n(to.destPressureBarG, 1)} bar. The pump and the valve are left alone.`,
    ask: 'How much water still gets in?',
    gauge: { ...flow, range: [0, 25], close: 1.3 },
    why: ({ was, now, before, after, n }) =>
      `Less, but far from half: ${before} becomes ${after}. Most of the pump's push was being spent on the half-shut valve. When the reactor asks for more of it, the flow drops a little, the valve takes less, and the two settle again. The pump draws less power too: ${n(now.electricalPowerKW, 1)} kW, not ${n(was.electricalPowerKW, 1)}.`,
    holds: (was, now) => now.flowM3h / was.flowM3h > 0.7 && now.flowM3h / was.flowM3h < 0.85 && now.electricalPowerKW < was.electricalPowerKW && was.valveHeadM > was.staticHeadM,
  },
  {
    kind: 'call',
    id: 'a-trim',
    title: 'A little off the edge',
    view: 'impeller',
    change: { impellerDiaMm: 185 },
    scene: ({ from, to, n }) => `The workshop trims the impeller, from ${n(from.impellerDiaMm, 0)} to ${n(to.impellerDiaMm, 0)} mm across. It still spins at the same speed.`,
    ask: 'What happens to the power it draws?',
    gauge: { label: 'Power drawn', unit: 'kW', decimals: 1, range: [0, 8], close: 0.45, read: (r) => r.electricalPowerKW },
    why: ({ was, now, before, after, n }) =>
      `${before} becomes ${after}: nearly a third gone, for a trim you can hardly see. The rim moves slower, so the water leaves it slower, and power falls much faster than size. The reactor pays for it, with ${n(now.flowM3h, 1)} m³/h instead of ${n(was.flowM3h, 1)}.`,
    holds: (was, now) => now.electricalPowerKW / was.electricalPowerKW < 0.72 && now.electricalPowerKW / was.electricalPowerKW > 0.65 && now.inputs.impellerDiaMm / was.inputs.impellerDiaMm > 0.87,
  },
  {
    kind: 'call',
    id: 'fuller-tank',
    title: 'A fuller tank',
    view: 'suction',
    change: { tankLevelM: 5 },
    scene: ({ from, to, n }) => `The tank is filled up. There are now ${n(to.tankLevelM, 1)} m of water above the pump instead of ${n(from.tankLevelM, 1)}, all pressing down on its inlet.`,
    ask: 'How much water does it send to the reactor now?',
    gauge: { ...flow, range: [0, 30], close: 1.5 },
    hardlyMoves: true,
    why: ({ was, now, before, after, n }) =>
      `Hardly any: ${before} becomes ${after}. The pump itself lifts water ${n(was.headM, 0)} m, so a couple more from the tank is a small gift. What the deeper water really buys is safety: ${n(now.npshMarginM, 0)} m to spare before it boils inside, instead of ${n(was.npshMarginM, 0)}.`,
    holds: (was, now) => now.flowM3h - was.flowM3h < 0.8 && now.npshMarginM - was.npshMarginM > 2,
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
    id: 'higher-pressure',
    title: 'A higher pressure to beat',
    view: 'overview',
    start: { destPressureBarG: 3 },
    scene: 'From now on the reactor runs at twice the pressure, and it is not getting enough water.',
    ask: 'Use only the pump speed and the discharge valve.',
    goals: [
      { ...flow, min: 14, max: 15.5 },
      { label: 'Power drawn', unit: 'kW', decimals: 1, read: (r) => r.electricalPowerKW, max: 3.4 },
    ],
    mayMove: ['speedRpm', 'valveOpeningPct'],
    solution: { speedRpm: 2650, valveOpeningPct: 100 },
    why: ({ was, now, n }) =>
      `${n(now.flowM3h, 1)} m³/h instead of ${n(was.flowM3h, 1)}, and for less power than before: ${n(now.electricalPowerKW, 1)} kW. The push was there all along, stuck behind the valve. Open it, and the motor can even slow down.`,
  },
];
