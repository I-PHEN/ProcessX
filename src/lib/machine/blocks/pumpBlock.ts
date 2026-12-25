/**
 * P-100 Centrifugal Feed Pump MachineBlockSpec adapter.
 * Pure headless TypeScript (zero React/R3F/DOM).
 */

import { z } from 'zod';
import {
  BASELINE_PUMP_INPUT,
  type PumpInput,
  type PumpResult,
} from '@/lib/pump/schema';
import { PUMP_D_MAX_MM, PUMP_D_MIN_MM, PUMP_SPEED_MAX_RPM, PUMP_SPEED_MIN_RPM, solvePump } from '@/lib/pump/solver';
import {
  type FailureConsequence,
  type MachineBlockSpec,
  summarizeFailureConsequences,
} from '../blockSpec';

export const PumpBlockInputSchema: z.ZodType<PumpInput> = z.object({
  speedRpm: z.number().min(0).max(4000),
  impellerDiaMm: z.number().min(150).max(230),
  valveOpeningPct: z.number().min(0).max(100),
  suctionValveOpeningPct: z.number().min(0).max(100),
  tankLevelM: z.number().min(-10).max(20),
  tankPressureKPa: z.number().min(1).max(1000),
  liquidTempC: z.number().min(0).max(150),
  destPressureBarG: z.number().min(-1).max(20),
  staticLiftM: z.number().min(-10).max(60),
  strainerBlockagePct: z.number().min(0).max(100),
  wearRingClearanceMm: z.number().min(0).max(5),
  gasVolPct: z.number().min(0).max(30),
  reverseRotation: z.boolean(),
  pumpsRunning: z.union([z.literal(1), z.literal(2)]),
  dutyPump: z.enum(['A', 'B']).optional(),
});

