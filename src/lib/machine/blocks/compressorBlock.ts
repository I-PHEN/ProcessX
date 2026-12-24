/** K-101 Centrifugal Gas Compressor MachineBlockSpec adapter. Pure headless TypeScript. */
import { z } from 'zod';
import { BASELINE_COMPRESSOR_INPUT, COMPRESSOR_INPUT_LIMITS as LIM, type CompressorInput, type CompressorResult } from '@/lib/compressor/schema';
import { K101, solveCompressor } from '@/lib/compressor/solver';
import { type FailureConsequence, type MachineBlockSpec, summarizeFailureConsequences } from '../blockSpec';

const within = ([lo, hi]: readonly [number, number]) => z.number().min(lo).max(hi);

export const CompressorBlockInputSchema: z.ZodType<CompressorInput> = z.object({
  speedRpm: within(LIM.speedRpm),
  valvePct: within(LIM.valvePct),
  linePressureBar: within(LIM.linePressureBar),
  suctionPressureBar: within(LIM.suctionPressureBar),
  suctionTempC: within(LIM.suctionTempC),
  heaviesPct: within(LIM.heaviesPct),
  hydrogenPct: within(LIM.hydrogenPct),
  recycleMode: z.enum(['auto', 'manual']),
  recycleManualPct: within(LIM.recycleManualPct),
  strainerPct: within(LIM.strainerPct),
  foulingPct: within(LIM.foulingPct),
});

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

