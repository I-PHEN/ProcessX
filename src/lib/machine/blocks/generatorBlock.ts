/** G-101 Generator MachineBlockSpec adapter. Pure headless TypeScript. */
import { z } from 'zod';
import { GENERATOR_PARTS } from '@/lib/generator/parts';
import { BASELINE_GENERATOR_INPUT, GENERATOR_INPUT_LIMITS as LIM, type GeneratorInput, type GeneratorResult } from '@/lib/generator/schema';
import { G101, solveGenerator } from '@/lib/generator/solver';
import { type FailureConsequence, type MachineBlockSpec, summarizeFailureConsequences } from '../blockSpec';

const within = ([lo, hi]: readonly [number, number]) => z.number().min(lo).max(hi);
const Schema: z.ZodType<GeneratorInput> = z.object({
  shaftMW: within(LIM.shaftMW), fieldPct: within(LIM.fieldPct), breaker: z.enum(['closed', 'open']), coolingPct: within(LIM.coolingPct),
  coolantC: within(LIM.coolantC), shortedPct: within(LIM.shortedPct), dustPct: within(LIM.dustPct),
});
const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

function evaluateFailures(r: GeneratorResult) {
  const codes = new Set(r.warnings.map((w) => w.code));
  const out: FailureConsequence[] = [];
  const add = (c: FailureConsequence) => out.push(c);
  if (r.trip === 'slip') add({
    code: 'POLE_SLIP', category: 'mechanical_stress', severity: 'damage', title: 'Slipped off the grid',
    mechanism: `The magnet could hold ${r.gripMW.toFixed(0)} MW and the turbine pushed ${r.inputs.shaftMW.toFixed(0)}. A rush of ${n0(r.slipKA * 1000)} amps followed.`,
    damageState: 'Coils kicked in their slots, coupling bolts strained, perhaps a cracked shaft.', interlockTripped: true, estimatedRepairUsd: 520000, estimatedDowntimeHrs: 620,
    operatorAction: 'Do not close the switch again. Inspect the coil ends, the coupling and the shaft. Then find out who turned the field down.',
  });
  if (r.trip === 'unloaded') add({
    code: 'SWITCH_OPEN', category: 'control_operator', severity: 'trip', title: 'Switch opened under load',
    mechanism: 'With the switch open nothing holds the shaft back.', damageState: 'The turbine’s own protection stopped it.', interlockTripped: true, estimatedRepairUsd: 12000, estimatedDowntimeHrs: 20,
    operatorAction: 'Check why the switch opened. Bring the turbine up again, match the grid, then close it.',
  });
  if (r.trip === 'coils' || r.trip === 'magnet') add({
    code: 'OVERHEATED', category: 'degradation_fouling', severity: 'damage', title: r.trip === 'coils' ? 'Coils overheated' : 'Magnet coil overheated',
    mechanism: r.trip === 'coils' ? `${r.coilC.toFixed(0)} °C in the coils, over a limit of ${G101.coilTripC}.` : `${r.magnetC.toFixed(0)} °C in the magnet’s coil, over a limit of ${G101.magnetTripC}.`,
    damageState: 'Years of insulation life gone in an afternoon.', interlockTripped: true, estimatedRepairUsd: 180000, estimatedDowntimeHrs: 240, operatorAction: 'Let it cool, test the insulation, and restore the cooling before it runs again.',
  });
  else if (codes.has('COILS_HOT') || codes.has('MAGNET_HOT')) add({
    code: 'HOT', category: 'degradation_fouling', severity: 'caution', title: 'Copper running hot',
    mechanism: `Coils at ${r.coilC.toFixed(0)} °C, magnet at ${r.magnetC.toFixed(0)} °C.`, damageState: 'Insulation ages about twice as fast for every ten degrees.', interlockTripped: false, estimatedRepairUsd: 9000, estimatedDowntimeHrs: 10,
    operatorAction: 'Check cooling water and air passages, or lower the field or the load.',
  });
  if (codes.has('LEANING')) add({
    code: 'LEANING', category: 'control_operator', severity: 'caution', title: 'Close to letting go',
    mechanism: `It leans ${r.leanDeg.toFixed(0)} degrees and has ${r.sparePct.toFixed(0)} % of grip to spare.`, damageState: 'None yet. A bump on the grid would be enough.', interlockTripped: false, estimatedRepairUsd: 0, estimatedDowntimeHrs: 1,
    operatorAction: 'Raise the field, or ask the turbine for less.',
  });
  if (codes.has('OVERLOAD')) add({
    code: 'OVERLOAD', category: 'control_operator', severity: 'caution', title: 'Coils over their rating',
    mechanism: `${n0(r.currentKA * 1000)} amps in the coils.`, damageState: 'Extra heat in the copper.', interlockTripped: false, estimatedRepairUsd: 3000, estimatedDowntimeHrs: 4, operatorAction: 'Lower the field or the load a little.',
  });
  if (codes.has('SHORTED')) add({
    code: 'SHORTED', category: 'mechanical_stress', severity: 'caution', title: 'Shorted turns in the magnet',
    mechanism: `${r.inputs.shortedPct.toFixed(0)} % of the turns do nothing.`, damageState: 'One side of the shaft warms up and bends it.', interlockTripped: false, estimatedRepairUsd: 140000, estimatedDowntimeHrs: 300, operatorAction: 'Plan a stop and have the magnet’s coil re-insulated.',
  });
  if (codes.has('DUST')) add({
    code: 'DUST', category: 'degradation_fouling', severity: 'caution', title: 'Blocked air passages',
    mechanism: `Dust closes ${r.inputs.dustPct.toFixed(0)} % of them.`, damageState: 'The copper cannot get rid of its heat.', interlockTripped: false, estimatedRepairUsd: 16000, estimatedDowntimeHrs: 30, operatorAction: 'Stop, open it and clean the passages with dry ice or a vacuum.',
  });
  return summarizeFailureConsequences('G-101', out);
}

