/**
 * R-100 Jacketed CSTR Reactor MachineBlockSpec adapter.
 * Pure headless TypeScript (zero React/R3F/DOM).
 */

import type { z } from 'zod';
import {
  BASELINE_CSTR_INPUT,
  type CstrInput,
  CstrInputSchema,
  type CstrResult,
} from '@/lib/cstr/schema';
import { solveCstrSteadyState } from '@/lib/cstr/solver';
import {
  type FailureConsequence,
  type MachineBlockSpec,
  summarizeFailureConsequences,
} from '../blockSpec';

function evaluateCstrFailures(result: CstrResult) {
  const consequences: FailureConsequence[] = [];
  const codes = new Set(result.warnings);

  if (codes.has('PSV_RELIEF_OPEN')) {
    consequences.push({
      code: 'PSV_RELIEF_OPEN',
      category: 'thermal_runaway',
      severity: 'damage',
      title: 'PSV-100 safety relief venting',
      mechanism: `Vessel pressure reached ${result.safety.vesselPressureBar.toFixed(2)} bar, lifting PSV-100 (${(result.safety.psvLiftFrac * 100).toFixed(0)}%).`,
      damageState: 'Overpressure venting, lost batch inventory, PSV seat erosion & regulatory incident.',
      interlockTripped: true,
      estimatedRepairUsd: 24500,
      estimatedDowntimeHrs: 48,
      operatorAction: 'Restore maximum cooling water, cut reactive feed immediately, and inspect PSV seat after depressurizing.',
    });
  }

  if (codes.has('NUCLEATE_BOILING')) {
    consequences.push({
      code: 'NUCLEATE_BOILING',
      category: 'thermal_runaway',
      severity: 'damage',
      title: 'Bulk nucleate boiling',
      mechanism: `Reactor temperature (${result.tempC.toFixed(1)} °C) exceeded bubble point (${result.safety.bubblePointC.toFixed(1)} °C).`,
      damageState: 'Vapor blanketing, violent foaming, rapid pressure surge toward PSV set point.',
      interlockTripped: true,
      estimatedRepairUsd: 16200,
      estimatedDowntimeHrs: 32,
      operatorAction: 'Flood jacket coolant to max and reduce feed concentration or feed rate.',
    });
  } else if (codes.has('THERMAL_RUNAWAY')) {
    consequences.push({
      code: 'THERMAL_RUNAWAY',
      category: 'thermal_runaway',
      severity: 'trip',
      title: 'Thermal runaway regime',
      mechanism: `Heat generation (${result.qGenKW.toFixed(0)} kW) outpacing jacket removal (${result.qJacketKW.toFixed(0)} kW).`,
      damageState: 'Uncontrolled temperature excursion risking vessel overpressure and off-spec polymerization.',
      interlockTripped: true,
      estimatedRepairUsd: 12800,
      estimatedDowntimeHrs: 28,
      operatorAction: 'Open TV-100 coolant valve fully and switch reactor to safe quench mode.',
    });
  }

  if (codes.has('AGITATOR_TRIP')) {
    consequences.push({
      code: 'AGITATOR_TRIP',
      category: 'mechanical_stress',
      severity: 'trip',
      title: 'Agitator drive stalled/tripped',
      mechanism: `Impeller speed dropped to ${result.actualRpm.toFixed(0)} RPM, collapsing internal heat transfer.`,
      damageState: 'Localized hot spots, thermal stratification, poor conversion and runaway risk on restart.',
      interlockTripped: true,
      estimatedRepairUsd: 7900,
      estimatedDowntimeHrs: 20,
      operatorAction: 'Stop exothermic feed before restarting agitator so unreacted pocket does not flash.',
    });
  }

  if (codes.has('EXTINGUISHED_BRANCH')) {
    consequences.push({
      code: 'EXTINGUISHED_BRANCH',
      category: 'thermal_runaway',
      severity: 'trip',
      title: 'Reaction extinguished (cold branch)',
      mechanism: `Reactor fell to ${result.tempC.toFixed(1)} °C with only ${(result.conversion * 100).toFixed(1)}% conversion.`,
      damageState: 'Unreacted PO builds up downstream — dangerous jump if ignited suddenly.',
      interlockTripped: true,
      estimatedRepairUsd: 5500,
      estimatedDowntimeHrs: 14,
      operatorAction: 'Reduce cooling cautiously and re-establish safe operating temperature before full feed.',
    });
  }

  if (codes.has('JACKET_FOULING_HIGH')) {
    consequences.push({
      code: 'JACKET_FOULING_HIGH',
      category: 'degradation_fouling',
      severity: codes.has('HIGH_TEMPERATURE') || codes.has('THERMAL_RUNAWAY') ? 'trip' : 'caution',
      title: 'Severe spiral-jacket fouling',
      mechanism: `Fouling takes ${result.heatTransfer.resistances.foulingPct.toFixed(1)}% of total heat-transfer resistance.`,
      damageState: 'Lost cooling headroom and elevated runaway susceptibility.',
      interlockTripped: codes.has('HIGH_TEMPERATURE') || codes.has('THERMAL_RUNAWAY'),
      estimatedRepairUsd: 4200,
      estimatedDowntimeHrs: 16,
      operatorAction: 'Schedule chemical descaling of the spiral jacket.',
    });
  }

  if (codes.has('HIGH_TEMPERATURE') && !codes.has('THERMAL_RUNAWAY') && !codes.has('NUCLEATE_BOILING')) {
    consequences.push({
      code: 'HIGH_TEMPERATURE',
      category: 'thermal_runaway',
      severity: 'caution',
      title: 'Temperature above product spec',
      mechanism: `Bulk temperature ${result.tempC.toFixed(1)} °C above 82 °C upper spec.`,
      damageState: 'Degraded product selectivity and narrowed margin to boiling.',
      interlockTripped: false,
      estimatedRepairUsd: 1900,
      estimatedDowntimeHrs: 6,
      operatorAction: 'Increase coolant flow or enable Auto PID control.',
    });
  }

  if (codes.has('UNBAFFLED_VORTEX')) {
    consequences.push({
      code: 'UNBAFFLED_VORTEX',
      category: 'mechanical_stress',
      severity: 'caution',
      title: 'Deep unbaffled vortex',
      mechanism: `Vortex depth ${(result.mixing.vortexDepthM * 100).toFixed(1)} cm causes swirling instead of axial mixing.`,
      damageState: 'Gas entrainment, impeller shaft unbalance, degraded film coefficient.',
      interlockTripped: false,
      estimatedRepairUsd: 2600,
      estimatedDowntimeHrs: 8,
      operatorAction: 'Reinstall tank baffles or lower agitator speed.',
    });
  }

  if (codes.has('PID_OSCILLATION')) {
    consequences.push({
      code: 'PID_OSCILLATION',
      category: 'control_operator',
      severity: 'caution',
      title: 'PID temperature loop hunting',
      mechanism: `Loop oscillation amplitude reached ${result.oscillationAmpC.toFixed(1)} °C.`,
      damageState: 'Premature TV-100 actuator wear and cyclic thermal stress.',
      interlockTripped: false,
      estimatedRepairUsd: 1100,
      estimatedDowntimeHrs: 4,
      operatorAction: 'Detune proportional gain Kc downward or raise integral time τI.',
    });
  }

  if (codes.has('VALVE_SATURATED')) {
    consequences.push({
      code: 'VALVE_SATURATED',
      category: 'control_operator',
      severity: 'caution',
      title: 'Coolant valve TV-100 saturated',
      mechanism: `TV-100 stuck at ${result.tv100OpeningPct.toFixed(0)}% with zero remaining control authority.`,
      damageState: 'Cannot reject upstream feed disturbances.',
      interlockTripped: false,
      estimatedRepairUsd: 1400,
      estimatedDowntimeHrs: 4,
      operatorAction: 'Reduce thermal load or clean fouled jacket.',
    });
  }

  if (codes.has('LOW_CONVERSION') && !codes.has('EXTINGUISHED_BRANCH')) {
    consequences.push({
      code: 'LOW_CONVERSION',
      category: 'control_operator',
      severity: 'caution',
      title: 'Conversion below spec',
      mechanism: `Conversion X_A = ${(result.conversion * 100).toFixed(1)}% (below 78% target).`,
      damageState: 'Off-spec effluent overloads downstream flash drum V-102.',
      interlockTripped: false,
      estimatedRepairUsd: 1500,
      estimatedDowntimeHrs: 4,
      operatorAction: 'Increase residence time or trim cooling to hold ~75 °C.',
    });
  }

  return summarizeFailureConsequences('R-100', consequences);
}

