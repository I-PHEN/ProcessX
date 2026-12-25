/** CT-101 Cooling Tower MachineBlockSpec adapter. Pure headless TypeScript. */
import { z } from 'zod';
import { COOLING_TOWER_PARTS } from '@/lib/coolingTower/parts';
import { BASELINE_COOLING_TOWER_INPUT, COOLING_TOWER_INPUT_LIMITS as LIM, type CoolingTowerInput, type CoolingTowerResult } from '@/lib/coolingTower/schema';
import { solveCoolingTower } from '@/lib/coolingTower/solver';
import { type FailureConsequence, type MachineBlockSpec, summarizeFailureConsequences } from '../blockSpec';

const within = ([lo, hi]: readonly [number, number]) => z.number().min(lo).max(hi);
const Schema: z.ZodType<CoolingTowerInput> = z.object({
  heatMW: within(LIM.heatMW), waterKgS: within(LIM.waterKgS), airC: within(LIM.airC), humidityPct: within(LIM.humidityPct),
  drainKgS: within(LIM.drainKgS), boardsPct: within(LIM.boardsPct), catcher: z.enum(['in place', 'missing']), spraysBlockedPct: within(LIM.spraysBlockedPct),
});
const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

function evaluateFailures(r: CoolingTowerResult) {
  const codes = new Set(r.warnings.map((w) => w.code));
  const out: FailureConsequence[] = [];
  const add = (c: FailureConsequence) => out.push(c);
  if (codes.has('CRUST_COLLAPSE')) add({
    code: 'CRUST_COLLAPSE', category: 'degradation_fouling', severity: 'damage', title: 'Packing choked with salt',
    mechanism: `The pool holds ${(r.saltPpm / 1000).toFixed(0)} grams of salt a litre, and crust has closed ${r.crustPct.toFixed(0)} % of the packing.`,
    damageState: 'The packing hangs heavier every day, until slabs of it come down into the pool.', interlockTripped: false, estimatedRepairUsd: 780000, estimatedDowntimeHrs: 900,
    operatorAction: 'Open the drain, and plan to replace the packing. Nothing dissolves this much crust.',
  });
  else if (codes.has('CRUST')) add({
    code: 'CRUST', category: 'degradation_fouling', severity: 'caution', title: 'Salt crust growing',
    mechanism: `${(r.saltPpm / 1000).toFixed(1)} grams of salt a litre in the pool.`, damageState: `${r.crustPct.toFixed(0)} % of the packing is closed.`, interlockTripped: false, estimatedRepairUsd: 40000, estimatedDowntimeHrs: 24,
    operatorAction: 'Open the drain further and dose the water until the crust stops growing.',
  });
  if (codes.has('ICE')) add({
    code: 'ICE', category: 'mechanical_stress', severity: 'damage', title: 'Ice on the packing',
    mechanism: `Water at ${r.coldC.toFixed(1)} °C meets air at ${r.inputs.airC.toFixed(0)} °C.`, damageState: 'Ice grows at the edge, tears the packing down and blocks the way in for the air.', interlockTripped: false, estimatedRepairUsd: 260000, estimatedDowntimeHrs: 320,
    operatorAction: 'Put the frost boards up between the legs, until the pool is above ten degrees.',
  });
  if (codes.has('VACUUM_TRIP')) add({
    code: 'VACUUM_TRIP', category: 'hydraulic_phase', severity: 'trip', title: 'Turbine tripped on warm water',
    mechanism: `Water at ${r.coldC.toFixed(0)} °C lets the condenser rise to ${r.condenserBar.toFixed(2)} bar.`, damageState: 'None here. The city is dark.', interlockTripped: true, estimatedRepairUsd: 15000, estimatedDowntimeHrs: 18,
    operatorAction: 'Clear the sprays, or cut the load before the turbine does it for you.',
  });
  else if (codes.has('WARM_WATER')) add({
    code: 'WARM_WATER', category: 'control_operator', severity: 'caution', title: 'Water going back too warm',
    mechanism: `${r.coldC.toFixed(1)} °C, ${r.gapC.toFixed(1)} above the coldest possible.`, damageState: 'The turbine makes less from the same steam.', interlockTripped: false, estimatedRepairUsd: 0, estimatedDowntimeHrs: 1,
    operatorAction: 'If it is the weather, wait for the evening. If not, look at the sprays and the packing.',
  });
  if (codes.has('DRIFT')) add({
    code: 'DRIFT', category: 'control_operator', severity: 'damage', title: 'Pool water raining on the town',
    mechanism: `${r.driftKgS.toFixed(1)} kilos of drops a second fly out of the top.`, damageState: 'They carry salt, and germs that can make people ill. The health office closes towers for this.', interlockTripped: false, estimatedRepairUsd: 90000, estimatedDowntimeHrs: 170,
    operatorAction: 'Put the drop catcher back before it runs another day, and have the pool tested.',
  });
  if (codes.has('SPRAYS')) add({
    code: 'SPRAYS', category: 'degradation_fouling', severity: 'caution', title: 'Blocked sprays',
    mechanism: `${r.inputs.spraysBlockedPct.toFixed(0)} % of the nozzles give nothing.`, damageState: 'Dry patches, and warmer water.', interlockTripped: false, estimatedRepairUsd: 12000, estimatedDowntimeHrs: 20,
    operatorAction: 'Clean the nozzles and find out what blocked them.',
  });
  return summarizeFailureConsequences('CT-101', out);
}

