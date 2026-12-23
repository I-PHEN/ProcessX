import componentsJson from '@/data/boiler/components.json';
import type { BoilerComponentRecord, BoilerResult } from './schema';
import { B101 } from './solver';

const RECORDS = new Map((componentsJson.components as BoilerComponentRecord[]).map((c) => [c.id, c]));

export interface LiveValue {
  label: string;
  value: string;
}
export interface BoilerLiveRecord extends BoilerComponentRecord {
  live: LiveValue[];
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const V: Record<string, (r: BoilerResult) => LiveValue> = {
  pressure: (r) => ({ label: 'Pressure', value: `${r.pressureBarG.toFixed(1)} bar g` }),
  steamTemp: (r) => ({ label: 'Boils at', value: `${r.steamTempC.toFixed(0)} °C` }),
  level: (r) => ({ label: 'Level', value: `${r.levelPct.toFixed(0)} %` }),
  steam: (r) => ({ label: 'Steam', value: `${n0(r.steamKgH)} kg/h` }),
  moisture: (r) => ({ label: 'Water in steam', value: `${r.moisturePct.toFixed(2)} %` }),
  tds: (r) => ({ label: 'Solids', value: `${n0(r.drumTdsPpm)} ppm` }),
  metal: (r) => ({ label: 'Hottest metal', value: `${r.tubeMetalC.toFixed(0)} °C` }),
  limit: () => ({ label: 'Metal limit', value: `${B101.metalLimitC} °C` }),
  flux: (r) => ({ label: 'Peak heat flux', value: `${r.peakFluxKWm2.toFixed(0)} kW/m²` }),
  scaleDrop: (r) => ({ label: 'Lost across scale', value: `${r.scaleDropC.toFixed(0)} °C` }),
  dry: (r) => ({ label: 'Dry tubes', value: `${r.dryTubePct.toFixed(0)} %` }),
  furnace: (r) => ({ label: 'Gas leaving furnace', value: `${n0(r.furnaceExitC)} °C` }),
  stack: (r) => ({ label: 'Stack', value: `${r.stackTempC.toFixed(0)} °C` }),
  efficiency: (r) => ({ label: 'Efficiency', value: `${r.efficiencyPct.toFixed(1)} %` }),
  firing: (r) => ({ label: 'Firing', value: `${r.firingPct.toFixed(0)} %` }),
  fuel: (r) => ({ label: 'Gas', value: `${n0(r.fuelKgH)} kg/h` }),
  air: (r) => ({ label: 'Air', value: `${n0(r.airKgH)} kg/h` }),
  o2: (r) => ({ label: 'O2 in flue', value: `${r.o2DryPct.toFixed(1)} %` }),
  co: (r) => ({ label: 'CO', value: `${n0(r.coPpm)} ppm` }),
  casing: (r) => ({ label: 'Casing loss', value: `${r.heat.casing.toFixed(0)} kW` }),
  minutes: (r) => ({ label: 'To low-water trip', value: r.minutesToLowWater === null ? 'holding' : `${r.minutesToLowWater.toFixed(1)} min` }),
  relief: (r) => ({ label: 'Relief flow', value: `${n0(r.reliefKgH)} kg/h` }),
  reliefCap: (r) => ({ label: 'It can pass', value: `${n0(r.reliefCapacityKgH)} kg/h` }),
  feed: (r) => ({ label: 'Feedwater', value: `${n0(r.feedKgH)} kg/h` }),
  blowdown: (r) => ({ label: 'Blowdown', value: `${n0(r.blowdownKgH)} kg/h` }),
};

const PART_VALUES: Record<string, string[]> = {
  steam_drum: ['pressure', 'steamTemp', 'level', 'steam'],
  separators: ['moisture', 'tds', 'steam'],
  mud_drum: ['tds', 'blowdown'],
  furnace_tubes: ['metal', 'limit', 'flux', 'scaleDrop', 'dry'],
  generating_bank: ['furnace', 'stack', 'dry'],
  burner: ['firing', 'fuel', 'o2', 'co'],
  fan: ['air', 'o2'],
  stack: ['stack', 'efficiency', 'o2', 'co'],
  casing: ['casing', 'efficiency'],
  gauge_glass: ['level', 'minutes'],
  pressure_gauge: ['pressure', 'steamTemp'],
  relief_valve: ['relief', 'reliefCap', 'pressure'],
  steam_line: ['steam', 'moisture', 'pressure'],
  feed_valve: ['feed', 'level'],
  blowdown_valve: ['blowdown', 'tds'],
};

export function getBoilerComponent(id: string | null, r: BoilerResult): BoilerLiveRecord | null {
  const rec = id ? RECORDS.get(id) : undefined;
  return rec ? { ...rec, live: PART_VALUES[rec.id].map((k) => V[k](r)) } : null;
}

export function boilerCalloutTelemetry(id: string, r: BoilerResult): string {
  return (PART_VALUES[id] ?? []).slice(0, 3).map((k) => V[k](r)).map((v) => `${v.label} ${v.value}`).join(' · ');
}
