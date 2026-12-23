/** B-101 Industrial Steam Boiler MachineBlockSpec adapter. Pure headless TypeScript. */
import { z } from 'zod';
import { BASELINE_BOILER_INPUT, BOILER_INPUT_LIMITS as LIM, type BoilerInput, type BoilerResult } from '@/lib/boiler/schema';
import { B101, solveBoiler } from '@/lib/boiler/solver';
import { type FailureConsequence, type MachineBlockSpec, summarizeFailureConsequences } from '../blockSpec';

const within = ([lo, hi]: readonly [number, number]) => z.number().min(lo).max(hi);

export const BoilerBlockInputSchema: z.ZodType<BoilerInput> = z.object({
  steamDemandKgH: within(LIM.steamDemandKgH),
  pressureSetBarG: within(LIM.pressureSetBarG),
  burnerMode: z.enum(['auto', 'manual']),
  manualFiringPct: within(LIM.manualFiringPct),
  excessAirPct: within(LIM.excessAirPct),
  feedwaterTempC: within(LIM.feedwaterTempC),
  feedwaterAvailPct: within(LIM.feedwaterAvailPct),
  feedTdsPpm: within(LIM.feedTdsPpm),
  blowdownPct: within(LIM.blowdownPct),
  scaleMm: within(LIM.scaleMm),
  reliefBlockedPct: within(LIM.reliefBlockedPct),
  tripsBypassed: z.boolean(),
});

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

