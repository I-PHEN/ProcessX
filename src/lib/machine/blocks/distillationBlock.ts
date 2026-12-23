/**
 * T-101 Sieve-Tray Distillation Column MachineBlockSpec adapter.
 * Pure headless TypeScript (zero React/R3F/DOM).
 */

import type { z } from 'zod';
import {
  BASELINE_INPUT,
  type DistillationInput,
  DistillationInputSchema,
  type DistillationResult,
} from '@/lib/distillation/schema';
import { solveDistillation } from '@/lib/distillation/solver';
import {
  type FailureConsequence,
  type MachineBlockSpec,
  summarizeFailureConsequences,
} from '../blockSpec';

function evaluateDistillationFailures(result: DistillationResult) {
  const consequences: FailureConsequence[] = [];
  const codes = new Set(result.diagnostics.warnings.map((w) => w.code));

  if (codes.has('INFEASIBLE_INTERNAL_FLOWS') || result.hydraulics.regime === 'infeasible') {
    consequences.push({
      code: 'INFEASIBLE_INTERNAL_FLOWS',
      category: 'hydraulic_phase',
      severity: 'trip',
      title: 'Infeasible internal column flows',
      mechanism: 'Material/energy balance forces negative or collapsed internal vapor/liquid flows.',
      damageState: 'Dry trays, reboiler tube overheating, total loss of separation.',
      interlockTripped: true,
      estimatedRepairUsd: 9200,
      estimatedDowntimeHrs: 20,
      operatorAction: 'Restore feed/distillate split and reflux ratio into feasible envelope.',
    });
  }

  if (codes.has('JET_FLOODING') || result.hydraulics.regime === 'flooding') {
    consequences.push({
      code: 'JET_FLOODING',
      category: 'hydraulic_phase',
      severity: 'damage',
      title: 'Fair jet flooding',
      mechanism: `Max jet flood hit ${(result.hydraulics.maxJetFloodFrac * 100).toFixed(0)}% in ${result.hydraulics.governingSection} section.`,
      damageState: 'Liquid entrained overhead into E-102, severe ΔP surge, tray uplift risk.',
      interlockTripped: true,
      estimatedRepairUsd: 18500,
      estimatedDowntimeHrs: 36,
      operatorAction: 'Cut feed rate or reflux ratio immediately to bring flood below 80%.',
    });
  } else if (codes.has('NEAR_FLOOD')) {
    consequences.push({
      code: 'NEAR_FLOOD',
      category: 'hydraulic_phase',
      severity: 'caution',
      title: 'Approaching tray flood',
      mechanism: `Jet flood at ${(result.hydraulics.maxJetFloodFrac * 100).toFixed(0)}% (recommended ceiling 80%).`,
      damageState: 'Narrow operating margin against pressure spikes and entrainment.',
      interlockTripped: false,
      estimatedRepairUsd: 2100,
      estimatedDowntimeHrs: 6,
      operatorAction: 'Trim reflux ratio or feed rate to restore hydraulic headroom.',
    });
  }

  if (codes.has('DOWNCOMER_FLOOD') || result.hydraulics.regime === 'downcomer_flood') {
    consequences.push({
      code: 'DOWNCOMER_FLOOD',
      category: 'hydraulic_phase',
      severity: 'damage',
      title: 'Downcomer backup flooding',
      mechanism: `Downcomer backup reached ${(result.hydraulics.maxDowncomerBackupFrac * 100).toFixed(0)}% of tray spacing.`,
      damageState: 'Liquid backs up onto tray above, collapsing efficiency and spiking ΔP.',
      interlockTripped: true,
      estimatedRepairUsd: 16400,
      estimatedDowntimeHrs: 32,
      operatorAction: 'Lower feed/reflux load or inspect trays for fouling/blocked downcomers.',
    });
  }

  if (codes.has('TRAY_DUMPING') || result.hydraulics.regime === 'dumping') {
    consequences.push({
      code: 'TRAY_DUMPING',
      category: 'hydraulic_phase',
      severity: 'trip',
      title: 'Severe sieve-tray dumping',
      mechanism: `Vapor velocity too low (weep ratio ${result.hydraulics.maxWeepRatio.toFixed(2)}×); liquid drains through holes.`,
      damageState: 'Loss of tray liquid seal and complete separation collapse.',
      interlockTripped: true,
      estimatedRepairUsd: 6400,
      estimatedDowntimeHrs: 14,
      operatorAction: 'Raise boilup/reflux ratio or increase feed throughput to restore vapor seal.',
    });
  } else if (codes.has('TRAY_WEEPING')) {
    consequences.push({
      code: 'TRAY_WEEPING',
      category: 'hydraulic_phase',
      severity: 'caution',
      title: 'Sieve-tray weeping',
      mechanism: `Weep ratio at ${result.hydraulics.maxWeepRatio.toFixed(2)}×; partial liquid bypass through perforations.`,
      damageState: 'Degraded Murphree stage efficiency and higher reboiler cost per ton.',
      interlockTripped: false,
      estimatedRepairUsd: 1800,
      estimatedDowntimeHrs: 5,
      operatorAction: 'Increase boilup/reflux or feed flow to stay above minimum vapor velocity.',
    });
  }

  if (codes.has('PINCH_ZONE')) {
    consequences.push({
      code: 'PINCH_ZONE',
      category: 'control_operator',
      severity: 'caution',
      title: 'Equilibrium pinch zone',
      mechanism: `Reflux ratio (${result.inputs.refluxRatio.toFixed(2)}) near Rmin (${result.Rmin.toFixed(2)}).`,
      damageState: 'Cannot meet distillate purity specification regardless of energy.',
      interlockTripped: false,
      estimatedRepairUsd: 1500,
      estimatedDowntimeHrs: 4,
      operatorAction: 'Raise reflux ratio to at least 1.2× Rmin.',
    });
  }

  if (codes.has('MASS_BALANCE_CEILING')) {
    consequences.push({
      code: 'MASS_BALANCE_CEILING',
      category: 'control_operator',
      severity: 'caution',
      title: 'Mass-balance purity ceiling',
      mechanism: `D/F split caps maximum distillate purity at ${(result.xDMaxMassBalance * 100).toFixed(1)}%.`,
      damageState: 'Off-spec overhead product.',
      interlockTripped: false,
      estimatedRepairUsd: 1200,
      estimatedDowntimeHrs: 3,
      operatorAction: 'Lower distillate fraction D/F to honor component mass balance.',
    });
  }

  return summarizeFailureConsequences('T-101', consequences);
}