export const CSTR_MACHINE_BLOCK: MachineBlockSpec<CstrInput & Record<string, unknown>, CstrResult> = {
  id: 'R-100',
  slug: 'cstr',
  name: 'Jacketed CSTR Reactor',
  industryTags: ['chemicals', 'biodiesel', 'pharma', 'food', 'polymers'],
  summary: 'ASME VIII jacketed stirred-tank reactor with exothermic kinetics, PID temperature control, and PSV-100 relief.',
  baselineInput: { ...BASELINE_CSTR_INPUT } as CstrInput & Record<string, unknown>,
  inputSchema: CstrInputSchema as z.ZodType<CstrInput & Record<string, unknown>>,
  ports: [
    { id: 'feed_in', label: 'Reactive Feed Inlet', kind: 'material', direction: 'in', nominalUnit: 'm³/s' },
    { id: 'effluent_out', label: 'Reactor Effluent', kind: 'material', direction: 'out', nominalUnit: 'm³/s' },
    { id: 'jacket_cooling', label: 'Spiral Jacket Cooling', kind: 'thermal', direction: 'bidirectional', nominalUnit: 'kW' },
    { id: 'agitator_shaft', label: 'Agitator Drive Shaft', kind: 'shaft', direction: 'in', nominalUnit: 'kW' },
  ],
  controls: [
    { key: 'coolantFlowKgS', label: 'Coolant Flow', unit: 'kg/s', kind: 'number', min: 0.05, max: 12.0, step: 0.1, group: 'operating', description: 'Spiral jacket cooling water mass flow.' },
    { key: 'feedFlowM3s', label: 'Feed Flow', unit: 'm³/s', kind: 'number', min: 0.0015, max: 0.008, step: 0.0002, group: 'operating', description: 'Volumetric reactant feed rate.' },
    { key: 'feedConcMolM3', label: 'Feed Concentration', unit: 'mol/m³', kind: 'number', min: 1500, max: 5500, step: 50, group: 'operating', description: 'Inlet limiting reactant concentration.' },
    { key: 'agitatorRpm', label: 'Agitator Speed', unit: 'RPM', kind: 'number', min: 0, max: 240, step: 5, group: 'operating', description: 'Impeller speed setting mixing and film heat transfer.' },
    { key: 'jacketFouling', label: 'Jacket Fouling', unit: 'm²·K/W', kind: 'number', min: 0, max: 0.002, step: 0.00005, group: 'fault', description: 'Scale resistance on spiral jacket wall.' },
    { key: 'bafflesInstalled', label: 'Wall Baffles', unit: '', kind: 'boolean', group: 'design', description: 'Prevents central swirling vortex.' },
    { key: 'controlMode', label: 'Control Mode', unit: '', kind: 'enum', options: [{ value: 'manual', label: 'Manual' }, { value: 'auto_pid', label: 'Auto PID' }], group: 'operating', description: 'Switches TV-100 between manual and PID feedback.' },
    { key: 'tempSetpointC', label: 'Temp Setpoint', unit: '°C', kind: 'number', min: 45, max: 95, step: 0.5, group: 'operating', description: 'Target bulk temperature in Auto PID mode.' },
  ],
  readouts: [
    { id: 'temp', label: 'Bulk Temp', unit: '°C', getValue: (r) => r.tempC, format: (v) => v.toFixed(1), safeRange: [55, 82] },
    { id: 'conversion', label: 'Conversion', unit: '%', getValue: (r) => r.conversion * 100, format: (v) => v.toFixed(1), safeRange: [78, 100] },
    { id: 'pressure', label: 'Vessel Pressure', unit: 'bar', getValue: (r) => r.safety.vesselPressureBar, format: (v) => v.toFixed(2), safeRange: [1.0, 3.5] },
    { id: 'q_gen', label: 'Heat Gen', unit: 'kW', getValue: (r) => r.qGenKW, format: (v) => v.toFixed(0) },
    { id: 'q_jacket', label: 'Jacket Duty', unit: 'kW', getValue: (r) => r.qJacketKW, format: (v) => v.toFixed(0) },
    { id: 'psv_lift', label: 'PSV Lift', unit: '%', getValue: (r) => r.safety.psvLiftFrac * 100, format: (v) => v.toFixed(0), safeRange: [0, 0] },
  ],
  stressPresets: [
    {
      id: 'coolant_loss',
      label: 'Coolant failure',
      tagline: 'Drop jacket flow to 0.45 kg/s (runaway/PSV)',
      category: 'thermal_runaway',
      patch: { controlMode: 'manual', coolantFlowKgS: 0.45 },
    },
    {
      id: 'agitator_trip',
      label: 'Agitator trip',
      tagline: 'Stall impeller to 0 RPM',
      category: 'mechanical_stress',
      patch: { agitatorRpm: 0 },
    },
    {
      id: 'heavy_fouling',
      label: 'Jacket fouled out',
      tagline: 'Heavy scale blocks cooling removal',
      category: 'degradation_fouling',
      patch: { controlMode: 'manual', jacketFouling: 0.0018 },
    },
  ],
  partIds: [
    'vessel_shell', 'cooling_jacket', 'spiral_baffle', 'agitator_drive', 'gearbox', 'mechanical_seal', 'seal_pot',
    'impellers', 'wall_baffles', 'manway', 'feed_diptube', 'feed_valve', 'psv_relief', 'n2_blanket',
    'thermowell', 'pressure_gauge', 'level_glass', 'coolant_valve', 'bottom_valve', 'product_pump', 'platform',
  ],
  cameraPresets: ['overview', 'teardown', 'internals', 'drive', 'jacket', 'safety', 'discharge'],
  solve: (input) => solveCstrSteadyState(input),
  evaluatePorts: (r) => [
    { portId: 'feed_in', kind: 'material', label: 'Feed Flow', value: r.inputs.feedFlowM3s * 3600, unit: 'm³/h', display: `${(r.inputs.feedFlowM3s * 3600).toFixed(1)} m³/h @ ${r.inputs.feedTempC.toFixed(0)} °C` },
    { portId: 'effluent_out', kind: 'material', label: 'Effluent Temp', value: r.tempC, unit: '°C', display: `${r.tempC.toFixed(1)} °C (${(r.conversion * 100).toFixed(0)}% conv)`, status: r.tempC > 82 ? 'alarm' : 'normal' },
    { portId: 'jacket_cooling', kind: 'thermal', label: 'Jacket Removal', value: r.qJacketKW, unit: 'kW', display: `${r.qJacketKW.toFixed(0)} kW` },
    { portId: 'agitator_shaft', kind: 'shaft', label: 'Agitator Shaft', value: r.mixing.motorPowerKW, unit: 'kW', display: `${r.mixing.motorPowerKW.toFixed(2)} kW @ ${Math.round(r.actualRpm)} RPM`, status: r.actualRpm < 20 ? 'alarm' : 'normal' },
  ],
  evaluateFailures: evaluateCstrFailures,
  toAcousticChannels: (r) => {
    const rpm = Math.max(0, Math.min(260, r.actualRpm));
    const boilNorm = Math.min(1, Math.max(0, (r.tempC - 78) / 50) + r.safety.qEvapKW / 2500);
    const psvLift = Math.max(0, Math.min(1, r.safety.psvLiftFrac));
    const isAlarm = psvLift > 0.01 || r.safety.regime === 'boiling' || r.safety.regime === 'runaway' || rpm < 5;
    const isCaution = !isAlarm && (r.safety.regime === 'elevated' || r.tempC >= 82);
    return {
      mechanicalRumble: { hz: 22 + (rpm / 240) * 44, gain: rpm < 5 ? 0 : 0.04 + (rpm / 240) * 0.12 },
      thermalBoil: boilNorm,
      reliefShriek: psvLift > 0.01 ? { pitchHz: 1850 + Math.max(0, r.safety.vesselPressureBar - 3.6) * 420, gain: 0.11 + psvLift * 0.28 } : undefined,
      alertLevel: isAlarm ? 'alarm' : isCaution ? 'caution' : 'calm',
      activeSignature: psvLift > 0.01
        ? `R-100 PSV-100 relief shriek (${r.safety.vesselPressureBar.toFixed(2)} bar)`
        : r.safety.regime === 'runaway' || r.safety.regime === 'boiling'
          ? `R-100 thermal runaway & boiling rumble (${Math.round(r.tempC)} °C)`
          : rpm < 5
            ? 'R-100 agitator trip (silence / hot-spot risk)'
            : `R-100 steady agitation (${Math.round(r.tempC)} °C)`,
    };
  },
  gibbsDomainNotes: ['Van Heerden curves govern ignition, extinction, and runaway multiplicity.'],
};