type BlockInput = GeneratorInput & Record<string, unknown>;
const num = (key: keyof typeof LIM, label: string, unit: string, step: number, group: 'operating' | 'fault', description: string) => ({ key, label, unit, kind: 'number', min: LIM[key][0], max: LIM[key][1], step, group, description }) as const;

export const GENERATOR_MACHINE_BLOCK: MachineBlockSpec<BlockInput, GeneratorResult> = {
  id: 'G-101',
  slug: 'generator',
  name: 'Synchronous Generator',
  industryTags: ['power', 'hydro', 'gas turbines', 'ships'],
  summary: 'Two-pole air-cooled generator of 47 MVA at 11 kV, with its field supply, air coolers and grid switch.',
  baselineInput: { ...BASELINE_GENERATOR_INPUT } as BlockInput,
  inputSchema: Schema as z.ZodType<BlockInput>,
  ports: [
    { id: 'shaft', label: 'Shaft', kind: 'shaft', direction: 'in', nominalUnit: 'kW' },
    { id: 'electricity', label: 'Electricity', kind: 'electrical', direction: 'out', nominalUnit: 'kW' },
    { id: 'losses', label: 'Heat to the Cooling Water', kind: 'thermal', direction: 'out', nominalUnit: 'kW' },
  ],
  controls: [
    num('shaftMW', 'Push From the Turbine', 'MW', 1, 'operating', 'Power put into the shaft.'),
    num('fieldPct', 'Field Current', '%', 1, 'operating', 'How strong the magnet is. Too low and it loses its grip on the grid.'),
    { key: 'breaker', label: 'Grid Switch', unit: '', kind: 'enum', options: [{ value: 'closed', label: 'Closed' }, { value: 'open', label: 'Open' }], group: 'operating', description: 'Joins the coils to the grid.' },
    num('coolingPct', 'Cooling Water', '%', 5, 'operating', 'Water through the air coolers.'),
    num('coolantC', 'Water Temperature', '°C', 1, 'operating', 'How warm the cooling water arrives.'),
    num('shortedPct', 'Shorted Turns in the Magnet', '%', 1, 'fault', 'Turns of the magnet’s coil that touch and do nothing.'),
    num('dustPct', 'Dust in the Air Passages', '%', 5, 'fault', 'Blocks the cooling air.'),
  ],
  readouts: [
    { id: 'power', label: 'Power Sent', unit: 'MW', getValue: (r) => r.powerMW, format: (v) => v.toFixed(1) },
    { id: 'lean', label: 'Lean Ahead of the Grid', unit: 'degrees', getValue: (r) => r.leanDeg, format: (v) => v.toFixed(0), safeRange: [0, 62] },
    { id: 'grip', label: 'Most the Magnet Can Hold', unit: 'MW', getValue: (r) => r.gripMW, format: (v) => v.toFixed(0) },
    { id: 'support', label: 'Support to the Grid (Reactive Power)', unit: 'MVAr', getValue: (r) => r.supportMVAr, format: (v) => v.toFixed(0) },
    { id: 'current', label: 'Coil Current', unit: 'A', getValue: (r) => r.currentKA * 1000, format: n0, safeRange: [0, 2550] },
    { id: 'slip_current', label: 'Rush of Current While Slipping', unit: 'A', getValue: (r) => r.slipKA * 1000, format: n0, safeRange: [0, 0] },
    { id: 'coil_temp', label: 'Coil Temperature', unit: '°C', getValue: (r) => r.coilC, format: (v) => v.toFixed(0), safeRange: [0, 115] },
    { id: 'magnet_temp', label: 'Magnet Coil Temperature', unit: '°C', getValue: (r) => r.magnetC, format: (v) => v.toFixed(0), safeRange: [0, 120] },
    { id: 'efficiency', label: 'Push Turned Into Electricity', unit: '%', getValue: (r) => r.efficiencyPct, format: (v) => v.toFixed(1) },
  ],
  stressPresets: [
    { id: 'weak_field', label: 'Weaken the magnet', tagline: 'Half the field, and the turbine still pushing', category: 'control_operator', patch: { fieldPct: 50 } },
    { id: 'no_water', label: 'Shut the cooling water', tagline: 'Only a trickle through the coolers', category: 'degradation_fouling', patch: { coolingPct: 12 } },
    { id: 'choked', label: 'Choke it with dust', tagline: '70 % of the air passages blocked', category: 'degradation_fouling', patch: { dustPct: 70 } },
    { id: 'cut_off', label: 'Open the switch', tagline: 'Cut off from the grid at full push', category: 'control_operator', patch: { breaker: 'open' } },
  ],
  partIds: [...GENERATOR_PARTS.ids],
  cameraPresets: ['overview', 'teardown', 'magnet', 'coils', 'cooling', 'field', 'switch', 'lean'],
  solve: (input) => solveGenerator(input),
  evaluatePorts: (r) => [
    { portId: 'shaft', kind: 'shaft', label: 'Shaft', value: r.inputs.shaftMW * 1000, unit: 'kW', display: `${n0(r.inputs.shaftMW * 1000)} kW at ${n0(r.rpm)} rpm`, status: r.trip ? 'alarm' : 'normal' },
    { portId: 'electricity', kind: 'electrical', label: 'Electricity', value: r.powerMW * 1000, unit: 'kW', display: `${n0(r.powerMW * 1000)} kW at ${r.terminalKV.toFixed(1)} kV`, status: r.trip ? 'alarm' : 'normal' },
    { portId: 'losses', kind: 'thermal', label: 'Heat to the Cooling Water', value: r.lossKW, unit: 'kW', display: `${n0(r.lossKW)} kW` },
  ],
  evaluateFailures,
  toAcousticChannels: (r) => {
    const severity = evaluateFailures(r).severity;
    const on = r.trip ? 0 : 1;
    return {
      // Twice the grid's frequency: the hum of every transformer you have ever stood next to.
      rotational: { shaftHz: 50, bladePassHz: 100, gain: on * (0.08 + 0.12 * Math.min(1.2, r.currentKA / 2.47)) },
      flowTurbulence: on * 0.22,
      ...(r.regime === 'leaning' ? { pulsationChug: { rateHz: 1.3, gain: 0.1 } } : {}),
      alertLevel: severity === 'normal' ? 'calm' : severity === 'caution' ? 'caution' : 'alarm',
      activeSignature: r.trip ? 'Generator tripped, silent' : r.regime === 'leaning' ? 'Hum with a slow, uneasy beat' : 'Steady hum at twice the grid’s beat',
    };
  },
  gibbsDomainNotes: [
    'Speed never changes on the grid. More push makes the magnet lean further ahead, not turn faster.',
    'The most power it can hold is proportional to the field. If the turbine pushes harder than that, it slips.',
    'Lowering the field from the design point first lowers the coil current, then raises it again as the generator starts to lean on the grid (the V-curve).',
    'The slip current is an estimate of size, not of damage.',
    'Call reactive power “help for the grid” or “support” first, and use the engineering name only when asked.',
  ],
};