function evaluatePumpFailures(result: PumpResult) {
  const consequences: FailureConsequence[] = [];
  const codes = new Set(result.warnings.map((w) => w.code));

  if (codes.has('DEADHEAD') || codes.has('NO_FLOW')) {
    consequences.push({
      code: 'DEADHEAD',
      category: 'hydraulic_phase',
      severity: 'trip',
      title: 'Deadheaded pump casing heating',
      mechanism: `Discharge valve shut/blocked with ${result.deadheadHeatingCPerMin.toFixed(1)} °C/min fluid temperature rise.`,
      damageState: 'Mechanical seal dry-running, thermal distortion, flashing inside volute.',
      interlockTripped: true,
      estimatedRepairUsd: 6800,
      estimatedDowntimeHrs: 18,
      operatorAction: 'Crack FV-100 discharge valve or trip P-100 before liquid flashes.',
    });
  }

  if (result.cavitation === 'breakdown' || (codes.has('CAVITATION') && result.cavitation === 'cavitating')) {
    const severe = result.cavitation === 'breakdown';
    consequences.push({
      code: severe ? 'CAVITATION_BREAKDOWN' : 'CAVITATION',
      category: 'hydraulic_phase',
      severity: severe ? 'damage' : 'trip',
      title: severe ? 'Severe cavitation breakdown' : 'Active impeller cavitation',
      mechanism: `NPSHa/NPSHr = ${result.npshMarginRatio.toFixed(2)}×; vapor bubbles implode against impeller vanes.`,
      damageState: severe
        ? 'Rapid vane pitting, bearing shock loads, mechanical seal face failure.'
        : 'Surface pitting on impeller eye and rising shaft vibration.',
      interlockTripped: severe,
      estimatedRepairUsd: severe ? 14500 : 7200,
      estimatedDowntimeHrs: severe ? 36 : 16,
      operatorAction: 'Open suction valve HV-101, clear strainer, lower liquid temp, or slow VFD speed.',
    });
  } else if (codes.has('NPSH_MARGIN_LOW')) {
    consequences.push({
      code: 'NPSH_MARGIN_LOW',
      category: 'hydraulic_phase',
      severity: 'caution',
      title: 'Low NPSH suction margin',
      mechanism: `NPSHa/NPSHr dropped to ${result.npshMarginRatio.toFixed(2)}× (below 1.3× safe margin).`,
      damageState: 'Risk of incipient cavitation and shortened seal life.',
      interlockTripped: false,
      estimatedRepairUsd: 1200,
      estimatedDowntimeHrs: 4,
      operatorAction: 'Increase T-100 level, open HV-101 fully, or reduce flow.',
    });
  }

  if (codes.has('GAS_LOCK')) {
    consequences.push({
      code: 'GAS_LOCK',
      category: 'hydraulic_phase',
      severity: 'trip',
      title: 'Pump gas lock (lost prime)',
      mechanism: `${result.inputs.gasVolPct.toFixed(1)}% free gas collected in the impeller eye, collapsing head.`,
      damageState: 'Dry-running mechanical seal and loss of downstream reactor feed.',
      interlockTripped: true,
      estimatedRepairUsd: 5400,
      estimatedDowntimeHrs: 12,
      operatorAction: 'Stop pump, vent casing high-point, and eliminate suction air/gas ingress.',
    });
  } else if (codes.has('GAS_BINDING')) {
    consequences.push({
      code: 'GAS_BINDING',
      category: 'hydraulic_phase',
      severity: 'caution',
      title: 'Entrained gas head drop',
      mechanism: `${result.inputs.gasVolPct.toFixed(1)}% free gas reduces delivered head and stability.`,
      damageState: 'Unstable pressure and accelerated seal wear.',
      interlockTripped: false,
      estimatedRepairUsd: 1500,
      estimatedDowntimeHrs: 4,
      operatorAction: 'Check suction tank vortexing and shaft gland sealing.',
    });
  }

  if (codes.has('MOTOR_OVERLOAD')) {
    consequences.push({
      code: 'MOTOR_OVERLOAD',
      category: 'mechanical_stress',
      severity: 'trip',
      title: 'Drive motor overload',
      mechanism: `Motor load at ${result.motorLoadPct.toFixed(0)}% of ${result.motorRatedKW.toFixed(1)} kW nameplate.`,
      damageState: 'Stator winding overheating and insulation breakdown.',
      interlockTripped: true,
      estimatedRepairUsd: 4900,
      estimatedDowntimeHrs: 14,
      operatorAction: 'Pinch FV-100 or reduce VFD speed to bring motor current below 100%.',
    });
  }

  if (codes.has('HIGH_VIBRATION')) {
    const zoneD = result.vibrationZone === 'D';
    consequences.push({
      code: 'HIGH_VIBRATION',
      category: 'mechanical_stress',
      severity: zoneD ? 'damage' : 'caution',
      title: zoneD ? 'ISO Zone D severe vibration' : 'Elevated bearing vibration',
      mechanism: `Overall vibration at ${result.vibrationMmS.toFixed(1)} mm/s RMS (Zone ${result.vibrationZone}).`,
      damageState: zoneD ? 'Bearing race brinelling, shaft fatigue, seal cracking.' : 'Accelerated bearing wear.',
      interlockTripped: zoneD,
      estimatedRepairUsd: zoneD ? 8900 : 2100,
      estimatedDowntimeHrs: zoneD ? 24 : 6,
      operatorAction: 'Return flow toward BEP (70–120% BEP) and eliminate cavitation.',
    });
  }

  if (codes.has('REVERSE_ROTATION')) {
    consequences.push({
      code: 'REVERSE_ROTATION',
      category: 'control_operator',
      severity: 'trip',
      title: 'Motor wired in reverse rotation',
      mechanism: 'Impeller spins backwards, cutting head and efficiency sharply.',
      damageState: 'Risk of unscrewing impeller nut and severe churning heat.',
      interlockTripped: true,
      estimatedRepairUsd: 3800,
      estimatedDowntimeHrs: 8,
      operatorAction: 'Lock out motor and swap two VFD output phases.',
    });
  }

  if (codes.has('RUNOUT')) {
    consequences.push({
      code: 'RUNOUT',
      category: 'hydraulic_phase',
      severity: 'caution',
      title: 'Pump operating at runout',
      mechanism: `Flow per pump (${result.flowPerPumpM3h.toFixed(1)} m³/h) is far past BEP.`,
      damageState: 'High NPSHr, radial deflection, and overload risk.',
      interlockTripped: false,
      estimatedRepairUsd: 2400,
      estimatedDowntimeHrs: 6,
      operatorAction: 'Throttle FV-100 or bring standby pump P-100B online.',
    });
  }

  if (codes.has('BELOW_MCSF')) {
    consequences.push({
      code: 'BELOW_MCSF',
      category: 'hydraulic_phase',
      severity: 'caution',
      title: 'Below minimum continuous flow',
      mechanism: `Flow (${result.flowPerPumpM3h.toFixed(1)} m³/h) below MCSF (${result.mcsfM3h.toFixed(1)} m³/h).`,
      damageState: 'High radial thrust, shaft deflection, and fluid heating.',
      interlockTripped: false,
      estimatedRepairUsd: 1800,
      estimatedDowntimeHrs: 5,
      operatorAction: 'Open discharge valve or open minimum-flow recycle line.',
    });
  }

  if (codes.has('STRAINER_BLOCKED')) {
    consequences.push({
      code: 'STRAINER_BLOCKED',
      category: 'degradation_fouling',
      severity: 'caution',
      title: 'Suction strainer plugged',
      mechanism: `${result.inputs.strainerBlockagePct.toFixed(0)}% blockage causing ${result.strainerDpKPa.toFixed(1)} kPa drop.`,
      damageState: 'Starved suction leading directly to cavitation.',
      interlockTripped: false,
      estimatedRepairUsd: 850,
      estimatedDowntimeHrs: 3,
      operatorAction: 'Switch to standby strainer or isolate and flush basket.',
    });
  }

  if (codes.has('WORN_WEAR_RINGS')) {
    consequences.push({
      code: 'WORN_WEAR_RINGS',
      category: 'degradation_fouling',
      severity: 'caution',
      title: 'Excessive wear-ring clearance',
      mechanism: `Clearance at ${result.inputs.wearRingClearanceMm.toFixed(2)} mm causing ${result.extraLeakageM3h.toFixed(1)} m³/h internal slip.`,
      damageState: 'Higher power draw and lost rated head.',
      interlockTripped: false,
      estimatedRepairUsd: 3200,
      estimatedDowntimeHrs: 12,
      operatorAction: 'Schedule turnaround to renew wear rings back to 0.30 mm.',
    });
  }

  if (codes.has('SUCTION_THROTTLED')) {
    consequences.push({
      code: 'SUCTION_THROTTLED',
      category: 'control_operator',
      severity: 'caution',
      title: 'Suction gate valve throttled',
      mechanism: `HV-101 only ${result.inputs.suctionValveOpeningPct.toFixed(0)}% open, starving pump suction.`,
      damageState: 'Elevated cavitation risk and turbulence at impeller eye.',
      interlockTripped: false,
      estimatedRepairUsd: 900,
      estimatedDowntimeHrs: 2,
      operatorAction: 'Fully open suction valve HV-101; control flow only with discharge FV-100.',
    });
  }

  return summarizeFailureConsequences('P-100', consequences);
}

