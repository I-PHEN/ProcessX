/** D-101 Gravity Decanter MachineBlockSpec adapter. Pure headless TypeScript. */
import { z } from 'zod';
import {
  BASELINE_DECANTER_INPUT,
  DECANTER_INPUT_LIMITS as L,
  type DecanterInput,
  type DecanterResult,
} from '@/lib/decanter/schema';
import { DECANTER_SPEC, solveDecanter } from '@/lib/decanter/solver';
import { type FailureConsequence, type MachineBlockSpec, summarizeFailureConsequences } from '../blockSpec';

const within = (r: readonly [number, number]) => z.number().min(r[0]).max(r[1]);

export const DecanterBlockInputSchema: z.ZodType<DecanterInput> = z.object({
  feedFlowM3h: within(L.feedFlowM3h),
  glycerolVolPct: within(L.glycerolVolPct),
  tempC: within(L.tempC),
  dropletMicron: within(L.dropletMicron),
  soapPpm: within(L.soapPpm),
  interfaceSetPct: within(L.interfaceSetPct),
  levelValve: z.enum(['auto', 'stuck_shut', 'stuck_open']),
  plateFoulingPct: within(L.plateFoulingPct),
});

function evaluateDecanterFailures(r: DecanterResult) {
  const out: FailureConsequence[] = [];
  const has = new Set(r.warnings.map((w) => w.code));

  if (has.has('EMULSION_OVERFLOW')) {
    out.push({
      code: 'EMULSION_OVERFLOW',
      category: 'degradation_fouling',
      severity: 'damage',
      title: 'Emulsion over the weir',
      mechanism: `A ${(r.bandM * 100).toFixed(0)} cm band of unmerged drops has reached the weir, and the biodiesel carries ${r.glycerolInBiodieselPct.toFixed(1)} % glycerol.`,
      damageState: 'Plate channels coated with soap, off-spec tank to reprocess, wash step emulsified.',
      interlockTripped: false,
      estimatedRepairUsd: 16_500,
      estimatedDowntimeHrs: 30,
      operatorAction: 'Stop the feed, let the band settle warm, break it with acid, then fix the soap at its source: wet or acidic oil.',
    });
  }
  if (has.has('INTERFACE_HIGH')) {
    out.push({
      code: 'INTERFACE_HIGH',
      category: 'control_operator',
      severity: 'trip',
      title: 'Glycerol over the weir',
      mechanism: `The glycerol valve passes ${r.streams.heavy.volM3h.toFixed(2)} m³/h while ${r.heavyFeedM3h.toFixed(2)} m³/h arrives, so the interface has climbed to the weir.`,
      damageState: 'High-interface trip, glycerol in the biodiesel tank and the wash column.',
      interlockTripped: true,
      estimatedRepairUsd: 9_200,
      estimatedDowntimeHrs: 14,
      operatorAction: 'Stop the feed, open the LV-101 bypass by hand and bring the interface back to its set point.',
    });
  }
  if (has.has('INTERFACE_LOST')) {
    out.push({
      code: 'INTERFACE_LOST',
      category: 'control_operator',
      severity: 'trip',
      title: 'Biodiesel lost with the glycerol',
      mechanism: `The glycerol layer has drained, and ${r.biodieselLossKgH.toFixed(0)} kg/h of biodiesel is leaving at the bottom.`,
      damageState: 'Low-interface trip, product lost to the glycerol tank.',
      interlockTripped: true,
      estimatedRepairUsd: 11_800,
      estimatedDowntimeHrs: 12,
      operatorAction: 'Shut the LV-101 block valve, rebuild the glycerol layer, then repair the stuck valve.',
    });
  }
  // Off-spec product without one of the faults above: the vessel is simply not settling well enough.
  if (out.length === 0 && r.regime === 'off_spec') {
    const bad = r.glycerolInBiodieselPct > 1;
    out.push({
      code: 'GLYCEROL_CARRYOVER',
      category: r.inputs.plateFoulingPct > 40 ? 'degradation_fouling' : 'hydraulic_phase',
      severity: bad ? 'trip' : 'caution',
      title: bad ? 'Drops carried over the weir' : 'Product drifting off spec',
      mechanism: `Only drops wider than ${r.cutMicron.toFixed(0)} µm land in the ${r.residenceLightMin.toFixed(0)} min available, leaving ${r.glycerolInBiodieselPct.toFixed(2)} % glycerol in the biodiesel (limit ${DECANTER_SPEC.maxGlycerolInBiodieselPct} %).`,
      damageState: bad ? 'Off-spec tank to reprocess and an overloaded wash step.' : 'More wash water and more risk of emulsion downstream.',
      interlockTripped: bad,
      estimatedRepairUsd: bad ? 7_400 : 1_400,
      estimatedDowntimeHrs: bad ? 10 : 3,
      operatorAction: 'Cut the feed rate, warm the feed towards 55 °C, and clean the plate pack if its channels are blocked.',
    });
  }
  return summarizeFailureConsequences('D-101', out);
}

