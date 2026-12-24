/**
 * V-102 Vacuum Flash Drum MachineBlockSpec adapter.
 * Pure headless TypeScript (zero React/R3F/DOM).
 */

import { z } from 'zod';
import {
  BASELINE_FLASH_INPUT,
  FLASH_INPUT_LIMITS,
  type FlashInput,
  type FlashResult,
} from '@/lib/flash/schema';
import { solveFlash } from '@/lib/flash/solver';
import {
  type FailureConsequence,
  type MachineBlockSpec,
  summarizeFailureConsequences,
} from '../blockSpec';

const LIM = FLASH_INPUT_LIMITS;

export const FlashBlockInputSchema: z.ZodType<FlashInput> = z.object({
  feedFlowKgH: z.number().min(LIM.feedFlowKgH[0]).max(LIM.feedFlowKgH[1]),
  feedTempC: z.number().min(LIM.feedTempC[0]).max(LIM.feedTempC[1]),
  feedPoMolPct: z.number().min(LIM.feedPoMolPct[0]).max(LIM.feedPoMolPct[1]),
  drumPressureBar: z.number().min(LIM.drumPressureBar[0]).max(LIM.drumPressureBar[1]),
  vacuumOn: z.boolean(),
  levelSetPct: z.number().min(LIM.levelSetPct[0]).max(LIM.levelSetPct[1]),
  drumDiameterM: z.number().min(LIM.drumDiameterM[0]).max(LIM.drumDiameterM[1]),
  demister: z.enum(['mesh', 'plugged', 'damaged', 'none']),
  inletDevice: z.enum(['vane', 'none']),
  foamingPct: z.number().min(LIM.foamingPct[0]).max(LIM.foamingPct[1]),
});

