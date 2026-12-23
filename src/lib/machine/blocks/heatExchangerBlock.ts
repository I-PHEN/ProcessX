/**
 * E-100 TEMA-AES Shell-and-Tube Heat Exchanger MachineBlockSpec adapter.
 * Pure headless TypeScript (zero React/R3F/DOM).
 */

import type { z } from 'zod';
import {
  BASELINE_HX_INPUT,
  HX_GEOMETRY,
  type HeatExchangerInput,
  HeatExchangerInputSchema,
  type HeatExchangerResult,
} from '@/lib/heatExchanger/schema';
import { solveHeatExchanger } from '@/lib/heatExchanger/solver';
import {
  type FailureConsequence,
  type MachineBlockSpec,
  summarizeFailureConsequences,
} from '../blockSpec';

function evaluateHxFailures(result: HeatExchangerResult) {
  const consequences: FailureConsequence[] = [];
  const codes = new Set(result.warnings);

  if (codes.has('SHELL_DP_HIGH')) {
    consequences.push({
      code: 'SHELL_DP_HIGH',
      category: 'mechanical_stress',
      severity: 'trip',
      title: 'Excessive shell-side pressure drop',
      mechanism: `Shell ΔP reached ${result.bellDelaware.deltaPShellKPa.toFixed(1)} kPa (above 70 kPa limit).`,
      damageState: 'Flow-induced tube vibration, baffle fretting, upstream pump overload.',
      interlockTripped: true,
      estimatedRepairUsd: 9800,
      estimatedDowntimeHrs: 24,
      operatorAction: 'Reduce hot flow rate or widen baffle spacing/cut during turnaround.',
    });
  }

  if (codes.has('TUBE_DP_HIGH')) {
    consequences.push({
      code: 'TUBE_DP_HIGH',
      category: 'mechanical_stress',
      severity: 'trip',
      title: 'Excessive tube-side pressure drop',
      mechanism: `Tube ΔP hit ${result.tubeSide.deltaPTubeKPa.toFixed(1)} kPa with ${result.inputs.pluggedTubePct.toFixed(0)}% plugged tubes.`,
      damageState: 'Tube-sheet erosion, high cooling-water pumping cost, starving other coolers.',
      interlockTripped: true,
      estimatedRepairUsd: 11200,
      estimatedDowntimeHrs: 28,
      operatorAction: 'Reduce cold flow or pull tube bundle to clear plugged/scaled tubes.',
    });
  }

  if (codes.has('OFF_SPEC_OUTLET')) {
    consequences.push({
      code: 'OFF_SPEC_OUTLET',
      category: 'thermal_runaway',
      severity: 'trip',
      title: 'Hot outlet above 70 °C spec',
      mechanism: `Toluene exits at ${result.tHotOutC.toFixed(1)} °C (${(result.tHotOutC - HX_GEOMETRY.targetTHotOutMaxC).toFixed(1)} °C over target).`,
      damageState: 'Thermal shock downstream and excessive vapor flashing in V-102.',
      interlockTripped: true,
      estimatedRepairUsd: 5600,
      estimatedDowntimeHrs: 12,
      operatorAction: 'Increase cooling water flow, clean fouled tubes, or restore counter-current flow.',
    });
  }

  if (codes.has('HIGH_FOULING')) {
    consequences.push({
      code: 'HIGH_FOULING',
      category: 'degradation_fouling',
      severity: codes.has('OFF_SPEC_OUTLET') ? 'damage' : 'caution',
      title: 'Severe heat-transfer fouling',
      mechanism: `Fouling layer accounts for ${result.resistances.foulingPct.toFixed(1)}% of total thermal resistance.`,
      damageState: 'Hard scale deposits reduce tube ID and risk under-deposit corrosion.',
      interlockTripped: codes.has('OFF_SPEC_OUTLET'),
      estimatedRepairUsd: 4600,
      estimatedDowntimeHrs: 18,
      operatorAction: 'Isolate E-100 and schedule hydro-blasting / CIP chemical cleaning.',
    });
  }

  if (codes.has('PLUGGED_TUBES')) {
    consequences.push({
      code: 'PLUGGED_TUBES',
      category: 'degradation_fouling',
      severity: codes.has('TUBE_DP_HIGH') ? 'damage' : 'caution',
      title: 'Plugged tubes reducing surface area',
      mechanism: `${result.inputs.pluggedTubePct.toFixed(0)}% of tubes plugged (${result.tubeSide.activeTubes}/${HX_GEOMETRY.totalTubes} active).`,
      damageState: 'Permanent area loss and accelerated velocity erosion in remaining tubes.',
      interlockTripped: codes.has('TUBE_DP_HIGH'),
      estimatedRepairUsd: 7400,
      estimatedDowntimeHrs: 24,
      operatorAction: 'Plan tube-bundle retube or mechanical rodding at next shutdown.',
    });
  }

  if (codes.has('TEMP_CROSS_PENALTY')) {
    consequences.push({
      code: 'TEMP_CROSS_PENALTY',
      category: 'control_operator',
      severity: 'caution',
      title: 'Temperature cross (low Ft)',
      mechanism: `LMTD correction factor Ft fell to ${result.ftCorrection.toFixed(2)} across 2 tube passes.`,
      damageState: 'Wasted heat-transfer area and thermal stress between passes.',
      interlockTripped: false,
      estimatedRepairUsd: 1600,
      estimatedDowntimeHrs: 4,
      operatorAction: 'Switch to 1-pass counter-current or raise cooling water flow.',
    });
  }

  if (codes.has('COCURRENT_PINCH')) {
    consequences.push({
      code: 'COCURRENT_PINCH',
      category: 'control_operator',
      severity: 'caution',
      title: 'Co-current pinch limit',
      mechanism: `Minimum temperature approach pinched down to ${result.deltaTMinApproachC.toFixed(1)} °C.`,
      damageState: 'Cannot cool hot stream below cold outlet temperature.',
      interlockTripped: false,
      estimatedRepairUsd: 1400,
      estimatedDowntimeHrs: 4,
      operatorAction: 'Re-pipe exchanger for counter-current flow.',
    });
  }

  if (codes.has('LOW_REYNOLDS')) {
    consequences.push({
      code: 'LOW_REYNOLDS',
      category: 'hydraulic_phase',
      severity: 'caution',
      title: 'Low tube-side Reynolds number',
      mechanism: `Tube Re dropped to ${Math.round(result.tubeSide.reTube)}, entering laminar/transitional regime.`,
      damageState: 'Sluggish film heat transfer and faster sediment deposition.',
      interlockTripped: false,
      estimatedRepairUsd: 1100,
      estimatedDowntimeHrs: 3,
      operatorAction: 'Increase cooling water velocity to maintain turbulent fouling resistance.',
    });
  }

  return summarizeFailureConsequences('E-100', consequences);
}