function evaluateCompressorFailures(r: CompressorResult) {
  const codes = new Set(r.warnings.map((w) => w.code));
  const out: FailureConsequence[] = [];
  const add = (c: FailureConsequence) => out.push(c);

  if (r.surge) {
    add({
      code: 'SURGE', category: 'hydraulic_phase', severity: 'damage', title: 'Compressor surging',
      mechanism: `Too little gas gets through, so the flow turns back ${n0(60 * r.surge.hz)} times a minute, from ${n0(r.surge.maxTph)} t/h forward to ${n0(-r.surge.minTph)} t/h backwards.`,
      damageState: 'Each blow slams the shaft along its thrust bearing. Seals rub, bearings wipe, wheels can crack.',
      interlockTripped: false, estimatedRepairUsd: 420000, estimatedDowntimeHrs: 500,
      operatorAction: 'Open the recycle valve at once, or stop the machine. Never try to push through it. Then inspect the thrust bearing and seals before restarting.',
    });
  } else if (codes.has('NEAR_SURGE')) {
    add({
      code: 'NEAR_SURGE', category: 'control_operator', severity: 'caution', title: 'Close to surge, unprotected',
      mechanism: `${r.roomPct.toFixed(0)} % of the flow is left before surge, and the recycle valve is held by hand.`,
      damageState: 'None yet. A small upset is now enough.',
      interlockTripped: false, estimatedRepairUsd: 1500, estimatedDowntimeHrs: 2, operatorAction: 'Put the recycle valve back on automatic.',
    });
  } else if (codes.has('RECYCLE_HELD')) {
    add({
      code: 'RECYCLE_HELD', category: 'control_operator', severity: 'caution', title: 'Surge protection switched off',
      mechanism: `The recycle valve is held at ${r.recycleOpenPct.toFixed(0)} % by hand.`, damageState: 'None yet. Nothing will catch the next upset.',
      interlockTripped: false, estimatedRepairUsd: 800, estimatedDowntimeHrs: 1, operatorAction: 'Put the recycle valve back on automatic.',
    });
  }
  if (codes.has('STRAINER_COLLAPSE')) {
    add({
      code: 'STRAINER_COLLAPSE', category: 'mechanical_stress', severity: 'damage', title: 'Suction strainer folding',
      mechanism: `The blocked strainer holds back ${r.strainerDropBar.toFixed(1)} bar and is built for ${K101.strainerLimitBar} bar.`,
      damageState: 'The basket folds and its pieces go through wheels turning two hundred times a second.',
      interlockTripped: false, estimatedRepairUsd: 260000, estimatedDowntimeHrs: 340,
      operatorAction: 'Stop the machine, vent it and clean the strainer. Find out where the dirt came from.',
    });
  } else if (codes.has('STRAINER')) {
    add({
      code: 'STRAINER', category: 'degradation_fouling', severity: 'caution', title: 'Suction strainer blocking',
      mechanism: `${r.strainerDropBar.toFixed(1)} bar is lost before the gas reaches the wheels.`, damageState: 'Less gas delivered, and less room before surge.',
      interlockTripped: false, estimatedRepairUsd: 4000, estimatedDowntimeHrs: 8, operatorAction: 'Plan a stop and clean the strainer.',
    });
  }
  if (codes.has('STONEWALL')) {
    add({
      code: 'STONEWALL', category: 'hydraulic_phase', severity: 'damage', title: 'Running in stonewall',
      mechanism: `The gas nears the speed of sound inside the first wheel: ${n0(r.inletM3h)} of the ${n0(r.chokeM3h)} m³/h it can ever pass.`,
      damageState: 'Shock waves shake the blades. Kept there, they crack from fatigue.',
      interlockTripped: false, estimatedRepairUsd: 85000, estimatedDowntimeHrs: 140,
      operatorAction: 'Close the outlet valve a little, or slow the machine, until it makes pressure again.',
    });
  }
  if (r.trip === 'overload') {
    add({
      code: 'TRIP_OVERLOAD', category: 'control_operator', severity: 'trip', title: 'Motor tripped on overload',
      mechanism: 'Cold or heavy gas is denser, so each turn moves more of it and the motor has to work harder.',
      damageState: 'No damage. The pipeline loses its gas until the machine is restarted.',
      interlockTripped: true, estimatedRepairUsd: 3000, estimatedDowntimeHrs: 5, operatorAction: 'Slow the machine down, let the motor cool, then restart.',
    });
  } else if (codes.has('MOTOR_HIGH')) {
    add({
      code: 'MOTOR_HIGH', category: 'control_operator', severity: 'caution', title: 'Motor above its rating',
      mechanism: `It is carrying ${r.motorLoadPct.toFixed(0)} % of its rated load.`, damageState: 'The windings age faster.',
      interlockTripped: false, estimatedRepairUsd: 2000, estimatedDowntimeHrs: 3, operatorAction: 'Slow the machine down a little.',
    });
  }
  if (codes.has('DIRTY')) {
    add({
      code: 'DIRTY', category: 'degradation_fouling', severity: 'caution', title: 'Caked wheels',
      mechanism: r.efficiencyPct > 0 ? `Only ${r.efficiencyPct.toFixed(0)} % of the power now ends up as pressure.` : 'Dirt has narrowed the passages.',
      damageState: 'Wasted power, and an uneven crust can shake the shaft.',
      interlockTripped: false, estimatedRepairUsd: 38000, estimatedDowntimeHrs: 36, operatorAction: 'Wash or clean the wheels at the next stop, and look at the gas filters.',
    });
  }
  return summarizeFailureConsequences('K-101', out);
}

type BlockInput = CompressorInput & Record<string, unknown>;