function evaluateBoilerFailures(r: BoilerResult) {
  const codes = new Set(r.warnings.map((w) => w.code));
  const out: FailureConsequence[] = [];
  const add = (c: FailureConsequence) => out.push(c);

  if (codes.has('TUBES_DRY')) {
    add({
      code: 'TUBES_DRY', category: 'thermal_runaway', severity: 'damage', title: 'Dry tubes overheated',
      mechanism: `${r.dryTubePct.toFixed(0)} % of the tube surface has no water behind it and the steel reaches ${n0(r.tubeMetalC)} °C.`,
      damageState: 'Tubes sag, burst or melt and must be replaced; the drum needs inspection.',
      interlockTripped: false, estimatedRepairUsd: 210000, estimatedDowntimeHrs: 900,
      operatorAction: `Shut the fuel off and let it cool slowly. Do not put feedwater back: it would flash to ${n0(r.quenchSteamKg)} kg of steam on the hot steel.`,
    });
  } else if (codes.has('TUBE_OVERHEAT')) {
    add({
      code: 'TUBE_OVERHEAT', category: 'degradation_fouling', severity: 'damage', title: 'Scaled furnace tubes overheated',
      mechanism: `${r.inputs.scaleMm.toFixed(1)} mm of scale holds back ${r.scaleDropC.toFixed(0)} °C, so the steel runs at ${n0(r.tubeMetalC)} °C against a ${B101.metalLimitC} °C limit.`,
      damageState: 'The steel oxidises, softens and bulges; kept there, tubes fail and need replacing.',
      interlockTripped: false, estimatedRepairUsd: 64000, estimatedDowntimeHrs: 240,
      operatorAction: 'Cut the load, plan a shutdown and acid-clean the tubes. Then fix the water softener and blowdown.',
    });
  } else if (codes.has('TUBE_HOT')) {
    add({
      code: 'TUBE_HOT', category: 'degradation_fouling', severity: 'caution', title: 'Tube metal close to its limit',
      mechanism: `Hottest tube metal is ${n0(r.tubeMetalC)} °C against a ${B101.metalLimitC} °C limit.`,
      damageState: 'Shorter tube life.',
      interlockTripped: false, estimatedRepairUsd: 9000, estimatedDowntimeHrs: 48,
      operatorAction: 'Check the water treatment and book a chemical clean.',
    });
  }
  if (r.trip === 'low_water') {
    add({
      code: 'TRIP_LOW_WATER', category: 'control_operator', severity: 'trip', title: 'Low-water trip',
      mechanism: `The feed could not keep up. The glass fell to ${r.levelPct.toFixed(0)} % in ${r.minutesToLowWater?.toFixed(1)} min and the cutout stopped the fire.`,
      damageState: 'No tube was uncovered. The plant loses its steam.',
      interlockTripped: true, estimatedRepairUsd: 1800, estimatedDowntimeHrs: 6,
      operatorAction: 'Restore the feed pumps, bring the level back, purge the furnace, then relight.',
    });
  }
  if (codes.has('OVERPRESSURE')) {
    add({
      code: 'OVERPRESSURE', category: 'mechanical_stress', severity: 'damage', title: 'Drum far above its safe pressure',
      mechanism: `Steam has nowhere to go: ${r.pressureBarG.toFixed(1)} bar in a drum built for ${B101.mawpBarG} bar.`,
      damageState: 'The drum can yield or rupture. An explosion is possible.',
      interlockTripped: false, estimatedRepairUsd: 480000, estimatedDowntimeHrs: 2200,
      operatorAction: 'Clear the area, shut the fuel off from a safe distance and let pressure fall. Never run with a blocked relief valve.',
    });
  }
  if (r.trip === 'high_pressure') {
    add({
      code: 'TRIP_HIGH_PRESSURE', category: 'control_operator', severity: 'trip', title: 'High-pressure trip',
      mechanism: `The fire made more steam than the plant took, and pressure reached ${B101.highPressureTripBarG} bar.`,
      damageState: 'No damage. The plant loses its steam until the boiler is relit.',
      interlockTripped: true, estimatedRepairUsd: 1200, estimatedDowntimeHrs: 4,
      operatorAction: 'Put the burner back on automatic pressure control before relighting.',
    });
  }
  if (r.trip === 'combustibles' || (codes.has('CO_HIGH') && r.coPpm > B101.coTripPpm)) {
    const tripped = r.trip === 'combustibles';
    add({
      code: 'COMBUSTIBLES', category: 'control_operator', severity: tripped ? 'trip' : 'damage', title: 'Fire short of air',
      mechanism: `${n0(r.coPpm)} ppm of carbon monoxide in the flue gas: unburned fuel is filling the furnace.`,
      damageState: tripped ? 'Soot on the tubes; the furnace must be purged.' : 'Unburned gas can explode when it meets air.',
      interlockTripped: tripped, estimatedRepairUsd: tripped ? 4500 : 95000, estimatedDowntimeHrs: tripped ? 10 : 400,
      operatorAction: 'Cut the fuel first, never add air to a rich furnace. Purge, then reset the air-to-fuel ratio.',
    });
  } else if (codes.has('CO_HIGH')) {
    add({
      code: 'CO_HIGH', category: 'control_operator', severity: 'caution', title: 'Carbon monoxide rising',
      mechanism: `${n0(r.coPpm)} ppm in the flue gas.`, damageState: 'Wasted fuel and soot.',
      interlockTripped: false, estimatedRepairUsd: 800, estimatedDowntimeHrs: 2, operatorAction: 'Raise excess air a few per cent.',
    });
  }
  if (codes.has('RELIEF_LIFTING')) {
    add({
      code: 'RELIEF_LIFTING', category: 'mechanical_stress', severity: 'trip', title: 'Relief valve blowing',
      mechanism: `${n0(r.reliefKgH)} kg/h of steam is leaving through the relief valve at ${r.pressureBarG.toFixed(1)} bar.`,
      damageState: 'Worn valve seat and lost steam. The drum is protected.',
      interlockTripped: false, estimatedRepairUsd: 5200, estimatedDowntimeHrs: 12,
      operatorAction: 'Cut the fire, find why the pressure trip did not act, then have the valve reseated.',
    });
  }
  if (codes.has('RELIEF_BLOCKED')) {
    add({
      code: 'RELIEF_BLOCKED', category: 'mechanical_stress', severity: 'caution', title: 'Relief valve partly blocked',
      mechanism: `It can pass ${n0(r.reliefCapacityKgH)} kg/h.`, damageState: 'The last protection against overpressure is weakened.',
      interlockTripped: false, estimatedRepairUsd: 2500, estimatedDowntimeHrs: 12, operatorAction: 'Shut down and clear or replace the valve.',
    });
  }
  if (codes.has('FOAMING')) {
    add({
      code: 'FOAMING', category: 'degradation_fouling', severity: 'caution', title: 'Drum foaming',
      mechanism: `${n0(r.drumTdsPpm)} ppm of solids; ${r.moisturePct.toFixed(2)} % water leaves in the steam.`,
      damageState: 'Wet steam erodes valves, and scale starts on the tubes.',
      interlockTripped: false, estimatedRepairUsd: 3500, estimatedDowntimeHrs: 8, operatorAction: 'Open the blowdown and check the softener.',
    });
  }
  if (codes.has('OVERLOAD')) {
    add({
      code: 'OVERLOAD', category: 'control_operator', severity: 'caution', title: 'Asked for more steam than it can make',
      mechanism: `Full fire holds only ${r.pressureBarG.toFixed(1)} bar.`, damageState: 'Low steam pressure across the plant.',
      interlockTripped: false, estimatedRepairUsd: 500, estimatedDowntimeHrs: 1, operatorAction: 'Shed a steam user or start a second boiler.',
    });
  }
  return summarizeFailureConsequences('B-101', out);
}