export const PUMP_MACHINE_BLOCK: MachineBlockSpec<PumpInput & Record<string, unknown>, PumpResult> = {
  id: 'P-100',
  slug: 'pump',
  name: 'Centrifugal Feed Pump',
  industryTags: ['chemicals', 'biodiesel', 'water', 'oil-gas', 'utilities'],
  summary: 'ISO 2858 end-suction VFD centrifugal pump lifting liquid feed to downstream process units.',
  baselineInput: { ...BASELINE_PUMP_INPUT } as PumpInput & Record<string, unknown>,
  inputSchema: PumpBlockInputSchema as z.ZodType<PumpInput & Record<string, unknown>>,
  ports: [
    { id: 'suction_in', label: 'Suction Flange', kind: 'material', direction: 'in', nominalUnit: 'm³/h' },
    { id: 'discharge_out', label: 'Discharge Flange', kind: 'material', direction: 'out', nominalUnit: 'm³/h' },
    { id: 'shaft_drive', label: 'Shaft Coupling', kind: 'shaft', direction: 'in', nominalUnit: 'kW' },
    { id: 'vfd_power', label: 'VFD Electrical Supply', kind: 'electrical', direction: 'in', nominalUnit: 'kW' },
  ],
  controls: [
    { key: 'speedRpm', label: 'VFD Speed', unit: 'RPM', kind: 'number', min: PUMP_SPEED_MIN_RPM, max: PUMP_SPEED_MAX_RPM, step: 25, group: 'operating', description: 'Motor speed controlling affinity-law flow, head, and power.' },
    { key: 'valveOpeningPct', label: 'Discharge Valve FV-100', unit: '%', kind: 'number', min: 0, max: 100, step: 1, group: 'operating', description: 'Primary discharge flow control valve.' },
    { key: 'suctionValveOpeningPct', label: 'Suction Valve HV-101', unit: '%', kind: 'number', min: 0, max: 100, step: 1, group: 'fault', description: 'Suction isolation gate valve (must stay 100% open).' },
    { key: 'impellerDiaMm', label: 'Impeller Trim', unit: 'mm', kind: 'number', min: PUMP_D_MIN_MM, max: PUMP_D_MAX_MM, step: 1, group: 'design', description: 'Impeller outer diameter trim.' },
    { key: 'liquidTempC', label: 'Liquid Temp', unit: '°C', kind: 'number', min: 5, max: 95, step: 1, group: 'operating', description: 'Fluid temperature driving vapor pressure and NPSHa.' },
    { key: 'strainerBlockagePct', label: 'Strainer Blockage', unit: '%', kind: 'number', min: 0, max: 100, step: 2, group: 'fault', description: 'Suction basket strainer plugging.' },
    { key: 'wearRingClearanceMm', label: 'Wear-Ring Clearance', unit: 'mm', kind: 'number', min: 0.3, max: 2.0, step: 0.05, group: 'fault', description: 'Internal leakage gap between impeller and casing.' },
    { key: 'gasVolPct', label: 'Entrained Gas', unit: '%', kind: 'number', min: 0, max: 15, step: 0.5, group: 'fault', description: 'Free gas volume fraction in suction line.' },
    { key: 'reverseRotation', label: 'Reverse Rotation', unit: '', kind: 'boolean', group: 'fault', description: 'Motor phase sequence wired backwards.' },
  ],
  readouts: [
    { id: 'flow', label: 'Flow', unit: 'm³/h', getValue: (r) => r.flowM3h, format: (v) => v.toFixed(1), safeRange: [6, 26] },
    { id: 'head', label: 'Head', unit: 'm', getValue: (r) => r.headM, format: (v) => v.toFixed(1) },
    { id: 'npsh_ratio', label: 'NPSHa/r', unit: '×', getValue: (r) => r.npshMarginRatio, format: (v) => v.toFixed(2), safeRange: [1.3, 10] },
    { id: 'efficiency', label: 'Efficiency', unit: '%', getValue: (r) => r.efficiencyPct, format: (v) => v.toFixed(1) },
    { id: 'power', label: 'Electrical Power', unit: 'kW', getValue: (r) => r.electricalPowerKW, format: (v) => v.toFixed(2) },
    { id: 'vibration', label: 'Vibration', unit: 'mm/s', getValue: (r) => r.vibrationMmS, format: (v) => v.toFixed(1), safeRange: [0, 4.5] },
    { id: 'motor_load', label: 'Motor Load', unit: '%', getValue: (r) => r.motorLoadPct, format: (v) => v.toFixed(0), safeRange: [0, 100] },
  ],
  stressPresets: [
    {
      id: 'deadhead',
      label: 'Deadhead valve shut',
      tagline: 'Shut FV-100 against spinning impeller',
      category: 'hydraulic_phase',
      patch: { valveOpeningPct: 0 },
    },
    {
      id: 'cavitation',
      label: 'Cavitation breakdown',
      tagline: 'Hot 90 °C feed on 2 m suction lift',
      category: 'hydraulic_phase',
      patch: { liquidTempC: 90, tankLevelM: -2 },
    },
    {
      id: 'gas_lock',
      label: 'Gas lock',
      tagline: '9% free gas entrained at suction',
      category: 'hydraulic_phase',
      patch: { gasVolPct: 9 },
    },
  ],
  partIds: [
    'casing', 'impeller', 'wear_rings', 'mech_seal', 'bearing_frame', 'coupling',
    'motor', 'vfd', 'baseplate', 't100', 'suction_line', 'discharge_line', 'strainer',
    'hv101', 'pi101', 'pi102', 'check_valve', 'fv100', 'ft100', 'p100b',
  ],
  cameraPresets: ['overview', 'impeller', 'suction', 'outlet', 'discharge', 'drive'],
  solve: (input) => solvePump(input),
  evaluatePorts: (r) => [
    { portId: 'suction_in', kind: 'material', label: 'Suction Flow', value: r.flowM3h, unit: 'm³/h', display: `${r.flowM3h.toFixed(1)} m³/h @ ${r.suctionPressureBarG.toFixed(2)} barg`, status: r.npshMarginRatio < 1.3 ? 'alarm' : 'normal' },
    { portId: 'discharge_out', kind: 'material', label: 'Discharge Flow', value: r.flowM3h, unit: 'm³/h', display: `${r.flowM3h.toFixed(1)} m³/h @ ${r.dischargePressureBarG.toFixed(2)} barg`, status: r.region === 'deadhead' ? 'alarm' : 'normal' },
    { portId: 'shaft_drive', kind: 'shaft', label: 'Shaft Power', value: r.shaftPowerKW, unit: 'kW', display: `${r.shaftPowerKW.toFixed(2)} kW @ ${Math.round(r.inputs.speedRpm)} RPM` },
    { portId: 'vfd_power', kind: 'electrical', label: 'VFD Input Power', value: r.electricalPowerKW, unit: 'kW', display: `${r.electricalPowerKW.toFixed(2)} kW (${r.motorLoadPct.toFixed(0)}% load)`, status: r.motorLoadPct > 100 ? 'alarm' : 'normal' },
  ],
  evaluateFailures: evaluatePumpFailures,
  toAcousticChannels: (r) => {
    const rpm = Math.max(0, Math.min(4000, r.inputs.speedRpm));
    const speedFrac = rpm / 2950;
    const flowFrac = Math.min(1.25, r.flowM3h / 180);
    const valvePinch = Math.max(0, Math.min(1, 1 - r.inputs.valveOpeningPct / 100));
    const gasCrack = r.inputs.gasVolPct > 2 ? Math.min(0.35, (r.inputs.gasVolPct - 2) / 14) : 0;
    const rawCav = rpm < 150 ? 0 : Math.max(r.cavitationIntensity, gasCrack * 0.7);
    const cav = rawCav < 0.02 ? 0 : Math.min(1, rawCav);
    const isAlarm =
      r.cavitation === 'breakdown' ||
      r.cavitation === 'cavitating' ||
      cav >= 0.35 ||
      r.region === 'deadhead' ||
      r.inputs.reverseRotation;
    const isCaution = !isAlarm && (r.cavitation === 'incipient' || cav >= 0.1 || valvePinch >= 0.65);

    return {
      rotational: {
        shaftHz: Math.max(14, Math.min(72, rpm / 60)),
        bladePassHz: Math.max(84, Math.min(430, (rpm / 60) * 6)),
        gain: rpm < 50 ? 0 : Math.min(0.28, 0.06 + 0.12 * speedFrac + (r.region === 'deadhead' ? 0.08 : 0)),
      },
      flowTurbulence: rpm < 50 ? 0 : Math.min(1, 0.18 + 0.45 * flowFrac + 0.38 * valvePinch),
      cavitationGravel: cav,
      alertLevel: isAlarm ? 'alarm' : isCaution ? 'caution' : 'calm',
      activeSignature: isAlarm
        ? r.region === 'deadhead'
          ? 'P-100 deadhead recirculation strain'
          : 'P-100 cavitation gravel & impeller crackle'
        : `P-100 steady hum (${Math.round(rpm)} RPM)`,
    };
  },
  gibbsDomainNotes: ['Affinity laws scale flow with speed, head with speed², and power with speed³.'],
};