export const DISTILLATION_MACHINE_BLOCK: MachineBlockSpec<
  DistillationInput & Record<string, unknown>,
  DistillationResult
> = {
  id: 'T-101',
  slug: 'distillation',
  name: 'Sieve-Tray Distillation Column',
  industryTags: ['chemicals', 'refining', 'biodiesel', 'ethanol', 'solvents'],
  summary: 'Staged sieve-tray column with Peng–Robinson VLE, Fair flooding/weeping hydraulics, condenser, and kettle reboiler.',
  baselineInput: { ...BASELINE_INPUT } as DistillationInput & Record<string, unknown>,
  inputSchema: DistillationInputSchema as z.ZodType<DistillationInput & Record<string, unknown>>,
  ports: [
    { id: 'feed_in', label: 'Feed Tray Inlet', kind: 'material', direction: 'in', nominalUnit: 'kmol/h' },
    { id: 'distillate_out', label: 'Distillate Product', kind: 'material', direction: 'out', nominalUnit: 'kmol/h' },
    { id: 'bottoms_out', label: 'Bottoms Product', kind: 'material', direction: 'out', nominalUnit: 'kmol/h' },
    { id: 'reboiler_steam', label: 'Reboiler Duty E-103', kind: 'thermal', direction: 'in', nominalUnit: 'MW' },
    { id: 'condenser_cw', label: 'Condenser Duty E-102', kind: 'thermal', direction: 'out', nominalUnit: 'MW' },
  ],
  controls: [
    { key: 'feedFlow', label: 'Feed Flow', unit: 'kmol/h', kind: 'number', min: 50, max: 2000, step: 10, group: 'operating', description: 'Total binary feed flow entering the column.' },
    { key: 'refluxRatio', label: 'Reflux Ratio R', unit: '', kind: 'number', min: 0.2, max: 8.0, step: 0.1, group: 'operating', description: 'Liquid returned to column per mole of distillate.' },
    { key: 'distillateFrac', label: 'Distillate Split D/F', unit: '', kind: 'number', min: 0.1, max: 0.9, step: 0.01, group: 'operating', description: 'Fraction of feed drawn overhead as distillate.' },
    { key: 'feedTempC', label: 'Feed Temp', unit: '°C', kind: 'number', min: 20, max: 160, step: 1, group: 'operating', description: 'Sets feed thermal quality q.' },
    { key: 'feedStage', label: 'Feed Tray', unit: '', kind: 'number', min: 2, max: 19, step: 1, group: 'design', description: 'Stage index where feed enters.' },
    { key: 'columnDiameterM', label: 'Column Diameter', unit: 'm', kind: 'number', min: 0.8, max: 6.0, step: 0.1, group: 'design', description: 'Controls vapor velocity and flood capacity.' },
    { key: 'traySpacingM', label: 'Tray Spacing', unit: 'm', kind: 'number', min: 0.2, max: 0.9, step: 0.05, group: 'design', description: 'Vertical spacing between adjacent sieve trays.' },
  ],
  readouts: [
    { id: 'xd', label: 'Distillate xD', unit: 'mol%', getValue: (r) => r.xD * 100, format: (v) => v.toFixed(1), safeRange: [95, 100] },
    { id: 'xb', label: 'Bottoms xB', unit: 'mol%', getValue: (r) => r.xB * 100, format: (v) => v.toFixed(1), safeRange: [0, 5] },
    { id: 'flood', label: 'Jet Flood', unit: '%', getValue: (r) => r.hydraulics.maxJetFloodFrac * 100, format: (v) => v.toFixed(0), safeRange: [0, 80] },
    { id: 'dc_backup', label: 'DC Backup', unit: '%', getValue: (r) => r.hydraulics.maxDowncomerBackupFrac * 100, format: (v) => v.toFixed(0), safeRange: [0, 80] },
    { id: 'qr', label: 'Reboiler Qr', unit: 'MW', getValue: (r) => r.QrMW, format: (v) => v.toFixed(2) },
    { id: 'qc', label: 'Condenser Qc', unit: 'MW', getValue: (r) => r.QcMW, format: (v) => v.toFixed(2) },
    { id: 'dp', label: 'Column ΔP', unit: 'bar', getValue: (r) => r.hydraulics.columnDeltaPBar, format: (v) => v.toFixed(3) },
  ],
  stressPresets: [
    {
      id: 'jet_flood',
      label: 'Jet flooding',
      tagline: 'High feed + high reflux floods trays',
      category: 'hydraulic_phase',
      patch: { feedFlow: 950, refluxRatio: 5.5 },
    },
    {
      id: 'downcomer_backup',
      label: 'Downcomer backup',
      tagline: 'Tight tray spacing traps liquid',
      category: 'hydraulic_phase',
      patch: { feedFlow: 900, traySpacingM: 0.3, refluxRatio: 4.5 },
    },
    {
      id: 'tray_dumping',
      label: 'Tray dumping',
      tagline: 'Low vapor lets trays drain dry',
      category: 'hydraulic_phase',
      patch: { feedFlow: 90, refluxRatio: 0.35 },
    },
  ],
  partIds: [
    'tower_shell', 'feed_pump', 'pi_102', 'feed_preheater', 'ti_101', 'feed_valve', 'feed_nozzle',
    'pi_101', 'condenser', 'cw_valve_in', 'cw_valve_out', 'reflux_drum', 'lg_101', 'reflux_pump',
    'reflux_valve', 'distillate_valve', 'fi_101', 'reboiler', 'steam_valve', 'lg_102', 'bottoms_valve',
    'fi_102', 'tray_07',
  ],
  cameraPresets: ['overview', 'trays', 'feed', 'condenser', 'reboiler'],
  solve: (input) => solveDistillation(input),
  evaluatePorts: (r) => [
    { portId: 'feed_in', kind: 'material', label: 'Feed Flow', value: r.inputs.feedFlow, unit: 'kmol/h', display: `${r.inputs.feedFlow.toFixed(0)} kmol/h @ ${r.inputs.feedTempC.toFixed(0)} °C` },
    { portId: 'distillate_out', kind: 'material', label: 'Distillate', value: r.D, unit: 'kmol/h', display: `${r.D.toFixed(0)} kmol/h (xD ${(r.xD * 100).toFixed(1)}%)` },
    { portId: 'bottoms_out', kind: 'material', label: 'Bottoms', value: r.B, unit: 'kmol/h', display: `${r.B.toFixed(0)} kmol/h (xB ${(r.xB * 100).toFixed(1)}%)` },
    { portId: 'reboiler_steam', kind: 'thermal', label: 'Reboiler Steam', value: r.QrMW, unit: 'MW', display: `${r.QrMW.toFixed(2)} MW` },
    { portId: 'condenser_cw', kind: 'thermal', label: 'Condenser CW', value: r.QcMW, unit: 'MW', display: `${r.QcMW.toFixed(2)} MW` },
  ],
  evaluateFailures: evaluateDistillationFailures,
  toAcousticChannels: (r) => {
    const floodFrac = Math.max(r.hydraulics.maxJetFloodFrac, r.hydraulics.maxDowncomerBackupFrac * 0.92);
    const floodRamp = Math.max(0, Math.min(1, (floodFrac - 0.68) / 0.37));
    const weeping = r.hydraulics.regime === 'weeping';
    const dumping = r.hydraulics.regime === 'dumping';
    const isAlarm = r.hydraulics.regime === 'flooding' || r.hydraulics.regime === 'downcomer_flood' || dumping || floodFrac >= 0.85;
    const isCaution = !isAlarm && (r.hydraulics.regime === 'near_flood' || weeping || floodFrac >= 0.75);
    return {
      vaporHiss: Math.min(1, 0.25 + 0.5 * Math.min(1.4, r.QrMW / 3.2)),
      pulsationChug: floodRamp > 0.02 ? { rateHz: 1.3 + floodRamp * 3.1, gain: floodRamp * 0.33 } : undefined,
      liquidDrip: weeping || dumping ? (dumping ? 0.8 : 0.48) : 0,
      alertLevel: isAlarm ? 'alarm' : isCaution ? 'caution' : 'calm',
      activeSignature: isAlarm
        ? dumping
          ? 'T-101 tray dumping rain (low vapor velocity)'
          : 'T-101 tray flooding chug & liquid slugging'
        : `T-101 steady vapor flow (${Math.round(floodFrac * 100)}% flood)`,
    };
  },
};