type BlockInput = BoilerInput & Record<string, unknown>;

export const BOILER_MACHINE_BLOCK: MachineBlockSpec<BlockInput, BoilerResult> = {
  id: 'B-101',
  slug: 'boiler',
  name: 'Industrial Steam Boiler',
  industryTags: ['utilities', 'chemicals', 'biodiesel', 'food', 'power'],
  summary: 'D-type water-tube package boiler: natural gas, 10 t/h of saturated steam at 10 bar gauge.',
  baselineInput: { ...BASELINE_BOILER_INPUT } as BlockInput,
  inputSchema: BoilerBlockInputSchema as z.ZodType<BlockInput>,
  ports: [
    { id: 'feedwater_in', label: 'Feedwater', kind: 'material', direction: 'in', nominalUnit: 'kg/h' },
    { id: 'fuel_in', label: 'Natural Gas', kind: 'material', direction: 'in', nominalUnit: 'kg/h' },
    { id: 'air_in', label: 'Combustion Air', kind: 'material', direction: 'in', nominalUnit: 'kg/h' },
    { id: 'steam_out', label: 'Main Steam', kind: 'material', direction: 'out', nominalUnit: 'kg/h' },
    { id: 'blowdown_out', label: 'Blowdown', kind: 'material', direction: 'out', nominalUnit: 'kg/h' },
    { id: 'flue_out', label: 'Flue Gas', kind: 'material', direction: 'out', nominalUnit: 'kg/h' },
    { id: 'steam_heat', label: 'Heat into Steam', kind: 'thermal', direction: 'out', nominalUnit: 'kW' },
  ],
  controls: [
    { key: 'steamDemandKgH', label: 'Steam Demand', unit: 'kg/h', kind: 'number', min: 2000, max: 13000, step: 100, group: 'operating', description: 'Steam the plant draws at the set pressure.' },
    { key: 'pressureSetBarG', label: 'Pressure Set Point', unit: 'bar g', kind: 'number', min: 7, max: 12, step: 0.1, group: 'operating', description: 'Drum pressure the burner controller holds.' },
    { key: 'burnerMode', label: 'Burner Control', unit: '', kind: 'enum', options: [{ value: 'auto', label: 'Automatic' }, { value: 'manual', label: 'Manual' }], group: 'operating', description: 'Automatic follows pressure. Manual holds the fire where it is.' },
    { key: 'manualFiringPct', label: 'Manual Firing Rate', unit: '%', kind: 'number', min: 10, max: 100, step: 1, group: 'operating', description: 'Fire in manual; ignored in automatic.' },
    { key: 'excessAirPct', label: 'Excess Air', unit: '%', kind: 'number', min: -20, max: 80, step: 1, group: 'operating', description: 'Air beyond what the gas needs. Below zero the fire is short of air.' },
    { key: 'feedwaterTempC', label: 'Feedwater Temperature', unit: '°C', kind: 'number', min: 40, max: 130, step: 1, group: 'operating', description: 'Hotter feedwater needs less fuel.' },
    { key: 'blowdownPct', label: 'Blowdown', unit: '% of feed', kind: 'number', min: 0, max: 15, step: 0.5, group: 'operating', description: 'Drum water drained to remove dissolved solids.' },
    { key: 'feedTdsPpm', label: 'Solids in Feedwater', unit: 'ppm', kind: 'number', min: 10, max: 500, step: 10, group: 'operating', description: 'Dissolved solids arriving with the feed.' },
    { key: 'feedwaterAvailPct', label: 'Feed Pump Capacity', unit: '%', kind: 'number', min: 0, max: 100, step: 1, group: 'fault', description: 'What the feed pumps can still deliver.' },
    { key: 'scaleMm', label: 'Scale in Tubes', unit: 'mm', kind: 'number', min: 0, max: 3, step: 0.1, group: 'fault', description: 'Mineral scale inside the furnace tubes.' },
    { key: 'reliefBlockedPct', label: 'Relief Valve Blockage', unit: '%', kind: 'number', min: 0, max: 100, step: 5, group: 'fault', description: 'Lost relief valve flow area.' },
    { key: 'tripsBypassed', label: 'Safety Trips Jumpered', unit: '', kind: 'boolean', group: 'fault', description: 'Low-water, high-pressure and combustibles trips defeated.' },
  ],
  readouts: [
    { id: 'pressure', label: 'Drum Pressure', unit: 'bar g', getValue: (r) => r.pressureBarG, format: (v) => v.toFixed(1), safeRange: [6, 12.5] },
    { id: 'steam', label: 'Steam', unit: 'kg/h', getValue: (r) => r.steamKgH, format: n0 },
    { id: 'steam_temp', label: 'Steam Temperature', unit: '°C', getValue: (r) => r.steamTempC, format: (v) => v.toFixed(0) },
    { id: 'level', label: 'Drum Level', unit: '%', getValue: (r) => r.levelPct, format: (v) => v.toFixed(0), safeRange: [20, 80] },
    { id: 'tube_metal', label: 'Hottest Tube Metal', unit: '°C', getValue: (r) => r.tubeMetalC, format: (v) => v.toFixed(0), safeRange: [0, 454] },
    { id: 'scale_drop', label: 'Temperature Lost Across Scale', unit: '°C', getValue: (r) => r.scaleDropC, format: (v) => v.toFixed(0) },
    { id: 'dry_tubes', label: 'Dry Tube Surface', unit: '%', getValue: (r) => r.dryTubePct, format: (v) => v.toFixed(0) },
    { id: 'stack', label: 'Stack Temperature', unit: '°C', getValue: (r) => r.stackTempC, format: (v) => v.toFixed(0) },
    { id: 'efficiency', label: 'Efficiency (HHV)', unit: '%', getValue: (r) => r.efficiencyPct, format: (v) => v.toFixed(1) },
    { id: 'firing', label: 'Firing Rate', unit: '%', getValue: (r) => r.firingPct, format: (v) => v.toFixed(0) },
    { id: 'o2', label: 'Oxygen in Flue Gas', unit: '%', getValue: (r) => r.o2DryPct, format: (v) => v.toFixed(1) },
    { id: 'co', label: 'Carbon Monoxide', unit: 'ppm', getValue: (r) => r.coPpm, format: n0, safeRange: [0, 400] },
    { id: 'tds', label: 'Solids in Drum', unit: 'ppm', getValue: (r) => r.drumTdsPpm, format: n0, safeRange: [0, 3500] },
    { id: 'relief', label: 'Relief Valve Flow', unit: 'kg/h', getValue: (r) => r.reliefKgH, format: n0 },
    { id: 'quench', label: 'Steam Flash if Feed Is Restored', unit: 'kg', getValue: (r) => r.quenchSteamKg, format: n0 },
  ],
  stressPresets: [
    { id: 'low_water', label: 'Run it dry', tagline: 'Feed pumps fading, low-water cutout jumpered', category: 'thermal_runaway', patch: { feedwaterAvailPct: 35, tripsBypassed: true } },
    { id: 'scaled_tubes', label: 'Scale the tubes', tagline: '1.6 mm of scale inside the furnace tubes', category: 'degradation_fouling', patch: { scaleMm: 1.6 } },
    { id: 'blocked_relief', label: 'Block the relief', tagline: 'Burner stuck on, relief plugged, trips jumpered', category: 'mechanical_stress', patch: { burnerMode: 'manual', manualFiringPct: 80, steamDemandKgH: 3000, reliefBlockedPct: 100, tripsBypassed: true } },
    { id: 'starved_burner', label: 'Starve the fire', tagline: '8 % less air than the gas needs', category: 'control_operator', patch: { excessAirPct: -8 } },
  ],
  partIds: [
    'steam_drum', 'separators', 'mud_drum', 'furnace_tubes', 'generating_bank', 'burner', 'fan', 'stack', 'casing',
    'gauge_glass', 'pressure_gauge', 'relief_valve', 'steam_line', 'feed_valve', 'blowdown_valve',
  ],
  cameraPresets: ['overview', 'teardown', 'furnace', 'drum', 'burner', 'relief'],
  solve: (input) => solveBoiler(input),
  evaluatePorts: (r) => {
    const flow = (portId: string, label: string, v: number, extra = '', alarm = false) => ({
      portId, kind: 'material' as const, label, value: v, unit: 'kg/h', display: `${n0(v)} kg/h${extra}`, status: alarm ? ('alarm' as const) : ('normal' as const),
    });
    return [
      flow('feedwater_in', 'Feedwater Flow', r.feedKgH, ` @ ${r.inputs.feedwaterTempC.toFixed(0)} °C`, r.minutesToLowWater !== null),
      flow('fuel_in', 'Gas Flow', r.fuelKgH),
      flow('air_in', 'Air Flow', r.airKgH),
      flow('steam_out', 'Steam Flow', r.steamKgH, ` @ ${r.pressureBarG.toFixed(1)} bar g`, r.trip !== null),
      flow('blowdown_out', 'Blowdown Flow', r.blowdownKgH),
      flow('flue_out', 'Flue Gas Flow', r.flueKgH, ` @ ${r.stackTempC.toFixed(0)} °C`),
      { portId: 'steam_heat', kind: 'thermal', label: 'Heat into Steam', value: r.heat.steam, unit: 'kW', display: `${n0(r.heat.steam)} kW` },
    ];
  },
  evaluateFailures: evaluateBoilerFailures,
  toAcousticChannels: (r) => {
    const fire = r.firingPct / 100;
    const severity = evaluateBoilerFailures(r).severity;
    const alertLevel = severity === 'normal' ? 'calm' : severity === 'caution' ? 'caution' : 'alarm';
    return {
      rotational: { shaftHz: 24.5, bladePassHz: 294, gain: fire > 0 ? 0.03 + 0.05 * fire : 0 },
      flowTurbulence: 0.7 * fire,
      thermalBoil: 0.12 + 0.35 * Math.min(1, r.steamKgH / 13000) + (r.dryTubePct > 0 ? 0.25 : 0),
      vaporHiss: 0.35 * Math.min(1, r.steamKgH / 13000),
      reliefShriek: r.reliefKgH > 0 ? { pitchHz: 1900, gain: 0.12 + 0.2 * Math.min(1, r.reliefKgH / 8000) } : undefined,
      alertLevel,
      activeSignature: r.trip
        ? 'Boiler tripped, fire out'
        : r.reliefKgH > 0
          ? 'Relief valve roar'
          : r.dryTubePct > 0
            ? 'Fire roar over dry tubes'
            : `Burner roar and boiling at ${r.firingPct.toFixed(0)} % fire`,
    };
  },
  gibbsDomainNotes: [
    'Water behind the steel is what keeps a furnace tube cool; scale or a dry tube takes that away.',
    'Never put feedwater back into a boiler with dry, red-hot tubes: it flashes to steam at once.',
    'Never add air to a furnace full of unburned gas; cut the fuel and purge.',
    'Tube metal temperature is not on a normal control panel. The stack temperature is the slow clue.',
  ],
};