function evaluateFlashFailures(result: FlashResult) {
  const consequences: FailureConsequence[] = [];
  const codes = new Set(result.warnings.map((w) => w.code));

  if (codes.has('VACUUM_LOST')) {
    consequences.push({
      code: 'VACUUM_LOST',
      category: 'control_operator',
      severity: 'trip',
      title: 'Vacuum system tripped (PIC-105)',
      mechanism: `Drum pressure climbed to ${result.actualPressureBar.toFixed(2)} bar abs, suppressing flash separation.`,
      damageState: 'Unreacted PO slips into T-101 bottoms, contaminating product and creating vent hazard.',
      interlockTripped: true,
      estimatedRepairUsd: 9400,
      estimatedDowntimeHrs: 18,
      operatorAction: 'Restore vacuum ejector/pump and verify PIC-105 pressure drops to 0.15 bar abs.',
    });
  }

  if (codes.has('CARRY_OVER') || codes.has('MESH_FLOODING') || codes.has('MESH_DAMAGED')) {
    const severe = codes.has('CARRY_OVER') || codes.has('MESH_FLOODING');
    consequences.push({
      code: codes.has('CARRY_OVER') ? 'CARRY_OVER' : codes.has('MESH_FLOODING') ? 'MESH_FLOODING' : 'MESH_DAMAGED',
      category: 'hydraulic_phase',
      severity: severe ? 'damage' : 'trip',
      title: severe ? 'Severe overhead liquid carry-over' : 'Damaged mist-eliminator pad',
      mechanism: `Carry-over reached ${result.carryOverKgH.toFixed(0)} kg/h (${(result.loadFrac * 100).toFixed(0)}% Souders–Brown load).`,
      damageState: 'Liquid slugs enter vacuum compressor/condenser, fouling overhead recovery & losing PG.',
      interlockTripped: severe,
      estimatedRepairUsd: severe ? 15200 : 6200,
      estimatedDowntimeHrs: severe ? 30 : 16,
      operatorAction: 'Cut foaming/feed load, replace torn mesh pad, and inspect overhead recovery line.',
    });
  }

  if (codes.has('MESH_PLUGGED')) {
    consequences.push({
      code: 'MESH_PLUGGED',
      category: 'degradation_fouling',
      severity: 'trip',
      title: 'Plugged demister mesh pad',
      mechanism: `Mesh ΔP jumped to ${result.meshDpMbar.toFixed(1)} mbar, choking overhead vapor exit.`,
      damageState: 'Pad bowing/dislodgement risk and elevated drum pressure.',
      interlockTripped: true,
      estimatedRepairUsd: 5800,
      estimatedDowntimeHrs: 14,
      operatorAction: 'Isolate drum during turnaround and back-flush or replace knitted wire pad.',
    });
  }

  if (codes.has('NPSH_LOW')) {
    consequences.push({
      code: 'NPSH_LOW',
      category: 'hydraulic_phase',
      severity: 'trip',
      title: 'Downstream pump P-101 suction starved',
      mechanism: `Saturated drum liquid gives NPSHa/NPSHr = ${result.npshMarginRatio.toFixed(2)}×.`,
      damageState: 'Cavitation and seal failure in bottoms transfer pump P-101.',
      interlockTripped: true,
      estimatedRepairUsd: 6900,
      estimatedDowntimeHrs: 16,
      operatorAction: 'Raise LIC-105 level setpoint to restore static head above P-101.',
    });
  }

  if (codes.has('PO_SLIP') && !codes.has('VACUUM_LOST')) {
    consequences.push({
      code: 'PO_SLIP',
      category: 'hydraulic_phase',
      severity: 'caution',
      title: 'Excess PO slip to T-101',
      mechanism: `${result.poToColumnKgH.toFixed(1)} kg/h PO remains in bottoms liquid stream S-7.`,
      damageState: 'Off-spec downstream column overhead and lost PO recovery.',
      interlockTripped: false,
      estimatedRepairUsd: 2100,
      estimatedDowntimeHrs: 5,
      operatorAction: 'Lower drum pressure or raise feed temperature slightly.',
    });
  }

  if (codes.has('FROTH_HIGH') || codes.has('FOAMING')) {
    consequences.push({
      code: codes.has('FROTH_HIGH') ? 'FROTH_HIGH' : 'FOAMING',
      category: 'hydraulic_phase',
      severity: 'caution',
      title: 'High foam layer inside drum',
      mechanism: `Foam height reached ${result.foamHeightM.toFixed(2)} m above liquid interface.`,
      damageState: 'Rapid entrainment once froth approaches mesh pad.',
      interlockTripped: false,
      estimatedRepairUsd: 1600,
      estimatedDowntimeHrs: 4,
      operatorAction: 'Dose antifoam and lower drum level setpoint.',
    });
  }

  if (codes.has('HIGH_LEVEL') || codes.has('LOW_LEVEL')) {
    const high = codes.has('HIGH_LEVEL');
    consequences.push({
      code: high ? 'HIGH_LEVEL' : 'LOW_LEVEL',
      category: 'control_operator',
      severity: 'caution',
      title: high ? 'Liquid level near LAH' : 'Liquid level near LAL',
      mechanism: `LIC-105 holding drum level at ${result.levelPct.toFixed(0)}%.`,
      damageState: high ? 'Reduced vapor disengagement space.' : 'Low surge time and suction vortexing.',
      interlockTripped: false,
      estimatedRepairUsd: 1100,
      estimatedDowntimeHrs: 3,
      operatorAction: 'Return LIC-105 level setpoint near 50%.',
    });
  }

  return summarizeFailureConsequences('V-102', consequences);
}

