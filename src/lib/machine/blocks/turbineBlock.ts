/** ST-101 Steam Turbine MachineBlockSpec adapter. Pure headless TypeScript. */
import { z } from 'zod';
import { TURBINE_PARTS } from '@/lib/turbine/parts';
import { BASELINE_TURBINE_INPUT, TURBINE_INPUT_LIMITS as LIM, type TurbineInput, type TurbineResult } from '@/lib/turbine/schema';
import { solveTurbine, ST101 } from '@/lib/turbine/solver';
import { type FailureConsequence, type MachineBlockSpec, summarizeFailureConsequences } from '../blockSpec';

const within = ([lo, hi]: readonly [number, number]) => z.number().min(lo).max(hi);
const Schema: z.ZodType<TurbineInput> = z.object({
  steamBar: within(LIM.steamBar), steamC: within(LIM.steamC), valvePct: within(LIM.valvePct), exhaustBar: within(LIM.exhaustBar),
  load: z.enum(['grid', 'lost']), governor: z.enum(['working', 'stuck']), saltPct: within(LIM.saltPct), oilPct: within(LIM.oilPct),
});
const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

function evaluateFailures(r: TurbineResult) {
  const codes = new Set(r.warnings.map((w) => w.code));
  const out: FailureConsequence[] = [];
  const add = (c: FailureConsequence) => out.push(c);
  if (r.trip === 'overspeed') add({
    code: 'OVERSPEED', category: 'mechanical_stress', severity: 'damage', title: 'Turbine ran away',
    mechanism: `The grid let go and the governor valve did not move. In ${r.runawayS.toFixed(1)} s the shaft reached ${n0(r.peakRpm)} rpm.`,
    damageState: `The pull on each last blade rose to ${r.bladePullT.toFixed(0)} tonnes. Roots stretch and crack. Every row has to come out and be checked.`,
    interlockTripped: true, estimatedRepairUsd: 640000, estimatedDowntimeHrs: 700, operatorAction: 'Do not restart. Open it, check every blade root, and free the governor valve. Then test both valves every week.',
  });
  else if (codes.has('LOAD_LOST')) add({
    code: 'LOAD_LOST', category: 'control_operator', severity: 'caution', title: 'Grid lost, governor caught it',
    mechanism: `Speed rose to ${n0(r.peakRpm)} rpm and came back.`, damageState: 'None. The city has no power from here until the switch closes again.',
    interlockTripped: false, estimatedRepairUsd: 0, estimatedDowntimeHrs: 1, operatorAction: 'Match speed to the grid and close the switch.',
  });
  if (r.trip === 'vacuum') add({
    code: 'VACUUM_TRIP', category: 'hydraulic_phase', severity: 'trip', title: 'Tripped on lost vacuum',
    mechanism: `The condenser rose to ${r.inputs.exhaustBar.toFixed(2)} bar.`, damageState: 'Hot, thick steam shakes the long blades. The trip came in time.',
    interlockTripped: true, estimatedRepairUsd: 9000, estimatedDowntimeHrs: 18, operatorAction: 'Find the air leak or restore the cooling water, then restart.',
  });
  else if (codes.has('POOR_VACUUM')) add({
    code: 'POOR_VACUUM', category: 'control_operator', severity: 'caution', title: 'Weak vacuum',
    mechanism: `The condenser is at ${r.inputs.exhaustBar.toFixed(2)} bar.`, damageState: 'Power is left in the steam.',
    interlockTripped: false, estimatedRepairUsd: 2500, estimatedDowntimeHrs: 4, operatorAction: 'Check the cooling water and look for air leaks.',
  });
  if (r.trip === 'bearing') add({
    code: 'BEARING_TRIP', category: 'mechanical_stress', severity: 'damage', title: 'Bearing wiped',
    mechanism: `With ${r.inputs.oilPct.toFixed(0)} % of its oil the bearing reached ${r.bearingC.toFixed(0)} °C.`, damageState: 'The soft lining has smeared. The shaft is saved, the bearing is not.',
    interlockTripped: true, estimatedRepairUsd: 95000, estimatedDowntimeHrs: 160, operatorAction: 'Replace the lining, clean the oil filter and test the standby pump.',
  });
  else if (codes.has('BEARING_HOT')) add({
    code: 'BEARING_HOT', category: 'mechanical_stress', severity: 'caution', title: 'Hot bearing',
    mechanism: `${r.bearingC.toFixed(0)} °C, with ${r.inputs.oilPct.toFixed(0)} % of the oil it should have.`, damageState: 'None yet.',
    interlockTripped: false, estimatedRepairUsd: 3500, estimatedDowntimeHrs: 6, operatorAction: 'Start the standby oil pump and change the filter.',
  });
  if (codes.has('WET_STEAM')) {
    const bad = r.exhaustWetPct > 14.5;
    add({
      code: 'WET_STEAM', category: 'mechanical_stress', severity: bad ? 'damage' : 'caution', title: bad ? 'Droplets eating the last blades' : 'Steam getting wet',
      mechanism: `${r.exhaustWetPct.toFixed(1)} % of the steam is water by the last row. The limit is ${ST101.wetLimitPct} %.`, damageState: bad ? 'The leading edges wear to a saw blade within months.' : 'Slow wear.',
      interlockTripped: false, estimatedRepairUsd: bad ? 210000 : 8000, estimatedDowntimeHrs: bad ? 260 : 8, operatorAction: 'Ask the boiler for hotter steam, or run at a lower pressure until it can give it.',
    });
  }
  if (codes.has('SALT')) add({
    code: 'SALT', category: 'degradation_fouling', severity: 'caution', title: 'Salt on the blades',
    mechanism: `Only ${r.steamKgS.toFixed(0)} kg/s gets through, and ${r.efficiencyPct.toFixed(0)} % of the work is kept.`, damageState: 'Rough, narrowed passages. Salt also makes a governor valve stick.',
    interlockTripped: false, estimatedRepairUsd: 30000, estimatedDowntimeHrs: 40, operatorAction: 'Wash the blades with wet steam at low load, and look at the boiler water.',
  });
  if (codes.has('GOVERNOR_STUCK')) add({
    code: 'GOVERNOR_STUCK', category: 'control_operator', severity: 'caution', title: 'Governor valve does not move',
    mechanism: 'It holds its place whatever the speed does.', damageState: 'None yet. The stop valve is now the only thing between this machine and a runaway.',
    interlockTripped: false, estimatedRepairUsd: 6000, estimatedDowntimeHrs: 10, operatorAction: 'Free the valve and clean its stem before anything else.',
  });
  if (codes.has('HOT_STEAM')) add({
    code: 'HOT_STEAM', category: 'mechanical_stress', severity: 'caution', title: 'Steam too hot',
    mechanism: `${r.inputs.steamC.toFixed(0)} °C, over a limit of ${ST101.steamLimitC} °C.`, damageState: 'The first blades creep: they stretch a little every hour.',
    interlockTripped: false, estimatedRepairUsd: 15000, estimatedDowntimeHrs: 12, operatorAction: 'Bring the steam temperature down at the boiler.',
  });
  return summarizeFailureConsequences('ST-101', out);
}

