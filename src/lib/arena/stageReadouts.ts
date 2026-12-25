/**
 * Live readouts for pinned labels. A typed key names a number in a solver result; this one
 * formatter turns it into text. A label never carries typed text, so the story cannot drift from
 * the model.
 */

export type ReadoutUnit = 'fraction_pct' | 'pct' | 'degC' | 'K' | 'kW' | 'kg_h' | 's' | 'bar' | 'm' | 'm3_h' | 'm_s' | 'mm_s' | 'MW' | 'kPa' | 'W_m2K' | 'cm' | 'min' | 't_h' | 'per_min' | 'rpm' | 't' | 'kg_s' | 'kA' | 'deg' | 'times' | 'kV' | 't_day';

export interface ReadoutDef<TResult> {
  /** Short name shown on the label, e.g. "Conversion". */
  label: string;
  unit: ReadoutUnit;
  /** Null when what it measures is out of service (V-102 bypassed). */
  read: (result: TResult) => number | null;
}

export interface FormattedReadout {
  key: string;
  label: string;
  text: string;
}

const SUFFIX: Record<ReadoutUnit, string> = {
  fraction_pct: '%',
  pct: '%',
  degC: '°C',
  K: 'K',
  kW: 'kW',
  kg_h: 'kg/h',
  s: 's',
  bar: 'bar',
  m: 'm',
  m3_h: 'm³/h',
  m_s: 'm/s',
  mm_s: 'mm/s',
  MW: 'MW',
  kPa: 'kPa',
  W_m2K: 'W/m²·K',
  cm: 'cm',
  min: 'minutes',
  t_h: 'tonnes an hour',
  per_min: 'times a minute',
  rpm: 'turns a minute',
  t: 'tonnes',
  kg_s: 'kilos a second',
  kA: 'thousand amps',
  deg: 'degrees',
  times: 'times',
  kV: 'thousand volts',
  t_day: 'tonnes a day',
};

function threeFigures(v: number): string {
  return Number(v.toPrecision(3)).toLocaleString('en-US', { maximumFractionDigits: 3 });
}

/** The one way a stage number is written: sensible rounding, always with its unit. */
export function formatReadoutValue(value: number | null, unit: ReadoutUnit): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const v = unit === 'fraction_pct' ? value * 100 : value;
  let num: string;
  if (unit === 'fraction_pct' || unit === 'pct') num = Math.abs(v) < 10 ? v.toFixed(1) : v.toFixed(0);
  else if (unit === 'cm') num = Math.abs(v) < 10 ? v.toFixed(1) : v.toFixed(0);
  else if (unit === 'degC' || unit === 'K' || unit === 'min' || unit === 't_h' || unit === 'per_min' || unit === 'deg') num = v.toFixed(0);
  else if (unit === 'kg_s') num = Math.round(v).toLocaleString('en-US');
  else if (unit === 'rpm') num = Math.round(v).toLocaleString('en-US');
  else num = threeFigures(v);
  return `${num} ${SUFFIX[unit]}`;
}

export function formatReadout<TResult, K extends string>(
  registry: Record<K, ReadoutDef<TResult>>,
  key: K,
  result: TResult,
): FormattedReadout {
  const def = registry[key];
  return { key, label: def.label, text: formatReadoutValue(def.read(result), def.unit) };
}