export const DECANTER_MACHINE_BLOCK: MachineBlockSpec<DecanterInput & Record<string, unknown>, DecanterResult> = {
  id: 'D-101',
  slug: 'decanter',
  name: 'Gravity Decanter',
  industryTags: ['biodiesel', 'chemicals', 'oil-gas', 'water'],
  summary: 'Horizontal decanter that splits crude biodiesel from glycerol by letting the heavy drops fall.',
  baselineInput: { ...BASELINE_DECANTER_INPUT },
  inputSchema: DecanterBlockInputSchema as z.ZodType<DecanterInput & Record<string, unknown>>,
  ports: [
    { id: 'feed_in', label: 'Mixed Feed', kind: 'material', direction: 'in', nominalUnit: 'm³/h' },
    { id: 'light_out', label: 'Biodiesel Outlet', kind: 'material', direction: 'out', nominalUnit: 'm³/h' },
    { id: 'heavy_out', label: 'Glycerol Outlet', kind: 'material', direction: 'out', nominalUnit: 'm³/h' },
  ],
  controls: [
    { key: 'feedFlowM3h', label: 'Feed Flow', unit: 'm³/h', kind: 'number', min: L.feedFlowM3h[0], max: L.feedFlowM3h[1], step: 0.1, group: 'operating', description: 'More flow leaves less time to settle.' },
    { key: 'tempC', label: 'Feed Temperature', unit: '°C', kind: 'number', min: L.tempC[0], max: L.tempC[1], step: 1, group: 'operating', description: 'Warm biodiesel is thinner, so drops fall faster.' },
    { key: 'interfaceSetPct', label: 'Interface Set Point LIC-101', unit: '%', kind: 'number', min: L.interfaceSetPct[0], max: L.interfaceSetPct[1], step: 1, group: 'operating', description: 'Where the two layers meet, as a share of the vessel bore.' },
    { key: 'glycerolVolPct', label: 'Glycerol In Feed', unit: '%', kind: 'number', min: L.glycerolVolPct[0], max: L.glycerolVolPct[1], step: 0.5, group: 'operating', description: 'Heavy liquid arriving, by volume.' },
    { key: 'dropletMicron', label: 'Median Drop Size', unit: 'µm', kind: 'number', min: L.dropletMicron[0], max: L.dropletMicron[1], step: 5, group: 'fault', description: 'Rough pumping and mixing upstream make drops finer.' },
    { key: 'soapPpm', label: 'Soap', unit: 'ppm', kind: 'number', min: L.soapPpm[0], max: L.soapPpm[1], step: 100, group: 'fault', description: 'Soap stops drops from merging and thickens the emulsion band.' },
    { key: 'plateFoulingPct', label: 'Plate Channels Blocked', unit: '%', kind: 'number', min: L.plateFoulingPct[0], max: L.plateFoulingPct[1], step: 5, group: 'fault', description: 'Dirt and soap block the plate pack.' },
    {
      key: 'levelValve', label: 'Glycerol Valve LV-101', unit: '', kind: 'enum', group: 'fault', description: 'Holds the interface unless it sticks.',
      options: [{ value: 'auto', label: 'Working' }, { value: 'stuck_shut', label: 'Stuck shut' }, { value: 'stuck_open', label: 'Stuck open' }],
    },
  ],
  readouts: [
    { id: 'glycerol_in_biodiesel', label: 'Glycerol In Biodiesel', unit: '%', getValue: (r) => r.glycerolInBiodieselPct, format: (v) => v.toFixed(2), safeRange: [0, DECANTER_SPEC.maxGlycerolInBiodieselPct] },
    { id: 'biodiesel_in_glycerol', label: 'Biodiesel In Glycerol', unit: '%', getValue: (r) => r.biodieselInGlycerolPct, format: (v) => v.toFixed(2), safeRange: [0, DECANTER_SPEC.maxBiodieselInGlycerolPct] },
    { id: 'interface', label: 'Interface', unit: '%', getValue: (r) => r.interfacePct, format: (v) => v.toFixed(0), safeRange: [15, 60] },
    { id: 'emulsion_band', label: 'Emulsion Band', unit: 'cm', getValue: (r) => r.bandM * 100, format: (v) => v.toFixed(1), safeRange: [0, 20] },
    { id: 'settling_time', label: 'Biodiesel Settling Time', unit: 'min', getValue: (r) => r.residenceLightMin, format: (v) => v.toFixed(0), safeRange: [15, 180] },
    { id: 'cut_size', label: 'Smallest Drop Caught', unit: 'µm', getValue: (r) => r.cutMicron, format: (v) => v.toFixed(0) },
    { id: 'valve', label: 'LV-101 Opening', unit: '%', getValue: (r) => r.valveOpeningPct, format: (v) => v.toFixed(0) },
    { id: 'biodiesel_loss', label: 'Biodiesel Lost', unit: 'kg/h', getValue: (r) => r.biodieselLossKgH, format: (v) => v.toFixed(1) },
  ],
  stressPresets: [
    { id: 'soap_emulsion', label: 'Soap in the feed', tagline: 'Wet oil makes 6,000 ppm of soap', category: 'degradation_fouling', patch: { soapPpm: 6000 } },
    { id: 'valve_stuck_shut', label: 'Glycerol valve stuck shut', tagline: 'Glycerol climbs to the weir', category: 'control_operator', patch: { levelValve: 'stuck_shut' } },
    { id: 'valve_stuck_open', label: 'Glycerol valve stuck open', tagline: 'Biodiesel drains out of the bottom', category: 'control_operator', patch: { levelValve: 'stuck_open' } },
    { id: 'cold_rush', label: 'Cold and rushed', tagline: '12 m³/h of feed at 25 °C', category: 'hydraulic_phase', patch: { feedFlowM3h: 12, tempC: 25 } },
  ],
  partIds: [
    'shell', 'saddles', 'inlet_diverter', 'plate_pack', 'emulsion_band', 'weir',
    'biodiesel_outlet', 'glycerol_outlet', 'lv101', 'lt101', 'ti101', 'vent',
  ],
  cameraPresets: ['overview', 'teardown', 'inlet', 'plates', 'interface', 'weir', 'outlets', 'level'],
  solve: (input) => solveDecanter(input),
  evaluatePorts: (r) => [
    { portId: 'feed_in', kind: 'material', label: 'Mixed Feed Flow', value: r.inputs.feedFlowM3h, unit: 'm³/h', display: `${r.inputs.feedFlowM3h.toFixed(1)} m³/h @ ${r.inputs.tempC.toFixed(0)} °C` },
    { portId: 'light_out', kind: 'material', label: 'Biodiesel Flow', value: r.streams.light.volM3h, unit: 'm³/h', display: `${r.streams.light.volM3h.toFixed(2)} m³/h (${r.glycerolInBiodieselPct.toFixed(2)}% glycerol)`, status: r.glycerolInBiodieselPct > DECANTER_SPEC.maxGlycerolInBiodieselPct ? 'alarm' : 'normal' },
    { portId: 'heavy_out', kind: 'material', label: 'Glycerol Flow', value: r.streams.heavy.volM3h, unit: 'm³/h', display: `${r.streams.heavy.volM3h.toFixed(2)} m³/h (${r.biodieselInGlycerolPct.toFixed(2)}% biodiesel)`, status: r.biodieselInGlycerolPct > DECANTER_SPEC.maxBiodieselInGlycerolPct ? 'alarm' : 'normal' },
  ],
  evaluateFailures: evaluateDecanterFailures,
  toAcousticChannels: (r) => {
    const flow = Math.min(1, r.inputs.feedFlowM3h / L.feedFlowM3h[1]);
    const alarm = r.regime === 'emulsion_carryover' || r.regime === 'glycerol_over_weir' || r.regime === 'interface_lost' || r.glycerolInBiodieselPct > 1;
    const signature: Record<DecanterResult['regime'], string> = {
      separating: 'D-101 quiet trickle over the weir',
      off_spec: 'D-101 hurried flow over the weir',
      emulsion_carryover: 'D-101 thick emulsion glugging over the weir',
      glycerol_over_weir: 'D-101 heavy glycerol glugging over the weir',
      interface_lost: 'D-101 rush through an open glycerol valve',
    };
    return {
      // A decanter is a quiet machine: a trickle when well, a glug when something thick goes over.
      liquidDrip: 0.35 + 0.4 * flow,
      flowTurbulence: r.regime === 'interface_lost' ? 0.75 : 0.08 + 0.4 * flow,
      ...(r.regime === 'emulsion_carryover' || r.regime === 'glycerol_over_weir' ? { pulsationChug: { rateHz: 1.1, gain: 0.16 } } : {}),
      alertLevel: alarm ? 'alarm' : r.regime === 'off_spec' || r.warnings.length > 0 ? 'caution' : 'calm',
      activeSignature: signature[r.regime],
    };
  },
  gibbsDomainNotes: [
    'Settling speed goes with drop width squared and falls as the biodiesel gets thicker.',
    'LT-101 reads where the liquids meet, not how thick the emulsion band is, so a soapy feed can ruin the product while the gauge looks normal.',
    'The merging time and soap effect are simple lab fits: explain the direction, and do not present the exact ppm as a design limit.',
  ],
};