export const HEAT_EXCHANGER_MACHINE_BLOCK: MachineBlockSpec<
  HeatExchangerInput & Record<string, unknown>,
  HeatExchangerResult
> = {
  id: 'E-100',
  slug: 'heat-exchanger',
  name: 'Shell-and-Tube Heat Exchanger',
  industryTags: ['chemicals', 'biodiesel', 'power', 'hvac', 'food', 'oil-gas'],
  summary: 'TEMA-AES shell-and-tube cooler using Bell–Delaware shell hydraulics, LMTD/ε-NTU heat balance, and fouling resistance.',
  baselineInput: { ...BASELINE_HX_INPUT } as HeatExchangerInput & Record<string, unknown>,
  inputSchema: HeatExchangerInputSchema as z.ZodType<HeatExchangerInput & Record<string, unknown>>,
  ports: [
    { id: 'hot_in', label: 'Shell Hot Inlet', kind: 'material', direction: 'in', nominalUnit: 'kg/s' },
    { id: 'hot_out', label: 'Shell Hot Outlet', kind: 'material', direction: 'out', nominalUnit: 'kg/s' },
    { id: 'cold_in', label: 'Tube Coolant Inlet', kind: 'material', direction: 'in', nominalUnit: 'kg/s' },
    { id: 'cold_out', label: 'Tube Coolant Outlet', kind: 'material', direction: 'out', nominalUnit: 'kg/s' },
    { id: 'duty_transfer', label: 'Heat Duty Q', kind: 'thermal', direction: 'out', nominalUnit: 'MW' },
  ],
  controls: [
    { key: 'mHotKgS', label: 'Hot Flow', unit: 'kg/s', kind: 'number', min: 2, max: 20, step: 0.2, group: 'operating', description: 'Shell-side hot process stream mass flow.' },
    { key: 'tHotInC', label: 'Hot Inlet Temp', unit: '°C', kind: 'number', min: 80, max: 160, step: 1, group: 'operating', description: 'Entering process stream temperature.' },
    { key: 'mColdKgS', label: 'Cooling Water Flow', unit: 'kg/s', kind: 'number', min: 3, max: 25, step: 0.2, group: 'operating', description: 'Tube-side coolant mass flow.' },
    { key: 'foulingFactor', label: 'Fouling Factor Rf', unit: 'm²·K/W', kind: 'number', min: 0, max: 0.002, step: 0.00005, group: 'fault', description: 'Thermal scale resistance on tube surfaces.' },
    { key: 'pluggedTubePct', label: 'Plugged Tubes', unit: '%', kind: 'number', min: 0, max: 60, step: 2, group: 'fault', description: 'Blocked/plugged fraction of the 128-tube bundle.' },
    { key: 'baffleCount', label: 'Baffle Count', unit: '', kind: 'number', min: 3, max: 14, step: 1, group: 'design', description: 'Cross-baffles setting shell velocity and ΔP.' },
    { key: 'baffleCutPct', label: 'Baffle Cut', unit: '%', kind: 'number', min: 15, max: 45, step: 1, group: 'design', description: 'Baffle window height as percent of shell ID.' },
    { key: 'flowArrangement', label: 'Flow Arrangement', unit: '', kind: 'enum', options: [{ value: 'counter-current', label: 'Counter-current' }, { value: 'co-current', label: 'Co-current' }], group: 'design', description: 'Relative shell vs. tube flow orientation.' },
  ],
  readouts: [
    { id: 't_hot_out', label: 'Hot Outlet', unit: '°C', getValue: (r) => r.tHotOutC, format: (v) => v.toFixed(1), safeRange: [20, 70] },
    { id: 'duty', label: 'Heat Duty', unit: 'MW', getValue: (r) => r.dutyMW, format: (v) => v.toFixed(2) },
    { id: 'u_overall', label: 'Uo', unit: 'W/m²·K', getValue: (r) => r.uOverallWm2K, format: (v) => v.toFixed(0) },
    { id: 'dp_shell', label: 'Shell ΔP', unit: 'kPa', getValue: (r) => r.bellDelaware.deltaPShellKPa, format: (v) => v.toFixed(1), safeRange: [0, 70] },
    { id: 'dp_tube', label: 'Tube ΔP', unit: 'kPa', getValue: (r) => r.tubeSide.deltaPTubeKPa, format: (v) => v.toFixed(1), safeRange: [0, 70] },
    { id: 'cleanliness', label: 'Cleanliness', unit: '%', getValue: (r) => r.foulingCleanlinessPct, format: (v) => v.toFixed(0), safeRange: [65, 100] },
  ],
  stressPresets: [
    {
      id: 'severe_fouling',
      label: 'Severe fouling',
      tagline: 'Heavy scale pushes hot outlet off spec',
      category: 'degradation_fouling',
      patch: { foulingFactor: 0.0018 },
    },
    {
      id: 'tube_plugging',
      label: 'Plugged tubes',
      tagline: '48% bundle plugged + high coolant flow',
      category: 'degradation_fouling',
      patch: { pluggedTubePct: 48, mColdKgS: 20 },
    },
    {
      id: 'baffle_choke',
      label: 'Shell ΔP choke',
      tagline: '14 tight baffles + 16 kg/s hot flow',
      category: 'mechanical_stress',
      patch: { baffleCount: 14, baffleCutPct: 16, mHotKgS: 16 },
    },
  ],
  partIds: [
    'shell', 'bundle', 'baffles', 'bonnet', 'rear_head', 'tubesheet_front', 'tubesheet_rear',
    'bolts', 'saddles', 'shell_inlet', 'shell_outlet', 'tube_inlet', 'tube_outlet', 'ti_201',
    'pi_201',
  ],
  cameraPresets: ['overview', 'teardown', 'bundle', 'baffles', 'bonnet', 'nozzles'],
  solve: (input) => solveHeatExchanger(input),
  evaluatePorts: (r) => [
    { portId: 'hot_in', kind: 'material', label: 'Hot Inlet', value: r.inputs.mHotKgS, unit: 'kg/s', display: `${r.inputs.mHotKgS.toFixed(1)} kg/s @ ${r.inputs.tHotInC.toFixed(0)} °C` },
    { portId: 'hot_out', kind: 'material', label: 'Hot Outlet', value: r.tHotOutC, unit: '°C', display: `${r.tHotOutC.toFixed(1)} °C`, status: r.tHotOutC > 70 ? 'alarm' : 'normal' },
    { portId: 'cold_in', kind: 'material', label: 'Coolant Inlet', value: r.inputs.mColdKgS, unit: 'kg/s', display: `${r.inputs.mColdKgS.toFixed(1)} kg/s @ ${r.inputs.tColdInC.toFixed(0)} °C` },
    { portId: 'cold_out', kind: 'material', label: 'Coolant Outlet', value: r.tColdOutC, unit: '°C', display: `${r.tColdOutC.toFixed(1)} °C` },
    { portId: 'duty_transfer', kind: 'thermal', label: 'Heat Duty', value: r.dutyMW, unit: 'MW', display: `${r.dutyMW.toFixed(2)} MW` },
  ],
  evaluateFailures: evaluateHxFailures,
  toAcousticChannels: (r) => {
    const dpNorm = Math.min(1, Math.max(r.bellDelaware.deltaPShellKPa, r.tubeSide.deltaPTubeKPa) / 110);
    const flowNorm = Math.min(1, (r.inputs.mHotKgS + r.inputs.mColdKgS) / 36);
    const isAlarm = r.bellDelaware.deltaPShellKPa > 70 || r.tubeSide.deltaPTubeKPa > 70;
    const isCaution = !isAlarm && (r.tHotOutC > 70 || r.foulingCleanlinessPct < 65);
    return {
      flowTurbulence: Math.min(1, 0.15 + 0.6 * flowNorm + 0.25 * dpNorm),
      mechanicalRumble: dpNorm > 0.55 ? { hz: 36 + dpNorm * 28, gain: Math.min(0.16, (dpNorm - 0.5) * 0.25) } : undefined,
      alertLevel: isAlarm ? 'alarm' : isCaution ? 'caution' : 'calm',
      activeSignature: isAlarm
        ? `E-100 high-ΔP tube vibration (${Math.max(r.bellDelaware.deltaPShellKPa, r.tubeSide.deltaPTubeKPa).toFixed(0)} kPa)`
        : `E-100 steady shell/tube flow (${r.dutyMW.toFixed(2)} MW)`,
    };
  },
};