export const FLASH_MACHINE_BLOCK: MachineBlockSpec<FlashInput & Record<string, unknown>, FlashResult> = {
  id: 'V-102',
  slug: 'flash-drum',
  name: 'Vacuum Flash Drum',
  industryTags: ['chemicals', 'biodiesel', 'oil-gas', 'solvents', 'water'],
  summary: 'Adiabatic vacuum flash separator using Rachford–Rice VLE, Souders–Brown disengagement, and mesh-pad mist elimination.',
  baselineInput: { ...BASELINE_FLASH_INPUT } as FlashInput & Record<string, unknown>,
  inputSchema: FlashBlockInputSchema as z.ZodType<FlashInput & Record<string, unknown>>,
  ports: [
    { id: 'feed_in', label: 'Two-Phase Feed S-3', kind: 'material', direction: 'in', nominalUnit: 'kg/h' },
    { id: 'vapour_out', label: 'Overhead Vapor S-6', kind: 'material', direction: 'out', nominalUnit: 'kg/h' },
    { id: 'liquid_out', label: 'Bottoms Liquid S-7', kind: 'material', direction: 'out', nominalUnit: 'kg/h' },
    { id: 'latent_flash', label: 'Flash Latent Duty', kind: 'thermal', direction: 'bidirectional', nominalUnit: 'kW' },
  ],
  controls: [
    { key: 'feedFlowKgH', label: 'Feed Flow', unit: 'kg/h', kind: 'number', min: LIM.feedFlowKgH[0], max: LIM.feedFlowKgH[1], step: 200, group: 'operating', description: 'Incoming effluent mass flow rate.' },
    { key: 'feedTempC', label: 'Feed Temp', unit: '°C', kind: 'number', min: LIM.feedTempC[0], max: LIM.feedTempC[1], step: 1, group: 'operating', description: 'Sensible heat driving flash fraction.' },
    { key: 'drumPressureBar', label: 'Drum Pressure', unit: 'bar', kind: 'number', min: LIM.drumPressureBar[0], max: LIM.drumPressureBar[1], step: 0.01, group: 'operating', description: 'PIC-105 vacuum setpoint.' },
    { key: 'vacuumOn', label: 'Vacuum System', unit: '', kind: 'boolean', group: 'fault', description: 'Trips PIC-105 vacuum back toward ambient.' },
    { key: 'levelSetPct', label: 'Level Setpoint', unit: '%', kind: 'number', min: LIM.levelSetPct[0], max: LIM.levelSetPct[1], step: 1, group: 'operating', description: 'LIC-105 liquid inventory level.' },
    { key: 'demister', label: 'Demister Pad', unit: '', kind: 'enum', options: [{ value: 'mesh', label: 'Clean' }, { value: 'plugged', label: 'Plugged' }, { value: 'damaged', label: 'Torn' }, { value: 'none', label: 'Removed' }], group: 'fault', description: 'Knitted wire mesh mist eliminator condition.' },
    { key: 'foamingPct', label: 'Foaming Tendency', unit: '%', kind: 'number', min: LIM.foamingPct[0], max: LIM.foamingPct[1], step: 5, group: 'fault', description: 'Liquid foam stability driving froth rise.' },
    { key: 'drumDiameterM', label: 'Drum Diameter', unit: 'm', kind: 'number', min: LIM.drumDiameterM[0], max: LIM.drumDiameterM[1], step: 0.05, group: 'design', description: 'Vessel ID governing vapor velocity.' },
  ],
  readouts: [
    { id: 'pressure', label: 'Drum Pressure', unit: 'bar', getValue: (r) => r.actualPressureBar, format: (v) => v.toFixed(3), safeRange: [0.1, 0.25] },
    { id: 'po_recovery', label: 'PO Recovery', unit: '%', getValue: (r) => r.poRecoveryPct, format: (v) => v.toFixed(1), safeRange: [80, 100] },
    { id: 'load_frac', label: 'Vapor Load', unit: '%', getValue: (r) => r.loadFrac * 100, format: (v) => v.toFixed(0), safeRange: [0, 85] },
    { id: 'carry_over', label: 'Carry-Over', unit: 'kg/h', getValue: (r) => r.carryOverKgH, format: (v) => v.toFixed(1), safeRange: [0, 20] },
    { id: 'residence', label: 'Residence', unit: 'min', getValue: (r) => r.residenceMin, format: (v) => v.toFixed(1), safeRange: [2, 20] },
    { id: 'mesh_dp', label: 'Mesh ΔP', unit: 'mbar', getValue: (r) => r.meshDpMbar, format: (v) => v.toFixed(1), safeRange: [0, 10] },
  ],
  stressPresets: [
    {
      id: 'vacuum_trip',
      label: 'Vacuum trip',
      tagline: 'Lose vacuum so flash collapses',
      category: 'control_operator',
      patch: { vacuumOn: false },
    },
    {
      id: 'foam_carryover',
      label: 'Foam carry-over',
      tagline: 'Heavy foam + torn mesh + high feed',
      category: 'hydraulic_phase',
      patch: { foamingPct: 90, demister: 'damaged', feedFlowKgH: 22000 },
    },
    {
      id: 'mesh_plugged',
      label: 'Plugged demister',
      tagline: 'Choked wire pad spikes ΔP',
      category: 'degradation_fouling',
      patch: { demister: 'plugged', feedFlowKgH: 20000 },
    },
  ],
  partIds: [
    'shell', 'skirt', 'inlet_device', 'mesh_pad', 'vortex_breaker', 'lt105', 'ti105',
    'pi105', 'pt105', 'psv105', 'pv105', 'e106', 'fv300', 'p101',
    'lv105',
  ],
  cameraPresets: ['overview', 'teardown', 'inlet', 'mesh', 'liquid', 'vacuum'],
  solve: (input) => solveFlash(input),
  evaluatePorts: (r) => [
    { portId: 'feed_in', kind: 'material', label: 'Feed S-3', value: r.feedKgH, unit: 'kg/h', display: `${r.feedKgH.toFixed(0)} kg/h @ ${r.inputs.feedTempC.toFixed(0)} °C` },
    { portId: 'vapour_out', kind: 'material', label: 'Vapor S-6', value: r.vapourKgH, unit: 'kg/h', display: `${r.vapourKgH.toFixed(0)} kg/h (${r.poRecoveryPct.toFixed(0)}% PO)`, status: r.carryOverKgH > 20 ? 'alarm' : 'normal' },
    { portId: 'liquid_out', kind: 'material', label: 'Liquid S-7', value: r.liquidKgH, unit: 'kg/h', display: `${r.liquidKgH.toFixed(0)} kg/h (${r.poToColumnKgH.toFixed(1)} kg/h PO)`, status: r.npshMarginRatio < 1.2 ? 'alarm' : 'normal' },
    { portId: 'latent_flash', kind: 'thermal', label: 'Latent Flash', value: r.core.latentDutyKW, unit: 'kW', display: `${r.core.latentDutyKW.toFixed(0)} kW` },
  ],
  evaluateFailures: evaluateFlashFailures,
  toAcousticChannels: (r) => {
    const loadNorm = Math.min(1.2, r.loadFrac);
    const hasCarry = r.carryOverKgH > 20 || r.warnings.some((w) => w.code === 'MESH_FLOODING');
    const npshLow = r.warnings.some((w) => w.code === 'NPSH_LOW');
    const vacLost = !r.inputs.vacuumOn;
    const isAlarm = vacLost || hasCarry || npshLow;
    const isCaution = !isAlarm && (loadNorm > 0.85 || r.meshDpMbar > 10);
    return {
      vaporHiss: vacLost ? 0.08 : Math.min(1, 0.2 + 0.55 * loadNorm),
      pulsationChug: hasCarry ? { rateHz: 1.8 + Math.min(2, loadNorm), gain: 0.24 } : undefined,
      cavitationGravel: npshLow ? 0.55 : 0,
      alertLevel: isAlarm ? 'alarm' : isCaution ? 'caution' : 'calm',
      activeSignature: vacLost
        ? 'V-102 vacuum lost (flash collapsed)'
        : hasCarry
          ? `V-102 demister carry-over slugging (${r.carryOverKgH.toFixed(0)} kg/h)`
          : `V-102 steady vacuum flash (${r.actualPressureBar.toFixed(2)} bar)`,
    };
  },
};