export const COMPRESSOR_MACHINE_BLOCK: MachineBlockSpec<BlockInput, CompressorResult> = {
  id: 'K-101',
  slug: 'compressor',
  name: 'Centrifugal Gas Compressor',
  industryTags: ['natural gas', 'hydrogen', 'ammonia', 'pipelines', 'chemicals'],
  summary: 'Three-wheel centrifugal compressor lifting natural gas from about 35 to 70 bar, with a variable-speed motor, a cooler and an anti-surge recycle.',
  baselineInput: { ...BASELINE_COMPRESSOR_INPUT } as BlockInput,
  inputSchema: CompressorBlockInputSchema as z.ZodType<BlockInput>,
  ports: [
    { id: 'suction_gas_in', label: 'Suction Gas', kind: 'material', direction: 'in', nominalUnit: 'kg/h', notes: 'Full stream (flow, temperature, pressure, composition) in result.streams.suction.' },
    { id: 'discharge_gas_out', label: 'Discharge Gas', kind: 'material', direction: 'out', nominalUnit: 'kg/h', notes: 'After the cooler. Full stream in result.streams.discharge.' },
    { id: 'motor_power_in', label: 'Motor Power', kind: 'electrical', direction: 'in', nominalUnit: 'kW', notes: 'What the grid supplies when its own motor drives it.' },
    { id: 'shaft_power_in', label: 'Shaft Power', kind: 'shaft', direction: 'in', nominalUnit: 'kW', notes: 'What a turbine would supply at the coupling in place of the motor. Use one of the two.' },
    { id: 'cooler_heat_out', label: 'Cooler Heat', kind: 'thermal', direction: 'out', nominalUnit: 'kW' },
  ],
  controls: [
    { key: 'speedRpm', label: 'Shaft Speed', unit: 'rpm', kind: 'number', min: 9000, max: 12600, step: 50, group: 'operating', description: 'Pressure follows the square of speed.' },
    { key: 'valvePct', label: 'Outlet Valve', unit: '% open', kind: 'number', min: 0, max: 100, step: 1, group: 'operating', description: 'The valve between the compressor and the pipeline.' },
    { key: 'linePressureBar', label: 'Pipeline Pressure', unit: 'bar', kind: 'number', min: 48, max: 84, step: 0.5, group: 'operating', description: 'What the compressor has to push against.' },
    { key: 'suctionPressureBar', label: 'Supply Pressure', unit: 'bar', kind: 'number', min: 28, max: 42, step: 0.5, group: 'operating', description: 'Pressure of the gas arriving.' },
    { key: 'suctionTempC', label: 'Gas Temperature', unit: '°C', kind: 'number', min: 0, max: 60, step: 1, group: 'operating', description: 'Hot gas is thinner and harder to squeeze.' },
    { key: 'heaviesPct', label: 'Ethane and Propane', unit: 'mol %', kind: 'number', min: 2, max: 25, step: 1, group: 'operating', description: 'More of them makes the gas heavier and easier to squeeze.' },
    { key: 'hydrogenPct', label: 'Hydrogen Blended In', unit: 'mol %', kind: 'number', min: 0, max: 30, step: 1, group: 'operating', description: 'Hydrogen makes the gas lighter and harder to squeeze.' },
    { key: 'recycleMode', label: 'Recycle Valve Control', unit: '', kind: 'enum', options: [{ value: 'auto', label: 'Automatic' }, { value: 'manual', label: 'By hand' }], group: 'operating', description: 'Automatic opens the anti-surge recycle in time. By hand it stays where it is left.' },
    { key: 'recycleManualPct', label: 'Recycle Valve Opening', unit: '%', kind: 'number', min: 0, max: 100, step: 1, group: 'operating', description: 'Used by hand; ignored on automatic.' },
    { key: 'strainerPct', label: 'Strainer Blockage', unit: '%', kind: 'number', min: 0, max: 90, step: 1, group: 'fault', description: 'Lost open area in the suction strainer.' },
    { key: 'foulingPct', label: 'Dirt on the Wheels', unit: '%', kind: 'number', min: 0, max: 100, step: 5, group: 'fault', description: 'A crust that narrows and roughens the passages.' },
  ],
  readouts: [
    { id: 'delivered', label: 'Gas Delivered', unit: 't/h', getValue: (r) => r.deliveredTph, format: (v) => v.toFixed(0) },
    { id: 'discharge_pressure', label: 'Discharge Pressure', unit: 'bar', getValue: (r) => r.dischargeBar, format: (v) => v.toFixed(1) },
    { id: 'edge_pressure', label: 'Most Pressure It Can Make (Surge Begins There)', unit: 'bar', getValue: (r) => r.edgeBar, format: (v) => v.toFixed(1) },
    { id: 'discharge_temp', label: 'Discharge Temperature', unit: '°C', getValue: (r) => r.dischargeTempC, format: (v) => v.toFixed(0) },
    { id: 'room', label: 'Room Before Surge', unit: '%', getValue: (r) => r.roomPct, format: (v) => v.toFixed(0), safeRange: [9, 100] },
    { id: 'reversals', label: 'Flow Reversals per Minute', unit: '/min', getValue: (r) => (r.surge ? 60 * r.surge.hz : 0), format: (v) => v.toFixed(0), safeRange: [0, 0] },
    { id: 'backflow', label: 'Deepest Reverse Flow', unit: 't/h', getValue: (r) => (r.surge ? Math.max(0, -r.surge.minTph) : 0), format: (v) => v.toFixed(0) },
    { id: 'inlet_flow', label: 'Suction Volume Flow', unit: 'm³/h', getValue: (r) => r.inletM3h, format: n0 },
    { id: 'surge_flow', label: 'Surge Flow', unit: 'm³/h', getValue: (r) => r.surgeM3h, format: n0 },
    { id: 'choke_flow', label: 'Stonewall Flow', unit: 'm³/h', getValue: (r) => r.chokeM3h, format: n0 },
    { id: 'recycle', label: 'Gas Going Round', unit: 't/h', getValue: (r) => r.recycleTph, format: (v) => v.toFixed(0) },
    { id: 'head', label: 'Polytropic Head', unit: 'kJ/kg', getValue: (r) => r.headKJkg, format: (v) => v.toFixed(1) },
    { id: 'efficiency', label: 'Polytropic Efficiency', unit: '%', getValue: (r) => r.efficiencyPct, format: (v) => v.toFixed(1) },
    { id: 'motor_power', label: 'Motor Power', unit: 'kW', getValue: (r) => r.motorKW, format: n0 },
    { id: 'motor_load', label: 'Motor Load', unit: '%', getValue: (r) => r.motorLoadPct, format: (v) => v.toFixed(0), safeRange: [0, 100] },
    { id: 'strainer_drop', label: 'Pressure Lost in the Strainer', unit: 'bar', getValue: (r) => r.strainerDropBar, format: (v) => v.toFixed(1), safeRange: [0, 1] },
    { id: 'gas_weight', label: 'Gas Molar Mass', unit: 'g/mol', getValue: (r) => r.gasMw, format: (v) => v.toFixed(1) },
  ],
  stressPresets: [
    { id: 'surge', label: 'Push it into surge', tagline: 'Outlet valve nearly shut, recycle held shut by hand', category: 'hydraulic_phase', patch: { valvePct: 12, recycleMode: 'manual', recycleManualPct: 0 } },
    { id: 'blocked_strainer', label: 'Choke its breath', tagline: 'Suction strainer 85 % blocked', category: 'mechanical_stress', patch: { strainerPct: 85 } },
    { id: 'stonewall', label: 'Hit the stonewall', tagline: 'Pipeline pressure lost, valve wide open', category: 'hydraulic_phase', patch: { linePressureBar: 48, valvePct: 100 } },
    { id: 'overload', label: 'Overload the motor', tagline: 'Cold, heavy gas at full speed', category: 'control_operator', patch: { heaviesPct: 25, suctionTempC: 5, speedRpm: 12600 } },
  ],
  partIds: [
    'casing', 'impellers', 'shaft', 'diffusers', 'volute', 'seals', 'bearings', 'motor', 'gearbox', 'strainer', 'flow_meter',
    'gas_analyser', 'pressure_gauge', 'cooler', 'check_valve', 'discharge_valve', 'recycle_valve',
  ],
  cameraPresets: ['overview', 'teardown', 'wheels', 'thrust', 'recycle', 'gauge', 'suction'],
  solve: (input) => solveCompressor(input),
  evaluatePorts: (r) => {
    const bad = r.surge !== null || r.trip !== null;
    const gas = (portId: string, label: string, s: CompressorResult['streams']['suction']) => ({
      portId, kind: 'material' as const, label, value: s.kgH, unit: 'kg/h',
      display: `${n0(s.kgH)} kg/h @ ${s.tempC.toFixed(0)} °C, ${s.bar.toFixed(1)} bar`, status: bad ? ('alarm' as const) : ('normal' as const),
    });
    return [
      gas('suction_gas_in', 'Suction Gas', r.streams.suction),
      gas('discharge_gas_out', 'Discharge Gas', r.streams.discharge),
      { portId: 'motor_power_in', kind: 'electrical', label: 'Motor Power', value: r.motorKW, unit: 'kW', display: `${n0(r.motorKW)} kW`, status: r.motorLoadPct > 100 ? 'caution' : 'normal' },
      { portId: 'shaft_power_in', kind: 'shaft', label: 'Shaft Power', value: r.shaftKW, unit: 'kW', display: `${n0(r.shaftKW)} kW at ${n0(r.speedRpm)} rpm` },
      { portId: 'cooler_heat_out', kind: 'thermal', label: 'Cooler Heat', value: r.coolerKW, unit: 'kW', display: `${n0(r.coolerKW)} kW` },
    ];
  },
  evaluateFailures: evaluateCompressorFailures,
  toAcousticChannels: (r) => {
    const speed = r.speedRpm / K101.designRpm;
    const flow = Math.min(1.2, r.inletM3h / 3600 / K101.designM3s);
    const on = speed > 0 ? 1 : 0;
    const severity = evaluateCompressorFailures(r).severity;
    const swing = r.surge ? Math.min(1, (r.surge.maxBar - r.surge.minBar) / 12) : 0;
    return {
      // The motor turns at 1,800 rpm for 12,000 at the wheels.
      rotational: { shaftHz: 30 * speed, bladePassHz: (2 * r.speedRpm) / 60, gain: on * (0.06 + 0.06 * Math.min(1.1, r.motorLoadPct / 100)) },
      // The true blade note, 17 blades at 200 turns a second, is 3,400 Hz. Played two octaves lower.
      rotorWhine: { hz: ((r.speedRpm / 60) * K101.blades) / 4, gain: on * (r.surge ? 0.05 : 0.09) },
      flowTurbulence: r.surge ? 0.25 : on * (0.2 + 0.4 * flow + (r.regime === 'stonewall' ? 0.35 : 0)),
      vaporHiss: r.recycleTph > 0.5 ? 0.25 + 0.5 * Math.min(1, r.recycleOpenPct / 100) : r.regime === 'stonewall' ? 0.7 : 0,
      surgeThump: r.surge ? { rateHz: r.surge.hz, gain: 0.2 + 0.14 * swing } : undefined,
      alertLevel: severity === 'normal' ? 'calm' : severity === 'caution' ? 'caution' : 'alarm',
      activeSignature: r.trip
        ? 'Compressor tripped, silent'
        : r.surge
          ? `Surge: ${(60 * r.surge.hz).toFixed(0)} heavy blows a minute`
          : r.regime === 'stonewall'
            ? 'Stonewall roar'
            : r.recycleTph > 0.5
              ? 'Steady whine, recycle valve hissing'
              : `Steady whine at ${n0(r.speedRpm)} rpm`,
    };
  },
  gibbsDomainNotes: [
    'Surge is a cycle in time. The steady solver only says that no steady flow exists; the beat, the reverse flow and the pressure swing come from the Greitzer lumped model.',
    'Discharge pressure rises all the way to the edge of surge. The highest pressure it can make is where surge begins.',
    'The way out of surge is more flow: open the recycle valve. More speed or a tighter valve makes it worse or changes nothing.',
    'Lighter gas, hotter gas, lower speed, a blocked strainer and a higher pipeline pressure all bring surge closer.',
    'The model does not predict how long a bearing or seal lasts in surge, and it states no temperature after many surges.',
  ],
};