type BlockInput = CoolingTowerInput & Record<string, unknown>;
const num = (key: keyof typeof LIM, label: string, unit: string, step: number, group: 'operating' | 'fault', description: string) => ({ key, label, unit, kind: 'number', min: LIM[key][0], max: LIM[key][1], step, group, description }) as const;

export const COOLING_TOWER_MACHINE_BLOCK: MachineBlockSpec<BlockInput, CoolingTowerResult> = {
  id: 'CT-101',
  slug: 'cooling-tower',
  name: 'Natural-draught Cooling Tower',
  industryTags: ['power', 'steel', 'refining', 'chemicals'],
  summary: 'A 55 m concrete tower that cools 1,900 kg/s of water with a wind it makes itself.',
  baselineInput: { ...BASELINE_COOLING_TOWER_INPUT } as BlockInput,
  inputSchema: Schema as z.ZodType<BlockInput>,
  ports: [
    { id: 'warm_water_in', label: 'Warm Water', kind: 'material', direction: 'in', nominalUnit: 'kg/h' },
    { id: 'cold_water_out', label: 'Cold Water', kind: 'material', direction: 'out', nominalUnit: 'kg/h' },
    { id: 'heat_to_air', label: 'Heat to the Air', kind: 'thermal', direction: 'out', nominalUnit: 'kW' },
  ],
  controls: [
    num('heatMW', 'Heat From the Station', 'MW', 1, 'operating', 'Heat the water brings along.'),
    num('waterKgS', 'Water Going Round', 'kg/s', 50, 'operating', 'Set by the cooling pumps.'),
    num('airC', 'Air Outside', '°C', 1, 'operating', 'Dry thermometer.'),
    num('humidityPct', 'Dampness of the Air', '%', 5, 'operating', 'Relative humidity. Damp air cannot take up much more water.'),
    num('drainKgS', 'Drain', 'kg/s', 0.5, 'operating', 'Pool water let go to carry the salt away.'),
    num('boardsPct', 'Frost Boards', '% closed', 5, 'operating', 'Boards between the legs that keep part of the air out on a frosty night.'),
    { key: 'catcher', label: 'Drop Catcher', unit: '', kind: 'enum', options: [{ value: 'in place', label: 'In place' }, { value: 'missing', label: 'Missing' }], group: 'fault', description: 'Slats that stop drops from flying out of the top.' },
    num('spraysBlockedPct', 'Blocked Sprays', '%', 5, 'fault', 'Nozzles that give no water.'),
  ],
  readouts: [
    { id: 'cold', label: 'Cold Water', unit: '°C', getValue: (r) => r.coldC, format: (v) => v.toFixed(1), safeRange: [9, 33] },
    { id: 'hot', label: 'Warm Water', unit: '°C', getValue: (r) => r.hotC, format: (v) => v.toFixed(1) },
    { id: 'wet_bulb', label: 'Coldest Possible (Wet Bulb)', unit: '°C', getValue: (r) => r.wetBulbC, format: (v) => v.toFixed(1) },
    { id: 'gap', label: 'Gap to the Coldest Possible', unit: '°C', getValue: (r) => r.gapC, format: (v) => v.toFixed(1) },
    { id: 'air', label: 'Air Drawn Up', unit: 'kg/s', getValue: (r) => r.airKgS, format: n0 },
    { id: 'cloud', label: 'Water Gone as Cloud', unit: 'kg/s', getValue: (r) => r.cloudKgS, format: (v) => v.toFixed(1) },
    { id: 'top_up', label: 'River Water Needed', unit: 'kg/s', getValue: (r) => r.topUpKgS, format: (v) => v.toFixed(1) },
    { id: 'salt', label: 'Salt in the Pool', unit: 'g/L', getValue: (r) => r.saltPpm / 1000, format: (v) => v.toFixed(1), safeRange: [0, 1.7] },
    { id: 'crust', label: 'Packing Closed by Crust', unit: '%', getValue: (r) => r.crustPct, format: (v) => v.toFixed(0), safeRange: [0, 6] },
    { id: 'turbine', label: 'The Turbine Makes', unit: 'MW', getValue: (r) => r.turbineMW, format: (v) => v.toFixed(1) },
  ],
  stressPresets: [
    { id: 'save_water', label: 'Save some water', tagline: 'Shut the drain and come back in a few weeks', category: 'degradation_fouling', patch: { drainKgS: 0 } },
    { id: 'frost', label: 'A frosty night', tagline: 'Ten below, and the station at half load', category: 'mechanical_stress', patch: { airC: -10, heatMW: 40 } },
    { id: 'no_catcher', label: 'Leave the slats out', tagline: 'The drop catcher was never put back', category: 'control_operator', patch: { catcher: 'missing' } },
    { id: 'blind_sprays', label: 'Block the sprays', tagline: 'Four in five nozzles dead, on a hot and sticky day', category: 'hydraulic_phase', patch: { spraysBlockedPct: 80, airC: 38, humidityPct: 85, heatMW: 105 } },
  ],
  partIds: [...COOLING_TOWER_PARTS.ids],
  cameraPresets: ['overview', 'teardown', 'packing', 'rim', 'pool', 'drain', 'warm', 'air'],
  solve: (input) => solveCoolingTower(input),
  evaluatePorts: (r) => [
    { portId: 'warm_water_in', kind: 'material', label: 'Warm Water', value: r.inputs.waterKgS * 3600, unit: 'kg/h', display: `${n0(r.inputs.waterKgS * 3600)} kg/h @ ${r.hotC.toFixed(1)} °C` },
    { portId: 'cold_water_out', kind: 'material', label: 'Cold Water', value: r.inputs.waterKgS * 3600, unit: 'kg/h', display: `${n0(r.inputs.waterKgS * 3600)} kg/h @ ${r.coldC.toFixed(1)} °C`, status: r.coldC > 33 ? 'caution' : 'normal' },
    { portId: 'heat_to_air', kind: 'thermal', label: 'Heat to the Air', value: r.inputs.heatMW * 1000, unit: 'kW', display: `${n0(r.inputs.heatMW * 1000)} kW` },
  ],
  evaluateFailures,
  toAcousticChannels: (r) => {
    const severity = evaluateFailures(r).severity;
    return {
      // Nineteen hundred kilos of water a second falling into a pool: a waterfall you can hear across a town.
      flowTurbulence: Math.min(0.85, 0.25 + (0.45 * r.inputs.waterKgS) / 1900),
      liquidDrip: 0.5 * (1 - r.inputs.spraysBlockedPct / 100),
      vaporHiss: 0.08,
      alertLevel: severity === 'normal' ? 'calm' : severity === 'caution' ? 'caution' : 'alarm',
      activeSignature: r.inputs.spraysBlockedPct > 40 ? 'Thin, patchy rain' : 'Steady rain into a deep pool',
    };
  },
  gibbsDomainNotes: [
    'The cloud is water that evaporated. It is not smoke, and it is pure.',
    'No tower can cool water below the wet-bulb temperature of the air. Damp matters more than heat.',
    'More heat makes the air inside lighter, so the tower draws more air. The cold water hardly changes; only the warm water does.',
    'Salt leaves only with the drain and the flying drops. The salt balance is exact; the crust is a simple lab fit.',
    'The turbine figure uses the power station’s own condenser at full steam, to compare days.',
  ],
};