type BlockInput = TurbineInput & Record<string, unknown>;
const num = (key: keyof TurbineInput & string, label: string, unit: string, step: number, group: 'operating' | 'fault', description: string) =>
  ({ key, label, unit, kind: 'number', min: LIM[key as keyof typeof LIM][0], max: LIM[key as keyof typeof LIM][1], step, group, description }) as const;

export const TURBINE_MACHINE_BLOCK: MachineBlockSpec<BlockInput, TurbineResult> = {
  id: 'ST-101',
  slug: 'turbine',
  name: 'Steam Turbine',
  industryTags: ['power', 'sugar', 'paper', 'refining', 'chemicals'],
  summary: 'Nine-row condensing steam turbine of about 40 MW with a governor valve, a stop valve and a vacuum exhaust.',
  baselineInput: { ...BASELINE_TURBINE_INPUT } as BlockInput,
  inputSchema: Schema as z.ZodType<BlockInput>,
  ports: [
    { id: 'steam_in', label: 'Steam', kind: 'material', direction: 'in', nominalUnit: 'kg/h' },
    { id: 'exhaust_out', label: 'Exhaust', kind: 'material', direction: 'out', nominalUnit: 'kg/h' },
    { id: 'shaft', label: 'Shaft', kind: 'shaft', direction: 'out', nominalUnit: 'kW' },
  ],
  controls: [
    num('steamBar', 'Steam Pressure', 'bar', 1, 'operating', 'Pressure of the steam from the boiler.'),
    num('steamC', 'Steam Temperature', '°C', 5, 'operating', 'Hotter steam does more work and stays dry longer.'),
    num('valvePct', 'Governor Valve', '% open', 1, 'operating', 'How much steam gets in.'),
    num('exhaustBar', 'Condenser Pressure', 'bar', 0.01, 'operating', 'Lower pulls more work out of the steam.'),
    { key: 'load', label: 'Grid', unit: '', kind: 'enum', options: [{ value: 'grid', label: 'Holding on' }, { value: 'lost', label: 'Gone' }], group: 'operating', description: 'The grid holds the speed. When it is gone, only the governor can.' },
    { key: 'governor', label: 'Governor Valve Movement', unit: '', kind: 'enum', options: [{ value: 'working', label: 'Moves freely' }, { value: 'stuck', label: 'Stuck' }], group: 'fault', description: 'A stuck valve cannot shut when the grid lets go.' },
    num('saltPct', 'Salt on the Blades', '%', 5, 'fault', 'Salt carried over from the boiler narrows and roughens the way through.'),
    num('oilPct', 'Oil to the Bearings', '%', 5, 'fault', 'Less oil, hotter bearings.'),
  ],
  readouts: [
    { id: 'power', label: 'Power Made', unit: 'MW', getValue: (r) => r.powerKW / 1000, format: (v) => v.toFixed(1) },
    { id: 'steam', label: 'Steam Flow', unit: 'kg/s', getValue: (r) => r.steamKgS, format: (v) => v.toFixed(1) },
    { id: 'speed', label: 'Speed', unit: 'rpm', getValue: (r) => r.rpm, format: n0 },
    { id: 'peak_speed', label: 'Fastest It Went', unit: 'rpm', getValue: (r) => r.peakRpm, format: n0, safeRange: [2900, 3200] },
    { id: 'blade_pull', label: 'Pull on One Last Blade', unit: 'tonnes', getValue: (r) => r.bladePullT, format: (v) => v.toFixed(0) },
    { id: 'efficiency', label: 'Work Kept', unit: '%', getValue: (r) => r.efficiencyPct, format: (v) => v.toFixed(1) },
    { id: 'wetness', label: 'Water in the Last Row', unit: '%', getValue: (r) => r.exhaustWetPct, format: (v) => v.toFixed(1), safeRange: [0, 12] },
    { id: 'first_row', label: 'First Row Pressure', unit: 'bar', getValue: (r) => r.inletBar, format: (v) => v.toFixed(1) },
    { id: 'exhaust_temp', label: 'Exhaust Temperature', unit: '°C', getValue: (r) => r.exhaustC, format: (v) => v.toFixed(0) },
    { id: 'swell', label: 'Times the Steam Swells', unit: 'times', getValue: (r) => r.swell, format: n0 },
    { id: 'bearing', label: 'Bearing Temperature', unit: '°C', getValue: (r) => r.bearingC, format: (v) => v.toFixed(0), safeRange: [40, 95] },
  ],
  stressPresets: [
    { id: 'runaway', label: 'Let the grid go', tagline: 'The grid is lost and the governor valve is stuck', category: 'mechanical_stress', patch: { load: 'lost', governor: 'stuck' } },
    { id: 'wet', label: 'Feed it wet steam', tagline: 'Steam at 400 °C instead of 510', category: 'mechanical_stress', patch: { steamC: 400 } },
    { id: 'no_vacuum', label: 'Lose the vacuum', tagline: 'Air leaks in and the condenser rises to 0.3 bar', category: 'hydraulic_phase', patch: { exhaustBar: 0.3 } },
    { id: 'no_oil', label: 'Starve the bearings', tagline: 'A quarter of the oil they need', category: 'mechanical_stress', patch: { oilPct: 25 } },
  ],
  partIds: [...TURBINE_PARTS.ids],
  cameraPresets: ['overview', 'teardown', 'blades', 'last', 'governor', 'bearing', 'exhaust', 'grid'],
  solve: (input) => solveTurbine(input),
  evaluatePorts: (r) => [
    { portId: 'steam_in', kind: 'material', label: 'Steam', value: r.steamKgS * 3600, unit: 'kg/h', display: `${n0(r.steamKgS * 3600)} kg/h @ ${r.inputs.steamC.toFixed(0)} °C, ${r.inputs.steamBar.toFixed(0)} bar`, status: r.trip ? 'alarm' : 'normal' },
    { portId: 'exhaust_out', kind: 'material', label: 'Exhaust', value: r.steamKgS * 3600, unit: 'kg/h', display: `${n0(r.steamKgS * 3600)} kg/h @ ${r.exhaustC.toFixed(0)} °C, ${r.exhaustWetPct.toFixed(1)} % water`, status: r.exhaustWetPct > ST101.wetLimitPct ? 'caution' : 'normal' },
    { portId: 'shaft', kind: 'shaft', label: 'Shaft', value: r.shaftKW, unit: 'kW', display: `${n0(r.shaftKW)} kW at ${n0(r.rpm)} rpm`, status: r.trip ? 'alarm' : 'normal' },
  ],
  evaluateFailures,
  toAcousticChannels: (r) => {
    const on = r.trip ? 0 : 1;
    const severity = evaluateFailures(r).severity;
    return {
      rotational: { shaftHz: 50 * (r.rpm / 3000), bladePassHz: 420 * (r.rpm / 3000), gain: on * 0.13 },
      rotorWhine: { hz: 900 * (r.peakRpm / 3000), gain: on * (r.regime === 'idling' ? 0.05 : 0.08) },
      flowTurbulence: on * Math.min(0.8, r.steamKgS / 55),
      vaporHiss: on * (r.inputs.valvePct < 45 && r.steamKgS > 5 ? 0.45 : 0.12),
      alertLevel: severity === 'normal' ? 'calm' : severity === 'caution' ? 'caution' : 'alarm',
      activeSignature: r.trip ? 'Turbine tripped, silent' : r.regime === 'idling' ? 'Idling at full speed, no load' : `Steady hum at ${n0(r.rpm)} rpm`,
    };
  },
  gibbsDomainNotes: [
    'On the grid the speed is fixed. Opening the governor valve adds power, not speed.',
    'When the grid lets go, the steam’s power goes into speed. The governor has about a third of a second; the stop valve trips at 3,300 rpm.',
    'The pull on a blade goes with the square of speed: a tenth faster is a fifth more pull.',
    'A lower condenser pressure gives more work, but the steam also gets wetter and leaves faster, so the gain fades.',
    'Baumann’s rule and the bearing fit show the direction and usual limits; do not present them as a design.',
  ],
};
